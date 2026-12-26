#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod finance;
mod preferences;
mod review_commands;
mod schedule;
mod storage;
mod study;

use chrono::NaiveDate;
use preferences::PreferencesState;
use review_commands::ReviewEditor;
use std::{
    collections::BTreeSet,
    fs::File,
    path::{Path, PathBuf},
    sync::Mutex,
    time::Instant,
};
use study::{Action, Data, Result};
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::TrayIconBuilder,
    webview::{PermissionKind, PermissionResponse},
    AppHandle, Emitter, Manager, RunEvent, State, WebviewWindow, WindowEvent, Wry,
};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

const TRAY_ID: &str = "horas";

// Sinais POSIX usados pelo Linux ao encerrar a sessão ou o processo.
#[cfg(target_os = "linux")]
const SIGHUP: i32 = 1;
#[cfg(target_os = "linux")]
const SIGINT: i32 = 2;
#[cfg(target_os = "linux")]
const SIGTERM: i32 = 15;

const TICK: std::time::Duration = std::time::Duration::from_secs(10);

struct App(Mutex<Store>);

// Itens do menu da bandeja que acompanham a sessão aberta.
#[derive(Default)]
struct SessionMenu(Mutex<Option<(MenuItem<Wry>, MenuItem<Wry>)>>);

struct Store {
    path: PathBuf,
    backups: PathBuf,
    data: Data,
    running: Option<Instant>,
    review_days: BTreeSet<NaiveDate>,
}

#[derive(Clone, serde::Serialize)]
struct Snapshot {
    data: Data,
    interrupted: bool,
    elapsed: u64,
    today: String,
    review_days: BTreeSet<NaiveDate>,
}

impl Store {
    fn pause_if_running(&mut self) -> Result<()> {
        if self.running.is_some() {
            self.apply(Action::Pause)?;
        }
        Ok(())
    }

    fn interrupted(&self) -> bool {
        let started = self.data.active.as_ref().and_then(|a| a.started);
        started.is_some() && self.running.is_none()
    }

    /// Resumo da sessão para a janela e a bandeja, com a ação oferecida no menu.
    fn session_status(&self) -> Option<(String, &'static str)> {
        let (subject, seconds) = self.data.open_session()?;
        let live = self.running.map_or(0, |start| start.elapsed().as_secs());
        let minutes = (seconds + live) / 60;
        let time = match (minutes / 60, minutes % 60) {
            (0, minutes) => format!("{minutes} min"),
            (hours, 0) => format!("{hours} h"),
            (hours, minutes) => format!("{hours} h {minutes} min"),
        };
        let (state, action) = if self.interrupted() {
            (" · interrompida", "Recuperar sessão…")
        } else if self.running.is_some() {
            ("", "Pausar")
        } else {
            (" · em pausa", "Retomar")
        };
        Some((format!("{subject} · {time}{state}"), action))
    }

    fn snapshot(&self) -> Snapshot {
        Snapshot {
            data: self.data.clone(),
            interrupted: self.interrupted(),
            elapsed: self.running.map_or(0, |start| start.elapsed().as_secs()),
            today: chrono::Local::now().date_naive().to_string(),
            review_days: self.review_days.clone(),
        }
    }

    /// Grava só quando a operação informa que mudou alguma coisa.
    fn change(&mut self, edit: impl FnOnce(&mut Data) -> Result<bool>) -> Result<Option<Snapshot>> {
        let mut data = self.data.clone();
        if !edit(&mut data)? {
            return Ok(None);
        }
        storage::save(&self.path, &data)?;
        self.data = data;
        Ok(Some(self.snapshot()))
    }

    fn apply(&mut self, action: Action) -> Result<Snapshot> {
        let mut data = self.data.clone();
        let at = Instant::now();
        let elapsed = self.running.map(|start| at.duration_since(start).as_secs());
        data.apply(action, chrono::Local::now(), elapsed)?;
        storage::save(&self.path, &data)?;
        if self.data.active != data.active {
            self.running = data.active.as_ref().and_then(|a| a.started.map(|_| at));
        }
        self.data = data;
        Ok(self.snapshot())
    }
}

