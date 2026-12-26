import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode, Ref } from 'react';
import { Form } from './form';
import { ItemMenu } from './planned-items';
import { SubjectTag } from './subject-tag';
import './lessons.css';
import {
  agendaLabel,
  lessonCandidates,
  lessonSession,
  lessonStatus,
  lessonTotals,
  pauseLabel,
  pendingLessons,
  teacherLink,
  type Lesson,
  type LessonChange,
  type LessonState,
  type Teacher,
} from './lessons';
import { dayLabel, duration, fullDayLabel, openSubjects, parseDayLabel, sessionTime, totalDuration } from './study';
import type { Data, Day, Subject } from './study';

export type LessonsReply<S = unknown> = {
  teachers: Teacher[];
  items: Lesson[];
  editable: boolean;
  snapshot: S | null;
};
export type LessonForm =
  | { kind: 'attend' | 'move' | 'remove'; lesson: string }
  | { kind: 'extra'; day: Day }
  | { kind: 'manage' }
  | { kind: 'study' | 'agenda'; teacher: string };
export type TeacherAction =
  | { type: 'link_teacher'; teacher: string; subject: number; minutes: number; since: Day }
  | { type: 'unlink_teacher'; teacher: string };

const DATE_ERROR = 'Informe uma data válida no formato DD/MM/AAAA.';
const NO_LESSONS = 'O professor não está mais disponível no Finanças.';

/** Lê as aulas ao abrir, ao trocar de período ou tela e ao voltar à janela. */
export function useLessons<S>(range: { start: Day; end: Day } | undefined, view: string, receive: (value: S) => void) {
  const [reply, setReply] = useState<LessonsReply<S> | null>(null);
  const [warning, setWarning] = useState('');
  const latest = useRef(0);
  const onSnapshot = useRef(receive);
  onSnapshot.current = receive;
  const { start, end } = range ?? {};

  function accept(value: LessonsReply<S> | null) {
    setReply(value);
    setWarning('');
    if (value?.snapshot) onSnapshot.current(value.snapshot);
  }

  async function load() {
    if (!start || !end || !window.__TAURI__) return;
    const id = ++latest.current;
    try {
      const value = await window.__TAURI__.core.invoke<LessonsReply<S> | null>('finance_lessons', { start, end });
      if (id === latest.current) accept(value);
      // O estudo já foi gravado, mesmo que outra leitura tenha começado depois.
      else if (value?.snapshot) onSnapshot.current(value.snapshot);
    } catch (reason) {
      if (id !== latest.current) return;
      setReply(null);
      setWarning(String(reason));
    }
  }

  useEffect(() => {
    void load();
    const refresh = () => void load();
    window.addEventListener('focus', refresh);
    return () => {
      latest.current++;
      window.removeEventListener('focus', refresh);
    };
  }, [start, end, view]);

  async function change(value: LessonChange) {
    latest.current++;
    try {
      accept(await window.__TAURI__!.core.invoke<LessonsReply<S>>('change_lesson', { change: value, start, end }));
    } catch (reason) {
      // Um registro mudado no Finanças só pode ser corrigido a partir da versão nova.
      await load();
      throw reason;
    }
  }

  return { reply, warning, change, reload: load };
}

export function recordLesson(
  { teachers }: LessonsReply,
  lesson: Lesson,
  state: LessonState,
  extra: Partial<Extract<LessonChange, { type: 'record' }>> = {},
): LessonChange {
  const teacher = teachers.find((entry) => entry.id === lesson.teacher);
  if (!teacher) throw new Error(NO_LESSONS);
  return {
    type: 'record',
    teacher: teacher.id,
    teacher_version: teacher.version,
    lesson: lesson.id,
    lesson_version: lesson.version,
    original: lesson.original,
    day: lesson.day,
    state,
    extra: lesson.extra,
    ...extra,
  };
}

