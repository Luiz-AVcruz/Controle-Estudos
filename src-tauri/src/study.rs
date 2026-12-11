use chrono::{DateTime, Local, NaiveDate};
use serde::{Deserialize, Serialize};

pub type Result<T> = std::result::Result<T, String>;
type Id = u64;
const MAX_SECONDS: u64 = 31 * 86400;
const MAX_INITIAL_SECONDS: u64 = 86400;
const MAX_GOAL_MINUTES: u32 = 1440;

#[derive(Clone, Debug, Default, Deserialize, Serialize)]
#[serde(default)]
pub struct Data {
    next_id: Id,
    subjects: Vec<Subject>,
    goals: Vec<Goal>,
    daily_goal_defaults: Vec<DailyGoalDefault>,
    daily_goal_overrides: Vec<DailyGoalOverride>,
    exercises: Vec<Exercise>,
    planned: Vec<Planned>,
    tasks: Vec<Task>,
    sessions: Vec<Session>,
    pub active: Option<Active>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
struct Subject {
    id: Id,
    name: String,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
struct Goal {
    day: NaiveDate,
    subject: Id,
    minutes: u32,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
struct DailyGoalDefault {
    day: NaiveDate,
    minutes: u32,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
struct DailyGoalOverride {
    day: NaiveDate,
    minutes: u32,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
struct Exercise {
    id: Id,
    subject: Id,
    title: String,
    done: Option<NaiveDate>,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
struct Planned {
    day: NaiveDate,
    exercise: Id,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
struct Task {
    id: Id,
    day: NaiveDate,
    title: String,
    done: bool,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
struct Session {
    id: Id,
    day: NaiveDate,
    subject: Id,
    attempts: Vec<Attempt>,
    other: u64,
    #[serde(default)]
    note: String,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
struct Attempt {
    exercise: Id,
    seconds: u64,
}

#[derive(Clone, Debug, PartialEq, Deserialize, Serialize)]
pub struct Active {
    session: Id,
    attempt: Option<usize>,
    pub started: Option<i64>,
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum Action {
    Subject {
        name: String,
    },
    DailyGoalDefault {
        minutes: u32,
    },
    DailyGoalOverride {
        day: NaiveDate,
        minutes: Option<u32>,
    },
    MoveSubject {
        id: Id,
        direction: String,
    },
    Goal {
        day: NaiveDate,
        subject: Id,
        minutes: u32,
    },
    Task {
        day: NaiveDate,
        title: String,
    },
    RenameTask {
        id: Id,
        title: String,
    },
    MoveTask {
        id: Id,
        day: NaiveDate,
        destination: NaiveDate,
    },
    ToggleTask {
        id: Id,
    },
    DeleteTask {
        id: Id,
    },
    Exercise {
        day: NaiveDate,
        subject: Id,
        title: String,
    },
    RenameExercise {
        id: Id,
        title: String,
    },
    MoveExercise {
        id: Id,
        day: NaiveDate,
        destination: NaiveDate,
    },
    PlanExercise {
        day: NaiveDate,
        id: Id,
    },
    UnplanExercise {
        day: NaiveDate,
        id: Id,
    },
    DeleteExercise {
        day: NaiveDate,
        id: Id,
    },
    ToggleExercise {
        day: NaiveDate,
        id: Id,
    },
    Start {
        subject: Id,
        #[serde(default)]
        initial_seconds: u64,
    },
    DeleteSession {
        id: Id,
    },
    SaveSessionNote {
        id: Id,
        note: String,
        #[serde(default)]
        next_subject: Option<Id>,
    },
    Select {
        exercise: Option<Id>,
    },
    Pause,
    Resume,
    Finish,
    Recover {
        seconds: u64,
    },
    Manual {
        day: NaiveDate,
        subject: Id,
        seconds: u64,
    },
    Correction {
        id: Id,
        attempt: Option<usize>,
        seconds: u64,
    },
}

fn title(value: String) -> Result<String> {
    let value = value.trim();
    if value.is_empty() || value.chars().count() > 160 {
        return Err("Use um título de 1 a 160 caracteres.".into());
    }
    Ok(value.into())
}

fn validate_session_note(value: &str) -> Result<()> {
    if value.trim().chars().count() > 1000 {
        return Err("Use uma anotação de até 1.000 caracteres.".into());
    }
    Ok(())
}

fn validate_day(day: NaiveDate) -> Result<()> {
    let min = NaiveDate::from_ymd_opt(1900, 1, 1).unwrap();
    let max = NaiveDate::from_ymd_opt(9998, 12, 31).unwrap();
    if !(min..=max).contains(&day) {
        return Err("A data deve estar entre 1900 e 9998.".into());
    }
    Ok(())
}

impl Data {
    fn id(&mut self) -> Result<Id> {
        let next_id = self
            .next_id
            .checked_add(1)
            .ok_or("Limite de registros atingido.")?;
        if next_id >= (1 << 53) {
            return Err("Limite de registros atingido.".into());
        }
        self.next_id = next_id;
        Ok(next_id)
    }

    fn subject(&self, id: Id) -> Result<()> {
        self.subjects
            .iter()
            .any(|s| s.id == id)
            .then_some(())
            .ok_or("Matéria não encontrada.".into())
    }

    fn daily_goal_minutes(&self, day: NaiveDate) -> Option<u32> {
        self.daily_goal_overrides
            .iter()
            .find(|goal| goal.day == day)
            .map(|goal| goal.minutes)
            .or_else(|| {
                self.daily_goal_defaults
                    .iter()
                    .filter(|goal| goal.day <= day)
                    .max_by_key(|goal| goal.day)
                    .map(|goal| goal.minutes)
            })
    }

    fn add_session(&mut self, day: NaiveDate, subject: Id, other: u64) -> Result<Id> {
        self.subject(subject)?;
        let id = self.id()?;
        self.sessions.push(Session {
            id,
            day,
            subject,
            attempts: vec![],
            other,
            note: String::new(),
        });
        Ok(id)
    }

    fn plan(&mut self, day: NaiveDate, exercise: Id) {
        if !self
            .planned
            .iter()
            .any(|p| p.day == day && p.exercise == exercise)
        {
            self.planned.push(Planned { day, exercise });
        }
    }

