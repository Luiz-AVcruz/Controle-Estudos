import assert from 'node:assert/strict';
import test from 'node:test';
import {
  calendarActivity,
  subjectHue,
  subjectShares,
  subjectTimeByDay,
  calendarTasks,
  categoryOrder,
  categoryLayout,
  STUDY_GROUP,
  UNASSIGNED_GROUP,
  calendarWeeks,
  dailyGoal,
  dailyGoalLabel,
  dailyGoalStatus,
  dayGoalsStatus,
  defaultDailyGoal,
  dayStudy,
  firstOccurrence,
  goalPace,
  goalPaceLabel,
  parseDayLabel,
  parseTaskTime,
  periodBuckets,
  periodRange,
  previousRange,
  scheduledGoalWeek,
  sessionBreakdown,
  sessionTime,
  shiftMonth,
  studyDayAction,
  studyDateNote,
  studyProgress,
  studyReport,
  subjectStudy,
  tasksOn,
  moveId,
  taskOrder,
} from '../src/study.ts';

const empty = { subjects: [], goals: [], exercises: [], planned: [], tasks: [], sessions: [], active: null };

test('Brazilian date labels accept valid dates in range and reject invalid dates', () => {
  assert.equal(parseDayLabel('29/02/2024'), '2024-02-29');
  assert.equal(parseDayLabel(' 01/01/1900 '), '1900-01-01');
  assert.equal(parseDayLabel('31/12/9998'), '9998-12-31');

  for (const value of [
    '29/02/2023',
    '31/04/2025',
    '00/01/2025',
    '01/13/2025',
    '01/01/1899',
    '01/01/9999',
    '1/1/2025',
    '2025-01-01',
    '',
  ]) {
    assert.equal(parseDayLabel(value), undefined, value);
  }
});

test('the day plan shows only its date and counts active time once', () => {
  const day = '2025-02-10';
  const otherDay = '2025-02-11';
  const data = {
    ...empty,
    subjects: [
      { id: 1, name: 'Matemática' },
      { id: 2, name: 'Programação' },
    ],
    goals: [
      { day, subject: 1, minutes: 40 },
      { day, subject: 2, minutes: 25 },
      { day: otherDay, subject: 1, minutes: 90 },
    ],
    exercises: [
      { id: 11, subject: 1, title: 'Frações', done: null },
      { id: 12, subject: 1, title: 'Equações', done: null },
      { id: 13, subject: 2, title: 'Loops', done: null },
      { id: 14, subject: 2, title: 'Funções', done: null },
    ],
    planned: [
      { day, exercise: 11 },
      { day, exercise: 13 },
      { day: otherDay, exercise: 12 },
    ],
    tasks: [
      { id: 1, day, title: 'Revisar notas', done: false },
      { id: 2, day: otherDay, title: 'Ler capítulo', done: false },
    ],
    sessions: [
      {
        id: 21,
        day,
        subject: 1,
        attempts: [
          { exercise: 11, seconds: 600 },
          { exercise: 12, seconds: 0 },
        ],
        other: 120,
      },
      { id: 22, day, subject: 2, attempts: [{ exercise: 13, seconds: 900 }], other: 300 },
      { id: 23, day: otherDay, subject: 1, attempts: [{ exercise: 11, seconds: 3600 }], other: 0 },
    ],
    active: { session: 21, attempt: 0, started: 1 },
  };

  const result = dayStudy(data, day, 30);
  assert.deepEqual(
    result.sessions.map((session) => session.id),
    [21, 22],
  );
  assert.deepEqual(result.goals, data.goals.slice(0, 2));
  assert.deepEqual(
    result.exercises.map((exercise) => exercise.id),
    [11, 13],
  );
  assert.deepEqual(
    result.tasks.map((task) => task.id),
    [1],
  );
  assert.deepEqual(
    [...result.timeBySubject],
    [
      [1, 750],
      [2, 1200],
    ],
  );
  assert.deepEqual(
    [...result.timeByExercise],
    [
      [11, 630],
      [12, 0],
      [13, 900],
    ],
  );
  assert.equal(result.studyTime, 1950);
  assert.equal(result.dailyTarget, 0);
});

