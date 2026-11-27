mod storage;
mod study;

use std::{path::PathBuf, sync::Mutex, time::Instant};
use study::{Action, Data, Result};
use tauri::{Emitter, Manager, State, WindowEvent};

struct App(Mutex<Store>);

struct Store {
    path: PathBuf,
    backups: PathBuf,
    data: Data,
    running: Option<Instant>,
}

#[derive(serde::Serialize)]
struct Snapshot {
    data: Data,
    interrupted: bool,
    elapsed: u64,
    today: String,
}

impl Store {
    fn snapshot(&self) -> Snapshot {
        Snapshot {
            data: self.data.clone(),
            interrupted: self
                .data
                .active
                .as_ref()
                .is_some_and(|a| a.started.is_some())
                && self.running.is_none(),
            elapsed: self.running.map_or(0, |start| start.elapsed().as_secs()),
            today: chrono::Local::now().date_naive().to_string(),
        }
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

#[tauri::command]
fn snapshot(app: State<App>) -> Result<Snapshot> {
    Ok(app.0.lock().map_err(|_| "Estado indisponível.")?.snapshot())
}

#[tauri::command]
fn apply(app: State<App>, action: Action) -> Result<Snapshot> {
    app.0
        .lock()
        .map_err(|_| "Estado indisponível.")?
        .apply(action)
}

#[tauri::command]
fn backup(app: State<App>) -> Result<String> {
    let store = app.0.lock().map_err(|_| "Estado indisponível.")?;
    Ok(storage::backup(&store.path, &store.backups)?
        .display()
        .to_string())
}

#[tauri::command]
fn restore(app: State<App>, request: tauri::ipc::Request<'_>) -> Result<Snapshot> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("Selecione um arquivo de backup.".into());
    };
    let mut store = app.0.lock().map_err(|_| "Estado indisponível.")?;
    if store.running.is_some() {
        return Err("Pause a sessão antes de restaurar.".into());
    }
    let data = storage::imported(bytes.clone())?;
    storage::backup(&store.path, &store.backups)?;
    storage::save(&store.path, &data)?;
    store.data = data;
    Ok(store.snapshot())
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .setup(|app| {
            let path = app.path().app_data_dir()?.join("horas.sqlite3");
            let backups = app.path().home_dir()?.join("Misc/Backups/Horas");
            let data = storage::open(&path)?;
            app.manage(App(Mutex::new(Store {
                path,
                data,
                backups,
                running: None,
            })));
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let state = window.state::<App>();
                let result = state
                    .0
                    .lock()
                    .map_err(|_| "Estado indisponível.".to_string())
                    .and_then(|mut store| {
                        if store.running.is_some() {
                            store.apply(Action::Pause)?;
                        }
                        Ok(())
                    });
                if let Err(error) = result {
                    api.prevent_close();
                    let _ = window.emit("close-error", error);
                }
            }
        })
        .invoke_handler(tauri::generate_handler![snapshot, apply, backup, restore])
        .run(tauri::generate_context!())
        .expect("Falha ao iniciar o Horas");
}