    pub fn pending_goals(&self, day: NaiveDate, live: u64) -> Vec<(String, u64)> {
        let mut pending = Vec::new();
        if let Some(minutes) = self.daily_goal_minutes(day).filter(|minutes| *minutes > 0) {
            let studied = self
                .sessions
                .iter()
                .filter(|session| session.day == day)
                .map(|session| {
                    session.other.saturating_add(
                        session
                            .attempts
                            .iter()
                            .map(|attempt| attempt.seconds)
                            .fold(0, u64::saturating_add),
                    )
                })
                .fold(0, u64::saturating_add);
            let live_session = self.active.as_ref().and_then(|active| {
                self.sessions
                    .iter()
                    .find(|session| session.id == active.session && session.day == day)
            });
            let studied = studied.saturating_add(if live_session.is_some() { live } else { 0 });
            let remaining = (u64::from(minutes) * 60).saturating_sub(studied);
            if remaining > 0 {
                pending.push(("Meta do dia".into(), remaining));
            }
        }
        pending.extend(
            self.goals
                .iter()
                .filter(|goal| goal.day == day)
                .filter_map(|goal| {
                    let subject = self
                        .subjects
                        .iter()
                        .find(|subject| subject.id == goal.subject)?;
                    let studied: u64 = self
                        .sessions
                        .iter()
                        .filter(|session| session.day == day && session.subject == goal.subject)
                        .map(|session| {
                            session.other
                                + session
                                    .attempts
                                    .iter()
                                    .map(|attempt| attempt.seconds)
                                    .sum::<u64>()
                                + if self
                                    .active
                                    .as_ref()
                                    .is_some_and(|active| active.session == session.id)
                                {
                                    live
                                } else {
                                    0
                                }
                        })
                        .sum();
                    let remaining = (u64::from(goal.minutes) * 60).saturating_sub(studied);
                    (remaining > 0).then(|| (subject.name.clone(), remaining))
                }),
        );
        pending
    }

