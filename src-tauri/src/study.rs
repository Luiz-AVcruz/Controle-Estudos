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
const DEFAULT_LESSON_MINUTES: u32 = 60;

#[derive(Clone, Debug, Default, Deserialize, Serialize)]
#[serde(default)]
pub struct Data {
    next_id: Id,
    subjects: Vec<Subject>,
    goals: Vec<Goal>,
    daily_goal_defaults: Vec<DailyGoalDefault>,
    daily_goal_overrides: Vec<DailyGoalOverride>,
    goal_completions: Vec<GoalCompletion>,
    exercises: Vec<Exercise>,
    planned: Vec<Planned>,
    tasks: Vec<Task>,
    routines: Vec<Routine>,
    categories: Vec<tasks::TaskCategory>,
    task_order: Vec<Id>,
    category_slots: Option<[usize; 2]>,
    sessions: Vec<Session>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    teachers: Vec<TeacherLink>,
    pub active: Option<Active>,
}

/// Como as aulas de um professor do Finanças entram no estudo.
#[derive(Clone, Debug, Deserialize, Serialize)]
struct TeacherLink {
    teacher: String,
    subject: Id,
    minutes: u32,
    since: NaiveDate,
}

#[derive(Clone, Debug, PartialEq, Deserialize, Serialize)]
struct LessonLink {
    id: String,
    teacher: String,
    /// A sessão já existia e continua no estudo se a aula deixar de ser realizada.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    adopted: bool,
}

/// Aula registrada no Finanças.
pub struct AttendedLesson {
    pub id: String,
    pub teacher: String,
    pub day: NaiveDate,
    pub done: bool,
}

