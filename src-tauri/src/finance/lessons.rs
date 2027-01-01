//! Aulas guardadas no Finanças. A leitura é direta e toda gravação passa pelo núcleo dele,
//! que confere versões, faz o backup e registra a auditoria.

use super::{db, finance_link, Link, Pause, Rule, Schedule, INVALID};
use crate::{
    space::{Snapshot, Space, Spaces},
    study::{AttendedLesson, Data, LessonStudy, Result},
    App,
};
use chrono::NaiveDate;
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::HashSet,
    io::Write,
    path::{Path, PathBuf},
    process::{Command, Stdio},
};
use tauri::{Manager, WebviewWindow};

const REASON: &str = "Registro informado no Horas";
const MAX_RANGE_DAYS: i64 = 800;

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum State {
    #[serde(alias = "prevista")]
    Planned,
    #[serde(alias = "realizada")]
    Done,
    #[serde(alias = "nao_aconteceu")]
    Missed,
}

impl State {
    fn stored(self) -> &'static str {
        match self {
            Self::Planned => "prevista",
            Self::Done => "realizada",
            Self::Missed => "nao_aconteceu",
        }
    }
}

#[derive(Clone, Debug, Serialize)]
pub(crate) struct Lesson {
    pub id: String,
    pub teacher: String,
    pub name: String,
    pub day: NaiveDate,
    original: NaiveDate,
    pub state: State,
    extra: bool,
    /// Zero quando a aula vem só da agenda e ainda não tem registro.
    version: u32,
    #[serde(skip)]
    removed: bool,
}

#[derive(Debug, Serialize)]
struct Agenda {
    version: u32,
    since: NaiveDate,
    weekdays: Vec<u32>,
    interval: u32,
    pauses: Vec<Pause>,
}

#[derive(Debug, Serialize)]
pub(crate) struct Teacher {
    id: String,
    name: String,
    version: u32,
    credits: i64,
    agenda: Option<Agenda>,
}

#[derive(Debug)]
pub(crate) struct Lessons {
    teachers: Vec<Teacher>,
    pub items: Vec<Lesson>,
    recorded: Vec<Lesson>,
}

#[derive(Deserialize)]
struct Recorded {
    aulas: String,
    data: NaiveDate,
    data_original: Option<NaiveDate>,
    estado: State,
    #[serde(default)]
    extra: bool,
    #[serde(default)]
    anulado: bool,
}

fn records(
    db: &Connection,
    kind: &str,
    mut each: impl FnMut(String, u32, &str) -> Result<()>,
) -> Result<()> {
    let mut query = db
        .prepare("SELECT id, versao, conteudo FROM registros WHERE tipo=?1 ORDER BY id")
        .map_err(|_| INVALID)?;
    let mut rows = query.query([kind]).map_err(|_| INVALID)?;
    while let Some(row) = rows.next().map_err(|_| INVALID)? {
        let id = row.get(0).map_err(|_| INVALID)?;
        let version = row.get(1).map_err(|_| INVALID)?;
        let json: String = row.get(2).map_err(|_| INVALID)?;
        each(id, version, &json)?;
    }
    Ok(())
}

