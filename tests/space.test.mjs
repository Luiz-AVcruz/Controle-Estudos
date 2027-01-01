import assert from 'node:assert/strict';
import test from 'node:test';
import { reviewMarkdown } from '../src/review-export.ts';
import { speech } from '../src/space.ts';

const day = '2026-05-12';
const data = {
  subjects: [{ id: 1, name: 'Site' }],
  exercises: [{ id: 2, subject: 1, title: 'Ajustar formulário', done: day }],
  planned: [{ exercise: 2, day }],
  sessions: [{ id: 3, subject: 1, day, other: 600, attempts: [{ exercise: 2, seconds: 1200 }] }],
  goals: [{ day, subject: 1, minutes: 60 }],
  goal_completions: [],
  daily_goal_defaults: [],
  daily_goal_overrides: [],
  tasks: [],
  routines: [],
};

test('a revisão do Trabalho sai sem palavras do estudo', () => {
  const review = { note: '', next_step: '', audio: null };
  const text = reviewMarkdown(data, day, review, { today: day, t: speech.work });
  assert.match(text, /# Revisão de trabalho/);
  assert.match(text, /## Projetos e metas/);
  assert.match(text, /## Tarefas\n\n- \*\*Ajustar formulário\*\* — Concluída em/);
  assert.doesNotMatch(text, /mat[ée]ria|estud|exerc[ií]cio/i);
  assert.match(reviewMarkdown(data, day, review, { today: day }), /## Matérias e metas/);
});
