import { AlarmDialog } from './alarm';
import { StrictMode, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react';
import { Form } from './form';
import {
  OtherSessionBar,
  SessionBar,
  StudyTimer,
  useStudyClock,
  type OtherSession,
  type TimerAction,
} from './study-timer';
import { SpaceContext, spaces, speech, useSay, type Space } from './space';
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
import { LessonDialog, LessonsPanel, recordLesson, useLessons } from './lessons-view';
import type { LessonForm, TeacherAction } from './lessons-view';
import { lessonSession, lessonsRange } from './lessons';
import type { Lesson, LessonChange, LessonState } from './lessons';
import type { DayReview } from './review-export';
import {
  openSubjects,
  MAX_DAY,
  MIN_DAY,
  clampDay,
  dailyGoalLabel,
  goalMarked,
  dailyGoalStatus,
  dayLabel,
  dayStudy,
  duration,
  fullDayLabel,
  firstOccurrence,
  localToday,
  parseDayLabel,
  scheduledGoalWeek,
  sessionTime,
  shift,
  startOfMonth,
  studyDayAction,
} from './study';
import type { Data, Day, Session, Subject } from './study';
import './style.css';
import './themes.css';
import './subjects.css';
import { SubjectTag } from './subject-tag';
import { TaskWeek, TaskFields, TaskList } from './tasks';
import {
  taskSubmission,
  isTaskForm,
  type TaskEditor,
  type OrganizationAction,
  type TaskToggle,
  type TaskSubmission,
} from './task-form';

const appIcon = new URL('../src-tauri/icons/icon.png?no-inline', import.meta.url).href;

type View = 'plan' | 'tasks' | 'calendar' | 'history' | 'tracking' | 'settings';
type Start = { subject: number; exercise?: number };
type Editor =
  | { kind: 'goal'; subject?: Subject; day: Day; scope: GoalScope }
  | { kind: 'subject' | 'exercise' | 'reuse'; day: Day }
  | TaskEditor
  | { kind: 'rename_subject' | 'archive_subject'; subject: Subject }
  | { kind: 'delete_exercise'; day: Day; id: number; title: string }
  | { kind: 'rename_exercise' | 'move_exercise'; id: number; day: Day; title: string }
  | ({ kind: 'confirm_study_day'; day: Day } & Start)
  | ({ kind: 'start'; day?: Day } & Start)
  | { kind: 'switch_subject'; subject: number; next?: Start }
  | { kind: 'finish_note'; session: Session; next?: Start }
  | HistoryEditor;
type Snapshot = {
  space: Space;
  data: Data;
  interrupted: boolean;
  elapsed: number;
  today: Day;
  review_days: Day[];
  other: OtherSession | null;
};
/** O que a janela mostra ao trocar de espaço. Na abertura, só o espaço é conhecido. */
type Opened = { space: Space; snapshot?: Snapshot; view?: View; timer?: boolean };
type Action =
  | { type: 'subject'; name: string }
  | { type: 'goal'; day: Day; subject: number; minutes: number | null }
  | { type: 'daily_goal_override'; day: Day; minutes: number | null }
  | { type: 'goal_schedule'; subject?: number; month?: Day; weekdays: number[] | null }
  | { type: 'move_subject'; id: number; before: number | null }
  | { type: 'rename_subject'; id: number; name: string }
  | { type: 'archive_subject' | 'restore_subject'; id: number }
  | OrganizationAction
  | TaskSubmission
  | TaskToggle
  | { type: 'skip_routine' | 'end_routine'; day: Day; id: number }
  | { type: 'delete_task'; id: number }
  | { type: 'exercise'; day: Day; subject: number; title: string }
  | { type: 'plan_exercise' | 'toggle_exercise' | 'unplan_exercise' | 'delete_exercise'; day: Day; id: number }
  | { type: 'rename_exercise'; id: number; title: string }
  | { type: 'move_exercise' | 'move_task'; id: number; day: Day; destination: Day }
  | { type: 'start'; subject: number; exercise?: number; initial_seconds?: number; day?: Day }
  | { type: 'delete_session'; id: number }
  | { type: 'save_session_note'; id: number; note: string; next_subject?: number; next_exercise?: number }
  | TimerAction
  | TeacherAction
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

const goalAdjustment = (day: Day, minutes: number | null, subject?: number): Action =>
  subject === undefined ? { type: 'daily_goal_override', day, minutes } : { type: 'goal', day, subject, minutes };
// O backend recusa com este texto quando a sessão do outro espaço está contando.
const OTHER_RUNNING = 'OUTRO_ESPACO_EM_ANDAMENTO';
const CANCELLED = Symbol('cancelado');

function Subjects({ subjects }: { subjects: Subject[] }) {
  const t = useSay();
  return (
    <select name="subject" aria-label={t('Matéria')} required defaultValue="" disabled={!subjects.length}>
      <option value="" disabled>
        {t('Selecionar matéria')}
      </option>
      {subjects.map((s) => (
        <option key={s.id} value={s.id}>
          {s.name}
        </option>
      ))}
    </select>
  );
}

function App({ opened, open }: { opened: Opened; open: (opened: Opened) => void }) {
  const { space } = opened;
  const t = speech[space];
  const [snapshot, setSnapshot] = useState(opened.snapshot);
  const [day, setDay] = useState<Day>();
  const [view, setView] = useState<View>(opened.view ?? 'plan');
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
  const [lessonForm, setLessonForm] = useState<LessonForm>();
  const lessonHeading = useRef<HTMLHeadingElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const running = snapshot?.data.active?.started != null && !snapshot.interrupted;
  const { today, live, resetClock } = useStudyClock(running, snapshot?.elapsed ?? 0);
  const locked = useRef(false);
  const dayHeading = useRef<HTMLHeadingElement>(null);
  const timerHeading = useRef<HTMLHeadingElement>(null);
  const subjectHeading = useRef<HTMLHeadingElement>(null);
  const exerciseHeading = useRef<HTMLHeadingElement>(null);
  const taskHeading = useRef<HTMLHeadingElement>(null);
  const sessionsHeading = useRef<HTMLHeadingElement>(null);
  const focusDay = useRef(false);
  const focusTimer = useRef(!!opened.timer);
  const spaceButton = useRef<HTMLButtonElement>(null);
  const [takeover, setTakeover] = useState<(accepted: boolean) => void>();
  const takeoverDialog = useRef<HTMLDialogElement>(null);
  const [timerVisible, setTimerVisible] = useState(true);
  const sessionOpen = !!snapshot?.data.active;
  const tauri = window.__TAURI__;

  function receive(value: Snapshot) {
    resetClock();
    setSnapshot(value);
  }

  const lessons = useLessons<Snapshot>(
    snapshot && space === 'study' ? lessonsRange(day ?? today, today) : undefined,
    view,
    receive,
  );

  useEffect(() => {
    if (!tauri) {
      setError('Abra o Horas no aplicativo desktop.');
      return;
    }
    let mounted = true;
    if (opened.snapshot) resetClock();
    else {
      tauri.core
        .invoke<Snapshot>('snapshot', { space })
        .then((value) => {
          if (mounted) receive(value);
        })
        .catch((error) => {
          if (mounted) setError(String(error));
        });
      tauri.core
        .invoke<string | null>('preferences_warning')
        .then((warning) => {
          if (mounted && warning) setError(warning);
        })
        .catch(() => {});
    }
    const listener = tauri.event.listen<string>('close-error', (event) => setError(event.payload));
    const session = tauri.event.listen<Snapshot>('session-changed', (event) => {
      if (event.payload.space === space) receive(event.payload);
    });
    const sessionOpened = tauri.event.listen<Space>('open-session', (event) => showSession(event.payload));
    return () => {
      mounted = false;
      for (const entry of [listener, session, sessionOpened]) void entry.then((remove) => remove()).catch(() => {});
    };
  }, [tauri, space, opened]);

  useLayoutEffect(() => {
    if (opened.snapshot && !opened.timer) spaceButton.current?.focus({ preventScroll: true });
  }, [opened]);

  useLayoutEffect(() => {
    if (takeover) takeoverDialog.current?.showModal();
  }, [takeover]);

  useEffect(() => {
    const timer = timerHeading.current?.closest('.timer');
    if (view !== 'plan' || !sessionOpen || !timer) return;
    const observer = new IntersectionObserver(([entry]) => setTimerVisible(entry.isIntersecting));
    observer.observe(timer);
    return () => {
      observer.disconnect();
      setTimerVisible(true);
    };
  }, [view, sessionOpen]);

  useLayoutEffect(() => {
    if ((view === 'plan' || view === 'tasks' || view === 'history') && focusDay.current) {
      focusDay.current = false;
      dayHeading.current?.focus();
    }
    if (view === 'plan' && focusTimer.current) {
      focusTimer.current = false;
      timerHeading.current?.focus();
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
      if (isTaskForm(editor.kind)) element.querySelector<HTMLInputElement>('[name="title"]')?.focus();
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

  function openTimer() {
    if (view === 'plan') timerHeading.current?.focus();
    else {
      focusTimer.current = true;
      setView('plan');
    }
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
      if (error !== CANCELLED) setError(String(error));
      return false;
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  /** Só um cronômetro conta por vez. Se o outro espaço estiver contando, a pessoa decide. */
  async function apply(action: Action) {
    const send = (pauseOther: boolean) => tauri!.core.invoke<Snapshot>('apply', { action, space, pauseOther });
    try {
      return await send(false);
    } catch (error) {
      if (error !== OTHER_RUNNING) throw error;
    }
    const accepted = await new Promise<boolean>((resolve) => setTakeover(() => resolve));
    setTakeover(undefined);
    if (!accepted) throw CANCELLED;
    return send(true);
  }

  const act = (action: Action) => run(async () => receive(await apply(action)));

  const pauseOther = (other: Space) =>
    run(async () =>
      receive(
        await tauri!.core.invoke<Snapshot>('apply', { action: { type: 'pause' }, space: other, pauseOther: false }),
      ),
    );

  function openSpace(target: Space, timer = false) {
    // Um formulário aberto pertence ao espaço em que começou.
    if (target === space || editor || review || lessonForm) return;
    void run(async () => {
      const value = await tauri!.core.invoke<Snapshot>('snapshot', { space: target });
      try {
        localStorage.setItem('horas.space', target);
      } catch {
        /* A escolha vale para a janela aberta. */
      }
      open({ space: target, snapshot: value, view: timer ? 'plan' : view, timer });
    });
  }

  const showSession = useEffectEvent((target: Space) => {
    if (target === space) openTimer();
    else openSpace(target, true);
  });

  const changeLesson = (change: LessonChange) => run(() => lessons.change(change));

  async function markLesson(lesson: Lesson, state: LessonState) {
    if (!snapshot || !lessons.reply) return;
    const reply = lessons.reply;
    const session = lessonSession(snapshot.data, lesson);
    if (!(await run(() => lessons.change(recordLesson(reply, lesson, state))))) return;
    if (session) {
      setNotice(
        session.lesson?.adopted
          ? 'A sessão continua no estudo, sem a marca de aula.'
          : `${duration(sessionTime(session))} de aula saíram do estudo de ${dayLabel(session.day)}.`,
      );
    }
    lessonHeading.current?.focus();
  }

  function openLesson(form: LessonForm) {
    setError('');
    setLessonForm(form);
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

  const { data, interrupted, other } = snapshot;
  const otherRunning = !!other && !other.interrupted;
  const reviewDays = snapshot.review_days;

  const selected = day ?? today;
  const active = data.active;
  const current = data.sessions.find((s) => s.id === active?.session);
  const sessionBar = !!current && (view !== 'plan' || !timerVisible);
  const currentExercise = active?.attempt != null ? current?.attempts[active.attempt]?.exercise : undefined;
  const exerciseTitle = (id?: number) => data.exercises.find((e) => e.id === id)?.title;
  const subjectName = (id: number) => data.subjects.find((s) => s.id === id)?.name ?? '';
  const {
    sessions: daySessions,
    exercises: dayExercises,
    goals,
    goalTasks,
    tasks,
    studyTime,
    dailyTarget,
    timeBySubject,
    timeByExercise,
  } = dayStudy(data, selected, live);
  const dailyMarked = goalMarked(data, selected);
  const goalOutcome = dailyGoalStatus(dailyTarget, studyTime, selected, today, dailyMarked);
  const subjectGoalsMet = goalTasks.filter((task) => task.subject !== null && task.done).length;
  const periodProps = { data, selected, today, live, highlightShiftedStudy };
  const timerState = current
    ? interrupted
      ? 'Sessão interrompida'
      : running
        ? 'Em andamento'
        : 'Em pausa'
    : 'Sem sessão';
  // A próxima sessão herda a data da atual quando ela foi adiantada ou compensada.
  const nextDay = current?.studied_on ? current.day : today;
  const switchBlock = !current
    ? ''
    : interrupted
      ? 'Recupere a sessão interrompida para começar outra.'
      : selected !== nextDay
        ? t('Finalize a sessão aberta para estudar nesta data.')
        : '';
  const subjects = openSubjects(data);
  const reusable = data.exercises.filter(
    (e) => !dayExercises.includes(e) && subjects.some((subject) => subject.id === e.subject),
  );
  const deleting =
    editor?.kind === 'delete_category' ||
    editor?.kind === 'delete_task' ||
    editor?.kind === 'delete_exercise' ||
    editor?.kind === 'delete_session';

  async function startSession({ subject, exercise }: Start, initialSeconds: number, day?: Day) {
    if (!(await act({ type: 'start', subject, exercise, initial_seconds: initialSeconds, day }))) return false;
    dialog.current?.close();
    setAlreadyStudying(false);
    setDay(day === localToday() ? undefined : day);
    timerHeading.current?.focus();
    return true;
  }

  async function prepareStart({ subject, exercise }: Start, day?: Day) {
    if (alreadyStudying) {
      openEditor({ kind: 'start', subject, exercise, day });
      return false;
    }
    return startSession({ subject, exercise }, 0, day);
  }

  function requestStart(start: Start, opener: HTMLButtonElement) {
    opener.focus();
    if (selected !== today) {
      openEditor({ kind: 'confirm_study_day', ...start, day: selected });
    } else {
      void prepareStart(start);
    }
  }

  function requestSwitch(next: Start, opener: HTMLButtonElement) {
    if (!current) return;
    opener.focus();
    openEditor({ kind: 'switch_subject', subject: current.subject, next });
  }

  async function requestExercise(start: Required<Start>, opener: HTMLButtonElement) {
    if (!current) requestStart(start, opener);
    else if (current.subject !== start.subject) requestSwitch(start, opener);
    else if (await act({ type: 'select', exercise: start.exercise })) timerHeading.current?.focus();
  }

  async function completeSession(next?: Start) {
    if (!current) return false;
    return run(async () => {
      const value = await apply({ type: 'finish' });
      receive(value);
      const session = value.data.sessions.find((item) => item.id === current.id);
      if (!session) throw new Error('Sessão finalizada indisponível.');
      setEditor({ kind: 'finish_note', session, next });
    });
  }

  async function skipFinishNote() {
    if (editor?.kind !== 'finish_note') return;
    if (
      editor.next &&
      !(await act({
        type: 'save_session_note',
        id: editor.session.id,
        note: '',
        next_subject: editor.next.subject,
        next_exercise: editor.next.exercise,
      }))
    )
      return;
    dialog.current?.close();
  }

  async function saveEditor(form: HTMLFormElement) {
    if (!editor) return false;
    const values = new FormData(form);
    const get = (key: string) => String(values.get(key) ?? '');
    const title = get('title');
    let action: Action;
    switch (editor.kind) {
      case 'confirm_study_day':
        return prepareStart(editor, editor.day);
      case 'switch_subject':
        return completeSession(editor.next ?? { subject: Number(get('subject')) });
      case 'finish_note':
      case 'session_note':
        action = {
          type: 'save_session_note',
          id: editor.session.id,
          note: get('note'),
          next_subject: editor.kind === 'finish_note' ? editor.next?.subject : undefined,
          next_exercise: editor.kind === 'finish_note' ? editor.next?.exercise : undefined,
        };
        break;
      case 'goal': {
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
      case 'rename_subject':
        action = { type: 'rename_subject', id: editor.subject.id, name: title };
        break;
      case 'archive_subject':
        action = { type: 'archive_subject', id: editor.subject.id };
        break;
      case 'exercise':
        action = { type: 'exercise', day: editor.day, subject: Number(get('subject')), title };
        break;
      case 'reuse':
        action = { type: 'plan_exercise', day: editor.day, id: Number(get('id')) };
        break;
      case 'category':
        action = { type: 'category', name: title };
        break;
      case 'rename_category':
        action = { type: 'rename_category', id: editor.id, name: title };
        break;
      case 'delete_category':
        action = { type: 'delete_category', id: editor.id };
        break;
      case 'task':
      case 'rename_task':
      case 'edit_routine': {
        const result = taskSubmission(editor, values);
        if ('error' in result) {
          setError(result.error);
          const input = form.querySelector<HTMLInputElement>('[name="' + result.field + '"]');
          const section = input?.closest('details');
          if (section) section.open = true;
          input?.focus();
          return false;
        }
        action = result;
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
      case 'rename_exercise':
        action = { type: editor.kind, id: editor.id, title };
        break;
      case 'move_exercise':
      case 'move_task': {
        const destination = parseDayLabel(get('destination'));
        if (!destination) {
          setError('Informe uma data válida no formato DD/MM/AAAA.');
          return false;
        }
        action = { type: editor.kind, id: editor.id, day: editor.day, destination };
        break;
      }
      case 'start':
        return startSession(editor, Number(get('minutes')) * 60, editor.day);
      case 'manual':
        action = {
          type: 'manual',
          day: editor.day,
          subject: Number(get('subject')),
          seconds: Number(get('minutes')) * 60,
        };
        break;
      case 'correction':
        action = {
          type: 'correction',
          id: editor.session.id,
          attempt: editor.attempt,
          seconds: Number(get('minutes')) * 60 + Number(get('seconds')),
        };
        break;
      case 'delete_session':
        action = { type: 'delete_session', id: editor.session.id };
        break;
    }
    if (!(await act(action))) return false;
    dialog.current?.close();
    if (editor.kind === 'delete_session') sessionsHeading.current?.focus();
    if (editor.kind === 'archive_subject') subjectHeading.current?.focus();
    if (editor.kind === 'delete_exercise' || editor.kind === 'move_exercise') exerciseHeading.current?.focus();
    if (
      editor.kind === 'end_routine' ||
      editor.kind === 'skip_routine' ||
      editor.kind === 'delete_category' ||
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

  const taskList = (
    <TaskList
      key={selected}
      data={data}
      tasks={tasks}
      goalTasks={goalTasks}
      selected={selected}
      compact={view !== 'tasks'}
      taskHeading={taskHeading}
      busy={busy}
      openEditor={openEditor}
      act={act}
    />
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
          <dt>{t('Estudado')}</dt>
          <dd className="figures">{studyTime ? duration(studyTime) : '0 min'}</dd>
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
                {dailyGoalLabel(dailyTarget, studyTime, selected, today, dailyMarked)}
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

  return (
    <main className="shell">
      <header className="top">
        <h1 className="brand">
          <img src={appIcon} width="30" height="30" alt="" />
          Horas
        </h1>
        <div className="period-choice space-choice" role="group" aria-label="Espaço">
          {(Object.keys(spaces) as Space[]).map((key) => (
            <button
              key={key}
              type="button"
              ref={key === space ? spaceButton : undefined}
              aria-pressed={key === space}
              disabled={busy}
              onClick={() => openSpace(key)}
            >
              {spaces[key]}
            </button>
          ))}
        </div>
        <nav aria-label="Navegação">
          <button aria-current={view === 'plan' ? 'page' : undefined} onClick={() => setView('plan')}>
            {t('Estudo')}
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
      {error && !editor && !lessonForm && (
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
              act={act}
              {...periodProps}
              destination={calendarDestination}
              openDay={openDate}
              tasksTab={showTasks}
              reviewDays={reviewDays}
              openReview={openReview}
            />
          )}
          {view === 'tracking' && (
            <Tracking {...periodProps} receive={receive} openHistory={(date) => openDate(date, 'history')} />
          )}
          {view === 'history' && (
            <section className="history-view" aria-label="Histórico">
              <header className="period-heading">
                {historyMode === 'sessions' ? (
                  dateTitle
                ) : (
                  <h2 className="period-title" id="history-title">
                    {t('Histórico por exercício')}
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
                    {t('Por exercício')}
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
                        {t('Metas por matéria')}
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
                          const marked = goalMarked(data, selected, goal.subject);
                          const outcome = dailyGoalStatus(target, seconds, selected, today, marked);
                          return (
                            <li key={goal.subject}>
                              <strong>{subjectName(goal.subject)}</strong>
                              <span className="figures">
                                {duration(seconds)} / {duration(target)}
                              </span>
                              <span className="goal-outcome" data-outcome={outcome}>
                                {dailyGoalLabel(target, seconds, selected, today, marked)}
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
              <TaskWeek live={live} data={data} selected={selected} today={today} select={setDay} />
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
                  <StudyTimer
                    data={data}
                    current={current}
                    today={today}
                    running={running}
                    interrupted={interrupted}
                    live={live}
                    timerState={timerState}
                    timerHeading={timerHeading}
                    alreadyStudying={alreadyStudying}
                    setAlreadyStudying={setAlreadyStudying}
                    act={act}
                    finish={() => void completeSession()}
                    switchSubject={(subject) => openEditor({ kind: 'switch_subject', subject })}
                  />
                  <StudySubjects
                    data={data}
                    subjects={subjects}
                    archived={data.subjects.filter((subject) => subject.archived)}
                    heading={subjectHeading}
                    goalTasks={goalTasks}
                    timeBySubject={timeBySubject}
                    day={selected}
                    today={today}
                    current={current?.subject}
                    switchBlock={switchBlock}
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
                    start={(subject, opener) => requestStart({ subject }, opener)}
                    switchTo={(subject, opener) => requestSwitch({ subject }, opener)}
                    move={(id, before) => act({ type: 'move_subject', id, before })}
                    rename={(subject) => openEditor({ kind: 'rename_subject', subject })}
                    archive={(subject) => openEditor({ kind: 'archive_subject', subject })}
                    restore={async (id) => {
                      if (await act({ type: 'restore_subject', id })) subjectHeading.current?.focus();
                    }}
                  />
                </div>
                <div className="surface desk-lists">
                  <LessonsPanel
                    data={data}
                    reply={lessons.reply}
                    warning={lessons.warning}
                    selected={selected}
                    today={today}
                    heading={lessonHeading}
                    open={openLesson}
                    mark={(lesson, state) => void markLesson(lesson, state)}
                  />
                  <section className="desk-list" aria-labelledby="desk-exercises">
                    <div className="between surface-head">
                      <h3 id="desk-exercises" ref={exerciseHeading} tabIndex={-1}>
                        {t('Exercícios')}
                      </h3>
                      {subjects.length > 0 && (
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
                            {t('Novo exercício')}
                          </button>
                        </div>
                      )}
                    </div>
                    {!dayExercises.length && (
                      <p className="muted">
                        {subjects.length
                          ? t('Nenhum exercício planejado.')
                          : t('Adicione uma matéria para criar exercícios.')}
                      </p>
                    )}
                    <PlannedItems
                      items={dayExercises}
                      render={(exercise) => {
                        const time = timeByExercise.get(exercise.id) ?? 0;
                        const sameSubject = current?.subject === exercise.subject;
                        const startLabel = current ? 'Trocar' : studyDayAction(selected, today);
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
                                  <SubjectTag data={data} id={exercise.subject}>
                                    {subjectName(exercise.subject)}
                                  </SubjectTag>
                                  {time > 0 && (
                                    <>
                                      {' '}
                                      · <span className="figures">{duration(time)}</span>
                                    </>
                                  )}
                                </small>
                              </span>
                            </label>
                            {currentExercise === exercise.id ? (
                              <span className="start-current">Atual</span>
                            ) : (
                              !exercise.done &&
                              subjects.some((subject) => subject.id === exercise.subject) && (
                                <button
                                  type="button"
                                  className="subject-start"
                                  disabled={!!current && (interrupted || (!sameSubject && !!switchBlock))}
                                  aria-label={`${startLabel} ${t('exercício')} ${exercise.title}`}
                                  aria-describedby={switchBlock && !sameSubject ? 'switch-block' : undefined}
                                  onClick={(event) =>
                                    void requestExercise(
                                      { subject: exercise.subject, exercise: exercise.id },
                                      event.currentTarget,
                                    )
                                  }
                                >
                                  {startLabel}
                                </button>
                              )
                            )}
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
              running={running || otherRunning}
              timerState={timerState}
              sessions={data.sessions.length}
              subjects={data.subjects.length}
              exercises={data.exercises.length}
              backup={() =>
                void run(async () => setNotice(`Backup salvo em ${await tauri!.core.invoke<string>('backup')}`))
              }
              restore={() =>
                void run(async () => {
                  const value = await tauri!.core.invoke<[Snapshot, boolean] | null>('restore');
                  if (value) {
                    receive(value[0]);
                    void lessons.reload();
                    setNotice(
                      value[1]
                        ? 'Backup restaurado.'
                        : 'Backup restaurado em Estudo. O arquivo não tem dados do Trabalho, que continua como estava.',
                    );
                  }
                })
              }
            />
          )}
        </div>
      </fieldset>
      {other && (otherRunning || !sessionBar) && (
        <OtherSessionBar
          other={other}
          disabled={busy}
          toggle={() => void pauseOther(other.space)}
          open={() => openSpace(other.space, true)}
        />
      )}
      {current && sessionBar && !otherRunning && (
        <SessionBar
          subject={
            <SubjectTag data={data} id={current.subject}>
              {subjectName(current.subject)}
            </SubjectTag>
          }
          exercise={exerciseTitle(currentExercise)}
          elapsed={sessionTime(current, active, live)}
          running={running}
          interrupted={interrupted}
          timerState={timerState}
          disabled={busy}
          toggle={() => void act({ type: running ? 'pause' : 'resume' })}
          open={openTimer}
        />
      )}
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
      {lessonForm && (
        <LessonDialog
          form={lessonForm}
          data={data}
          reply={lessons.reply}
          today={today}
          busy={busy}
          error={error}
          setError={setError}
          open={openLesson}
          close={() => {
            setError('');
            setLessonForm(undefined);
            lessonHeading.current?.focus();
          }}
          change={changeLesson}
          act={async (action) => {
            if (!(await act(action))) return false;
            await lessons.reload();
            return true;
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
          setError('');
          setEditor(undefined);
        }}
        onCancel={(event) => {
          if (busy) event.preventDefault();
          else if (editor?.kind === 'finish_note' && editor.next) {
            // A troca já foi confirmada. Dispensar a anotação não pode deixar o cronômetro parado.
            event.preventDefault();
            void skipFinishNote();
          }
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
                    subject: t('Nova matéria'),
                    rename_subject: t('Renomear matéria'),
                    archive_subject: t('Arquivar matéria?'),
                    exercise: t('Novo exercício'),
                    reuse: t('Reaproveitar exercício'),
                    skip_routine: 'Retirar deste dia?',
                    end_routine: 'Encerrar repetição?',
                    category: 'Nova categoria',
                    rename_category: 'Renomear categoria',
                    delete_category: 'Excluir categoria?',
                    task: 'Novo afazer',
                    delete_exercise: t('Excluir exercício?'),
                    delete_task: 'Excluir afazer?',
                    rename_exercise: t('Editar exercício'),
                    rename_task: 'Editar afazer',
                    edit_routine: 'Editar repetição',
                    move_exercise: t('Mover exercício'),
                    move_task: 'Mover afazer',
                    confirm_study_day:
                      editor.kind === 'confirm_study_day' ? `${studyDayAction(editor.day, today)} ${t('estudo')}?` : '',
                    start: t('Quanto tempo você já estudou?'),
                    switch_subject:
                      editor.kind === 'switch_subject' && editor.next
                        ? `Trocar para ${subjectName(editor.next.subject)}?`
                        : t('Trocar matéria'),
                    finish_note: t('O que você estudou?'),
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
              onChange={(editor.kind === 'goal' || isTaskForm(editor.kind)) && error ? () => setError('') : undefined}
            >
              {editor.kind === 'confirm_study_day' ? (
                <p id="study-day-explanation">
                  {t('O estudo de')} <strong>{subjectName(editor.subject)}</strong> começa agora. O tempo vai contar
                  para <time dateTime={editor.day}>{dayLabel(editor.day)}</time> e para as metas desse dia.
                </p>
              ) : editor.kind === 'switch_subject' ? (
                <>
                  <p>A sessão de {subjectName(editor.subject)} termina ao confirmar a troca.</p>
                  {current?.studied_on && current.day !== today && (
                    <p>A próxima sessão também conta para {dayLabel(current.day)}.</p>
                  )}
                  {!editor.next ? (
                    <Subjects subjects={subjects.filter((subject) => subject.id !== editor.subject)} />
                  ) : (
                    editor.next.exercise !== undefined && (
                      <p>
                        A próxima começa em <strong>{exerciseTitle(editor.next.exercise)}</strong>.
                      </p>
                    )
                  )}
                </>
              ) : editor.kind === 'finish_note' || editor.kind === 'session_note' ? (
                <>
                  <p className="muted">
                    {subjectName(editor.session.subject)} · {dayLabel(editor.session.day)} ·{' '}
                    {duration(sessionTime(editor.session))}
                  </p>
                  {editor.kind === 'finish_note' && editor.next && (
                    <p>
                      {t('Próxima matéria:')} <strong>{subjectName(editor.next.subject)}</strong>
                      {editor.next.exercise !== undefined && ` · ${exerciseTitle(editor.next.exercise)}`}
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
              ) : editor.kind === 'rename_subject' ? (
                <>
                  <label>
                    Nome
                    <input name="title" maxLength={160} defaultValue={editor.subject.name} required />
                  </label>
                  <p className="muted">O nome muda em todas as datas e no Histórico.</p>
                </>
              ) : editor.kind === 'archive_subject' ? (
                <>
                  <p>
                    <strong>{editor.subject.name}</strong> sai da lista. {t('O tempo estudado')} continua no Histórico e
                    no Acompanhamento.
                  </p>
                  <p>
                    {t(
                      'As metas da matéria terminam hoje e os exercícios pendentes saem do plano. Ao reativar, defina tudo de novo.',
                    )}
                  </p>
                  {data.teachers?.some((link) => link.subject === editor.subject.id) && (
                    <p>As próximas aulas deixam de somar no estudo.</p>
                  )}
                </>
              ) : editor.kind === 'delete_category' ? (
                <p>Excluir “{editor.title}”? Os afazeres ficarão sem categoria.</p>
              ) : editor.kind === 'rename_category' ? (
                <label>
                  Nome
                  <input name="title" maxLength={160} defaultValue={editor.title} required />
                </label>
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
                <TaskFields categories={data.categories ?? []} task={editor.task} day={editor.task.day} />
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
                  <Subjects subjects={subjects} />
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
                <TaskFields categories={data.categories ?? []} day={editor.day} initial={editor.fromReview} />
              ) : editor.kind === 'reuse' ? (
                <label>
                  {t('Exercício')}
                  <select name="id" required defaultValue="">
                    <option value="" disabled>
                      {t('Selecionar exercício')}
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
                  {editor.kind === 'exercise' && <Subjects subjects={subjects} />}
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
                    {editor.next ? 'Pular e iniciar' : 'Pular'}
                  </button>
                  <button className="primary">{editor.next ? 'Salvar e iniciar' : 'Salvar'}</button>
                </div>
              ) : editor.kind === 'confirm_study_day' ? (
                <div className="inline editor-actions">
                  <button type="button" onClick={() => dialog.current?.close()}>
                    Cancelar
                  </button>
                  <button type="button" onClick={() => void prepareStart(editor)}>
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
                        : editor.kind === 'archive_subject'
                          ? 'Arquivar'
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
      {takeover && other && (
        <dialog
          ref={takeoverDialog}
          className="desk-editor"
          aria-labelledby="takeover-title"
          aria-describedby="takeover-explanation"
          onCancel={(event) => {
            event.preventDefault();
            takeover(false);
          }}
        >
          <div className="editor-form">
            <h2 id="takeover-title">Pausar {spaces[other.space]}?</h2>
            <fieldset>
              <p id="takeover-explanation">
                A sessão de <strong>{other.subject}</strong> está em andamento em {spaces[other.space]}. O Horas conta
                um cronômetro por vez.
              </p>
              <div className="inline editor-actions">
                <button type="button" onClick={() => takeover(false)}>
                  Cancelar
                </button>
                <button type="button" className="primary" onClick={() => takeover(true)}>
                  Pausar e continuar
                </button>
              </div>
            </fieldset>{' '}
          </div>
        </dialog>
      )}
    </main>
  );
}

function Spaces() {
  const [opened, setOpened] = useState<Opened>(() => ({
    space: readPreference('horas.space') === 'work' ? 'work' : 'study',
  }));
  return (
    <SpaceContext value={opened.space}>
      <App key={opened.space} opened={opened} open={setOpened} />
    </SpaceContext>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Spaces />
    <AlarmDialog />
  </StrictMode>,
);
