import { useRef } from 'react';
import type { ReactNode } from 'react';

export function PlannedGroups<T extends { id: number; done: unknown }>({
  items,
  render,
}: {
  items: T[];
  render: (item: T) => ReactNode;
}) {
  return [false, true].flatMap((done) => {
    const group = items.filter((item) => Boolean(item.done) === done);
    return group.length
      ? [
          <h4 className="planned-group-title" key={String(done)}>
            {done ? 'Concluídos' : 'Pendentes'}
          </h4>,
          ...group.map(render),
        ]
      : [];
  });
}

export function ItemActions({
  title,
  rename,
  move,
  removeLabel,
  remove,
}: {
  title: string;
  rename: () => void;
  move: () => void;
  removeLabel: 'Excluir' | 'Retirar do dia';
  remove: () => void;
}) {
  const menu = useRef<HTMLDetailsElement>(null);
  const trigger = useRef<HTMLElement>(null);

  function close() {
    if (menu.current) menu.current.open = false;
    trigger.current?.focus();
  }

  return (
    <details
      className="item-menu"
      ref={menu}
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && menu.current?.open) {
          event.preventDefault();
          close();
        }
      }}
    >
      <summary aria-label={`Opções para ${title}`} ref={trigger}>
        Opções
      </summary>
      <div className="item-options" role="group" aria-label={`Ações para ${title}`}>
        {(
          [
            ['Editar', rename],
            ['Mover para outra data', move],
            [removeLabel, remove],
          ] as const
        ).map(([label, action]) => (
          <button
            key={label}
            type="button"
            onClick={() => {
              close();
              action();
            }}
          >
            {label}
          </button>
        ))}
      </div>
    </details>
  );
}
