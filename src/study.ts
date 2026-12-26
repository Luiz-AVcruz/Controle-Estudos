export type Day = string;
export type Subject = { id: number; name: string; archived?: boolean };
type Exercise = { id: number; subject: number; title: string; done: Day | null };
type Attempt = { exercise: number; seconds: number };
type DailyGoalDefault = { day: Day; minutes?: number; weekdays?: number[]; subject?: number; month?: Day };
export type Session = {
  id: number;
  day: Day;
  studied_on?: Day;
  subject: number;
  attempts: Attempt[];
  other: number;
  note?: string;
  lesson?: { id: string; teacher: string; adopted?: boolean };
};
export type TaskTiming = { time: string | null; notify: boolean; urgent?: boolean };
export type Category = { id: number; name: string };
export type TaskStep = { name: string; timing: TaskTiming };
type TaskDetails = { category?: number | null; steps?: TaskStep[]; checked?: Record<Day, number[]> };
export type DailyTask = TaskDetails & {
  id: number;
  day: Day;
  title: string;
  done: boolean;
  timing?: TaskTiming;
  carry?: boolean;
  completed_on?: Day | null;
  weekdays?: number[];
};
export type Data = {
  subjects: Subject[];
  goals: { day: Day; subject: number; minutes: number }[];
  goal_completions?: { day: Day; subject: number | null; minutes: number }[];
  daily_goal_defaults?: DailyGoalDefault[];
  daily_goal_overrides?: { day: Day; minutes: number }[];
  exercises: Exercise[];
  planned: { day: Day; exercise: number }[];
  categories?: Category[];
  category_slots?: [number, number] | null;
  task_order?: number[];
  routines?: (TaskDetails & {
    timing?: TaskTiming;
    id: number;
    title: string;
    start: Day;
    until?: Day | null;
    weekdays: number[];
    done: Day[];
    skipped: Day[];
  })[];
  tasks: DailyTask[];
  sessions: Session[];
  teachers?: { teacher: string; subject: number; minutes: number; since: Day }[];
  active: { session: number; attempt: number | null; started: number | null } | null;
};

export type Period = 'week' | 'month';
// Datas civis em ISO. O fim é exclusivo para que os períodos vizinhos não contem o mesmo dia.
type Range = { start: Day; end: Day };

export const MIN_DAY = '1900-01-01';
export const MAX_DAY = '9998-12-31';
export const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
export const asUTC = (day: Day) => new Date(`${day}T00:00:00Z`);

export function duration(seconds: number) {
  const hours = Math.floor(seconds / 3600);
  const mins = Math.floor(seconds / 60) % 60;
  const secs = seconds % 60;
  const parts = [];
  if (hours) parts.push(`${hours}\u00a0h`);
  if (mins) parts.push(`${mins}\u00a0min`);
  if (secs || !parts.length) parts.push(`${secs}\u00a0s`);
  return parts.join(' ');
}

/** A ordem de criação fixa a cor, mesmo que a lista seja reordenada ou uma matéria seja arquivada. */
export function subjectHue(data: Data, id?: number) {
  if (!data.subjects.some((subject) => subject.id === id)) return;
  return (data.subjects.filter((subject) => subject.id < id!).length % 8) + 1;
}

export const openSubjects = (data: Data) => data.subjects.filter((subject) => !subject.archived);

/** Totais de período não precisam dos segundos a partir de um minuto. */
export const totalDuration = (seconds: number) => duration(seconds < 60 ? seconds : Math.floor(seconds / 60) * 60);

export function sessionTime(session: Session, active: Data['active'] = null, live = 0) {
  return session.other + sum(session.attempts.map((a) => a.seconds)) + (session.id === active?.session ? live : 0);
}

export function sessionBreakdown(session: Session, active: Data['active'], live: number) {
  const elapsed = session.id === active?.session ? live : 0;
  const attempt = active?.session === session.id ? active.attempt : null;
  return {
    other: session.other + (attempt === null ? elapsed : 0),
    attempts: session.attempts.map((entry, index) => ({
      ...entry,
      seconds: entry.seconds + (attempt === index ? elapsed : 0),
    })),
  };
}