test('daily goals inherit the latest default and allow a zero-minute override', () => {
  const data = {
    ...empty,
    daily_goal_defaults: [
      { day: '2025-01-01', minutes: 30 },
      { day: '2025-01-10', minutes: 45 },
      { day: '2025-02-01', minutes: 60 },
    ],
    daily_goal_overrides: [
      { day: '2025-01-12', minutes: 0 },
      { day: '2025-01-13', minutes: 75 },
    ],
  };

  assert.equal(defaultDailyGoal(data, '2024-12-31'), 0);
  assert.equal(defaultDailyGoal(data, '2025-01-09'), 30);
  assert.equal(defaultDailyGoal(data, '2025-01-12'), 45);
  assert.equal(dailyGoal(data, '2025-01-12'), 0);
  assert.equal(dailyGoal(data, '2025-01-13'), 75);
  assert.equal(dailyGoal(data, '2025-01-14'), 45);
  assert.equal(dayStudy(data, '2025-01-14', 0).dailyTarget, 45 * 60);

  // Old saved data without the new optional fields keeps working.
  assert.equal(defaultDailyGoal(empty, '2025-01-14'), 0);
  assert.equal(dayStudy(empty, '2025-01-14', 0).dailyTarget, 0);
});

test('daily goals can be met early and only fail after the day ends', () => {
  const today = '2025-02-10';
  assert.equal(dailyGoalStatus(3600, 3600, '2025-02-09', today), 'met');
  assert.equal(dailyGoalStatus(3600, 3599, '2025-02-09', today), 'missed');
  assert.equal(dailyGoalStatus(3600, 3600, today, today), 'met');
  assert.equal(dailyGoalStatus(3600, 3599, today, today), 'pending');
  assert.equal(dailyGoalStatus(3600, 7200, '2025-02-11', today), 'met');
  assert.equal(dailyGoalStatus(3600, 3599, '2025-02-11', today), 'pending');
  assert.equal(dailyGoalLabel(3600, 0, '2025-02-11', today), 'Planejada');
  assert.equal(dailyGoalStatus(0, 0, today, today), null);
});

test('compensated and advanced sessions count only on their credited dates', () => {
  const studiedOn = '2025-02-12';
  const past = '2025-02-11';
  const future = '2025-02-13';
  const data = {
    ...empty,
    subjects: [{ id: 1, name: 'Música' }],
    exercises: [{ id: 2, subject: 1, title: 'Escalas', done: null }],
    sessions: [
      { id: 3, day: past, studied_on: studiedOn, subject: 1, attempts: [], other: 120 },
      { id: 4, day: future, studied_on: studiedOn, subject: 1, attempts: [{ exercise: 2, seconds: 30 }], other: 60 },
      { id: 5, day: studiedOn, subject: 1, attempts: [], other: 45 },
    ],
    active: { session: 4, attempt: 0 },
  };
  const range = periodRange(studiedOn, 'week');
  const expected = [
    [past, 120],
    [future, 105],
    [studiedOn, 45],
  ];
  const reports = studyReport(data, range, 15);
  assert.equal(reports.studied, 270);
  assert.deepEqual([...reports.timeByDay], expected);
  assert.deepEqual([...calendarActivity(data, range, 15).timeByDay], expected);
  assert.equal(dayStudy(data, future, 15).timeByExercise.get(2), 45);
  assert.equal(dayStudy(data, studiedOn, 15).studyTime, 45);
  const detail = subjectStudy(data, range, 1, 15);
  assert.equal(detail.days[0][1][0].studied_on, studiedOn);
  assert.equal(studyDayAction(past, studiedOn), 'Compensar');
  assert.equal(studyDayAction(future, studiedOn), 'Adiantar');
  assert.match(studyDateNote(past, studiedOn), /^Compensada/);
  assert.match(studyDateNote(future, studiedOn), /^Adiantada/);
});

