import { useContext, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import {
  categoryOrder,
  STUDY_GROUP,
  UNASSIGNED_GROUP,
  MAX_DAY,
  MIN_DAY,
  dayLabel,
  fullDayLabel,
  parseTaskTime,
  shift,
  startOfWeek,
  calendarTasks,
  duration,
} from './study';
import type { Category, Day, Data, GoalTask, DailyTask, TaskStep, TaskTiming } from './study';
import { SpaceContext, speech } from './space';
import { SubjectTag } from './subject-tag';
import { Grip } from './task-order';
import { ItemActions } from './planned-items';
import type { TaskEditor, TaskToggle, OrganizationAction } from './task-form';
import './tasks.css';

const days = ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado', 'Domingo'];

function repeatLabel(weekdays: number[]) {
  if (weekdays.length === 7) return 'Todos os dias';
  if (weekdays.length === 5 && weekdays.every((day) => day <= 5)) return 'De segunda a sexta';
  return weekdays.map((n) => days[n - 1].slice(0, 3)).join(' · ');
}

export function taskCompletion(task: DailyTask, day: Day) {
  const locked = !!task.completed_on && task.completed_on > day;
  const checked = task.checked?.[task.weekdays ? day : task.day] ?? [];
  const action: TaskToggle = { type: task.weekdays ? 'toggle_routine' : 'toggle_task', day, id: task.id };
  return {
    checked,
    action,
    checkbox: {
      checked: task.done,
      disabled: locked,
      ref: (input: HTMLInputElement | null) => {
        if (input) input.indeterminate = !task.done && checked.length > 0;
      },
    },
  };
}

export function GoalCheckbox({
  goal,
  day,
  act,
}: {
  goal: GoalTask;
  day: Day;
  act: (action: TaskToggle) => Promise<boolean>;
}) {
  const { studied, target, done, subject, title } = goal;
  const timed = studied >= target;
  return (
    <input
      type="checkbox"
      aria-label={subject === null ? title : 'Meta de ' + title}
      title={
        timed
          ? 'Meta cumprida pelo tempo registrado'
          : done
            ? 'Desfazer conclusão manual'
            : 'Marcar como cumprida sem adicionar tempo'
      }
      checked={done}
      disabled={timed}
      onChange={(event) => void act({ type: 'set_goal_completion', day, subject, done: event.target.checked })}
    />
  );
}

export function TaskList({
  data,
  tasks,
  goalTasks,
  selected,
  compact,
  taskHeading,
  busy,
  openEditor,
  act,
}: {
  data: Data;
  tasks: DailyTask[];
  goalTasks: GoalTask[];
  selected: Day;
  compact: boolean;
  taskHeading: RefObject<HTMLHeadingElement | null>;
  busy: boolean;
  openEditor: (editor: TaskEditor) => void;
  act: (action: TaskToggle | OrganizationAction) => Promise<boolean>;
}) {
  const space = useContext(SpaceContext);
  // As categorias de cada espaço têm numeração própria.
  const foldedKey = space === 'work' ? 'horas.folded-work' : 'horas.folded';
  const taskFocus = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (!busy && taskFocus.current) {
      const target = taskFocus.current;
      taskFocus.current = null;
      if (document.activeElement === document.body && target.isConnected) target.focus();
    }
  }, [busy]);

  const pending = tasks.filter((task) => !task.done);
  const pendingIds = pending.map((task) => task.id);
  const done = tasks.filter((task) => task.done);
  const goalsDone = goalTasks.filter((goal) => goal.done).length;
  const pendingCount = pending.length + goalTasks.length - goalsDone;
  const showGoals = goalTasks.length > 0;
  const categories = data.categories ?? [];
  const categoryIds = categoryOrder(data).filter((id) => {
    if (id === STUDY_GROUP) return showGoals;
    if (id === UNASSIGNED_GROUP) return categories.length > 0 || (showGoals && pending.length > 0);
    return true;
  });
  function render(task: DailyTask, neighbors: number[]) {
    const steps = task.steps ?? [];
    const { checked, checkbox, action } = taskCompletion(task, selected);

    return (
      <div className="task-entry" data-task={task.done ? undefined : task.id} key={task.id}>
        <div className="planned-item">
          {!task.done && (pending.length > 1 || categories.length > 0) && (
            <Grip
              data={data}
              kind="task"
              id={task.id}
              name={task.title}
              group={task.category ?? null}
              neighbors={neighbors}
              act={act}
            />
          )}
          <label className="check">
            <input
              type="checkbox"
              {...checkbox}
              onChange={(event) => {
                const input = event.currentTarget;
                if (input.matches(':focus-visible')) {
                  const row = input.closest('.task-entry');
                  const neighbor = row?.nextElementSibling ?? row?.previousElementSibling;
                  taskFocus.current =
                    neighbor?.querySelector<HTMLElement>('input:not(:disabled),.item-trigger,.group-toggle') ??
                    taskHeading.current;
                }
                void act(action);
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
        {steps.length > 0 && (
          <details className="task-steps" open={!task.done}>
            <summary>
              <span>
                <span className="sr-only">{task.title}, </span>Etapas · {task.done ? steps.length : checked.length} de{' '}
                {steps.length}
              </span>
            </summary>
            <div>
              {steps.map(({ name, timing }, index) => (
                <label key={index} className="check">
                  <input
                    type="checkbox"
                    disabled={checkbox.disabled}
                    checked={task.done || checked.includes(index)}
                    onChange={(event) => {
                      const box = event.currentTarget;
                      if (box.matches(':focus-visible')) {
                        const finishes = !task.done && box.checked && checked.length + 1 === steps.length;
                        taskFocus.current = finishes || task.done ? taskHeading.current : box;
                      }
                      void act({
                        type: task.weekdays ? 'toggle_routine_step' : 'toggle_task_step',
                        id: task.id,
                        day: selected,
                        index,
                      });
                    }}
                  />
                  <span className="item-title">
                    <span className="sr-only">{task.title}, </span>
                    {name}
                  </span>
                  <TaskHour timing={timing} />
                </label>
              ))}
            </div>
          </details>
        )}
      </div>
    );
  }

  function renderGoal(goal: GoalTask) {
    const { subject, title, target, studied, done } = goal;
    const timed = studied >= target;
    return (
      <div key={subject ?? 'day'} className="planned-item">
        <label className="check">
          <GoalCheckbox goal={goal} day={selected} act={act} />
          <span className="goal-task-copy">
            <span className="item-title">
              {subject === null ? (
                title
              ) : (
                <SubjectTag data={data} id={subject}>
                  {title}
                </SubjectTag>
              )}
            </span>
            {done && <small className="muted">{timed ? 'Cumprida por tempo' : 'Cumprida manualmente'}</small>}
          </span>
          <span className="goal-task-time figures">
            {duration(studied)} de {duration(target)}
          </span>
        </label>
      </div>
    );
  }

  function section(id: number) {
    const study = id === STUDY_GROUP;
    const category = categories.find((c) => c.id === id);
    const group = category?.id ?? null;
    const items = study ? [] : pending.filter((item) => (item.category ?? null) === group);
    const ids = items.map((t) => t.id);
    const label = study
      ? speech[space]('Metas de estudo')
      : (category?.name ?? (categories.length ? 'Sem categoria' : 'Outros afazeres'));
    const key = study ? 'horas.study-goals' : 'horas.category.' + (group ?? 'none');
    const expanded = !folded.has(key);
    return (
      <div
        data-section={id}
        data-group={study ? undefined : (group ?? 0)}
        key={key}
        className={study ? 'task-group study-goal-group' : 'task-group'}
      >
        <div className="group-header">
          <Grip
            data={data}
            kind="category"
            group={group}
            id={id}
            name={label}
            neighbors={categoryIds}
            act={act}
            header={{
              expanded,
              toggle: () => toggleGroup(key),
              count: study ? goalsDone + ' de ' + goalTasks.length : items.length,
            }}
          />
          {category && (
            <ItemActions
              title={label}
              rename={() => openEditor({ kind: 'rename_category', id: category.id, title: label })}
              removeLabel="Excluir"
              remove={() => openEditor({ kind: 'delete_category', id: category.id, title: label })}
            />
          )}
        </div>
        {expanded && (study ? goalTasks.map(renderGoal) : items.map((task) => render(task, ids)))}
      </div>
    );
  }

  const [folded, setFolded] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(foldedKey) ?? '[]'));
    } catch {
      return new Set();
    }
  });
  function toggleGroup(key: string) {
    const next = new Set(folded);
    if (!next.delete(key)) next.add(key);
    setFolded(next);
    try {
      localStorage.setItem(foldedKey, JSON.stringify([...next]));
    } catch {
      /* Disponível nesta janela. */
    }
  }

  return (
    <section className="desk-list task-list" aria-labelledby="desk-tasks">
      <div className="between surface-head">
        <h3 id="desk-tasks" ref={taskHeading} tabIndex={-1}>
          Afazeres
          {(tasks.length > 0 || showGoals) && (
            <small className="task-count">
              {pendingCount === 0 ? 'Tudo feito' : pendingCount === 1 ? '1 pendente' : pendingCount + ' pendentes'}
            </small>
          )}
        </h3>
        <div className="task-add">
          <button type="button" className="text-action" onClick={() => openEditor({ kind: 'category' })}>
            Nova categoria
          </button>
          <button
            type="button"
            className={compact ? 'text-action add-action' : 'primary add-action'}
            onClick={() => openEditor({ kind: 'task', day: selected })}
          >
            Novo afazer
          </button>
        </div>
      </div>
      {!showGoals && !tasks.length && !categories.length && <p className="muted">Nenhum afazer planejado.</p>}
      {categoryIds.map(section)}
      {!categoryIds.length && pending.length > 0 && (
        <div data-group={0}>{pending.map((task) => render(task, pendingIds))}</div>
      )}
      {done.length > 0 && (
        <details className="task-completed" open>
          <summary>Concluídos ({done.length})</summary>
          {done.map((task) => render(task, []))}
        </details>
      )}
    </section>
  );
}

