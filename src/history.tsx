import { Fragment, useState } from 'react';
import type { CSSProperties, Ref } from 'react';
import { dayLabel, duration, sessionBreakdown, sessionTime, studyDateNote } from './study';
import type { Data, Day, Session } from './study';
import { useSay } from './space';
import { SubjectTag } from './subject-tag';

export type HistoryEditor =
  | { kind: 'manual'; day: Day }
  | { kind: 'session_note'; session: Session }
  | { kind: 'correction'; session: Session; attempt: number | null; seconds: number }
  | { kind: 'delete_session'; session: Session };

type HistoryProps = { data: Data; live: number };

export function HistorySessions({
  data,
  live,
  day,
  highlightShiftedStudy,
  sessions,
  heading,
  onEdit,
}: HistoryProps & {
  day: Day;
  highlightShiftedStudy: boolean;
  sessions: Session[];
  heading: Ref<HTMLHeadingElement>;
  onEdit: (editor: HistoryEditor) => void;
}) {
  const [selected, setSelected] = useState<number>();
  const rows = [...sessions].reverse();
  const showDetail = rows.some((session) => session.id === selected);

  return (
    <section className="history-section" aria-labelledby="history-sessions">
      <div className="between history-heading">
        <h3 id="history-sessions" ref={heading} tabIndex={-1}>
          {rows.length === 1 ? '1 sessão registrada' : `${rows.length} sessões registradas`}
        </h3>
        {data.subjects.length > 0 && (
          <button
            type="button"
            className="text-action add-action"
            onClick={(event) => {
              event.currentTarget.focus();
              onEdit({ kind: 'manual', day });
            }}
          >
            Registrar sessão
          </button>
        )}
      </div>
      {!rows.length ? (
        <p className="surface muted">Nenhuma sessão registrada neste dia.</p>
      ) : (
        <div className="history-ledger" style={{ '--history-rows': rows.length } as CSSProperties}>
          {rows.map((session) => {
            const expanded = session.id === selected;
            const open = session.id === data.active?.session;
            return (
              <Fragment key={session.id}>
                <button
                  type="button"
                  className="history-row"
                  aria-expanded={expanded}
                  aria-controls={expanded ? 'history-detail' : undefined}
                  onClick={() => setSelected(expanded ? undefined : session.id)}
                >
                  <span>
                    <strong>
                      <SubjectTag data={data} id={session.subject}>
                        {data.subjects.find((subject) => subject.id === session.subject)?.name}
                      </SubjectTag>
                    </strong>
                    <small>{open ? 'Sessão aberta' : session.lesson ? 'Aula' : 'Encerrada'}</small>
                    {highlightShiftedStudy && session.studied_on && (
                      <small>{studyDateNote(session.day, session.studied_on)}</small>
                    )}
                  </span>
                  <strong className="figures">{duration(sessionTime(session, data.active, live))}</strong>
                  <span className="history-row-arrow" aria-hidden="true" />
                </button>
                {expanded && <SessionDetail data={data} live={live} session={session} onEdit={onEdit} />}
              </Fragment>
            );
          })}
          {!showDetail && (
            <p className="history-detail history-hint muted">
              Selecione uma sessão para conferir os tempos e fazer ajustes.
            </p>
          )}
        </div>
      )}
    </section>
  );
}