    pub fn apply(
        &mut self,
        action: Action,
        now: DateTime<Local>,
        elapsed: Option<u64>,
    ) -> Result<()> {
        match action {
            Action::Subject { name } => {
                let name = title(name)?;
                if self
                    .subjects
                    .iter()
                    .any(|s| s.name.to_lowercase() == name.to_lowercase())
                {
                    return Err("Essa matéria já existe.".into());
                }
                let id = self.id()?;
                self.subjects.push(Subject { id, name });
            }
            Action::DailyGoalDefault { minutes } => {
                if minutes > MAX_GOAL_MINUTES {
                    return Err("Use uma meta de até 1.440 minutos.".into());
                }
                let day = now.date_naive();
                self.daily_goal_defaults.retain(|goal| goal.day != day);
                self.daily_goal_defaults
                    .push(DailyGoalDefault { day, minutes });
                self.daily_goal_defaults.sort_by_key(|goal| goal.day);
            }
            Action::DailyGoalOverride { day, minutes } => {
                validate_day(day)?;
                if minutes.is_some_and(|minutes| minutes > MAX_GOAL_MINUTES) {
                    return Err("Use uma meta de até 1.440 minutos.".into());
                }
                self.daily_goal_overrides.retain(|goal| goal.day != day);
                if let Some(minutes) = minutes {
                    self.daily_goal_overrides
                        .push(DailyGoalOverride { day, minutes });
                    self.daily_goal_overrides.sort_by_key(|goal| goal.day);
                }
            }
            Action::MoveSubject { id, direction } => {
                let index = self
                    .subjects
                    .iter()
                    .position(|subject| subject.id == id)
                    .ok_or("Matéria não encontrada.")?;
                let destination = match direction.as_str() {
                    "up" => index
                        .checked_sub(1)
                        .ok_or("A matéria já está no início da lista.")?,
                    "down" if index + 1 < self.subjects.len() => index + 1,
                    "down" => return Err("A matéria já está no fim da lista.".into()),
                    _ => return Err("Direção de movimentação inválida.".into()),
                };
                self.subjects.swap(index, destination);
            }
            Action::Goal {
                day,
                subject,
                minutes,
            } => {
                self.subject(subject)?;
                if minutes > 1440 {
                    return Err("Use uma meta de até 1.440 minutos.".into());
                }
                self.goals.retain(|g| g.day != day || g.subject != subject);
                if minutes > 0 {
                    self.goals.push(Goal {
                        day,
                        subject,
                        minutes,
                    });
                }
            }
            Action::Task { day, title: value } => {
                let title = title(value)?;
                let id = self.id()?;
                self.tasks.push(Task {
                    id,
                    day,
                    title,
                    done: false,
                });
            }
            Action::RenameTask { id, title: value } => {
                let title = title(value)?;
                let task = self
                    .tasks
                    .iter_mut()
                    .find(|task| task.id == id)
                    .ok_or("Afazer não encontrado.")?;
                task.title = title;
            }
            Action::MoveTask {
                id,
                day,
                destination,
            } => {
                let task = self
                    .tasks
                    .iter_mut()
                    .find(|task| task.id == id)
                    .ok_or("Afazer não encontrado.")?;
                if task.day != day {
                    return Err("Afazer não encontrado nesta data.".into());
                }
                task.day = destination;
            }
            Action::ToggleTask { id } => {
                let task = self
                    .tasks
                    .iter_mut()
                    .find(|t| t.id == id)
                    .ok_or("Afazer não encontrado.")?;
                task.done = !task.done;
            }
            Action::DeleteTask { id } => self.tasks.retain(|task| task.id != id),
            Action::Exercise {
                day,
                subject,
                title: value,
            } => {
                self.subject(subject)?;
                let title = title(value)?;
                let id = self.id()?;
                self.exercises.push(Exercise {
                    id,
                    subject,
                    title,
                    done: None,
                });
                self.plan(day, id);
            }
            Action::RenameExercise { id, title: value } => {
                let title = title(value)?;
                let exercise = self
                    .exercises
                    .iter_mut()
                    .find(|exercise| exercise.id == id)
                    .ok_or("Exercício não encontrado.")?;
                exercise.title = title;
            }
            Action::MoveExercise {
                id,
                day,
                destination,
            } => {
                let exists = self.exercises.iter().any(|exercise| exercise.id == id);
                if !exists {
                    return Err("Exercício não encontrado.".into());
                }
                let source = self
                    .planned
                    .iter()
                    .position(|planned| planned.day == day && planned.exercise == id)
                    .ok_or("Exercício não planejado para esta data.")?;
                if day == destination {
                    return Ok(());
                }
                if self
                    .planned
                    .iter()
                    .any(|planned| planned.day == destination && planned.exercise == id)
                {
                    return Err("O exercício já está planejado para a data de destino.".into());
                }
                self.planned[source].day = destination;
            }
            Action::PlanExercise { day, id } => {
                if !self.exercises.iter().any(|e| e.id == id) {
                    return Err("Exercício não encontrado.".into());
                }
                self.plan(day, id);
            }
            Action::UnplanExercise { day, id } => self
                .planned
                .retain(|planned| planned.day != day || planned.exercise != id),
            Action::DeleteExercise { day, id } => {
                let Some(exercise) = self.exercises.iter().find(|exercise| exercise.id == id)
                else {
                    return Ok(());
                };
                if !self
                    .planned
                    .iter()
                    .any(|planned| planned.day == day && planned.exercise == id)
                {
                    return Err("Exercício não planejado para esta data.".into());
                }
                if exercise.done.is_some()
                    || self.sessions.iter().any(|session| {
                        session
                            .attempts
                            .iter()
                            .any(|attempt| attempt.exercise == id)
                    })
                    || self
                        .planned
                        .iter()
                        .any(|planned| planned.exercise == id && planned.day != day)
                {
                    return Err(
                        "O exercício tem conclusão, tentativas ou outros dias planejados.".into(),
                    );
                }
                self.exercises.retain(|exercise| exercise.id != id);
                self.planned
                    .retain(|planned| planned.day != day || planned.exercise != id);
            }
            Action::ToggleExercise { day, id } => {
                let e = self
                    .exercises
                    .iter_mut()
                    .find(|e| e.id == id)
                    .ok_or("Exercício não encontrado.")?;
                e.done = if e.done.is_some() { None } else { Some(day) };
            }
            Action::Start {
                subject,
                initial_seconds,
            } => {
                if initial_seconds > MAX_INITIAL_SECONDS {
                    return Err("O tempo inicial não pode passar de 24 horas.".into());
                }
                if self.active.is_some() {
                    return Err("Já existe uma sessão aberta.".into());
                }
                let session = self.add_session(now.date_naive(), subject, initial_seconds)?;
                self.active = Some(Active {
                    session,
                    attempt: None,
                    started: Some(now.timestamp()),
                });
            }
            Action::DeleteSession { id } => {
                if self
                    .active
                    .as_ref()
                    .is_some_and(|active| active.session == id)
                {
                    return Err("Finalize a sessão antes de excluí-la.".into());
                }
                let index = self
                    .sessions
                    .iter()
                    .position(|session| session.id == id)
                    .ok_or("Sessão não encontrada.")?;
                self.sessions.remove(index);
            }
            Action::SaveSessionNote {
                id,
                note: value,
                next_subject,
            } => {
                let note = value.trim();
                validate_session_note(note)?;
                let session_index = self
                    .sessions
                    .iter()
                    .position(|session| session.id == id)
                    .ok_or("Sessão não encontrada.")?;
                if self
                    .active
                    .as_ref()
                    .is_some_and(|active| active.session == id)
                {
                    return Err("Finalize a sessão antes de editar a anotação.".into());
                }
                if let Some(subject) = next_subject {
                    if self.active.is_some() {
                        return Err("Finalize a sessão aberta antes de iniciar outra.".into());
                    }
                    if subject == self.sessions[session_index].subject {
                        return Err("Escolha uma matéria diferente para a próxima sessão.".into());
                    }
                    self.apply(
                        Action::Start {
                            subject,
                            initial_seconds: 0,
                        },
                        now,
                        elapsed,
                    )?;
                }
                self.sessions[session_index].note = note.into();
            }
            Action::Select { exercise } => {
                let active = self.active.as_mut().ok_or("Inicie uma sessão primeiro.")?;
                let session = self
                    .sessions
                    .iter_mut()
                    .find(|s| s.id == active.session)
                    .unwrap();
                let current = active.attempt.map(|index| session.attempts[index].exercise);
                if exercise == current {
                    return Ok(());
                }
                if let Some(id) = exercise {
                    if !self
                        .exercises
                        .iter()
                        .any(|e| e.id == id && e.subject == session.subject)
                    {
                        return Err("Escolha um exercício da matéria da sessão.".into());
                    }
                }
                if active.started.is_some() {
                    Self::credit(
                        session,
                        active.attempt,
                        elapsed.ok_or("Recupere o trecho em aberto primeiro.")?,
                    )?;
                    active.started = Some(now.timestamp());
                }
                active.attempt = exercise.map(|id| {
                    session.attempts.push(Attempt {
                        exercise: id,
                        seconds: 0,
                    });
                    session.attempts.len() - 1
                });
            }
            Action::Pause | Action::Finish | Action::Recover { .. } => {
                let active = self.active.as_mut().ok_or("Não há sessão aberta.")?;
                if active.started.is_some() {
                    let seconds = match action {
                        Action::Recover { seconds } if elapsed.is_none() => seconds,
                        Action::Recover { .. } => {
                            return Err("A sessão ainda está em andamento.".into())
                        }
                        _ => elapsed.ok_or("Recupere o trecho em aberto primeiro.")?,
                    };
                    let session = self
                        .sessions
                        .iter_mut()
                        .find(|s| s.id == active.session)
                        .unwrap();
                    Self::credit(session, active.attempt, seconds)?;
                    active.started = None;
                }
                if matches!(action, Action::Finish) {
                    self.active = None;
                }
            }
            Action::Resume => {
                let active = self.active.as_mut().ok_or("Não há sessão aberta.")?;
                if active.started.is_some() {
                    return Err("A sessão já está em andamento.".into());
                }
                active.started = Some(now.timestamp());
            }
            Action::Manual {
                day,
                subject,
                seconds,
            } => {
                if seconds == 0 || seconds > MAX_SECONDS {
                    return Err("Informe uma duração válida.".into());
                }
                self.add_session(day, subject, seconds)?;
            }
            Action::Correction {
                id,
                attempt,
                seconds,
            } => {
                if self.active.as_ref().is_some_and(|a| a.session == id) {
                    return Err("Finalize a sessão antes de corrigir o tempo.".into());
                }
                let session = self
                    .sessions
                    .iter_mut()
                    .find(|s| s.id == id)
                    .ok_or("Sessão não encontrada.")?;
                if seconds > MAX_SECONDS {
                    return Err("Informe uma duração válida.".into());
                }
                match attempt {
                    Some(i) => {
                        session
                            .attempts
                            .get_mut(i)
                            .ok_or("Tentativa não encontrada.")?
                            .seconds = seconds
                    }
                    None => {
                        let exercises: u64 = session.attempts.iter().map(|a| a.seconds).sum();
                        session.other = seconds.checked_sub(exercises).ok_or(
                            "O total precisa cobrir as tentativas. Corrija os exercícios primeiro.",
                        )?;
                    }
                }
            }
        }
        Ok(())
    }

    fn credit(session: &mut Session, attempt: Option<usize>, seconds: u64) -> Result<()> {
        let target = match attempt {
            Some(i) => &mut session.attempts[i].seconds,
            None => &mut session.other,
        };
        *target = target
            .checked_add(seconds)
            .filter(|s| *s <= MAX_SECONDS)
            .ok_or("Duração acima do limite.")?;
        Ok(())
    }

