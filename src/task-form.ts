import { firstOccurrence, MAX_DAY, parseDayLabel, parseTaskTime } from './study.ts';
import type { DailyTask, Day, TaskTiming } from './study.ts';

type TaskForm =
  { kind: 'task'; day: Day; fromReview?: string } | { kind: 'rename_task' | 'edit_routine'; task: DailyTask };

export type TaskEditor =
  | { kind: 'category' }
  | { kind: 'rename_category' | 'delete_category'; id: number; title: string }
  | TaskForm
  | {
      kind: 'move_task' | 'delete_task' | 'skip_routine' | 'end_routine';
      day: Day;
      id: number;
      title: string;
    };

export type OrganizationAction =
  | { type: 'category'; name: string }
  | { type: 'rename_category'; id: number; name: string }
  | { type: 'delete_category'; id: number }
  | { type: 'reorder_categories'; ids: number[] }
  | { type: 'reorder_tasks'; ids: number[]; id: number; category: number | null };
export type TaskToggle =
  | { type: 'toggle_task_step' | 'toggle_routine_step'; id: number; day: Day; index: number }
  | { type: 'toggle_task' | 'toggle_routine'; id: number; day: Day };
export type TaskSubmission = { title: string; timing: TaskTiming; category: number | null; steps: string[] } & (
  | { type: 'task'; day: Day; carry: boolean }
  | { type: 'add_routine'; start: Day; weekdays: number[] }
  | { type: 'rename_task'; id: number; carry: boolean }
  | { type: 'edit_routine'; id: number }
);

export function isTaskForm(kind: string | undefined) {
  return kind === 'task' || kind === 'rename_task' || kind === 'edit_routine';
}

export function taskSubmission(
  editor: TaskForm,
  values: FormData,
): TaskSubmission | { error: string; field: 'time' | 'destination' | 'weekday' } {
  const time = parseTaskTime(String(values.get('time') ?? ''));
  if (time === undefined) return { field: 'time', error: 'Use um horário de 00:00 a 23:59 ou deixe o campo vazio.' };
  const fields = {
    category: Number(values.get('category')) || null,
    steps: String(values.get('steps') ?? '')
      .split(/\r?\n/)
      .map((step) => step.trim())
      .filter(Boolean),
    title: String(values.get('title') ?? ''),
    timing: { time, notify: time !== null && values.has('notify') },
  };
  const carry = values.get('carry') === '1';
  if (editor.kind !== 'task') {
    return editor.kind === 'edit_routine'
      ? { ...fields, type: 'edit_routine', id: editor.task.id }
      : { ...fields, type: 'rename_task', id: editor.task.id, carry };
  }
  const day = parseDayLabel(String(values.get('destination') ?? ''));
  if (!day) return { field: 'destination', error: 'Informe uma data válida no formato DD/MM/AAAA.' };
  const frequency = values.get('frequency');
  if (frequency === 'once') return { ...fields, type: 'task', day, carry };
  const weekdays = frequency === 'daily' ? [1, 2, 3, 4, 5, 6, 7] : values.getAll('weekday').map(Number);
  if (!weekdays.length) return { field: 'weekday', error: 'Selecione pelo menos um dia da semana.' };
  if (firstOccurrence(day, weekdays) > MAX_DAY)
    return { field: 'destination', error: 'Escolha uma data inicial anterior.' };
  return { ...fields, type: 'add_routine', start: day, weekdays };
}
