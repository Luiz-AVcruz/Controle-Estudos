import assert from 'node:assert/strict';
import test from 'node:test';
import { reviewMarkdown } from '../src/review-export.ts';

const empty = { subjects: [], goals: [], exercises: [], planned: [], tasks: [], sessions: [], active: null };

test('exports a daily review with persisted subject time, goals, sessions, exercises, tasks and notes', () => {
  const day = '2025-05-07';
  const data = {
    ...empty,
    subjects: [
      { id: 1, name: 'Matemática' },
      { id: 2, name: 'Programação' },
    ],
    daily_goal_defaults: [
      { day: '2025-05-01', minutes: 5 },
      { day: '2025-05-01', subject: 1, minutes: 30 },
    ],
    exercises: [
      { id: 10, subject: 1, title: 'Equações', done: '2025-05-06' },
      { id: 11, subject: 1, title: 'Frações', done: null },
      { id: 12, subject: 2, title: 'Outro exercício', done: null },
    ],
    planned: [{ day, exercise: 11 }],
    tasks: [
      { id: 1, day, title: 'Rever caderno', done: true },
      { id: 2, day, title: 'Resolver dúvidas', done: false },
      { id: 3, day: '2025-05-08', title: 'Amanhã', done: false },
    ],
    sessions: [
      {
        id: 1,
        day,
        subject: 1,
        attempts: [
          { exercise: 10, seconds: 120 },
          { exercise: 11, seconds: 30 },
        ],
        other: 60,
        note: 'Revisar a regra antes da próxima lista.',
      },
      { id: 2, day: '2025-05-06', subject: 2, attempts: [], other: 3600, note: 'Outro dia' },
    ],
    active: { session: 1, attempt: 0, started: 1 },
  };

  const markdown = reviewMarkdown(
    data,
    day,
    {
      note: 'Hoje entendi melhor as equações.\n\nAinda falta rever as raízes.',
      next_step: 'Refazer as questões difíceis.',
      audio: 'm4a',
    },
    '2025-05-08',
  );

  assert.match(markdown, /^# Revisão de estudo — 2025-05-07/m);
  assert.match(markdown, new RegExp(`\\*\\*Tempo estudado:\\*\\* 3\\u00a0min 30\\u00a0s`));
  assert.match(markdown, /\*\*Meta diária:\*\* Não cumprida/);
  assert.match(markdown, /faltaram 1\u00a0min 30\u00a0s/);
  assert.match(
    markdown,
    new RegExp(
      `Matemática.*3\\u00a0min 30\\u00a0s.*Meta de 30\\u00a0min.*Não cumprida.*faltaram 26\\u00a0min 30\\u00a0s`,
    ),
  );
  assert.ok(markdown.includes('Anotação: Revisar a regra antes da próxima lista.'));
  assert.match(markdown, new RegExp(`Equações.*Concluído em 2025-05-06.*estudado por 2\\u00a0min`));
  assert.match(markdown, new RegExp(`Frações.*Pendente.*estudado por 30\\u00a0s`));
  assert.match(markdown, /Rever caderno.*Concluído/);
  assert.match(markdown, /Resolver dúvidas.*Pendente/);
  assert.ok(markdown.includes('Hoje entendi melhor as equações.\n\nAinda falta rever as raízes.'));
  assert.ok(markdown.includes('Refazer as questões difíceis.'));
  assert.match(markdown, /\[Áudio da revisão\]\(\.\/horas-2025-05-07\.m4a\)/);
  assert.doesNotMatch(markdown, /Outro dia|Amanhã/);
});

test('omits empty sections and escapes user text so it stays literal Markdown text', () => {
  const data = {
    ...empty,
    subjects: [{ id: 1, name: '<script>alert(1)</script> # *matéria*' }],
    goals: [{ day: '2025-01-01', subject: 1, minutes: 15 }],
    tasks: [{ id: 1, day: '2025-01-01', title: 'linha 1\n# título injetado <img src=x>', done: false }],
  };

  const markdown = reviewMarkdown(data, '2025-01-01', { note: '', next_step: '  ', audio: null });

  assert.ok(markdown.includes('&lt;script&gt;alert(1)&lt;/script&gt; # \\*matéria\\*'));
  assert.ok(markdown.includes('linha 1 ↵ # título injetado &lt;img src=x&gt;'));
  assert.doesNotMatch(markdown, /<script|<img|^## (Sessões|Exercícios|Anotações|Próximo passo|Áudio)/m);
  assert.doesNotMatch(markdown, /\[Áudio da revisão\]/);
});

test('rejects invalid dates before using them in a heading or audio link', () => {
  assert.throws(() => reviewMarkdown(empty, '2025-02-30', { note: '', next_step: '', audio: 'mp3' }), {
    name: 'RangeError',
  });
});

test('exports daily target progress as completed and keeps a current day pending', () => {
  const day = '2025-05-07';
  const data = {
    ...empty,
    daily_goal_defaults: [{ day: '2025-05-01', minutes: 2 }],
    sessions: [{ id: 1, day, subject: 1, attempts: [], other: 150, note: '' }],
  };
  const review = { note: '', next_step: '', audio: null };

  const completed = reviewMarkdown(data, day, review, { today: '2025-05-08' });
  assert.match(completed, /\*\*Meta diária:\*\* Cumprida — 2\u00a0min 30\u00a0s de 2\u00a0min/);

  const pendingData = {
    ...data,
    sessions: [{ id: 1, day, subject: 1, attempts: [], other: 30, note: '' }],
  };
  const pending = reviewMarkdown(pendingData, day, review, { today: day });
  assert.match(pending, /\*\*Meta diária:\*\* Em andamento — 30\u00a0s de 2\u00a0min/);
});

test('a revisão distingue metas marcadas à mão do tempo registrado', () => {
  const day = '2026-12-13';
  const data = {
    ...empty,
    subjects: [{ id: 1, name: 'Piano' }],
    goals: [{ day, subject: 1, minutes: 20 }],
    daily_goal_overrides: [{ day, minutes: 30 }],
    goal_completions: [
      { day, subject: 1, minutes: 20 },
      { day, subject: null, minutes: 30 },
    ],
  };
  const text = reviewMarkdown(data, day, { note: '', next_step: '' }, { today: '2026-12-14' });
  assert.equal(text.match(/Cumprida manualmente/g)?.length, 2);
  assert.match(text, /Tempo estudado:\*\* 0\ss/);
  assert.doesNotMatch(text, /## Sessões|faltaram/);
});
