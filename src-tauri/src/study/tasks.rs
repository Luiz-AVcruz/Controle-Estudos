use super::{title, Action, Data, Id, Result};
use crate::schedule::{valid_time, valid_weekdays, validate_day};
use chrono::{DateTime, Datelike, Local, NaiveDate};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashSet};

#[cfg(test)]
mod tests;

const MAX_STEPS: usize = 50;

fn is_false(value: &bool) -> bool {
    !value
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub(super) struct TaskCategory {
    pub(super) id: Id,
    pub(super) name: String,
}

#[derive(Clone, Debug, Deserialize, Serialize, Default)]
#[serde(default)]
pub(crate) struct TaskTiming {
    pub(super) time: Option<String>,
    pub(super) notify: bool,
    #[serde(default, skip_serializing_if = "is_false")]
    pub(super) urgent: bool,
}

impl TaskTiming {
    pub(super) fn validate(&self) -> Result<()> {
        if self.urgent && !self.notify
            || self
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
#[serde(from = "StoredStep")]
pub(crate) struct TaskStep {
    name: String,
    timing: TaskTiming,
}

#[derive(Deserialize)]
#[serde(untagged)]
enum StoredStep {
    Legacy(String),
    Scheduled {
        name: String,
        #[serde(default)]
        timing: TaskTiming,
    },
}

impl From<StoredStep> for TaskStep {
    fn from(step: StoredStep) -> Self {
        match step {
            StoredStep::Legacy(name) => Self {
                name,
                timing: TaskTiming::default(),
            },
            StoredStep::Scheduled { name, timing } => Self { name, timing },
        }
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
    #[serde(default)]
    pub(super) category: Option<Id>,
    #[serde(default)]
    pub(super) steps: Vec<TaskStep>,
    #[serde(default)]
    pub(super) checked: BTreeMap<NaiveDate, Vec<usize>>,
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
    #[serde(default)]
    pub(super) category: Option<Id>,
    #[serde(default)]
    pub(super) steps: Vec<TaskStep>,
    #[serde(default)]
    pub(super) checked: BTreeMap<NaiveDate, Vec<usize>>,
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
            && valid_steps(&self.steps)
            && self.checked.iter().all(|(day, checked)| {
                validate_day(*day).is_ok()
                    && self.scheduled_on(*day)
                    && !self.skipped.contains(day)
                    && !self.done.contains(day)
                    && valid_checked(checked, self.steps.len())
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
            && valid_steps(&self.steps)
            && self.checked.iter().all(|(day, checked)| {
                *day == self.day && !self.done && valid_checked(checked, self.steps.len())
            })
    }
}

fn valid_steps(steps: &[TaskStep]) -> bool {
    if steps.len() > MAX_STEPS {
        return false;
    }
    steps.iter().all(|step| {
        let normalized = step.name.trim();
        !normalized.is_empty()
            && normalized.chars().count() <= 120
            && step.timing.validate().is_ok()
    })
}

fn valid_checked(checked: &[usize], step_count: usize) -> bool {
    let unique = checked.iter().copied().collect::<HashSet<_>>();
    !checked.is_empty()
        && checked.len() < step_count
        && unique.len() == checked.len()
        && checked.iter().all(|index| *index < step_count)
}

fn toggle_step_progress(
    step_count: usize,
    was_done: bool,
    mut checked: Vec<usize>,
    index: usize,
) -> (bool, Vec<usize>) {
    if was_done || checked.contains(&index) {
        checked.retain(|checked_index| *checked_index != index);
    } else {
        checked.push(index);
    }
    checked.sort_unstable();
    let done = step_count > 0 && checked.len() == step_count;
    if done {
        (true, Vec::new())
    } else {
        (false, checked)
    }
}

fn clean_steps(mut steps: Vec<TaskStep>) -> Result<Vec<TaskStep>> {
    for step in &mut steps {
        step.name = step.name.trim().to_owned();
        step.timing.validate()?;
    }
    valid_steps(&steps)
        .then_some(steps)
        .ok_or("Use até 50 etapas com nomes de 1 a 120 caracteres.".into())
}

fn validate_category(categories: &[TaskCategory], category: Option<Id>) -> Result<()> {
    if category.is_some_and(|id| !categories.iter().any(|item| item.id == id)) {
        return Err("Categoria não encontrada.".into());
    }
    Ok(())
}

fn remap_checked(
    old_steps: &[TaskStep],
    new_steps: &[TaskStep],
    checked: &BTreeMap<NaiveDate, Vec<usize>>,
) -> BTreeMap<NaiveDate, Vec<usize>> {
    if checked.is_empty() {
        return BTreeMap::new();
    }
    // Reserve exact matches first so editing one of two identically named steps
    // does not move a checkmark to the other time slot.
    let mut positions = vec![None; old_steps.len()];
    let mut used = HashSet::new();
    for match_time in [true, false] {
        for (old_index, old) in old_steps.iter().enumerate() {
            if positions[old_index].is_some() {
                continue;
            }
            let name = old.name.to_lowercase();
            if let Some((index, _)) = new_steps.iter().enumerate().find(|(index, new)| {
                !used.contains(index)
                    && (!match_time || new.timing.time == old.timing.time)
                    && new.name.to_lowercase() == name
            }) {
                positions[old_index] = Some(index);
                used.insert(index);
            }
        }
    }
    checked
        .iter()
        .filter_map(|(day, indices)| {
            let mut mapped = indices
                .iter()
                .filter_map(|index| positions[*index])
                .collect::<Vec<_>>();
            mapped.sort_unstable();
            (!mapped.is_empty()).then_some((*day, mapped))
        })
        .collect()
}

fn valid_category_slots(slots: Option<[usize; 2]>, count: usize) -> bool {
    slots.is_none_or(|[goals, unassigned]| {
        goals != unassigned && goals < count + 2 && unassigned < count + 2
    })
}

pub(super) fn validate_collection(data: &Data) -> bool {
    let category_names = data
        .categories
        .iter()
        .map(|category| category.name.to_lowercase())
        .collect::<HashSet<_>>();
    let all_ids = data
        .tasks
        .iter()
        .map(|task| task.id)
        .chain(data.routines.iter().map(|routine| routine.id))
        .collect::<Vec<_>>();
    let ordered = data.task_order.iter().copied().collect::<HashSet<_>>();

    valid_category_slots(data.category_slots, data.categories.len())
        && category_names.len() == data.categories.len()
        && data
            .categories
            .iter()
            .all(|category| super::title(category.name.clone()).is_ok())
        && data.tasks.iter().all(|task| {
            task.is_valid()
                && task
                    .category
                    .is_none_or(|id| data.categories.iter().any(|c| c.id == id))
        })
        && data.routines.iter().all(|routine| {
            routine.is_valid()
                && routine
                    .category
                    .is_none_or(|id| data.categories.iter().any(|c| c.id == id))
        })
        && (data.task_order.is_empty()
            || (data.task_order.len() == all_ids.len()
                && ordered.len() == data.task_order.len()
                && all_ids.iter().all(|id| ordered.contains(id))))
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

    pub fn due_tasks(&self, now: DateTime<Local>) -> Vec<(String, String, bool)> {
        let day = now.date_naive();
        let time = now.format("%H:%M").to_string();
        let mut due = Vec::new();
        let mut collect = |id: Id,
                           title: &str,
                           timing: &TaskTiming,
                           steps: &[TaskStep],
                           checked: Option<&Vec<usize>>| {
            if timing.due(&time) {
                due.push((id.to_string(), title.to_owned(), timing.urgent));
            }
            for (index, step) in steps.iter().enumerate() {
                if !step.timing.due(&time) || checked.is_some_and(|done| done.contains(&index)) {
                    continue;
                }
                let occurrence = steps[..index]
                    .iter()
                    .filter(|other| other.name == step.name)
                    .count();
                due.push((
                    format!("{id}:step:{occurrence}:{}", step.name),
                    format!("{title} · {}", step.name),
                    step.timing.urgent,
                ));
            }
        };
        for task in &self.tasks {
            if !task.done && (task.day == day || (task.carry && task.day < day)) {
                collect(
                    task.id,
                    &task.title,
                    &task.timing,
                    &task.steps,
                    task.checked.get(&task.day),
                );
            }
        }
        for routine in &self.routines {
            if routine.scheduled_on(day)
                && !routine.skipped.contains(&day)
                && !routine.done.contains(&day)
            {
                collect(
                    routine.id,
                    &routine.title,
                    &routine.timing,
                    &routine.steps,
                    routine.checked.get(&day),
                );
            }
        }
        due
    }

    pub(super) fn apply_task(&mut self, action: Action, now: DateTime<Local>) -> Result<()> {
        match action {
            Action::Task {
                day,
                title: value,
                timing,
                carry,
                category,
                steps,
            } => {
                super::validate_day(day)?;
                timing.validate()?;
                let title = super::title(value)?;
                validate_category(&self.categories, category)?;
                let steps = clean_steps(steps)?;
                let id = self.id()?;
                self.tasks.push(Task {
                    timing,
                    carry,
                    completed_on: None,
                    id,
                    day,
                    title,
                    done: false,
                    category,
                    steps,
                    checked: BTreeMap::new(),
                });
                if !self.task_order.is_empty() {
                    self.task_order.push(id);
                }
                Ok(())
            }
            Action::EditRoutine {
                id,
                title: value,
                timing,
                category,
                steps,
            } => {
                timing.validate()?;
                let title = super::title(value)?;
                validate_category(&self.categories, category)?;
                let steps = clean_steps(steps)?;
                let index = self
                    .routines
                    .iter()
                    .position(|routine| routine.id == id)
                    .ok_or("Afazer não encontrado.")?;
                let remapped = remap_checked(
                    &self.routines[index].steps,
                    &steps,
                    &self.routines[index].checked,
                );
                let routine = &mut self.routines[index];
                routine.title = title;
                routine.timing = timing;
                routine.category = category;
                routine.steps = steps;
                routine.checked = remapped;
                let completed = routine
                    .checked
                    .iter()
                    .filter_map(|(day, checked)| {
                        (checked.len() == routine.steps.len()).then_some(*day)
                    })
                    .collect::<Vec<_>>();
                for day in completed {
                    routine.checked.remove(&day);
                    if !routine.done.contains(&day) {
                        routine.done.push(day);
                    }
                }
                routine.done.sort_unstable();
                Ok(())
            }
            Action::RenameTask {
                id,
                title: value,
                timing,
                carry,
                category,
                steps,
            } => {
                timing.validate()?;
                let title = super::title(value)?;
                validate_category(&self.categories, category)?;
                let steps = clean_steps(steps)?;
                let index = self
                    .tasks
                    .iter()
                    .position(|task| task.id == id)
                    .ok_or("Afazer não encontrado.")?;
                let remapped =
                    remap_checked(&self.tasks[index].steps, &steps, &self.tasks[index].checked);
                let task = &mut self.tasks[index];
                task.title = title;
                task.timing = timing;
                task.category = category;
                task.steps = steps;
                task.checked = remapped;
                if !task.done {
                    task.carry = carry;
                }
                if !task.done && !task.steps.is_empty() {
                    let completed = task.checked.iter().find_map(|(day, checked)| {
                        (checked.len() == task.steps.len()).then_some(*day)
                    });
                    if let Some(day) = completed {
                        task.checked.remove(&day);
                        task.done = true;
                        task.completed_on = task.carry.then_some(now.date_naive().max(task.day));
                    }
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
                let mut checked = task.checked.remove(&task.day);
                task.day = destination;
                if task.completed_on.is_some() {
                    task.completed_on = Some(destination);
                }
                if let Some(checked) = checked.take() {
                    task.checked.insert(destination, checked);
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
                task.checked.remove(&task.day);
                Ok(())
            }
            Action::ToggleTaskStep { id, day, index } => {
                super::validate_day(day)?;
                let task = self
                    .tasks
                    .iter_mut()
                    .find(|task| task.id == id)
                    .ok_or("Afazer não encontrado.")?;
                if index >= task.steps.len() {
                    return Err("Etapa não encontrada.".into());
                }
                let progress_day = task.day;
                if (!task.carry && day != task.day)
                    || day < task.day
                    || (task.carry && day > now.date_naive().max(task.day))
                {
                    return Err("Data de conclusão inválida.".into());
                }
                let checked = if task.done {
                    (0..task.steps.len()).collect::<Vec<_>>()
                } else {
                    task.checked.remove(&progress_day).unwrap_or_default()
                };
                let (done, checked) =
                    toggle_step_progress(task.steps.len(), task.done, checked, index);
                task.done = done;
                if done {
                    task.completed_on = task.carry.then_some(day);
                } else {
                    task.completed_on = None;
                }
                if !done && !checked.is_empty() {
                    task.checked.insert(progress_day, checked);
                }
                Ok(())
            }
            Action::DeleteTask { id } => {
                self.tasks.retain(|task| task.id != id);
                self.task_order.retain(|task_id| *task_id != id);
                Ok(())
            }
            Action::AddRoutine {
                timing,
                title: value,
                start,
                weekdays,
                category,
                steps,
            } => {
                let title = super::title(value)?;
                super::validate_day(start)?;
                if !crate::schedule::valid_weekdays(&weekdays) {
                    return Err("Escolha ao menos um dia da semana, sem repetições.".into());
                }
                timing.validate()?;
                validate_category(&self.categories, category)?;
                let steps = clean_steps(steps)?;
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
                    category,
                    steps,
                    checked: BTreeMap::new(),
                });
                if !self.task_order.is_empty() {
                    self.task_order.push(id);
                }
                Ok(())
            }
            Action::ToggleRoutineStep { id, day, index } => {
                let routine = self.routine_occurrence_mut(id, day)?;
                if index >= routine.steps.len() {
                    return Err("Etapa não encontrada.".into());
                }
                routine.skipped.retain(|skipped| *skipped != day);
                let checked = if routine.done.contains(&day) {
                    (0..routine.steps.len()).collect::<Vec<_>>()
                } else {
                    routine.checked.remove(&day).unwrap_or_default()
                };
                let was_done = routine.done.contains(&day);
                let (done, checked) =
                    toggle_step_progress(routine.steps.len(), was_done, checked, index);
                if !done {
                    routine.done.retain(|done| *done != day);
                }
                if done {
                    if !routine.done.contains(&day) {
                        routine.done.push(day);
                        routine.done.sort_unstable();
                    }
                } else if !checked.is_empty() {
                    routine.checked.insert(day, checked);
                }
                Ok(())
            }
            Action::Category { name } => {
                let name = super::title(name)?;
                if self
                    .categories
                    .iter()
                    .any(|category| category.name.to_lowercase() == name.to_lowercase())
                {
                    return Err("Essa categoria já existe.".into());
                }
                let id = self.id()?;
                self.categories.push(TaskCategory { id, name });
                if let Some(slots) = &mut self.category_slots {
                    // Keep the unassigned section last when it was already last.
                    if slots[1] == self.categories.len() {
                        slots[1] += 1;
                    }
                }
                Ok(())
            }
            Action::RenameCategory { id, name } => {
                let name = super::title(name)?;
                if self.categories.iter().any(|category| {
                    category.id != id && category.name.to_lowercase() == name.to_lowercase()
                }) {
                    return Err("Essa categoria já existe.".into());
                }
                let category = self
                    .categories
                    .iter_mut()
                    .find(|category| category.id == id)
                    .ok_or("Categoria não encontrada.")?;
                category.name = name;
                Ok(())
            }
            Action::DeleteCategory { id } => {
                let Some(index) = self
                    .categories
                    .iter()
                    .position(|category| category.id == id)
                else {
                    return Ok(());
                };
                self.categories.remove(index);
                if let Some(slots) = &mut self.category_slots {
                    let mut visual_index = index;
                    let mut reserved = *slots;
                    reserved.sort_unstable();
                    for position in reserved {
                        if position <= visual_index {
                            visual_index += 1;
                        }
                    }
                    for slot in slots {
                        if *slot > visual_index {
                            *slot -= 1;
                        }
                    }
                }
                for task in &mut self.tasks {
                    if task.category == Some(id) {
                        task.category = None;
                    }
                }
                for routine in &mut self.routines {
                    if routine.category == Some(id) {
                        routine.category = None;
                    }
                }
                Ok(())
            }
            Action::ReorderCategories { ids, slots } => {
                let expected = self
                    .categories
                    .iter()
                    .map(|category| category.id)
                    .collect::<HashSet<_>>();
                let received = ids.iter().copied().collect::<HashSet<_>>();
                if ids.len() != self.categories.len()
                    || received.len() != ids.len()
                    || expected != received
                {
                    return Err("A ordem das categorias está inválida.".into());
                }
                if !valid_category_slots(slots, ids.len()) {
                    return Err("A posição dos afazeres está inválida.".into());
                }
                let mut reordered = Vec::with_capacity(ids.len());
                for id in ids {
                    let index = self
                        .categories
                        .iter()
                        .position(|category| category.id == id)
                        .ok_or("Categoria não encontrada.")?;
                    reordered.push(self.categories[index].clone());
                }
                self.categories = reordered;
                self.category_slots = slots;
                Ok(())
            }
            Action::ReorderTasks { ids, id, category } => {
                let expected = self
                    .tasks
                    .iter()
                    .map(|task| task.id)
                    .chain(self.routines.iter().map(|routine| routine.id))
                    .collect::<HashSet<_>>();
                let received = ids.iter().copied().collect::<HashSet<_>>();
                if ids.len() != expected.len()
                    || received.len() != ids.len()
                    || expected != received
                {
                    return Err("A ordem dos afazeres está inválida.".into());
                }
                if !expected.contains(&id) {
                    return Err("Afazer não encontrado.".into());
                }
                validate_category(&self.categories, category)?;
                if let Some(task) = self.tasks.iter_mut().find(|task| task.id == id) {
                    task.category = category;
                } else if let Some(routine) =
                    self.routines.iter_mut().find(|routine| routine.id == id)
                {
                    routine.category = category;
                }
                self.task_order = ids;
                Ok(())
            }
            Action::ToggleRoutine { id, day } => {
                let routine = self.routine_occurrence_mut(id, day)?;
                routine.skipped.retain(|d| *d != day);
                routine.checked.remove(&day);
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
                routine.checked.remove(&day);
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
                    self.task_order.retain(|task_id| *task_id != id);
                } else {
                    let until = day.pred_opt().ok_or("Data inválida.")?;
                    routine.until = Some(routine.until.map_or(until, |current| current.min(until)));
                    routine.done.retain(|d| *d < day);
                    routine.skipped.retain(|d| *d < day);
                    routine.checked.retain(|checked_day, _| *checked_day < day);
                }
                Ok(())
            }
            _ => Err("Ação de afazer desconhecida.".into()),
        }
    }
}
