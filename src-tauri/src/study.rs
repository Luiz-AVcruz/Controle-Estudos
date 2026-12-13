use crate::schedule::validate_day;
mod tasks;
use chrono::{DateTime, Datelike, Local, NaiveDate};
use serde::{Deserialize, Serialize};
use tasks::{Routine, Task, TaskTiming};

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
    routines: Vec<Routine>,
    categories: Vec<tasks::TaskCategory>,
    task_order: Vec<Id>,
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
    #[serde(skip_serializing_if = "Option::is_none")]
    minutes: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    weekdays: Option<[u32; 7]>,
    #[serde(skip_serializing_if = "Option::is_none")]
    subject: Option<Id>,
    #[serde(skip_serializing_if = "Option::is_none")]
    month: Option<NaiveDate>,
}

impl DailyGoalDefault {
    fn minutes_on(&self, day: NaiveDate) -> Option<u32> {
        self.weekdays
            .map(|weekdays| weekdays[day.weekday().num_days_from_monday() as usize])
            .or(self.minutes)
    }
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
struct Session {
    id: Id,
    day: NaiveDate,
    #[serde(skip_serializing_if = "Option::is_none")]
    studied_on: Option<NaiveDate>,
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
    GoalSchedule {
        subject: Option<Id>,
        month: Option<NaiveDate>,
        weekdays: Option<[u32; 7]>,
    },
    DailyGoalOverride {
        day: NaiveDate,
        minutes: Option<u32>,
    },
    MoveSubject {
        id: Id,
        before: Option<Id>,
    },
    Goal {
        day: NaiveDate,
        subject: Id,
        minutes: Option<u32>,
    },
    Task {
        #[serde(default)]
        timing: TaskTiming,
        #[serde(default)]
        carry: bool,
        #[serde(default)]
        category: Option<Id>,
        #[serde(default)]
        steps: Vec<String>,
        day: NaiveDate,
        title: String,
    },
    RenameTask {
        #[serde(default)]
        timing: TaskTiming,
        #[serde(default)]
        carry: bool,
        #[serde(default)]
        category: Option<Id>,
        #[serde(default)]
        steps: Vec<String>,
        id: Id,
        title: String,
    },
    MoveTask {
        id: Id,
        day: NaiveDate,
        destination: NaiveDate,
    },
    EditRoutine {
        id: Id,
        title: String,
        timing: TaskTiming,
        #[serde(default)]
        category: Option<Id>,
        #[serde(default)]
        steps: Vec<String>,
    },
    ToggleTaskStep {
        id: Id,
        day: NaiveDate,
        index: usize,
    },
    ToggleRoutineStep {
        id: Id,
        day: NaiveDate,
        index: usize,
    },
    Category {
        name: String,
    },
    RenameCategory {
        id: Id,
        name: String,
    },
    DeleteCategory {
        id: Id,
    },
    ReorderCategories {
        ids: Vec<Id>,
    },
    ReorderTasks {
        ids: Vec<Id>,
        id: Id,
        category: Option<Id>,
    },
    ToggleTask {
        #[serde(default)]
        day: Option<NaiveDate>,
        id: Id,
    },
    DeleteTask {
        id: Id,
    },
    AddRoutine {
        #[serde(default)]
        timing: TaskTiming,
        title: String,
        start: NaiveDate,
        weekdays: Vec<u32>,
        #[serde(default)]
        category: Option<Id>,
        #[serde(default)]
        steps: Vec<String>,
    },
    ToggleRoutine {
        id: Id,
        day: NaiveDate,
    },
    SkipRoutine {
        id: Id,
        day: NaiveDate,
    },
    EndRoutine {
        id: Id,
        day: NaiveDate,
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
        day: Option<NaiveDate>,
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

    fn goal_minutes(&self, day: NaiveDate, subject: Option<Id>) -> Option<u32> {
        let adjustment = match subject {
            Some(id) => self
                .goals
                .iter()
                .rfind(|goal| goal.day == day && goal.subject == id)
                .map(|goal| goal.minutes),
            None => self
                .daily_goal_overrides
                .iter()
                .find(|goal| goal.day == day)
                .map(|goal| goal.minutes),
        };
        let scheduled_minutes = |month| {
            self.daily_goal_defaults
                .iter()
                .filter(|goal| goal.subject == subject && goal.month == month && goal.day <= day)
                .max_by_key(|goal| goal.day)
                .and_then(|goal| goal.minutes_on(day))
        };
        adjustment
            .or_else(|| scheduled_minutes(day.with_day(1)))
            .or_else(|| scheduled_minutes(None))
    }

    fn add_session(
        &mut self,
        day: NaiveDate,
        subject: Id,
        other: u64,
        studied_on: Option<NaiveDate>,
    ) -> Result<Id> {
        self.subject(subject)?;
        let id = self.id()?;
        self.sessions.push(Session {
            id,
            day,
            studied_on,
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
        let mut studied_by_subject = std::collections::HashMap::<Id, u64>::new();
        let active_session = self.active.as_ref().map(|active| active.session);
        let mut studied_total = 0u64;
        for session in self.sessions.iter().filter(|session| session.day == day) {
            let elapsed = if active_session == Some(session.id) {
                live
            } else {
                0
            };
            let studied = session
                .attempts
                .iter()
                .map(|attempt| attempt.seconds)
                .fold(session.other, u64::saturating_add)
                .saturating_add(elapsed);
            let subject_total = studied_by_subject.entry(session.subject).or_default();
            *subject_total = subject_total.saturating_add(studied);
            studied_total = studied_total.saturating_add(studied);
        }

        let mut pending = Vec::new();
        let daily_target = u64::from(self.goal_minutes(day, None).unwrap_or(0)) * 60;
        if daily_target > studied_total {
            pending.push(("Meta do dia".into(), daily_target - studied_total));
        }
        for subject in &self.subjects {
            let target = u64::from(self.goal_minutes(day, Some(subject.id)).unwrap_or(0)) * 60;
            let studied = studied_by_subject.get(&subject.id).copied().unwrap_or(0);
            if target > studied {
                pending.push((subject.name.clone(), target - studied));
            }
        }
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
            Action::GoalSchedule {
                subject,
                month,
                weekdays,
            } => {
                if let Some(id) = subject {
                    self.subject(id)?;
                }
                let today = now.date_naive();
                if let Some(month) = month {
                    validate_day(month)?;
                    if month.day() != 1 || today.with_day(1).is_some_and(|current| month < current)
                    {
                        return Err("Escolha o mês atual ou um mês futuro.".into());
                    }
                }
                let day = month.map_or(today, |month| month.max(today));
                validate_day(day)?;
                if weekdays.is_none() && month.is_none() {
                    return Err("Informe os minutos da semana.".into());
                }
                if weekdays
                    .is_some_and(|days| days.iter().any(|minutes| *minutes > MAX_GOAL_MINUTES))
                {
                    return Err("Use uma meta de até 1.440 minutos por dia.".into());
                }
                self.daily_goal_defaults.retain(|goal| {
                    goal.day != day || goal.subject != subject || goal.month != month
                });
                self.daily_goal_defaults.push(DailyGoalDefault {
                    day,
                    minutes: None,
                    weekdays,
                    subject,
                    month,
                });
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
            Action::MoveSubject { id, before } => {
                let index = self
                    .subjects
                    .iter()
                    .position(|subject| subject.id == id)
                    .ok_or("Matéria não encontrada.")?;
                let destination = match before {
                    Some(id) => self
                        .subjects
                        .iter()
                        .position(|subject| subject.id == id)
                        .ok_or("A posição escolhida não existe mais.")?,
                    None => self.subjects.len(),
                };
                let destination = destination - usize::from(destination > index);
                let subject = self.subjects.remove(index);
                self.subjects.insert(destination, subject);
            }
            Action::Goal {
                day,
                subject,
                minutes,
            } => {
                self.subject(subject)?;
                validate_day(day)?;
                if minutes.is_some_and(|minutes| minutes > MAX_GOAL_MINUTES) {
                    return Err("Use uma meta de até 1.440 minutos.".into());
                }
                self.goals.retain(|g| g.day != day || g.subject != subject);
                if let Some(minutes) = minutes {
                    self.goals.push(Goal {
                        day,
                        subject,
                        minutes,
                    });
                }
            }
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
                day,
                initial_seconds,
            } => {
                if initial_seconds > MAX_INITIAL_SECONDS {
                    return Err("O tempo inicial não pode passar de 24 horas.".into());
                }
                if self.active.is_some() {
                    return Err("Já existe uma sessão aberta.".into());
                }
                let today = now.date_naive();
                let day = day.unwrap_or(today);
                validate_day(day)?;
                let studied_on = (day != today).then_some(today);
                let session = self.add_session(day, subject, initial_seconds, studied_on)?;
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
                    let previous = &self.sessions[session_index];
                    if subject == previous.subject {
                        return Err("Escolha uma matéria diferente para a próxima sessão.".into());
                    }
                    self.apply(
                        Action::Start {
                            subject,
                            day: previous.studied_on.map(|_| previous.day),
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
                self.add_session(day, subject, seconds, None)?;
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
            task_action @ (Action::Task { .. }
            | Action::RenameTask { .. }
            | Action::MoveTask { .. }
            | Action::EditRoutine { .. }
            | Action::ToggleTask { .. }
            | Action::ToggleTaskStep { .. }
            | Action::DeleteTask { .. }
            | Action::AddRoutine { .. }
            | Action::ToggleRoutine { .. }
            | Action::ToggleRoutineStep { .. }
            | Action::SkipRoutine { .. }
            | Action::EndRoutine { .. }
            | Action::Category { .. }
            | Action::RenameCategory { .. }
            | Action::DeleteCategory { .. }
            | Action::ReorderCategories { .. }
            | Action::ReorderTasks { .. }) => return self.apply_task(task_action, now),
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
            .map(|goal| (goal.day, goal.subject, goal.month))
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
            .chain(self.routines.iter().map(|routine| routine.id))
            .chain(self.categories.iter().map(|category| category.id))
            .chain(self.exercises.iter().map(|e| e.id))
            .chain(self.sessions.iter().map(|s| s.id))
            .all(|id| id > 0 && id <= self.next_id && ids.insert(id));
        let valid = valid_ids
            && self.next_id < (1 << 53)
            && self.subjects.iter().all(|s| title(s.name.clone()).is_ok())
            && tasks::validate_collection(self)
            && self
                .goals
                .iter()
                .all(|g| g.minutes <= MAX_GOAL_MINUTES && self.subject(g.subject).is_ok())
            && unique_daily_goal_defaults
            && self.daily_goal_defaults.iter().all(|goal| {
                let valid_minutes = match (goal.weekdays, goal.minutes) {
                    (Some(days), None) => days.iter().all(|minutes| *minutes <= MAX_GOAL_MINUTES),
                    (None, Some(minutes)) => minutes <= MAX_GOAL_MINUTES,
                    (None, None) => goal.month.is_some(),
                    (Some(_), Some(_)) => false,
                };
                valid_minutes
                    && validate_day(goal.day).is_ok()
                    && goal.subject.is_none_or(|id| self.subject(id).is_ok())
                    && goal
                        .month
                        .is_none_or(|month| goal.day.with_day(1) == Some(month))
            })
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
                    && s.studied_on.is_none_or(|day| {
                        day != s.day && validate_day(day).is_ok() && validate_day(s.day).is_ok()
                    })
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

    fn uniform_goal(subject: Option<Id>, minutes: u32) -> Action {
        Action::GoalSchedule {
            subject,
            month: None,
            weekdays: Some([minutes; 7]),
        }
    }

    #[test]
    fn task_reminders_follow_pending_days_and_respect_exceptions() {
        let monday = Local.with_ymd_and_hms(2026, 5, 11, 8, 30, 0).unwrap();
        let tuesday = monday + Duration::days(1);
        let timing = TaskTiming {
            time: Some("08:30".into()),
            notify: true,
        };
        let mut data = Data::default();
        for carry in [false, true] {
            data.apply(
                Action::Task {
                    day: monday.date_naive(),
                    title: "Comprar pão".into(),
                    timing: timing.clone(),
                    carry,
                    category: None,
                    steps: Vec::new(),
                },
                monday,
                None,
            )
            .unwrap();
        }
        data.apply(
            Action::AddRoutine {
                start: monday.date_naive(),
                title: "Caminhar".into(),
                weekdays: vec![1, 2, 3],
                timing,
                category: None,
                steps: Vec::new(),
            },
            monday,
            None,
        )
        .unwrap();
        assert_eq!(data.due_tasks(monday).len(), 3);
        assert!(data.due_tasks(monday + Duration::minutes(1)).is_empty());
        data.apply(
            Action::ToggleRoutine {
                id: 3,
                day: monday.date_naive(),
            },
            monday,
            None,
        )
        .unwrap();
        assert_eq!(data.due_tasks(monday).len(), 2);
        assert_eq!(data.due_tasks(tuesday).len(), 2);
        data.apply(
            Action::SkipRoutine {
                id: 3,
                day: tuesday.date_naive(),
            },
            tuesday,
            None,
        )
        .unwrap();
        assert_eq!(data.due_tasks(tuesday), vec![(2, "Comprar pão".into())]);
        data.apply(
            Action::ToggleTask {
                id: 2,
                day: Some(tuesday.date_naive()),
            },
            tuesday,
            None,
        )
        .unwrap();
        assert_eq!(data.tasks[1].completed_on, Some(tuesday.date_naive()));
        assert!(data.due_tasks(tuesday).is_empty());
        assert_eq!(
            data.due_tasks(tuesday + Duration::days(1)),
            vec![(3, "Caminhar".into())]
        );
        data.validate().unwrap();
        for time in [None, Some("24:00".into()), Some("8:30".into())] {
            assert!(TaskTiming { time, notify: true }.validate().is_err());
        }
    }

    #[test]
    fn recurring_routines_keep_occurrence_state_and_end_from_selected_date() {
        let monday = Local.with_ymd_and_hms(2026, 5, 11, 10, 0, 0).unwrap();
        let mut data = Data::default();
        data.apply(
            Action::AddRoutine {
                timing: TaskTiming::default(),
                title: "Arrumar a mesa".into(),
                start: monday.date_naive(),
                weekdays: vec![1, 3, 5],
                category: None,
                steps: Vec::new(),
            },
            monday,
            None,
        )
        .unwrap();
        let id = data.routines[0].id;
        let wednesday = monday.date_naive() + Duration::days(2);
        let friday = monday.date_naive() + Duration::days(4);
        data.apply(
            Action::ToggleRoutine {
                id,
                day: monday.date_naive(),
            },
            monday,
            None,
        )
        .unwrap();
        data.apply(Action::SkipRoutine { id, day: wednesday }, monday, None)
            .unwrap();
        data.apply(Action::EndRoutine { id, day: friday }, monday, None)
            .unwrap();
        assert_eq!(data.routines[0].done, vec![monday.date_naive()]);
        assert_eq!(data.routines[0].skipped, vec![wednesday]);
        assert_eq!(data.routines[0].until, Some(friday.pred_opt().unwrap()));
        assert!(data
            .apply(Action::ToggleRoutine { id, day: friday }, monday, None)
            .is_err());
        data.validate().unwrap();

        let restored: Data = serde_json::from_str(&serde_json::to_string(&data).unwrap()).unwrap();
        restored.validate().unwrap();
        assert_eq!(restored.routines[0].done, data.routines[0].done);
        assert_eq!(restored.routines[0].skipped, data.routines[0].skipped);
        assert_eq!(restored.routines[0].until, data.routines[0].until);

        data.apply(
            Action::EndRoutine {
                id,
                day: monday.date_naive(),
            },
            monday,
            None,
        )
        .unwrap();
        assert!(data.routines.is_empty());
    }

    #[test]
    fn routine_actions_reject_invalid_schedules_and_dates() {
        let monday = Local.with_ymd_and_hms(2026, 5, 11, 10, 0, 0).unwrap();
        for weekdays in [vec![], vec![0], vec![1, 1], vec![8]] {
            let mut data = Data::default();
            assert!(data
                .apply(
                    Action::AddRoutine {
                        timing: TaskTiming::default(),
                        title: "Ler".into(),
                        start: monday.date_naive(),
                        weekdays,
                        category: None,
                        steps: Vec::new(),
                    },
                    monday,
                    None
                )
                .is_err());
        }
        let mut data = Data::default();
        data.apply(
            Action::AddRoutine {
                timing: TaskTiming::default(),
                title: "Ler".into(),
                start: monday.date_naive(),
                weekdays: vec![1],
                category: None,
                steps: Vec::new(),
            },
            monday,
            None,
        )
        .unwrap();
        let id = data.routines[0].id;
        assert!(data
            .apply(
                Action::ToggleRoutine {
                    id,
                    day: monday.date_naive() + Duration::days(1)
                },
                monday,
                None
            )
            .is_err());
        assert!(data
            .apply(
                Action::ToggleRoutine {
                    id: id + 1,
                    day: monday.date_naive()
                },
                monday,
                None
            )
            .is_err());
        assert!(serde_json::from_str::<Data>(r#"{"routines":[{"id":1,"title":"Ler","start":"2026-05-11","weekdays":[],"done":[],"skipped":[],"until":null}],"next_id":1}"#).unwrap().validate().is_err());
        let legacy: Data = serde_json::from_str(r#"{"tasks":[{"id":1,"day":"2026-05-11","title":"Tarefa antiga","done":false}],"next_id":1}"#).unwrap();
        assert!(legacy.routines.is_empty());
        legacy.validate().unwrap();
    }

    #[test]
    fn task_steps_track_partial_completion_and_preserve_matching_steps_when_edited() {
        let now = Local.with_ymd_and_hms(2026, 5, 12, 10, 0, 0).unwrap();
        let day = now.date_naive();
        let tomorrow = day.succ_opt().unwrap();
        let mut data = Data::default();
        data.apply(
            Action::Task {
                day,
                title: "Escovar os dentes".into(),
                timing: TaskTiming::default(),
                carry: false,
                category: None,
                steps: vec!["Escovar".into(), "Enxaguar".into(), "Fio dental".into()],
            },
            now,
            None,
        )
        .unwrap();
        let id = data.tasks[0].id;

        data.apply(Action::ToggleTaskStep { id, day, index: 0 }, now, None)
            .unwrap();
        assert_eq!(data.tasks[0].checked.get(&day), Some(&vec![0]));
        assert!(!data.tasks[0].done);
        let partial = serde_json::to_value(&data).unwrap();
        assert!(data
            .apply(
                Action::ToggleTaskStep {
                    id,
                    day: tomorrow,
                    index: 1,
                },
                now,
                None,
            )
            .is_err());
        assert_eq!(serde_json::to_value(&data).unwrap(), partial);

        data.apply(
            Action::RenameTask {
                id,
                title: "Escovar os dentes".into(),
                timing: TaskTiming::default(),
                carry: false,
                category: None,
                steps: vec!["FIO DENTAL".into(), "Escovar".into(), "Enxaguar".into()],
            },
            now,
            None,
        )
        .unwrap();
        assert_eq!(data.tasks[0].checked.get(&day), Some(&vec![1]));
        data.apply(Action::ToggleTaskStep { id, day, index: 0 }, now, None)
            .unwrap();
        assert_eq!(data.tasks[0].checked.get(&day), Some(&vec![0, 1]));
        data.apply(Action::ToggleTaskStep { id, day, index: 2 }, now, None)
            .unwrap();
        assert!(data.tasks[0].done);
        assert!(data.tasks[0].checked.is_empty());

        data.apply(Action::ToggleTaskStep { id, day, index: 1 }, now, None)
            .unwrap();
        assert!(!data.tasks[0].done);
        assert_eq!(data.tasks[0].checked.get(&day), Some(&vec![0, 2]));
        data.validate().unwrap();
        let restored: Data = serde_json::from_str(&serde_json::to_string(&data).unwrap()).unwrap();
        restored.validate().unwrap();
        assert_eq!(restored.tasks[0].checked, data.tasks[0].checked);
    }

    #[test]
    fn completing_the_remaining_step_by_editing_a_task_keeps_completion_consistent() {
        let now = Local.with_ymd_and_hms(2026, 5, 12, 10, 0, 0).unwrap();
        let day = now.date_naive();
        let mut data = Data::default();
        data.apply(
            Action::Task {
                day,
                title: "Rotina".into(),
                timing: TaskTiming::default(),
                carry: false,
                category: None,
                steps: vec!["Feito".into(), "Pendente".into()],
            },
            now,
            None,
        )
        .unwrap();
        let id = data.tasks[0].id;
        data.apply(Action::ToggleTaskStep { id, day, index: 0 }, now, None)
            .unwrap();
        data.apply(
            Action::RenameTask {
                id,
                title: "Rotina".into(),
                timing: TaskTiming::default(),
                carry: false,
                category: None,
                steps: vec!["Feito".into()],
            },
            now,
            None,
        )
        .unwrap();

        assert!(data.tasks[0].done);
        assert!(data.tasks[0].checked.is_empty());
        data.validate().unwrap();
    }

    #[test]
    fn routine_steps_are_tracked_per_occurrence_and_cleared_when_skipped() {
        let now = Local.with_ymd_and_hms(2026, 5, 12, 10, 0, 0).unwrap();
        let day = now.date_naive();
        let mut data = Data::default();
        data.apply(
            Action::AddRoutine {
                timing: TaskTiming::default(),
                title: "Higiene".into(),
                start: day,
                weekdays: vec![2],
                category: None,
                steps: vec!["Escovar".into(), "Fio dental".into()],
            },
            now,
            None,
        )
        .unwrap();
        let id = data.routines[0].id;
        data.apply(Action::ToggleRoutineStep { id, day, index: 0 }, now, None)
            .unwrap();
        assert_eq!(data.routines[0].checked.get(&day), Some(&vec![0]));
        data.apply(Action::SkipRoutine { id, day }, now, None)
            .unwrap();
        assert!(data.routines[0].checked.is_empty());
        assert!(data.routines[0].skipped.contains(&day));
        data.apply(Action::SkipRoutine { id, day }, now, None)
            .unwrap();

        data.apply(Action::ToggleRoutineStep { id, day, index: 0 }, now, None)
            .unwrap();
        data.apply(Action::ToggleRoutineStep { id, day, index: 1 }, now, None)
            .unwrap();
        assert!(data.routines[0].done.contains(&day));
        assert!(data.routines[0].checked.is_empty());
        data.apply(Action::ToggleRoutineStep { id, day, index: 1 }, now, None)
            .unwrap();
        assert!(!data.routines[0].done.contains(&day));
        assert_eq!(data.routines[0].checked.get(&day), Some(&vec![0]));
        data.validate().unwrap();
    }

    #[test]
    fn categories_and_manual_order_cover_tasks_and_routines() {
        let now = Local.with_ymd_and_hms(2026, 5, 12, 10, 0, 0).unwrap();
        let day = now.date_naive();
        let mut data = Data::default();
        data.apply(
            Action::Category {
                name: "Casa".into(),
            },
            now,
            None,
        )
        .unwrap();
        data.apply(
            Action::Category {
                name: "Estudo".into(),
            },
            now,
            None,
        )
        .unwrap();
        let home = data.categories[0].id;
        let study = data.categories[1].id;
        assert!(data
            .apply(
                Action::Category {
                    name: "CASA".into()
                },
                now,
                None
            )
            .is_err());
        data.apply(
            Action::Task {
                day,
                title: "Lavar louça".into(),
                timing: TaskTiming::default(),
                carry: false,
                category: Some(home),
                steps: Vec::new(),
            },
            now,
            None,
        )
        .unwrap();
        data.apply(
            Action::AddRoutine {
                timing: TaskTiming::default(),
                title: "Ler".into(),
                start: day,
                weekdays: vec![2],
                category: Some(study),
                steps: Vec::new(),
            },
            now,
            None,
        )
        .unwrap();
        data.apply(
            Action::ReorderCategories {
                ids: vec![study, home],
            },
            now,
            None,
        )
        .unwrap();
        let task_id = data.tasks[0].id;
        let routine_id = data.routines[0].id;
        data.apply(
            Action::ReorderTasks {
                ids: vec![routine_id, task_id],
                id: routine_id,
                category: Some(home),
            },
            now,
            None,
        )
        .unwrap();
        assert_eq!(data.task_order, vec![routine_id, task_id]);
        assert_eq!(data.routines[0].category, Some(home));
        assert!(data
            .apply(
                Action::ReorderTasks {
                    ids: vec![task_id, task_id],
                    id: task_id,
                    category: None,
                },
                now,
                None,
            )
            .is_err());
        assert!(data
            .apply(Action::ReorderCategories { ids: vec![1, 1] }, now, None)
            .is_err());

        data.apply(
            Action::Task {
                day,
                title: "Guardar compras".into(),
                timing: TaskTiming::default(),
                carry: false,
                category: None,
                steps: Vec::new(),
            },
            now,
            None,
        )
        .unwrap();
        let extra_task_id = data.tasks[1].id;
        assert_eq!(data.task_order, vec![routine_id, task_id, extra_task_id]);
        data.apply(Action::DeleteCategory { id: home }, now, None)
            .unwrap();
        assert_eq!(data.tasks[0].category, None);
        assert_eq!(data.routines[0].category, None);
        data.apply(Action::DeleteTask { id: task_id }, now, None)
            .unwrap();
        assert_eq!(data.task_order, vec![routine_id, extra_task_id]);
        data.validate().unwrap();

        let imported: Data = serde_json::from_str(&serde_json::to_string(&data).unwrap()).unwrap();
        imported.validate().unwrap();
        assert_eq!(imported.task_order, data.task_order);
        assert_eq!(imported.categories.len(), 1);
    }

    #[test]
    fn daily_goal_defaults_keep_history_and_zero_disables_future_days() {
        let first = Local.with_ymd_and_hms(2026, 5, 12, 10, 0, 0).unwrap();
        let third = first + Duration::days(2);
        let fifth = first + Duration::days(4);
        let mut data: Data =
            serde_json::from_str(r#"{"daily_goal_defaults":[{"day":"2026-05-12","minutes":60}]}"#)
                .unwrap();
        data.apply(uniform_goal(None, 90), third, None).unwrap();
        data.apply(uniform_goal(None, 0), fifth, None).unwrap();

        assert_eq!(data.goal_minutes(first.date_naive(), None), Some(60));
        assert_eq!(
            data.goal_minutes((first + Duration::days(1)).date_naive(), None),
            Some(60)
        );
        assert_eq!(data.goal_minutes(third.date_naive(), None), Some(90));
        assert_eq!(data.goal_minutes(fifth.date_naive(), None), Some(0));
        assert_eq!(
            data.daily_goal_defaults
                .iter()
                .map(|goal| (goal.day, goal.minutes_on(goal.day)))
                .collect::<Vec<_>>(),
            vec![
                (first.date_naive(), Some(60)),
                (third.date_naive(), Some(90)),
                (fifth.date_naive(), Some(0))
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
        data.apply(uniform_goal(None, 60), now, None).unwrap();
        data.apply(
            Action::DailyGoalOverride {
                day,
                minutes: Some(0),
            },
            now,
            None,
        )
        .unwrap();
        assert_eq!(data.goal_minutes(day, None), Some(0));

        data.apply(Action::DailyGoalOverride { day, minutes: None }, now, None)
            .unwrap();
        assert_eq!(data.goal_minutes(day, None), Some(60));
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

        let mut duplicate = data.clone();
        duplicate
            .daily_goal_defaults
            .push(data.daily_goal_defaults[0].clone());
        assert!(duplicate.validate().is_err());
    }

    #[test]
    fn recurring_subject_goals_follow_their_date_and_include_exceptions_in_reminders() {
        let now = Local.with_ymd_and_hms(2026, 5, 12, 10, 0, 0).unwrap();
        let today = now.date_naive();
        let next = now + Duration::days(1);
        let next_day = next.date_naive();
        let mut data = Data::default();
        for name in ["Música", "Programação", "Inglês"] {
            data.apply(Action::Subject { name: name.into() }, now, None)
                .unwrap();
        }
        for (subject, minutes) in [(None, 60), (Some(1), 30), (Some(2), 45)] {
            data.apply(uniform_goal(subject, minutes), now, None)
                .unwrap();
        }
        data.apply(uniform_goal(Some(1), 20), next, None).unwrap();
        data.apply(
            Action::Manual {
                day: today,
                subject: 1,
                seconds: 2100,
            },
            now,
            None,
        )
        .unwrap();
        assert_eq!(data.goal_minutes(today.pred_opt().unwrap(), Some(1)), None);
        assert_eq!(data.goal_minutes(today, Some(1)), Some(30));
        assert_eq!(data.goal_minutes(next_day, Some(1)), Some(20));
        assert_eq!(data.goal_minutes(next_day, Some(2)), Some(45));
        assert_eq!(data.goal_minutes(next_day, Some(3)), None);
        assert_eq!(
            data.pending_goals(today, 0),
            vec![("Meta do dia".into(), 1500), ("Programação".into(), 2700)]
        );

        data.apply(
            Action::Goal {
                day: next_day,
                subject: 1,
                minutes: Some(0),
            },
            now,
            None,
        )
        .unwrap();
        let mut restored: Data =
            serde_json::from_str(&serde_json::to_string(&data).unwrap()).unwrap();
        restored.validate().unwrap();
        assert_eq!(
            restored.pending_goals(next_day, 0),
            vec![("Meta do dia".into(), 3600), ("Programação".into(), 2700)]
        );
        restored
            .apply(
                Action::Goal {
                    day: next_day,
                    subject: 1,
                    minutes: None,
                },
                now,
                None,
            )
            .unwrap();
        assert_eq!(restored.goal_minutes(next_day, Some(1)), Some(20));

        restored
            .apply(uniform_goal(Some(2), 0), next, None)
            .unwrap();
        assert_eq!(restored.goal_minutes(next_day, Some(2)), Some(0));
        assert_eq!(restored.goal_minutes(today, Some(2)), Some(45));
        assert!(restored
            .apply(uniform_goal(Some(999), 10), now, None)
            .is_err());
    }

    #[test]
    fn schedules_skip_weekends_and_preserve_the_past_when_a_month_returns_to_the_week() {
        let now = Local.with_ymd_and_hms(2026, 5, 11, 10, 0, 0).unwrap();
        let june = NaiveDate::from_ymd_opt(2026, 6, 1).unwrap();
        let mut data = Data::default();
        data.apply(
            Action::Subject {
                name: "Piano".into(),
            },
            now,
            None,
        )
        .unwrap();
        data.apply(
            Action::GoalSchedule {
                subject: Some(1),
                month: None,
                weekdays: Some([30, 45, 30, 45, 30, 0, 0]),
            },
            now,
            None,
        )
        .unwrap();
        data.apply(
            Action::GoalSchedule {
                subject: Some(1),
                month: Some(june),
                weekdays: Some([20, 20, 20, 20, 20, 0, 10]),
            },
            now,
            None,
        )
        .unwrap();
        let sunday = june + Duration::days(6);
        assert!(data
            .pending_goals(now.date_naive() + Duration::days(6), 0)
            .is_empty());
        assert_eq!(data.pending_goals(sunday, 0), vec![("Piano".into(), 600)]);
        assert_eq!(
            data.goal_minutes(june + Duration::days(35), Some(1)),
            Some(30)
        );

        let reset = Local.with_ymd_and_hms(2026, 6, 8, 10, 0, 0).unwrap();
        data.apply(
            Action::GoalSchedule {
                subject: Some(1),
                month: Some(june),
                weekdays: None,
            },
            reset,
            None,
        )
        .unwrap();
        let restored: Data = serde_json::from_str(&serde_json::to_string(&data).unwrap()).unwrap();
        restored.validate().unwrap();
        assert_eq!(restored.goal_minutes(sunday, Some(1)), Some(10));
        assert_eq!(restored.goal_minutes(reset.date_naive(), Some(1)), Some(30));
        assert_eq!(
            restored.goal_minutes(reset.date_naive() + Duration::days(1), Some(1)),
            Some(45)
        );
        assert!(data
            .apply(
                Action::GoalSchedule {
                    subject: Some(1),
                    month: Some(june - Duration::days(31)),
                    weekdays: Some([0; 7])
                },
                reset,
                None
            )
            .is_err());
        assert!(data
            .apply(uniform_goal(Some(1), MAX_GOAL_MINUTES + 1), reset, None)
            .is_err());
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
                minutes: Some(25),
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
                before: Some(1),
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
        data.apply(
            Action::MoveSubject {
                id: 2,
                before: None,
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
            vec![1, 3, 2]
        );
        assert_eq!(data.goals[0].subject, 2);
        assert_eq!(data.sessions[0].subject, 2);
        assert!(data
            .apply(
                Action::MoveSubject {
                    id: 2,
                    before: Some(99),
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
        data.apply(uniform_goal(None, 10), now, None).unwrap();
        data.apply(
            Action::Goal {
                day,
                subject: 1,
                minutes: Some(5),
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
                day: None,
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
                day: None,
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
                    day: None,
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
                minutes: Some(45),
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
                day: None,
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
                day: None,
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
                    timing: TaskTiming::default(),
                    carry: false,
                    day,
                    title: title.into(),
                    category: None,
                    steps: Vec::new(),
                },
                now,
                None,
            )
            .unwrap();
        }
        data.apply(Action::ToggleTask { day: None, id: 2 }, now, None)
            .unwrap();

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
                day: None,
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
                    day: None,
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
                day: None,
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
    fn shifted_sessions_credit_the_selected_day_and_keep_the_actual_start() {
        let now = Local.with_ymd_and_hms(2026, 5, 12, 10, 0, 0).unwrap();
        let today = now.date_naive();
        let mut data = Data::default();
        for name in ["Música", "Programação"] {
            data.apply(Action::Subject { name: name.into() }, now, None)
                .unwrap();
        }
        data.apply(uniform_goal(None, 10), now - Duration::days(2), None)
            .unwrap();
        for (index, day) in [today - Duration::days(1), today + Duration::days(1)]
            .into_iter()
            .enumerate()
        {
            data.apply(
                Action::Start {
                    subject: 1,
                    day: Some(day),
                    initial_seconds: 240,
                },
                now,
                None,
            )
            .unwrap();
            let session = &data.sessions[index];
            assert_eq!(session.day, day);
            assert_eq!(session.studied_on, Some(today));
            assert_eq!(data.active.as_ref().unwrap().started, Some(now.timestamp()));
            assert!(data.pending_goals(day, 360).is_empty());
            assert_eq!(
                data.pending_goals(today, 360),
                vec![("Meta do dia".into(), 600)]
            );
            data.apply(Action::Finish, now + Duration::minutes(6), Some(360))
                .unwrap();
        }
        data.apply(
            Action::SaveSessionNote {
                id: data.sessions[1].id,
                note: "Escalas".into(),
                next_subject: Some(2),
            },
            now + Duration::minutes(7),
            None,
        )
        .unwrap();
        let restored: Data = serde_json::from_value(serde_json::to_value(&data).unwrap()).unwrap();
        restored.validate().unwrap();
        assert_eq!(restored.sessions[2].day, today + Duration::days(1));
        assert_eq!(restored.sessions[2].studied_on, Some(today));
        assert_eq!(restored.sessions[2].other, 0);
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
                day: None,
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
                day: None,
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
                    timing: TaskTiming::default(),
                    carry: false,
                    day,
                    title: title.into(),
                    category: None,
                    steps: Vec::new(),
                },
                now,
                None,
            )
            .unwrap();
        }
        data.apply(Action::ToggleTask { day: None, id: 5 }, now, None)
            .unwrap();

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
                timing: TaskTiming::default(),
                carry: false,
                id: 5,
                title: "Afazer atualizado".into(),
                category: None,
                steps: Vec::new(),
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
                    timing: TaskTiming::default(),
                    carry: false,
                    id: 5,
                    title: "   ".into(),
                    category: None,
                    steps: Vec::new(),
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
                    minutes: Some(minutes),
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
                day: None,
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
                day: None,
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
                    minutes: Some(minutes),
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