export function LessonsPanel({
  data,
  reply,
  warning,
  selected,
  today,
  heading,
  open,
  mark,
}: {
  data: Data;
  reply: LessonsReply | null;
  warning: string;
  selected: Day;
  today: Day;
  heading: Ref<HTMLHeadingElement>;
  open: (form: LessonForm) => void;
  mark: (lesson: Lesson, state: LessonState) => void;
}) {
  if (!warning && !reply?.teachers.length) return null;
  const items = reply?.items ?? [];
  const onDay = items.filter((lesson) => lesson.day === selected);
  const pending = selected === today ? pendingLessons(data, items, today) : [];
  const next = items.find((lesson) => lesson.day > selected && lesson.day >= today && lesson.state === 'planned');
  const editable = !!reply?.editable;

  function row(lesson: Lesson, dated: boolean) {
    const subject = teacherLink(data, lesson.teacher)?.subject;
    const subjectName = data.subjects.find((entry) => entry.id === subject)?.name;
    const title = subjectName ? `${subjectName} com ${lesson.name}` : `Aula com ${lesson.name}`;
    const label = `${title}, ${dayLabel(lesson.day)}`;
    const missingTime = lesson.state === 'done' && !lessonSession(data, lesson);
    const confirmable = editable && lesson.state === 'planned' && lesson.day <= today;
    const attend = () => open({ kind: 'attend', lesson: lesson.id });
    const actions = !editable
      ? []
      : [
          ...(lesson.state === 'missed' && lesson.day <= today ? [{ label: 'Tive aula…', run: attend }] : []),
          ...(lesson.state === 'done' ? [{ label: 'Não aconteceu', run: () => mark(lesson, 'missed') }] : []),
          ...(lesson.state === 'planned' && lesson.day > today
            ? [{ label: 'Não vai acontecer', run: () => mark(lesson, 'missed') }]
            : []),
          ...(lesson.state !== 'planned'
            ? [{ label: 'Voltar para prevista', run: () => mark(lesson, 'planned') }]
            : []),
          ...(lesson.state !== 'done'
            ? [{ label: 'Remarcar…', run: () => open({ kind: 'move', lesson: lesson.id }) }]
            : []),
          ...(lesson.extra
            ? [{ label: 'Excluir aula extra…', run: () => open({ kind: 'remove', lesson: lesson.id }) }]
            : []),
        ];
    return (
      <li className="lesson-row" key={lesson.id} data-state={lesson.state}>
        <span className="lesson-text">
          <span className="item-title">
            {subjectName ? (
              <SubjectTag data={data} id={subject}>
                {title}
              </SubjectTag>
            ) : (
              title
            )}
          </span>
          <small>
            {dated && (
              <>
                <time dateTime={lesson.day}>{dayLabel(lesson.day, true)}</time>
                {lesson.state === 'done' && ' · '}
              </>
            )}
            {(!dated || lesson.state === 'done') && lessonStatus(data, lesson, today)}
            {lesson.extra && ' · extra'}
          </small>
        </span>
        {(confirmable || missingTime) && (
          <span className="lesson-actions">
            {missingTime ? (
              <button type="button" className="subject-start" aria-label={`Somar ao estudo: ${label}`} onClick={attend}>
                Somar tempo
              </button>
            ) : (
              <>
                <button type="button" className="subject-start" aria-label={`Tive aula: ${label}`} onClick={attend}>
                  Tive aula
                </button>
                <button
                  type="button"
                  className="text-action"
                  aria-label={`Não tive aula: ${label}`}
                  onClick={() => mark(lesson, 'missed')}
                >
                  Não tive
                </button>
              </>
            )}
          </span>
        )}
        {actions.length > 0 && <ItemMenu title={label} actions={actions} />}
      </li>
    );
  }

  return (
    <section className="desk-list" aria-labelledby="desk-lessons">
      <div className="between surface-head">
        <h3 id="desk-lessons" ref={heading} tabIndex={-1}>
          Aulas
        </h3>
        {reply && (
          <div className="inline">
            <button type="button" className="text-action" onClick={() => open({ kind: 'manage' })}>
              Gerenciar
            </button>
            {editable && (
              <button
                type="button"
                className="text-action add-action"
                onClick={() => open({ kind: 'extra', day: selected })}
              >
                Aula extra
              </button>
            )}
          </div>
        )}
      </div>
      {warning ? (
        <p role="alert" className="preference-error">
          {warning}
        </p>
      ) : (
        <>
          {onDay.length > 0 && (
            <ul className="lesson-list" role="list" aria-label="Aulas do dia">
              {onDay.map((lesson) => row(lesson, false))}
            </ul>
          )}
          {!onDay.length && (
            <p className="muted">
              Nenhuma aula {selected === today ? 'hoje' : 'nesta data'}.
              {next && ` A próxima é com ${next.name}, ${dayLabel(next.day, true)}.`}
            </p>
          )}
          {pending.length > 0 && (
            <>
              <h4 className="lesson-pending">Para confirmar</h4>
              <ul className="lesson-list" role="list" aria-label="Aulas para confirmar">
                {pending.map((lesson) => row(lesson, true))}
              </ul>
            </>
          )}
          {!editable && <p className="muted">Para marcar presença por aqui, instale o aplicativo Finanças.</p>}
        </>
      )}
    </section>
  );
}

