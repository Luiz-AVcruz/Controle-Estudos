import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { MAX_DAY, MIN_DAY, dayLabel, fullDayLabel, parseTaskTime, shift, startOfWeek, tasksOn } from './study';
import type { Day, Data, DailyTask } from './study';
import { ItemActions } from './planned-items';
import type { TaskEditor, TaskToggle } from './task-form';
import './tasks.css';

const days = ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado', 'Domingo'];

function repeatLabel(weekdays: number[]) {
  if (weekdays.length === 7) return 'Todos os dias';
  if (weekdays.length === 5 && weekdays.every((day) => day <= 5)) return 'De segunda a sexta';
  return weekdays.map((n) => days[n - 1].slice(0, 3)).join(' · ');
}

export function TaskList({
  tasks,
  selected,
  compact,
  taskHeading,
  busy,
  openEditor,
  act,
}: {
  tasks: DailyTask[];
  selected: Day;
  compact: boolean;
  taskHeading: RefObject<HTMLHeadingElement | null>;
  busy: boolean;
  openEditor: (editor: TaskEditor) => void;
  act: (action: TaskToggle) => Promise<boolean>;
}) {
  const taskFocus = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (!busy && taskFocus.current) {
      const target = taskFocus.current;
      taskFocus.current = null;
      if (document.activeElement === document.body && target.isConnected) target.focus();
    }
  }, [busy]);

  const pending = tasks.filter((task) => !task.done);
  const done = tasks.filter((task) => task.done);
  const pendingCount = pending.length;
  function render(task: DailyTask) {
    return (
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
                  neighbor?.querySelector<HTMLElement>('input:not(:disabled),summary,button') ?? taskHeading.current;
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
    );
  }

  return (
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
          className={compact ? 'text-action add-action' : 'primary add-action'}
          onClick={() => openEditor({ kind: 'task', day: selected })}
        >
          Novo afazer
        </button>
      </div>
      {!tasks.length && <p className="muted">Nenhum afazer planejado.</p>}
      {pending.map(render)}
      {done.length > 0 && (
        <details className="task-completed" open>
          <summary>Concluídos ({done.length})</summary>
          {done.map(render)}
        </details>
      )}
    </section>
  );
}

function Bell() {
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
      <path d="M6 10a6 6 0 0 1 12 0c0 4 2 5 2 7H4c0-2 2-3 2-7ZM10 20a2.5 2.5 0 0 0 4 0M12 2v2" />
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
      {task.timing?.time && (
        <span className="task-hour">
          {task.timing.notify && (
            <span className="task-bell" title="Notificação ativada">
              <Bell />
              <span className="sr-only">Notificação às </span>
            </span>
          )}
          <time>{task.timing.time}</time>
        </span>
      )}
    </span>
  );
}

export function TaskFields({ day, initial, task }: { day: Day; initial?: string; task?: DailyTask }) {
  const [frequency, setFrequency] = useState('once');
  const [time, setTime] = useState(task?.timing?.time ?? '');
  const [notify, setNotify] = useState(task?.timing?.notify ?? false);
  const [carry, setCarry] = useState(task?.carry ?? false);
  const once = task ? !task.weekdays : frequency === 'once';
  const validTime = parseTaskTime(time);
  return (
    <>
      <label>
        Nome
        <input name="title" maxLength={160} defaultValue={task?.title ?? initial} required />
      </label>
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
              if (!event.target.value) setNotify(false);
            }}
            onBlur={() => {
              if (validTime) setTime(validTime);
            }}
          />
        </label>
        <label className="task-option">
          <input
            type="checkbox"
            name="notify"
            checked={notify && !!validTime}
            disabled={!validTime}
            onChange={(e) => setNotify(e.target.checked)}
          />
          <Bell /> Notificar
        </label>
      </div>
      {notify && validTime && <p className="task-hint muted">No Linux, mantenha o Horas aberto ou na bandeja.</p>}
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
    </>
  );
}

export function TaskWeek({
  data,
  selected,
  today,
  select,
}: {
  data: Data;
  selected: Day;
  today: Day;
  select: (day: Day) => void;
}) {
  const start = startOfWeek(selected);
  return (
    <div className="task-week" role="group" aria-label="Afazeres da semana">
      {days.map((name, i) => {
        const date = shift(start, i);
        const items = tasksOn(data, date, today);
        const done = items.filter((item) => item.done).length;
        return (
          <button
            key={date}
            type="button"
            aria-pressed={selected === date}
            aria-current={today === date ? 'date' : undefined}
            disabled={date < MIN_DAY || date > MAX_DAY}
            aria-label={fullDayLabel(date) + ', ' + done + ' de ' + items.length + ' afazeres concluídos'}
            onClick={() => select(date)}
          >
            <span className="task-date">
              <span>{today === date ? 'Hoje' : name.slice(0, 3)}</span>
              <strong>{Number(date.slice(-2))}</strong>
            </span>
            <span className="task-total">{items.length ? done + '/' + items.length : '–'}</span>
          </button>
        );
      })}
    </div>
  );
}
