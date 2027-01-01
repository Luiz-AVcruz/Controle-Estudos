import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type ReactNode, type Ref } from 'react';
import { Form } from './form';
import { spaces, useSay, type Space } from './space';
import { SubjectTag } from './subject-tag';
import {
  openSubjects,
  subjectHue,
  localToday,
  dayLabel,
  duration,
  sessionTime,
  type Session,
  type Data,
  type Day,
} from './study';

export type TimerAction =
  | { type: 'select'; exercise: number | null }
  | { type: 'pause' | 'resume' | 'finish' }
  | { type: 'recover'; seconds: number }
  | { type: 'toggle_exercise'; id: number; day: Day };

export type OtherSession = { space: Space; subject: string; seconds: number; interrupted: boolean };

export function useStudyClock(running: boolean, elapsed: number) {
  const [today, setToday] = useState(localToday);
  const [tick, setTick] = useState(0);
  const at = useRef(0);
  function resetClock() {
    at.current = performance.now();
    setTick(0);
  }
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => setTick(Math.floor((performance.now() - at.current) / 1000)), 200);
    return () => window.clearInterval(timer);
  }, [running]);
  useEffect(() => {
    let timeout: number;
    function syncDay() {
      clearTimeout(timeout);
      setToday(localToday());
      const midnight = new Date();
      midnight.setHours(24, 0, 0, 0);
      timeout = window.setTimeout(syncDay, Math.max(1, midnight.getTime() - Date.now()));
    }
    syncDay();
    window.addEventListener('focus', syncDay);
    document.addEventListener('visibilitychange', syncDay);
    return () => {
      clearTimeout(timeout);
      window.removeEventListener('focus', syncDay);
      document.removeEventListener('visibilitychange', syncDay);
    };
  }, []);
  return { today, live: running ? elapsed + tick : 0, resetClock };
}
function startedLabel(timestamp: number, today: Day) {
  const date = new Date(timestamp * 1000);
  const time = date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const day = localToday(date);
  return day === today ? `às ${time}` : `em ${dayLabel(day)} às ${time}`;
}

