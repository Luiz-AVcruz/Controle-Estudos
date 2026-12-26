import type { ReactNode } from 'react';
import { subjectHue } from './study';
import type { Data } from './study';

/** Nome com a cor da matéria, que se repete nas listas e nos gráficos. */
export function SubjectTag({ data, id, children }: { data: Data; id?: number; children: ReactNode }) {
  return (
    <span className="subject-tag" data-hue={subjectHue(data, id)}>
      {children}
    </span>
  );
}

export function SubjectShares({ data, shares }: { data: Data; shares: [subject: number, seconds: number][] }) {
  return shares.map(([subject, seconds]) => (
    <span key={subject} data-hue={subjectHue(data, subject)} style={{ flexGrow: seconds }} />
  ));
}
