import { useRef, useState, type HTMLAttributes, type ReactNode, type PointerEvent } from 'react';
import { categoryLayout, taskOrder, moveId, type Data } from './study';
import type { OrganizationAction } from './task-form';

type Drop = { target: number | null; category: number | null; after: boolean };
type GripProps = {
  kind: 'category' | 'task';
  header?: { expanded: boolean; toggle: () => void; count: ReactNode };
  id: number;
  name: string;
  group: number | null;
  neighbors: number[];
  data: Data;
  act: (action: OrganizationAction) => Promise<boolean>;
};

export function Grip({ header, kind, id, name, group, neighbors, data, act }: GripProps) {
  const start = useRef<{ x: number; y: number } | null>(null);
  const moved = useRef(false);
  const menu = useRef<HTMLDetailsElement>(null);
  const position = neighbors.indexOf(id);
  const marker = useRef<HTMLElement | null>(null);
  const [drag, setDrag] = useState<{ x: number; y: number }>();
  function clear() {
    marker.current?.removeAttribute('data-drop');
    marker.current = null;
  }
  function locate(event: PointerEvent<HTMLElement>): Drop | undefined {
    clear();
    const { clientX: x, clientY: y } = event;
    const hit = document.elementFromPoint(x, y);
    const area = hit?.closest<HTMLElement>(kind === 'category' ? '[data-section]' : '[data-group]');
    if (!area) return;
    const category = Number(area.dataset.group) || null;
    const row = kind === 'category' ? area : hit?.closest<HTMLElement>('[data-task]');
    const target = kind === 'category' ? Number(area.dataset.section) : Number(row?.dataset.task) || null;
    if (target === id || (!target && kind === 'category')) return;
    const element = row ?? area;
    const rect = element.getBoundingClientRect();
    const after =
      !row ||
      (kind === 'category'
        ? neighbors.indexOf(id) < neighbors.indexOf(Number(target))
        : y > rect.top + rect.height / 2);
    marker.current = element;
    element.dataset.drop = after ? 'after' : 'before';
    return { target, category, after };
  }
  async function move({ target, category, after }: Drop) {
    const ids = moveId(kind === 'category' ? neighbors : taskOrder(data), id, target, after);
    const ok = await act(
      kind === 'category'
        ? { type: 'reorder_categories', ...categoryLayout(data, ids) }
        : { type: 'reorder_tasks', ids, id, category },
    );
    if (ok)
      requestAnimationFrame(() =>
        document.querySelector<HTMLElement>('[data-grip="' + id + '"]')?.focus({ preventScroll: true }),
      );
  }
  function cancel() {
    start.current = null;
    clear();
    setDrag(undefined);
  }
  function shift(after: boolean) {
    const target = neighbors[position + (after ? 1 : -1)];
    if (!target) return;
    if (menu.current) menu.current.open = false;
    void move({ target, after, category: group });
  }
  const destinations =
    kind === 'task' && data.categories?.length
      ? [...data.categories, { id: null, name: 'Sem categoria' }].filter((c) => c.id !== group)
      : [];
  const pointerHandlers: HTMLAttributes<HTMLElement> = {
    onPointerDown: (event) => {
      if (!event.isPrimary || event.button !== 0) return;
      event.preventDefault();
      moved.current = false;
      event.currentTarget.focus({ preventScroll: true });
      event.currentTarget.setPointerCapture(event.pointerId);
      start.current = { x: event.clientX, y: event.clientY };
    },
    onPointerMove: (event) => {
      const from = start.current;
      if (!from || (!moved.current && Math.hypot(event.clientX - from.x, event.clientY - from.y) < 5)) return;
      moved.current = true;
      if (menu.current) menu.current.open = false;
      setDrag({ x: event.clientX, y: event.clientY });
      if (event.clientY < 40 || event.clientY > window.innerHeight - 40)
        window.scrollBy(0, event.clientY < 40 ? -16 : 16);
      locate(event);
    },
    onPointerUp: (event) => {
      const drop = moved.current && start.current && locate(event);
      cancel();
      if (drop) void move(drop);
    },
    onLostPointerCapture: cancel,
    onPointerCancel: cancel,
  };
  return (
    <>
      {(!header || neighbors.length > 1) && (
        <details
          ref={menu}
          className="item-menu subject-grip task-grip"
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              cancel();
              event.currentTarget.open = false;
              event.currentTarget.querySelector('summary')?.focus();
            }
          }}
          onToggle={(event) => {
            const root = event.currentTarget;
            if (!root.open) return;
            const list = root.querySelector<HTMLElement>('.item-options')!;
            const { top, bottom } = root.getBoundingClientRect();
            list.toggleAttribute(
              'data-above',
              window.innerHeight - bottom < list.offsetHeight + 6 && top > window.innerHeight - bottom,
            );
          }}
        >
          <summary
            onClick={(event) => {
              if (event.detail && moved.current) event.preventDefault();
              moved.current = false;
            }}
            data-grip={id}
            data-dragging={!!drag || undefined}
            aria-label={'Mover ' + name}
            title="Arraste ou use as setas ↑ e ↓"
            aria-keyshortcuts="ArrowUp ArrowDown"
            {...pointerHandlers}
            onKeyDown={(event) => {
              if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
              event.preventDefault();
              shift(event.key === 'ArrowDown');
            }}
          >
            <span className="grip-dots" aria-hidden="true" />
            {drag && (
              <span
                aria-hidden="true"
                className="subject-drag-preview"
                style={{
                  left: Math.max(8, Math.min(drag.x + 12, window.innerWidth - 178)),
                  top: Math.max(4, drag.y - 42),
                }}
              >
                {name}
              </span>
            )}
          </summary>
          <div className="item-options" role="group" aria-label={'Mover ' + name}>
            {neighbors.length > 1 && (
              <>
                <button type="button" disabled={position === 0} onClick={() => shift(false)}>
                  Mover para cima
                </button>
                <button type="button" disabled={position === neighbors.length - 1} onClick={() => shift(true)}>
                  Mover para baixo
                </button>
              </>
            )}
            {destinations.map((c) => (
              <button
                type="button"
                key={c.id ?? 'none'}
                onClick={() => {
                  if (menu.current) menu.current.open = false;
                  void move({ category: c.id, target: null, after: true });
                }}
              >
                Mover para {c.name}
              </button>
            ))}
          </div>
        </details>
      )}
      {header && (
        <button
          type="button"
          className="group-toggle"
          aria-expanded={header.expanded}
          {...(neighbors.length > 1 ? pointerHandlers : {})}
          onClick={(event) => {
            if (!event.detail || !moved.current) header.toggle();
            moved.current = false;
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') cancel();
          }}
        >
          <span>{name}</span>
          <small>{header.count}</small>
        </button>
      )}
    </>
  );
}