const clock = (seconds: number) =>
  [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map((value) => String(value).padStart(2, '0'))
    .join(':');

/** Mantém a sessão à mão quando o cronômetro está fora da tela. */
export function SessionBar({
  space,
  subject,
  exercise,
  elapsed,
  running,
  interrupted,
  timerState,
  disabled,
  toggle,
  open,
}: {
  space?: string;
  subject: ReactNode;
  exercise?: string;
  elapsed: number;
  running: boolean;
  interrupted: boolean;
  timerState: string;
  disabled: boolean;
  toggle: () => void;
  open: () => void;
}) {
  return (
    <section className="session-bar" aria-label="Sessão aberta">
      <button type="button" className="session-bar-open" title="Abrir o cronômetro" onClick={open}>
        {space && <span className="session-bar-space">{space}</span>}
        <strong>{subject}</strong>
        {exercise && <small>{exercise}</small>}
      </button>
      <span className="session-state" data-state={interrupted ? 'interrupted' : running ? 'running' : 'paused'}>
        {timerState}
      </span>
      <span className="session-bar-clock" role="timer" aria-label="Tempo da sessão">
        {clock(elapsed)}
      </span>
      {interrupted ? (
        <button type="button" onClick={open}>
          Recuperar…
        </button>
      ) : (
        <button type="button" className={running ? undefined : 'primary'} disabled={disabled} onClick={toggle}>
          {running ? 'Pausar' : 'Retomar'}
        </button>
      )}
    </section>
  );
}

/** Sessão do espaço que não está aberto. O tempo corre a partir do último estado recebido. */
export function OtherSessionBar({
  other,
  ...actions
}: {
  other: OtherSession;
  disabled: boolean;
  toggle: () => void;
  open: () => void;
}) {
  const { live, resetClock } = useStudyClock(!other.interrupted, other.seconds);
  const reset = useEffectEvent(resetClock);
  useLayoutEffect(() => reset(), [other]);
  return (
    <SessionBar
      {...actions}
      space={spaces[other.space]}
      subject={other.subject}
      elapsed={other.interrupted ? other.seconds : live}
      running={!other.interrupted}
      interrupted={other.interrupted}
      timerState={other.interrupted ? 'Sessão interrompida' : 'Em andamento'}
    />
  );
}

export function StudyTimer({
  data,
  current,
  today,
  running,
  interrupted,
  live,
  timerState,
  timerHeading,
  alreadyStudying,
  setAlreadyStudying,
  act,
  finish,
  switchSubject,
}: {
  data: Data;
  current?: Session;
  today: Day;
  running: boolean;
  interrupted: boolean;
  live: number;
  timerState: string;
  timerHeading: Ref<HTMLHeadingElement>;
  alreadyStudying: boolean;
  setAlreadyStudying: (value: boolean) => void;
  act: (action: TimerAction) => Promise<boolean>;
  finish: () => void;
  switchSubject: (subject: number) => void;
}) {
  const t = useSay();
  const active = data.active;
  const currentAttempt = active?.attempt != null ? current?.attempts[active.attempt] : undefined;
  const elapsed = current ? sessionTime(current, active, live) : 0;
  const startToggle = openSubjects(data).length > 0 && (
    <label className="timer-switch">
      <input
        type="checkbox"
        role="switch"
        checked={alreadyStudying}
        onChange={(e) => setAlreadyStudying(e.target.checked)}
      />
      <span>{t('Já comecei a estudar')}</span>
    </label>
  );

  return (
    <section
      className="timer"
      data-idle-plan={!current || undefined}
      data-hue={subjectHue(data, current?.subject)}
      aria-label="Cronômetro"
    >
      <div className="timer-header">
        <h2 ref={timerHeading} tabIndex={-1}>
          {current ? (
            <SubjectTag data={data} id={current.subject}>
              {data.subjects.find((s) => s.id === current.subject)?.name}
            </SubjectTag>
          ) : (
            'Cronômetro'
          )}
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
          {current && (current.studied_on || current.day !== today) && (
            <p className="timer-date">
              Conta para <time dateTime={current.day}>{dayLabel(current.day)}</time>
            </p>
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
        {!current && startToggle}
        {current && (
          <div className="timer-controls">
            {interrupted ? (
              <Form
                className="timer-form"
                submit={(form) => act({ type: 'recover', seconds: Number(new FormData(form).get('minutes')) * 60 })}
              >
                {active?.started != null && <p>O trecho em aberto começou {startedLabel(active.started, today)}.</p>}
                <label>
                  {t('Minutos estudados nesse trecho')}
                  <input name="minutes" type="number" min="0" max="44640" required />
                </label>
                <button className="primary">Recuperar e pausar</button>
              </Form>
            ) : (
              <>
                <div className="inline timer-actions">
                  <button className="primary" onClick={() => void act({ type: running ? 'pause' : 'resume' })}>
                    {running ? 'Pausar' : 'Retomar'}
                  </button>
                  <button onClick={finish}>Finalizar</button>
                  {openSubjects(data).length > 1 && (
                    <button
                      className="text-action"
                      onClick={(event) => {
                        event.currentTarget.focus();
                        switchSubject(current.subject);
                      }}
                    >
                      {t('Trocar matéria…')}
                    </button>
                  )}
                </div>
                <div className="timer-exercise">
                  <label>
                    {t('Exercício atual')}
                    <select
                      value={currentAttempt?.exercise ?? ''}
                      onChange={(e) => void act({ type: 'select', exercise: Number(e.target.value) || null })}
                    >
                      <option value="">{t('Sem exercício')}</option>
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
                        {t('Neste exercício')}{' '}
                        <strong className="figures">{duration(currentAttempt.seconds + live)}</strong>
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
                          {t('Marcar concluído')}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