pub(super) fn read(
    db: &Connection,
    selected: &[String],
    start: NaiveDate,
    end: NaiveDate,
) -> Result<Lessons> {
    #[derive(Deserialize)]
    struct Profile {
        professor: String,
        #[serde(default)]
        saldo_aulas: i64,
        #[serde(default)]
        anulado: bool,
    }
    #[derive(Deserialize)]
    struct Movement {
        aulas: String,
        quantidade: i64,
        #[serde(default)]
        anulado: bool,
    }
    #[derive(Deserialize)]
    struct StoredSchedule {
        aulas: String,
        #[serde(default)]
        anulado: bool,
        #[serde(flatten)]
        schedule: Schedule,
    }

    let mut teachers: Vec<Teacher> = Vec::new();
    records(db, "aulas", |id, version, json| {
        if !selected.contains(&id) {
            return Ok(());
        }
        let profile: Profile = serde_json::from_str(json).map_err(|_| INVALID)?;
        if !profile.anulado {
            teachers.push(Teacher {
                id,
                name: profile.professor,
                version,
                credits: profile.saldo_aulas,
                agenda: None,
            });
        }
        Ok(())
    })?;
    teachers.sort_by_key(|teacher| teacher.name.to_lowercase());
    records(db, "movimento_aulas", |_, _, json| {
        let movement: Movement = serde_json::from_str(json).map_err(|_| INVALID)?;
        if let Some(teacher) = teachers.iter_mut().find(|t| t.id == movement.aulas) {
            if !movement.anulado {
                teacher.credits += movement.quantidade;
            }
        }
        Ok(())
    })?;

    let mut recorded = Vec::new();
    let mut replaced = HashSet::new();
    records(db, "sessao_aula", |id, version, json| {
        let session: Recorded = serde_json::from_str(json).map_err(|_| INVALID)?;
        let Some(teacher) = teachers.iter_mut().find(|t| t.id == session.aulas) else {
            return Ok(());
        };
        if session.estado == State::Done && !session.anulado {
            teacher.credits -= 1;
        }
        // A sessão ocupa a data original mesmo quando foi remarcada para fora do período.
        if !session.extra && !session.anulado {
            replaced.insert((session.aulas.clone(), session.data_original.ok_or(INVALID)?));
        }
        recorded.push(Lesson {
            id,
            name: teacher.name.clone(),
            teacher: session.aulas,
            day: session.data,
            original: session.data_original.unwrap_or(session.data),
            state: session.estado,
            extra: session.extra,
            version,
            removed: session.anulado,
        });
        Ok(())
    })?;

    let mut items: Vec<Lesson> = recorded
        .iter()
        .filter(|lesson| !lesson.removed && (start..end).contains(&lesson.day))
        .cloned()
        .collect();
    records(db, "agenda_aulas", |_, version, json| {
        let stored: StoredSchedule = serde_json::from_str(json).map_err(|_| INVALID)?;
        let Some(teacher) = teachers.iter_mut().find(|t| t.id == stored.aulas) else {
            return Ok(());
        };
        if stored.anulado {
            return Ok(());
        }
        for day in start.iter_days().take_while(|day| *day < end) {
            if stored.schedule.includes(day) && !replaced.contains(&(teacher.id.clone(), day)) {
                items.push(Lesson {
                    id: format!("sessao-{}-{day}", teacher.id),
                    teacher: teacher.id.clone(),
                    name: teacher.name.clone(),
                    day,
                    original: day,
                    state: State::Planned,
                    extra: false,
                    version: 0,
                    removed: false,
                });
            }
        }
        let Schedule {
            initial,
            regras,
            pausas,
        } = stored.schedule;
        let Rule {
            inicio,
            dias_semana,
            intervalo,
            ..
        } = regras.into_iter().next_back().unwrap_or(initial);
        teacher.agenda = Some(Agenda {
            version,
            since: inicio,
            weekdays: dias_semana,
            interval: intervalo.unwrap_or(1),
            pauses: pausas,
        });
        Ok(())
    })?;
    items.sort_by(|a, b| (a.day, &a.name, &a.id).cmp(&(b.day, &b.name, &b.id)));
    Ok(Lessons {
        teachers,
        items,
        recorded,
    })
}

/// Pasta da base, que o núcleo do Finanças recebe como raiz.
fn root(path: &Path) -> Option<&Path> {
    let data = path.parent()?;
    (path.file_name()? == "financas.sqlite" && data.file_name()? == "dados")
        .then(|| data.parent())
        .flatten()
}

/// Só o núcleo instalado grava. Um script ao lado do arquivo escolhido não é executado.
fn bridge(window: &WebviewWindow) -> Option<PathBuf> {
    let local = window.path().local_data_dir().ok()?;
    [
        local.join("financas-app/lib/Finanças/python/app_bridge.py"),
        PathBuf::from("/usr/lib/Finanças/python/app_bridge.py"),
    ]
    .into_iter()
    .find(|path| path.is_file())
}

fn call(bridge: &Path, root: &Path, action: &str, data: Value) -> Result<Value> {
    let mut child = Command::new("python3")
        .arg("-B")
        .arg(bridge)
        .arg("--raiz")
        .arg(root)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|_| "Não foi possível iniciar o núcleo do Finanças.")?;
    let request = serde_json::to_vec(&json!({"acao": action, "dados": data}))
        .map_err(|error| error.to_string())?;
    // O fechamento da entrada, ao descartar o canal, indica o fim do pedido.
    let sent = child
        .stdin
        .take()
        .is_some_and(|mut input| input.write_all(&request).is_ok());
    let output = child
        .wait_with_output()
        .map_err(|_| "O Finanças não respondeu.")?;
    let mut reply: Value =
        serde_json::from_slice(&output.stdout).map_err(|_| "O Finanças não respondeu.")?;
    if !sent || reply["ok"] != true {
        let reason = reply["erro"].as_str().unwrap_or("Falha ao gravar.");
        // O diálogo já recebe a versão nova, então basta conferir e repetir.
        if reason.starts_with("Registro mudou") {
            return Err("Esta aula ou agenda mudou no Finanças. Confira e tente de novo.".into());
        }
        return Err(format!("Finanças · {reason}"));
    }
    Ok(reply["resultado"].take())
}