function AlertIcon({ alarm }: { alarm?: boolean }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {alarm ? (
        <>
          <circle cx="12" cy="13" r="8" />
          <path d="M2 6l4-4m12 0 4 4M12 9v4l3 2M6 19l-2 2m14-2 2 2" />
        </>
      ) : (
        <path d="M6 10a6 6 0 0 1 12 0c0 4 2 5 2 7H4c0-2 2-3 2-7ZM10 20a2.5 2.5 0 0 0 4 0M12 2v2" />
      )}
    </svg>
  );
}

function TaskContent({ task, day }: { task: DailyTask; day: Day }) {
  const carried = task.carry && task.day < day;
  let status = '';
  if (task.completed_on && day < task.completed_on) status = 'Concluído em ' + dayLabel(task.completed_on);
  else if (task.weekdays) status = repeatLabel(task.weekdays);
  else if (carried) status = 'Desde ' + dayLabel(task.day);
  else if (task.carry) status = 'Até concluir';
  return (
    <span className="task-content">
      <span className="item-title">{task.title}</span>
      {status && (
        <small className="task-status" data-carried={(carried && !task.done && !task.completed_on) || undefined}>
          {status}
        </small>
      )}
      <TaskHour timing={task.timing} />
    </span>
  );
}

function TaskHour({ timing }: { timing?: TaskTiming }) {
  return (
    timing?.time && (
      <span className="task-hour">
        {timing.notify && (
          <span className="task-bell" title={timing.urgent ? 'Despertador ativado' : 'Notificação ativada'}>
            <AlertIcon alarm={timing.urgent} />
            <span className="sr-only">{timing.urgent ? 'Despertador às ' : 'Notificação às '}</span>
          </span>
        )}
        <time>{timing.time}</time>
      </span>
    )
  );
}

