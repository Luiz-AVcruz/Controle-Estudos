import assert from 'node:assert/strict';
import test from 'node:test';
import { withSection } from '../src/preference-fields.ts';

const preferences = {
  reminders: [{ id: 1, kind: 'study', time: '', weekdays: [1], enabled: true, urgent: false }],
  alarm_seconds: 30,
  autostart: false,
  tray: true,
  startup: 'window',
};

test('aplica somente os lembretes retornados e preserva os demais campos', () => {
  const source = { ...preferences, reminders: [{ ...preferences.reminders[0], time: '09:00' }], alarm_seconds: 60 };

  assert.deepEqual(withSection(preferences, source, 'reminders'), {
    ...preferences,
    reminders: source.reminders,
  });
});

test('aplica o alarme sem perder o rascunho inválido de lembrete', () => {
  const source = { ...preferences, reminders: [], alarm_seconds: 60 };

  assert.deepEqual(withSection(preferences, source, 'alarm'), {
    ...preferences,
    alarm_seconds: 60,
  });
});

test('aplica em conjunto inicialização automática, bandeja e abertura', () => {
  const source = { ...preferences, autostart: true, tray: false, startup: 'tray', alarm_seconds: 60 };

  assert.deepEqual(withSection(preferences, source, 'startup'), {
    ...preferences,
    autostart: true,
    tray: false,
    startup: 'tray',
  });
});