test('subject goals use the default in effect on each date unless that subject has a day override', () => {
  const monday = '2025-02-10';
  const tuesday = '2025-02-11';
  const wednesday = '2025-02-12';
  const thursday = '2025-02-13';
  const data = {
    ...empty,
    subjects: [
      { id: 1, name: 'Música' },
      { id: 2, name: 'Programação' },
      { id: 3, name: 'Canto' },
    ],
    daily_goal_defaults: [
      { day: monday, minutes: 60 },
      { day: monday, subject: 1, minutes: 30 },
      { day: monday, subject: 2, minutes: 45 },
      { day: thursday, subject: 1, minutes: 25 },
    ],
    goals: [
      { day: tuesday, subject: 1, minutes: 0 },
      { day: wednesday, subject: 2, minutes: 50 },
    ],
  };
  assert.equal(defaultDailyGoal(data, tuesday, 1), 30);
  assert.equal(defaultDailyGoal(data, tuesday, 3), 0);
  assert.deepEqual(dayStudy(data, '2025-02-09', 0).goals, []);
  assert.deepEqual(dayStudy(data, tuesday, 0).goals, [{ day: tuesday, subject: 2, minutes: 45 }]);
  assert.equal(dayStudy(data, tuesday, 0).dailyTarget, 3600);
  assert.deepEqual(
    dayStudy(data, wednesday, 0).goals.map(({ minutes }) => minutes),
    [30, 50],
  );
  assert.deepEqual(
    dayStudy(data, thursday, 0).goals.map(({ minutes }) => minutes),
    [25, 45],
  );

  const range = periodRange(monday, 'week');
  const report = studyReport(data, range, 0);
  assert.equal(report.subjects.find(({ id }) => id === 1).planned, 160 * 60);
  assert.equal(report.subjects.find(({ id }) => id === 2).planned, 320 * 60);
  assert.deepEqual([...calendarActivity(data, range, 0).plannedDays], [wednesday]);
});

test('a temporary month overrides the weekly schedule until its end or removal', () => {
  const regularWeek = [30, 45, 30, 45, 30, 0, 0];
  const january = '2027-01-01';
  const temporaryWeek = [20, 20, 20, 20, 20, 0, 10];
  const data = {
    ...empty,
    subjects: [{ id: 1, name: 'Música' }],
    daily_goal_defaults: [
      { day: '2026-12-11', subject: 1, weekdays: regularWeek },
      { day: january, subject: 1, month: january, weekdays: temporaryWeek },
    ],
    goals: [{ day: '2027-01-05', subject: 1, minutes: 0 }],
  };
  assert.deepEqual(dayStudy(data, '2026-12-13', 0).goals, []);
  assert.equal(dayStudy(data, '2027-01-03', 0).goals[0].minutes, 10);
  assert.deepEqual(dayStudy(data, '2027-01-05', 0).goals, []);
  assert.equal(dayStudy(data, '2027-02-02', 0).goals[0].minutes, 45);
  assert.deepEqual(scheduledGoalWeek(data, '2027-01-03', 1, true), {
    weekdays: temporaryWeek,
    monthOverride: true,
  });

  const reset = {
    ...data,
    daily_goal_defaults: [...data.daily_goal_defaults, { day: '2027-01-04', subject: 1, month: january }],
  };
  assert.equal(dayStudy(reset, '2027-01-03', 0).goals[0].minutes, 10);
  assert.equal(dayStudy(reset, '2027-01-04', 0).goals[0].minutes, 30);
  assert.deepEqual(scheduledGoalWeek(reset, '2027-01-04', 1, true), {
    weekdays: regularWeek,
    monthOverride: false,
  });
  const report = studyReport(reset, periodRange('2027-01-04', 'week'), 0);
  assert.equal(report.planned, 135 * 60);
});

test('the calendar uses Monday rows and keeps leap days and year boundaries', () => {
  assert.equal(shiftMonth('2024-01-31', 1), '2024-02-29');
  assert.equal(shiftMonth('2025-03-31', -1), '2025-02-28');
  assert.equal(shiftMonth('2025-12-31', 1), '2026-01-31');

  const february = calendarWeeks('2024-02-12');
  assert.equal(february[0][0], '2024-01-29');
  assert.deepEqual(february.at(-1), [
    '2024-02-26',
    '2024-02-27',
    '2024-02-28',
    '2024-02-29',
    '2024-03-01',
    '2024-03-02',
    '2024-03-03',
  ]);
  assert.equal(calendarWeeks('2024-09-01').length, 6);
  assert.equal(calendarWeeks('2021-02-01').length, 4);
  assert.deepEqual(periodRange('2025-01-01', 'week'), { start: '2024-12-30', end: '2025-01-06' });
});

