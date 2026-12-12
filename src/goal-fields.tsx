import { useState } from 'react';
import { MAX_DAY, defaultDailyGoal, fullDayLabel, monthLabel, scheduledGoalWeek, startOfMonth } from './study';
import type { Data, Day } from './study';
import './goals.css';

export type GoalScope = 'day' | 'week' | 'month';

const weekdays = ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado', 'Domingo'];
const months = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];
const scopes = [
  ['day', 'Este dia'],
  ['week', 'Padrão semanal'],
  ['month', 'Um mês'],
] as const;

function WeekFields({ initial }: { initial: number[] }) {
  const [minutes, setMinutes] = useState(String(initial[0]));
  const [days, setDays] = useState(initial.map(String));
  const [varies, setVaries] = useState(initial.some((day) => day !== initial[0]));

  return (
    <div className="goal-sheet">
      <div className="between goal-time-head">
        <strong>Minutos por dia</strong>
        <label className="goal-vary">
          <input type="checkbox" checked={varies} onChange={(event) => setVaries(event.currentTarget.checked)} />
          Variar por dia da semana
        </label>
      </div>
      {varies ? (
        <fieldset className="goal-weekdays">
          <legend className="sr-only">Minutos por dia da semana</legend>
          {weekdays.map((name, index) => (
            <label key={name} data-weekend={index >= 5 || undefined}>
              <span aria-hidden="true">{name.slice(0, 3)}</span>
              <input
                name="goal-weekday"
                type="number"
                min="0"
                max="1440"
                aria-label={`Minutos para ${name.toLowerCase()}`}
                required
                value={days[index]}
                onChange={(event) => {
                  const value = event.currentTarget.value;
                  setDays((previous) => previous.map((day, i) => (index === i ? value : day)));
                }}
              />
            </label>
          ))}
        </fieldset>
      ) : (
        <label className="goal-amount">
          <input
            name="minutes"
            type="number"
            min="0"
            max="1440"
            aria-label="Minutos por dia"
            required
            value={minutes}
            onChange={(event) => {
              const value = event.currentTarget.value;
              setMinutes(value);
              setDays(weekdays.map(() => value));
            }}
          />
          <span aria-hidden="true">min</span>
        </label>
      )}
      <small className="muted">Use 0 nos dias sem meta.</small>
    </div>
  );
}

export function GoalFields({
  data,
  day,
  today,
  subject,
  initialScope,
  reset,
}: {
  data: Data;
  day: Day;
  today: Day;
  subject?: number;
  initialScope: GoalScope;
  reset: (month?: Day) => void;
}) {
  const [scope, setScope] = useState(initialScope);
  const currentMonth = startOfMonth(today);
  const initialMonth = day < currentMonth ? currentMonth : startOfMonth(day);
  const [year, setYear] = useState(initialMonth.slice(0, 4));
  const [monthNumber, setMonthNumber] = useState(initialMonth.slice(5, 7));
  const currentYear = today.slice(0, 4);
  const maxYear = MAX_DAY.slice(0, 4);
  const firstMonth = year === currentYear ? today.slice(5, 7) : '01';
  const selectedMonthNumber = monthNumber < firstMonth ? firstMonth : monthNumber;
  const month = `${year}-${selectedMonthNumber}-01`;
  const validMonth = /^\d{4}-\d{2}-01$/.test(month) && month >= currentMonth && month <= MAX_DAY;
  const monthDate = validMonth ? month : initialMonth;
  const regular = scheduledGoalWeek(data, today, subject);
  const monthly = scheduledGoalWeek(data, monthDate < today ? today : monthDate, subject, true);
  const dayOverride =
    subject === undefined
      ? data.daily_goal_overrides?.find((goal) => goal.day === day)
      : data.goals.find((goal) => goal.day === day && goal.subject === subject);

  return (
    <>
      <fieldset className="goal-scopes">
        <legend>Quando vale</legend>
        <div className="goal-scope-options">
          {scopes.map(([value, label]) => (
            <label className="goal-choice" key={value}>
              <input
                name="goal-scope"
                type="radio"
                value={value}
                checked={scope === value}
                onChange={() => setScope(value)}
              />
              <span>{label}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="goal-fields" hidden={scope !== 'day'} disabled={scope !== 'day'}>
        <div className="goal-sheet">
          <p className="goal-date">
            <time dateTime={day}>{fullDayLabel(day)}</time>
          </p>
          <label className="goal-amount">
            <input
              type="number"
              name="minutes"
              min="0"
              max="1440"
              aria-label="Minutos neste dia"
              defaultValue={dayOverride?.minutes ?? defaultDailyGoal(data, day, subject)}
              required
            />
            <span aria-hidden="true">min</span>
          </label>
          <small className="muted">Use 0 para deixar este dia sem meta.</small>
        </div>
        {dayOverride && (
          <button type="button" className="text-action" onClick={() => reset()}>
            Remover ajuste do dia
          </button>
        )}
      </fieldset>
      <fieldset className="goal-fields" hidden={scope !== 'week'} disabled={scope !== 'week'}>
        <WeekFields initial={regular.weekdays} />
        <p className="goal-validity">
          Vale a partir de hoje.
          {(regular.monthOverride || dayOverride) && ' Os ajustes de dia e de mês continuam valendo.'}
        </p>
      </fieldset>
      <fieldset className="goal-fields" hidden={scope !== 'month'} disabled={scope !== 'month'}>
        <div className="goal-month">
          <div className="between goal-month-head">
            <strong id="goal-month-title">Mês da meta</strong>
            <div className="goal-year">
              <label htmlFor="goal-year">Ano</label>
              <div className="date-stepper">
                <button
                  type="button"
                  aria-label="Ano anterior"
                  disabled={!validMonth || year <= currentYear}
                  onClick={() => setYear(String(Number(year) - 1))}
                >
                  ‹
                </button>
                <input
                  id="goal-year"
                  name="goal-year"
                  type="number"
                  min={currentYear}
                  max={maxYear}
                  value={year}
                  onChange={(event) => setYear(event.currentTarget.value)}
                  required
                />
                <button
                  type="button"
                  aria-label="Próximo ano"
                  disabled={!validMonth || year >= maxYear}
                  onClick={() => setYear(String(Number(year) + 1))}
                >
                  ›
                </button>
              </div>
            </div>
          </div>
          <div className="goal-month-options" role="radiogroup" aria-labelledby="goal-month-title">
            {months.map((name, index) => {
              const value = String(index + 1).padStart(2, '0');
              return (
                <label className="goal-choice" key={value}>
                  <input
                    name="goal-month"
                    type="radio"
                    value={value}
                    aria-label={name}
                    disabled={value < firstMonth}
                    checked={selectedMonthNumber === value}
                    onChange={() => setMonthNumber(value)}
                  />
                  <span>{name.slice(0, 3)}</span>
                </label>
              );
            })}
          </div>
        </div>
        <WeekFields key={monthDate} initial={monthly.weekdays} />
        {validMonth && (
          <p className="goal-validity">
            {monthDate === currentMonth ? 'Vale de hoje até o fim do mês.' : `Vale só em ${monthLabel(monthDate)}.`}
          </p>
        )}
        {validMonth && monthly.monthOverride && (
          <button type="button" className="text-action" onClick={() => reset(month)}>
            Usar o padrão semanal
          </button>
        )}
      </fieldset>
    </>
  );
}