#[derive(Clone, Deserialize)]
pub struct LessonStudy {
    pub subject: Id,
    pub minutes: u32,
    /// Sessão do mesmo dia que já contém o tempo da aula.
    pub session: Option<Id>,
    #[serde(default)]
    pub note: String,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
struct Subject {
    id: Id,
    name: String,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    archived: bool,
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
struct GoalCompletion {
    day: NaiveDate,
    subject: Option<Id>,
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
    #[serde(default, skip_serializing_if = "Option::is_none")]
    lesson: Option<LessonLink>,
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
    SetGoalCompletion {
        day: NaiveDate,
        subject: Option<Id>,
        done: bool,
    },
    MoveSubject {
        id: Id,
        before: Option<Id>,
    },
    RenameSubject {
        id: Id,
        name: String,
    },
    ArchiveSubject {
        id: Id,
    },
    RestoreSubject {
        id: Id,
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
        steps: Vec<tasks::TaskStep>,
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
        steps: Vec<tasks::TaskStep>,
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
        steps: Vec<tasks::TaskStep>,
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
        #[serde(default)]
        slots: Option<[usize; 2]>,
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
        steps: Vec<tasks::TaskStep>,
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
        #[serde(default)]
        exercise: Option<Id>,
    },
    DeleteSession {
        id: Id,
    },
    LinkTeacher {
        teacher: String,
        subject: Id,
        minutes: u32,
        since: NaiveDate,
    },
    UnlinkTeacher {
        teacher: String,
    },
    SaveSessionNote {
        id: Id,
        note: String,
        #[serde(default)]
        next_subject: Option<Id>,
        #[serde(default)]
        next_exercise: Option<Id>,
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

fn validate_lesson_minutes(minutes: u32) -> Result<()> {
    if minutes == 0 || minutes > MAX_GOAL_MINUTES {
        return Err("Use uma duração de 1 a 1.440 minutos para a aula.".into());
    }
    Ok(())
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

    /// Matéria que ainda pode receber estudo, metas e exercícios.
    fn open_subject(&self, id: Id) -> Result<()> {
        self.subject(id)?;
        if self.subjects.iter().any(|s| s.id == id && s.archived) {
            return Err("Reative a matéria antes de usá-la.".into());
        }
        Ok(())
    }

    fn open_exercise(&self, id: Id) -> Result<()> {
        let exercise = self
            .exercises
            .iter()
            .find(|e| e.id == id)
            .ok_or("Exercício não encontrado.")?;
        self.open_subject(exercise.subject)
    }

    fn subject_name(&self, value: String, id: Option<Id>) -> Result<String> {
        let name = title(value)?;
        let existing = self
            .subjects
            .iter()
            .find(|s| Some(s.id) != id && s.name.to_lowercase() == name.to_lowercase());
        match existing {
            Some(subject) if subject.archived => {
                Err("Já existe uma matéria arquivada com esse nome.".into())
            }
            Some(_) => Err("Essa matéria já existe.".into()),
            None => Ok(name),
        }
    }

    /// Encerra as metas da matéria sem alterar as dos dias anteriores.
    fn end_subject_goals(&mut self, id: Id, today: NaiveDate) {
        self.goals
            .retain(|goal| goal.subject != id || goal.day < today);
        self.daily_goal_defaults
            .retain(|goal| goal.subject != Some(id) || goal.day < today);
        for (month, weekdays) in [(None, Some([0; 7])), (today.with_day(1), None)] {
            if self
                .daily_goal_defaults
                .iter()
                .any(|goal| goal.subject == Some(id) && goal.month == month)
            {
                self.daily_goal_defaults.push(DailyGoalDefault {
                    day: today,
                    minutes: None,
                    weekdays,
                    subject: Some(id),
                    month,
                });
            }
        }
        self.daily_goal_defaults.sort_by_key(|goal| goal.day);
        self.clear_changed_goal_completions(Some(id), today);
    }

    fn exercise_of(&self, id: Id, subject: Id) -> Result<()> {
        self.exercises
            .iter()
            .any(|e| e.id == id && e.subject == subject)
            .then_some(())
            .ok_or("Escolha um exercício da matéria da sessão.".into())
    }

    /// Matéria e segundos da sessão aberta, sem o trecho em andamento.
    pub fn open_session(&self) -> Option<(&str, u64)> {
        let active = self.active.as_ref()?;
        let session = self.sessions.iter().find(|s| s.id == active.session)?;
        let subject = self.subjects.iter().find(|s| s.id == session.subject)?;
        let seconds = session.attempts.iter().map(|a| a.seconds).sum::<u64>() + session.other;
        Some((&subject.name, seconds))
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

    fn clear_changed_goal_completions(&mut self, subject: Option<Id>, from: NaiveDate) {
        let mut completions = std::mem::take(&mut self.goal_completions);
        completions.retain(|completion| {
            completion.subject != subject
                || completion.day < from
                || self.goal_minutes(completion.day, subject) == Some(completion.minutes)
        });
        self.goal_completions = completions;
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
            lesson: None,
        });
        Ok(id)
    }

    fn link_teacher(&mut self, link: TeacherLink) -> Result<()> {
        self.open_subject(link.subject)?;
        validate_day(link.since)?;
        validate_lesson_minutes(link.minutes)?;
        match self.teachers.iter_mut().find(|t| t.teacher == link.teacher) {
            Some(current) => *current = link,
            None => self.teachers.push(link),
        }
        Ok(())
    }

    /// Soma ao estudo uma aula realizada. A primeira de um professor também define o padrão dele.
    pub fn attend_lesson(
        &mut self,
        lesson: &AttendedLesson,
        study: &LessonStudy,
        today: NaiveDate,
    ) -> Result<()> {
        let note = study.note.trim();
        validate_session_note(note)?;
        self.open_subject(study.subject)?;
        if lesson.day > today {
            return Err("A aula ainda não aconteceu.".into());
        }
        if self.lesson_session(&lesson.id).is_some() {
            return Err("O tempo desta aula já está no estudo.".into());
        }
        let link = LessonLink {
            id: lesson.id.clone(),
            teacher: lesson.teacher.clone(),
            adopted: study.session.is_some(),
        };
        if let Some(id) = study.session {
            if self.active.as_ref().is_some_and(|a| a.session == id) {
                return Err("Finalize a sessão antes de usá-la na aula.".into());
            }
            let session = self
                .sessions
                .iter_mut()
                .find(|s| {
                    s.id == id
                        && s.day == lesson.day
                        && s.subject == study.subject
                        && s.lesson.is_none()
                })
                .ok_or("Escolha uma sessão da matéria no dia da aula.")?;
            session.lesson = Some(link);
            if !note.is_empty() {
                session.note = note.into();
            }
        } else {
            validate_lesson_minutes(study.minutes)?;
            self.add_session(
                lesson.day,
                study.subject,
                u64::from(study.minutes) * 60,
                None,
            )?;
            if let Some(session) = self.sessions.last_mut() {
                session.lesson = Some(link);
                session.note = note.into();
            }
        }
        if !self.teachers.iter().any(|t| t.teacher == lesson.teacher) {
            self.link_teacher(TeacherLink {
                teacher: lesson.teacher.clone(),
                subject: study.subject,
                minutes: if study.session.is_some() {
                    DEFAULT_LESSON_MINUTES
                } else {
                    study.minutes
                },
                since: today,
            })?;
        }
        Ok(())
    }

    fn lesson_session(&self, id: &str) -> Option<&Session> {
        self.sessions
            .iter()
            .find(|s| s.lesson.as_ref().is_some_and(|lesson| lesson.id == id))
    }

    /// Acompanha o que o Finanças registrou. Aula sem registro lá não muda o estudo, porque a
    /// base escolhida pode ser outra cópia.
    pub fn sync_lessons(&mut self, lessons: &[AttendedLesson]) -> Result<bool> {
        let mut changed = false;
        for lesson in lessons {
            let default = self
                .teachers
                .iter()
                .find(|t| t.teacher == lesson.teacher)
                .cloned();
            let position = self
                .sessions
                .iter()
                .position(|s| s.lesson.as_ref().is_some_and(|l| l.id == lesson.id));
            match (position, lesson.done) {
                (Some(index), true) => {
                    let session = &mut self.sessions[index];
                    if session.lesson.as_ref().is_some_and(|l| l.adopted) {
                        continue;
                    }
                    if session.day != lesson.day {
                        session.day = lesson.day;
                        changed = true;
                    }
                    if let (0, Some(default)) = (session.other, &default) {
                        session.other = u64::from(default.minutes) * 60;
                        changed = true;
                    }
                }
                (Some(index), false) => {
                    let session = &mut self.sessions[index];
                    if session.lesson.as_ref().is_some_and(|l| l.adopted) {
                        session.lesson = None;
                        changed = true;
                    } else if session.note.is_empty() {
                        self.sessions.remove(index);
                        changed = true;
                    } else if session.other != 0 {
                        // A anotação fica guardada, sem tempo de estudo.
                        session.other = 0;
                        changed = true;
                    }
                }
                (None, true) => {
                    let Some(default) = default.filter(|t| lesson.day >= t.since) else {
                        continue;
                    };
                    // Um estudo da matéria no mesmo dia pode ser a própria aula. A tela pergunta.
                    if self.sessions.iter().any(|s| {
                        s.day == lesson.day && s.subject == default.subject && s.lesson.is_none()
                    }) {
                        continue;
                    }
                    self.add_session(
                        lesson.day,
                        default.subject,
                        u64::from(default.minutes) * 60,
                        None,
                    )?;
                    if let Some(session) = self.sessions.last_mut() {
                        session.lesson = Some(LessonLink {
                            id: lesson.id.clone(),
                            teacher: lesson.teacher.clone(),
                            adopted: false,
                        });
                    }
                    changed = true;
                }
                (None, false) => {}
            }
        }
        Ok(changed)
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
        let completed = |subject| {
            self.goal_completions
                .iter()
                .any(|goal| goal.day == day && goal.subject == subject)
        };
        if daily_target > studied_total && !completed(None) {
            pending.push(("Meta do dia".into(), daily_target - studied_total));
        }
        for subject in &self.subjects {
            let target = u64::from(self.goal_minutes(day, Some(subject.id)).unwrap_or(0)) * 60;
            let studied = studied_by_subject.get(&subject.id).copied().unwrap_or(0);
            if target > studied && !completed(Some(subject.id)) {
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
                let name = self.subject_name(name, None)?;
                let id = self.id()?;
                self.subjects.push(Subject {
                    id,
                    name,
                    archived: false,
                });
            }
            Action::RenameSubject { id, name } => {
                let name = self.subject_name(name, Some(id))?;
                self.subjects
                    .iter_mut()
                    .find(|s| s.id == id)
                    .ok_or("Matéria não encontrada.")?
                    .name = name;
            }
            Action::ArchiveSubject { id } => {
                self.open_subject(id)?;
                let session = self.active.as_ref().map(|active| active.session);
                if self
                    .sessions
                    .iter()
                    .any(|s| Some(s.id) == session && s.subject == id)
                {
                    return Err("Finalize a sessão antes de arquivar a matéria.".into());
                }
                let today = now.date_naive();
                self.teachers.retain(|teacher| teacher.subject != id);
                self.end_subject_goals(id, today);
                let exercises = &self.exercises;
                self.planned.retain(|planned| {
                    planned.day < today
                        || !exercises.iter().any(|e| {
                            e.id == planned.exercise && e.subject == id && e.done.is_none()
                        })
                });
                for subject in self.subjects.iter_mut().filter(|s| s.id == id) {
                    subject.archived = true;
                }
            }
            Action::RestoreSubject { id } => {
                self.subjects
                    .iter_mut()
                    .find(|s| s.id == id)
                    .ok_or("Matéria não encontrada.")?
                    .archived = false;
            }
            Action::GoalSchedule {
                subject,
                month,
                weekdays,
            } => {
                if let Some(id) = subject {
                    self.open_subject(id)?;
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
                self.clear_changed_goal_completions(subject, day);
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
                self.clear_changed_goal_completions(None, day);
            }
            Action::SetGoalCompletion { day, subject, done } => {
                validate_day(day)?;
                if let Some(id) = subject {
                    self.subject(id)?;
                }
                let minutes = self.goal_minutes(day, subject).unwrap_or(0);
                if minutes == 0 {
                    return Err("Defina uma meta para este dia antes de concluí-la.".into());
                }
                self.goal_completions
                    .retain(|goal| goal.day != day || goal.subject != subject);
                if done {
                    self.goal_completions.push(GoalCompletion {
                        day,
                        subject,
                        minutes,
                    });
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
                self.open_subject(subject)?;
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
                self.clear_changed_goal_completions(Some(subject), day);
            }
            Action::Exercise {
                day,
                subject,
                title: value,
            } => {
                self.open_subject(subject)?;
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
                self.open_exercise(id)?;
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
                self.open_exercise(id)?;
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
                exercise,
            } => {
                if initial_seconds > MAX_INITIAL_SECONDS {
                    return Err("O tempo inicial não pode passar de 24 horas.".into());
                }
                if self.active.is_some() {
                    return Err("Já existe uma sessão aberta.".into());
                }
                self.open_subject(subject)?;
                let today = now.date_naive();
                let day = day.unwrap_or(today);
                validate_day(day)?;
                let studied_on = (day != today).then_some(today);
                if let Some(id) = exercise {
                    self.exercise_of(id, subject)?;
                }
                // Ao começar por um exercício, os minutos já estudados pertencem a ele.
                let other = if exercise.is_some() {
                    0
                } else {
                    initial_seconds
                };
                let session = self.add_session(day, subject, other, studied_on)?;
                if let (Some(exercise), Some(session)) = (exercise, self.sessions.last_mut()) {
                    session.attempts.push(Attempt {
                        exercise,
                        seconds: initial_seconds,
                    });
                }
                self.active = Some(Active {
                    session,
                    attempt: exercise.map(|_| 0),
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
                // A sincronização somaria de novo a aula de um professor ligado a uma matéria.
                if self.sessions[index]
                    .lesson
                    .as_ref()
                    .is_some_and(|lesson| self.teachers.iter().any(|t| t.teacher == lesson.teacher))
                {
                    return Err(
                        "Este tempo vem de uma aula. Altere a presença em Estudo para retirá-lo."
                            .into(),
                    );
                }
                self.sessions.remove(index);
            }
            Action::LinkTeacher {
                teacher,
                subject,
                minutes,
                since,
            } => self.link_teacher(TeacherLink {
                teacher,
                subject,
                minutes,
                since,
            })?,
            Action::UnlinkTeacher { teacher } => self.teachers.retain(|t| t.teacher != teacher),
            Action::SaveSessionNote {
                id,
                note: value,
                next_subject,
                next_exercise,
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
                            exercise: next_exercise,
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
        let unique_goal_completions = self
            .goal_completions
            .iter()
            .map(|goal| (goal.day, goal.subject))
            .collect::<HashSet<_>>()
            .len()
            == self.goal_completions.len();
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
            && unique_goal_completions
            && self.goal_completions.iter().all(|goal| {
                validate_day(goal.day).is_ok()
                    && goal.minutes > 0
                    && goal.minutes <= MAX_GOAL_MINUTES
                    && goal.subject.is_none_or(|id| self.subject(id).is_ok())
                    && self.goal_minutes(goal.day, goal.subject) == Some(goal.minutes)
            })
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
            && self.teachers.iter().enumerate().all(|(index, link)| {
                self.subject(link.subject).is_ok()
                    && validate_lesson_minutes(link.minutes).is_ok()
                    && validate_day(link.since).is_ok()
                    && !self.teachers[..index]
                        .iter()
                        .any(|other| other.teacher == link.teacher)
            })
            && self
                .sessions
                .iter()
                .filter_map(|s| s.lesson.as_ref())
                .map(|lesson| &lesson.id)
                .collect::<HashSet<_>>()
                .len()
                == self.sessions.iter().filter(|s| s.lesson.is_some()).count()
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

    fn attended(id: &str, day: NaiveDate, done: bool) -> AttendedLesson {
        AttendedLesson {
            id: id.into(),
            teacher: "ana".into(),
            day,
            done,
        }
    }

    fn lesson_data() -> (Data, NaiveDate) {
        let now = Local.with_ymd_and_hms(2026, 7, 15, 12, 0, 0).unwrap();
        let mut data = Data::default();
        let subject = Action::Subject {
            name: "Canto".into(),
        };
        data.apply(subject, now, None).unwrap();
        let link = Action::LinkTeacher {
            teacher: "ana".into(),
            subject: 1,
            minutes: 50,
            since: now.date_naive() - Duration::days(2),
        };
        data.apply(link, now, None).unwrap();
        (data, now.date_naive())
    }

    #[test]
    fn lessons_done_in_financas_count_once_and_leave_when_undone() {
        let (mut data, today) = lesson_data();
        data.apply(
            uniform_goal(Some(1), 60),
            Local.with_ymd_and_hms(2026, 7, 15, 12, 0, 0).unwrap(),
            None,
        )
        .unwrap();
        assert!(data.sync_lessons(&[attended("a", today, true)]).unwrap());
        assert!(!data.sync_lessons(&[attended("a", today, true)]).unwrap());
        assert_eq!(data.pending_goals(today, 0), [("Canto".to_string(), 600)]);
        // Outra cópia da base, sem o registro, não apaga o estudo.
        assert!(!data.sync_lessons(&[]).unwrap());
        assert!(data
            .sync_lessons(&[attended("a", today - Duration::days(1), true)])
            .unwrap());
        assert_eq!(data.sessions[0].day, today - Duration::days(1));
        data.validate().unwrap();
        assert!(data.sync_lessons(&[attended("a", today, false)]).unwrap());
        assert!(data.sessions.is_empty());
        // Anterior ao início combinado para o professor.
        assert!(!data
            .sync_lessons(&[attended("b", today - Duration::days(3), true)])
            .unwrap());
    }

    #[test]
    fn a_timed_session_is_offered_instead_of_counting_the_lesson_twice() {
        let (mut data, today) = lesson_data();
        let id = data.add_session(today, 1, 3000, None).unwrap();
        let lesson = attended("a", today, true);
        assert!(!data.sync_lessons(&[attended("a", today, true)]).unwrap());
        let study = LessonStudy {
            subject: 1,
            minutes: 50,
            session: Some(id),
            note: "Respiração".into(),
        };
        data.attend_lesson(&lesson, &study, today).unwrap();
        assert!(data.attend_lesson(&lesson, &study, today).is_err());
        assert_eq!(data.sessions.len(), 1);
        assert!(data.sync_lessons(&[attended("a", today, false)]).unwrap());
        assert_eq!(data.sessions[0].other, 3000);
        assert!(data.sessions[0].lesson.is_none());
    }

    #[test]
    fn undoing_a_lesson_keeps_its_note_without_time() {
        let (mut data, today) = lesson_data();
        let study = LessonStudy {
            subject: 1,
            minutes: 45,
            session: None,
            note: "Escalas".into(),
        };
        let lesson = attended("a", today, true);
        data.attend_lesson(&lesson, &study, today).unwrap();
        assert_eq!(data.sessions[0].other, 2700);
        let now = Local.with_ymd_and_hms(2026, 7, 15, 12, 0, 0).unwrap();
        let delete = Action::DeleteSession {
            id: data.sessions[0].id,
        };
        assert!(data.apply(delete, now, None).is_err());
        data.sync_lessons(&[attended("a", today, false)]).unwrap();
        assert_eq!(
            (data.sessions[0].other, data.sessions[0].note.as_str()),
            (0, "Escalas")
        );
        data.sync_lessons(&[lesson]).unwrap();
        assert_eq!(data.sessions[0].other, 3000);
        let future = attended("c", today + Duration::days(1), true);
        assert!(data.attend_lesson(&future, &study, today).is_err());
    }

    #[test]
    fn manually_completing_goals_is_scoped_reversible_and_tracks_target_changes() {
        let now = Local.with_ymd_and_hms(2026, 5, 12, 10, 0, 0).unwrap();
        let day = now.date_naive();
        let tomorrow = now + Duration::days(1);
        let mut data = Data::default();
        data.apply(
            Action::Subject {
                name: "Piano".into(),
            },
            now,
            None,
        )
        .unwrap();
        data.apply(uniform_goal(None, 60), now, None).unwrap();
        data.apply(uniform_goal(Some(1), 30), now, None).unwrap();
        let mark = |day, subject, done| Action::SetGoalCompletion { day, subject, done };

        data.apply(mark(day, None, true), now, None).unwrap();
        data.apply(mark(day, None, true), now, None).unwrap();
        assert_eq!(data.goal_completions.len(), 1);
        assert_eq!(data.pending_goals(day, 0), vec![("Piano".into(), 1800)]);
        data.apply(mark(day, Some(1), true), now, None).unwrap();
        assert!(data.pending_goals(day, 0).is_empty());
        assert!(data.sessions.is_empty());
        data.apply(mark(day, None, false), now, None).unwrap();
        assert_eq!(
            data.pending_goals(day, 0),
            vec![("Meta do dia".into(), 3600)]
        );

        data.apply(mark(day, None, true), now, None).unwrap();
        data.apply(mark(tomorrow.date_naive(), None, true), now, None)
            .unwrap();
        data.apply(uniform_goal(None, 90), tomorrow, None).unwrap();
        assert!(data.pending_goals(day, 0).is_empty());
        assert_eq!(data.goal_completions.len(), 2);
        data.apply(
            Action::DailyGoalOverride {
                day,
                minutes: Some(0),
            },
            tomorrow,
            None,
        )
        .unwrap();
        assert_eq!(data.goal_completions.len(), 1);
        assert_eq!(data.goal_completions[0].subject, Some(1));
        assert!(data.apply(mark(day, None, true), tomorrow, None).is_err());
        assert!(data.apply(mark(day, Some(44), true), now, None).is_err());
        let mut restored: Data =
            serde_json::from_str(&serde_json::to_string(&data).unwrap()).unwrap();
        restored.validate().unwrap();
        restored.goal_completions[0].minutes = 45;
        assert!(restored.validate().is_err());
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
    fn archiving_a_subject_keeps_the_past_and_clears_what_is_ahead() {
        let past = Local.with_ymd_and_hms(2026, 5, 4, 10, 0, 0).unwrap();
        let now = Local.with_ymd_and_hms(2026, 5, 12, 10, 0, 0).unwrap();
        let (before, today) = (past.date_naive(), now.date_naive());
        let future = NaiveDate::from_ymd_opt(2026, 6, 3).unwrap();
        let mut data = Data::default();
        let subject = |name: &str| Action::Subject { name: name.into() };
        data.apply(subject("Canto"), past, None).unwrap();
        data.apply(subject("Inglês"), past, None).unwrap();
        for month in [None, before.with_day(1), future.with_day(1)] {
            let schedule = Action::GoalSchedule {
                subject: Some(1),
                month,
                weekdays: Some([if month.is_some() { 40 } else { 30 }; 7]),
            };
            data.apply(schedule, past, None).unwrap();
        }
        let done = |day| Action::SetGoalCompletion {
            day,
            subject: Some(1),
            done: true,
        };
        data.apply(done(before), past, None).unwrap();
        data.apply(done(today), now, None).unwrap();
        for day in [before, today, future] {
            let exercise = Action::Exercise {
                day,
                subject: 1,
                title: "Vocalize".into(),
            };
            data.apply(exercise, past, None).unwrap();
        }
        let start = || Action::Start {
            subject: 1,
            day: None,
            initial_seconds: 0,
            exercise: None,
        };
        data.apply(start(), now, None).unwrap();
        let archive = || Action::ArchiveSubject { id: 1 };
        assert!(data.apply(archive(), now, Some(60)).is_err());
        data.apply(Action::Finish, now, Some(60)).unwrap();
        data.apply(archive(), now, None).unwrap();

        data.validate().unwrap();
        assert_eq!(data.goal_minutes(before, Some(1)), Some(40));
        assert_eq!(data.goal_minutes(today, Some(1)), Some(0));
        assert_eq!(data.goal_minutes(future, Some(1)), Some(0));
        assert_eq!(data.goal_completions.len(), 1);
        assert_eq!(data.planned.len(), 1);
        assert_eq!(data.exercises.len(), 3);
        assert_eq!(data.sessions.len(), 1);
        assert!(data.apply(start(), now, None).is_err());
        assert!(data.apply(subject("canto"), now, None).is_err());

        let saved = serde_json::to_string(&data).unwrap();
        data = serde_json::from_str(&saved).unwrap();
        assert!(data.subjects[0].archived);
        let rename = |id, name: &str| Action::RenameSubject {
            id,
            name: name.into(),
        };
        assert!(data.apply(rename(2, "CANTO"), now, None).is_err());
        data.apply(Action::RestoreSubject { id: 1 }, now, None)
            .unwrap();
        data.apply(rename(1, "canto lírico"), now, None).unwrap();
        data.apply(rename(1, "Canto lírico"), now, None).unwrap();
        assert_eq!(data.subjects[0].name, "Canto lírico");
        data.apply(uniform_goal(Some(1), 20), now, None).unwrap();
        assert_eq!(data.goal_minutes(today, Some(1)), Some(20));
        data.apply(start(), now, None).unwrap();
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
                exercise: None,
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
                exercise: None,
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
                    exercise: None,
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
                exercise: None,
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
                exercise: None,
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
                exercise: None,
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
                    exercise: None,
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
                exercise: None,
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
                    exercise: None,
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
                next_exercise: None,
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
                exercise: None,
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
                exercise: None,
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
                exercise: None,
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
                next_exercise: None,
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
                    next_exercise: None,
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
                next_exercise: None,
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
                    next_exercise: None,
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
                exercise: None,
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
                    next_exercise: None,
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
                next_exercise: None,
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
                    next_exercise: None,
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
                    next_exercise: None,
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
                next_exercise: None,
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
                    next_exercise: None,
                },
                next_start,
                Some(1),
            )
            .is_err());
        assert_eq!(serde_json::to_value(&data).unwrap(), before_duplicate);
        assert_eq!(data.sessions.len(), 3);
        data.validate().unwrap();
    }

    #[test]
    fn starts_and_switches_directly_to_an_exercise() {
        let now = Local.with_ymd_and_hms(2026, 12, 25, 10, 0, 0).unwrap();
        let day = now.date_naive();
        let mut data = Data::default();
        for name in ["Canto", "Programação"] {
            data.apply(Action::Subject { name: name.into() }, now, None)
                .unwrap();
        }
        for (subject, title) in [(1, "Escalas"), (2, "Testes")] {
            let action = Action::Exercise {
                day,
                subject,
                title: title.into(),
            };
            data.apply(action, now, None).unwrap();
        }
        let start = |exercise| Action::Start {
            subject: 1,
            day: None,
            initial_seconds: 300,
            exercise: Some(exercise),
        };
        assert!(data.clone().apply(start(4), now, None).is_err());
        data.apply(start(3), now, None).unwrap();
        assert_eq!(data.open_session(), Some(("Canto", 300)));
        data.apply(Action::Finish, now, Some(60)).unwrap();
        assert_eq!(data.open_session(), None);
        assert_eq!(data.sessions[0].other, 0);
        assert_eq!(data.sessions[0].attempts[0].seconds, 360);

        let switch = |next_exercise| Action::SaveSessionNote {
            id: 5,
            note: String::new(),
            next_subject: Some(2),
            next_exercise: Some(next_exercise),
        };
        assert!(data.clone().apply(switch(3), now, None).is_err());
        data.apply(switch(4), now, None).unwrap();
        data.apply(Action::Pause, now, Some(90)).unwrap();
        assert_eq!(data.sessions[1].attempts[0].exercise, 4);
        assert_eq!(data.open_session(), Some(("Programação", 90)));
        data.validate().unwrap();
    }
}