function DateField({ name, label, value, hint }: { name: string; label: string; value: Day; hint?: ReactNode }) {
  return (
    <label>
      {label}
      <input name={name} defaultValue={dayLabel(value)} maxLength={10} placeholder="DD/MM/AAAA" required />
      {hint && <small className="muted">{hint}</small>}
    </label>
  );
}

function SubjectField({
  subjects,
  value,
  onChange,
}: {
  subjects: Subject[];
  value?: number;
  onChange?: (subject: number) => void;
}) {
  return (
    <label>
      Matéria
      <select
        name="subject"
        required
        defaultValue={value ?? ''}
        onChange={(event) => onChange?.(Number(event.target.value))}
      >
        <option value="" disabled>
          Selecionar matéria
        </option>
        {subjects.map((subject) => (
          <option key={subject.id} value={subject.id}>
            {subject.name}
          </option>
        ))}
      </select>
    </label>
  );
}

function AttendFields({ data, lesson, teacher }: { data: Data; lesson: Lesson; teacher?: Teacher }) {
  const link = teacherLink(data, lesson.teacher);
  const [subject, setSubject] = useState(link?.subject);
  const candidates = subject === undefined ? [] : lessonCandidates(data, lesson.day, subject);
  const [source, setSource] = useState<number | 'new'>();
  // Sem uma escolha, a sessão que já existe evita contar a aula duas vezes.
  const chosen = source === 'new' || candidates.some(({ id }) => id === source) ? source : (candidates[0]?.id ?? 'new');
  const openSession = data.sessions.find(
    (session) => session.id === data.active?.session && session.day === lesson.day && session.subject === subject,
  );
  return (
    <>
      <p className="muted">
        {lesson.name} · <time dateTime={lesson.day}>{fullDayLabel(lesson.day)}</time>
      </p>
      <SubjectField subjects={openSubjects(data)} value={subject} onChange={setSubject} />
      {candidates.length > 0 && (
        <fieldset className="lesson-source">
          <legend>Tempo da aula</legend>
          {candidates.map((session) => (
            <label className="check" key={session.id}>
              <input
                type="radio"
                name="source"
                value={session.id}
                checked={chosen === session.id}
                onChange={() => setSource(session.id)}
              />
              <span>
                Já está na sessão de {duration(sessionTime(session))}
                {session.note && <small className="lesson-note">{session.note}</small>}
              </span>
            </label>
          ))}
          <label className="check">
            <input
              type="radio"
              name="source"
              value="new"
              checked={chosen === 'new'}
              onChange={() => setSource('new')}
            />
            <span>Somar à parte</span>
          </label>
        </fieldset>
      )}
      {openSession && <p>Há uma sessão aberta desta matéria. Se ela for a aula, finalize antes de confirmar.</p>}
      {chosen === 'new' && (
        <label>
          Duração em minutos
          <input name="minutes" type="number" min="1" max="1440" defaultValue={link?.minutes ?? 60} required />
        </label>
      )}
      <label>
        O que você viu na aula (opcional)
        <textarea name="note" rows={3} maxLength={1000} />
      </label>
      {!link && (
        <p className="muted">
          A matéria {chosen === 'new' && 'e a duração '}
          {chosen === 'new' ? 'valem' : 'vale'} para as próximas aulas com {lesson.name}. Ajuste em Gerenciar.
        </p>
      )}
      {teacher && lesson.state !== 'done' && (
        <p className="muted">
          Consome um crédito no Finanças. Depois {Math.abs(teacher.credits - 1) === 1 ? 'fica' : 'ficam'}{' '}
          {teacher.credits - 1}.
        </p>
      )}
    </>
  );
}

