import { StrictMode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { ItemActions, PlannedItems } from './planned-items';
import { Settings, readPreference, readTheme } from './settings';
import { Calendar, Tracking } from './period-views';
import { HistoryExercises, HistorySessions } from './history';
import type { HistoryEditor } from './history';
import { DayReviewDialog } from './day-review';
import { GoalFields } from './goal-fields';
import type { GoalScope } from './goal-fields';
import { StudySubjects } from './study-subjects';
import type { DayReview } from './review-export';
import {
  MAX_DAY,
  MIN_DAY,
  clampDay,
  dailyGoalLabel,
  dailyGoalStatus,
  dayLabel,
  dayStudy,
  duration,
  fullDayLabel,
  firstOccurrence,
  localToday,
  parseDayLabel,
  parseTaskTime,
  scheduledGoalWeek,
  sessionTime,
  shift,
  startOfMonth,
  studyDayAction,
} from './study';
import type { Data, Day, Session, Subject, DailyTask, TaskTiming } from './study';
import './style.css';
import './themes.css';
import { TaskWeek, TaskFields, TaskContent, TaskRows } from './tasks';

const appIcon = new URL('../src-tauri/icons/icon.png?no-inline', import.meta.url).href;

type View = 'plan' | 'tasks' | 'calendar' | 'history' | 'tracking' | 'settings';
type Editor =
  | { kind: 'goal'; subject?: Subject; day: Day; scope: GoalScope }
  | { kind: 'subject' | 'exercise' | 'reuse'; day: Day }
  | { kind: 'skip_routine' | 'end_routine'; day: Day; id: number; title: string }
  | { kind: 'task'; day: Day; fromReview?: string }
  | { kind: 'delete_task' | 'delete_exercise'; day: Day; id: number; title: string }
  | { kind: 'rename_task' | 'edit_routine'; task: DailyTask }
  | { kind: 'rename_exercise' | 'move_exercise' | 'move_task'; id: number; day: Day; title: string }
  | { kind: 'confirm_study_day'; subject: number; day: Day }
  | { kind: 'start'; subject: number; day?: Day }
  | { kind: 'switch_subject'; subject: number }
  | { kind: 'finish_note'; session: Session; nextSubject?: number }
  | HistoryEditor;
type Snapshot = { data: Data; interrupted: boolean; elapsed: number; today: Day; review_days: Day[] };
type Action =
  | { type: 'subject'; name: string }
  | { type: 'goal'; day: Day; subject: number; minutes: number | null }
  | { type: 'daily_goal_override'; day: Day; minutes: number | null }
  | { type: 'goal_schedule'; subject?: number; month?: Day; weekdays: number[] | null }
  | { type: 'move_subject'; id: number; before: number | null }
  | { type: 'add_routine'; timing: TaskTiming; title: string; start: Day; weekdays: number[] }
  | { type: 'toggle_routine' | 'skip_routine' | 'end_routine'; day: Day; id: number }
  | { type: 'task'; timing: TaskTiming; carry: boolean; day: Day; title: string }
  | { type: 'toggle_task'; day: Day; id: number }
  | { type: 'delete_task'; id: number }
  | { type: 'exercise'; day: Day; subject: number; title: string }
  | { type: 'plan_exercise' | 'toggle_exercise' | 'unplan_exercise' | 'delete_exercise'; day: Day; id: number }
  | { type: 'rename_task' | 'edit_routine'; id: number; title: string; timing: TaskTiming; carry?: boolean }
  | { type: 'rename_exercise'; id: number; title: string }
  | { type: 'move_exercise' | 'move_task'; id: number; day: Day; destination: Day }
  | { type: 'start'; subject: number; initial_seconds?: number; day?: Day }
  | { type: 'delete_session'; id: number }
  | { type: 'save_session_note'; id: number; note: string; next_subject?: number }
  | { type: 'select'; exercise: number | null }
  | { type: 'pause' | 'resume' | 'finish' }
  | { type: 'recover'; seconds: number }
  | { type: 'manual'; day: Day; subject: number; seconds: number }
  | { type: 'correction'; id: number; attempt: number | null; seconds: number };

declare global {
  interface Window {
    __TAURI__?: {
      core: { invoke<T>(command: string, args?: Record<string, unknown> | ArrayBuffer): Promise<T> };
      event: { listen<T>(event: string, listener: (event: { payload: T }) => void): Promise<() => void> };
    };
  }
}

const get = (form: HTMLFormElement, key: string) => String(new FormData(form).get(key) ?? '');
const goalAdjustment = (day: Day, minutes: number | null, subject?: number): Action =>
  subject === undefined ? { type: 'daily_goal_override', day, minutes } : { type: 'goal', day, subject, minutes };
const clock = (seconds: number) =>
  [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map((value) => String(value).padStart(2, '0'))
    .join(':');

function Form({
  children,
  submit,
  reset = false,
  className = 'inline',
}: {
  children: ReactNode;
  submit: (form: HTMLFormElement) => Promise<boolean>;
  reset?: boolean;
  className?: string;
}) {
  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    if ((await submit(form)) && reset) form.reset();
  }
  return (
    <form onSubmit={onSubmit} className={className}>
      {children}
    </form>
  );
}

function Subjects({ subjects }: { subjects: Subject[] }) {
  return (
    <select name="subject" aria-label="Matéria" required defaultValue="" disabled={!subjects.length}>
      <option value="" disabled>
        Selecionar matéria
      </option>
      {subjects.map((s) => (
        <option key={s.id} value={s.id}>
          {s.name}
        </option>
      ))}
    </select>
  );
}

function App() {
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [day, setDay] = useState<Day>();
  const [view, setView] = useState<View>('plan');
  const [historyMode, setHistoryMode] = useState<'sessions' | 'exercises'>('sessions');
  const [calendarDestination, setCalendarDestination] = useState<'plan' | 'tasks' | 'history'>('plan');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [theme, setTheme] = useState(readTheme);
  const [showTasks, setShowTasks] = useState(() => readPreference('horas.show-tasks') !== 'false');
  const [debug, setDebug] = useState(() => readPreference('horas.debug') === 'true');
  const [highlightShiftedStudy, setHighlightShiftedStudy] = useState(
    () => readPreference('horas.highlight-shifted-study') !== 'false',
  );
  const [editor, setEditor] = useState<Editor>();
  const [review, setReview] = useState<{ day: Day; initial: DayReview; opener: HTMLButtonElement }>();
  const [alreadyStudying, setAlreadyStudying] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);
  const at = useRef(0);
  const locked = useRef(false);
  const dayHeading = useRef<HTMLHeadingElement>(null);
  const timerHeading = useRef<HTMLHeadingElement>(null);
  const exerciseHeading = useRef<HTMLHeadingElement>(null);
  const taskFocus = useRef<HTMLElement>(null);
  const taskHeading = useRef<HTMLHeadingElement>(null);
  const sessionsHeading = useRef<HTMLHeadingElement>(null);
  const focusDay = useRef(false);
  const tauri = window.__TAURI__;

  function receive(value: Snapshot) {
    at.current = performance.now();
    setTick(0);
    setSnapshot(value);
  }

  useEffect(() => {
    if (!tauri) {
      setError('Abra o Horas no aplicativo desktop.');
      return;
    }
    let mounted = true;
    tauri.core
      .invoke<Snapshot>('snapshot')
      .then((value) => {
        if (mounted) receive(value);
      })
      .catch((error) => {
        if (mounted) setError(String(error));
      });
    const listener = tauri.event.listen<string>('close-error', (event) => setError(event.payload));
    return () => {
      mounted = false;
      void listener.then((remove) => remove()).catch(() => {});
    };
  }, [tauri]);

  useEffect(() => {
    const interval = window.setInterval(() => setTick(Math.floor((performance.now() - at.current) / 1000)), 200);
    return () => window.clearInterval(interval);
  }, []);

  useLayoutEffect(() => {
    if (!busy && taskFocus.current) {
      const target = taskFocus.current;
      taskFocus.current = null;
      if (document.activeElement === document.body && target.isConnected) target.focus();
    }
  }, [busy]);

  useLayoutEffect(() => {
    if ((view === 'plan' || view === 'tasks' || view === 'history') && focusDay.current) {
      focusDay.current = false;
      dayHeading.current?.focus();
    }
  }, [view]);

  useLayoutEffect(() => {
    const system = window.matchMedia('(prefers-color-scheme: dark)');
    const applyTheme = () => {
      document.documentElement.dataset.theme = theme === 'system' ? (system.matches ? 'dark' : 'light') : theme;
    };
    applyTheme();
    if (theme === 'system') {
      system.addEventListener('change', applyTheme);
      return () => system.removeEventListener('change', applyTheme);
    }
  }, [theme]);

  useEffect(() => {
    try {
      localStorage.setItem('horas.show-tasks', String(showTasks));
      localStorage.setItem('horas.theme', theme);
      localStorage.setItem('horas.debug', String(debug));
      localStorage.setItem('horas.highlight-shifted-study', String(highlightShiftedStudy));
    } catch {
      /* As escolhas continuam válidas para a janela aberta. */
    }
  }, [theme, showTasks, debug, highlightShiftedStudy]);

  useLayoutEffect(() => {
    const element = dialog.current;
    if (editor && element && !element.open) {
      element.showModal();
      if (editor.kind === 'task' || editor.kind === 'rename_task' || editor.kind === 'edit_routine')
        element.querySelector<HTMLInputElement>('[name="title"]')?.focus();
      if (editor.kind === 'goal')
        element.querySelector<HTMLInputElement>('[name="minutes"]:enabled, [name="goal-weekday"]:enabled')?.focus();
    }
    if (editor?.kind === 'finish_note') element?.querySelector('textarea')?.focus();
    if (editor?.kind === 'start') element?.querySelector<HTMLInputElement>('[name="minutes"]')?.focus();
  }, [editor]);

  function openDate(date: Day, destination: 'plan' | 'tasks' | 'history') {
    focusDay.current = true;
    setDay(date);
    if (destination === 'history') setHistoryMode('sessions');
    setView(destination);
  }

  function openCalendar(destination: 'plan' | 'tasks' | 'history') {
    setCalendarDestination(destination);
    setView('calendar');
  }

  function openEditor(value: Editor) {
    setError('');
    setEditor(value);
  }

  async function run(operation: () => Promise<void>) {
    if (locked.current) return false;
    locked.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await operation();
      return true;
    } catch (error) {
      setError(String(error));
      return false;
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  const act = (action: Action) => run(async () => receive(await tauri!.core.invoke<Snapshot>('apply', { action })));

  function openReview(day: Day, opener: HTMLButtonElement) {
    void run(async () => {
      const initial = await tauri!.core.invoke<DayReview>('open_review', { day });
      setReview({ day, initial, opener });
    });
  }

  function updateReviewDay(day: Day, hasReview: boolean) {
    setSnapshot((current) => {
      if (!current) return current;
      const days = new Set(current.review_days);
      if (hasReview) days.add(day);
      else days.delete(day);
      return { ...current, review_days: [...days].sort() };
    });
  }

  if (!snapshot)
    return (
      <main className="shell">
        <h1>Horas</h1>
        <p role={error ? 'alert' : 'status'}>{error || 'Abrindo o Horas…'}</p>
      </main>
    );

  const { data, interrupted } = snapshot;
  const reviewDays = snapshot.review_days;
  const today = localToday();
  const selected = day ?? today;
  const active = data.active;
  const current = data.sessions.find((s) => s.id === active?.session);
  const idlePlan = !current;
  const running = active?.started != null && !interrupted;
  const live = running ? snapshot.elapsed + tick : 0;
  const currentAttempt = active?.attempt != null ? current?.attempts[active.attempt] : undefined;
  const subjectName = (id: number) => data.subjects.find((s) => s.id === id)?.name ?? '';
  const {
    sessions: daySessions,
    exercises: dayExercises,
    goals,
    tasks,
    studyTime,
    dailyTarget,
    timeBySubject,
    timeByExercise,
  } = dayStudy(data, selected, live);
  const goalOutcome = dailyGoalStatus(dailyTarget, studyTime, selected, today);
  const subjectGoalsMet = goals.filter(
    ({ subject, minutes }) => dailyGoalStatus(minutes * 60, timeBySubject.get(subject) ?? 0, selected, today) === 'met',
  ).length;
  const total = (s: Session) => sessionTime(s, data.active, live);
  const elapsed = current ? total(current) : 0;
  const periodProps = { data, selected, today, live, highlightShiftedStudy };
  const timerState = current
    ? interrupted
      ? 'Sessão interrompida'
      : running
        ? 'Em andamento'
        : 'Em pausa'
    : 'Sem sessão';
  const reusable = data.exercises.filter((e) => !dayExercises.includes(e));
  const deleting =
    editor?.kind === 'delete_task' || editor?.kind === 'delete_exercise' || editor?.kind === 'delete_session';

  async function startSession(subject: number, initialSeconds: number, day?: Day) {
    if (!(await act({ type: 'start', subject, initial_seconds: initialSeconds, day }))) return false;
    dialog.current?.close();
    setAlreadyStudying(false);
    setDay(day === localToday() ? undefined : day);
    timerHeading.current?.focus();
    return true;
  }

  async function prepareStart(subject: number, day?: Day) {
    if (alreadyStudying) {
      openEditor({ kind: 'start', subject, day });
      return false;
    }
    return startSession(subject, 0, day);
  }

  function requestStart(subject: number, opener: HTMLButtonElement) {
    opener.focus();
    if (selected !== today) {
      openEditor({ kind: 'confirm_study_day', subject, day: selected });
    } else {
      void prepareStart(subject);
    }
  }

  async function completeSession(nextSubject?: number) {
    if (!current) return false;
    return run(async () => {
      const value = await tauri!.core.invoke<Snapshot>('apply', { action: { type: 'finish' } });
      receive(value);
      const session = value.data.sessions.find((item) => item.id === current.id);
      if (!session) throw new Error('Sessão finalizada indisponível.');
      setEditor({ kind: 'finish_note', session, nextSubject });
    });
  }

  async function skipFinishNote() {
    if (editor?.kind !== 'finish_note') return;
    if (
      editor.nextSubject !== undefined &&
      !(await act({
        type: 'save_session_note',
        id: editor.session.id,
        note: '',
        next_subject: editor.nextSubject,
      }))
    )
      return;
    dialog.current?.close();
  }

  async function saveEditor(form: HTMLFormElement) {
    if (!editor) return false;
    const title = get(form, 'title');
    const time = parseTaskTime(get(form, 'time'));
    if (time === undefined) {
      setError('Use um horário de 00:00 a 23:59 ou deixe o campo vazio.');
      form.querySelector<HTMLInputElement>('[name="time"]')?.focus();
      return false;
    }
    const timing = { time, notify: get(form, 'notify') === 'on' };
    const carry = get(form, 'carry') === '1';
    let action: Action;
    switch (editor.kind) {
      case 'confirm_study_day':
        return prepareStart(editor.subject, editor.day);
      case 'switch_subject':
        return completeSession(Number(get(form, 'subject')));
      case 'finish_note':
      case 'session_note':
        action = {
          type: 'save_session_note',
          id: editor.session.id,
          note: get(form, 'note'),
          next_subject: editor.kind === 'finish_note' ? editor.nextSubject : undefined,
        };
        break;
      case 'goal': {
        const values = new FormData(form);
        const scope = values.get('goal-scope');
        const minutes = Number(values.get('minutes'));
        const subject = editor.subject?.id;
        const month = scope === 'month' ? `${values.get('goal-year')}-${values.get('goal-month')}-01` : undefined;
        if (month && (!/^\d{4}-\d{2}-01$/.test(month) || month < startOfMonth(today) || month > MAX_DAY)) {
          setError('Escolha o mês atual ou um mês futuro.');
          return false;
        }
        const weekdays = values.getAll('goal-weekday').map(Number);
        action =
          scope === 'day'
            ? goalAdjustment(editor.day, minutes, subject)
            : {
                type: 'goal_schedule',
                subject,
                month,
                weekdays: weekdays.length ? weekdays : Array<number>(7).fill(minutes),
              };
        break;
      }
      case 'subject':
        action = { type: 'subject', name: title };
        break;
      case 'exercise':
        action = { type: 'exercise', day: editor.day, subject: Number(get(form, 'subject')), title };
        break;
      case 'reuse':
        action = { type: 'plan_exercise', day: editor.day, id: Number(get(form, 'id')) };
        break;
      case 'task': {
        const taskDay = parseDayLabel(get(form, 'destination'));
        if (!taskDay) {
          setError('Informe uma data válida no formato DD/MM/AAAA.');
          return false;
        }
        const frequency = get(form, 'frequency');
        const weekdays =
          frequency === 'daily' ? [1, 2, 3, 4, 5, 6, 7] : new FormData(form).getAll('weekday').map(Number);
        if (frequency === 'weekly' && !weekdays.length) {
          setError('Selecione pelo menos um dia da semana.');
          return false;
        }
        if (weekdays.length && firstOccurrence(taskDay, weekdays) > MAX_DAY) {
          setError('Escolha uma data inicial anterior.');
          return false;
        }
        action = weekdays.length
          ? { type: 'add_routine', timing, title, start: taskDay, weekdays }
          : { type: 'task', timing, carry, day: taskDay, title };
        break;
      }
      case 'skip_routine':
      case 'end_routine':
        action = { type: editor.kind, day: editor.day, id: editor.id };
        break;
      case 'delete_task':
        action = { type: 'delete_task', id: editor.id };
        break;
      case 'delete_exercise':
        action = { type: 'delete_exercise', day: editor.day, id: editor.id };
        break;
      case 'rename_task':
      case 'edit_routine':
        action = {
          type: editor.kind,
          id: editor.task.id,
          title,
          timing,
          carry: editor.kind === 'rename_task' ? carry : undefined,
        };
        break;
      case 'rename_exercise':
        action = { type: editor.kind, id: editor.id, title };
        break;
      case 'move_exercise':
      case 'move_task': {
        const destination = parseDayLabel(get(form, 'destination'));
        if (!destination) {
          setError('Informe uma data válida no formato DD/MM/AAAA.');
          return false;
        }
        action = { type: editor.kind, id: editor.id, day: editor.day, destination };
        break;
      }
      case 'start':
        return startSession(editor.subject, Number(get(form, 'minutes')) * 60, editor.day);
      case 'manual':
        action = {
          type: 'manual',
          day: editor.day,
          subject: Number(get(form, 'subject')),
          seconds: Number(get(form, 'minutes')) * 60,
        };
        break;
      case 'correction':
        action = {
          type: 'correction',
          id: editor.session.id,
          attempt: editor.attempt,
          seconds: Number(get(form, 'minutes')) * 60 + Number(get(form, 'seconds')),
        };
        break;
      case 'delete_session':
        action = { type: 'delete_session', id: editor.session.id };
        break;
    }
    if (!(await act(action))) return false;
    dialog.current?.close();
    if (editor.kind === 'delete_session') sessionsHeading.current?.focus();
    if (editor.kind === 'delete_exercise' || editor.kind === 'move_exercise') exerciseHeading.current?.focus();
    if (
      editor.kind === 'end_routine' ||
      editor.kind === 'skip_routine' ||
      editor.kind === 'delete_task' ||
      editor.kind === 'move_task'
    )
      taskHeading.current?.focus();
    if (action.type === 'add_routine') {
      const first = firstOccurrence(action.start, action.weekdays);
      if (first !== selected) setNotice('Primeira ocorrência em ' + dayLabel(first) + '.');
    } else if (
      action.type === 'task' &&
      editor.kind === 'task' &&
      (editor.fromReview !== undefined || action.day !== selected)
    ) {
      setNotice(`Afazer adicionado a ${dayLabel(action.day)}.`);
    }
    return true;
  }

  const pendingCount = tasks.filter((task) => !task.done).length;
  const taskList = (
    <section className="desk-list task-list" aria-labelledby="desk-tasks">
      <div className="between surface-head">
        <h3 id="desk-tasks" ref={taskHeading} tabIndex={-1}>
          Afazeres
          {tasks.length > 0 && (
            <small className="task-count">
              {pendingCount === 0 ? 'Tudo feito' : pendingCount === 1 ? '1 pendente' : pendingCount + ' pendentes'}
            </small>
          )}
        </h3>
        <button
          type="button"
          className={view === 'tasks' ? 'primary add-action' : 'text-action add-action'}
          onClick={() => openEditor({ kind: 'task', day: selected })}
        >
          Novo afazer
        </button>
      </div>
      {!tasks.length && <p className="muted">Nenhum afazer planejado.</p>}
      <TaskRows
        key={selected}
        items={tasks}
        render={(task) => (
          <div className="planned-item" key={task.id}>
            <label className="check">
              <input
                type="checkbox"
                checked={task.done}
                disabled={!!task.completed_on && task.completed_on > selected}
                onChange={(event) => {
                  const input = event.currentTarget;
                  if (input.matches(':focus-visible')) {
                    const row = input.closest('.planned-item');
                    const neighbor = row?.nextElementSibling ?? row?.previousElementSibling;
                    taskFocus.current =
                      neighbor?.querySelector<HTMLElement>('input:not(:disabled),summary,button') ??
                      taskHeading.current;
                  }
                  void act(
                    task.weekdays
                      ? { type: 'toggle_routine', day: selected, id: task.id }
                      : { type: 'toggle_task', day: selected, id: task.id },
                  );
                }}
              />
              <TaskContent task={task} day={selected} />
            </label>
            {task.weekdays ? (
              <ItemActions
                title={task.title}
                rename={() => openEditor({ kind: 'edit_routine', task })}
                skip={() => openEditor({ kind: 'skip_routine', day: selected, id: task.id, title: task.title })}
                removeLabel="Encerrar repetição"
                remove={() => openEditor({ kind: 'end_routine', day: selected, id: task.id, title: task.title })}
              />
            ) : (
              <ItemActions
                title={task.title}
                rename={() => openEditor({ kind: 'rename_task', task })}
                move={() => openEditor({ kind: 'move_task', id: task.id, day: task.day, title: task.title })}
                removeLabel="Excluir"
                remove={() => openEditor({ kind: 'delete_task', id: task.id, day: selected, title: task.title })}
              />
            )}
          </div>
        )}
      />
    </section>
  );
  const dateTitle = (
    <h2 className="period-title" id="day-title" ref={dayHeading} tabIndex={-1}>
      <time dateTime={selected}>{fullDayLabel(selected)}</time>
    </h2>
  );

  const dateControls = (
    <div className="date-controls" role="group" aria-label="Navegação por dia">
      <div className="date-stepper">
        <button
          type="button"
          aria-label="Dia anterior"
          disabled={selected <= MIN_DAY}
          onClick={() => setDay(shift(selected, -1))}
        >
          ‹
        </button>
        <button
          type="button"
          className="date-picker-button"
          aria-label={`Abrir calendário em ${dayLabel(selected)}`}
          onClick={() => openCalendar(view === 'history' || view === 'tasks' ? view : 'plan')}
        >
          {dayLabel(selected)}
        </button>
        <button
          type="button"
          aria-label="Dia seguinte"
          disabled={selected >= MAX_DAY}
          onClick={() => setDay(shift(selected, 1))}
        >
          ›
        </button>
      </div>
      <button
        type="button"
        className="text-action current-day"
        aria-current={selected === today ? 'date' : undefined}
        onClick={() => setDay(undefined)}
      >
        Hoje
      </button>
    </div>
  );

  const daySummary = (
    <div className="day-summary" role="group" aria-label="Resumo do dia">
      <dl className="overview">
        <div>
          <dt>Estudado</dt>
          <dd className="figures">{duration(studyTime)}</dd>
        </div>
        <div>
          <dt>Meta do dia</dt>
          <dd>
            <button
              type="button"
              className={`text-action day-target${dailyTarget ? ' figures' : ''}`}
              aria-label={dailyTarget ? `Editar meta do dia (${duration(dailyTarget)})` : 'Definir meta do dia'}
              onClick={() => openEditor({ kind: 'goal', day: selected, scope: 'day' })}
            >
              {dailyTarget ? duration(dailyTarget) : 'Definir meta'}
            </button>
            {goalOutcome && (
              <span className="goal-outcome" data-outcome={goalOutcome}>
                {dailyGoalLabel(dailyTarget, studyTime, selected, today)}
              </span>
            )}
          </dd>
        </div>
      </dl>
      <button
        type="button"
        className="review-trigger text-action"
        data-reviewed={reviewDays.includes(selected) || undefined}
        onClick={(event) => openReview(selected, event.currentTarget)}
      >
        {reviewDays.includes(selected) ? 'Ver revisão' : 'Revisar dia'}
      </button>
    </div>
  );

  const startToggle = data.subjects.length > 0 && (
    <label className="timer-switch">
      <input
        type="checkbox"
        role="switch"
        checked={alreadyStudying}
        onChange={(e) => setAlreadyStudying(e.target.checked)}
      />
      <span>Já comecei a estudar</span>
    </label>
  );

  const timer = (
    <section className="timer" data-idle-plan={idlePlan || undefined} aria-labelledby="timer-title">
      <div className="timer-header">
        <h2 id="timer-title" ref={timerHeading} tabIndex={-1}>
          Cronômetro
        </h2>
        {current && (
          <p
            className="session-state"
            role="status"
            data-state={interrupted ? 'interrupted' : running ? 'running' : 'paused'}
          >
            {timerState}
          </p>
        )}
      </div>
      <div className="timer-body">
        <div className="timer-face">
          {current && (
            <div className="timer-subject">
              <p>{subjectName(current.subject)}</p>
              {(current.studied_on || current.day !== today) && (
                <small>
                  Conta para <time dateTime={current.day}>{dayLabel(current.day)}</time>
                </small>
              )}
            </div>
          )}
          <div className="timer-dial">
            <div className="clock" role="timer" aria-label="Tempo da sessão">
              {clock(elapsed)}
            </div>
            <div className="minute-ruler" aria-hidden="true">
              <progress value={elapsed % 60} max={60} />
            </div>
          </div>
        </div>
        {idlePlan && startToggle}
        {current && (
          <div className="timer-controls">
            {interrupted ? (
              <Form
                className="timer-form"
                submit={(form) => act({ type: 'recover', seconds: Number(get(form, 'seconds')) })}
              >
                <label>
                  Tempo estudado no trecho em aberto (segundos)
                  <input name="seconds" type="number" min="0" max="2678400" required />
                </label>
                <button className="primary">Recuperar e pausar</button>
              </Form>
            ) : (
              <>
                <label>
                  Exercício atual
                  <select
                    value={currentAttempt?.exercise ?? ''}
                    onChange={(e) => void act({ type: 'select', exercise: Number(e.target.value) || null })}
                  >
                    <option value="">Sem exercício</option>
                    {data.exercises
                      .filter((e) => e.subject === current.subject)
                      .map((e) => (
                        <option key={e.id} value={e.id}>
                          {e.title}
                        </option>
                      ))}
                  </select>
                </label>
                {currentAttempt && (
                  <div className="attempt-time between">
                    <span>
                      Neste exercício <strong className="figures">{duration(currentAttempt.seconds + live)}</strong>
                    </span>
                    {data.exercises.find((e) => e.id === currentAttempt.exercise)?.done == null && (
                      <button
                        onClick={() =>
                          void act({
                            type: 'toggle_exercise',
                            id: currentAttempt.exercise,
                            day: current.studied_on ? today : current.day,
                          })
                        }
                      >
                        Marcar concluído
                      </button>
                    )}
                  </div>
                )}
                <div className="inline timer-actions">
                  <button className="primary" onClick={() => void act({ type: running ? 'pause' : 'resume' })}>
                    {running ? 'Pausar' : 'Retomar'}
                  </button>
                  <button onClick={() => void completeSession()}>Finalizar</button>
                  {data.subjects.length > 1 && (
                    <button
                      className="text-action"
                      onClick={(event) => {
                        event.currentTarget.focus();
                        openEditor({ kind: 'switch_subject', subject: current.subject });
                      }}
                    >
                      Trocar matéria…
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </section>
  );

  return (
    <main className="shell">
      <header className="top">
        <h1 className="brand">
          <img src={appIcon} width="30" height="30" alt="" />
          Horas
        </h1>
        <nav aria-label="Navegação">
          <button aria-current={view === 'plan' ? 'page' : undefined} onClick={() => setView('plan')}>
            Estudo
          </button>
          {showTasks && (
            <button aria-current={view === 'tasks' ? 'page' : undefined} onClick={() => setView('tasks')}>
              Afazeres
            </button>
          )}
          <button
            aria-current={view === 'calendar' ? 'page' : undefined}
            onClick={() => openCalendar(view === 'tasks' ? 'tasks' : 'plan')}
          >
            Calendário
          </button>
          <button aria-current={view === 'history' ? 'page' : undefined} onClick={() => setView('history')}>
            Histórico
          </button>
          <button aria-current={view === 'tracking' ? 'page' : undefined} onClick={() => setView('tracking')}>
            Acompanhamento
          </button>
          <button aria-current={view === 'settings' ? 'page' : undefined} onClick={() => setView('settings')}>
            Configurações
          </button>
        </nav>
      </header>
      {error && !editor && (
        <p role="alert" className="message error">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="message">
          {notice}
        </p>
      )}
      <fieldset className="workspace" data-view={view} disabled={busy} aria-label="Área de trabalho">
        <div className="journal">
          {view === 'calendar' && (
            <Calendar
              {...periodProps}
              destination={calendarDestination}
              openDay={(date) => openDate(date, calendarDestination)}
              reviewDays={reviewDays}
              openReview={openReview}
            />
          )}
          {view === 'tracking' && <Tracking {...periodProps} openHistory={(date) => openDate(date, 'history')} />}
          {view === 'history' && (
            <section className="history-view" aria-label="Histórico">
              <header className="period-heading">
                {historyMode === 'sessions' ? (
                  dateTitle
                ) : (
                  <h2 className="period-title" id="history-title">
                    Histórico por exercício
                  </h2>
                )}
                <div className="period-choice" role="group" aria-label="Consulta do histórico">
                  <button
                    type="button"
                    aria-pressed={historyMode === 'sessions'}
                    onClick={() => setHistoryMode('sessions')}
                  >
                    Sessões do dia
                  </button>
                  <button
                    type="button"
                    aria-pressed={historyMode === 'exercises'}
                    onClick={() => setHistoryMode('exercises')}
                  >
                    Por exercício
                  </button>
                </div>
              </header>
              {historyMode === 'sessions' ? (
                <>
                  <div className="history-day">
                    {dateControls}
                    {daySummary}
                  </div>
                  {goals.length > 0 && (
                    <details className="surface history-goals">
                      <summary>
                        Metas por matéria
                        {(selected <= today || subjectGoalsMet > 0) && (
                          <small>
                            {subjectGoalsMet} de {goals.length} cumpridas
                          </small>
                        )}
                      </summary>
                      <ul>
                        {goals.map((goal) => {
                          const seconds = timeBySubject.get(goal.subject) ?? 0;
                          const target = goal.minutes * 60;
                          const outcome = dailyGoalStatus(target, seconds, selected, today);
                          return (
                            <li key={goal.subject}>
                              <strong>{subjectName(goal.subject)}</strong>
                              <span className="figures">
                                {duration(seconds)} / {duration(target)}
                              </span>
                              <span className="goal-outcome" data-outcome={outcome}>
                                {dailyGoalLabel(target, seconds, selected, today)}
                              </span>
                            </li>
                          );
                        })}
                      </ul>
                    </details>
                  )}
                  <HistorySessions
                    key={selected}
                    data={data}
                    live={live}
                    highlightShiftedStudy={highlightShiftedStudy}
                    day={selected}
                    sessions={daySessions}
                    heading={sessionsHeading}
                    onEdit={openEditor}
                  />
                </>
              ) : (
                <HistoryExercises data={data} live={live} highlightShiftedStudy={highlightShiftedStudy} />
              )}
            </section>
          )}

          {view === 'tasks' && (
            <section className="tasks-view" aria-labelledby="day-title">
              <header className="period-heading">
                {dateTitle}
                {dateControls}
              </header>
              <TaskWeek data={data} selected={selected} today={today} select={setDay} />
              <div className="surface">{taskList}</div>
            </section>
          )}
          {view === 'plan' && (
            <section aria-labelledby="day-title">
              <header className="period-heading">
                {dateTitle}
                {dateControls}
              </header>
              <div className="study-desk">
                <div className="surface study-summary">{daySummary}</div>
                <div className="surface study-panel">
                  {timer}
                  <StudySubjects
                    subjects={data.subjects}
                    goals={goals}
                    timeBySubject={timeBySubject}
                    day={selected}
                    today={today}
                    sessionOpen={!!current}
                    add={() => openEditor({ kind: 'subject', day: selected })}
                    editGoal={(subject) => {
                      const hasOverride = data.goals.some(
                        (goal) => goal.day === selected && goal.subject === subject.id,
                      );
                      const { monthOverride } = scheduledGoalWeek(data, selected, subject.id);
                      const scope =
                        hasOverride || selected < today
                          ? 'day'
                          : monthOverride
                            ? 'month'
                            : selected === today
                              ? 'week'
                              : 'day';
                      openEditor({
                        kind: 'goal',
                        subject,
                        day: selected,
                        scope,
                      });
                    }}
                    start={(id, opener) => void requestStart(id, opener)}
                    move={(id, before) => act({ type: 'move_subject', id, before })}
                  />
                </div>
                <div className="surface desk-lists">
                  <section className="desk-list" aria-labelledby="desk-exercises">
                    <div className="between surface-head">
                      <h3 id="desk-exercises" ref={exerciseHeading} tabIndex={-1}>
                        Exercícios
                      </h3>
                      {data.subjects.length > 0 && (
                        <div className="inline">
                          {reusable.length > 0 && (
                            <button
                              type="button"
                              className="text-action"
                              onClick={() => openEditor({ kind: 'reuse', day: selected })}
                            >
                              Reaproveitar
                            </button>
                          )}
                          <button
                            type="button"
                            className="text-action add-action"
                            onClick={() => openEditor({ kind: 'exercise', day: selected })}
                          >
                            Novo exercício
                          </button>
                        </div>
                      )}
                    </div>
                    {!dayExercises.length && (
                      <p className="muted">
                        {data.subjects.length
                          ? 'Nenhum exercício planejado.'
                          : 'Adicione uma matéria para criar exercícios.'}
                      </p>
                    )}
                    <PlannedItems
                      items={dayExercises}
                      render={(exercise) => {
                        const time = timeByExercise.get(exercise.id) ?? 0;
                        const canDelete =
                          !exercise.done &&
                          !data.planned.some((entry) => entry.exercise === exercise.id && entry.day !== selected) &&
                          !data.sessions.some((session) =>
                            session.attempts.some((attempt) => attempt.exercise === exercise.id),
                          );
                        const removeLabel = canDelete ? 'Excluir' : 'Retirar do dia';
                        return (
                          <div className="planned-item" key={exercise.id}>
                            <label className="check">
                              <input
                                type="checkbox"
                                checked={!!exercise.done}
                                onChange={() => void act({ type: 'toggle_exercise', id: exercise.id, day: selected })}
                              />
                              <span>
                                <span className="item-title">{exercise.title}</span>
                                <small>
                                  {subjectName(exercise.subject)}
                                  {time > 0 && (
                                    <>
                                      {' '}
                                      · <span className="figures">{duration(time)}</span>
                                    </>
                                  )}
                                </small>
                              </span>
                            </label>
                            <ItemActions
                              title={exercise.title}
                              rename={() =>
                                openEditor({
                                  kind: 'rename_exercise',
                                  id: exercise.id,
                                  day: selected,
                                  title: exercise.title,
                                })
                              }
                              move={() =>
                                openEditor({
                                  kind: 'move_exercise',
                                  id: exercise.id,
                                  day: selected,
                                  title: exercise.title,
                                })
                              }
                              removeLabel={removeLabel}
                              remove={async () => {
                                if (canDelete) {
                                  openEditor({
                                    kind: 'delete_exercise',
                                    id: exercise.id,
                                    day: selected,
                                    title: exercise.title,
                                  });
                                } else if (await act({ type: 'unplan_exercise', id: exercise.id, day: selected })) {
                                  exerciseHeading.current?.focus();
                                }
                              }}
                            />
                          </div>
                        );
                      }}
                    />
                  </section>
                  {!showTasks && taskList}
                </div>
              </div>
            </section>
          )}

          {view === 'settings' && (
            <Settings
              showTasks={showTasks}
              setShowTasks={setShowTasks}
              theme={theme}
              setTheme={setTheme}
              dailyGoalWeek={scheduledGoalWeek(data, today).weekdays}
              editDailyGoal={() => openEditor({ kind: 'goal', day: today, scope: 'week' })}
              highlightShiftedStudy={highlightShiftedStudy}
              setHighlightShiftedStudy={setHighlightShiftedStudy}
              debug={debug}
              setDebug={setDebug}
              running={running}
              timerState={timerState}
              sessions={data.sessions.length}
              subjects={data.subjects.length}
              exercises={data.exercises.length}
              backup={() =>
                void run(async () => setNotice(`Backup salvo em ${await tauri!.core.invoke<string>('backup')}`))
              }
              restore={() =>
                void run(async () => {
                  const value = await tauri!.core.invoke<Snapshot | null>('restore');
                  if (value) {
                    receive(value);
                    setNotice('Backup restaurado.');
                  }
                })
              }
            />
          )}
        </div>
      </fieldset>
      {review && (
        <DayReviewDialog
          day={review.day}
          data={data}
          highlightShiftedStudy={highlightShiftedStudy}
          initial={review.initial}
          onSaved={(hasReview) => updateReviewDay(review.day, hasReview)}
          onClose={() => {
            setReview(undefined);
            review.opener.focus();
          }}
          onPlan={(title) => {
            setReview(undefined);
            review.opener.focus();
            const next = clampDay(shift(review.day, 1));
            openEditor({ kind: 'task', day: next < today ? today : next, fromReview: title });
          }}
        />
      )}
      <dialog
        ref={dialog}
        className="desk-editor"
        data-editor={editor?.kind}
        aria-labelledby="editor-title"
        aria-describedby={editor?.kind === 'confirm_study_day' ? 'study-day-explanation' : undefined}
        onClose={() => {
          if (editor?.kind === 'finish_note') timerHeading.current?.focus();
          if (
            editor?.kind === 'goal' ||
            editor?.kind === 'task' ||
            editor?.kind === 'rename_task' ||
            editor?.kind === 'edit_routine'
          )
            setError('');
          setEditor(undefined);
        }}
        onCancel={(event) => {
          if (busy) event.preventDefault();
        }}
      >
        {editor && (
          <Form key={editor.kind} className="editor-form" submit={saveEditor}>
            <h2 id="editor-title">
              {editor.kind === 'goal'
                ? editor.subject
                  ? `Meta de ${editor.subject.name}`
                  : 'Meta geral do dia'
                : {
                    subject: 'Nova matéria',
                    exercise: 'Novo exercício',
                    reuse: 'Reaproveitar exercício',
                    skip_routine: 'Retirar deste dia?',
                    end_routine: 'Encerrar repetição?',
                    task: 'Novo afazer',
                    delete_exercise: 'Excluir exercício?',
                    delete_task: 'Excluir afazer?',
                    rename_exercise: 'Editar exercício',
                    rename_task: 'Editar afazer',
                    edit_routine: 'Editar repetição',
                    move_exercise: 'Mover exercício',
                    move_task: 'Mover afazer',
                    confirm_study_day:
                      editor.kind === 'confirm_study_day' ? `${studyDayAction(editor.day, today)} estudo?` : '',
                    start: 'Quanto tempo você já estudou?',
                    switch_subject: 'Trocar matéria',
                    finish_note: 'O que você estudou?',
                    session_note: 'Anotação da sessão',
                    delete_session: 'Excluir sessão?',
                    manual: 'Registrar sessão',
                    correction:
                      editor.kind === 'correction' && editor.attempt === null ? 'Corrigir total' : 'Corrigir tentativa',
                  }[editor.kind]}
            </h2>
            <fieldset
              disabled={busy}
              onInvalid={
                editor.kind === 'goal'
                  ? (event) => {
                      event.preventDefault();
                      const input = event.currentTarget.querySelector<HTMLInputElement>('input:invalid');
                      if (input !== event.target) return;
                      setError(
                        input.name === 'goal-year'
                          ? `Escolha um ano entre ${today.slice(0, 4)} e ${MAX_DAY.slice(0, 4)}.`
                          : 'Use um número inteiro de 0 a 1.440 minutos.',
                      );
                      input.focus();
                    }
                  : undefined
              }
              onChange={
                (editor.kind === 'goal' ||
                  editor.kind === 'task' ||
                  editor.kind === 'rename_task' ||
                  editor.kind === 'edit_routine') &&
                error
                  ? () => setError('')
                  : undefined
              }
            >
              {editor.kind === 'confirm_study_day' ? (
                <p id="study-day-explanation">
                  O estudo de <strong>{subjectName(editor.subject)}</strong> começa agora. O tempo vai contar para{' '}
                  <time dateTime={editor.day}>{dayLabel(editor.day)}</time> e para as metas desse dia.
                </p>
              ) : editor.kind === 'switch_subject' ? (
                <>
                  <p>A sessão de {subjectName(editor.subject)} termina ao confirmar a troca.</p>
                  {current?.studied_on && current.day !== today && (
                    <p>A próxima sessão também conta para {dayLabel(current.day)}.</p>
                  )}
                  <Subjects subjects={data.subjects.filter((subject) => subject.id !== editor.subject)} />
                </>
              ) : editor.kind === 'finish_note' || editor.kind === 'session_note' ? (
                <>
                  <p className="muted">
                    {subjectName(editor.session.subject)} · {dayLabel(editor.session.day)} ·{' '}
                    {duration(sessionTime(editor.session))}
                  </p>
                  {editor.kind === 'finish_note' && editor.nextSubject !== undefined && (
                    <p>
                      Próxima matéria: <strong>{subjectName(editor.nextSubject)}</strong>
                    </p>
                  )}
                  <label>
                    Anotação (opcional)
                    <textarea
                      name="note"
                      rows={4}
                      defaultValue={editor.session.note ?? ''}
                      aria-describedby="session-note-limit"
                    />
                  </label>
                  <p id="session-note-limit" className="muted">
                    Até 1.000 caracteres.
                  </p>
                </>
              ) : editor.kind === 'delete_session' ? (
                <>
                  <p>
                    {subjectName(editor.session.subject)} · {dayLabel(editor.session.day)} ·{' '}
                    {duration(sessionTime(editor.session))}
                  </p>
                  <p>O tempo da sessão e de suas tentativas será excluído.</p>
                </>
              ) : editor.kind === 'skip_routine' ? (
                <p>
                  “{editor.title}” será retirado apenas de {dayLabel(editor.day)}, inclusive se já estiver concluído.
                </p>
              ) : editor.kind === 'end_routine' ? (
                <p>
                  “{editor.title}” será removido de {dayLabel(editor.day)} em diante, inclusive nas datas já concluídas.
                  Os dias anteriores serão mantidos.
                </p>
              ) : editor.kind === 'delete_task' || editor.kind === 'delete_exercise' ? (
                <p>“{editor.title}” será excluído.</p>
              ) : editor.kind === 'rename_task' || editor.kind === 'edit_routine' ? (
                <TaskFields task={editor.task} day={editor.task.day} />
              ) : editor.kind === 'rename_exercise' ? (
                <>
                  <label>
                    Nome
                    <input name="title" maxLength={160} defaultValue={editor.title} required />
                  </label>
                  {editor.kind === 'rename_exercise' && (
                    <p className="muted">O nome muda em todas as datas e no Histórico.</p>
                  )}
                </>
              ) : editor.kind === 'move_exercise' || editor.kind === 'move_task' ? (
                <>
                  <p>{editor.title}</p>
                  <label>
                    Nova data
                    <input
                      name="destination"
                      defaultValue={dayLabel(editor.day)}
                      maxLength={10}
                      aria-describedby="move-date-format"
                      placeholder="DD/MM/AAAA"
                      required
                    />
                  </label>
                  <p id="move-date-format" className="muted">
                    Use o formato DD/MM/AAAA.
                  </p>
                </>
              ) : editor.kind === 'manual' ? (
                <>
                  <p className="muted">{fullDayLabel(editor.day)}</p>
                  <Subjects subjects={data.subjects} />
                  <label>
                    Minutos
                    <input name="minutes" type="number" min="1" max="44640" required />
                  </label>
                </>
              ) : editor.kind === 'correction' ? (
                <>
                  <p className="muted">
                    {subjectName(editor.session.subject)} · {dayLabel(editor.session.day)}
                  </p>
                  <div className="inline">
                    <label>
                      Minutos
                      <input
                        name="minutes"
                        type="number"
                        min="0"
                        max="44640"
                        defaultValue={Math.floor(editor.seconds / 60)}
                        required
                      />
                    </label>
                    <label>
                      Segundos
                      <input
                        name="seconds"
                        type="number"
                        min="0"
                        max="59"
                        defaultValue={editor.seconds % 60}
                        required
                      />
                    </label>
                  </div>
                </>
              ) : editor.kind === 'start' ? (
                <>
                  {editor.day && <p>O tempo vai contar para {dayLabel(editor.day)}.</p>}
                  <label>
                    Minutos
                    <input type="number" name="minutes" min="1" max="1440" step="1" required />
                  </label>
                </>
              ) : editor.kind === 'goal' ? (
                <GoalFields
                  data={data}
                  day={editor.day}
                  today={today}
                  subject={editor.subject?.id}
                  initialScope={editor.scope}
                  reset={async (month) => {
                    const subject = editor.subject?.id;
                    const action: Action = month
                      ? { type: 'goal_schedule', subject, month, weekdays: null }
                      : goalAdjustment(editor.day, null, subject);
                    if (await act(action)) dialog.current?.close();
                  }}
                />
              ) : editor.kind === 'task' ? (
                <TaskFields day={editor.day} initial={editor.fromReview} />
              ) : editor.kind === 'reuse' ? (
                <label>
                  Exercício
                  <select name="id" required defaultValue="">
                    <option value="" disabled>
                      Selecionar exercício
                    </option>
                    {reusable.map((e) => (
                      <option value={e.id} key={e.id}>
                        {subjectName(e.subject)} · {e.title}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <>
                  <label>
                    Nome
                    <input name="title" maxLength={160} required />
                  </label>
                  {editor.kind === 'exercise' && <Subjects subjects={data.subjects} />}
                </>
              )}
              {error && (
                <p className="message error" role="alert">
                  {error}
                </p>
              )}
              {editor.kind === 'finish_note' ? (
                <div className="inline editor-actions">
                  <button type="button" onClick={() => void skipFinishNote()}>
                    {editor.nextSubject === undefined ? 'Pular' : 'Pular e iniciar'}
                  </button>
                  <button className="primary">
                    {editor.nextSubject === undefined ? 'Salvar' : 'Salvar e iniciar'}
                  </button>
                </div>
              ) : editor.kind === 'confirm_study_day' ? (
                <div className="inline editor-actions">
                  <button type="button" onClick={() => dialog.current?.close()}>
                    Cancelar
                  </button>
                  <button type="button" onClick={() => void prepareStart(editor.subject)}>
                    Contar para hoje
                  </button>
                  <button className="primary">{studyDayAction(editor.day, today)}</button>
                </div>
              ) : deleting || editor.kind === 'end_routine' || editor.kind === 'skip_routine' ? (
                <div className="inline editor-actions">
                  <button type="button" onClick={() => dialog.current?.close()}>
                    Cancelar
                  </button>
                  <button className="danger">
                    {editor.kind === 'end_routine'
                      ? 'Encerrar'
                      : editor.kind === 'skip_routine'
                        ? 'Retirar'
                        : 'Excluir'}
                  </button>
                </div>
              ) : (
                <div className="inline editor-actions">
                  <button type="button" onClick={() => dialog.current?.close()}>
                    Cancelar
                  </button>
                  <button className="primary">
                    {editor.kind === 'start'
                      ? 'Iniciar sessão'
                      : editor.kind === 'switch_subject'
                        ? 'Encerrar e continuar'
                        : editor.kind === 'reuse'
                          ? 'Incluir no dia'
                          : editor.kind === 'manual'
                            ? 'Registrar'
                            : editor.kind === 'goal'
                              ? 'Salvar meta'
                              : editor.kind === 'task'
                                ? 'Adicionar'
                                : 'Salvar'}
                  </button>
                </div>
              )}
            </fieldset>
          </Form>
        )}
      </dialog>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