function alertMode(timing?: TaskTiming) {
  return timing?.urgent ? 'alarm' : timing?.notify ? 'on' : '';
}

function AlertOptions() {
  return (
    <>
      <option value="">Sem aviso</option>
      <option value="on">Notificação</option>
      <option value="alarm">Despertador</option>
    </>
  );
}

function AlertHint({ alarm }: { alarm: boolean }) {
  return (
    <p className="task-hint muted">
      No Linux, mantenha o Horas aberto ou na bandeja.
      {alarm && ' Ajuste a duração do toque em Configurações → Despertador.'}
    </p>
  );
}

function StepEditor({ steps = [], parentMode }: { steps?: TaskStep[]; parentMode: string }) {
  const [rows, setRows] = useState(() =>
    steps.length
      ? steps.map((step, id) => ({ id, name: step.name, time: step.timing.time ?? '', notify: alertMode(step.timing) }))
      : [{ id: 0, name: '', time: '', notify: '' }],
  );
  const nextId = useRef(rows.length);
  const section = useRef<HTMLDetailsElement>(null);
  function focus(id?: number) {
    requestAnimationFrame(() =>
      section.current
        ?.querySelector<HTMLElement>(id == null ? 'button.add-step' : '[name="step-name-' + id + '"]')
        ?.focus(),
    );
  }
  function add() {
    if (rows.length >= 50) return;
    const id = nextId.current++;
    setRows([...rows, { id, name: '', time: '', notify: '' }]);
    focus(id);
  }
  return (
    <details className="step-editor" ref={section} open={steps.length > 0}>
      <summary>Etapas</summary>
      {rows.map((row, index) => {
        const { id, name, time, notify } = row;
        const validTime = parseTaskTime(time);
        const label = name.trim() || 'etapa ' + (index + 1);
        function change(values: Partial<typeof row>) {
          setRows((current) => current.map((item) => (item.id === id ? { ...item, ...values } : item)));
        }
        return (
          <div className="step-row" key={id}>
            <input type="hidden" name="step-id" value={id} />
            <input
              name={'step-name-' + id}
              value={name}
              aria-label={'Nome da etapa ' + (index + 1)}
              maxLength={120}
              placeholder="Nome da etapa"
              onChange={(e) => change({ name: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  if (name.trim()) add();
                }
              }}
              onPaste={(e) => {
                const lines = e.clipboardData
                  .getData('text')
                  .split(/\r?\n/)
                  .map((s) => s.trim())
                  .filter(Boolean);
                if (lines.length < 2 || rows.length + lines.length - 1 > 50) return;
                e.preventDefault();
                const copy = [...rows];
                copy.splice(
                  index,
                  1,
                  { ...row, name: lines[0] },
                  ...lines.slice(1).map((name) => ({ id: nextId.current++, name, time: '', notify: '' })),
                );
                setRows(copy);
              }}
            />
            <input
              name={'step-time-' + id}
              aria-label={'Horário de ' + label}
              inputMode="numeric"
              placeholder="HH:MM"
              value={time}
              onChange={(e) => change({ time: e.target.value, notify: e.target.value ? notify : '' })}
              onBlur={() => {
                if (validTime) change({ time: validTime });
              }}
            />
            <select
              name={'step-notify-' + id}
              aria-label={'Aviso de ' + label}
              disabled={!validTime}
              value={validTime ? notify : ''}
              onChange={(e) => change({ notify: e.target.value })}
            >
              <AlertOptions />
            </select>
            <button
              type="button"
              className="remove-step"
              title="Remover etapa"
              aria-label={'Remover ' + label}
              onClick={() => {
                setRows(rows.filter((item) => item.id !== id));
                focus((rows[index + 1] ?? rows[index - 1])?.id);
              }}
            >
              ×
            </button>
          </div>
        );
      })}
      {rows.length < 50 && (
        <button className="text-action add-step" type="button" onClick={add}>
          + Adicionar etapa
        </button>
      )}
      {!parentMode && rows.some((r) => r.notify && parseTaskTime(r.time)) && (
        <AlertHint alarm={rows.some((r) => r.notify === 'alarm' && parseTaskTime(r.time))} />
      )}
    </details>
  );
}

