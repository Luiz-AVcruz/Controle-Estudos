use crate::study::Result;
use chrono::{Datelike, NaiveDate};
use rusqlite::{Connection, OpenFlags};
use serde::{Deserialize, Serialize};
use std::{
    fs,
    path::{Path, PathBuf},
    time::Duration,
};
use tauri::{Manager, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

pub(crate) mod lessons;
#[cfg(test)]
mod tests;

#[derive(Serialize, Deserialize)]
pub(crate) struct Link {
    path: PathBuf,
    enabled: bool,
    selected: Vec<String>,
}

#[derive(Serialize, Debug)]
pub(crate) struct Service {
    id: String,
    name: String,
    lesson: bool,
}

#[derive(Serialize, Debug)]
pub(crate) struct Event {
    day: NaiveDate,
    name: String,
    done: bool,
    missed: bool,
    lesson: bool,
}

#[derive(Deserialize)]
struct Rule {
    inicio: NaiveDate,
    dias_semana: Vec<u32>,
    intervalo: Option<u32>,
    valor_centavos: Option<i64>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub(crate) struct Pause {
    inicio: NaiveDate,
    fim: NaiveDate,
}

#[derive(Deserialize)]
struct Schedule {
    #[serde(flatten)]
    initial: Rule,
    #[serde(default)]
    regras: Vec<Rule>,
    pausas: Vec<Pause>,
}

impl Schedule {
    fn includes(&self, day: NaiveDate) -> bool {
        if day < self.initial.inicio
            || self
                .pausas
                .iter()
                .any(|p| (p.inicio..=p.fim).contains(&day))
        {
            return false;
        }
        let rule = self
            .regras
            .iter()
            .rev()
            .find(|r| r.inicio <= day)
            .unwrap_or(&self.initial);
        // Finanças conta quinzenas a partir da segunda-feira da semana de vigência.
        let days = (day - rule.inicio).num_days()
            + i64::from(rule.inicio.weekday().num_days_from_monday());
        rule.dias_semana
            .contains(&day.weekday().num_days_from_monday())
            && match rule.intervalo {
                None | Some(1) => true,
                Some(2) => (days / 7) % 2 == 0,
                _ => false,
            }
    }
}

const INVALID: &str = "Base incompatível. Selecione o arquivo financas.sqlite do Finanças.";

fn db(path: &Path) -> Result<Connection> {
    let db = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY).map_err(|_| {
        "Não foi possível abrir a base do Finanças. Confira o arquivo em Configurações."
    })?;
    db.busy_timeout(Duration::from_millis(500))
        .map_err(|_| INVALID)?;
    db.execute_batch("PRAGMA trusted_schema=OFF; BEGIN")
        .map_err(|_| INVALID)?;
    if db.query_row("PRAGMA user_version", [], |r| r.get::<_, i64>(0)) != Ok(1) {
        return Err(INVALID.into());
    }
    Ok(db)
}

fn services(path: &Path) -> Result<Vec<Service>> {
    let db = db(path)?;
    let mut query = db
        .prepare(
            "SELECT id, CASE tipo WHEN 'aulas' THEN conteudo->>'professor'
                              ELSE conteudo->>'descricao' END, tipo='aulas'
         FROM registros
         WHERE tipo IN ('aulas','servico') AND NOT coalesce(conteudo->>'anulado',0)
         ORDER BY 3 DESC, 2 COLLATE NOCASE, id",
        )
        .map_err(|_| INVALID)?;
    let rows = query
        .query_map([], |r| {
            Ok(Service {
                id: r.get(0)?,
                name: r.get(1)?,
                lesson: r.get(2)?,
            })
        })
        .map_err(|_| INVALID)?;
    rows.collect::<rusqlite::Result<_>>()
        .map_err(|_| INVALID.into())
}

fn events(
    path: &Path,
    selected: &[String],
    start: NaiveDate,
    end: NaiveDate,
) -> Result<Vec<Event>> {
    if !(1..=42).contains(&(end - start).num_days()) {
        return Err("Período inválido para o calendário.".into());
    }
    if selected.is_empty() {
        return Ok(vec![]);
    }
    let db = db(path)?;
    let mut events: Vec<Event> = lessons::read(&db, selected, start, end)?
        .items
        .into_iter()
        .map(|lesson| Event {
            day: lesson.day,
            name: lesson.name,
            done: lesson.state == lessons::State::Done,
            missed: lesson.state == lessons::State::Missed,
            lesson: true,
        })
        .collect();
    let mut query = db
        .prepare(
            "SELECT s.conteudo->>'data', p.conteudo->>'descricao', s.conteudo->>'estado'
         FROM registros s JOIN registros p ON p.id=s.conteudo->>'servico'
         WHERE s.tipo='sessao_servico' AND p.tipo='servico'
           AND p.id IN (SELECT value FROM json_each(?1))
           AND NOT coalesce(p.conteudo->>'anulado',0)
           AND NOT coalesce(s.conteudo->>'anulado',0)
           AND s.conteudo->>'estado' IN ('prevista','realizada')
           AND s.conteudo->>'data' >= ?2 AND s.conteudo->>'data' < ?3",
        )
        .map_err(|_| INVALID)?;
    let selected = serde_json::to_string(selected).map_err(|_| INVALID)?;
    let rows = query
        .query_map([selected, start.to_string(), end.to_string()], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get(1)?,
                row.get::<_, String>(2)? == "realizada",
            ))
        })
        .map_err(|_| INVALID)?;
    for row in rows {
        let (day, name, done) = row.map_err(|_| INVALID)?;
        events.push(Event {
            day: day.parse().map_err(|_| INVALID)?,
            name,
            done,
            missed: false,
            lesson: false,
        });
    }
    events.sort_by(|a, b| (a.day, &a.name, a.done).cmp(&(b.day, &b.name, b.done)));
    Ok(events)
}

