import { useState } from 'react';
import { MAX_DAY, MIN_DAY, dayLabel, fullDayLabel, shift, startOfWeek, tasksOn } from './study';
import type { Day, Data, DailyTask } from './study';
import './tasks.css';

const days = ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado', 'Domingo'];

export function repeatLabel(weekdays: number[]) {
  if (weekdays.length === 7) return 'Todos os dias';
  if (weekdays.length === 5 && weekdays.every((day) => day <= 5)) return 'De segunda a sexta';
  return weekdays.map((n) => days[n - 1].slice(0, 3)).join(' · ');
}

export function TaskOptions({ task, once }: { task?: DailyTask; once: boolean }) {
  const [time, setTime] = useState(task?.timing?.time ?? '');
  const [notify, setNotify] = useState(task?.timing?.notify ?? false);
  const [carry, setCarry] = useState(task?.carry ?? false);
  return (
    <>
      {once && !task?.done && !task?.completed_on && (
        <fieldset className="goal-scopes">
          <legend>Se ficar pendente</legend>
          <div className="goal-scope-options task-carry">
            {['Só nesta data', 'Manter até concluir'].map((label, i) => (
              <label className="goal-choice" key={label}>
                <input
                  type="radio"
                  name="carry"
                  value={String(i)}
                  checked={carry === Boolean(i)}
                  onChange={() => setCarry(Boolean(i))}
                />
                <span>{label}</span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <div className="task-timing">
        <label>
          Horário (opcional)
          <input
            type="time"
            name="time"
            value={time}
            onChange={(e) => {
              setTime(e.target.value);
              if (!e.target.value) setNotify(false);
            }}
          />
        </label>
        <label className="task-alert">
          <input
            type="checkbox"
            name="notify"
            checked={notify}
            disabled={!time}
            onChange={(e) => setNotify(e.target.checked)}
          />
          Notificar no horário
        </label>
      </div>
      {notify && (
        <p className="muted">
          {once && carry ? 'Aviso diário até concluir. ' : ''}No Linux, mantenha o Horas aberto ou na bandeja.
        </p>
      )}
    </>
  );
}

export function TaskCaption({ task, day }: { task: DailyTask; day: Day }) {
  const repeat = task.weekdays
    ? repeatLabel(task.weekdays)
    : task.carry
      ? task.day === day
        ? 'Até concluir'
        : 'Desde ' + dayLabel(task.day)
      : '';
  const status = task.completed_on && day < task.completed_on ? 'Concluído em ' + dayLabel(task.completed_on) : repeat;
  const caption = [task.timing?.notify ? 'Com aviso' : '', status].filter(Boolean).join(' · ');
  return caption ? <small className="muted">{caption}</small> : null;
}

export function TaskFields({ day, initial }: { day: Day; initial?: string }) {
  const [frequency, setFrequency] = useState('once');
  return (
    <>
      <label>
        Nome
        <input name="title" maxLength={160} defaultValue={initial} required />
      </label>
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
      <label>
        {frequency === 'once' ? 'Data' : 'A partir de'}
        <input name="destination" defaultValue={dayLabel(day)} maxLength={10} placeholder="DD/MM/AAAA" required />
      </label>
      <TaskOptions once={frequency === 'once'} />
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
            <span>{name.slice(0, 3)}</span>
            <strong>{Number(date.slice(-2))}</strong>
            <span>{items.length ? done + '/' + items.length : '–'}</span>
          </button>
        );
      })}
    </div>
  );
}