test('monthly chart weeks only contain days of the displayed month', () => {
  const month = periodRange('2025-01-16', 'month');
  assert.deepEqual(periodBuckets(month, 'month'), [
    { start: '2025-01-01', end: '2025-01-06' },
    { start: '2025-01-06', end: '2025-01-13' },
    { start: '2025-01-13', end: '2025-01-20' },
    { start: '2025-01-20', end: '2025-01-27' },
    { start: '2025-01-27', end: '2025-02-01' },
  ]);
  const week = periodRange('2025-01-01', 'week');
  const days = periodBuckets(week, 'week');
  assert.equal(days.length, 7);
  assert.deepEqual(days[0], { start: '2024-12-30', end: '2024-12-31' });
  assert.deepEqual(days.at(-1), { start: '2025-01-05', end: '2025-01-06' });
});

test('the calendar marks study plans and sums only the study done on each day', () => {
  const data = {
    ...empty,
    goals: [{ day: '2025-01-01', subject: 1, minutes: 45 }],
    planned: [{ day: '2025-01-02', exercise: 8 }],
    tasks: [{ day: '2025-01-03', id: 9, title: 'Ler anotações', done: true }],
    sessions: [
      { id: 2, day: '2025-01-02', subject: 1, attempts: [], other: 60 },
      { id: 3, day: '2025-01-02', subject: 1, attempts: [], other: 40 },
      { id: 4, day: '2025-01-04', subject: 1, attempts: [], other: 0 },
      { id: 5, day: '2025-02-01', subject: 1, attempts: [], other: 120 },
    ],
    active: { session: 3, attempt: null, started: 1 },
  };
  const { plannedDays, timeByDay } = calendarActivity(data, periodRange('2025-01-01', 'month'), 20);
  assert.deepEqual([...plannedDays], ['2025-01-01', '2025-01-02']);
  assert.deepEqual([...timeByDay], [['2025-01-02', 120]]);
});

test('calendar task counts include dated tasks, recurring tasks, and manually completed study goals', () => {
  const day = '2026-12-13';
  const data = {
    ...empty,
    subjects: [
      { id: 1, name: 'Piano' },
      { id: 2, name: 'Canto' },
    ],
    daily_goal_defaults: [
      { day, minutes: 30 },
      { day, subject: 1, minutes: 15 },
    ],
    goals: [{ day, subject: 2, minutes: 20 }],
    goal_completions: [{ day, subject: 2, minutes: 20 }],
    tasks: [
      { id: 1, day, title: 'Separar material', done: true },
      { id: 2, day, title: 'Revisar notas', done: false },
      { id: 3, day: '2026-12-14', title: 'Outra data', done: true },
    ],
    routines: [
      { id: 4, title: 'Alongar', start: day, weekdays: [7], done: [day], skipped: [] },
      { id: 5, title: 'Caminhar', start: day, weekdays: [1], done: [], skipped: [] },
    ],
    sessions: [{ id: 6, day, subject: 1, attempts: [], other: 800 }],
    active: { session: 6, attempt: null, started: 1 },
  };

  assert.deepEqual(calendarTasks(data, day, day, 100), { done: 4, total: 6 });
  assert.deepEqual(calendarTasks(data, '2026-12-14', day, 0), { done: 1, total: 4 });
});

