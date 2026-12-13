use super::{title, Action, Data, Id, Result};
use crate::schedule::{valid_time, valid_weekdays, validate_day};
use chrono::{DateTime, Datelike, Local, NaiveDate};
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Deserialize, Serialize, Default)]
#[serde(default)]
pub(crate) struct TaskTiming {
    pub(super) time: Option<String>,
    pub(super) notify: bool,
}

impl TaskTiming {
    pub(super) fn validate(&self) -> Result<()> {
        if self
            .time
            .as_deref()
            .map_or(self.notify, |time| !valid_time(time))
        {
            return Err("Informe um horário válido no formato HH:MM.".into());
        }
        Ok(())
    }
    pub(super) fn due(&self, time: &str) -> bool {
        self.notify && self.time.as_deref() == Some(time)
    }
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub(super) struct Task {
    pub(super) id: Id,
    pub(super) day: NaiveDate,
    pub(super) title: String,
    pub(super) done: bool,
    #[serde(default)]
    pub(super) timing: TaskTiming,
    #[serde(default)]
    pub(super) carry: bool,
    #[serde(default)]
    pub(super) completed_on: Option<NaiveDate>,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
pub(super) struct Routine {
    #[serde(default)]
    pub(super) timing: TaskTiming,
    pub(super) id: Id,
    pub(super) title: String,
    pub(super) start: NaiveDate,
    pub(super) weekdays: Vec<u32>,
    #[serde(default)]
    pub(super) done: Vec<NaiveDate>,
    #[serde(default)]
    pub(super) skipped: Vec<NaiveDate>,
    #[serde(default)]
    pub(super) until: Option<NaiveDate>,
}

impl Routine {
    pub(super) fn scheduled_on(&self, day: NaiveDate) -> bool {
        day >= self.start
            && self.until.is_none_or(|end| day <= end)
            && self.weekdays.contains(&day.weekday().number_from_monday())
    }

    pub(super) fn is_valid(&self) -> bool {
        let mut dates = std::collections::HashSet::new();
        self.timing.validate().is_ok()
            && title(self.title.clone()).is_ok()
            && validate_day(self.start).is_ok()
            && self
                .until
                .is_none_or(|end| validate_day(end).is_ok() && end >= self.start)
            && valid_weekdays(&self.weekdays)
            && self.done.iter().chain(&self.skipped).all(|&day| {
                validate_day(day).is_ok() && self.scheduled_on(day) && dates.insert(day)
            })
    }
}

impl Task {
    pub(super) fn is_valid(&self) -> bool {
        super::title(self.title.clone()).is_ok()
            && super::validate_day(self.day).is_ok()
            && self.timing.validate().is_ok()
            && (self.done && self.carry) == self.completed_on.is_some()
            && self
                .completed_on
                .is_none_or(|date| date >= self.day && super::validate_day(date).is_ok())
    }
}

impl Data {
    fn routine_occurrence_mut(&mut self, id: Id, day: NaiveDate) -> Result<&mut Routine> {
        super::validate_day(day)?;
        let routine = self
            .routines
            .iter_mut()
            .find(|routine| routine.id == id)
            .ok_or("Diária não encontrada.")?;
        if !routine.scheduled_on(day) {
            return Err("Esta diária não está prevista para esta data.".into());
        }
        Ok(routine)
    }

    pub fn due_tasks(&self, now: DateTime<Local>) -> Vec<(u64, String)> {
        let day = now.date_naive();
        let time = now.format("%H:%M").to_string();
        let single = self
            .tasks
            .iter()
            .filter(|task| {
                !task.done
                    && task.timing.due(&time)
                    && (task.day == day || (task.carry && task.day < day))
            })
            .map(|task| (task.id, task.title.clone()));
        let repeated = self
            .routines
            .iter()
            .filter(|routine| {
                routine.timing.due(&time)
                    && routine.scheduled_on(day)
                    && !routine.skipped.contains(&day)
                    && !routine.done.contains(&day)
            })
            .map(|routine| (routine.id, routine.title.clone()));
        single.chain(repeated).collect()
    }

    pub(super) fn apply_task(&mut self, action: Action, now: DateTime<Local>) -> Result<()> {
        match action {
            Action::Task {
                day,
                title: value,
                timing,
                carry,
            } => {
                super::validate_day(day)?;
                timing.validate()?;
                let title = super::title(value)?;
                let id = self.id()?;
                self.tasks.push(Task {
                    timing,
                    carry,
                    completed_on: None,
                    id,
                    day,
                    title,
                    done: false,
                });
                Ok(())
            }
            Action::EditRoutine {
                id,
                title: value,
                timing,
            } => {
                timing.validate()?;
                let routine = self
                    .routines
                    .iter_mut()
                    .find(|r| r.id == id)
                    .ok_or("Afazer não encontrado.")?;
                routine.title = super::title(value)?;
                routine.timing = timing;
                Ok(())
            }
            Action::RenameTask {
                id,
                title: value,
                timing,
                carry,
            } => {
                timing.validate()?;
                let title = super::title(value)?;
                let task = self
                    .tasks
                    .iter_mut()
                    .find(|task| task.id == id)
                    .ok_or("Afazer não encontrado.")?;
                task.title = title;
                task.timing = timing;
                if !task.done {
                    task.carry = carry;
                }
                Ok(())
            }
            Action::MoveTask {
                id,
                day,
                destination,
            } => {
                super::validate_day(destination)?;
                let task = self
                    .tasks
                    .iter_mut()
                    .find(|task| task.id == id)
                    .ok_or("Afazer não encontrado.")?;
                if task.day != day {
                    return Err("Afazer não encontrado nesta data.".into());
                }
                task.day = destination;
                if task.completed_on.is_some() {
                    task.completed_on = Some(destination);
                }
                Ok(())
            }
            Action::ToggleTask { id, day } => {
                let task = self
                    .tasks
                    .iter_mut()
                    .find(|task| task.id == id)
                    .ok_or("Afazer não encontrado.")?;
                if task.carry && !task.done {
                    let date = day.unwrap_or(task.day);
                    super::validate_day(date)?;
                    if date < task.day || date > now.date_naive().max(task.day) {
                        return Err("Data de conclusão inválida.".into());
                    }
                    task.completed_on = Some(date);
                } else {
                    task.completed_on = None;
                }
                task.done = !task.done;
                Ok(())
            }
            Action::DeleteTask { id } => {
                self.tasks.retain(|task| task.id != id);
                Ok(())
            }
            Action::AddRoutine {
                timing,
                title: value,
                start,
                weekdays,
            } => {
                let title = super::title(value)?;
                super::validate_day(start)?;
                if !crate::schedule::valid_weekdays(&weekdays) {
                    return Err("Escolha ao menos um dia da semana, sem repetições.".into());
                }
                timing.validate()?;
                let id = self.id()?;
                self.routines.push(Routine {
                    timing,
                    id,
                    title,
                    start,
                    weekdays,
                    done: Vec::new(),
                    skipped: Vec::new(),
                    until: None,
                });
                Ok(())
            }
            Action::ToggleRoutine { id, day } => {
                let routine = self.routine_occurrence_mut(id, day)?;
                routine.skipped.retain(|d| *d != day);
                if let Some(index) = routine.done.iter().position(|d| *d == day) {
                    routine.done.remove(index);
                } else {
                    routine.done.push(day);
                    routine.done.sort_unstable();
                }
                Ok(())
            }
            Action::SkipRoutine { id, day } => {
                let routine = self.routine_occurrence_mut(id, day)?;
                routine.done.retain(|d| *d != day);
                if let Some(index) = routine.skipped.iter().position(|d| *d == day) {
                    routine.skipped.remove(index);
                } else {
                    routine.skipped.push(day);
                    routine.skipped.sort_unstable();
                }
                Ok(())
            }
            Action::EndRoutine { id, day } => {
                super::validate_day(day)?;
                let index = self
                    .routines
                    .iter()
                    .position(|r| r.id == id)
                    .ok_or("Diária não encontrada.")?;
                let routine = &mut self.routines[index];
                if day <= routine.start {
                    self.routines.remove(index);
                } else {
                    let until = day.pred_opt().ok_or("Data inválida.")?;
                    routine.until = Some(routine.until.map_or(until, |current| current.min(until)));
                    routine.done.retain(|d| *d < day);
                    routine.skipped.retain(|d| *d < day);
                }
                Ok(())
            }
            _ => Err("Ação de afazer desconhecida.".into()),
        }
    }
}