fn config(window: &WebviewWindow) -> Result<PathBuf> {
    Ok(window
        .path()
        .app_config_dir()
        .map_err(|e| e.to_string())?
        .join("financas.json"))
}

fn save(window: &WebviewWindow, link: Link) -> Result<Link> {
    let path = config(window)?;
    let dir = path
        .parent()
        .ok_or("Pasta de configurações indisponível.")?;
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let mut file = tempfile::NamedTempFile::new_in(dir).map_err(|e| e.to_string())?;
    serde_json::to_writer(file.as_file_mut(), &link).map_err(|e| e.to_string())?;
    file.persist(path).map_err(|e| e.to_string())?;
    Ok(link)
}

#[tauri::command]
pub(crate) fn finance_link(window: WebviewWindow) -> Result<Option<Link>> {
    match fs::read(config(&window)?) {
        Ok(bytes) => serde_json::from_slice(&bytes)
            .map(Some)
            .map_err(|_| "Escolha novamente a base do Finanças.".into()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

#[tauri::command]
pub(crate) async fn choose_finance(window: WebviewWindow) -> Result<Option<Link>> {
    tauri::async_runtime::spawn_blocking(move || {
        let picker = window
            .dialog()
            .file()
            .set_parent(&window)
            .set_title("Escolher financas.sqlite")
            .add_filter("Base do Finanças", &["sqlite"]);
        let Some(path) = picker.blocking_pick_file() else {
            return Ok(None);
        };
        let path = path.into_path().map_err(|e| e.to_string())?;
        services(&path)?;
        let selected = finance_link(window.clone())
            .ok()
            .flatten()
            .filter(|old| old.path == path)
            .map(|old| old.selected)
            .unwrap_or_default();
        save(
            &window,
            Link {
                path,
                enabled: true,
                selected,
            },
        )
        .map(Some)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub(crate) fn update_finance(
    window: WebviewWindow,
    enabled: bool,
    selected: Vec<String>,
) -> Result<Link> {
    let mut link = finance_link(window.clone())?.ok_or(INVALID)?;
    link.enabled = enabled;
    link.selected = selected;
    save(&window, link)
}

#[tauri::command]
pub(crate) async fn finance_services(window: WebviewWindow) -> Result<Vec<Service>> {
    let Some(link) = finance_link(window)?.filter(|l| l.enabled) else {
        return Ok(vec![]);
    };
    tauri::async_runtime::spawn_blocking(move || services(&link.path))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub(crate) async fn finance_events(
    window: WebviewWindow,
    start: NaiveDate,
    end: NaiveDate,
) -> Result<Vec<Event>> {
    let Some(link) = finance_link(window)?.filter(|l| l.enabled) else {
        return Ok(vec![]);
    };
    tauri::async_runtime::spawn_blocking(move || events(&link.path, &link.selected, start, end))
        .await
        .map_err(|e| e.to_string())?
}
