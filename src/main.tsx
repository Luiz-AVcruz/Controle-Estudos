import { StrictMode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { ItemActions, PlannedGroups } from './planned-items';
import { Settings, readPreference } from './settings';
import type { Theme } from './settings';
import { Calendar, Tracking } from './period-views';
import { HistoryExercises, HistorySessions } from './history';
import type { HistoryEditor } from './history';
import { DayReviewDialog } from './day-review';
import type { DayReview } from './review-export';
import {
  MAX_DAY,
  MIN_DAY,
  clampDay,
  dailyGoalStatus,
  dayLabel,
  dayStudy,
  defaultDailyGoal,
  duration,
  fullDayLabel,
  localToday,
  parseDayLabel,
  sessionTime,
  shift,
} from './study';
import type { Data, Day, Session, Subject } from './study';
import './style.css';

const appIcon = new URL('../src-tauri/icons/icon.png?no-inline', import.meta.url).href;

type View = 'plan' | 'calendar' | 'history' | 'tracking' | 'settings';
type Editor =
  | { kind: 'goal'; subject: Subject; minutes: number; day: Day }
  | { kind: 'daily_goal'; day: Day; minutes: number; hasOverride: boolean }
  | { kind: 'daily_goal_default'; minutes: number }
  | { kind: 'subject' | 'exercise' | 'reuse'; day: Day }
  | { kind: 'task'; day: Day; fromReview?: string }
  | { kind: 'delete_task' | 'delete_exercise'; day: Day; id: number; title: string }
  | { kind: 'rename_exercise' | 'rename_task' | 'move_exercise' | 'move_task'; id: number; day: Day; title: string }
  | { kind: 'start'; subject: number }
  | { kind: 'switch_subject'; subject: number }
  | { kind: 'finish_note'; session: Session; nextSubject?: number }
  | HistoryEditor;
type Snapshot = { data: Data; interrupted: boolean; elapsed: number; today: Day; review_days: Day[] };
type Action =
  | { type: 'subject'; name: string }
  | { type: 'goal'; day: Day; subject: number; minutes: number }
  | { type: 'daily_goal_override'; day: Day; minutes: number | null }
  | { type: 'daily_goal_default'; minutes: number }
  | { type: 'move_subject'; id: number; direction: 'up' | 'down' }
  | { type: 'task'; day: Day; title: string }
  | { type: 'toggle_task' | 'delete_task'; id: number }
  | { type: 'exercise'; day: Day; subject: number; title: string }
  | { type: 'plan_exercise' | 'toggle_exercise' | 'unplan_exercise' | 'delete_exercise'; day: Day; id: number }
  | { type: 'rename_exercise' | 'rename_task'; id: number; title: string }
  | { type: 'move_exercise' | 'move_task'; id: number; day: Day; destination: Day }
  | { type: 'start'; subject: number; initial_seconds?: number }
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
  const [calendarDestination, setCalendarDestination] = useState<'plan' | 'history'>('plan');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [theme, setTheme] = useState<Theme>(() => {
    const stored = readPreference('horas.theme');
    return stored === 'dark' || stored === 'system' ? stored : 'light';
  });
  const [debug, setDebug] = useState(() => readPreference('horas.debug') === 'true');
  const [editor, setEditor] = useState<Editor>();
  const [ordering, setOrdering] = useState(false);
  const subjectList = useRef<HTMLElement>(null);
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
    if ((view === 'plan' || view === 'history') && focusDay.current) {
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
      localStorage.setItem('horas.theme', theme);
      localStorage.setItem('horas.debug', String(debug));
    } catch {
      /* As escolhas continuam válidas para a janela aberta. */
    }
  }, [theme, debug]);

  useLayoutEffect(() => {
    const element = dialog.current;
    if (editor && element && !element.open) element.showModal();
    if (editor?.kind === 'finish_note') element?.querySelector('textarea')?.focus();
  }, [editor]);

  function openDate(date: Day, destination: 'plan' | 'history') {
    focusDay.current = true;
    setDay(date);
    if (destination === 'history') setHistoryMode('sessions');
    setView(destination);
  }

  function openCalendar(destination: 'plan' | 'history') {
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

  async function moveSubject(id: number, direction: 'up' | 'down') {
    if (!(await act({ type: 'move_subject', id, direction }))) return;
    requestAnimationFrame(() => {
      const row = subjectList.current?.querySelector(`[data-subject="${id}"]`);
      const sameButton = row?.querySelector<HTMLButtonElement>(`[data-direction="${direction}"]:enabled`);
      (sameButton ?? row?.querySelector<HTMLButtonElement>('[data-direction]:enabled'))?.focus();
    });
  }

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
    goalTime,
    dailyTarget,
    timeBySubject,
    timeByExercise,
  } = dayStudy(data, selected, live);
  const goalOutcome = dailyGoalStatus(dailyTarget, studyTime, selected, today);
  const defaultMinutes = defaultDailyGoal(data, today);
  const hasOverride = data.daily_goal_overrides?.some((goal) => goal.day === selected) ?? false;
  const total = (s: Session) => sessionTime(s, data.active, live);
  const elapsed = current ? total(current) : 0;
  const periodProps = { data, selected, today, live };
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

  async function requestStart(subject: number, opener: HTMLButtonElement | null) {
    if (alreadyStudying) {
      opener?.focus();
      openEditor({ kind: 'start', subject });
      return false;
    }
    const started = await act({ type: 'start', subject });
    if (started && view === 'plan') timerHeading.current?.focus();
    return started;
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
    let action: Action;
    switch (editor.kind) {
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
      case 'goal':
        action = { type: 'goal', day: editor.day, subject: editor.subject.id, minutes: Number(get(form, 'minutes')) };
        break;
      case 'daily_goal':
        action = { type: 'daily_goal_override', day: editor.day, minutes: Number(get(form, 'minutes')) };
        break;
      case 'daily_goal_default':
        action = { type: 'daily_goal_default', minutes: Number(get(form, 'minutes')) };
        break;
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
        const taskDay = editor.fromReview === undefined ? editor.day : parseDayLabel(get(form, 'destination'));
        if (!taskDay) {
          setError('Informe uma data válida no formato DD/MM/AAAA.');
          return false;
        }
        action = { type: 'task', day: taskDay, title };
        break;
      }
      case 'delete_task':
        action = { type: 'delete_task', id: editor.id };
        break;
      case 'delete_exercise':
        action = { type: 'delete_exercise', day: editor.day, id: editor.id };
        break;
      case 'rename_exercise':
      case 'rename_task':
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
        action = { type: 'start', subject: editor.subject, initial_seconds: Number(get(form, 'minutes')) * 60 };
        break;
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
    if (editor.kind === 'start') {
      setAlreadyStudying(false);
      timerHeading.current?.focus();
    }
    if (editor.kind === 'delete_session') sessionsHeading.current?.focus();
    if (editor.kind === 'delete_exercise' || editor.kind === 'move_exercise') exerciseHeading.current?.focus();
    if (editor.kind === 'delete_task' || editor.kind === 'move_task') taskHeading.current?.focus();
    if (action.type === 'task' && editor.kind === 'task' && editor.fromReview !== undefined) {
      setNotice(`Afazer adicionado a ${dayLabel(action.day)}.`);
    }
    return true;
  }

  const dateHeader = (
    <header className="desk-day">
      <div className="day-title">
        <h2 id="day-title" ref={dayHeading} tabIndex={-1}>
          <time dateTime={selected}>{fullDayLabel(selected)}</time>
        </h2>
      </div>
      <div className="day-toolbar">
        <div className="inline date-controls" role="group" aria-label="Navegação por dia">
          <button
            type="button"
            aria-label="Dia anterior"
            disabled={selected <= MIN_DAY}
            onClick={() => setDay(shift(selected, -1))}
          >
            ←
          </button>
          <button
            type="button"
            className="date-picker-button"
            aria-label={`Abrir calendário em ${dayLabel(selected)}`}
            onClick={() => openCalendar(view === 'history' ? 'history' : 'plan')}
          >
            {dayLabel(selected)}
          </button>
          <button
            type="button"
            aria-label="Dia seguinte"
            disabled={selected >= MAX_DAY}
            onClick={() => setDay(shift(selected, 1))}
          >
            →
          </button>
          <button
            type="button"
            aria-current={selected === today ? 'date' : undefined}
            onClick={() => setDay(undefined)}
          >
            Hoje
          </button>
        </div>
        <div className="day-summary">
          <dl className="overview">
            <div>
              <dt>Estudado</dt>
              <dd className="figures">{duration(studyTime)}</dd>
            </div>
            <div>
              <dt>Meta do dia</dt>
              <dd>
                <span className={dailyTarget ? 'figures' : 'muted'}>
                  {dailyTarget ? duration(dailyTarget) : 'Sem meta'}
                </span>
                {goalOutcome && (
                  <span className="goal-outcome" data-outcome={goalOutcome}>
                    {goalOutcome === 'met'
                      ? 'Cumprida'
                      : goalOutcome === 'missed'
                        ? `Não cumprida · faltaram ${duration(dailyTarget - studyTime)}`
                        : selected > today
                          ? 'Planejada'
                          : `Faltam ${duration(dailyTarget - studyTime)}`}
                  </span>
                )}
              </dd>
            </div>
            {!!goalTime && (
              <div>
                <dt>Metas por matéria</dt>
                <dd className="figures">{duration(goalTime)}</dd>
              </div>
            )}
          </dl>
          <button
            type="button"
            onClick={() => openEditor({ kind: 'daily_goal', day: selected, minutes: dailyTarget / 60, hasOverride })}
          >
            {dailyTarget ? 'Editar meta do dia' : 'Definir meta do dia'}
          </button>
          <button
            type="button"
            className="review-trigger"
            data-reviewed={reviewDays.includes(selected) || undefined}
            onClick={(event) => openReview(selected, event.currentTarget)}
          >
            {reviewDays.includes(selected) ? 'Ver revisão' : 'Revisar dia'}
          </button>
        </div>
      </div>
    </header>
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
      <div className="timer-face">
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
        <div className="clock" role="timer" aria-label="Tempo da sessão">
          {clock(elapsed)}
        </div>
        <div className="minute-ruler" aria-hidden="true">
          <progress value={elapsed % 60} max={60} />
        </div>
        {current && (
          <div className="timer-subject">
            <p>{subjectName(current.subject)}</p>
            {current.day !== today && <time dateTime={current.day}>{dayLabel(current.day)}</time>}
          </div>
        )}
      </div>
      {idlePlan && (
        <div className="idle-timer-note">
          <p className="muted">{data.subjects.length ? 'Inicie em Matérias.' : 'Sem sessão'}</p>
          {startToggle}
        </div>
      )}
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
                        void act({ type: 'toggle_exercise', id: currentAttempt.exercise, day: current.day })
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
          <button aria-current={view === 'calendar' ? 'page' : undefined} onClick={() => openCalendar('plan')}>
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
      <fieldset className="workspace" data-view={view} disabled={busy} aria-label="Área de estudo">
        {view === 'plan' && dateHeader}
        {view === 'plan' && timer}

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
              <div className="period-choice history-modes" role="group" aria-label="Consulta do histórico">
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
              {historyMode === 'sessions' ? (
                <>
                  {dateHeader}
                  {goals.length > 0 && (
                    <details className="surface history-goals">
                      <summary>Resultado por matéria</summary>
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
                                {outcome === 'met' ? 'Cumprida' : outcome === 'missed' ? 'Não cumprida' : 'Pendente'}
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
                    day={selected}
                    sessions={daySessions}
                    heading={sessionsHeading}
                    onEdit={openEditor}
                  />
                </>
              ) : (
                <HistoryExercises data={data} live={live} />
              )}
            </section>
          )}

          {view === 'plan' && (
            <section aria-labelledby="day-title">
              <div className="study-desk">
                <section className="surface desk-subjects" aria-labelledby="desk-subjects" ref={subjectList}>
                  <div className="between surface-head">
                    <h3 id="desk-subjects">Matérias</h3>
                    <div className="inline">
                      {data.subjects.length > 1 && (
                        <button type="button" aria-pressed={ordering} onClick={() => setOrdering(!ordering)}>
                          {ordering ? 'Concluir ordem' : 'Ordenar matérias'}
                        </button>
                      )}
                      <button type="button" onClick={() => openEditor({ kind: 'subject', day: selected })}>
                        Nova matéria
                      </button>
                    </div>
                  </div>
                  {!data.subjects.length && <p className="muted">Adicione uma matéria para começar a cronometrar.</p>}
                  {data.subjects.map((subject, index) => {
                    const goal = goals.find((g) => g.subject === subject.id);
                    const time = timeBySubject.get(subject.id) ?? 0;
                    const met = goal && time >= goal.minutes * 60;
                    return (
                      <div className="subject" key={subject.id} data-subject={subject.id}>
                        <div className="between">
                          <strong>{subject.name}</strong>
                          {ordering ? (
                            <div
                              className="inline subject-order"
                              role="group"
                              aria-label={`Posição de ${subject.name}`}
                            >
                              <button
                                type="button"
                                data-direction="up"
                                disabled={index === 0}
                                aria-label={`Subir ${subject.name}`}
                                onClick={() => void moveSubject(subject.id, 'up')}
                              >
                                ↑
                              </button>
                              <button
                                type="button"
                                data-direction="down"
                                disabled={index === data.subjects.length - 1}
                                aria-label={`Descer ${subject.name}`}
                                onClick={() => void moveSubject(subject.id, 'down')}
                              >
                                ↓
                              </button>
                            </div>
                          ) : (
                            <span className="figures">{duration(time)}</span>
                          )}
                        </div>
                        {goal && (
                          <progress
                            aria-label={`Meta de ${subject.name}`}
                            max={goal.minutes * 60}
                            value={Math.min(time, goal.minutes * 60)}
                          />
                        )}
                        <div className="between subject-controls">
                          <p className={met ? 'goal-status is-met' : 'goal-status'}>
                            {goal
                              ? `Meta de ${duration(goal.minutes * 60)} · ${met ? 'atingida' : `faltam ${duration(goal.minutes * 60 - time)}`}`
                              : 'Sem meta'}
                          </p>
                          <div className="inline">
                            <button
                              type="button"
                              aria-label={`${goal ? 'Editar' : 'Definir'} meta de ${subject.name}`}
                              onClick={() =>
                                openEditor({ kind: 'goal', subject, minutes: goal?.minutes ?? 0, day: selected })
                              }
                            >
                              {goal ? 'Editar meta' : 'Definir meta'}
                            </button>
                            <button
                              type="button"
                              className="subject-start"
                              disabled={!!current}
                              aria-label={`Iniciar sessão de ${subject.name}${selected === today ? '' : ' hoje'}`}
                              onClick={(e) => void requestStart(subject.id, e.currentTarget)}
                            >
                              {selected === today ? 'Iniciar' : 'Iniciar hoje'}
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </section>
                <div className="desk-lists">
                  <section className="surface" aria-labelledby="desk-exercises">
                    <div className="between surface-head">
                      <h3 id="desk-exercises" ref={exerciseHeading} tabIndex={-1}>
                        Exercícios
                      </h3>
                      {data.subjects.length > 0 && (
                        <div className="inline">
                          {reusable.length > 0 && (
                            <button type="button" onClick={() => openEditor({ kind: 'reuse', day: selected })}>
                              Reaproveitar
                            </button>
                          )}
                          <button type="button" onClick={() => openEditor({ kind: 'exercise', day: selected })}>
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
                    <PlannedGroups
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
                  <section className="surface" aria-labelledby="desk-tasks">
                    <div className="between surface-head">
                      <h3 id="desk-tasks" ref={taskHeading} tabIndex={-1}>
                        Afazeres
                      </h3>
                      <button type="button" onClick={() => openEditor({ kind: 'task', day: selected })}>
                        Novo afazer
                      </button>
                    </div>
                    {!tasks.length && <p className="muted">Nenhum afazer planejado.</p>}
                    <PlannedGroups
                      items={tasks}
                      render={(task) => (
                        <div className="planned-item" key={task.id}>
                          <label className="check">
                            <input
                              type="checkbox"
                              checked={task.done}
                              onChange={() => void act({ type: 'toggle_task', id: task.id })}
                            />
                            <span className="item-title">{task.title}</span>
                          </label>
                          <ItemActions
                            title={task.title}
                            rename={() =>
                              openEditor({ kind: 'rename_task', id: task.id, day: selected, title: task.title })
                            }
                            move={() =>
                              openEditor({ kind: 'move_task', id: task.id, day: selected, title: task.title })
                            }
                            removeLabel="Excluir"
                            remove={() =>
                              openEditor({ kind: 'delete_task', id: task.id, day: selected, title: task.title })
                            }
                          />
                        </div>
                      )}
                    />
                  </section>
                </div>
              </div>
            </section>
          )}

          {view === 'settings' && (
            <Settings
              theme={theme}
              setTheme={setTheme}
              dailyGoalMinutes={defaultMinutes}
              editDailyGoal={() => openEditor({ kind: 'daily_goal_default', minutes: defaultMinutes })}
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
        aria-labelledby="editor-title"
        onClose={() => {
          if (editor?.kind === 'finish_note') timerHeading.current?.focus();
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
                ? `Meta de ${editor.subject.name}`
                : {
                    subject: 'Nova matéria',
                    daily_goal: 'Meta do dia',
                    daily_goal_default: 'Meta diária padrão',
                    exercise: 'Novo exercício',
                    reuse: 'Reaproveitar exercício',
                    task: 'Novo afazer',
                    delete_exercise: 'Excluir exercício?',
                    delete_task: 'Excluir afazer?',
                    rename_exercise: 'Editar exercício',
                    rename_task: 'Editar afazer',
                    move_exercise: 'Mover exercício',
                    move_task: 'Mover afazer',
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
            <fieldset disabled={busy}>
              {editor.kind === 'switch_subject' ? (
                <>
                  <p>A sessão de {subjectName(editor.subject)} termina ao confirmar a troca.</p>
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
              ) : editor.kind === 'delete_task' || editor.kind === 'delete_exercise' ? (
                <p>“{editor.title}” será excluído.</p>
              ) : editor.kind === 'rename_exercise' || editor.kind === 'rename_task' ? (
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
                <label>
                  Minutos
                  <input type="number" name="minutes" min="1" max="1440" step="1" required />
                </label>
              ) : editor.kind === 'daily_goal' || editor.kind === 'daily_goal_default' ? (
                <>
                  {editor.kind === 'daily_goal' && <p className="muted">{fullDayLabel(editor.day)}</p>}
                  <label>
                    Minutos
                    <input type="number" name="minutes" min="0" max="1440" defaultValue={editor.minutes} required />
                  </label>
                  <p className="muted">
                    {editor.kind === 'daily_goal_default'
                      ? 'Vale a partir de hoje. Use 0 para desativar.'
                      : 'Use 0 para deixar esta data sem meta diária.'}
                  </p>
                  {editor.kind === 'daily_goal' && editor.hasOverride && (
                    <div>
                      <button
                        type="button"
                        onClick={async () => {
                          if (await act({ type: 'daily_goal_override', day: editor.day, minutes: null }))
                            dialog.current?.close();
                        }}
                      >
                        Voltar ao padrão
                      </button>
                    </div>
                  )}
                </>
              ) : editor.kind === 'goal' ? (
                <>
                  <label>
                    Minutos
                    <input type="number" name="minutes" min="0" max="1440" defaultValue={editor.minutes} required />
                  </label>
                  <p className="muted">Use 0 para retirar a meta.</p>
                </>
              ) : editor.kind === 'task' && editor.fromReview !== undefined ? (
                <>
                  <label>
                    Nome
                    <input name="title" maxLength={160} defaultValue={editor.fromReview} required />
                  </label>
                  <label>
                    Data
                    <input
                      name="destination"
                      defaultValue={dayLabel(editor.day)}
                      maxLength={10}
                      placeholder="DD/MM/AAAA"
                      required
                    />
                  </label>
                </>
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
              ) : deleting ? (
                <div className="inline editor-actions">
                  <button type="button" onClick={() => dialog.current?.close()}>
                    Cancelar
                  </button>
                  <button className="danger">Excluir</button>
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
