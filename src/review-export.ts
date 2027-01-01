import {
  dailyGoalLabel,
  goalMarked,
  dailyGoalStatus,
  dayStudy,
  duration,
  fullDayLabel,
  localToday,
  MAX_DAY,
  MIN_DAY,
  sessionTime,
  studyDateNote,
} from './study.ts';
import { speech, type Say } from './space.ts';
import type { Data, Day, Session } from './study.ts';

export type DayReview = {
  note: string;
  next_step: string;
  audio: 'webm' | 'ogg' | 'm4a' | 'wav' | 'mp3' | null;
};

function escapeMarkdown(value: string) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/([\\`*_{}[\]~])/g, '\\$1');
}

function literal(value: string) {
  return escapeMarkdown(value)
    .replace(/\r\n?|\n/g, ' ↵ ')
    .trim();
}

function noteParagraphs(value: string) {
  return escapeMarkdown(value.trim())
    .replace(/\r\n?/g, '\n')
    .replace(/^( {0,3})([-+#=]|\d+[.)])/gm, (_, space: string, prefix: string) => {
      const escaped = prefix.length === 1 ? `\\${prefix}` : prefix.replace(/[.)]$/, '\\$&');
      return space + escaped;
    });
}

function validDay(day: Day) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day < MIN_DAY || day > MAX_DAY) return false;
  const date = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === day;
}

const subjectName = (data: Data, id: number, t: Say) =>
  data.subjects.find((subject) => subject.id === id)?.name ?? `${t('Matéria')} ${id}`;
const exerciseTitle = (data: Data, id: number, t: Say) =>
  data.exercises.find((exercise) => exercise.id === id)?.title ?? `${t('Exercício')} ${id}`;

function sessionMarkdown(data: Data, session: Session, t: Say) {
  const total = sessionTime(session, null, 0);
  const attempts = session.attempts.map(
    (attempt) => `  - ${literal(exerciseTitle(data, attempt.exercise, t))}: ${duration(attempt.seconds)}`,
  );
  const lines = [`- **${literal(subjectName(data, session.subject, t))}** — ${duration(total)}`];
  const dateNote = studyDateNote(session.day, session.studied_on);
  if (dateNote) lines.push(`  - ${dateNote}`);
  if (session.other > 0) lines.push(`  - ${t('Sem exercício')}: ${duration(session.other)}`);
  lines.push(...attempts);
  if (session.note?.trim()) lines.push(`  - Anotação: ${literal(session.note)}`);
  return lines.join('\n');
}

function dailyTargetSummary(
  targetSeconds: number,
  studyTime: number,
  day: Day,
  today: Day,
  status: 'met' | 'missed' | 'pending' | null,
) {
  if (!targetSeconds) return 'Sem meta definida';
  if (status === 'met' && studyTime < targetSeconds)
    return `Cumprida manualmente — ${duration(studyTime)} de ${duration(targetSeconds)} registrados`;
  if (status === 'met') return `Cumprida — ${duration(studyTime)} de ${duration(targetSeconds)}`;
  if (status === 'missed') {
    return `Não cumprida — ${duration(studyTime)} de ${duration(targetSeconds)} (faltaram ${duration(targetSeconds - studyTime)})`;
  }
  if (day > today && !studyTime) return `Planejada — ${duration(studyTime)} de ${duration(targetSeconds)}`;
  return `Em andamento — ${duration(studyTime)} de ${duration(targetSeconds)} (faltam ${duration(Math.max(0, targetSeconds - studyTime))})`;
}

export function reviewMarkdown(
  data: Data,
  day: Day,
  review: DayReview,
  { today = localToday(), t = speech.study }: { today?: Day; t?: Say } = {},
): string {
  if (!validDay(day)) throw new RangeError(`Data inválida: ${day}`);
  if (!validDay(today)) throw new RangeError(`Data de referência inválida: ${today}`);

  const daily = dayStudy(data, day, 0);
  const targetStatus = dailyGoalStatus(daily.dailyTarget, daily.studyTime, day, today, goalMarked(data, day));
  const dailyGoalSummary = dailyTargetSummary(daily.dailyTarget, daily.studyTime, day, today, targetStatus);
  const sessions = daily.sessions;
  const subjectIds = new Set([...daily.timeBySubject.keys(), ...daily.goals.map((goal) => goal.subject)]);
  const exercises = new Map(daily.exercises.map((exercise) => [exercise.id, exercise]));
  for (const session of sessions) {
    for (const attempt of session.attempts) {
      const exercise = data.exercises.find((entry) => entry.id === attempt.exercise);
      if (exercise) exercises.set(exercise.id, exercise);
    }
  }

  const sections = [
    `# ${t('Revisão de estudo')} — ${day}\n\n${fullDayLabel(day)}`,
    `## Resumo\n\n**${t('Tempo estudado')}:** ${duration(daily.studyTime)}\n\n**Meta diária:** ${dailyGoalSummary}`,
  ];

  if (subjectIds.size) {
    const goalsBySubject = new Map(daily.goals.map(({ subject, minutes }) => [subject, minutes * 60]));
    const rows = [...subjectIds]
      .sort((a, b) => subjectName(data, a, t).localeCompare(subjectName(data, b, t), 'pt-BR'))
      .map((id) => {
        const studied = daily.timeBySubject.get(id) ?? 0;
        const goal = goalsBySubject.get(id);
        const progress = goal
          ? ` · Meta de ${duration(goal)} (${dailyGoalLabel(goal, studied, day, today, goalMarked(data, day, id))})`
          : '';
        return `- **${literal(subjectName(data, id, t))}** — ${duration(studied)}${progress}`;
      });
    sections.push(`## ${t('Matérias e metas')}\n\n${rows.join('\n')}`);
  }

  if (sessions.length)
    sections.push(`## Sessões\n\n${sessions.map((session) => sessionMarkdown(data, session, t)).join('\n')}`);

  if (exercises.size) {
    const rows = [...exercises.values()]
      .sort((a, b) => a.title.localeCompare(b.title, 'pt-BR'))
      .map((exercise) => {
        const status = exercise.done ? `${t('Concluído em')} ${literal(exercise.done)}` : 'Pendente';
        const studied = daily.timeByExercise.get(exercise.id) ?? 0;
        const time = studied > 0 ? ` · ${t('estudado')} por ${duration(studied)}` : '';
        return `- **${literal(exercise.title)}** — ${status}${time}`;
      });
    sections.push(`## ${t('Exercícios')}\n\n${rows.join('\n')}`);
  }

  if (daily.tasks.length) {
    const rows = daily.tasks.map((task) => `- **${literal(task.title)}** — ${task.done ? 'Concluído' : 'Pendente'}`);
    sections.push(`## Afazeres\n\n${rows.join('\n')}`);
  }

  if (review.note.trim()) sections.push(`## Anotações\n\n${noteParagraphs(review.note)}`);
  if (review.next_step.trim()) sections.push(`## Próximo passo\n\n${literal(review.next_step)}`);
  if (review.audio) sections.push(`## Áudio\n\n[Áudio da revisão](./horas-${day}.${review.audio})`);

  return `${sections.join('\n\n')}\n`;
}