fn write(bridge: &Path, root: &Path, mut request: Value) -> Result<()> {
    request["motivo"] = json!(REASON);
    let mut prepared = call(bridge, root, "preparar", request)?;
    let (batch, revision) = (prepared["lote"].take(), prepared["revisao"].take());
    call(
        bridge,
        root,
        "aplicar",
        json!({"lote": batch, "revisao": revision}),
    )
    .map(drop)
}

#[derive(Serialize)]
pub(crate) struct LessonsReply {
    teachers: Vec<Teacher>,
    items: Vec<Lesson>,
    editable: bool,
    /// Presente quando a leitura mudou o estudo guardado no Horas.
    snapshot: Option<Snapshot>,
}

fn active_link(window: &WebviewWindow) -> Result<Option<Link>> {
    Ok(finance_link(window.clone())?.filter(|link| link.enabled))
}

fn load(
    window: &WebviewWindow,
    link: &Link,
    start: NaiveDate,
    end: NaiveDate,
) -> Result<LessonsReply> {
    if !(1..=MAX_RANGE_DAYS).contains(&(end - start).num_days()) {
        return Err("Período inválido para as aulas.".into());
    }
    let lessons = read(&db(&link.path)?, &link.selected, start, end)?;
    let states: Vec<_> = lessons
        .recorded
        .iter()
        .map(|lesson| AttendedLesson {
            id: lesson.id.clone(),
            teacher: lesson.teacher.clone(),
            day: lesson.day,
            done: lesson.state == State::Done && !lesson.removed,
        })
        .collect();
    let snapshot = change_study(
        &mut *window
            .state::<App>()
            .0
            .lock()
            .map_err(|_| "Estado indisponível.")?,
        |data| data.sync_lessons(&states),
    )?;
    Ok(LessonsReply {
        teachers: lessons.teachers,
        items: lessons.items,
        editable: root(&link.path).is_some() && bridge(window).is_some(),
        snapshot,
    })
}

/// As aulas pertencem ao estudo, qualquer que seja o espaço aberto.
fn change_study(
    spaces: &mut Spaces,
    edit: impl FnOnce(&mut Data) -> Result<bool>,
) -> Result<Option<Snapshot>> {
    let changed = spaces.store_mut(Space::Study).change(edit)?;
    Ok(changed.then(|| spaces.snapshot_of(Space::Study)))
}