test('tracking counts sessions, distinct exercises and days across week and month boundaries', () => {
  const programming = { id: 1, name: 'Programação' };
  const algebra = { id: 2, name: 'Álgebra' };
  const data = {
    ...empty,
    subjects: [programming, algebra],
    goals: [
      { day: '2024-12-29', subject: 2, minutes: 20 },
      { day: '2024-12-30', subject: 1, minutes: 45 },
      { day: '2025-01-01', subject: 1, minutes: 25 },
      { day: '2025-01-05', subject: 2, minutes: 30 },
      { day: '2025-01-06', subject: 2, minutes: 40 },
    ],
    exercises: [
      { id: 11, subject: 1, title: 'Rotas', done: '2025-01-03' },
      { id: 12, subject: 1, title: 'Testes', done: null },
      { id: 13, subject: 2, title: 'Sistemas', done: '2024-12-29' },
      { id: 14, subject: 1, title: 'Middleware', done: null },
      { id: 15, subject: 2, title: 'Vetores', done: '2025-01-04' },
    ],
    sessions: [
      { id: 21, day: '2024-12-29', subject: 2, attempts: [{ exercise: 13, seconds: 900 }], other: 0 },
      { id: 22, day: '2024-12-30', subject: 1, attempts: [{ exercise: 11, seconds: 120 }], other: 480 },
      {
        id: 23,
        day: '2024-12-31',
        subject: 1,
        attempts: [
          { exercise: 11, seconds: 180 },
          { exercise: 14, seconds: 0 },
        ],
        other: 0,
      },
      { id: 24, day: '2025-01-01', subject: 1, attempts: [], other: 3600 },
      { id: 25, day: '2025-01-01', subject: 1, attempts: [{ exercise: 11, seconds: 120 }], other: 0 },
      { id: 26, day: '2025-01-02', subject: 2, attempts: [], other: 1800 },
      { id: 27, day: '2025-01-05', subject: 1, attempts: [{ exercise: 12, seconds: 0 }], other: 300 },
      { id: 28, day: '2025-01-06', subject: 2, attempts: [], other: 480 },
    ],
    active: { session: 27, attempt: 0, started: 1 },
  };

  const week = periodRange('2025-01-01', 'week');
  const report = studyReport(data, week, 30);
  assert.deepEqual(report.subjects, [
    { ...programming, studied: 4830, planned: 4200, attempted: 2, completed: 1, daysStudied: 4 },
    { ...algebra, studied: 1800, planned: 1800, attempted: 0, completed: 1, daysStudied: 1 },
  ]);
  assert.equal(report.studied, 6630);
  assert.equal(report.planned, 6000);
  assert.equal(report.daysStudied, 5);
  assert.equal(report.attempted, 2);
  assert.equal(report.completed, 2);
  assert.equal(report.timeByDay.get('2025-01-01'), 3720);
  assert.equal(report.timeByDay.get('2025-01-05'), sessionTime(data.sessions[6], data.active, 30));

  const paused = studyReport(data, week, 0);
  assert.equal(paused.studied, 6600);
  assert.equal(paused.attempted, 1);
  const january = studyReport(data, periodRange('2025-01-01', 'month'), 30);
  assert.equal(january.studied, 6330);
  assert.equal(january.planned, 5700);
  assert.equal(january.attempted, 2);
  assert.equal(january.completed, 2);

  const filtered = studyReport(data, week, 30, programming.id);
  const detail = subjectStudy(data, week, programming.id, 30);
  assert.deepEqual(filtered.subjects, [report.subjects[0]]);
  assert.equal(filtered.timeByDay.has('2025-01-02'), false);
  assert.deepEqual(
    detail.days.map(([day]) => day),
    ['2025-01-05', '2025-01-01', '2024-12-31', '2024-12-30'],
  );
  assert.deepEqual(
    detail.exercises.map((e) => [e.id, e.seconds, e.completed]),
    [
      [11, 420, true],
      [12, 30, false],
    ],
  );
  const sessionParts = detail.days.flatMap(([, sessions]) => sessions);
  assert.equal(
    sessionParts.reduce((n, s) => n + s.other + s.attempts.reduce((a, e) => a + e.seconds, 0), 0),
    filtered.studied,
  );
  assert.equal(sessionBreakdown(data.sessions[6], { ...data.active, attempt: null }, 30).other, 330);
  assert.deepEqual(subjectStudy(data, periodRange('2026-02-01', 'week'), programming.id, 0), {
    exercises: [],
    days: [],
  });
});