const weekdayNames = ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado', 'Domingo'];

function AgendaFields({ teacher, today }: { teacher: Teacher; today: Day }) {
  const { agenda } = teacher;
  const [pauses, setPauses] = useState(() => (agenda?.pauses ?? []).map((pause, key) => ({ ...pause, key })));
  const nextKey = useRef(pauses.length);
  const list = useRef<HTMLFieldSetElement>(null);
  return (
    <>
      <fieldset className="goal-scopes">
        <legend>Dias da semana</legend>
        <div className="task-days">
          {weekdayNames.map((name, index) => (
            <label className="goal-choice" key={name}>
              <input
                name="weekday"
                type="checkbox"
                value={index}
                aria-label={name}
                defaultChecked={agenda?.weekdays.includes(index)}
              />
              <span>{name.slice(0, 3)}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <label>
        Frequência
        <select name="interval" defaultValue={agenda?.interval ?? 1}>
          <option value="1">Toda semana</option>
          <option value="2">A cada duas semanas</option>
        </select>
      </label>
      <DateField
        name="from"
        label="Novos dias valem a partir de"
        value={agenda && agenda.since > today ? agenda.since : today}
        hint="A cada duas semanas, a contagem começa na semana desta data."
      />
      <fieldset className="lesson-pauses" ref={list} tabIndex={-1}>
        <legend>Pausas</legend>
        {!pauses.length && <p className="muted">Nenhuma pausa.</p>}
        {pauses.map((pause) => (
          <div className="lesson-pause" key={pause.key}>
            <label>
              Início
              <input
                name="pause-start"
                autoFocus={!pause.inicio}
                defaultValue={pause.inicio && dayLabel(pause.inicio)}
                maxLength={10}
                placeholder="DD/MM/AAAA"
                required
              />
            </label>
            <label>
              Fim
              <input
                name="pause-end"
                defaultValue={pause.fim && dayLabel(pause.fim)}
                maxLength={10}
                placeholder="DD/MM/AAAA"
                required
              />
            </label>
            <button
              type="button"
              className="text-action"
              aria-label={pause.inicio ? `Remover pausa de ${pauseLabel(pause)}` : 'Remover pausa nova'}
              onClick={() => {
                setPauses(pauses.filter((entry) => entry !== pause));
                list.current?.focus();
              }}
            >
              Remover
            </button>
          </div>
        ))}
        <button
          type="button"
          className="text-action add-action"
          onClick={() => setPauses([...pauses, { inicio: '', fim: '', key: nextKey.current++ }])}
        >
          Pausa
        </button>
      </fieldset>
    </>
  );
}

function agendaChange(teacher: Teacher, values: FormData, today: Day): LessonChange {
  const { agenda } = teacher;
  const weekdays = values.getAll('weekday').map(Number);
  const interval = Number(values.get('interval'));
  const from = parseDayLabel(String(values.get('from')));
  if (!weekdays.length) throw new Error('Selecione pelo menos um dia da semana.');
  if (!from) throw new Error(DATE_ERROR);
  const initial = agenda && agenda.since > today ? agenda.since : today;
  const changed =
    !agenda ||
    interval !== agenda.interval ||
    from !== initial ||
    weekdays.join() !== [...agenda.weekdays].sort((a, b) => a - b).join();
  if (changed && agenda && from < initial) throw new Error(`Use uma data a partir de ${dayLabel(initial)}.`);
  const ends = values.getAll('pause-end').map((value) => parseDayLabel(String(value)));
  const pauses = values.getAll('pause-start').map((value, index) => {
    const inicio = parseDayLabel(String(value));
    const fim = ends[index];
    if (!inicio || !fim) throw new Error(DATE_ERROR);
    if (fim < inicio) throw new Error('A pausa precisa terminar no início ou depois dele.');
    return { inicio, fim };
  });
  return {
    type: 'agenda',
    teacher: teacher.id,
    teacher_version: teacher.version,
    agenda_version: agenda?.version,
    from: changed ? from : undefined,
    weekdays,
    interval,
    pauses,
  };
}

function ManageTeachers({
  data,
  reply,
  today,
  open,
}: {
  data: Data;
  reply: LessonsReply;
  today: Day;
  open: (form: LessonForm) => void;
}) {
  return (
    <ul className="lesson-teachers" role="list">
      {reply.teachers.map((teacher) => {
        const link = teacherLink(data, teacher.id);
        const subject = data.subjects.find((entry) => entry.id === link?.subject)?.name;
        const pauses = teacher.agenda?.pauses.filter((pause) => pause.fim >= today) ?? [];
        return (
          <li key={teacher.id}>
            <h3>{teacher.name}</h3>
            <p>{teacher.agenda ? agendaLabel(teacher.agenda, today) : 'Sem dias fixos'}</p>
            {pauses.length > 0 && <p className="muted">Pausa: {pauses.map(pauseLabel).join(', ')}</p>}
            <p className="muted">
              {link ? `${subject} · ${duration(link.minutes * 60)} por aula` : 'Ainda não soma no estudo'}
              {' · '}
              {teacher.credits} {Math.abs(teacher.credits) === 1 ? 'crédito' : 'créditos'}
            </p>
            <div className="inline">
              <button
                type="button"
                aria-label={`Matéria e duração de ${teacher.name}`}
                onClick={() => open({ kind: 'study', teacher: teacher.id })}
              >
                Matéria e duração
              </button>
              {reply.editable && (
                <button
                  type="button"
                  aria-label={`Dias e pausas de ${teacher.name}`}
                  onClick={() => open({ kind: 'agenda', teacher: teacher.id })}
                >
                  Dias e pausas
                </button>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export function LessonDialog({
  form,
  data,
  reply,
  today,
  busy,
  error,
  setError,
  open,
  close,
  change,
  act,
}: {
  form: LessonForm;
  data: Data;
  reply: LessonsReply | null;
  today: Day;
  busy: boolean;
  error: string;
  setError: (error: string) => void;
  open: (form: LessonForm) => void;
  close: () => void;
  change: (change: LessonChange) => Promise<boolean>;
  act: (action: TeacherAction) => Promise<boolean>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => dialog.current?.showModal(), []);

  const lesson = 'lesson' in form ? reply?.items.find((entry) => entry.id === form.lesson) : undefined;
  const teacherId = 'teacher' in form ? form.teacher : lesson?.teacher;
  const teacher = reply?.teachers.find((entry) => entry.id === teacherId);
  const link = teacherId === undefined ? undefined : teacherLink(data, teacherId);
  const missing = !reply || ('lesson' in form && !lesson) || ('teacher' in form && !teacher);

  const session = lesson && lessonSession(data, lesson);
  // Uma sessão que já existia continua no estudo sem a aula.
  const removesTime = !!session && !session.lesson?.adopted;

  /** As telas abertas a partir de Gerenciar voltam para ela. */
  const back = () => (form.kind === 'study' || form.kind === 'agenda' ? open({ kind: 'manage' }) : close());

  async function submit(element: HTMLFormElement) {
    if (!reply) return false;
    const values = new FormData(element);
    const text = (name: string) => String(values.get(name) ?? '');
    const send = async () => {
      switch (form.kind) {
        case 'attend': {
          const source = values.get('source');
          const session = source && source !== 'new' ? Number(source) : undefined;
          const study = {
            subject: Number(text('subject')),
            minutes: Number(values.get('minutes') ?? 0),
            session,
            note: text('note'),
          };
          return change(
            lesson!.state === 'done'
              ? { type: 'study', teacher: lesson!.teacher, lesson: lesson!.id, day: lesson!.day, study }
              : recordLesson(reply, lesson!, 'done', { study }),
          );
        }
        case 'move': {
          const day = parseDayLabel(text('day'));
          if (!day) throw new Error(DATE_ERROR);
          return change(recordLesson(reply, lesson!, 'planned', { day }));
        }
        case 'remove':
          return change({
            type: 'remove_extra',
            teacher: teacher!.id,
            teacher_version: teacher!.version,
            lesson: lesson!.id,
            lesson_version: lesson!.version,
          });
        case 'extra': {
          const day = parseDayLabel(text('day'));
          const chosen = reply.teachers.find((entry) => entry.id === text('teacher'));
          if (!day) throw new Error(DATE_ERROR);
          if (!chosen) throw new Error(NO_LESSONS);
          return change({
            type: 'record',
            teacher: chosen.id,
            teacher_version: chosen.version,
            lesson_version: 0,
            original: day,
            day,
            state: 'planned',
            extra: true,
          });
        }
        case 'agenda':
          return change(agendaChange(teacher!, values, today));
        case 'study': {
          const since = parseDayLabel(text('since'));
          if (!since) throw new Error(DATE_ERROR);
          return act({
            type: 'link_teacher',
            teacher: teacher!.id,
            subject: Number(text('subject')),
            minutes: Number(text('minutes')),
            since,
          });
        }
        case 'manage':
          return true;
      }
    };
    try {
      if (!(await send())) return false;
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
      return false;
    }
    back();
    return true;
  }

  const title = {
    attend: lesson?.state === 'done' ? 'Somar aula ao estudo' : 'Tive aula',
    move: 'Remarcar aula',
    remove: 'Excluir aula extra?',
    extra: 'Aula extra',
    manage: 'Gerenciar aulas',
    study: `Aulas com ${teacher?.name}`,
    agenda: `Dias e pausas de ${teacher?.name}`,
  }[form.kind];
  const save = {
    attend: lesson?.state === 'done' ? 'Somar' : 'Confirmar aula',
    move: 'Remarcar',
    remove: 'Excluir',
    extra: 'Adicionar',
    manage: 'Fechar',
    study: 'Salvar',
    agenda: 'Salvar',
  }[form.kind];

  return (
    <dialog
      ref={dialog}
      className="desk-editor"
      aria-labelledby="lesson-title"
      onClose={close}
      onCancel={(event) => {
        if (busy) event.preventDefault();
      }}
    >
      <Form key={form.kind} className="editor-form" submit={submit}>
        <h2 id="lesson-title">{missing ? 'Aula indisponível' : title}</h2>
        <fieldset disabled={busy}>
          {missing ? (
            <p>Os dados mudaram no Finanças. Feche e tente de novo.</p>
          ) : (
            <>
              {form.kind === 'attend' && <AttendFields data={data} lesson={lesson!} teacher={teacher} />}
              {form.kind === 'move' && (
                <>
                  <p className="muted">
                    {lesson!.name} · {fullDayLabel(lesson!.day)}
                  </p>
                  <DateField name="day" label="Nova data" value={lesson!.day} />
                </>
              )}
              {form.kind === 'remove' && (
                <p>
                  A aula de {dayLabel(lesson!.day)} com {lesson!.name} sai do Finanças
                  {lesson!.state === 'done' &&
                    (removesTime ? ', o crédito volta ao saldo' : ' e o crédito volta ao saldo')}
                  {removesTime && ' e o tempo sai do estudo'}.
                </p>
              )}
              {form.kind === 'extra' && (
                <>
                  <label>
                    Professor
                    <select
                      name="teacher"
                      defaultValue={reply.teachers.length === 1 ? reply.teachers[0].id : ''}
                      required
                    >
                      <option value="" disabled>
                        Selecionar professor
                      </option>
                      {reply.teachers.map((entry) => (
                        <option key={entry.id} value={entry.id}>
                          {entry.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <DateField name="day" label="Data" value={form.day} />
                  <p className="muted">Entra como prevista. Confirme a presença depois da aula.</p>
                </>
              )}
              {form.kind === 'manage' && <ManageTeachers data={data} reply={reply} today={today} open={open} />}
              {form.kind === 'study' && (
                <>
                  <SubjectField subjects={openSubjects(data)} value={link?.subject} />
                  <label>
                    Duração em minutos
                    <input
                      name="minutes"
                      type="number"
                      min="1"
                      max="1440"
                      defaultValue={link?.minutes ?? 60}
                      required
                    />
                  </label>
                  <DateField
                    name="since"
                    label="Somar aulas realizadas desde"
                    value={link?.since ?? today}
                    hint="Inclui as que você já confirmou no Finanças."
                  />
                  <p className="muted">O tempo das aulas já somadas não muda.</p>
                </>
              )}
              {form.kind === 'agenda' && (
                <AgendaFields key={teacher!.agenda?.version} teacher={teacher!} today={today} />
              )}
            </>
          )}
          {error && (
            <p className="message error" role="alert">
              {error}
            </p>
          )}
          <div className="inline editor-actions">
            {form.kind === 'study' && link && !missing && (
              <button
                type="button"
                className="text-action"
                onClick={async () => {
                  if (await act({ type: 'unlink_teacher', teacher: link.teacher })) back();
                }}
              >
                Parar de somar
              </button>
            )}
            {form.kind !== 'manage' && (
              <button type="button" onClick={back}>
                {form.kind === 'study' || form.kind === 'agenda' ? 'Voltar' : missing ? 'Fechar' : 'Cancelar'}
              </button>
            )}
            {(form.kind === 'manage' || !missing) && (
              <button className={form.kind === 'remove' ? 'danger' : form.kind === 'manage' ? undefined : 'primary'}>
                {save}
              </button>
            )}
          </div>
        </fieldset>
      </Form>
    </dialog>
  );
}

export function LessonsReport({
  data,
  range,
  today,
  subject,
  receive,
}: {
  data: Data;
  range: { start: Day; end: Day };
  today: Day;
  subject?: number;
  receive: (value: never) => void;
}) {
  const { reply } = useLessons(range, 'tracking', receive);
  const rows = lessonTotals(data, reply?.items ?? [], today).filter(
    (row) => subject === undefined || teacherLink(data, row.id)?.subject === subject,
  );
  if (!rows.length) return null;
  return (
    <section className="surface subject-report" aria-labelledby="lessons-report">
      <h3 id="lessons-report">Aulas</h3>
      <ul className="report-lines">
        {rows.map((row) => {
          const parts = [
            row.done && `${row.done} ${row.done === 1 ? 'realizada' : 'realizadas'}`,
            row.missed && (row.missed === 1 ? '1 não aconteceu' : `${row.missed} não aconteceram`),
            row.unconfirmed && `${row.unconfirmed} sem confirmação`,
            row.planned && `${row.planned} ${row.planned === 1 ? 'prevista' : 'previstas'}`,
          ].filter(Boolean);
          return (
            <li className="between" key={row.id}>
              <span>
                {row.name}
                <small>{parts.join(' · ')}</small>
              </span>
              <strong className="figures">{row.seconds ? totalDuration(row.seconds) : '—'}</strong>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