/// Atualiza o título da janela e o menu da bandeja. Roda na thread principal para manter a ordem.
fn refresh_session(app: &AppHandle) {
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        let Some(state) = handle.try_state::<App>() else {
            return;
        };
        let Ok(status) = state.0.lock().map(|store| store.session_status()) else {
            return;
        };
        if let Some(window) = handle.get_webview_window("main") {
            let title = status
                .as_ref()
                .map_or("Horas".into(), |(text, _)| format!("{text} · Horas"));
            if window.title().is_ok_and(|current| current != title) {
                let _ = window.set_title(&title);
            }
        }
        let items = handle
            .state::<SessionMenu>()
            .0
            .lock()
            .ok()
            .and_then(|i| i.clone());
        if let Some((summary, toggle)) = items {
            let enabled = status.is_some();
            let (text, action) = status.unwrap_or(("Nenhuma sessão aberta".into(), "Pausar"));
            if summary.text().is_ok_and(|current| current != text) {
                let _ = summary.set_text(text);
            }
            if toggle.text().is_ok_and(|current| current != action) {
                let _ = toggle.set_text(action);
            }
            let _ = toggle.set_enabled(enabled);
        }
    });
}

/// Pausa ou retoma pela bandeja e devolve o novo estado à janela.
fn toggle_session(app: &AppHandle) {
    let result = {
        let state = app.state::<App>();
        let Ok(mut store) = state.0.lock() else {
            return;
        };
        if store.interrupted() {
            None
        } else {
            let action = if store.running.is_some() {
                Action::Pause
            } else {
                Action::Resume
            };
            Some(store.apply(action))
        }
    };
    match result {
        None => show_main(app),
        Some(Ok(snapshot)) => {
            let _ = app.emit("session-changed", snapshot);
            refresh_session(app);
        }
        Some(Err(error)) => {
            show_main(app);
            let _ = app.emit("close-error", error);
        }
    }
}

