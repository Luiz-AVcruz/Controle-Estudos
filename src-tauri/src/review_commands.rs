use crate::{storage, study::Result, App};
use chrono::NaiveDate;
use serde::Deserialize;
use std::{
    io::Write,
    path::Path,
    sync::atomic::{AtomicBool, Ordering},
};
use tauri::{
    ipc::{InvokeBody, Request, Response},
    AppHandle, Emitter, Manager, State, WebviewWindow,
};
use tauri_plugin_dialog::DialogExt;

#[derive(Default)]
pub(crate) struct ReviewEditor(AtomicBool);

impl ReviewEditor {
    pub(crate) fn is_open(&self) -> bool {
        self.0.load(Ordering::Relaxed)
    }
}

pub(crate) fn request_dismiss(app: &AppHandle) -> bool {
    app.state::<ReviewEditor>().is_open() && app.emit("review-close-request", ()).is_ok()
}

#[tauri::command]
pub(crate) fn open_review(
    app: State<App>,
    editor: State<ReviewEditor>,
    day: NaiveDate,
) -> Result<storage::Review> {
    let spaces = app.0.lock().map_err(|_| "Estado indisponível.")?;
    let review = storage::review(&spaces.current().path, day)?;
    editor.0.store(true, Ordering::Relaxed);
    Ok(review)
}

#[tauri::command]
pub(crate) fn close_review(editor: State<ReviewEditor>) {
    editor.0.store(false, Ordering::Relaxed);
}

#[tauri::command]
pub(crate) fn load_review_audio(app: State<App>, day: NaiveDate) -> Result<Response> {
    let spaces = app.0.lock().map_err(|_| "Estado indisponível.")?;
    let bytes = storage::review_audio(&spaces.current().path, day)?
        .ok_or("Áudio da revisão indisponível.")?;
    Ok(Response::new(bytes))
}

#[derive(Deserialize)]
#[serde(rename_all = "snake_case")]
enum AudioEdit {
    Keep,
    Remove,
    Replace,
}

#[derive(Deserialize)]
struct ReviewDraft {
    day: NaiveDate,
    note: String,
    next_step: String,
    audio: AudioEdit,
}

#[tauri::command]
pub(crate) fn save_review(app: State<App>, request: Request<'_>) -> Result<storage::Review> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("Revisão inválida.".into());
    };
    // O primeiro separador encerra o JSON. Os bytes seguintes são o áudio, sem conversão.
    let separator = bytes
        .iter()
        .take(64 * 1024)
        .position(|byte| *byte == b'\n')
        .ok_or("Revisão inválida.")?;
    let draft: ReviewDraft =
        serde_json::from_slice(&bytes[..separator]).map_err(|_| "Revisão inválida.")?;
    let audio = match (draft.audio, &bytes[separator + 1..]) {
        (AudioEdit::Keep, []) => storage::AudioChange::Keep,
        (AudioEdit::Remove, []) => storage::AudioChange::Remove,
        (AudioEdit::Replace, bytes) => storage::AudioChange::Replace(bytes),
        _ => return Err("Áudio da revisão inválido.".into()),
    };
    let mut spaces = app.0.lock().map_err(|_| "Estado indisponível.")?;
    let review = storage::save_review(
        &spaces.current().path,
        draft.day,
        &draft.note,
        &draft.next_step,
        audio,
    )?;
    if review.is_empty() {
        spaces.current_mut().review_days.remove(&draft.day);
    } else {
        spaces.current_mut().review_days.insert(draft.day);
    }
    Ok(review)
}

#[tauri::command]
pub(crate) async fn export_review(
    window: WebviewWindow,
    day: NaiveDate,
    markdown: String,
) -> Result<bool> {
    tauri::async_runtime::spawn_blocking(move || {
        let app = window.state::<App>();
        let (review, audio) = {
            let spaces = app.0.lock().map_err(|_| "Estado indisponível.")?;
            let review = storage::review(&spaces.current().path, day)?;
            let audio = storage::review_audio(&spaces.current().path, day)?;
            (review, audio)
        };
        let name = format!("horas-{day}");
        let (extension, label) = if audio.is_some() {
            ("zip", "Revisão com áudio")
        } else {
            ("md", "Markdown")
        };
        let mut picker = window
            .dialog()
            .file()
            .set_parent(&window)
            .set_title("Exportar revisão do dia")
            .set_file_name(format!("{name}.{extension}"))
            .add_filter(label, &[extension]);
        if let Ok(directory) = window.path().download_dir() {
            if directory.is_dir() {
                picker = picker.set_directory(directory);
            }
        }
        let Some(path) = picker.blocking_save_file() else {
            return Ok(false);
        };
        let path = path.into_path().map_err(|error| error.to_string())?;
        let attachment = review.audio.zip(audio.as_deref());
        write_export(&path, &name, extension, &markdown, attachment)
            .map_err(|error| format!("Não foi possível exportar a revisão. {error}"))?;
        Ok(true)
    })
    .await
    .map_err(|error| error.to_string())?
}

fn write_export(
    path: &Path,
    name: &str,
    extension: &str,
    markdown: &str,
    audio: Option<(storage::AudioFormat, &[u8])>,
) -> std::result::Result<(), Box<dyn std::error::Error>> {
    if path
        .extension()
        .is_some_and(|ext| !ext.eq_ignore_ascii_case(extension))
    {
        return Err(format!("Escolha um arquivo com extensão .{extension}.").into());
    }
    let dir = path.parent().ok_or("Pasta de destino indisponível.")?;
    let mut file = tempfile::NamedTempFile::new_in(dir)?;
    if let Some((format, bytes)) = audio {
        let mut zip = zip::ZipWriter::new(file.as_file_mut());
        let options = zip::write::SimpleFileOptions::default();
        zip.start_file(format!("{name}.md"), options)?;
        zip.write_all(markdown.as_bytes())?;
        zip.start_file(format!("{name}.{}", format.extension()), options)?;
        zip.write_all(bytes)?;
        zip.finish()?;
    } else {
        file.write_all(markdown.as_bytes())?;
    }
    file.as_file().sync_all()?;
    if path.extension().is_some() {
        file.persist(path)?;
    } else {
        file.persist_noclobber(path.with_extension(extension))?;
    }
    Ok(())
}
