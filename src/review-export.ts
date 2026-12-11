import { dayStudy, duration, fullDayLabel, MAX_DAY, MIN_DAY, sessionTime } from './study.ts';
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

const subjectName = (data: Data, id: number) =>
  data.subjects.find((subject) => subject.id === id)?.name ?? `Matéria ${id}`;
const exerciseTitle = (data: Data, id: number) =>
  data.exercises.find((exercise) => exercise.id === id)?.title ?? `Exercício ${id}`;

function sessionMarkdown(data: Data, session: Session) {
  const total = sessionTime(session, null, 0);
  const attempts = session.attempts.map(
    (attempt) => `  - ${literal(exerciseTitle(data, attempt.exercise))}: ${duration(attempt.seconds)}`,
  );
  const lines = [`- **${literal(subjectName(data, session.subject))}** — ${duration(total)}`];
  if (session.other > 0) lines.push(`  - Sem exercício: ${duration(session.other)}`);
  lines.push(...attempts);
  if (session.note?.trim()) lines.push(`  - Anotação: ${literal(session.note)}`);
  return lines.join('\n');
}

export function reviewMarkdown(data: Data, day: Day, review: DayReview): string {
  if (!validDay(day)) throw new RangeError(`Data inválida: ${day}`);

  const daily = dayStudy(data, day, 0);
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
    `# Revisão de estudo — ${day}\n\n${fullDayLabel(day)}`,
    `## Resumo\n\n**Tempo estudado:** ${duration(daily.studyTime)}`,
  ];

  if (subjectIds.size) {
    const goalsBySubject = new Map<number, number>();
    for (const goal of daily.goals) {
      goalsBySubject.set(goal.subject, (goalsBySubject.get(goal.subject) ?? 0) + goal.minutes);
    }
    const rows = [...subjectIds]
      .sort((a, b) => subjectName(data, a).localeCompare(subjectName(data, b), 'pt-BR'))
      .map((id) => {
        const studied = daily.timeBySubject.get(id) ?? 0;
        const goal = goalsBySubject.get(id);
        const remaining = goal === undefined ? 0 : goal * 60 - studied;
        const progress =
          goal === undefined
            ? ''
            : ` · Meta de ${duration(goal * 60)} ${remaining > 0 ? `(faltam ${duration(remaining)})` : '(atingida)'}`;
        return `- **${literal(subjectName(data, id))}** — ${duration(studied)}${progress}`;
      });
    sections.push(`## Matérias e metas\n\n${rows.join('\n')}`);
  }

  if (sessions.length)
    sections.push(`## Sessões\n\n${sessions.map((session) => sessionMarkdown(data, session)).join('\n')}`);

  if (exercises.size) {
    const rows = [...exercises.values()]
      .sort((a, b) => a.title.localeCompare(b.title, 'pt-BR'))
      .map((exercise) => {
        const status = exercise.done ? `Concluído em ${literal(exercise.done)}` : 'Pendente';
        const studied = daily.timeByExercise.get(exercise.id) ?? 0;
        const time = studied > 0 ? ` · estudado por ${duration(studied)}` : '';
        return `- **${literal(exercise.title)}** — ${status}${time}`;
      });
    sections.push(`## Exercícios\n\n${rows.join('\n')}`);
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