export function TaskFields({
  categories,
  day,
  initial,
  task,
}: {
  categories: Category[];
  day: Day;
  initial?: string;
  task?: DailyTask;
}) {
  const [frequency, setFrequency] = useState('once');
  const [time, setTime] = useState(task?.timing?.time ?? '');
  const [notify, setNotify] = useState(alertMode(task?.timing));
  const [carry, setCarry] = useState(task?.carry ?? false);
  const once = task ? !task.weekdays : frequency === 'once';
  const validTime = parseTaskTime(time);
  return (
    <>
      <label>
        Nome
        <input name="title" maxLength={160} defaultValue={task?.title ?? initial} required />
      </label>
      {categories.length > 0 && (
        <label>
          Categoria
          <select name="category" defaultValue={task?.category ?? ''}>
            <option value="">Sem categoria</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="task-schedule">
        {!task && (
          <label>
            {once ? 'Data' : 'A partir de'}
            <input name="destination" defaultValue={dayLabel(day)} maxLength={10} placeholder="DD/MM/AAAA" required />
          </label>
        )}
        <label>
          Horário
          <input
            name="time"
            inputMode="numeric"
            placeholder="Sem horário"
            aria-label="Horário opcional, por exemplo 08:30"
            value={time}
            onChange={(event) => {
              setTime(event.target.value);
              if (!event.target.value) setNotify('');
            }}
            onBlur={() => {
              if (validTime) setTime(validTime);
            }}
          />
        </label>
        <label>
          Aviso
          <select
            name="notify"
            disabled={!validTime}
            value={validTime ? notify : ''}
            onChange={(e) => setNotify(e.target.value)}
          >
            <AlertOptions />
          </select>
        </label>
      </div>
      {notify && validTime && <AlertHint alarm={notify === 'alarm'} />}
      {!task && (
        <>
          <fieldset className="goal-scopes">
            <legend>Repetição</legend>
            <div className="goal-scope-options">
              {Object.entries({ once: 'Uma vez', daily: 'Todos os dias', weekly: 'Semanal' }).map(([value, label]) => (
                <label key={value} className="goal-choice">
                  <input
                    type="radio"
                    name="frequency"
                    value={value}
                    checked={frequency === value}
                    onChange={() => setFrequency(value)}
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset className="goal-scopes" hidden={frequency !== 'weekly'} disabled={frequency !== 'weekly'}>
            <legend>Dias da semana</legend>
            <div className="task-days">
              {days.map((name, i) => (
                <label className="goal-choice" key={name}>
                  <input name="weekday" type="checkbox" value={i + 1} aria-label={name} />
                  <span>{name.slice(0, 3)}</span>
                </label>
              ))}
            </div>
          </fieldset>
        </>
      )}
      {task?.weekdays && (
        <p className="muted">
          <strong>{repeatLabel(task.weekdays)}.</strong> As mudanças valem para todas as ocorrências.
        </p>
      )}
      {once && !task?.done && !task?.completed_on && (
        <label className="task-option task-keep">
          <input type="checkbox" name="carry" value="1" checked={carry} onChange={(e) => setCarry(e.target.checked)} />
          <span>
            Manter até concluir
            <small>
              {carry
                ? notify && validTime
                  ? 'Reaparece com aviso todos os dias até a conclusão.'
                  : 'Reaparece nos próximos dias enquanto estiver pendente.'
                : 'Desmarcado, o afazer fica só na data escolhida.'}
            </small>
          </span>
        </label>
      )}
      <StepEditor steps={task?.steps} parentMode={validTime ? notify : ''} />
    </>
  );
}

export function TaskWeek({
  live,
  data,
  selected,
  today,
  select,
}: {
  data: Data;
  selected: Day;
  today: Day;
  live: number;
  select: (day: Day) => void;
}) {
  const start = startOfWeek(selected);
  return (
    <div className="task-week" role="group" aria-label="Afazeres da semana">
      {days.map((name, i) => {
        const date = shift(start, i);
        const { done, total } = calendarTasks(data, date, today, live);
        return (
          <button
            key={date}
            type="button"
            aria-pressed={selected === date}
            aria-current={today === date ? 'date' : undefined}
            disabled={date < MIN_DAY || date > MAX_DAY}
            aria-label={fullDayLabel(date) + ', ' + done + ' de ' + total + ' afazeres concluídos'}
            onClick={() => select(date)}
          >
            <span className="task-date">
              <span>{today === date ? 'Hoje' : name.slice(0, 3)}</span>
              <strong>{Number(date.slice(-2))}</strong>
            </span>
            <span className="task-total">{total ? done + '/' + total : '–'}</span>
          </button>
        );
      })}
    </div>
  );
}
