use crate::schedule::{valid_time, valid_weekdays};
use crate::{space::Space, study::Result, App};
use chrono::{DateTime, Datelike, Local, NaiveDate};
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, HashSet},
    fs::{self, File},
    path::{Path, PathBuf},
    sync::Mutex,
    thread,
    time::Duration,
};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_autostart::ManagerExt;

pub(crate) struct PreferencesState(Mutex<PreferencesFile>);

struct PreferencesFile {
    path: PathBuf,
    saved: Saved,
    warning: Option<String>,
}

#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(default)]
struct Saved {
    #[serde(flatten)]
    preferences: Preferences,
    delivered: BTreeMap<u64, NaiveDate>,
    delivered_tasks: BTreeMap<String, NaiveDate>,
}

#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(default)]
pub(crate) struct Preferences {
    reminders: Vec<Reminder>,
    alarm_seconds: u16,
    autostart: bool,
    pub(crate) tray: bool,
    startup: Startup,
}

#[derive(Clone, Copy, Default, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
enum Startup {
    #[default]
    Window,
    Tray,
}

#[derive(Clone, Deserialize, Serialize)]
struct Reminder {
    id: u64,
    kind: ReminderKind,
    time: String,
    weekdays: Vec<u32>,
    enabled: bool,
    #[serde(default)]
    urgent: bool,
    #[serde(default)]
    space: Space,
}

#[derive(Clone, Copy, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
enum ReminderKind {
    Study,
    Goals,
}

impl Reminder {
    fn same_schedule(&self, other: &Self) -> bool {
        self.id == other.id
            && self.kind == other.kind
            && self.space == other.space
            && self.time == other.time
            && self.weekdays == other.weekdays
    }
}

impl Saved {
    fn replace_preferences(&mut self, preferences: Preferences) {
        self.delivered.retain(|id, _| {
            self.preferences.reminders.iter().any(|previous| {
                previous.id == *id
                    && preferences
                        .reminders
                        .iter()
                        .any(|reminder| previous.same_schedule(reminder))
            })
        });
        self.preferences = preferences;
    }
}

fn validate_alarm_seconds(seconds: u16) -> Result<()> {
    match seconds {
        0 | 10 | 30 | 60 | 180 | 300 => Ok(()),
        _ => Err("Duração do despertador inválida.".into()),
    }
}

impl Preferences {
    fn validate(&mut self) -> Result<()> {
        validate_alarm_seconds(self.alarm_seconds)?;
        let mut ids = HashSet::new();
        for reminder in &mut self.reminders {
            if reminder.id == 0
                || reminder.id >= 1 << 53
                || !ids.insert(reminder.id)
                || !valid_time(&reminder.time)
            {
                return Err("Lembrete inválido. Use um horário no formato HH:MM.".into());
            }
            reminder.weekdays.sort_unstable();
            if !valid_weekdays(&reminder.weekdays) {
                return Err("Selecione pelo menos um dia da semana para cada lembrete.".into());
            }
        }
        if !self.tray {
            self.startup = Startup::Window;
        }
        Ok(())
    }
}

impl PreferencesState {
    pub(crate) fn open(path: PathBuf) -> Self {
        let (saved, warning) = match Self::read(&path) {
            Ok(saved) => (saved, None),
            Err(error) => {
                eprintln!("Não foi possível ler as configurações do Horas. {error}");
                (Saved::default(), Some(set_aside(&path)))
            }
        };
        Self(Mutex::new(PreferencesFile {
            path,
            saved,
            warning,
        }))
    }

    fn read(path: &Path) -> Result<Saved> {
        let mut saved: Saved = match File::open(path) {
            Ok(file) => serde_json::from_reader(file).map_err(|error| error.to_string())?,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Saved::default(),
            Err(error) => return Err(error.to_string()),
        };
        saved.preferences.validate()?;
        Ok(saved)
    }