fn show_main(app: &AppHandle) {
    // Sem os dados abertos, só o aviso de falha fica na tela.
    if app.try_state::<App>().is_none() {
        return;
    }
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

#[cfg(target_os = "linux")]
fn tray_host_available() -> bool {
    use gio::glib::variant::ToVariant;
    let Ok(bus) = gio::bus_get_sync(gio::BusType::Session, gio::Cancellable::NONE) else {
        return false;
    };
    bus.call_sync(
        Some("org.kde.StatusNotifierWatcher"),
        "/StatusNotifierWatcher",
        "org.freedesktop.DBus.Properties",
        "Get",
        Some(
            &(
                "org.kde.StatusNotifierWatcher",
                "IsStatusNotifierHostRegistered",
            )
                .to_variant(),
        ),
        None,
        gio::DBusCallFlags::NO_AUTO_START,
        500,
        gio::Cancellable::NONE,
    )
    .ok()
    .and_then(|reply| reply.get::<(gio::glib::Variant,)>())
    .and_then(|(value,)| value.get::<bool>())
    .unwrap_or(false)
}

#[cfg(not(target_os = "linux"))]
fn tray_host_available() -> bool {
    true
}

fn create_tray(app: &AppHandle) -> Result<()> {
    if !tray_host_available() {
        return Err("A bandeja do sistema está indisponível.".into());
    }
    let build = || -> tauri::Result<()> {
        let open = MenuItem::with_id(app, "horas-open", "Abrir Horas", true, None::<&str>)?;
        let exit = MenuItem::with_id(app, "horas-quit", "Sair", true, None::<&str>)?;
        let summary = MenuItem::new(app, "Nenhuma sessão aberta", false, None::<&str>)?;
        let toggle = MenuItem::with_id(app, "horas-toggle", "Pausar", false, None::<&str>)?;
        let separator = PredefinedMenuItem::separator(app)?;
        let menu = Menu::with_items(app, &[&summary, &toggle, &separator, &open, &exit])?;
        let mut tray = TrayIconBuilder::with_id(TRAY_ID)
            .menu(&menu)
            .tooltip("Horas");
        if let Some(icon) = app.default_window_icon() {
            tray = tray.icon(icon.clone());
        }
        tray.build(app)?;
        if let Ok(mut items) = app.state::<SessionMenu>().0.lock() {
            *items = Some((summary, toggle));
        }
        refresh_session(app);
        Ok(())
    };
    build().map_err(|error| format!("Não foi possível abrir a bandeja. {error}"))
}

#[tauri::command]
fn snapshot(app: State<App>, editor: State<ReviewEditor>) -> Result<Snapshot> {
    // A interface pede o estado ao carregar. Uma revisão aberta antes de recarregar já não existe.
    review_commands::close_review(editor);
    Ok(app.0.lock().map_err(|_| "Estado indisponível.")?.snapshot())
}

#[tauri::command]
fn apply(handle: AppHandle, app: State<App>, action: Action) -> Result<Snapshot> {
    let snapshot = app
        .0
        .lock()
        .map_err(|_| "Estado indisponível.")?
        .apply(action)?;
    refresh_session(&handle);
    Ok(snapshot)
}

#[tauri::command]
fn backup(app: State<App>) -> Result<String> {
    let store = app.0.lock().map_err(|_| "Estado indisponível.")?;
    Ok(storage::backup(&store.path, &store.backups)?
        .display()
        .to_string())
}

#[tauri::command]
async fn restore(window: WebviewWindow) -> Result<Option<Snapshot>> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut picker = window
            .dialog()
            .file()
            .set_parent(&window)
            .set_title("Selecionar backup do Horas")
            .add_filter("Backup do Horas", &["tar.gz", "gz"]);
        if let Ok(home) = window.path().home_dir() {
            let directory = home.join("Misc/Backups/Horas");
            if directory.is_dir() {
                picker = picker.set_directory(directory);
            }
        }
        let Some(path) = picker.blocking_pick_file() else {
            return Ok(None);
        };
        let path = path.into_path().map_err(|error| error.to_string())?;
        let confirm = window
            .dialog()
            .message(format!(
                "Restaurar {}? O Horas fará um backup dos dados atuais antes de substituí-los.",
                path.file_name().unwrap_or_default().to_string_lossy()
            ))
            .title("Restaurar backup")
            .kind(MessageDialogKind::Warning)
            .buttons(MessageDialogButtons::OkCancelCustom(
                "Restaurar".into(),
                "Cancelar".into(),
            ))
            .parent(&window)
            .blocking_show();
        if !confirm {
            return Ok(None);
        }
        let app = window.state::<App>();
        let mut store = app.0.lock().map_err(|_| "Estado indisponível.")?;
        if store.running.is_some() {
            return Err("Pause a sessão antes de restaurar.".into());
        }
        let file = File::open(path)
            .map_err(|error| format!("Não foi possível abrir o backup. {error}"))?;
        let (data, review_days) = storage::restore(&store.path, &store.backups, file)?;
        store.data = data;
        store.review_days = review_days;
        refresh_session(window.app_handle());
        Ok(Some(store.snapshot()))
    })
    .await
    .map_err(|error| error.to_string())?
}

fn report_unavailable_data(app: &AppHandle, path: &Path, error: &str) {
    let handle = app.clone();
    app.dialog()
        .message(format!(
            "{error}\n\nO arquivo continua em {}. Para usar um backup, mova esse arquivo para outra pasta, abra o Horas e restaure em Configurações → Dados e backup.",
            path.display()
        ))
        .title("O Horas não conseguiu abrir seus dados")
        .kind(MessageDialogKind::Error)
        .show(move |_| handle.exit(1));
}

