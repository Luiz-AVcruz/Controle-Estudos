import { LessonsReport } from './lessons-view';
import { useAppointments, appointmentLabel, appointmentStatus, type Appointment } from './finance';
import { GoalCheckbox, taskCompletion } from './tasks';
import type { TaskToggle } from './task-form';
import { readPreference } from './settings';
import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, FormEvent, KeyboardEvent } from 'react';
import {
  MAX_DAY,
  MIN_DAY,
  asUTC,
  calendarActivity,
  calendarTasks,
  calendarWeeks,
  clampDay,
  dayLabel,
  dayGoalsStatus,
  dailyGoalLabel,
  goalMarked,
  goalPace,
  goalPaceLabel,
  goalPaceStatus,
  dayStudy,
  duration,
  monthLabel,
  openSubjects,
  parseDayLabel,
  periodBuckets,
  periodRange,
  previousRange,
  rangeLabel,
  shift,
  shiftMonth,
  startOfMonth,
  startOfWeek,
  studyDateNote,
  studyProgress,
  studyReport,
  subjectStudy,
  sum,
  totalDuration,
  subjectShares,
  subjectTimeByDay,
} from './study';
import { SpaceContext, speech, useSay, type Say } from './space';
import { SubjectShares, SubjectTag } from './subject-tag';
import type { Data, Day, GoalPace, GoalTask, Period } from './study';
import './periods.css';

const weekdays = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];
const fullWeekdays = [
  'Segunda-feira',
  'Terça-feira',
  'Quarta-feira',
  'Quinta-feira',
  'Sexta-feira',
  'Sábado',
  'Domingo',
];
const dayNumber = (day: Day) => asUTC(day).getUTCDate();

function compactTime(seconds: number, short = false) {
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return short ? `${minutes}m` : `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours}h${String(rest).padStart(2, '0')}` : `${hours} h`;
}

function PeriodNavigation({
  date,
  period,
  today,
  onChange,
}: {
  date: Day;
  period: Period;
  today: Day;
  onChange: (day: Day) => void;
}) {
  const { start, end } = periodRange(date, period);
  const month = period === 'month';
  function move(amount: number) {
    onChange(clampDay(month ? shiftMonth(date, amount) : shift(date, amount * 7)));
  }
  return (
    <div className="period-navigation" role="group" aria-label="Navegar por período">
      <div className="date-stepper">
        <button
          type="button"
          aria-label={month ? 'Mês anterior' : 'Semana anterior'}
          disabled={start <= MIN_DAY}
          onClick={() => move(-1)}
        >
          ‹
        </button>
        <button
          type="button"
          aria-label={month ? 'Próximo mês' : 'Próxima semana'}
          disabled={end > MAX_DAY}
          onClick={() => move(1)}
        >
          ›
        </button>
      </div>
      <button type="button" className="text-action period-current" onClick={() => onChange(today)}>
        {month ? 'Mês atual' : 'Semana atual'}
      </button>
    </div>
  );
}

type PeriodViewProps = { data: Data; selected: Day; today: Day; live: number; highlightShiftedStudy: boolean };

type CalendarAction = (action: TaskToggle | { type: 'toggle_exercise'; day: Day; id: number }) => Promise<boolean>;
type CalendarDestination = 'plan' | 'tasks' | 'history';