    pub(crate) fn tray_enabled(&self) -> bool {
        self.0.lock().is_ok_and(|file| file.saved.preferences.tray)
    }

    pub(crate) fn starts_hidden(&self) -> bool {
        self.0.lock().is_ok_and(|file| {
            let prefs = &file.saved.preferences;
            prefs.autostart && prefs.tray && prefs.startup == Startup::Tray
        })
    }
}

// Os lembretes ilegíveis saem do caminho da próxima gravação e continuam disponíveis para recuperação.
fn set_aside(path: &Path) -> String {
    let name = format!(
        "preferencias-ilegiveis-{}.json",
        Local::now().format("%Y%m%d-%H%M%S-%f")
    );
    let kept = path.with_file_name(name);
    match fs::rename(path, &kept) {
        Ok(()) => format!(
            "Não foi possível ler as preferências, e os lembretes estão desligados. O arquivo anterior foi guardado em {}.",
            kept.display()
        ),
        Err(error) => format!(
            "Não foi possível ler as preferências em {}, e os lembretes estão desligados. {error}",
            path.display()
        ),
    }
}

fn write(path: &Path, saved: &Saved) -> Result<()> {
    let save = || -> std::result::Result<(), Box<dyn std::error::Error>> {
        let dir = path
            .parent()
            .ok_or("Pasta de configurações indisponível.")?;
        fs::create_dir_all(dir)?;
        let mut file = tempfile::NamedTempFile::new_in(dir)?;
        serde_json::to_writer(file.as_file_mut(), saved)?;
        file.as_file().sync_all()?;
        file.persist(path)?;
        Ok(())
    };
    save().map_err(|error| format!("Não foi possível salvar as configurações. {error}"))
}

#[tauri::command]
pub(crate) fn preferences(app: AppHandle, state: State<PreferencesState>) -> Result<Preferences> {
    let file = state.0.lock().map_err(|_| "Configurações indisponíveis.")?;
    let mut preferences = file.saved.preferences.clone();
    preferences.autostart = app
        .autolaunch()
        .is_enabled()
        .map_err(|error| error.to_string())?;
    Ok(preferences)
}

#[tauri::command]
pub(crate) fn preferences_warning(state: State<PreferencesState>) -> Result<Option<String>> {
    let file = state.0.lock().map_err(|_| "Configurações indisponíveis.")?;
    Ok(file.warning.clone())
}

#[tauri::command]
pub(crate) fn save_preferences(
    app: AppHandle,
    state: State<PreferencesState>,
    mut preferences: Preferences,
) -> Result<Preferences> {
    preferences.validate()?;
    let mut file = state.0.lock().map_err(|_| "Configurações indisponíveis.")?;
    let launcher = app.autolaunch();
    let was_enabled = launcher.is_enabled().map_err(|error| error.to_string())?;
    let had_tray = app.tray_by_id(crate::TRAY_ID).is_some();
    if preferences.tray && !had_tray {
        crate::create_tray(&app)?;
    }
    let update = (|| {
        if preferences.autostart != was_enabled {
            let result = if preferences.autostart {
                launcher.enable()
            } else {
                launcher.disable()
            };
            result.map_err(|error| {
                format!("Não foi possível ajustar a inicialização automática. {error}")
            })?;
        }
        let mut saved = file.saved.clone();
        saved.replace_preferences(preferences.clone());
        write(&file.path, &saved)?;
        file.saved = saved;
        Ok(())
    })();
    match update {
        Ok(()) => {
            if !preferences.tray && had_tray {
                app.remove_tray_by_id(crate::TRAY_ID);
            }
            Ok(preferences)
        }
        Err(error) => {
            if preferences.tray && !had_tray {
                app.remove_tray_by_id(crate::TRAY_ID);
            }
            if preferences.autostart != was_enabled {
                let rollback = if was_enabled {
                    launcher.enable()
                } else {
                    launcher.disable()
                };
                if let Err(rollback) = rollback {
                    return Err(format!(
                        "{error} Não foi possível restaurar a inicialização anterior. {rollback}"
                    ));
                }
            }
            Err(error)
        }
    }
}

