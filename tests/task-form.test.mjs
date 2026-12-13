import assert from 'node:assert/strict';
import test from 'node:test';
import { taskSubmission } from '../src/task-form.ts';

const create = { kind: 'task', day: '2026-12-12' };
function fields() {
  const form = new globalThis.FormData();
  form.set('title', 'Caminhar');
  form.set('destination', '12/12/2026');
  form.set('frequency', 'once');
  return form;
}
test('um afazer pontual leva o horário e o aviso somente quando definidos', () => {
  const form = fields();
  form.set('carry', '1');
  const task = { type: 'task', category: null, steps: [], title: 'Caminhar', day: create.day, carry: true };
  assert.deepEqual(taskSubmission(create, form), { ...task, timing: { time: null, notify: false } });
  form.set('time', '815');
  form.set('notify', 'on');
  assert.deepEqual(taskSubmission(create, form), { ...task, timing: { time: '08:15', notify: true } });
  form.set('time', '25:00');
  assert.equal(taskSubmission(create, form).field, 'time');
});
test('repetir em dias selecionados exige dias e descarta opções de pontuais', () => {
  const form = fields();
  form.set('carry', '1');
  form.set('frequency', 'weekly');
  assert.equal(taskSubmission(create, form).field, 'weekday');
  form.append('weekday', '1');
  form.append('weekday', '3');
  assert.deepEqual(taskSubmission(create, form), {
    type: 'add_routine',
    category: null,
    steps: [],
    title: 'Caminhar',
    start: create.day,
    weekdays: [1, 3],
    timing: { time: null, notify: false },
  });
  form.set('frequency', 'daily');
  assert.deepEqual(taskSubmission(create, form).weekdays, [1, 2, 3, 4, 5, 6, 7]);
  form.set('destination', '31/02/2026');
  assert.equal(taskSubmission(create, form).field, 'destination');
});
test('editar uma rotina não cria outra nem exige uma nova data', () => {
  const form = fields();
  form.delete('destination');
  const action = taskSubmission({ kind: 'edit_routine', task: { id: 3 } }, form);
  assert.deepEqual(action, {
    type: 'edit_routine',
    category: null,
    steps: [],
    id: 3,
    title: 'Caminhar',
    timing: { time: null, notify: false },
  });
});

test('envia categoria e etapas na ordem digitada, sem linhas vazias', () => {
  const form = fields();
  form.set('category', '3');
  form.set('steps', ' Manhã \n\n Depois do almoço\r\nNoite ');
  const result = taskSubmission(create, form);
  assert.equal(result.category, 3);
  assert.deepEqual(result.steps, ['Manhã', 'Depois do almoço', 'Noite']);
});