export function Calendar({
  data,
  selected,
  today,
  live,
  highlightShiftedStudy,
  destination,
  tasksTab,
  act,
  openDay,
  reviewDays,
  openReview,
}: PeriodViewProps & {
  destination: CalendarDestination;
  tasksTab: boolean;
  act: CalendarAction;
  openDay: (day: Day, destination: CalendarDestination) => void;
  reviewDays: readonly Day[];
  openReview: (day: Day, opener: HTMLButtonElement) => void;
}) {
  const space = useContext(SpaceContext);
  const t = speech[space];
  const [studies, setStudies] = useState(() => readPreference('horas.calendar-studies') !== 'false');
  const [finance, setFinance] = useState(() => readPreference('horas.calendar-finance') !== 'false');
  const [tasks, setTasks] = useState(() => readPreference('horas.calendar-tasks') === 'true');
  useEffect(() => {
    try {
      localStorage.setItem('horas.calendar-studies', String(studies));
      localStorage.setItem('horas.calendar-finance', String(finance));
      localStorage.setItem('horas.calendar-tasks', String(tasks));
    } catch {
      /* Os filtros continuam disponíveis neste calendário. */
    }
  }, [studies, tasks, finance]);
  const [month, setMonth] = useState(() => startOfMonth(selected));
  const [focused, setFocused] = useState(selected);
  const [previewDay, setPreviewDay] = useState(selected);
  const title = useRef<HTMLHeadingElement>(null);
  const grid = useRef<HTMLTableElement>(null);
  const moveFocus = useRef(false);
  const weeks = calendarWeeks(month);
  const range = { start: weeks[0][0], end: shift(weeks[weeks.length - 1][6], 1) };
  // As datas do Finanças pertencem ao estudo.
  const appointments = useAppointments(range.start, range.end, finance && space === 'study');
  const available = appointments.available && space === 'study';
  const { items } = appointments;
  const warning = space === 'study' ? appointments.warning : '';
  const showFinance = available && finance;
  const hasKey = studies || tasks || (showFinance && !warning);
  const activity = studies ? calendarActivity(data, range, live) : null;
  const times = activity && subjectTimeByDay(data, range, live);
  const busiest = Math.max(1, ...(activity?.timeByDay.values() ?? []));
  const primary =
    tasks && !studies ? (tasksTab ? 'tasks' : 'plan') : studies && destination === 'tasks' ? 'plan' : destination;
  const reviewed = new Set(reviewDays);

  useLayoutEffect(() => {
    title.current?.focus({ preventScroll: true });
  }, []);

  useLayoutEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    grid.current?.querySelector<HTMLButtonElement>(`[data-day="${focused}"]`)?.focus();
  }, [focused, month]);

  function showDate(day: Day) {
    setMonth(startOfMonth(day));
    setFocused(day);
    setPreviewDay(day);
  }

  function jumpToDate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const field = event.currentTarget.elements.namedItem('date') as HTMLInputElement;
    const day = parseDayLabel(field.value);
    if (!day) {
      field.setCustomValidity('Use uma data válida no formato DD/MM/AAAA.');
      field.reportValidity();
      return;
    }
    showDate(day);
    field.value = '';
  }

  function onDayKey(event: KeyboardEvent<HTMLButtonElement>, day: Day) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    let next: Day;
    switch (event.key) {
      case 'ArrowLeft':
        next = shift(day, -1);
        break;
      case 'ArrowRight':
        next = shift(day, 1);
        break;
      case 'ArrowUp':
        next = shift(day, -7);
        break;
      case 'ArrowDown':
        next = shift(day, 7);
        break;
      case 'Home':
        next = startOfWeek(day);
        break;
      case 'End':
        next = shift(startOfWeek(day), 6);
        break;
      case 'PageUp':
        next = shiftMonth(day, -1);
        break;
      case 'PageDown':
        next = shiftMonth(day, 1);
        break;
      default:
        return;
    }
    event.preventDefault();
    next = clampDay(next);
    if (next === day) return;
    moveFocus.current = true;
    showDate(next);
  }

  return (
    <div className="calendar-layout">
      <header className="period-heading">
        <h2 id="calendar-title" className="period-title" aria-live="polite" ref={title} tabIndex={-1}>
          {monthLabel(month)}
        </h2>
        <div className="calendar-filters" role="group" aria-label="Mostrar no calendário">
          <label className="timer-switch">
            <input type="checkbox" role="switch" checked={studies} onChange={(e) => setStudies(e.target.checked)} />
            {t('Estudos')}
          </label>
          <label className="timer-switch">
            <input type="checkbox" role="switch" checked={tasks} onChange={(e) => setTasks(e.target.checked)} />
            Afazeres
          </label>
          {available && (
            <label className="timer-switch">
              <input type="checkbox" role="switch" checked={finance} onChange={(e) => setFinance(e.target.checked)} />
              Serviços
            </label>
          )}
        </div>
        <PeriodNavigation date={month} period="month" today={today} onChange={showDate} />
      </header>
      <section className="period-view" aria-labelledby="calendar-title">
        {warning && (
          <p role="alert" className="preference-error">
            Finanças · {warning}
          </p>
        )}
        <table
          className="calendar-grid"
          data-combined={(studies && tasks) || undefined}
          role="grid"
          aria-labelledby="calendar-title"
          aria-describedby={hasKey ? 'calendar-key' : undefined}
          ref={grid}
        >
          <thead>
            <tr>
              {weekdays.map((label, i) => (
                <th key={label} scope="col" aria-label={fullWeekdays[i]}>
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {weeks.map((week) => (
              <tr key={week[0]}>
                {week.map((day, column) => {
                  const appointments = items?.filter((item) => item.day === day && !item.missed) ?? [];
                  const counts = tasks ? calendarTasks(data, day, today, live) : null;
                  const seconds = activity?.timeByDay.get(day) ?? 0;
                  const goals = studies ? studyProgress(data, day, live).goalTasks : [];
                  const goalsStatus = dayGoalsStatus(goals, day, today);
                  const goalsLabel =
                    goalsStatus === 'pending' && day > today && !seconds
                      ? goals.length === 1
                        ? 'Meta planejada'
                        : `${goals.length} metas planejadas`
                      : goalsStatus === 'pending' && goals.length === 1
                        ? 'Meta em andamento'
                        : goalsStatus
                          ? goalsMetLabel(goals)
                          : '';
                  const planned = activity?.plannedDays.has(day);
                  const hasReview = studies && reviewed.has(day);
                  const current = day === today;
                  const unavailable = day < MIN_DAY || day > MAX_DAY;
                  const description = [
                    `${fullWeekdays[column]}, ${dayLabel(day)}`,
                    seconds > 0 ? `${t('Tempo estudado')} ${duration(seconds)}` : '',
                    goalsLabel,
                    planned ? t('Estudo planejado') : '',
                    counts?.total ? counts.done + ' de ' + counts.total + ' afazeres concluídos' : '',
                    hasReview ? 'Revisão do dia salva' : '',
                    ...appointments.map((item) => appointmentLabel(item) + ', ' + appointmentStatus(item)),
                  ]
                    .filter(Boolean)
                    .join('. ');
                  return (
                    <td
                      key={day}
                      aria-selected={day === previewDay}
                      data-outside={startOfMonth(day) !== month || undefined}
                    >
                      <button
                        className="calendar-day"
                        type="button"
                        data-day={day}
                        tabIndex={day === focused ? 0 : -1}
                        aria-label={description}
                        aria-current={current ? 'date' : undefined}
                        title={description}
                        disabled={unavailable}
                        onFocus={() => setFocused(day)}
                        onKeyDown={(event) => onDayKey(event, day)}
                        onClick={() => setPreviewDay(day)}
                      >
                        <span className="calendar-date-line" aria-hidden="true">
                          <span className="calendar-date">{dayNumber(day)}</span>
                          {goalsStatus === 'met' && <span className="target-mark target-met">✓</span>}
                          {goalsStatus === 'partial' && <span className="target-mark target-partial" />}
                          {goalsStatus === 'missed' && <span className="target-mark target-missed">−</span>}
                        </span>
                        {(planned || hasReview) && (
                          <span className="calendar-marks" aria-hidden="true">
                            {planned && <span className="plan-mark" />}
                            {hasReview && <span className="review-mark" />}
                          </span>
                        )}
                        {appointments.length > 0 && (
                          <span className="calendar-appointments" aria-hidden="true">
                            {appointments.some((item) => !item.done) && <i className="appointment-mark" />}
                            {appointments.some((item) => item.done) && <i className="appointment-mark done" />}
                            <span>
                              {appointments.length === 1 ? appointments[0].name : appointments.length + ' itens'}
                            </span>
                          </span>
                        )}
                        {seconds > 0 && (
                          <span
                            className="calendar-shares"
                            aria-hidden="true"
                            style={{ width: `${Math.max(12, (100 * seconds) / busiest)}%` }}
                          >
                            <SubjectShares
                              data={data}
                              shares={subjectShares(times!, { start: day, end: shift(day, 1) })}
                            />
                          </span>
                        )}
                        <span className="calendar-values">
                          {seconds > 0 && (
                            <span className="calendar-duration" aria-hidden="true">
                              {compactTime(seconds, tasks)}
                            </span>
                          )}
                          {!!counts?.total && (
                            <span className="calendar-count figures" aria-hidden="true">
                              {counts.done}/{counts.total}
                            </span>
                          )}
                        </span>
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        {hasKey && (
          <p className="calendar-key" id="calendar-key">
            {studies && (
              <>
                <span>
                  <span className="plan-mark" aria-hidden="true" /> {t('Estudo planejado')}
                </span>
                {reviewDays.length > 0 && (
                  <span>
                    <span className="review-mark" aria-hidden="true" /> Revisão do dia
                  </span>
                )}
                <span>
                  <span className="target-mark target-met" aria-hidden="true">
                    ✓
                  </span>{' '}
                  Metas cumpridas
                </span>
                <span>
                  <span className="target-mark target-partial" aria-hidden="true" /> Parte das metas
                </span>
                <span>
                  <span className="target-mark target-missed" aria-hidden="true">
                    −
                  </span>{' '}
                  Metas não cumpridas
                </span>
              </>
            )}
            {tasks && <span>Afazeres · concluídos / total</span>}
            {showFinance && !warning && (
              <>
                <span>
                  <i className="appointment-mark" aria-hidden="true" />
                  Serviço previsto
                </span>
                <span>
                  <i className="appointment-mark done" aria-hidden="true" />
                  Realizado
                </span>
              </>
            )}
          </p>
        )}
        <form className="calendar-jump" onSubmit={jumpToDate}>
          <label htmlFor="calendar-date-entry">Ir para</label>
          <input
            id="calendar-date-entry"
            name="date"
            placeholder="DD/MM/AAAA"
            size={12}
            maxLength={10}
            required
            onInput={(event) => event.currentTarget.setCustomValidity('')}
          />
          <button type="submit" className="text-action">
            Ver data
          </button>
        </form>
      </section>
      <div className="calendar-side">
        <CalendarPreview
          appointments={items?.filter((item) => item.day === previewDay)}
          act={act}
          data={data}
          day={previewDay}
          today={today}
          live={live}
          highlightShiftedStudy={highlightShiftedStudy}
          studies={studies}
          showTasks={tasks}
          primary={primary}
          tasksTab={tasksTab}
          open={(view) => openDay(previewDay, view)}
          hasReview={reviewed.has(previewDay)}
          openReview={(opener) => openReview(previewDay, opener)}
        />
      </div>
    </div>
  );
}

function goalsMetLabel(goals: GoalTask[]) {
  const done = goals.filter((goal) => goal.done).length;
  if (goals.length === 1) return done ? 'Meta cumprida' : 'Meta não cumprida';
  return `${done} de ${goals.length} metas cumpridas`;
}

function CalendarPreview({
  appointments,
  data,
  day,
  today,
  live,
  highlightShiftedStudy,
  open,
  studies,
  showTasks,
  primary,
  tasksTab,
  act,
  hasReview,
  openReview,
}: {
  appointments?: Appointment[];
  data: Data;
  day: Day;
  today: Day;
  live: number;
  highlightShiftedStudy: boolean;
  open: (view: CalendarDestination) => void;
  studies: boolean;
  showTasks: boolean;
  primary: CalendarDestination;
  tasksTab: boolean;
  act: CalendarAction;
  hasReview: boolean;
  openReview: (opener: HTMLButtonElement) => void;
}) {
  const t = useSay();
  const { goals, goalTasks, exercises, tasks, studyTime, dailyTarget, timeBySubject, sessions } = dayStudy(
    data,
    day,
    live,
  );
  const subjects = data.subjects.filter(
    (subject) => timeBySubject.has(subject.id) || goals.some((goal) => goal.subject === subject.id),
  );
  const allTasks = [...tasks, ...goalTasks];
  const daily = goalTasks.find((goal) => goal.subject === null);
  const onlySubjectGoals = !daily && goalTasks.length > 0;

  return (
    <section className="calendar-preview" aria-labelledby="preview-date">
      <header className="preview-header">
        <p>{studies || showTasks || appointments ? 'Resumo do dia' : 'Data selecionada'}</p>
        <h3 id="preview-date" aria-live="polite">
          <time dateTime={day}>{dayLabel(day, true)}</time>
        </h3>
      </header>
      {(!appointments || studies || showTasks) && (
        <div className="preview-actions">
          <button type="button" className="primary" onClick={() => open(primary)}>
            {primary === 'tasks'
              ? 'Abrir em Afazeres'
              : primary === 'history'
                ? 'Abrir no Histórico'
                : t('Abrir em Estudo')}
          </button>
          {studies && showTasks && tasksTab && (
            <button type="button" onClick={() => open('tasks')}>
              Abrir em Afazeres
            </button>
          )}
          {studies && (
            <button
              type="button"
              className="review-trigger text-action"
              data-reviewed={hasReview || undefined}
              onClick={(event) => openReview(event.currentTarget)}
            >
              {hasReview ? 'Ver revisão' : 'Revisar dia'}
            </button>
          )}
        </div>
      )}
      {appointments && (
        <div className="preview-services">
          <p className="preview-task-total">Aulas e serviços</p>
          {appointments.length === 0 ? (
            <small className="muted">Nenhum serviço nesta data.</small>
          ) : (
            <ul className="preview-items" role="list">
              {appointments.map((item, index) => (
                <li key={index}>
                  <span>{appointmentLabel(item)}</span>
                  <small>
                    {!item.missed && (
                      <i className={'appointment-mark' + (item.done ? ' done' : '')} aria-hidden="true" />
                    )}
                    {appointmentStatus(item)}
                  </small>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {studies && (
        <>
          <dl className="preview-totals">
            <div>
              <dt>{t('Estudado')}</dt>
              <dd className="figures">{duration(studyTime)}</dd>
            </div>
            <div>
              <dt>
                {showTasks && daily ? (
                  <label className="preview-goal">
                    <GoalCheckbox goal={daily} day={day} act={act} />
                    Meta do dia
                  </label>
                ) : (
                  <>{onlySubjectGoals ? t('Metas por matéria') : 'Meta do dia'}</>
                )}
              </dt>
              <dd className={goalTasks.length ? 'figures' : 'muted'}>
                {dailyTarget
                  ? duration(dailyTarget)
                  : onlySubjectGoals
                    ? `${goalTasks.filter((goal) => goal.done).length} de ${goalTasks.length} cumpridas`
                    : 'Sem meta definida'}
              </dd>
              {dailyTarget > 0 && (
                <dd className="preview-goal-status">
                  {dailyGoalLabel(dailyTarget, studyTime, day, today, goalMarked(data, day))}
                </dd>
              )}
            </div>
          </dl>
          {highlightShiftedStudy && sessions.some((session) => session.studied_on) && (
            <p className="preview-study-note muted">{t('Inclui estudo feito em outra data.')}</p>
          )}

          {subjects.length > 0 && (
            <ul className="preview-items" role="list" aria-label={t('Matérias do dia')}>
              {subjects.map((subject) => {
                const goal = goalTasks.find((entry) => entry.subject === subject.id);
                const target = goal?.target ?? 0;
                const studied = timeBySubject.get(subject.id) ?? 0;
                return (
                  <li key={subject.id}>
                    <span>
                      {showTasks && goal ? (
                        <label className="preview-goal">
                          <GoalCheckbox goal={goal} day={day} act={act} />
                          {subject.name}
                        </label>
                      ) : (
                        <SubjectTag data={data} id={subject.id}>
                          {subject.name}
                        </SubjectTag>
                      )}
                      {target > 0 && (
                        <small>
                          Meta de {duration(target)} ·{' '}
                          {dailyGoalLabel(target, studied, day, today, goalMarked(data, day, subject.id))}
                        </small>
                      )}
                    </span>
                    <strong className="figures">{duration(studied)}</strong>
                  </li>
                );
              })}
            </ul>
          )}
          {exercises.length > 0 && (
            <ul className="preview-items preview-checklist" role="list" aria-label={t('Exercícios')}>
              {exercises.map((exercise) => (
                <li key={exercise.id}>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={!!exercise.done}
                      onChange={() => void act({ type: 'toggle_exercise', day, id: exercise.id })}
                    />
                    <span>
                      <span className="item-title">{exercise.title}</span>
                      <small>
                        <SubjectTag data={data} id={exercise.subject}>
                          {data.subjects.find((subject) => subject.id === exercise.subject)?.name ?? t('Exercício')}
                        </SubjectTag>
                      </small>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {showTasks && (
        <>
          <p className="preview-task-total">
            {allTasks.length
              ? `Afazeres concluídos · ${allTasks.filter((t) => t.done).length} de ${allTasks.length}`
              : 'Nenhum afazer para este dia.'}
          </p>
          {studies && goalTasks.length > 0 && <small className="muted">Inclui as metas acima.</small>}
          {(tasks.length > 0 || (!studies && goalTasks.length > 0)) && (
            <ul className="preview-items preview-checklist" role="list" aria-label="Afazeres">
              {!studies &&
                goalTasks.map((goal) => (
                  <li key={'goal-' + goal.subject}>
                    <label className="check">
                      <GoalCheckbox goal={goal} day={day} act={act} />
                      <span>
                        <span className="item-title">{goal.title}</span>
                        <small>{goal.studied >= goal.target ? 'Cumprida por tempo' : t('Meta de estudo')}</small>
                      </span>
                    </label>
                  </li>
                ))}
              {tasks.map((task) => {
                const { checkbox, action } = taskCompletion(task, day);
                const detail =
                  checkbox.disabled && task.completed_on
                    ? 'Concluído em ' + dayLabel(task.completed_on)
                    : task.timing?.time;
                return (
                  <li key={task.id}>
                    <label className="check">
                      <input type="checkbox" {...checkbox} onChange={() => void act(action)} />
                      <span>
                        <span className="item-title">{task.title}</span>
                        {detail && <small>{detail}</small>}
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

function StudyChart({
  data,
  live,
  subject,
  range,
  period,
  timeByDay,
}: {
  data: Data;
  live: number;
  subject?: number;
  range: ReturnType<typeof periodRange>;
  period: Period;
  timeByDay: Map<Day, number>;
}) {
  const t = useSay();
  const days = [...timeByDay];
  const times = subjectTimeByDay(data, range, live, subject);
  const bars = periodBuckets(range, period).map((bucket, i) => {
    const last = shift(bucket.end, -1);
    const firstNumber = dayNumber(bucket.start);
    return {
      ...bucket,
      label:
        period === 'week'
          ? `${weekdays[i]} ${firstNumber}`
          : bucket.start === last
            ? String(firstNumber)
            : `${firstNumber}–${dayNumber(last)}`,
      seconds: sum(days.filter(([day]) => bucket.start <= day && day < bucket.end).map(([, time]) => time)),
    };
  });
  const maximum = Math.max(...bars.map((bar) => bar.seconds));
  const step = maximum >= 3600 ? 1800 : maximum >= 600 ? 300 : maximum >= 60 ? 60 : 15;
  const ceiling = Math.ceil(maximum / (2 * step)) * 2 * step;
  return (
    <figure className="study-chart" aria-labelledby="chart-title">
      <figcaption>
        <h3 id="chart-title">{t(period === 'week' ? 'Estudo por dia' : 'Estudo por semana')}</h3>
      </figcaption>
      {maximum ? (
        <div className="chart-frame">
          <div className="chart-axis" aria-hidden="true">
            <span>{compactTime(ceiling)}</span>
            <span>{compactTime(ceiling / 2)}</span>
            <span>0</span>
          </div>
          <ol className="chart-bars" role="list">
            {bars.map((bar) => {
              const dates = period === 'week' ? dayLabel(bar.start, true) : rangeLabel(bar);
              const shares = subjectShares(times, bar);
              const parts = shares.map(([id, seconds]) => {
                const name = data.subjects.find((entry) => entry.id === id)?.name;
                return `${name}, ${duration(seconds)}`;
              });
              const detail = parts.length > 1 ? ` ${parts.join('; ')}.` : '';
              const exact = `${dates}. ${duration(bar.seconds)} ${t('estudados')}.${detail}`;
              return (
                <li key={bar.start} title={exact}>
                  <span className="chart-track" aria-hidden="true">
                    <span
                      className="chart-fill"
                      style={{ '--bar-size': `${(100 * bar.seconds) / ceiling}%` } as CSSProperties}
                    >
                      <SubjectShares data={data} shares={shares} />
                    </span>
                  </span>
                  <span className="chart-period" aria-hidden="true">
                    {bar.label}
                  </span>
                  <span className="chart-value" aria-hidden="true">
                    {bar.seconds ? compactTime(bar.seconds) : '—'}
                  </span>
                  <span className="sr-only">{exact}</span>
                </li>
              );
            })}
          </ol>
        </div>
      ) : (
        <p className="muted">{t('Nenhum estudo registrado no período.')}</p>
      )}
    </figure>
  );
}

type Range = ReturnType<typeof periodRange>;

function comparisonLabel(
  data: Data,
  range: Range,
  period: Period,
  today: Day,
  studied: number,
  live: number,
  t: Say,
  subject?: number,
) {
  const previous = previousRange(range, period, today);
  if (!previous) return;
  const before = studyReport(data, previous, live, subject).studied;
  const [name, article] = period === 'week' ? ['semana', 'na'] : ['mês', 'no'];
  const reference = `${article} ${name} anterior${range.end > today ? ' até este dia' : ''}`;
  if (!before) return `${t('Sem estudo')} ${reference}`;
  const difference = studied - before;
  if (Math.abs(difference) < 60) return `Igual ao tempo ${reference}`;
  return `${totalDuration(Math.abs(difference))} a ${difference > 0 ? 'mais' : 'menos'} que ${reference}`;
}

function exerciseCount({ attempted, completed }: { attempted: number; completed: number }, t: Say) {
  const parts = [
    attempted && `${attempted} ${t(attempted === 1 ? 'tentado' : 'tentados')}`,
    completed && `${completed} ${t(completed === 1 ? 'concluído' : 'concluídos')}`,
  ].filter(Boolean);
  return parts.length ? parts.join(', ') : '—';
}

function GoalTotal({ title, pace, range, today }: { title: string; pace?: GoalPace; range: Range; today: Day }) {
  const partial = pace && pace.due > 0 && pace.due < pace.planned;
  return (
    <div>
      <dt>{title}</dt>
      <dd>{pace ? duration(pace.planned) : 'Sem meta'}</dd>
      {pace && (
        <dd className="report-note" data-pace={goalPaceStatus(pace, range, today)}>
          {goalPaceLabel(pace, range, today)}
        </dd>
      )}
      {partial && <dd className="report-note">{duration(pace.due)} previstos até hoje</dd>}
    </div>
  );
}

function SubjectGoalsTotal({ paces, range, today }: { paces: GoalPace[]; range: Range; today: Day }) {
  const t = useSay();
  const states = paces.map((pace) => goalPaceStatus(pace, range, today));
  const good = states.filter((state) => ['met', 'on_track', 'today'].includes(state)).length;
  const started = states.filter((state) => state !== 'planned').length;
  return (
    <div>
      <dt>{t('Metas por matéria')}</dt>
      <dd>
        {started
          ? `${good} de ${started} ${range.end <= today ? 'cumpridas' : 'em dia'}`
          : `${paces.length} planejadas`}
      </dd>
    </div>
  );
}

function RowGoal({ pace, range, today }: { pace?: GoalPace; range: Range; today: Day }) {
  if (!pace) return <span className="muted">Sem meta</span>;
  return (
    <>
      {duration(pace.planned)}
      <small data-pace={goalPaceStatus(pace, range, today)}>{goalPaceLabel(pace, range, today)}</small>
    </>
  );
}

export function Tracking({
  data,
  selected,
  today,
  live,
  highlightShiftedStudy,
  openHistory,
  receive,
}: PeriodViewProps & {
  openHistory: (day: Day) => void;
  receive: (value: never) => void;
}) {
  const space = useContext(SpaceContext);
  const t = speech[space];
  const [period, setPeriod] = useState<Period>('week');
  const [anchor, setAnchor] = useState(selected);
  const [subjectId, setSubjectId] = useState<number>();
  const detailHeading = useRef<HTMLHeadingElement>(null);
  const comparisonHeading = useRef<HTMLHeadingElement>(null);
  const focusHeading = useRef(false);
  const range = periodRange(anchor, period);
  const report = studyReport(data, range, live, subjectId);
  const paces = goalPace(data, range, today, live);
  const pace = paces.get(subjectId ?? null);
  const comparison = comparisonLabel(data, range, period, today, report.studied, live, t, subjectId);
  const shown = report.subjects.filter((row) => row.studied || row.planned || row.completed);
  const idle = report.subjects.filter((row) => !shown.includes(row) && !row.archived);
  const subject = data.subjects.find((s) => s.id === subjectId);
  const openPaces = openSubjects(data).flatMap(({ id }) => paces.get(id) ?? []);
  // Arquivar encerra a meta. O que ficou faltando não é mais uma pendência até hoje.
  const goalDay = (archived?: boolean) => (archived ? range.end : today);
  const detail = subject && subjectStudy(data, range, subject.id, live);
  const exerciseNames = new Map(data.exercises.map((e) => [e.id, e.title]));

  useLayoutEffect(() => {
    if (!focusHeading.current) return;
    focusHeading.current = false;
    (subjectId === undefined ? comparisonHeading : detailHeading).current?.focus();
  }, [subjectId]);

  function showSubject(id?: number) {
    focusHeading.current = true;
    setSubjectId(id);
  }

  return (
    <section className="period-view tracking" aria-labelledby="tracking-title">
      <header className="period-heading">
        <h2 id="tracking-title" className="period-title" aria-live="polite">
          {period === 'week' ? rangeLabel(range) : monthLabel(anchor)}
        </h2>
        <div className="tracking-tools">
          <div className="period-choice" role="group" aria-label="Intervalo do acompanhamento">
            <button type="button" aria-pressed={period === 'week'} onClick={() => setPeriod('week')}>
              Semana
            </button>
            <button type="button" aria-pressed={period === 'month'} onClick={() => setPeriod('month')}>
              Mês
            </button>
          </div>
          <PeriodNavigation date={anchor} period={period} today={today} onChange={setAnchor} />
        </div>
      </header>
      {subject && detail ? (
        <>
          <div className="between report-heading">
            <h3 ref={detailHeading} tabIndex={-1}>
              <SubjectTag data={data} id={subject.id}>
                {subject.name}
              </SubjectTag>
            </h3>
            <button type="button" className="text-action" onClick={() => showSubject()}>
              <span aria-hidden="true">‹ </span>
              {t('Comparar matérias')}
            </button>
          </div>
          <dl className="report-totals">
            <div className="report-time">
              <dt>{t('Tempo estudado')}</dt>
              <dd>{totalDuration(report.studied)}</dd>
              {comparison && <dd className="report-note">{comparison}</dd>}
            </div>
            <GoalTotal title="Meta" pace={pace} range={range} today={goalDay(subject.archived)} />
            <div>
              <dt>{t('Dias de estudo')}</dt>
              <dd>{report.daysStudied}</dd>
            </div>
            <div>
              <dt>{t('Exercícios')}</dt>
              <dd>{exerciseCount(report, t)}</dd>
            </div>
          </dl>
          <StudyChart
            data={data}
            live={live}
            subject={subject.id}
            range={range}
            period={period}
            timeByDay={report.timeByDay}
          />
          {space === 'study' && (
            <LessonsReport data={data} range={range} today={today} subject={subject.id} receive={receive} />
          )}
          <section className="subject-report" aria-labelledby="exercise-totals-title">
            <h3 id="exercise-totals-title">{t('Tempo por exercício')}</h3>
            {detail.exercises.length ? (
              <ul className="report-lines">
                {detail.exercises.map((e) => (
                  <li className="between" key={e.id}>
                    <span>
                      {e.title}
                      {e.completed && <small>{t('Concluído no período')}</small>}
                    </span>
                    <strong className="figures">{totalDuration(e.seconds)}</strong>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">{t('Nenhum exercício com tempo ou conclusão no período.')}</p>
            )}
          </section>
          <section className="subject-report" aria-labelledby="report-sessions-title">
            <h3 id="report-sessions-title">Sessões por dia</h3>
            {!detail.days.length && <p className="muted">Nenhuma sessão registrada no período.</p>}
            {detail.days.map(([day, sessions]) => (
              <section className="report-day" key={day} aria-labelledby={`report-${day}`}>
                <div className="between">
                  <h4 id={`report-${day}`}>
                    <time dateTime={day}>{dayLabel(day, true)}</time>
                  </h4>
                  <button
                    type="button"
                    onClick={() => openHistory(day)}
                    aria-label={`Abrir Histórico de ${dayLabel(day)}`}
                  >
                    Abrir Histórico
                  </button>
                </div>
                {[...sessions].reverse().map((session) => (
                  <details className="session" key={session.id}>
                    <summary className="entry-summary">
                      <span>
                        {session.id === data.active?.session ? 'Sessão aberta' : session.lesson ? 'Aula' : 'Sessão'}
                        {highlightShiftedStudy && session.studied_on && (
                          <small className="history-exercise-meta">{studyDateNote(day, session.studied_on)}</small>
                        )}
                      </span>
                      <strong className="figures">
                        {duration(session.other + sum(session.attempts.map((a) => a.seconds)))}
                      </strong>
                    </summary>
                    <ul className="report-lines session-breakdown">
                      <li className="between">
                        <span>{t('Sem exercício')}</span>
                        <span className="figures">{duration(session.other)}</span>
                      </li>
                      {session.attempts.map((attempt, i) => (
                        <li className="between" key={i}>
                          <span>
                            {exerciseNames.get(attempt.exercise)} <small>Tentativa {i + 1}</small>
                          </span>
                          <span className="figures">{duration(attempt.seconds)}</span>
                        </li>
                      ))}
                    </ul>
                  </details>
                ))}
              </section>
            ))}
          </section>
        </>
      ) : (
        <>
          {report.subjects.length > 0 && (
            <section className="surface report-overview" aria-label="Total do período">
              <dl className="report-totals">
                <div className="report-time">
                  <dt>{t('Tempo estudado')}</dt>
                  <dd>{totalDuration(report.studied)}</dd>
                  {comparison && <dd className="report-note">{comparison}</dd>}
                </div>
                {pace || !openPaces.length ? (
                  <GoalTotal title="Meta geral" pace={pace} range={range} today={today} />
                ) : (
                  <SubjectGoalsTotal paces={openPaces} range={range} today={today} />
                )}
                <div>
                  <dt>{t('Dias de estudo')}</dt>
                  <dd>{report.daysStudied}</dd>
                </div>
              </dl>
              <StudyChart data={data} live={live} range={range} period={period} timeByDay={report.timeByDay} />
            </section>
          )}
          <section className="surface subject-report" aria-labelledby="subjects-title">
            <h3 id="subjects-title" ref={comparisonHeading} tabIndex={-1}>
              {t('Comparar matérias')}
            </h3>
            {!report.subjects.length && (
              <p className="muted">{t('Adicione uma matéria na tela Estudo para começar o acompanhamento.')}</p>
            )}
            {shown.length > 0 && (
              <table className="subject-totals" role="table" aria-labelledby="subjects-title">
                <thead role="rowgroup">
                  <tr role="row">
                    <th scope="col">{t('Matéria')}</th>
                    <th scope="col">{t('Estudado')}</th>
                    <th scope="col">Meta</th>
                    <th scope="col">{t('Dias de estudo')}</th>
                    <th scope="col">{t('Exercícios')}</th>
                  </tr>
                </thead>
                <tbody role="rowgroup">
                  {shown.map((row) => (
                    <tr role="row" key={row.id}>
                      <th scope="row" role="rowheader">
                        <button type="button" className="report-subject" onClick={() => showSubject(row.id)}>
                          <SubjectTag data={data} id={row.id}>
                            {row.name}
                          </SubjectTag>
                          <span aria-hidden="true"> ›</span>
                        </button>
                      </th>
                      <td role="cell">
                        <span className="metric-label" aria-hidden="true">
                          {t('Estudado')}
                        </span>
                        <strong className="figures">{totalDuration(row.studied)}</strong>
                      </td>
                      <td role="cell">
                        <span className="metric-label" aria-hidden="true">
                          Meta
                        </span>
                        <RowGoal pace={paces.get(row.id)} range={range} today={goalDay(row.archived)} />
                      </td>
                      <td role="cell">
                        <span className="metric-label" aria-hidden="true">
                          {t('Dias de estudo')}
                        </span>
                        {row.daysStudied}
                      </td>
                      <td role="cell">
                        <span className="metric-label" aria-hidden="true">
                          {t('Exercícios')}
                        </span>
                        {exerciseCount(row, t)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {idle.length > 0 && (
              <details className="idle-subjects">
                <summary>
                  {idle.length} {t(idle.length === 1 ? 'matéria sem estudo nem meta' : 'matérias sem estudo nem meta')}
                </summary>
                <ul className="report-lines">
                  {idle.map((row) => (
                    <li key={row.id}>
                      <button type="button" className="report-subject" onClick={() => showSubject(row.id)}>
                        {row.name}
                        <span aria-hidden="true"> ›</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </section>
          {space === 'study' && <LessonsReport data={data} range={range} today={today} receive={receive} />}
        </>
      )}
    </section>
  );
}