#[cfg(target_os = "linux")]
fn notify(title: &str, body: &str) -> Result<()> {
    notify_rust::Notification::new()
        .appname("Horas")
        .icon("horas")
        .summary(title)
        .body(&escape_markup(body))
        .show()
        .map(|_| ())
        .map_err(|error| format!("Não foi possível enviar a notificação ao sistema. {error}"))
}

#[cfg(not(target_os = "linux"))]
fn notify(_: &str, _: &str) -> Result<()> {
    Err("As notificações do Horas estão disponíveis no Linux.".into())
}

#[tauri::command]
pub(crate) async fn test_notification(app: AppHandle, alarm_seconds: Option<u16>) -> Result<()> {
    if let Some(seconds) = alarm_seconds {
        validate_alarm_seconds(seconds)?;
        return app
            .emit_to(
                "main",
                "alarm",
                ("Teste de som", "Este é o som do despertador.", seconds),
            )
            .map_err(|error| error.to_string());
    }
    tauri::async_runtime::spawn_blocking(|| notify("Horas", "Seus lembretes podem aparecer aqui."))
        .await
        .map_err(|error| error.to_string())?
}

fn due(saved: &Saved, now: DateTime<Local>) -> Vec<Reminder> {
    let time = now.format("%H:%M").to_string();
    let weekday = now.weekday().number_from_monday();
    let day = now.date_naive();
    saved
        .preferences
        .reminders
        .iter()
        .filter(|reminder| {
            reminder.enabled
                && reminder.time == time
                && reminder.weekdays.contains(&weekday)
                && saved
                    .delivered
                    .get(&reminder.id)
                    .is_none_or(|last| *last < day)
        })
        .cloned()
        .collect()
}

fn next_delivery(previous: i64, current: i64, retry_at: Option<i64>) -> Option<i64> {
    if !(1..=5).contains(&(current - previous)) {
        None
    } else if previous.div_euclid(60) != current.div_euclid(60) {
        Some(current)
    } else {
        retry_at
    }
}

pub(crate) fn schedule(app: AppHandle) {
    if !cfg!(target_os = "linux") {
        return;
    }
    thread::spawn(move || {
        let mut previous = Local::now().timestamp();
        let mut retry_at = None;
        loop {
            thread::sleep(Duration::from_secs(1));
            let now = Local::now();
            retry_at = next_delivery(previous, now.timestamp(), retry_at);
            previous = now.timestamp();
            if retry_at.is_some_and(|at| at <= previous) {
                retry_at = None;
                if let Err(error) = deliver(&app, now) {
                    eprintln!("{error}");
                    previous = Local::now().timestamp();
                    let retry = previous + 5;
                    if previous >= now.timestamp()
                        && retry.div_euclid(60) == now.timestamp().div_euclid(60)
                    {
                        retry_at = Some(retry);
                    }
                }
            }
        }
    });
}

fn alert(app: &AppHandle, title: &str, body: &str, urgent: bool) -> Result<()> {
    if !urgent {
        return notify(title, body);
    }
    let state = app.state::<PreferencesState>();
    let seconds = state
        .0
        .lock()
        .map_err(|_| "Configurações indisponíveis.")?
        .saved
        .preferences
        .alarm_seconds;
    crate::show_main(app);
    app.emit_to("main", "alarm", (title, body, seconds))
        .map_err(|error| error.to_string())
}

