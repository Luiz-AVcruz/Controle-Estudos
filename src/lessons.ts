import { dayLabel, duration, rangeLabel, sessionTime, shift, sum } from './study.ts';
import type { Data, Day, Session } from './study.ts';

export type LessonState = 'planned' | 'done' | 'missed';
export type Lesson = {
  id: string;
  teacher: string;
  name: string;
  day: Day;
  original: Day;
  state: LessonState;
  extra: boolean;
  version: number;
};
// Os campos das pausas seguem o registro do Finanças.
export type Pause = { inicio: Day; fim: Day };
export type Agenda = { version: number; since: Day; weekdays: number[]; interval: number; pauses: Pause[] };
export type Teacher = { id: string; name: string; version: number; credits: number; agenda: Agenda | null };
export type LessonStudy = { subject: number; minutes: number; session?: number; note: string };
export type LessonChange =
  | {
      type: 'record';
      teacher: string;
      teacher_version: number;
      lesson?: string;
      lesson_version: number;
      original: Day;
      day: Day;
      state: LessonState;
      extra: boolean;
      study?: LessonStudy;
    }
  | { type: 'study'; teacher: string; lesson: string; day: Day; study: LessonStudy }
  | { type: 'remove_extra'; teacher: string; teacher_version: number; lesson: string; lesson_version: number }
  | {
      type: 'agenda';
      teacher: string;
      teacher_version: number;
      agenda_version?: number;
      from?: Day;
      weekdays: number[];
      interval: number;
      pauses: Pause[];
    };

/** Dias passados em que uma aula sem confirmação ainda é lembrada. */
export const PENDING_DAYS = 60;
const UPCOMING_DAYS = 45;

export const lessonsRange = (selected: Day, today: Day) => ({
  start: shift(selected < today ? selected : today, -PENDING_DAYS),
  end: shift(selected > today ? selected : today, UPCOMING_DAYS),
});

export const lessonSession = (data: Data, lesson: Lesson) =>
  data.sessions.find((session) => session.lesson?.id === lesson.id);

export const teacherLink = (data: Data, teacher: string) => data.teachers?.find((link) => link.teacher === teacher);

/** Aula realizada que ainda não entrou no estudo de um professor já ligado a uma matéria. */
const needsTime = (data: Data, lesson: Lesson) => {
  const link = teacherLink(data, lesson.teacher);
  return lesson.state === 'done' && !!link && lesson.day >= link.since && !lessonSession(data, lesson);
};

export function pendingLessons(data: Data, lessons: Lesson[], today: Day) {
  const oldest = shift(today, -PENDING_DAYS);
  return lessons.filter(
    (lesson) => lesson.day < today && lesson.day >= oldest && (lesson.state === 'planned' || needsTime(data, lesson)),
  );
}

export function lessonStatus(data: Data, lesson: Lesson, today: Day) {
  if (lesson.state === 'missed') return 'Não aconteceu';
  if (lesson.state === 'planned') return lesson.day < today ? 'Sem confirmação' : 'Prevista';
  const session = lessonSession(data, lesson);
  return session ? `Realizada · ${duration(sessionTime(session))}` : 'Realizada · fora do tempo de estudo';
}

/** Sessões que podem conter o tempo da aula, para não somar duas vezes. */
export const lessonCandidates = (data: Data, day: Day, subject: number): Session[] =>
  data.sessions.filter(
    (session) =>
      session.day === day && session.subject === subject && !session.lesson && session.id !== data.active?.session,
  );

const plural = ['segundas', 'terças', 'quartas', 'quintas', 'sextas', 'sábados', 'domingos'];

export function agendaLabel({ weekdays, interval, since }: Agenda, today: Day) {
  const names = [...weekdays].sort().map((day) => plural[day]);
  const days = names.length > 1 ? `${names.slice(0, -1).join(', ')} e ${names[names.length - 1]}` : (names[0] ?? '');
  const text = days.charAt(0).toUpperCase() + days.slice(1) + (interval === 2 ? ', a cada duas semanas' : '');
  return since > today ? `${text}, a partir de ${dayLabel(since)}` : text;
}

export const pauseLabel = ({ inicio, fim }: Pause) =>
  inicio === fim ? dayLabel(inicio) : rangeLabel({ start: inicio, end: shift(fim, 1) });

export function lessonTotals(data: Data, lessons: Lesson[], today: Day) {
  const totals = new Map<
    string,
    { name: string; done: number; missed: number; unconfirmed: number; planned: number; seconds: number }
  >();
  for (const lesson of lessons) {
    const row = totals.get(lesson.teacher) ?? {
      name: lesson.name,
      done: 0,
      missed: 0,
      unconfirmed: 0,
      planned: 0,
      seconds: 0,
    };
    const session = lessonSession(data, lesson);
    if (lesson.state === 'planned') row[lesson.day < today ? 'unconfirmed' : 'planned']++;
    else row[lesson.state]++;
    if (lesson.state === 'done' && session) row.seconds = sum([row.seconds, sessionTime(session)]);
    totals.set(lesson.teacher, row);
  }
  return [...totals].map(([id, row]) => ({ id, ...row }));
}