export function shift(day: Day, days: number): Day {
  const date = asUTC(day);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function shiftMonth(day: Day, months: number): Day {
  const target = asUTC(day);
  const dayOfMonth = target.getUTCDate();
  target.setUTCMonth(target.getUTCMonth() + months, 1);
  const last = new Date(target);
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  target.setUTCDate(Math.min(dayOfMonth, last.getUTCDate()));
  return target.toISOString().slice(0, 10);
}

export function localToday(now = new Date()): Day {
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()]
    .map((value, i) => String(value).padStart(i === 0 ? 4 : 2, '0'))
    .join('-');
}

const formats = {
  short: new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' }),
  long: new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }),
  month: new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' }),
  week: new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }),
};

export function dayLabel(day: Day, long = false) {
  return formats[long ? 'long' : 'short'].format(asUTC(day));
}

export function studyDayAction(day: Day, today: Day) {
  return day < today ? 'Compensar' : day > today ? 'Adiantar' : 'Iniciar';
}

export function studyDateNote(day: Day, studiedOn: Day | undefined) {
  if (!studiedOn || day === studiedOn) return;
  return `${day < studiedOn ? 'Compensada' : 'Adiantada'} · feita em ${dayLabel(studiedOn)}`;
}

export function fullDayLabel(day: Day) {
  const label = dayLabel(day, true);
  return `${label[0].toUpperCase()}${label.slice(1)} de ${day.slice(0, 4)}`;
}

export function parseTaskTime(value: string): string | null | undefined {
  const text = value.trim();
  if (!text) return null;
  const match = /^(\d{1,2}):?(\d{2})$/.exec(text);
  if (!match || Number(match[1]) > 23 || Number(match[2]) > 59) return;
  return match[1].padStart(2, '0') + ':' + match[2];
}

export function parseDayLabel(value: string): Day | undefined {
  const parts = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value.trim());
  if (!parts) return;
  const [, date, month, year] = parts;
  const day = `${year}-${month}-${date}`;
  if (day >= MIN_DAY && day <= MAX_DAY && asUTC(day).getUTCDate() === Number(date)) return day;
}

export const monthLabel = (day: Day) => formats.month.format(asUTC(day));
export const rangeLabel = ({ start, end }: Range) => formats.week.formatRange(asUTC(start), asUTC(shift(end, -1)));
export const startOfMonth = (day: Day): Day => `${day.slice(0, 7)}-01`;
export const startOfWeek = (day: Day): Day => shift(day, -((asUTC(day).getUTCDay() + 6) % 7));
export const clampDay = (day: Day): Day => (day < MIN_DAY ? MIN_DAY : day > MAX_DAY ? MAX_DAY : day);

export function periodRange(day: Day, period: Period): Range {
  if (period === 'month') {
    const start = startOfMonth(day);
    return { start, end: shiftMonth(start, 1) };
  }
  const start = startOfWeek(day);
  return { start, end: shift(start, 7) };
}

/** Mesmo trecho do período anterior, para não comparar uma semana em curso com uma completa. */
export function previousRange(range: Range, period: Period, today: Day): Range | undefined {
  if (today < range.start) return;
  const start = period === 'month' ? shiftMonth(range.start, -1) : shift(range.start, -7);
  if (today >= range.end) return { start, end: range.start };
  const elapsed = (asUTC(today).getTime() - asUTC(range.start).getTime()) / 86400000 + 1;
  const end = shift(start, elapsed);
  return { start, end: end < range.start ? end : range.start };
}

export function calendarWeeks(day: Day): Day[][] {
  const { start, end } = periodRange(day, 'month');
  const weeks: Day[][] = [];
  for (let monday = startOfWeek(start); monday < end; monday = shift(monday, 7)) {
    weeks.push(Array.from({ length: 7 }, (_, i) => shift(monday, i)));
  }
  return weeks;
}

export function periodBuckets(range: Range, period: Period): Range[] {
  const buckets: Range[] = [];
  for (let start = range.start; start < range.end;) {
    const boundary = period === 'week' ? shift(start, 1) : shift(startOfWeek(start), 7);
    const end = boundary < range.end ? boundary : range.end;
    buckets.push({ start, end });
    start = end;
  }
  return buckets;
}

const contains = (range: Range, day: Day) => range.start <= day && day < range.end;