fn deliver(app: &AppHandle, now: DateTime<Local>) -> Result<()> {
    let state = app.state::<PreferencesState>();
    let reminder_result = send_due(&state, now, |reminder| match reminder.kind {
        ReminderKind::Study => alert(
            app,
            match reminder.space {
                Space::Study => "Hora de estudar",
                Space::Work => "Hora de trabalhar",
            },
            "Abra o Horas para começar uma sessão.",
            reminder.urgent,
        ),
        ReminderKind::Goals => {
            let app_state = app.state::<App>();
            let goals = {
                let spaces = app_state.0.lock().map_err(|_| "Estado indisponível.")?;
                let store = spaces.store(reminder.space);
                store.data.pending_goals(now.date_naive(), store.elapsed())
            };
            if goals.is_empty() {
                return Ok(());
            }
            let body = goals
                .iter()
                .map(|(name, seconds)| format!("{name} · faltam {} min", seconds.div_ceil(60)))
                .collect::<Vec<_>>()
                .join("\n");
            alert(
                app,
                &reminder.space.title("Metas pendentes"),
                &body,
                reminder.urgent,
            )
        }
    });
    let mut result = reminder_result;
    for space in [Space::Study, Space::Work] {
        let tasks = {
            let app_state = app.state::<App>();
            let spaces = app_state.0.lock().map_err(|_| "Estado indisponível.")?;
            tagged_tasks(space, spaces.store(space).data.due_tasks(now))
        };
        let sent = send_due_tasks(&state, now, tasks, |title, urgent| {
            alert(app, &space.title("Afazer pendente"), &title, urgent)
        });
        result = result.and(sent);
    }
    result
}

/// Os dois bancos numeram os afazeres a partir de 1. O prefixo separa os avisos já entregues.
fn tagged_tasks(space: Space, tasks: Vec<(String, String, bool)>) -> Vec<(String, String, bool)> {
    match space {
        Space::Study => tasks,
        Space::Work => tasks
            .into_iter()
            .map(|(source, title, urgent)| (format!("trabalho:{source}"), title, urgent))
            .collect(),
    }
}

fn escape_markup(value: &str) -> String {
    value
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}

fn send_due_tasks(
    state: &PreferencesState,
    now: DateTime<Local>,
    tasks: Vec<(String, String, bool)>,
    mut send: impl FnMut(String, bool) -> Result<()>,
) -> Result<()> {
    let day = now.date_naive();
    let time = now.format("%H:%M").to_string();
    let pending = {
        let file = state.0.lock().map_err(|_| "Configurações indisponíveis.")?;
        tasks
            .into_iter()
            .filter(|(source, _, _)| {
                let key = format!("{source}:{time}");
                file.saved
                    .delivered_tasks
                    .get(&key)
                    .is_none_or(|last| *last < day)
            })
            .collect::<Vec<_>>()
    };
    let mut failure = None;
    for (source, title, urgent) in pending {
        if let Err(error) = send(title, urgent) {
            failure = Some(error);
            continue;
        }
        let mut file = state.0.lock().map_err(|_| "Configurações indisponíveis.")?;
        file.saved.delivered_tasks.retain(|_, date| *date >= day);
        file.saved
            .delivered_tasks
            .insert(format!("{source}:{time}"), day);
        if let Err(error) = write(&file.path, &file.saved) {
            failure = Some(error);
        }
    }
    failure.map_or(Ok(()), Err)
}

