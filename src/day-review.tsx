import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import {
  dailyGoalLabel,
  goalMarked,
  dailyGoalStatus,
  dayStudy,
  duration,
  fullDayLabel,
  localToday,
  sessionTime,
  studyDateNote,
} from './study';
import type { Data, Day } from './study';
import { reviewMarkdown } from './review-export';
import type { DayReview } from './review-export';
import { useReviewRecording } from './review-recording';
import { useSay } from './space';
import './day-review.css';

const audioTypes = {
  webm: 'audio/webm',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4',
  wav: 'audio/wav',
  mp3: 'audio/mpeg',
} satisfies Record<NonNullable<DayReview['audio']>, string>;

function ReviewContext({ data, day, highlightShiftedStudy }: { data: Data; day: Day; highlightShiftedStudy: boolean }) {
  const t = useSay();
  const { sessions, timeBySubject, studyTime, dailyTarget, goals, exercises, tasks } = dayStudy(data, day, 0);
  const today = localToday();
  const outcome = dailyGoalStatus(dailyTarget, studyTime, day, today, goalMarked(data, day));
  const subjects = data.subjects.filter(
    (subject) => timeBySubject.has(subject.id) || goals.some((goal) => goal.subject === subject.id),
  );
  const pending = [
    ...exercises.filter(({ done }) => !done || done > day).map(({ id, title }) => ({ key: `exercise-${id}`, title })),
    ...tasks.filter(({ done }) => !done).map(({ id, title }) => ({ key: `task-${id}`, title })),
  ];
  return (
    <aside className="review-context" aria-labelledby="review-context-title">
      <h3 id="review-context-title">{t('Estudo registrado')}</h3>
      <p className="review-context-total figures">{duration(studyTime)}</p>
      {outcome && (
        <p className="goal-outcome" data-outcome={outcome}>
          {outcome === 'met'
            ? `Meta de ${duration(dailyTarget)} cumprida${studyTime < dailyTarget ? ' manualmente' : ''}`
            : outcome === 'missed'
              ? `Faltaram ${duration(dailyTarget - studyTime)} para a meta`
              : `Meta do dia de ${duration(dailyTarget)}`}
        </p>
      )}
      {subjects.length > 0 && (
        <ul className="review-subjects" aria-label={t('Tempo por matéria')}>
          {subjects.map((subject) => {
            const studied = timeBySubject.get(subject.id) ?? 0;
            const target = (goals.find((goal) => goal.subject === subject.id)?.minutes ?? 0) * 60;
            return (
              <li key={subject.id}>
                <span>{subject.name}</span>
                <span className="figures">{duration(studied)}</span>
                {target > 0 && (
                  <small>
                    Meta de {duration(target)} ·{' '}
                    {dailyGoalLabel(target, studied, day, today, goalMarked(data, day, subject.id))}
                  </small>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {sessions.length > 0 && (
        <details className="review-sessions">
          <summary>{sessions.length === 1 ? '1 sessão' : `${sessions.length} sessões`}</summary>
          <ul aria-label="Sessões do dia">
            {sessions.map((session) => (
              <li key={session.id}>
                <strong>{data.subjects.find((subject) => subject.id === session.subject)?.name}</strong>
                <small>{duration(sessionTime(session))}</small>
                {highlightShiftedStudy && session.studied_on && (
                  <p className="muted">{studyDateNote(day, session.studied_on)}</p>
                )}
                {session.note && <p>{session.note}</p>}
              </li>
            ))}
          </ul>
        </details>
      )}
      {pending.length > 0 && (
        <details className="review-sessions">
          <summary>{pending.length === 1 ? '1 pendência' : `${pending.length} pendências`}</summary>
          <ul aria-label="Pendências do dia">
            {pending.map((item) => (
              <li key={item.key}>{item.title}</li>
            ))}
          </ul>
        </details>
      )}
    </aside>
  );
}

export function DayReviewDialog({
  day,
  data,
  highlightShiftedStudy,
  initial,
  onSaved,
  onClose,
  onPlan,
}: {
  day: Day;
  data: Data;
  highlightShiftedStudy: boolean;
  initial: DayReview;
  onSaved: (hasReview: boolean) => void;
  onClose: () => void;
  onPlan: (title: string) => void;
}) {
  const t = useSay();
  const [saved, setSaved] = useState(initial);
  const [note, setNote] = useState(initial.note);
  const [nextStep, setNextStep] = useState(initial.next_step);
  const [audioEdit, setAudioEdit] = useState<'keep' | 'remove' | Blob>('keep');
  const [audioUrl, setAudioUrl] = useState<string>();
  const [audioError, setAudioError] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [pending, setPending] = useState<'saving' | 'exporting' | 'closing'>();
  const [confirmClose, setConfirmClose] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const keepEditing = useRef<HTMLButtonElement>(null);
  const recordButton = useRef<HTMLButtonElement>(null);
  const recordAction = useRef<HTMLButtonElement>(null);
  const recorderFocused = useRef(false);
  const busy = useRef(false);
  const tauri = window.__TAURI__!;
  const recording = useReviewRecording({
    onRecorded: (blob) => setAudioEdit(blob),
    onError: setError,
  });
  const capturing = recording.status !== 'idle';
  const dirty = note !== saved.note || nextStep !== saved.next_step || audioEdit !== 'keep';
  const hasAudio = audioEdit instanceof Blob || (audioEdit === 'keep' && !!saved.audio);

  useLayoutEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
    heading.current?.focus();
  }, []);

  useLayoutEffect(() => {
    if (confirmClose) keepEditing.current?.focus();
  }, [confirmClose]);

  useLayoutEffect(() => {
    if (recording.status === 'requesting' || recording.status === 'recording') {
      recordAction.current?.focus();
      recorderFocused.current = true;
    } else if (recording.status === 'idle' && recorderFocused.current) {
      recorderFocused.current = false;
      if (document.activeElement === document.body || document.activeElement === dialog.current) {
        recordButton.current?.focus();
      }
    }
  }, [recording.status]);

  useEffect(() => {
    setAudioUrl(undefined);
    setAudioError('');
    if (audioEdit === 'remove' || (audioEdit === 'keep' && !saved.audio)) return;
    let cancelled = false;
    let url: string | undefined;
    async function load() {
      const blob =
        audioEdit instanceof Blob
          ? audioEdit
          : new Blob([await tauri.core.invoke<ArrayBuffer>('load_review_audio', { day })], {
              type: saved.audio ? audioTypes[saved.audio] : '',
            });
      if (cancelled) return;
      url = URL.createObjectURL(blob);
      setAudioUrl(url);
    }
    void load().catch(() => {
      if (!cancelled) setAudioError('Não foi possível carregar o áudio da revisão.');
    });
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [audioEdit, day, saved, tauri]);

  async function run(operation: typeof pending, submit: () => Promise<void>) {
    if (busy.current) return;
    busy.current = true;
    setPending(operation);
    setError('');
    setNotice('');
    try {
      await submit();
    } catch (reason) {
      setError(String(reason));
    } finally {
      busy.current = false;
      setPending(undefined);
    }
  }

  function close(nextTask?: string) {
    return run('closing', async () => {
      await tauri.core.invoke('close_review');
      recording.cancel();
      dialog.current?.close();
      if (nextTask) onPlan(nextTask);
      else onClose();
    });
  }

  function dismiss() {
    if (busy.current) return;
    if (dirty || capturing) setConfirmClose(true);
    else void close();
  }

  const onWindowClose = useEffectEvent(dismiss);
  const stopWhenHidden = useEffectEvent(() => {
    if (document.hidden) recording.stop();
  });
  useEffect(() => {
    const listener = tauri.event.listen('review-close-request', () => onWindowClose());
    document.addEventListener('visibilitychange', stopWhenHidden);
    return () => {
      document.removeEventListener('visibilitychange', stopWhenHidden);
      void listener.then((remove) => remove()).catch(() => {});
    };
  }, [tauri]);

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!dirty || capturing || confirmClose) return;
    void run('saving', async () => {
      const audio = audioEdit instanceof Blob ? 'replace' : audioEdit;
      const header = JSON.stringify({ day, note, next_step: nextStep, audio }) + '\n';
      const body = new Blob(audioEdit instanceof Blob ? [header, audioEdit] : [header]);
      const value = await tauri.core.invoke<DayReview>('save_review', await body.arrayBuffer());
      setNote(value.note);
      setNextStep(value.next_step);
      setSaved(value);
      setAudioEdit('keep');
      const hasReview = Boolean(value.note || value.next_step || value.audio);
      onSaved(hasReview);
      setNotice(hasReview ? 'Revisão salva.' : 'Revisão removida.');
    });
  }

  function exportDay() {
    void run('exporting', async () => {
      const markdown = reviewMarkdown(data, day, saved, { t });
      if (await tauri.core.invoke<boolean>('export_review', { day, markdown })) {
        setNotice(saved.audio ? 'Markdown e áudio exportados.' : 'Markdown exportado.');
      }
    });
  }

  return (
    <dialog
      ref={dialog}
      className="desk-editor review-editor"
      aria-labelledby="day-review-title"
      onCancel={(event) => {
        event.preventDefault();
        dismiss();
      }}
    >
      <header className="review-heading">
        <h2 id="day-review-title" ref={heading} tabIndex={-1}>
          Revisão do dia
        </h2>
        <time dateTime={day}>{fullDayLabel(day)}</time>
      </header>
      <form className="editor-form review-form" onSubmit={save}>
        <div className="review-body">
          <fieldset disabled={!!pending || confirmClose} className="review-fields">
            <label>
              Anotações
              <textarea
                value={note}
                onChange={(event) => {
                  setNote(event.target.value);
                  setNotice('');
                }}
                placeholder={`${t('O que você estudou?')} O que ficou para depois?`}
                rows={5}
                maxLength={8000}
              />
            </label>
            <label>
              Próximo passo
              <input
                type="text"
                value={nextStep}
                onChange={(event) => {
                  setNextStep(event.target.value);
                  setNotice('');
                }}
                placeholder="Algo concreto para retomar"
                maxLength={160}
              />
            </label>
            <div className="review-audio" role="group" aria-labelledby="review-audio-title">
              <h3 id="review-audio-title">Áudio</h3>
              {capturing ? (
                <>
                  <p role="status" className="recording-state">
                    {recording.status === 'recording'
                      ? 'Gravando'
                      : recording.status === 'requesting'
                        ? 'Abrindo microfone…'
                        : 'Preparando áudio…'}
                  </p>
                  <div className="inline">
                    {recording.status === 'recording' && (
                      <>
                        <span role="timer" className="figures">
                          {duration(recording.seconds)}
                        </span>
                        <button type="button" className="primary" ref={recordAction} onClick={recording.stop}>
                          Parar gravação
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      ref={recording.status === 'requesting' ? recordAction : undefined}
                      onClick={recording.cancel}
                    >
                      Cancelar gravação
                    </button>
                  </div>
                </>
              ) : (
                <>
                  {hasAudio && (
                    <div className="review-player">
                      {audioUrl && (
                        <audio
                          key={audioUrl}
                          src={audioUrl}
                          controls
                          preload="metadata"
                          aria-label="Áudio da revisão"
                          onError={() => setAudioError('Este áudio não pôde ser reproduzido aqui.')}
                        />
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setAudioEdit(audioEdit instanceof Blob ? 'keep' : 'remove');
                          setNotice('');
                        }}
                      >
                        {audioEdit instanceof Blob ? 'Descartar novo áudio' : 'Remover áudio'}
                      </button>
                    </div>
                  )}
                  {audioError && (
                    <p role="alert" className="muted">
                      {audioError}
                    </p>
                  )}
                  {audioEdit === 'remove' && (
                    <p className="muted">
                      O áudio será removido ao salvar.{' '}
                      <button type="button" onClick={() => setAudioEdit('keep')}>
                        Manter áudio
                      </button>
                    </p>
                  )}
                  <div className="inline">
                    <button
                      type="button"
                      ref={recordButton}
                      onClick={() => {
                        setError('');
                        setNotice('');
                        void recording.start();
                      }}
                    >
                      {hasAudio ? 'Gravar outro áudio' : 'Gravar áudio'}
                    </button>
                    <button type="button" onClick={() => file.current?.click()}>
                      {hasAudio ? 'Substituir por arquivo' : 'Anexar arquivo'}
                    </button>
                  </div>
                  <small>Gravações de até 5 min. Arquivos de até 8 MiB.</small>
                </>
              )}
              <input
                type="file"
                hidden
                ref={file}
                accept=".webm,.ogg,.oga,.opus,.m4a,.mp4,.wav,.mp3"
                onChange={(event) => {
                  const attachment = event.target.files?.[0];
                  event.target.value = '';
                  if (!attachment) return;
                  setNotice('');
                  if (!attachment.size || attachment.size > 8 * 1024 * 1024) {
                    setError('Escolha um arquivo de áudio com até 8 MiB.');
                    return;
                  }
                  setError('');
                  setAudioEdit(attachment);
                }}
              />
            </div>
          </fieldset>
          <ReviewContext data={data} day={day} highlightShiftedStudy={highlightShiftedStudy} />
        </div>
        {error && (
          <p className="message error" role="alert">
            {error}
          </p>
        )}
        {notice && (
          <p className="message" role="status">
            {notice}
          </p>
        )}
        {pending && (
          <p className="muted" role="status">
            {pending === 'saving' ? 'Salvando…' : pending === 'exporting' ? 'Exportando…' : 'Fechando…'}
          </p>
        )}
        {confirmClose ? (
          <div className="review-footer">
            <p role="alert">Descartar as alterações desta revisão?</p>
            <div className="inline">
              <button type="button" ref={keepEditing} disabled={!!pending} onClick={() => setConfirmClose(false)}>
                Continuar editando
              </button>
              <button type="button" className="danger" disabled={!!pending} onClick={() => void close()}>
                Descartar alterações
              </button>
            </div>
          </div>
        ) : (
          <div className="review-footer">
            <div className="inline">
              <button type="button" disabled={!!pending || dirty || capturing} onClick={exportDay}>
                Exportar dia…
              </button>
              {saved.next_step && (
                <button
                  type="button"
                  disabled={!!pending || dirty || capturing}
                  onClick={() => void close(saved.next_step)}
                >
                  Planejar próximo passo…
                </button>
              )}
            </div>
            <div className="inline">
              <button type="button" disabled={!!pending} onClick={dismiss}>
                Fechar
              </button>
              <button className="primary" disabled={!!pending || !dirty || capturing}>
                Salvar revisão
              </button>
            </div>
          </div>
        )}
      </form>
    </dialog>
  );
}