function defaultsForDay(data: Data, day: Day) {
  const week = new Map<number | undefined, DailyGoalDefault>();
  const month = new Map<number | undefined, DailyGoalDefault>();
  const monthStart = startOfMonth(day);
  for (const goal of data.daily_goal_defaults ?? []) {
    if (goal.day > day || (goal.month && goal.month !== monthStart)) continue;
    const latest = goal.month ? month : week;
    const previous = latest.get(goal.subject);
    if (!previous || goal.day >= previous.day) latest.set(goal.subject, goal);
  }
  return { week, month };
}

function minutesOn(goal: DailyGoalDefault | undefined, day: Day): number | undefined {
  return goal?.weekdays?.[(asUTC(day).getUTCDay() + 6) % 7] ?? goal?.minutes;
}

export function scheduledGoalWeek(data: Data, day: Day, subject?: number, useMonth = false) {
  const { week, month } = defaultsForDay(data, day);
  const monthly = month.get(subject);
  const monthOverride = monthly?.weekdays !== undefined || monthly?.minutes !== undefined;
  const goal = useMonth && monthOverride ? monthly : week.get(subject);
  return { weekdays: goal?.weekdays ?? Array<number>(7).fill(goal?.minutes ?? 0), monthOverride };
}

export function defaultDailyGoal(data: Data, day: Day, subject?: number): number {
  const { week, month } = defaultsForDay(data, day);
  return minutesOn(month.get(subject), day) ?? minutesOn(week.get(subject), day) ?? 0;
}

function subjectGoals(data: Data, day: Day): Data['goals'] {
  const { week, month } = defaultsForDay(data, day);
  const adjustments = new Map<number, number>();
  for (const goal of data.goals) {
    if (goal.day === day) adjustments.set(goal.subject, goal.minutes);
  }
  return data.subjects.flatMap(({ id: subject }) => {
    const minutes =
      adjustments.get(subject) ?? minutesOn(month.get(subject), day) ?? minutesOn(week.get(subject), day) ?? 0;
    return minutes > 0 ? [{ subject, day, minutes }] : [];
  });
}

export function dailyGoal(data: Data, day: Day): number {
  const override = data.daily_goal_overrides?.find((goal) => goal.day === day);
  return override?.minutes ?? defaultDailyGoal(data, day);
}

export function goalMarked(data: Data, day: Day, subject: number | null = null) {
  return data.goal_completions?.some((entry) => entry.day === day && entry.subject === subject) ?? false;
}

function goalReached(target: number, studied: number, marked: boolean) {
  return target > 0 && (studied >= target || marked);
}

export function dailyGoalStatus(
  targetSeconds: number,
  studyTime: number,
  day: Day,
  today: Day,
  marked = false,
): 'met' | 'missed' | 'pending' | null {
  if (targetSeconds <= 0) return null;
  if (goalReached(targetSeconds, studyTime, marked)) return 'met';
  return day < today ? 'missed' : 'pending';
}

export function dailyGoalLabel(target: number, studied: number, day: Day, today: Day, marked = false): string {
  switch (dailyGoalStatus(target, studied, day, today, marked)) {
    case 'met':
      return marked && studied < target ? 'Cumprida manualmente' : 'Cumprida';
    case 'missed':
      return `Não cumprida · faltaram ${duration(target - studied)}`;
    case 'pending':
      return day > today && studied === 0 ? 'Planejada' : `Faltam ${duration(target - studied)}`;
    case null:
      return 'Sem meta';
  }
}

function occurs(rule: NonNullable<Data['routines']>[number], day: Day) {
  return (
    day >= rule.start &&
    (!rule.until || day <= rule.until) &&
    rule.weekdays.includes(asUTC(day).getUTCDay() || 7) &&
    !rule.skipped.includes(day)
  );
}

function carriedTo(task: DailyTask, day: Day, today: Day) {
  return task.carry && task.day < day && day <= (task.completed_on ?? today);
}

export function taskOccurrences(data: Data, day: Day, today: Day): DailyTask[] {
  const singles = data.tasks
    .filter((task) => task.day === day || carriedTo(task, day, today))
    .map((task) => (task.completed_on && day < task.completed_on ? { ...task, done: false } : task));
  const repeated = (data.routines ?? [])
    .filter((rule) => occurs(rule, day))
    .map(({ id, title, weekdays, done, timing, category, steps, checked }) => ({
      id,
      title,
      weekdays,
      day,
      timing,
      category,
      steps,
      checked,
      done: done.includes(day),
    }));
  return [...singles, ...repeated];
}