fn send_due(
    state: &PreferencesState,
    now: DateTime<Local>,
    mut send: impl FnMut(&Reminder) -> Result<()>,
) -> Result<()> {
    let reminders = due(
        &state
            .0
            .lock()
            .map_err(|_| "Configurações indisponíveis.")?
            .saved,
        now,
    );
    let mut failure = None;
    for reminder in reminders {
        if let Err(error) = send(&reminder) {
            failure = Some(error);
            continue;
        }
        let mut file = state.0.lock().map_err(|_| "Configurações indisponíveis.")?;
        if file
            .saved
            .preferences
            .reminders
            .iter()
            .any(|current| current.same_schedule(&reminder))
        {
            // Evita repetir nesta execução mesmo se a gravação falhar.
            file.saved.delivered.insert(reminder.id, now.date_naive());
            if let Err(error) = write(&file.path, &file.saved) {
                failure = Some(error);
            }
        }
    }
    failure.map_or(Ok(()), Err)
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;

    #[test]
    fn preferences_roundtrip_deduplication_and_startup_defaults() {
        let day = Local
            .with_ymd_and_hms(2026, 12, 7, 18, 30, 0)
            .single()
            .unwrap();
        let mut saved: Saved = serde_json::from_str(r#"{"startup":"tray","reminders":[{"id":1,"kind":"study","time":"18:30","weekdays":[1],"enabled":true}]}"#).unwrap();
        assert_eq!(due(&saved, day).len(), 1);
        assert!(saved.preferences.reminders[0].space == Space::Study);
        saved.preferences.validate().unwrap();
        assert!(saved.preferences.startup == Startup::Window);
        saved.delivered.insert(1, day.date_naive());
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("preferencias.json");
        write(&path, &saved).unwrap();
        let state = PreferencesState::open(path);
        assert!(due(&state.0.lock().unwrap().saved, day).is_empty());
    }

    #[test]
    fn unreadable_preferences_are_kept_aside_before_the_next_write() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("preferencias.json");
        let original = r#"{"reminders":[{"id":1,"kind":"futuro","time":"18:30","weekdays":[1],"enabled":true}]}"#;
        fs::write(&path, original).unwrap();
        let state = PreferencesState::open(path.clone());
        assert!(state.0.lock().unwrap().warning.is_some());
        send_due_tasks(
            &state,
            Local::now(),
            vec![("1".into(), "Ler capítulo".into(), false)],
            |_, _| Ok(()),
        )
        .unwrap();
        let kept = fs::read_dir(dir.path())
            .unwrap()
            .map(|entry| entry.unwrap().path())
            .find(|entry| *entry != path)
            .unwrap();
        assert_eq!(fs::read_to_string(kept).unwrap(), original);
        assert!(PreferencesState::open(path)
            .0
            .lock()
            .unwrap()
            .warning
            .is_none());
    }

    #[test]
    fn both_spaces_notify_tasks_that_share_a_number() {
        let dir = tempfile::tempdir().unwrap();
        let state = PreferencesState::open(dir.path().join("preferencias.json"));
        let now = Local::now();
        let mut sent = Vec::new();
        for _ in 0..2 {
            for space in [Space::Study, Space::Work] {
                let tasks = tagged_tasks(space, vec![("1".into(), "Revisar".into(), false)]);
                send_due_tasks(&state, now, tasks, |_, _| {
                    sent.push(space.title("Afazer pendente"));
                    Ok(())
                })
                .unwrap();
            }
        }
        assert_eq!(sent, ["Afazer pendente", "Afazer pendente · Trabalho"]);
        let file = state.0.lock().unwrap();
        let time = now.format("%H:%M");
        assert!(file
            .saved
            .delivered_tasks
            .contains_key(&format!("1:{time}")));
    }

    #[test]
    fn scheduler_only_considers_the_minute_just_entered() {
        assert_eq!(next_delivery(59, 61, None), Some(61));
        assert_eq!(next_delivery(61, 62, None), None);
        assert_eq!(next_delivery(61, 62, Some(66)), Some(66));
        assert_eq!(next_delivery(65, 66, Some(66)), Some(66));
        assert_eq!(next_delivery(61, 75, Some(66)), None);
        assert_eq!(next_delivery(61, 59, Some(66)), None);
        assert_eq!(next_delivery(119, 120, Some(119)), Some(120));
    }

    #[test]
    fn failed_notification_can_retry_without_repeating_a_success() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("preferencias.json");
        let saved = serde_json::from_str(
            r#"{"reminders":[
            {"id":1,"kind":"study","time":"18:30","weekdays":[1],"enabled":true},
            {"id":2,"kind":"goals","time":"18:30","weekdays":[1],"enabled":true}
        ]}"#,
        )
        .unwrap();
        write(&path, &saved).unwrap();
        let state = PreferencesState::open(path.clone());
        let day = Local
            .with_ymd_and_hms(2026, 12, 7, 18, 30, 0)
            .single()
            .unwrap();
        assert!(send_due(&state, day, |reminder| {
            if reminder.id == 1 {
                Err("Serviço indisponível.".into())
            } else {
                Ok(())
            }
        })
        .is_err());
        assert_eq!(
            due(&PreferencesState::read(&path).unwrap(), day)
                .iter()
                .map(|r| r.id)
                .collect::<Vec<_>>(),
            [1]
        );
        send_due(&state, day, |reminder| {
            assert_eq!(reminder.id, 1);
            Ok(())
        })
        .unwrap();
        assert!(due(&PreferencesState::read(&path).unwrap(), day).is_empty());
    }

    #[test]
    fn task_notifications_retry_only_failures_and_track_schedule_per_day() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("preferencias.json");
        write(&path, &Saved::default()).unwrap();
        let state = PreferencesState::open(path.clone());
        let day = Local
            .with_ymd_and_hms(2026, 12, 7, 18, 30, 0)
            .single()
            .unwrap();
        let tasks = vec![
            ("1".to_owned(), "Ler capítulo".to_owned(), false),
            ("2".to_owned(), "Tarefa <importante>".to_owned(), false),
        ];
        let mut received = Vec::new();
        assert!(send_due_tasks(&state, day, tasks.clone(), |title, _| {
            received.push(title.clone());
            if title.starts_with("Ler") {
                Ok(())
            } else {
                Err("Serviço indisponível.".into())
            }
        })
        .is_err());
        assert_eq!(received, ["Ler capítulo", "Tarefa <importante>"]);
        let mut retried = Vec::new();
        send_due_tasks(&state, day, tasks.clone(), |title, _| {
            retried.push(title);
            Ok(())
        })
        .unwrap();
        assert_eq!(retried, ["Tarefa <importante>"]);
        let mut duplicate = Vec::new();
        send_due_tasks(&state, day, tasks.clone(), |title, _| {
            duplicate.push(title);
            Ok(())
        })
        .unwrap();
        assert!(duplicate.is_empty());
        let next_day = day + chrono::Duration::days(1);
        let mut next = Vec::new();
        send_due_tasks(&state, next_day, tasks, |title, _| {
            next.push(title);
            Ok(())
        })
        .unwrap();
        assert_eq!(next.len(), 2);
        let saved = PreferencesState::read(&path).unwrap();
        assert_eq!(saved.delivered_tasks.len(), 2);
    }

    #[test]
    fn task_step_notifications_retry_independently_and_keep_deliveries_across_reopen() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("preferencias.json");
        write(&path, &Saved::default()).unwrap();
        let state = PreferencesState::open(path.clone());
        let day = Local
            .with_ymd_and_hms(2026, 12, 7, 18, 30, 0)
            .single()
            .unwrap();
        let tasks = vec![
            ("1".into(), "Escovar os dentes".into(), false),
            (
                "1:step:0:Escovar".into(),
                "Escovar os dentes · Escovar".into(),
                false,
            ),
            (
                "1:step:0:Fio dental".into(),
                "Escovar os dentes · Fio dental".into(),
                true,
            ),
        ];

        let mut sent = Vec::new();
        assert!(
            send_due_tasks(&state, day, tasks.clone(), |message, urgent| {
                assert_eq!(urgent, message.ends_with("Fio dental"));
                sent.push(message.clone());
                if message.ends_with("Fio dental") {
                    Err("Serviço indisponível.".into())
                } else {
                    Ok(())
                }
            })
            .is_err()
        );
        assert_eq!(sent.len(), 3);
        let saved = PreferencesState::read(&path).unwrap();
        assert_eq!(saved.delivered_tasks.len(), 2);
        assert!(saved.delivered_tasks.contains_key("1:18:30"));
        assert!(saved.delivered_tasks.contains_key("1:step:0:Escovar:18:30"));

        let reopened_after_failure = PreferencesState::open(path.clone());
        let mut retried = Vec::new();
        send_due_tasks(&reopened_after_failure, day, tasks.clone(), |message, _| {
            retried.push(message);
            Ok(())
        })
        .unwrap();
        assert_eq!(retried, ["Escovar os dentes · Fio dental"]);

        let reopened = PreferencesState::open(path.clone());
        let mut duplicate = Vec::new();
        send_due_tasks(&reopened, day, tasks.clone(), |message, _| {
            duplicate.push(message);
            Ok(())
        })
        .unwrap();
        assert!(duplicate.is_empty());

        let next_day = day + chrono::Duration::days(1);
        let mut next_day_sent = Vec::new();
        send_due_tasks(&reopened, next_day, tasks, |message, _| {
            next_day_sent.push(message);
            Ok(())
        })
        .unwrap();
        assert_eq!(next_day_sent.len(), 3);
        let saved = PreferencesState::read(&path).unwrap();
        assert_eq!(saved.delivered_tasks.len(), 3);
        assert!(saved
            .delivered_tasks
            .values()
            .all(|delivered_day| *delivered_day == next_day.date_naive()));
    }

    #[test]
    fn string_parent_source_preserves_existing_delivery_keys() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("preferencias.json");
        let day = Local
            .with_ymd_and_hms(2026, 12, 7, 18, 30, 0)
            .single()
            .unwrap();
        let mut saved = Saved::default();
        saved
            .delivered_tasks
            .insert("7:18:30".into(), day.date_naive());
        write(&path, &saved).unwrap();
        let state = PreferencesState::open(path);

        let mut sent = Vec::new();
        send_due_tasks(
            &state,
            day,
            vec![("7".into(), "Comprar pão".into(), false)],
            |message, _| {
                sent.push(message);
                Ok(())
            },
        )
        .unwrap();

        assert!(sent.is_empty());
    }

    #[test]
    fn alarm_defaults_to_manual_stop_without_changing_old_reminders() {
        let mut prefs: Preferences = serde_json::from_str(r#"{"reminders":[{"id":1,"kind":"study","time":"09:00","weekdays":[1],"enabled":true}]}"#).unwrap();
        assert_eq!(prefs.alarm_seconds, 0);
        assert!(!prefs.reminders[0].urgent);
        prefs.alarm_seconds = 10;
        prefs.reminders[0].urgent = true;
        prefs.validate().unwrap();
        prefs.alarm_seconds = 65535;
        assert!(prefs.validate().is_err());
    }

    #[test]
    fn task_notification_titles_escape_markup() {
        assert_eq!(escape_markup("A & B <C>"), "A &amp; B &lt;C&gt;");
    }

    #[test]
    fn replacing_a_reminder_does_not_inherit_its_previous_delivery() {
        let mut saved: Saved = serde_json::from_str(
            r#"{"reminders":[
            {"id":1,"kind":"study","time":"09:00","weekdays":[1],"enabled":true},
            {"id":2,"kind":"study","time":"18:30","weekdays":[1],"enabled":true}
        ],"delivered":{"1":"2026-12-07","2":"2026-12-07"}}"#,
        )
        .unwrap();
        let mut prefs = saved.preferences.clone();
        prefs.reminders[0].enabled = false;
        prefs.reminders[1].kind = ReminderKind::Goals;
        saved.replace_preferences(prefs);
        let day = Local
            .with_ymd_and_hms(2026, 12, 7, 18, 30, 0)
            .single()
            .unwrap();
        assert!(saved.delivered.contains_key(&1));
        assert_eq!(
            due(&saved, day).iter().map(|r| r.id).collect::<Vec<_>>(),
            [2]
        );
    }
}
