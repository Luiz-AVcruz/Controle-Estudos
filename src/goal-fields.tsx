import { useState } from 'react';
import { MAX_DAY, asUTC, dayLabel, defaultDailyGoal, scheduledGoalWeek, startOfMonth } from './study';
import type { Data, Day } from './study';

export type GoalScope = 'day' | 'week' | 'month';

const weekdays = ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado', 'Domingo'];
const monthName = new Intl.DateTimeFormat('pt-BR', { month: 'long', timeZone: 'UTC' });

function WeekFields({ initial }: { initial: number[] }) {
  const [minutes, setMinutes] = useState(String(initial[0]));
  const [days, setDays] = useState(initial.map(String));
  const [varies, setVaries] = useState(initial.some((day) => day !== initial[0]));

  return (
    <>
      <label className="goal-vary">
        <input type="checkbox" checked={varies} onChange={(event) => setVaries(event.currentTarget.checked)} />
        Variar por dia da semana
      </label>
      {varies ? (
        <fieldset className="goal-weekdays">
          <legend>Minutos por dia</legend>
          {weekdays.map((name, index) => (
            <label key={name}>
              <span aria-hidden="true" title={name}>
                {name.slice(0, 3)}
              </span>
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
        <label>
          Minutos por dia
          <input
            name="minutes"
            type="number"
            min="0"
            max="1440"
            required
            value={minutes}
            onChange={(event) => {
              const value = event.currentTarget.value;
              setMinutes(value);
              setDays(weekdays.map(() => value));
            }}
          />
        </label>
      )}
    </>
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
      <label>
        Aplicar em
        <select name="goal-scope" value={scope} onChange={(event) => setScope(event.currentTarget.value as GoalScope)}>
          <option value="week">Padrão semanal</option>
          <option value="day">Só em {dayLabel(day)}</option>
          <option value="month">Um mês específico</option>
        </select>
      </label>
      <fieldset className="goal-fields" hidden={scope !== 'day'} disabled={scope !== 'day'}>
        <label>
          Minutos
          <input
            type="number"
            name="minutes"
            min="0"
            max="1440"
            defaultValue={dayOverride?.minutes ?? defaultDailyGoal(data, day, subject)}
            required
          />
        </label>
        <p className="muted">Use 0 para deixar esta data sem meta.</p>
        {dayOverride && (
          <button type="button" className="text-action" onClick={() => reset()}>
            Remover ajuste da data
          </button>
        )}
      </fieldset>
      <fieldset className="goal-fields" hidden={scope !== 'week'} disabled={scope !== 'week'}>
        <WeekFields initial={regular.weekdays} />
        <p className="muted">Vale a partir de hoje. Use 0 nos dias sem meta.</p>
        {(regular.monthOverride || dayOverride) && <p className="muted">Os ajustes de data e mês continuam valendo.</p>}
      </fieldset>
      <fieldset className="goal-fields" hidden={scope !== 'month'} disabled={scope !== 'month'}>
        <div className="goal-month">
          <label>
            Mês
            <select
              name="goal-month"
              value={selectedMonthNumber}
              onChange={(event) => setMonthNumber(event.currentTarget.value)}
            >
              {Array.from({ length: 12 }, (_, index) => {
                const value = String(index + 1).padStart(2, '0');
                const name = monthName.format(asUTC(`2000-${value}-01`));
                return (
                  <option key={value} value={value} disabled={value < firstMonth}>
                    {name}
                  </option>
                );
              })}
            </select>
          </label>
          <label>
            Ano
            <input
              name="goal-year"
              type="number"
              min={currentYear}
              max={maxYear}
              value={year}
              onChange={(event) => setYear(event.currentTarget.value)}
              required
            />
          </label>
        </div>
        <WeekFields key={monthDate} initial={monthly.weekdays} />
        <p className="muted">
          {monthDate === currentMonth ? 'Vale de hoje até o fim do mês.' : 'Vale só no mês escolhido.'} Use 0 nos dias
          sem meta.
        </p>
        {validMonth && monthly.monthOverride && (
          <button type="button" className="text-action" onClick={() => reset(month)}>
            Usar o padrão semanal
          </button>
        )}
      </fieldset>
    </>
  );
}