export function tasksOn(data: Data, day: Day, today = localToday()): DailyTask[] {
  const items = taskOccurrences(data, day, today);
  if (!data.task_order?.length) return items.sort(byTime);
  const rank = new Map(data.task_order.map((id, index) => [id, index]));
  return items.sort((a, b) => (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity));
}

function byTime(a: { timing?: TaskTiming }, b: { timing?: TaskTiming }) {
  return (a.timing?.time ?? '24:00').localeCompare(b.timing?.time ?? '24:00');
}

// These two sections have no record in the task category table.
export const STUDY_GROUP = -1;
export const UNASSIGNED_GROUP = -2;

export function categoryOrder(data: Data) {
  const categories = data.categories ?? [];
  const [study, unassigned] = data.category_slots ?? [0, categories.length + 1];
  let next = 0;
  return Array.from({ length: categories.length + 2 }, (_, position) => {
    if (position === study) return STUDY_GROUP;
    if (position === unassigned) return UNASSIGNED_GROUP;
    return categories[next++].id;
  });
}

export function categoryLayout(data: Data, visible: number[]) {
  // Keep the slot of a section hidden on the selected date.
  let next = 0;
  const order = categoryOrder(data).map((id) => (visible.includes(id) ? visible[next++] : id));
  const slots: [number, number] = [order.indexOf(STUDY_GROUP), order.indexOf(UNASSIGNED_GROUP)];
  return { ids: order.filter((id) => id > 0), slots };
}

export function taskOrder(data: Data) {
  return data.task_order?.length
    ? data.task_order
    : [...data.tasks, ...(data.routines ?? [])].sort(byTime).map((t) => t.id);
}

export function moveId(ids: number[], id: number, target: number | null, after: boolean) {
  if (id === target) return ids;
  const rest = ids.filter((value) => value !== id);
  const index = target === null ? rest.length : rest.indexOf(target) + Number(after);
  rest.splice(index, 0, id);
  return rest;
}

export type GoalTask = {
  subject: number | null;
  title: string;
  target: number;
  studied: number;
  done: boolean;
};

export function studyProgress(data: Data, day: Day, live: number) {
  const sessions = data.sessions.filter((session) => session.day === day);
  const timeBySubject = new Map<number, number>();
  for (const session of sessions) {
    const time = sessionTime(session, data.active, live);
    timeBySubject.set(session.subject, (timeBySubject.get(session.subject) ?? 0) + time);
  }
  const studyTime = sum([...timeBySubject.values()]);
  const dailyTarget = dailyGoal(data, day) * 60;
  const goals = subjectGoals(data, day);
  const goalTasks: GoalTask[] = [];
  function addGoal(subject: number | null, title: string, target: number, studied: number) {
    const done = goalReached(target, studied, goalMarked(data, day, subject));
    goalTasks.push({ subject, title, target, studied, done });
  }
  if (dailyTarget) addGoal(null, 'Meta do dia', dailyTarget, studyTime);
  for (const { subject, minutes } of goals) {
    const title = data.subjects.find((item) => item.id === subject)!.name;
    addGoal(subject, title, minutes * 60, timeBySubject.get(subject) ?? 0);
  }
  return { sessions, timeBySubject, studyTime, dailyTarget, goals, goalTasks };
}

/** Situação do conjunto de metas da data. Um dia em curso só muda quando todas forem cumpridas. */
export function dayGoalsStatus(goals: GoalTask[], day: Day, today: Day) {
  if (!goals.length) return null;
  const done = goals.filter((goal) => goal.done).length;
  if (done === goals.length) return 'met';
  if (day >= today) return 'pending';
  return done ? 'partial' : 'missed';
}

