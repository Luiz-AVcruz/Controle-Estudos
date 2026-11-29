use crate::{study::Result, App};
use chrono::{DateTime, Datelike, Local, NaiveDate, NaiveTime};
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, HashSet},
    fs::{self, File},
    path::{Path, PathBuf},
    sync::Mutex,
    thread,
    time::Duration,
};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_autostart::ManagerExt;

pub(crate) struct PreferencesState(Mutex<PreferencesFile>);

struct PreferencesFile {
    path: PathBuf,
    saved: Saved,
}

#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(default)]
struct Saved {
    #[serde(flatten)]
    preferences: Preferences,
    delivered: BTreeMap<u64, NaiveDate>,
}

#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(default)]
pub(crate) struct Preferences {
    reminders: Vec<Reminder>,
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
}

#[derive(Clone, Copy, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
enum ReminderKind {
    Study,
    Goals,
}

impl Preferences {
    fn validate(&mut self) -> Result<()> {
        let mut ids = HashSet::new();
        for reminder in &mut self.reminders {
            let time = NaiveTime::parse_from_str(&reminder.time, "%H:%M");
            if reminder.id == 0
                || reminder.id >= 1 << 53
                || !ids.insert(reminder.id)
                || !time.is_ok_and(|time| time.format("%H:%M").to_string() == reminder.time)
            {
                return Err("Lembrete inválido. Use um horário no formato HH:MM.".into());
            }
            reminder.weekdays.sort_unstable();
            if reminder.weekdays.is_empty()
                || reminder.weekdays.iter().any(|day| !(1..=7).contains(day))
                || reminder.weekdays.windows(2).any(|days| days[0] == days[1])
            {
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
        let saved = Self::read(&path).unwrap_or_else(|error| {
            eprintln!("Não foi possível ler as configurações do Horas. {error}");
            Saved::default()
        });
        Self(Mutex::new(PreferencesFile { path, saved }))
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
        saved.preferences = preferences.clone();
        saved.delivered.retain(|id, _| {
            preferences
                .reminders
                .iter()
                .any(|reminder| reminder.id == *id)
        });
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
        .body(body)
        .show()
        .map(|_| ())
        .map_err(|error| format!("Não foi possível enviar a notificação ao sistema. {error}"))
}

#[cfg(not(target_os = "linux"))]
fn notify(_: &str, _: &str) -> Result<()> {
    Err("As notificações do Horas estão disponíveis no Linux.".into())
}

#[tauri::command]
pub(crate) async fn test_notification() -> Result<()> {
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

fn entered_minute(previous: i64, current: i64) -> bool {
    (1..=5).contains(&(current - previous)) && previous.div_euclid(60) != current.div_euclid(60)
}

pub(crate) fn schedule(app: AppHandle) {
    thread::spawn(move || {
        let mut previous = Local::now().timestamp();
        loop {
            thread::sleep(Duration::from_secs(1));
            let now = Local::now();
            let entered = entered_minute(previous, now.timestamp());
            previous = now.timestamp();
            if entered {
                if let Err(error) = deliver(&app, now) {
                    eprintln!("{error}");
                }
            }
        }
    });
}

fn deliver(app: &AppHandle, now: DateTime<Local>) -> Result<()> {
    let state = app.state::<PreferencesState>();
    let reminders = {
        let mut file = state.0.lock().map_err(|_| "Configurações indisponíveis.")?;
        let reminders = due(&file.saved, now);
        if reminders.is_empty() {
            return Ok(());
        }
        let mut saved = file.saved.clone();
        for reminder in &reminders {
            saved.delivered.insert(reminder.id, now.date_naive());
        }
        write(&file.path, &saved)?;
        file.saved = saved;
        reminders
    };
    let mut failure = None;
    for reminder in reminders {
        let result = match reminder.kind {
            ReminderKind::Study => {
                notify("Hora de estudar", "Abra o Horas para começar uma sessão.")
            }
            ReminderKind::Goals => {
                let app_state = app.state::<App>();
                let goals = {
                    let store = app_state.0.lock().map_err(|_| "Estado indisponível.")?;
                    let live = store.running.map_or(0, |since| since.elapsed().as_secs());
                    store.data.pending_goals(now.date_naive(), live)
                };
                if goals.is_empty() {
                    continue;
                }
                let body = goals
                    .iter()
                    .map(|(name, seconds)| {
                        // A especificação de notificações permite markup no corpo.
                        let name = name
                            .replace('&', "&amp;")
                            .replace('<', "&lt;")
                            .replace('>', "&gt;");
                        format!("{name} · faltam {} min", seconds.div_ceil(60))
                    })
                    .collect::<Vec<_>>()
                    .join("\n");
                notify("Metas pendentes", &body)
            }
        };
        if let Err(error) = result {
            failure = Some(error);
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
    fn scheduler_only_considers_the_minute_just_entered() {
        assert!(entered_minute(59, 61));
        assert!(!entered_minute(61, 62));
        assert!(!entered_minute(59, 75));
        assert!(!entered_minute(61, 59));
    }
}