#[tauri::command]
pub(crate) async fn finance_lessons(
    window: WebviewWindow,
    start: NaiveDate,
    end: NaiveDate,
) -> Result<Option<LessonsReply>> {
    tauri::async_runtime::spawn_blocking(move || {
        active_link(&window)?
            .map(|link| load(&window, &link, start, end))
            .transpose()
    })
    .await
    .map_err(|error| error.to_string())?
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub(crate) enum LessonChange {
    Record {
        teacher: String,
        teacher_version: u32,
        /// Ausente ao criar uma aula extra.
        lesson: Option<String>,
        lesson_version: u32,
        original: NaiveDate,
        day: NaiveDate,
        state: State,
        extra: bool,
        study: Option<LessonStudy>,
    },
    /// Soma o tempo de uma aula já confirmada, sem gravar no Finanças.
    Study {
        teacher: String,
        lesson: String,
        day: NaiveDate,
        study: LessonStudy,
    },
    RemoveExtra {
        teacher: String,
        teacher_version: u32,
        lesson: String,
        lesson_version: u32,
    },
    Agenda {
        teacher: String,
        teacher_version: u32,
        agenda_version: Option<u32>,
        /// Ausente quando só as pausas mudam.
        from: Option<NaiveDate>,
        weekdays: Vec<u32>,
        interval: u32,
        pauses: Vec<Pause>,
    },
}

/// Traduz a mudança para o pedido que o núcleo do Finanças aceita.
fn request(
    change: &LessonChange,
    schedule: Option<&Schedule>,
    new_id: &str,
) -> Result<Option<Value>> {
    Ok(Some(match change {
        LessonChange::Study { .. } => return Ok(None),
        LessonChange::Record {
            teacher,
            teacher_version,
            lesson,
            lesson_version,
            original,
            day,
            state,
            extra,
            ..
        } => json!({
            "operacao": "registrar_aula",
            "aulas_id": teacher,
            "versao": teacher_version,
            "id_sessao": lesson.as_deref().unwrap_or(new_id),
            "versao_sessao": lesson_version,
            "data_original": original,
            "data": day,
            "estado": state.stored(),
            "extra": extra,
        }),
        LessonChange::RemoveExtra {
            teacher,
            teacher_version,
            lesson,
            lesson_version,
        } => json!({
            "operacao": "excluir_aula_extra",
            "aulas_id": teacher,
            "versao": teacher_version,
            "id_sessao": lesson,
            "versao_sessao": lesson_version,
        }),
        LessonChange::Agenda {
            teacher,
            teacher_version,
            agenda_version,
            from,
            weekdays,
            interval,
            pauses,
        } => {
            let mut value = json!({
                "operacao": "configurar_aulas",
                "aulas_id": teacher,
                "versao": teacher_version,
                "dias_semana": weekdays,
                "pausas": pauses,
            });
            if let Some(version) = agenda_version {
                value["agenda_versao"] = json!(version);
            }
            match (from, schedule) {
                (Some(from), _) => {
                    value["vigencia"] = json!(from);
                    value["intervalo"] = json!(interval);
                    // O valor previsto pertence ao Finanças e acompanha a regra nova.
                    value["valor_centavos"] = json!(schedule
                        .and_then(|s| s.regras.last())
                        .and_then(|rule| rule.valor_centavos));
                }
                (None, Some(schedule)) => {
                    value["inicio"] = json!(schedule.initial.inicio);
                    value["dias_semana"] = json!(schedule.initial.dias_semana);
                }
                (None, None) => return Err("Informe quando a agenda começa.".into()),
            }
            value
        }
    }))
}

fn stored_schedule(path: &Path, teacher: &str) -> Result<Option<Schedule>> {
    let db = db(path)?;
    let mut found = None;
    records(&db, "agenda_aulas", |_, _, json| {
        let value: Value = serde_json::from_str(json).map_err(|_| INVALID)?;
        if value["aulas"] == teacher && value["anulado"] != true {
            found = Some(serde_json::from_value(value).map_err(|_| INVALID)?);
        }
        Ok(())
    })?;
    Ok(found)
}

#[tauri::command]
pub(crate) async fn change_lesson(
    window: WebviewWindow,
    change: LessonChange,
    start: NaiveDate,
    end: NaiveDate,
) -> Result<LessonsReply> {
    tauri::async_runtime::spawn_blocking(move || {
        let link = active_link(&window)?.ok_or("Ative o Finanças em Configurações.")?;
        let now = chrono::Local::now();
        let new_id = format!("sessao-extra-horas-{}", now.format("%Y%m%d%H%M%S%f"));
        let attended = match &change {
            LessonChange::Record {
                teacher,
                lesson,
                day,
                state: State::Done,
                study: Some(study),
                ..
            } => Some((
                AttendedLesson {
                    id: lesson.clone().unwrap_or_else(|| new_id.clone()),
                    teacher: teacher.clone(),
                    day: *day,
                    done: true,
                },
                study.clone(),
            )),
            LessonChange::Study {
                teacher,
                lesson,
                day,
                study,
            } => Some((
                AttendedLesson {
                    id: lesson.clone(),
                    teacher: teacher.clone(),
                    day: *day,
                    done: true,
                },
                study.clone(),
            )),
            _ => None,
        };
        // Confere o estudo antes, para não gravar a presença e recusar o tempo em seguida.
        if let Some((lesson, study)) = &attended {
            let app = window.state::<App>();
            let spaces = app.0.lock().map_err(|_| "Estado indisponível.")?;
            let today = now.date_naive();
            spaces
                .store(Space::Study)
                .data
                .clone()
                .attend_lesson(lesson, study, today)?;
        }
        let schedule = match &change {
            LessonChange::Agenda { teacher, .. } => stored_schedule(&link.path, teacher)?,
            _ => None,
        };
        if let Some(request) = request(&change, schedule.as_ref(), &new_id)? {
            let (Some(root), Some(bridge)) = (root(&link.path), bridge(&window)) else {
                return Err("Instale o Finanças para alterar aulas por aqui.".into());
            };
            write(&bridge, root, request)?;
        }
        let recorded = match &attended {
            Some((lesson, study)) => change_study(
                &mut *window
                    .state::<App>()
                    .0
                    .lock()
                    .map_err(|_| "Estado indisponível.")?,
                |data| {
                    data.attend_lesson(lesson, study, now.date_naive())
                        .map(|()| true)
                },
            )?,
            None => None,
        };
        let reply = load(&window, &link, start, end)?;
        Ok(LessonsReply {
            snapshot: reply.snapshot.or(recorded),
            ..reply
        })
    })
    .await
    .map_err(|error| error.to_string())?
}

#[cfg(test)]
mod tests;