test('subjects remain selectable when a period has no study', () => {
  const data = { ...empty, subjects: [{ id: 1, name: 'Programação' }] };
  const report = studyReport(data, periodRange('2025-02-01', 'month'), 0);
  assert.deepEqual(report, {
    subjects: [{ ...data.subjects[0], studied: 0, planned: 0, attempted: 0, completed: 0, daysStudied: 0 }],
    timeByDay: new Map(),
    studied: 0,
    planned: 0,
    attempted: 0,
    completed: 0,
    daysStudied: 0,
  });
});

test('afazeres recorrentes respeitam os dias escolhidos, exceções e encerramento sem marcar estudo planejado', () => {
  const data = {
    ...empty,
    tasks: [{ id: 1, day: '2026-12-14', title: 'Comprar pão', done: false }],
    routines: [
      {
        id: 2,
        title: 'Regar plantas',
        start: '2026-12-12',
        weekdays: [1, 3],
        done: ['2026-12-14'],
        skipped: ['2026-12-16'],
        until: '2026-12-21',
      },
    ],
  };
  const first = firstOccurrence('2026-12-12', [1, 3]);
  assert.equal(first, '2026-12-14');
  const day = dayStudy(data, first, 0);
  assert.deepEqual(
    day.tasks.map((t) => t.done),
    [false, true],
  );
  assert.equal(day.studyTime, 0);
  assert.equal(dayStudy(data, '2026-12-21', 0).tasks[0].done, false);
  const { plannedDays } = calendarActivity(data, { start: '2026-12-01', end: '2027-01-01' }, 0);
  assert.deepEqual([...plannedDays], []);
  assert.deepEqual(calendarTasks(data, first, '2026-12-13', 0), { done: 1, total: 2 });
  assert.deepEqual(calendarTasks(data, '2026-12-16', '2026-12-13', 0), { done: 0, total: 0 });
});

test('pontual fica no dia original ou acompanha os dias até a conclusão', () => {
  const day = '2026-12-11',
    today = '2026-12-13';
  const once = { id: 1, title: 'Comprar leite', day, done: false };
  const carry = { ...once, id: 2, carry: true, timing: { time: '08:00', notify: true } };
  const data = { ...empty, tasks: [once, carry] };
  assert.deepEqual(
    tasksOn(data, day, today).map((t) => t.id),
    [2, 1],
  );
  assert.deepEqual(tasksOn(data, today, today), [carry]);
  assert.deepEqual(tasksOn(data, '2026-12-14', today), []);
  const closed = { ...empty, tasks: [once, { ...carry, done: true, completed_on: '2026-12-12' }] };
  assert.equal(tasksOn(closed, day, today)[0].done, false);
  assert.equal(tasksOn(closed, '2026-12-12', today)[0].done, true);
  assert.deepEqual(tasksOn(closed, today, today), []);
});

test('horário do afazer aceita digitação com ou sem dois-pontos e distingue vazio de inválido', () => {
  assert.equal(parseTaskTime(''), null);
  assert.equal(parseTaskTime('0000'), '00:00');
  assert.equal(parseTaskTime('905'), '09:05');
  assert.equal(parseTaskTime('9:05'), '09:05');
  assert.equal(parseTaskTime('23:59'), '23:59');
  for (const bad of ['9', '9:5', '12:', '12:60', '24:00', '12345', '9a45']) assert.equal(parseTaskTime(bad), undefined);
});

test('ordenação manual conserva tarefas de outras datas e inclui as recorrentes', () => {
  const day = '2026-12-12';
  const single = { id: 1, title: 'Consulta', day, done: false, timing: { time: '11:00' } };
  const data = {
    ...empty,
    tasks: [single, { ...single, id: 2, day: '2026-12-15' }],
    routines: [
      {
        id: 3,
        start: day,
        title: 'Escovar',
        weekdays: [6, 7],
        done: [],
        skipped: [],
        timing: { time: '07:30' },
        category: 4,
        steps: ['Manhã', 'Noite'],
        checked: { [day]: [0] },
      },
    ],
  };
  const order = taskOrder(data);
  assert.deepEqual(order, [3, 1, 2]);
  data.task_order = moveId(order, 1, 3, false);
  assert.deepEqual(data.task_order, [1, 3, 2]);
  assert.deepEqual(
    tasksOn(data, day).map((t) => t.id),
    [1, 3],
  );
  assert.deepEqual(tasksOn(data, day)[1].checked[day], [0]);
  assert.deepEqual(moveId(data.task_order, 1, 2, true), [3, 2, 1]);
});