fn main() {
    tauri::Builder::default()
        .manage(ReviewEditor::default())
        .manage(SessionMenu::default())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            show_main(app)
        }))
        .plugin(
            tauri_plugin_autostart::Builder::new()
                .args(["--autostart"])
                .build(),
        )
        .setup(|app| {
            let path = app.path().app_data_dir()?.join("horas.sqlite3");
            let backups = app.path().home_dir()?.join("Misc/Backups/Horas");
            let opened =
                storage::open(&path).and_then(|data| Ok((data, storage::review_days(&path)?)));
            let (data, review_days) = match opened {
                Ok(opened) => opened,
                Err(error) => {
                    report_unavailable_data(app.handle(), &path, &error);
                    return Ok(());
                }
            };
            app.manage(App(Mutex::new(Store {
                path,
                data,
                backups,
                running: None,
                review_days,
            })));
            let config = app.path().app_config_dir()?.join("preferencias.json");
            let prefs = PreferencesState::open(config);
            let tray = prefs.tray_enabled() && create_tray(app.handle()).is_ok();
            let from_login = std::env::args_os().any(|arg| arg == "--autostart");
            if !(from_login && tray && prefs.starts_hidden()) {
                show_main(app.handle());
            }
            app.manage(prefs);
            preferences::schedule(app.handle().clone());
            refresh_session(app.handle());
            let handle = app.handle().clone();
            std::thread::spawn(move || loop {
                std::thread::sleep(TICK);
                refresh_session(&handle);
            });
            #[cfg(target_os = "linux")]
            for signal in [SIGHUP, SIGINT, SIGTERM] {
                let app = app.handle().clone();
                gio::glib::unix_signal_add_once(signal, move || app.exit(0));
            }
            Ok(())
        })
        .on_permission_request(|webview, kind| match kind {
            PermissionKind::Microphone
                if webview.label() == "main" && webview.state::<ReviewEditor>().is_open() =>
            {
                if cfg!(target_os = "linux") {
                    PermissionResponse::Allow
                } else {
                    PermissionResponse::Default
                }
            }
            PermissionKind::Microphone
            | PermissionKind::Camera
            | PermissionKind::DisplayCapture => PermissionResponse::Deny,
            _ => PermissionResponse::Default,
        })
        .on_menu_event(|app, event| match event.id().as_ref() {
            "horas-open" => show_main(app),
            "horas-toggle" => toggle_session(app),
            "horas-quit" => {
                if review_commands::request_dismiss(app) {
                    show_main(app);
                    return;
                }
                let state = app.state::<App>();
                let result = state
                    .0
                    .lock()
                    .map_err(|_| "Estado indisponível.".to_string())
                    .and_then(|mut store| store.pause_if_running());
                match result {
                    Ok(()) => app.exit(0),
                    Err(error) => {
                        show_main(app);
                        let _ = app.emit("close-error", error);
                    }
                }
            }
            _ => {}
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                if review_commands::request_dismiss(window.app_handle()) {
                    api.prevent_close();
                    return;
                }
                if window.state::<PreferencesState>().tray_enabled()
                    && (window.app_handle().tray_by_id(TRAY_ID).is_some()
                        || create_tray(window.app_handle()).is_ok())
                    && tray_host_available()
                    && window.hide().is_ok()
                {
                    api.prevent_close();
                    return;
                }
                let state = window.state::<App>();
                let result = state
                    .0
                    .lock()
                    .map_err(|_| "Estado indisponível.".to_string())
                    .and_then(|mut store| store.pause_if_running());
                if let Err(error) = result {
                    api.prevent_close();
                    let _ = window.emit("close-error", error);
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            snapshot,
            apply,
            backup,
            restore,
            review_commands::open_review,
            review_commands::close_review,
            review_commands::load_review_audio,
            review_commands::save_review,
            review_commands::export_review,
            finance::finance_link,
            finance::choose_finance,
            finance::update_finance,
            finance::finance_services,
            finance::finance_events,
            finance::lessons::finance_lessons,
            finance::lessons::change_lesson,
            preferences::preferences,
            preferences::preferences_warning,
            preferences::save_preferences,
            preferences::test_notification
        ])
        .build(tauri::generate_context!())
        .expect("Falha ao iniciar o Horas")
        .run(|app, event| {
            // Cobre o encerramento pelo sistema, que não passa pela janela nem pela bandeja.
            if let RunEvent::Exit = event {
                if let Some(state) = app.try_state::<App>() {
                    let result = state
                        .0
                        .lock()
                        .map_err(|_| "Estado indisponível.".to_string())
                        .and_then(|mut store| store.pause_if_running());
                    if let Err(error) = result {
                        eprintln!("Não foi possível pausar a sessão ao sair. {error}");
                    }
                }
            }
        });
}