    pub fn validate(&self) -> Result<()> {
        use std::collections::HashSet;
        let mut ids = HashSet::new();
        let unique_daily_goal_defaults = self
            .daily_goal_defaults
            .iter()
            .map(|goal| goal.day)
            .collect::<HashSet<_>>()
            .len()
            == self.daily_goal_defaults.len();
        let unique_daily_goal_overrides = self
            .daily_goal_overrides
            .iter()
            .map(|goal| goal.day)
            .collect::<HashSet<_>>()
            .len()
            == self.daily_goal_overrides.len();
        let valid_ids = self
            .subjects
            .iter()
            .map(|s| s.id)
            .chain(self.tasks.iter().map(|t| t.id))
            .chain(self.exercises.iter().map(|e| e.id))
            .chain(self.sessions.iter().map(|s| s.id))
            .all(|id| id > 0 && id <= self.next_id && ids.insert(id));
        let valid = valid_ids
            && self.next_id < (1 << 53)
            && self.subjects.iter().all(|s| title(s.name.clone()).is_ok())
            && self.tasks.iter().all(|t| title(t.title.clone()).is_ok())
            && self
                .goals
                .iter()
                .all(|g| g.minutes > 0 && g.minutes <= 1440 && self.subject(g.subject).is_ok())
            && unique_daily_goal_defaults
            && self
                .daily_goal_defaults
                .iter()
                .all(|goal| validate_day(goal.day).is_ok() && goal.minutes <= MAX_GOAL_MINUTES)
            && unique_daily_goal_overrides
            && self
                .daily_goal_overrides
                .iter()
                .all(|goal| validate_day(goal.day).is_ok() && goal.minutes <= MAX_GOAL_MINUTES)
            && self
                .exercises
                .iter()
                .all(|e| self.subject(e.subject).is_ok() && title(e.title.clone()).is_ok())
            && self
                .planned
                .iter()
                .all(|p| self.exercises.iter().any(|e| e.id == p.exercise))
            && self.sessions.iter().all(|s| {
                self.subject(s.subject).is_ok()
                    && validate_session_note(&s.note).is_ok()
                    && s.other <= MAX_SECONDS
                    && s.attempts.iter().all(|a| {
                        a.seconds <= MAX_SECONDS
                            && self
                                .exercises
                                .iter()
                                .any(|e| e.id == a.exercise && e.subject == s.subject)
                    })
            })
            && self.active.as_ref().is_none_or(|a| {
                self.sessions
                    .iter()
                    .any(|s| s.id == a.session && a.attempt.is_none_or(|i| i < s.attempts.len()))
            });
        valid
            .then_some(())
            .ok_or("Os dados do Horas estão inconsistentes.".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::{Duration, TimeZone};

    #[test]
    fn daily_goal_defaults_keep_history_and_zero_disables_future_days() {
        let first = Local.with_ymd_and_hms(2026, 5, 12, 10, 0, 0).unwrap();
        let third = first + Duration::days(2);
        let fifth = first + Duration::days(4);
        let mut data = Data::default();
        data.apply(Action::DailyGoalDefault { minutes: 60 }, first, None)
            .unwrap();
        data.apply(Action::DailyGoalDefault { minutes: 90 }, third, None)
            .unwrap();
        data.apply(Action::DailyGoalDefault { minutes: 0 }, fifth, None)
            .unwrap();

        assert_eq!(data.daily_goal_minutes(first.date_naive()), Some(60));
        assert_eq!(
            data.daily_goal_minutes((first + Duration::days(1)).date_naive()),
            Some(60)
        );
        assert_eq!(data.daily_goal_minutes(third.date_naive()), Some(90));
        assert_eq!(data.daily_goal_minutes(fifth.date_naive()), Some(0));
        assert_eq!(
            data.daily_goal_defaults
                .iter()
                .map(|goal| (goal.day, goal.minutes))
                .collect::<Vec<_>>(),
            vec![
                (first.date_naive(), 60),
                (third.date_naive(), 90),
                (fifth.date_naive(), 0)
            ]
        );
        assert_eq!(
            serde_json::from_str::<Data>("{}")
                .unwrap()
                .daily_goal_defaults
                .len(),
            0
        );
        data.validate().unwrap();
    }

    #[test]
    fn daily_goal_overrides_skip_a_day_and_can_return_to_default() {
        let now = Local.with_ymd_and_hms(2026, 5, 12, 10, 0, 0).unwrap();
        let day = now.date_naive().succ_opt().unwrap();
        let mut data = Data::default();
        data.apply(Action::DailyGoalDefault { minutes: 60 }, now, None)
            .unwrap();
        data.apply(
            Action::DailyGoalOverride {
                day,
                minutes: Some(0),
            },
            now,
            None,
        )
        .unwrap();
        assert_eq!(data.daily_goal_minutes(day), Some(0));

        data.apply(Action::DailyGoalOverride { day, minutes: None }, now, None)
            .unwrap();
        assert_eq!(data.daily_goal_minutes(day), Some(60));
        assert!(data
            .apply(
                Action::DailyGoalOverride {
                    day,
                    minutes: Some(MAX_GOAL_MINUTES + 1),
                },
                now,
                None,
            )
            .is_err());
        assert!(data
            .apply(
                Action::DailyGoalOverride {
                    day: NaiveDate::from_ymd_opt(1899, 12, 31).unwrap(),
                    minutes: Some(30),
                },
                now,
                None,
            )
            .is_err());
        data.validate().unwrap();

        let mut duplicate = Data::default();
        duplicate.daily_goal_defaults = vec![
            DailyGoalDefault { day, minutes: 30 },
            DailyGoalDefault { day, minutes: 60 },
        ];
        assert!(duplicate.validate().is_err());
    }

    #[test]
    fn moving_subject_preserves_linked_ids_and_data() {
        let now = Local.with_ymd_and_hms(2026, 5, 12, 10, 0, 0).unwrap();
        let day = now.date_naive();
        let mut data = Data::default();
        for name in ["Música", "Programação", "História"] {
            data.apply(Action::Subject { name: name.into() }, now, None)
                .unwrap();
        }
        data.apply(
            Action::Goal {
                day,
                subject: 2,
                minutes: 25,
            },
            now,
            None,
        )
        .unwrap();
        data.apply(
            Action::Manual {
                day,
                subject: 2,
                seconds: 60,
            },
            now,
            None,
        )
        .unwrap();

        data.apply(
            Action::MoveSubject {
                id: 2,
                direction: "up".into(),
            },
            now,
            None,
        )
        .unwrap();
        assert_eq!(
            data.subjects
                .iter()
                .map(|subject| subject.id)
                .collect::<Vec<_>>(),
            vec![2, 1, 3]
        );
        assert_eq!(data.goals[0].subject, 2);
        assert_eq!(data.sessions[0].subject, 2);
        assert!(data
            .apply(
                Action::MoveSubject {
                    id: 2,
                    direction: "up".into(),
                },
                now,
                None,
            )
            .is_err());
        assert!(data
            .apply(
                Action::MoveSubject {
                    id: 2,
                    direction: "sideways".into(),
                },
                now,
                None,
            )
            .is_err());
        data.validate().unwrap();
    }

    #[test]
    fn pending_goals_include_daily_total_and_live_time_once() {
        let now = Local.with_ymd_and_hms(2026, 5, 12, 10, 0, 0).unwrap();
        let day = now.date_naive();
        let mut data = Data::default();
        for name in ["Música", "Programação"] {
            data.apply(Action::Subject { name: name.into() }, now, None)
                .unwrap();
        }
        data.apply(Action::DailyGoalDefault { minutes: 10 }, now, None)
            .unwrap();
        data.apply(
            Action::Goal {
                day,
                subject: 1,
                minutes: 5,
            },
            now,
            None,
        )
        .unwrap();
        data.apply(
            Action::Manual {
                day,
                subject: 2,
                seconds: 60,
            },
            now,
            None,
        )
        .unwrap();
        data.apply(
            Action::Start {
                subject: 1,
                initial_seconds: 120,
            },
            now,
            None,
        )
        .unwrap();

        assert_eq!(
            data.pending_goals(day, 120),
            vec![("Meta do dia".into(), 300), ("Música".into(), 60)]
        );
    }

    #[test]
    fn sessions_count_study_once_and_keep_attempts_across_days() {
        let now = Local.with_ymd_and_hms(2026, 5, 12, 23, 50, 0).unwrap();
        let day = now.date_naive();
        let tomorrow = day.succ_opt().unwrap();
        let mut data = Data::default();
        data.apply(
            Action::Subject {
                name: "Matemática".into(),
            },
            now,
            None,
        )
        .unwrap();
        data.apply(
            Action::Exercise {
                day,
                subject: 1,
                title: "Exercício 1".into(),
            },
            now,
            None,
        )
        .unwrap();
        data.apply(
            Action::Exercise {
                day,
                subject: 1,
                title: "Exercício 2".into(),
            },
            now,
            None,
        )
        .unwrap();
        data.apply(
            Action::Start {
                subject: 1,
                initial_seconds: 0,
            },
            now,
            None,
        )
        .unwrap();
        assert!(data
            .apply(
                Action::Start {
                    subject: 1,
                    initial_seconds: 0,
                },
                now,
                Some(0)
            )
            .is_err());
        data.apply(
            Action::Select { exercise: Some(2) },
            now + Duration::minutes(5),
            Some(300),
        )
        .unwrap();
        data.apply(Action::Pause, now + Duration::minutes(8), Some(180))
            .unwrap();
        data.apply(Action::Resume, now + Duration::minutes(13), None)
            .unwrap();
        data.apply(
            Action::Select { exercise: Some(3) },
            now + Duration::minutes(15),
            Some(120),
        )
        .unwrap();
        data.apply(Action::Finish, now + Duration::minutes(25), Some(600))
            .unwrap();
        assert_eq!(data.sessions[0].day, day);
        assert_eq!(data.sessions[0].other, 300);
        assert_eq!(data.sessions[0].attempts[0].seconds, 300);
        assert_eq!(data.sessions[0].attempts[1].seconds, 600);

        data.apply(
            Action::Goal {
                day,
                subject: 1,
                minutes: 45,
            },
            now,
            None,
        )
        .unwrap();
        data.apply(
            Action::Manual {
                day,
                subject: 1,
                seconds: 1500,
            },
            now,
            None,
        )
        .unwrap();
        let total: u64 = data
            .sessions
            .iter()
            .map(|s| s.other + s.attempts.iter().map(|a| a.seconds).sum::<u64>())
            .sum();
        assert_eq!(total, 45 * 60);
        assert!(data.exercises.iter().all(|e| e.done.is_none()));
        assert!(data
            .apply(
                Action::Correction {
                    id: 4,
                    attempt: None,
                    seconds: 800
                },
                now,
                None
            )
            .is_err());
        data.apply(
            Action::Correction {
                id: 4,
                attempt: Some(0),
                seconds: 200,
            },
            now,
            None,
        )
        .unwrap();
        data.apply(
            Action::Correction {
                id: 4,
                attempt: None,
                seconds: 1000,
            },
            now,
            None,
        )
        .unwrap();
        assert_eq!(data.sessions[0].other, 200);

        data.apply(
            Action::PlanExercise {
                day: tomorrow,
                id: 2,
            },
            now,
            None,
        )
        .unwrap();
        data.apply(
            Action::Start {
                subject: 1,
                initial_seconds: 0,
            },
            now + Duration::days(1),
            None,
        )
        .unwrap();
        data.apply(Action::Select { exercise: Some(2) }, now, Some(0))
            .unwrap();
        assert!(data.apply(Action::Finish, now, None).is_err());
        data.apply(Action::Recover { seconds: 90 }, now, None)
            .unwrap();
        data.apply(Action::Finish, now, None).unwrap();
        assert_eq!(data.sessions[2].attempts[0].seconds, 90);
        assert_eq!(
            data.sessions[2].attempts[0].exercise,
            data.sessions[0].attempts[0].exercise
        );
        assert_eq!(data.planned.iter().filter(|p| p.exercise == 2).count(), 2);
        data.validate().unwrap();
    }

    #[test]
    fn unplanning_exercise_preserves_reuse_completion_and_session_history() {
        let now = Local.with_ymd_and_hms(2026, 5, 12, 10, 0, 0).unwrap();
        let day = now.date_naive();
        let tomorrow = day.succ_opt().unwrap();
        let mut data = Data::default();
        data.apply(
            Action::Subject {
                name: "Matemática".into(),
            },
            now,
            None,
        )
        .unwrap();
        data.apply(
            Action::Exercise {
                day,
                subject: 1,
                title: "Exercício 1".into(),
            },
            now,
            None,
        )
        .unwrap();
        data.apply(
            Action::PlanExercise {
                day: tomorrow,
                id: 2,
            },
            now,
            None,
        )
        .unwrap();
        data.apply(Action::ToggleExercise { day, id: 2 }, now, None)
            .unwrap();
        data.apply(
            Action::Start {
                subject: 1,
                initial_seconds: 0,
            },
            now,
            None,
        )
        .unwrap();
        data.apply(Action::Select { exercise: Some(2) }, now, Some(0))
            .unwrap();
        data.apply(Action::Finish, now + Duration::minutes(1), Some(60))
            .unwrap();

        data.apply(Action::UnplanExercise { day, id: 2 }, now, None)
            .unwrap();
        data.apply(Action::UnplanExercise { day, id: 2 }, now, None)
            .unwrap();

        assert_eq!(data.planned.len(), 1);
        assert_eq!(data.planned[0].day, tomorrow);
        assert_eq!(data.exercises[0].done, Some(day));
        assert_eq!(data.sessions[0].attempts[0].exercise, 2);
        assert_eq!(data.sessions[0].attempts[0].seconds, 60);
        data.validate().unwrap();
    }

    #[test]
    fn deleting_task_is_idempotent_and_keeps_other_tasks() {
        let now = Local.with_ymd_and_hms(2026, 5, 12, 10, 0, 0).unwrap();
        let day = now.date_naive();
        let mut data = Data::default();
        for title in ["Revisar notas", "Ler capítulo"] {
            data.apply(
                Action::Task {
                    day,
                    title: title.into(),
                },
                now,
                None,
            )
            .unwrap();
        }
        data.apply(Action::ToggleTask { id: 2 }, now, None).unwrap();

        data.apply(Action::DeleteTask { id: 1 }, now, None).unwrap();
        data.apply(Action::DeleteTask { id: 1 }, now, None).unwrap();

        assert_eq!(data.tasks.len(), 1);
        assert_eq!(data.tasks[0].id, 2);
        assert_eq!(data.tasks[0].title, "Ler capítulo");
        assert!(data.tasks[0].done);
        data.validate().unwrap();
    }

    #[test]
    fn deleting_exercise_requires_one_planned_day_and_no_history() {
        let now = Local.with_ymd_and_hms(2026, 5, 12, 10, 0, 0).unwrap();
        let day = now.date_naive();
        let tomorrow = day.succ_opt().unwrap();
        let mut data = Data::default();
        data.apply(
            Action::Subject {
                name: "Matemática".into(),
            },
            now,
            None,
        )
        .unwrap();
        for title in [
            "Exercício removível",
            "Reaproveitado",
            "Com tentativa",
            "Concluído",
        ] {
            data.apply(
                Action::Exercise {
                    day,
                    subject: 1,
                    title: title.into(),
                },
                now,
                None,
            )
            .unwrap();
        }

        let missing_day = serde_json::to_value(&data).unwrap();
        assert!(data
            .apply(
                Action::DeleteExercise {
                    day: tomorrow,
                    id: 2
                },
                now,
                None
            )
            .is_err());
        assert_eq!(serde_json::to_value(&data).unwrap(), missing_day);

        data.apply(Action::DeleteExercise { day, id: 2 }, now, None)
            .unwrap();
        data.apply(Action::DeleteExercise { day, id: 2 }, now, None)
            .unwrap();
        assert!(data.exercises.iter().all(|exercise| exercise.id != 2));
        assert!(data.planned.iter().all(|planned| planned.exercise != 2));

        data.apply(
            Action::PlanExercise {
                day: tomorrow,
                id: 3,
            },
            now,
            None,
        )
        .unwrap();
        let planned_on_two_days = serde_json::to_value(&data).unwrap();
        assert!(data
            .apply(Action::DeleteExercise { day, id: 3 }, now, None)
            .is_err());
        assert_eq!(serde_json::to_value(&data).unwrap(), planned_on_two_days);

        data.apply(Action::ToggleExercise { day, id: 5 }, now, None)
            .unwrap();
        let completed = serde_json::to_value(&data).unwrap();
        assert!(data
            .apply(Action::DeleteExercise { day, id: 5 }, now, None)
            .is_err());
        assert_eq!(serde_json::to_value(&data).unwrap(), completed);

        data.apply(
            Action::Start {
                subject: 1,
                initial_seconds: 0,
            },
            now,
            None,
        )
        .unwrap();
        data.apply(Action::Select { exercise: Some(4) }, now, Some(0))
            .unwrap();
        assert_eq!(data.sessions[0].attempts[0].seconds, 0);
        let active_attempt = serde_json::to_value(&data).unwrap();
        assert!(data
            .apply(Action::DeleteExercise { day, id: 4 }, now, Some(0))
            .is_err());
        assert_eq!(serde_json::to_value(&data).unwrap(), active_attempt);
        data.validate().unwrap();
    }

    #[test]
    fn starting_with_initial_time_keeps_the_live_clock_at_now() {
        let now = Local.with_ymd_and_hms(2026, 5, 12, 10, 0, 0).unwrap();
        let mut data = Data::default();
        data.apply(
            Action::Subject {
                name: "Matemática".into(),
            },
            now,
            None,
        )
        .unwrap();

        let before = serde_json::to_value(&data).unwrap();
        assert!(data
            .apply(
                Action::Start {
                    subject: 1,
                    initial_seconds: MAX_INITIAL_SECONDS + 1,
                },
                now,
                None,
            )
            .is_err());
        assert_eq!(serde_json::to_value(&data).unwrap(), before);

        data.apply(
            Action::Start {
                subject: 1,
                initial_seconds: MAX_INITIAL_SECONDS,
            },
            now,
            None,
        )
        .unwrap();
        assert_eq!(data.sessions[0].other, MAX_INITIAL_SECONDS);
        assert_eq!(data.active.as_ref().unwrap().started, Some(now.timestamp()));

        data.apply(Action::Pause, now + Duration::minutes(1), Some(60))
            .unwrap();
        assert_eq!(data.sessions[0].other, MAX_INITIAL_SECONDS + 60);
        data.validate().unwrap();

        let mut legacy = Data::default();
        legacy
            .apply(
                Action::Subject {
                    name: "Matemática".into(),
                },
                now,
                None,
            )
            .unwrap();
        let action: Action = serde_json::from_str(r#"{"type":"start","subject":1}"#).unwrap();
        legacy.apply(action, now, None).unwrap();
        assert_eq!(legacy.sessions[0].other, 0);
        assert_eq!(
            legacy.active.as_ref().unwrap().started,
            Some(now.timestamp())
        );
    }

    #[test]
    fn deleting_ended_session_removes_its_attempts_and_protects_active_sessions() {
        let now = Local.with_ymd_and_hms(2026, 5, 12, 10, 0, 0).unwrap();
        let day = now.date_naive();
        let mut data = Data::default();
        data.apply(
            Action::Subject {
                name: "Matemática".into(),
            },
            now,
            None,
        )
        .unwrap();
        data.apply(
            Action::Exercise {
                day,
                subject: 1,
                title: "Exercício 1".into(),
            },
            now,
            None,
        )
        .unwrap();
        data.apply(
            Action::Start {
                subject: 1,
                initial_seconds: 20,
            },
            now,
            None,
        )
        .unwrap();
        data.apply(Action::Select { exercise: Some(2) }, now, Some(0))
            .unwrap();

        let running = serde_json::to_value(&data).unwrap();
        assert!(data
            .apply(Action::DeleteSession { id: 3 }, now, Some(0))
            .is_err());
        assert_eq!(serde_json::to_value(&data).unwrap(), running);

        data.apply(Action::Pause, now + Duration::seconds(10), Some(10))
            .unwrap();
        let paused = serde_json::to_value(&data).unwrap();
        assert!(data
            .apply(Action::DeleteSession { id: 3 }, now, None)
            .is_err());
        assert_eq!(serde_json::to_value(&data).unwrap(), paused);

        data.apply(Action::Resume, now + Duration::minutes(1), None)
            .unwrap();
        data.apply(Action::Finish, now + Duration::minutes(2), Some(30))
            .unwrap();
        data.apply(
            Action::Manual {
                day,
                subject: 1,
                seconds: 120,
            },
            now,
            None,
        )
        .unwrap();
        assert_eq!(data.sessions[0].attempts[0].seconds, 40);
        assert_eq!(data.sessions.len(), 2);

        data.apply(Action::DeleteSession { id: 3 }, now, None)
            .unwrap();

        assert_eq!(data.sessions.len(), 1);
        assert_eq!(data.sessions[0].id, 4);
        assert_eq!(data.sessions[0].other, 120);
        assert!(data.sessions[0].attempts.is_empty());
        assert_eq!(data.exercises[0].id, 2);
        data.validate().unwrap();
    }

    #[test]
    fn renaming_and_moving_exercises_and_tasks_preserves_their_identity_and_state() {
        let now = Local.with_ymd_and_hms(2026, 5, 12, 10, 0, 0).unwrap();
        let day = now.date_naive();
        let tomorrow = day.succ_opt().unwrap();
        let mut data = Data::default();
        data.apply(
            Action::Subject {
                name: "Matemática".into(),
            },
            now,
            None,
        )
        .unwrap();
        for title in ["Conflito", "Com histórico"] {
            data.apply(
                Action::Exercise {
                    day,
                    subject: 1,
                    title: title.into(),
                },
                now,
                None,
            )
            .unwrap();
        }
        data.apply(
            Action::PlanExercise {
                day: tomorrow,
                id: 2,
            },
            now,
            None,
        )
        .unwrap();
        data.apply(Action::ToggleExercise { day, id: 3 }, now, None)
            .unwrap();
        data.apply(
            Action::Start {
                subject: 1,
                initial_seconds: 0,
            },
            now,
            None,
        )
        .unwrap();
        data.apply(Action::Select { exercise: Some(3) }, now, Some(0))
            .unwrap();
        data.apply(Action::Finish, now + Duration::seconds(40), Some(40))
            .unwrap();
        for title in ["Afazer concluído", "Outro afazer"] {
            data.apply(
                Action::Task {
                    day,
                    title: title.into(),
                },
                now,
                None,
            )
            .unwrap();
        }
        data.apply(Action::ToggleTask { id: 5 }, now, None).unwrap();

        let conflict = serde_json::to_value(&data).unwrap();
        assert!(data
            .apply(
                Action::MoveExercise {
                    id: 2,
                    day,
                    destination: tomorrow,
                },
                now,
                None,
            )
            .is_err());
        assert_eq!(serde_json::to_value(&data).unwrap(), conflict);

        data.apply(
            Action::RenameExercise {
                id: 3,
                title: "Título atualizado".into(),
            },
            now,
            None,
        )
        .unwrap();
        data.apply(
            Action::MoveExercise {
                id: 3,
                day,
                destination: tomorrow,
            },
            now,
            None,
        )
        .unwrap();
        let same_day = serde_json::to_value(&data).unwrap();
        data.apply(
            Action::MoveExercise {
                id: 3,
                day: tomorrow,
                destination: tomorrow,
            },
            now,
            None,
        )
        .unwrap();
        assert_eq!(serde_json::to_value(&data).unwrap(), same_day);

        data.apply(
            Action::RenameTask {
                id: 5,
                title: "Afazer atualizado".into(),
            },
            now,
            None,
        )
        .unwrap();
        data.apply(
            Action::MoveTask {
                id: 5,
                day,
                destination: tomorrow,
            },
            now,
            None,
        )
        .unwrap();

        assert_eq!(data.exercises[1].id, 3);
        assert_eq!(data.exercises[1].title, "Título atualizado");
        assert_eq!(data.exercises[1].done, Some(day));
        assert_eq!(data.sessions[0].attempts[0].exercise, 3);
        assert_eq!(data.sessions[0].attempts[0].seconds, 40);
        assert!(data
            .planned
            .iter()
            .any(|planned| planned.day == tomorrow && planned.exercise == 3));
        assert_eq!(data.tasks[0].id, 5);
        assert_eq!(data.tasks[0].title, "Afazer atualizado");
        assert_eq!(data.tasks[0].day, tomorrow);
        assert!(data.tasks[0].done);
        assert_eq!(data.tasks[1].day, day);
        assert_eq!(data.tasks[1].title, "Outro afazer");
        data.validate().unwrap();

        let unchanged = serde_json::to_value(&data).unwrap();
        assert!(data
            .apply(
                Action::RenameTask {
                    id: 5,
                    title: "   ".into(),
                },
                now,
                None,
            )
            .is_err());
        assert_eq!(serde_json::to_value(&data).unwrap(), unchanged);
    }

    #[test]
    fn pending_goals_include_live_time_once_and_ignore_other_days() {
        let now = Local.with_ymd_and_hms(2026, 5, 12, 10, 0, 0).unwrap();
        let day = now.date_naive();
        let yesterday = day.pred_opt().unwrap();
        let mut data = Data::default();
        for name in ["Álgebra", "Programação", "História"] {
            data.apply(Action::Subject { name: name.into() }, now, None)
                .unwrap();
        }
        for (subject, minutes) in [(1, 10), (2, 10), (3, 5)] {
            data.apply(
                Action::Goal {
                    day,
                    subject,
                    minutes,
                },
                now,
                None,
            )
            .unwrap();
        }
        data.apply(
            Action::Manual {
                day,
                subject: 2,
                seconds: 120,
            },
            now,
            None,
        )
        .unwrap();
        data.apply(
            Action::Manual {
                day: yesterday,
                subject: 2,
                seconds: 900,
            },
            now,
            None,
        )
        .unwrap();
        data.apply(
            Action::Manual {
                day: yesterday,
                subject: 3,
                seconds: 300,
            },
            now,
            None,
        )
        .unwrap();
        data.apply(
            Action::Start {
                subject: 1,
                initial_seconds: 420,
            },
            now,
            None,
        )
        .unwrap();

        assert_eq!(
            data.pending_goals(day, 180),
            vec![("Programação".into(), 480), ("História".into(), 300)]
        );
        assert!(data.pending_goals(yesterday, 180).is_empty());
    }

    #[test]
    fn session_notes_deserialize_trim_allow_empty_and_enforce_the_limit() {
        let old: Session = serde_json::from_str(
            r#"{"id":2,"day":"2026-05-12","subject":1,"attempts":[],"other":0}"#,
        )
        .unwrap();
        assert!(old.note.is_empty());

        let now = Local.with_ymd_and_hms(2026, 5, 12, 10, 0, 0).unwrap();
        let day = now.date_naive();
        let mut data = Data::default();
        data.apply(
            Action::Subject {
                name: "Matemática".into(),
            },
            now,
            None,
        )
        .unwrap();
        data.apply(
            Action::Manual {
                day,
                subject: 1,
                seconds: 60,
            },
            now,
            None,
        )
        .unwrap();

        let action: Action = serde_json::from_str(
            r#"{"type":"save_session_note","id":2,"note":"  Registro da sessão  "}"#,
        )
        .unwrap();
        data.apply(action, now, None).unwrap();
        assert_eq!(data.sessions[0].note, "Registro da sessão");

        data.apply(
            Action::SaveSessionNote {
                id: 2,
                note: "x".repeat(1000),
                next_subject: None,
            },
            now,
            None,
        )
        .unwrap();
        let before_over_limit = serde_json::to_value(&data).unwrap();
        assert!(data
            .apply(
                Action::SaveSessionNote {
                    id: 2,
                    note: "x".repeat(1001),
                    next_subject: None,
                },
                now,
                None,
            )
            .is_err());
        assert_eq!(serde_json::to_value(&data).unwrap(), before_over_limit);

        let mut invalid_restore = data.clone();
        invalid_restore.sessions[0].note = "x".repeat(1001);
        assert!(invalid_restore.validate().is_err());

        data.apply(
            Action::SaveSessionNote {
                id: 2,
                note: String::new(),
                next_subject: None,
            },
            now,
            None,
        )
        .unwrap();
        assert!(data.sessions[0].note.is_empty());

        let missing = serde_json::to_value(&data).unwrap();
        assert!(data
            .apply(
                Action::SaveSessionNote {
                    id: 99,
                    note: "não salvar".into(),
                    next_subject: None,
                },
                now,
                None,
            )
            .is_err());
        assert_eq!(serde_json::to_value(&data).unwrap(), missing);

        data.apply(
            Action::Start {
                subject: 1,
                initial_seconds: 0,
            },
            now,
            None,
        )
        .unwrap();
        let open = serde_json::to_value(&data).unwrap();
        assert!(data
            .apply(
                Action::SaveSessionNote {
                    id: 3,
                    note: "não salvar".into(),
                    next_subject: None,
                },
                now,
                Some(0),
            )
            .is_err());
        assert_eq!(serde_json::to_value(&data).unwrap(), open);

        data.apply(
            Action::SaveSessionNote {
                id: 2,
                note: "Editada durante outra sessão".into(),
                next_subject: None,
            },
            now,
            Some(0),
        )
        .unwrap();
        assert_eq!(data.sessions.len(), 2);
        assert_eq!(data.sessions[0].note, "Editada durante outra sessão");
        assert_eq!(data.active.as_ref().unwrap().session, 3);
        data.validate().unwrap();
    }

    #[test]
    fn saving_a_note_can_start_a_different_subject_once_and_rolls_back_on_error() {
        let now = Local.with_ymd_and_hms(2026, 5, 12, 10, 0, 0).unwrap();
        let day = now.date_naive();
        let yesterday = day.pred_opt().unwrap();
        let mut data = Data::default();
        for name in ["Matemática", "Programação"] {
            data.apply(Action::Subject { name: name.into() }, now, None)
                .unwrap();
        }
        for (subject, minutes) in [(1, 10), (2, 5)] {
            data.apply(
                Action::Goal {
                    day,
                    subject,
                    minutes,
                },
                now,
                None,
            )
            .unwrap();
        }
        data.apply(
            Action::Manual {
                day: yesterday,
                subject: 2,
                seconds: 900,
            },
            now,
            None,
        )
        .unwrap();
        data.apply(
            Action::Manual {
                day,
                subject: 1,
                seconds: 120,
            },
            now,
            None,
        )
        .unwrap();

        let before_invalid_subject = serde_json::to_value(&data).unwrap();
        assert!(data
            .apply(
                Action::SaveSessionNote {
                    id: 4,
                    note: "não salvar".into(),
                    next_subject: Some(99),
                },
                now,
                None,
            )
            .is_err());
        assert_eq!(serde_json::to_value(&data).unwrap(), before_invalid_subject);
        assert!(data
            .apply(
                Action::SaveSessionNote {
                    id: 4,
                    note: "não salvar".into(),
                    next_subject: Some(1),
                },
                now,
                None,
            )
            .is_err());
        assert_eq!(serde_json::to_value(&data).unwrap(), before_invalid_subject);

        let next_start = now + Duration::hours(1);
        data.apply(
            Action::SaveSessionNote {
                id: 4,
                note: "  Revisão de álgebra  ".into(),
                next_subject: Some(2),
            },
            next_start,
            None,
        )
        .unwrap();

        assert_eq!(data.sessions.len(), 3);
        assert_eq!(data.sessions[1].subject, 1);
        assert_eq!(data.sessions[1].other, 120);
        assert_eq!(data.sessions[1].note, "Revisão de álgebra");
        assert_eq!(data.sessions[1].day, day);
        assert_eq!(data.sessions[2].subject, 2);
        assert_eq!(data.sessions[2].other, 0);
        assert_eq!(data.sessions[2].attempts.len(), 0);
        assert!(data.sessions[2].note.is_empty());
        assert_eq!(data.sessions[2].day, day);
        assert_eq!(data.active.as_ref().unwrap().session, 5);
        assert_eq!(
            data.active.as_ref().unwrap().started,
            Some(next_start.timestamp())
        );
        assert_eq!(
            data.pending_goals(day, 180),
            vec![("Matemática".into(), 480), ("Programação".into(), 120)]
        );

        let before_duplicate = serde_json::to_value(&data).unwrap();
        assert!(data
            .apply(
                Action::SaveSessionNote {
                    id: 4,
                    note: "não duplicar".into(),
                    next_subject: Some(2),
                },
                next_start,
                Some(1),
            )
            .is_err());
        assert_eq!(serde_json::to_value(&data).unwrap(), before_duplicate);
        assert_eq!(data.sessions.len(), 3);
        data.validate().unwrap();
    }
}