test('afazeres de estudo acompanham o tempo ao vivo, a data creditada e a conclusão manual', () => {
  const day = '2026-12-13';
  const data = {
    ...empty,
    subjects: [
      { id: 1, name: 'Piano' },
      { id: 2, name: 'Canto' },
    ],
    daily_goal_defaults: [
      { day, minutes: 30 },
      { day, subject: 1, minutes: 15 },
    ],
    goals: [{ day, subject: 2, minutes: 20 }],
    goal_completions: [{ day, subject: 2, minutes: 20 }],
    sessions: [{ id: 3, day, studied_on: '2026-12-14', subject: 1, other: 880, attempts: [] }],
    active: { session: 3, attempt: null, started: 1 },
  };
  const before = dayStudy(data, day, 19);
  assert.deepEqual(
    before.goalTasks.map((g) => [g.title, g.done]),
    [
      ['Meta do dia', false],
      ['Piano', false],
      ['Canto', true],
    ],
  );
  assert.equal(before.studyTime, 899);
  assert.equal(before.tasks.length, 0);
  assert.equal(dayStudy(data, day, 20).goalTasks[1].done, true);
  assert.equal(dayStudy(data, day, 920).goalTasks[0].done, true);
  assert.deepEqual(
    dayStudy(data, '2026-12-14', 920).goalTasks.map((g) => g.done),
    [false, false],
  );
  assert.equal(dayStudy({ ...data, goal_completions: [] }, day, 0).goalTasks[2].done, false);
  assert.equal(dayStudy({ ...data, daily_goal_overrides: [{ day, minutes: 0 }] }, day, 0).goalTasks.length, 2);
});

test('mover categorias respeita a posição das metas em dias sem estudo', () => {
  const data = { categories: [{ id: 4 }, { id: 7 }] };
  const initial = categoryOrder(data);
  assert.deepEqual(initial, [STUDY_GROUP, 4, 7, UNASSIGNED_GROUP]);
  const moved = moveId(initial, STUDY_GROUP, 4, true);
  const layout = categoryLayout(data, moved);
  assert.deepEqual(layout, { ids: [4, 7], slots: [1, 3] });
  const saved = { ...data, category_slots: layout.slots };
  assert.deepEqual(categoryOrder(saved), moved);
  const hidden = categoryLayout(saved, [UNASSIGNED_GROUP, 7, 4]);
  assert.deepEqual(hidden, { ids: [7, 4], slots: [1, 0] });
});

test('period comparison uses the same stretch of the previous period', () => {
  const week = periodRange('2026-12-25', 'week');
  assert.deepEqual(previousRange(week, 'week', '2026-12-25'), { start: '2026-12-14', end: '2026-12-19' });
  assert.deepEqual(previousRange(week, 'week', '2027-01-10'), { start: '2026-12-14', end: '2026-12-21' });
  assert.equal(previousRange(week, 'week', '2026-12-20'), undefined);
  const march = periodRange('2026-03-10', 'month');
  assert.deepEqual(previousRange(march, 'month', '2026-03-10'), { start: '2026-02-01', end: '2026-02-11' });
  assert.deepEqual(previousRange(march, 'month', '2026-03-31'), { start: '2026-02-01', end: '2026-03-01' });
});