export function dayStudy(data: Data, day: Day, live: number) {
  const progress = studyProgress(data, day, live);
  const planned = new Set(data.planned.filter((entry) => entry.day === day).map((entry) => entry.exercise));
  const exercises = data.exercises.filter((exercise) => planned.has(exercise.id));
  const tasks = tasksOn(data, day);
  const timeByExercise = new Map<number, number>();
  for (const session of progress.sessions) {
    for (const attempt of sessionBreakdown(session, data.active, live).attempts) {
      timeByExercise.set(attempt.exercise, (timeByExercise.get(attempt.exercise) ?? 0) + attempt.seconds);
    }
  }
  return { ...progress, exercises, tasks, timeByExercise };
}

function creditDay(days: Map<Day, number>, day: Day, seconds: number) {
  if (seconds > 0) days.set(day, (days.get(day) ?? 0) + seconds);
}

export function calendarActivity(data: Data, range: Range, live: number) {
  const timeByDay = new Map<Day, number>();
  for (const session of data.sessions) {
    if (contains(range, session.day)) {
      creditDay(timeByDay, session.day, sessionTime(session, data.active, live));
    }
  }

  const plannedDays = new Set<Day>();
  for (const entries of [data.goals.filter((goal) => goal.minutes > 0), data.planned]) {
    for (const { day } of entries) {
      if (contains(range, day)) plannedDays.add(day);
    }
  }
  return { plannedDays, timeByDay };
}

/** Tempo de cada matéria por dia, na ordem em que as cores aparecem. */
export function subjectTimeByDay(data: Data, range: Range, live: number, subject?: number) {
  const days = new Map<Day, Map<number, number>>();
  for (const session of data.sessions) {
    if (!contains(range, session.day) || (subject !== undefined && session.subject !== subject)) continue;
    const seconds = sessionTime(session, data.active, live);
    if (seconds <= 0) continue;
    const times = days.get(session.day) ?? new Map<number, number>();
    times.set(session.subject, (times.get(session.subject) ?? 0) + seconds);
    days.set(session.day, times);
  }
  return days;
}

/** Junta os dias de um intervalo em uma lista por matéria. */
export function subjectShares(days: Map<Day, Map<number, number>>, range: Range) {
  const total = new Map<number, number>();
  for (const [day, times] of days) {
    if (!contains(range, day)) continue;
    for (const [subject, seconds] of times) total.set(subject, (total.get(subject) ?? 0) + seconds);
  }
  return [...total].sort(([a], [b]) => a - b);
}

export function calendarTasks(data: Data, day: Day, today: Day, live: number) {
  const items = [...taskOccurrences(data, day, today), ...studyProgress(data, day, live).goalTasks];
  return { done: items.filter((item) => item.done).length, total: items.length };
}

export function studyReport(data: Data, range: Range, live: number, subjectId?: number) {
  const totals = new Map(
    data.subjects
      .filter((s) => subjectId === undefined || s.id === subjectId)
      .map((subject) => [
        subject.id,
        { ...subject, studied: 0, planned: 0, attempted: new Set<number>(), completed: 0, days: new Set<Day>() },
      ]),
  );
  const timeByDay = new Map<Day, number>();

  for (let day = range.start; day < range.end; day = shift(day, 1)) {
    for (const goal of subjectGoals(data, day)) {
      const row = totals.get(goal.subject);
      if (row) row.planned += goal.minutes * 60;
    }
  }

  for (const session of data.sessions) {
    const row = totals.get(session.subject);
    if (!row || !contains(range, session.day)) continue;
    const studied = sessionTime(session, data.active, live);
    row.studied += studied;
    if (studied > 0) row.days.add(session.day);
    creditDay(timeByDay, session.day, studied);

    for (const attempt of sessionBreakdown(session, data.active, live).attempts) {
      if (attempt.seconds > 0) row.attempted.add(attempt.exercise);
    }
  }

  for (const exercise of data.exercises) {
    const row = totals.get(exercise.subject);
    if (row && exercise.done && contains(range, exercise.done)) row.completed += 1;
  }

  const subjects = [...totals.values()]
    .map(({ days, attempted, ...row }) => ({ ...row, attempted: attempted.size, daysStudied: days.size }))
    .sort((a, b) => b.studied - a.studied || a.name.localeCompare(b.name, 'pt-BR'));

  return {
    subjects,
    timeByDay,
    studied: sum(subjects.map((row) => row.studied)),
    planned: sum(subjects.map((row) => row.planned)),
    attempted: sum(subjects.map((row) => row.attempted)),
    completed: sum(subjects.map((row) => row.completed)),
    daysStudied: timeByDay.size,
  };
}

