import assert from 'node:assert/strict';
import test from 'node:test';
import { agendaLabel, lessonCandidates, lessonStatus, lessonTotals, pendingLessons } from '../src/lessons.ts';
import { duration } from '../src/study.ts';

const today = '2026-12-25';
const lesson = (id, day, state, teacher = 'ana') => ({
  id,
  teacher,
  name: 'Ana',
  day,
  original: day,
  state,
  extra: false,
  version: 1,
});
const session = (id, day, seconds, link) => ({
  id,
  day,
  subject: 1,
  attempts: [],
  other: seconds,
  ...(link && { lesson: { id: link, teacher: 'ana' } }),
});
const data = {
  subjects: [{ id: 1, name: 'Canto' }],
  sessions: [session(2, '2026-12-23', 3600, 'a'), session(3, '2026-12-23', 600), session(4, today, 60)],
  teachers: [{ teacher: 'ana', subject: 1, minutes: 60, since: '2026-12-20' }],
  active: { session: 4, attempt: null, started: 1 },
};

test('lembra aulas passadas sem confirmação ou sem o tempo no estudo', () => {
  const lessons = [
    lesson('muito-antiga', '2026-10-01', 'planned'),
    lesson('antes-do-vinculo', '2026-12-18', 'done'),
    lesson('sem-tempo', '2026-12-21', 'done'),
    lesson('sem-confirmacao', '2026-12-22', 'planned'),
    lesson('a', '2026-12-23', 'done'),
    lesson('perdida', '2026-12-24', 'missed'),
    lesson('hoje', today, 'planned'),
  ];
  assert.deepEqual(
    pendingLessons(data, lessons, today).map(({ id }) => id),
    ['sem-tempo', 'sem-confirmacao'],
  );
  assert.equal(lessonStatus(data, lessons[4], today), `Realizada · ${duration(3600)}`);
  assert.equal(lessonStatus(data, lessons[3], today), 'Sem confirmação');
  assert.equal(lessonStatus(data, lessons[6], today), 'Prevista');
  const [totals] = lessonTotals(data, lessons, today);
  assert.deepEqual(
    [totals.done, totals.missed, totals.unconfirmed, totals.planned, totals.seconds],
    [3, 1, 2, 1, 3600],
  );
});

test('oferece só sessões encerradas que ainda não são de outra aula', () => {
  assert.deepEqual(
    lessonCandidates(data, '2026-12-23', 1).map(({ id }) => id),
    [3],
  );
  assert.deepEqual(lessonCandidates(data, today, 1), []);
});

test('descreve os dias da agenda', () => {
  const agenda = { version: 1, since: '2026-12-01', weekdays: [2, 0], interval: 1, pauses: [] };
  assert.equal(agendaLabel(agenda, today), 'Segundas e quartas');
  assert.equal(
    agendaLabel({ ...agenda, weekdays: [5], interval: 2, since: '2027-01-02' }, today),
    'Sábados, a cada duas semanas, a partir de 02/01/2027',
  );
});