test('goal pace counts only what was planned until today and respects manual completion', () => {
  const [monday, tuesday, wednesday] = ['2026-12-21', '2026-12-22', '2026-12-23'];
  const data = {
    ...empty,
    subjects: [
      { id: 1, name: 'Canto' },
      { id: 2, name: 'Programação' },
    ],
    daily_goal_defaults: [{ day: monday, subject: 1, minutes: 30 }],
    goal_completions: [{ day: tuesday, subject: 1, minutes: 30 }],
    sessions: [
      { id: 3, day: monday, subject: 1, attempts: [], other: 1800 },
      { id: 4, day: tuesday, subject: 1, attempts: [], other: 600 },
      { id: 5, day: tuesday, subject: 2, attempts: [], other: 7200 },
    ],
  };
  const range = periodRange(monday, 'week');
  const at = (today, live = 0) => goalPace(data, range, today, live).get(1);
  assert.deepEqual(at(tuesday), { planned: 12600, due: 3600, missing: 0, today: 0 });
  assert.equal(goalPaceLabel(at(tuesday), range, tuesday), 'Em dia');
  assert.deepEqual(at(wednesday), { planned: 12600, due: 5400, missing: 1800, today: 1800 });
  assert.match(goalPaceLabel(at(wednesday), range, wednesday), /^Faltam 30.min hoje$/);
  assert.match(goalPaceLabel(at('2026-12-24'), range, '2026-12-24'), /^Faltam 1.h até hoje$/);
  assert.match(goalPaceLabel(at('2026-12-28'), range, '2026-12-28'), /^Faltaram 2.h 30.min$/);
  assert.equal(goalPaceLabel(at('2026-12-20'), range, '2026-12-20'), 'Planejada');
  assert.equal(goalPace(data, range, wednesday, 0).has(null), false);

  data.active = { session: 4, attempt: null, started: 1 };
  assert.equal(at(wednesday, 600).missing, 1800);
  data.daily_goal_defaults.push({ day: monday, minutes: 60 });
  assert.deepEqual(goalPace(data, range, tuesday, 0).get(null), { planned: 25200, due: 7200, missing: 0, today: 0 });
});

test('the day status combines the general goal with the subject goals', () => {
  const day = '2026-12-22';
  const data = {
    ...empty,
    subjects: [
      { id: 1, name: 'Canto' },
      { id: 2, name: 'Programação' },
    ],
    goals: [
      { day, subject: 1, minutes: 30 },
      { day, subject: 2, minutes: 20 },
    ],
    sessions: [{ id: 3, day, subject: 1, attempts: [], other: 1800 }],
  };
  const status = (today) => dayGoalsStatus(studyProgress(data, day, 0).goalTasks, day, today);
  assert.equal(status('2026-12-23'), 'partial');
  assert.equal(status(day), 'pending');
  data.goal_completions = [{ day, subject: 2, minutes: 20 }];
  assert.equal(status(day), 'met');
  data.daily_goal_overrides = [{ day, minutes: 60 }];
  assert.equal(status('2026-12-23'), 'partial');
  data.sessions = [];
  data.goal_completions = [];
  assert.equal(status('2026-12-23'), 'missed');
  assert.equal(dayGoalsStatus([], day, day), null);
});

test('mantém a cor da matéria ao reordenar e divide o tempo do dia entre elas', () => {
  const subjects = [
    { id: 7, name: 'Canto' },
    { id: 2, name: 'Física', archived: true },
    { id: 4, name: 'Inglês' },
  ];
  const session = (id, subject, day, other) => ({ id, subject, day, other, attempts: [] });
  const data = {
    subjects,
    sessions: [
      session(1, 7, '2025-01-06', 60),
      session(2, 2, '2025-01-06', 30),
      session(3, 7, '2025-01-07', 40),
      session(4, 4, '2025-01-08', 0),
      session(5, 4, '2025-01-13', 90),
    ],
    active: { session: 3 },
  };
  const hues = (value) => [2, 4, 7].map((id) => subjectHue(value, id));
  assert.deepEqual(hues(data), [1, 2, 3]);
  assert.deepEqual(hues({ ...data, subjects: [...subjects].reverse() }), [1, 2, 3]);
  assert.equal(subjectHue(data, 99), undefined);

  const week = { start: '2025-01-06', end: '2025-01-13' };
  const days = subjectTimeByDay(data, week, 5);
  assert.deepEqual([...days.keys()], ['2025-01-06', '2025-01-07']);
  assert.deepEqual(subjectShares(days, week), [
    [2, 30],
    [7, 105],
  ]);
  assert.deepEqual(subjectShares(subjectTimeByDay(data, week, 5, 7), week), [[7, 105]]);
});