export type GoalPace = { planned: number; due: number; missing: number; today: number };

/** Meta do período, parte prevista até hoje e o que falta dela. A chave nula é a meta geral. */
export function goalPace(data: Data, range: Range, today: Day, live: number): Map<number | null, GoalPace> {
  const studied = new Map<string, number>();
  const total = new Map<number | null, number>();
  for (const session of data.sessions) {
    if (!contains(range, session.day)) continue;
    const seconds = sessionTime(session, data.active, live);
    for (const subject of [null, session.subject]) {
      const key = `${subject} ${session.day}`;
      studied.set(key, (studied.get(key) ?? 0) + seconds);
      total.set(subject, (total.get(subject) ?? 0) + seconds);
    }
  }
  const paces = new Map<number | null, GoalPace>();
  for (let day = range.start; day < range.end; day = shift(day, 1)) {
    for (const { subject, minutes } of [{ subject: null, minutes: dailyGoal(data, day) }, ...subjectGoals(data, day)]) {
      if (minutes <= 0) continue;
      const target = minutes * 60;
      const pace = paces.get(subject) ?? { planned: 0, due: 0, missing: -(total.get(subject) ?? 0), today: 0 };
      pace.planned += target;
      if (day <= today) {
        pace.due += target;
        // Uma meta marcada como cumprida não deixa pendência, mesmo com menos tempo registrado.
        const done = studied.get(`${subject} ${day}`) ?? 0;
        const required = goalMarked(data, day, subject) ? Math.min(target, done) : target;
        pace.missing += required;
        if (day === today) pace.today = Math.max(0, required - done);
      }
      paces.set(subject, pace);
    }
  }
  for (const pace of paces.values()) pace.missing = Math.max(0, pace.missing);
  return paces;
}

export function goalPaceStatus({ due, missing, today: left }: GoalPace, range: Range, today: Day) {
  if (range.end <= today) return missing ? 'missed' : 'met';
  if (!due) return 'planned';
  if (!missing) return 'on_track';
  return missing <= left ? 'today' : 'behind';
}

export function goalPaceLabel(pace: GoalPace, range: Range, today: Day) {
  const missing = duration(Math.ceil(pace.missing / 60) * 60);
  return {
    met: 'Cumprida',
    missed: `Faltaram ${missing}`,
    planned: 'Planejada',
    today: `Faltam ${missing} hoje`,
    behind: `Faltam ${missing} até hoje`,
    on_track: 'Em dia',
  }[goalPaceStatus(pace, range, today)];
}

export function subjectStudy(data: Data, range: Range, subjectId: number, live: number) {
  const days = new Map<Day, { id: number; other: number; attempts: Attempt[]; studied_on?: Day; lesson?: boolean }[]>();
  const secondsByExercise = new Map<number, number>();
  for (const session of data.sessions) {
    if (session.subject !== subjectId || !contains(range, session.day)) continue;
    const breakdown = sessionBreakdown(session, data.active, live);
    const entries = days.get(session.day) ?? [];
    entries.push({
      id: session.id,
      ...breakdown,
      ...(session.studied_on && { studied_on: session.studied_on }),
      ...(session.lesson && { lesson: true }),
    });
    days.set(session.day, entries);
    for (const attempt of breakdown.attempts) {
      secondsByExercise.set(attempt.exercise, (secondsByExercise.get(attempt.exercise) ?? 0) + attempt.seconds);
    }
  }
  const exercises = data.exercises
    .filter((e) => e.subject === subjectId)
    .flatMap((e) => {
      const seconds = secondsByExercise.get(e.id) ?? 0;
      const completed = e.done !== null && contains(range, e.done);
      return seconds > 0 || completed ? [{ ...e, seconds, completed }] : [];
    })
    .sort((a, b) => b.seconds - a.seconds || a.title.localeCompare(b.title, 'pt-BR'));
  return { exercises, days: [...days.entries()].sort(([a], [b]) => b.localeCompare(a)) };
}

export function firstOccurrence(day: Day, weekdays: number[]) {
  const weekday = asUTC(day).getUTCDay() || 7;
  return shift(day, Math.min(...weekdays.map((value) => (value - weekday + 7) % 7)));
}