function SessionDetail({
  data,
  live,
  session,
  onEdit,
}: HistoryProps & {
  session: Session;
  onEdit: (editor: HistoryEditor) => void;
}) {
  const t = useSay();
  const open = session.id === data.active?.session;
  const breakdown = sessionBreakdown(session, data.active, live);
  const total = sessionTime(session, data.active, live);
  // A presença define o tempo da aula. Excluir aqui faria a próxima leitura somá-lo de novo.
  const fromLesson = data.teachers?.some((link) => link.teacher === session.lesson?.teacher);
  return (
    <section className="surface history-detail" id="history-detail" aria-labelledby="history-detail-title">
      <header className="between surface-head">
        <h3 id="history-detail-title">{data.subjects.find((subject) => subject.id === session.subject)?.name}</h3>
        <strong className="figures">{duration(total)}</strong>
      </header>
      {session.studied_on && (
        <p className="muted">
          Sessão feita em <time dateTime={session.studied_on}>{dayLabel(session.studied_on)}</time>
        </p>
      )}
      <dl className="history-breakdown">
        <div>
          <dt>{session.lesson && !session.lesson.adopted ? 'Aula' : t('Sem exercício')}</dt>
          <dd className="figures">{duration(breakdown.other)}</dd>
        </div>
        {breakdown.attempts.map((attempt, i) => {
          const title = data.exercises.find((exercise) => exercise.id === attempt.exercise)?.title;
          return (
            <div key={i}>
              <dt>
                {title}
                <small>Tentativa {i + 1} da sessão</small>
              </dt>
              <dd className="history-attempt">
                <strong className="figures">{duration(attempt.seconds)}</strong>
                {!open && (
                  <button
                    type="button"
                    aria-label={`Corrigir tentativa ${i + 1} de ${title}`}
                    onClick={(event) => {
                      event.currentTarget.focus();
                      onEdit({ kind: 'correction', session, attempt: i, seconds: attempt.seconds });
                    }}
                  >
                    Corrigir tentativa
                  </button>
                )}
              </dd>
            </div>
          );
        })}
      </dl>
      {session.note && (
        <div className="session-note">
          <h4>Anotação</h4>
          <p>{session.note}</p>
        </div>
      )}
      {open ? (
        <p className="muted">{t('Finalize a sessão em Estudo para corrigir o tempo.')}</p>
      ) : (
        <div className="inline history-actions">
          <button
            type="button"
            onClick={(event) => {
              event.currentTarget.focus();
              onEdit({ kind: 'session_note', session });
            }}
          >
            {session.note ? 'Editar anotação' : 'Adicionar anotação'}
          </button>
          <button
            type="button"
            onClick={(event) => {
              event.currentTarget.focus();
              onEdit({ kind: 'correction', session, attempt: null, seconds: total });
            }}
          >
            Corrigir total
          </button>
          {fromLesson ? (
            <p className="muted">Para retirar este tempo, altere a presença em Estudo.</p>
          ) : (
            <button
              type="button"
              onClick={(event) => {
                event.currentTarget.focus();
                onEdit({ kind: 'delete_session', session });
              }}
            >
              Excluir sessão…
            </button>
          )}
        </div>
      )}
    </section>
  );
}

export function HistoryExercises({
  data,
  live,
  highlightShiftedStudy,
}: HistoryProps & { highlightShiftedStudy: boolean }) {
  const t = useSay();
  const attemptsByExercise = new Map<number, { day: Day; studiedOn?: Day; seconds: number }[]>();
  for (const session of data.sessions) {
    for (const attempt of sessionBreakdown(session, data.active, live).attempts) {
      const list = attemptsByExercise.get(attempt.exercise) ?? [];
      list.push({ day: session.day, studiedOn: session.studied_on, seconds: attempt.seconds });
      attemptsByExercise.set(attempt.exercise, list);
    }
  }

  return (
    <section className="surface history-exercises" aria-labelledby="history-title">
      {!data.exercises.length && <p className="muted">{t('Nenhum exercício registrado.')}</p>}
      {data.exercises.map((exercise) => {
        const attempts = (attemptsByExercise.get(exercise.id) ?? []).sort((a, b) => b.day.localeCompare(a.day));
        const subject = data.subjects.find((subject) => subject.id === exercise.subject)?.name;
        return (
          <details className="exercise-entry" key={exercise.id}>
            <summary className="entry-summary">
              <span>
                <strong>{exercise.title}</strong>
                <small className="history-exercise-meta">
                  {subject}
                  {exercise.done && ` · ${t('Concluído em')} ${dayLabel(exercise.done)}`}
                </small>
              </span>
              <small>
                {attempts.length} {attempts.length === 1 ? 'tentativa' : 'tentativas'}
              </small>
            </summary>
            {attempts.length === 0 ? (
              <p className="muted">Nenhuma tentativa cronometrada.</p>
            ) : (
              <ul className="history-attempt-log">
                {attempts.map((attempt, i) => (
                  <li className="between" key={i}>
                    <span>
                      <time dateTime={attempt.day}>{dayLabel(attempt.day)}</time>
                      {highlightShiftedStudy && attempt.studiedOn && (
                        <small className="history-exercise-meta">{studyDateNote(attempt.day, attempt.studiedOn)}</small>
                      )}
                    </span>
                    <strong className="figures">{duration(attempt.seconds)}</strong>
                  </li>
                ))}
              </ul>
            )}
          </details>
        );
      })}
    </section>
  );
}
