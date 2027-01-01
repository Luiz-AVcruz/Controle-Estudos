import { useRef, useState } from 'react';
import type { PointerEvent, RefObject } from 'react';
import { ItemMenu } from './planned-items';
import { useSay } from './space';
import { SubjectTag } from './subject-tag';
import { dailyGoalLabel, dailyGoalStatus, duration, studyDayAction, subjectHue } from './study';
import type { Data, GoalTask, Day, Subject } from './study';

export function StudySubjects({
  data,
  subjects,
  archived,
  heading,
  goalTasks,
  timeBySubject,
  day,
  today,
  current,
  switchBlock,
  add,
  editGoal,
  start,
  switchTo,
  move,
  rename,
  archive,
  restore,
}: {
  data: Data;
  subjects: Subject[];
  archived: Subject[];
  heading: RefObject<HTMLHeadingElement | null>;
  goalTasks: GoalTask[];
  timeBySubject: Map<number, number>;
  day: Day;
  today: Day;
  current?: number;
  switchBlock: string;
  add: () => void;
  editGoal: (subject: Subject) => void;
  start: (id: number, opener: HTMLButtonElement) => void;
  switchTo: (id: number, opener: HTMLButtonElement) => void;
  move: (id: number, before: number | null) => Promise<boolean>;
  rename: (subject: Subject) => void;
  archive: (subject: Subject) => void;
  restore: (id: number) => void;
}) {
  const t = useSay();
  const list = useRef<HTMLUListElement>(null);
  const pointer = useRef<{ id: number; subject: number; x: number; y: number } | undefined>(undefined);
  const moved = useRef(false);
  const [drag, setDrag] = useState<{ id: number; x: number; y: number; position?: number }>();
  const [announcement, setAnnouncement] = useState('');
  const startLabel = studyDayAction(day, today);
  const draggedIndex = subjects.findIndex((subject) => subject.id === drag?.id);
  const insertion = drag?.position !== draggedIndex && drag?.position !== draggedIndex + 1 ? drag?.position : undefined;

  function insertionIndex(x: number, y: number) {
    const element = list.current;
    if (!element) return;
    const bounds = element.getBoundingClientRect();
    if (x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom) return;
    const rows = Array.from(element.children);
    const index = rows.findIndex((row) => {
      const { top, height } = row.getBoundingClientRect();
      return y < top + height / 2;
    });
    return index === -1 ? rows.length : index;
  }

  function beginDrag(event: PointerEvent<HTMLElement>, subject: number) {
    if (!event.isPrimary || event.button !== 0) return;
    event.preventDefault();
    pointer.current = { id: event.pointerId, subject, x: event.clientX, y: event.clientY };
    moved.current = false;
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function moveDrag(event: PointerEvent<HTMLElement>) {
    const from = pointer.current;
    if (from?.id !== event.pointerId) return;
    const { clientX: x, clientY: y } = event;
    if (!moved.current && Math.hypot(x - from.x, y - from.y) < 6) return;
    moved.current = true;
    const menu = event.currentTarget.closest('details')!;
    menu.open = false;
    setDrag({ id: from.subject, x, y, position: insertionIndex(x, y) });
  }

  function cancelDrag() {
    pointer.current = undefined;
    setDrag(undefined);
  }

  function endDrag(event: PointerEvent<HTMLElement>) {
    const from = pointer.current;
    if (from?.id !== event.pointerId) return;
    const position = moved.current ? insertionIndex(event.clientX, event.clientY) : undefined;
    cancelDrag();
    if (position !== undefined) void place(from.subject, position);
  }

  async function place(id: number, position: number) {
    const from = subjects.findIndex((subject) => subject.id === id);
    if (position === from || position === from + 1) return;
    if (await move(id, subjects[position]?.id ?? null)) {
      const destination = position > from ? position : position + 1;
      setAnnouncement(`${subjects[from].name} ${t('movida para a posição')} ${destination}.`);
      requestAnimationFrame(() => list.current?.querySelector<HTMLElement>(`[data-subject="${id}"] summary`)?.focus());
    }
  }

  return (
    <section className="surface desk-subjects" aria-labelledby="desk-subjects">
      <div className="between surface-head">
        <h3 id="desk-subjects" ref={heading} tabIndex={-1}>
          {t('Matérias')}
        </h3>
        <button type="button" className={`${subjects.length ? 'text-action' : 'primary'} add-action`} onClick={add}>
          {t('Nova matéria')}
        </button>
      </div>
      {switchBlock && (
        <p className="muted" id="switch-block">
          {switchBlock}
        </p>
      )}
      {!subjects.length && <p className="muted">{t('Adicione uma matéria para começar a cronometrar.')}</p>}
      <ul className="subject-list" role="list" ref={list} data-dragging={!!drag || undefined}>
        {subjects.map((subject, index) => {
          const goal = goalTasks.find((item) => item.subject === subject.id);
          const target = goal?.target ?? 0;
          const time = timeBySubject.get(subject.id) ?? 0;
          const outcome = dailyGoalStatus(target, time, day, today, goal?.done);
          const slot =
            insertion === index
              ? 'before'
              : insertion === subjects.length && index === subjects.length - 1
                ? 'after'
                : undefined;

          return (
            <li
              className="subject"
              key={subject.id}
              data-subject={subject.id}
              data-hue={subjectHue(data, subject.id)}
              data-current={current === subject.id || undefined}
              data-dragging={drag?.id === subject.id || undefined}
              data-insertion={slot}
            >
              {subjects.length > 1 && (
                <details
                  className="item-menu subject-grip"
                  onBlur={(event) => {
                    if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Escape' && (event.currentTarget.open || drag)) {
                      event.preventDefault();
                      cancelDrag();
                      event.currentTarget.open = false;
                      event.currentTarget.querySelector('summary')?.focus();
                    }
                  }}
                >
                  <summary
                    aria-label={`Mover ${subject.name}`}
                    title="Arraste para mover"
                    onPointerDown={(event) => beginDrag(event, subject.id)}
                    onPointerMove={moveDrag}
                    onPointerUp={endDrag}
                    onPointerCancel={cancelDrag}
                    onLostPointerCapture={cancelDrag}
                    onClick={(event) => {
                      if (event.detail > 0 && moved.current) event.preventDefault();
                      moved.current = false;
                    }}
                  >
                    <span className="grip-dots" aria-hidden="true" />
                  </summary>
                  <div className="item-options" role="group" aria-label={`Posição de ${subject.name}`}>
                    {[
                      { label: 'Mover para cima', enabled: index > 0, position: index - 1 },
                      { label: 'Mover para baixo', enabled: index < subjects.length - 1, position: index + 2 },
                    ].map(({ label, enabled, position }) => (
                      <button
                        key={label}
                        type="button"
                        disabled={!enabled}
                        onClick={(event) => {
                          const menu = event.currentTarget.closest('details')!;
                          menu.open = false;
                          menu.querySelector('summary')?.focus();
                          void place(subject.id, position);
                        }}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </details>
              )}
              <div className="subject-info">
                <strong>
                  <SubjectTag data={data} id={subject.id}>
                    {subject.name}
                  </SubjectTag>
                </strong>
                <div className="subject-meta">
                  <button
                    type="button"
                    className="text-action subject-goal"
                    aria-label={`${target ? 'Editar' : 'Definir'} meta de ${subject.name}`}
                    onClick={() => editGoal(subject)}
                  >
                    {target ? `Meta de ${duration(target)}` : 'Definir meta'}
                  </button>
                  {outcome && outcome !== 'pending' && (
                    <span className="goal-outcome" data-outcome={outcome}>
                      {outcome === 'met' ? dailyGoalLabel(target, time, day, today, goal?.done) : 'Não cumprida'}
                    </span>
                  )}
                </div>
                {target > 0 && (
                  <progress
                    aria-label={`Progresso da meta de ${subject.name}`}
                    max={target}
                    value={Math.min(time, target)}
                  />
                )}
              </div>
              <strong className={`subject-time figures${time === 0 ? ' muted' : ''}`}>
                {time ? duration(time) : '0 min'}
              </strong>
              {current === subject.id ? (
                <span className="start-current">Atual</span>
              ) : current === undefined ? (
                <button
                  type="button"
                  className="subject-start"
                  aria-label={`${startLabel} sessão de ${subject.name}`}
                  onClick={(event) => start(subject.id, event.currentTarget)}
                >
                  {startLabel}
                </button>
              ) : (
                <button
                  type="button"
                  className="subject-start"
                  disabled={!!switchBlock}
                  aria-label={`Trocar para ${subject.name}`}
                  aria-describedby={switchBlock ? 'switch-block' : undefined}
                  onClick={(event) => switchTo(subject.id, event.currentTarget)}
                >
                  Trocar
                </button>
              )}
              <ItemMenu
                title={subject.name}
                actions={[
                  { label: 'Renomear', run: () => rename(subject) },
                  current === subject.id
                    ? { label: 'Finalize a sessão para arquivar' }
                    : { label: 'Arquivar', run: () => archive(subject) },
                ]}
              />
            </li>
          );
        })}
      </ul>
      {archived.length > 0 && (
        <details className="archived-subjects">
          <summary>
            {archived.length} {t(archived.length === 1 ? 'matéria arquivada' : 'matérias arquivadas')}
          </summary>
          <ul className="report-lines">
            {archived.map((subject) => (
              <li className="between" key={subject.id}>
                <span>{subject.name}</span>
                <button
                  type="button"
                  className="text-action"
                  aria-label={`Reativar ${subject.name}`}
                  onClick={() => restore(subject.id)}
                >
                  Reativar
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
      {drag && draggedIndex !== -1 && (
        <div
          aria-hidden="true"
          className="subject-drag-preview"
          style={{ left: Math.max(8, Math.min(drag.x + 10, window.innerWidth - 178)), top: Math.max(4, drag.y - 42) }}
        >
          {subjects[draggedIndex].name}
        </div>
      )}
      <span className="sr-only" role="status">
        {announcement}
      </span>
    </section>
  );
}
