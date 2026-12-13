import { useRef } from 'react';
import type { ReactNode } from 'react';

export function PlannedItems<T extends { done: unknown }>({
  items,
  render,
}: {
  items: T[];
  render: (item: T) => ReactNode;
}) {
  const pending = items.filter((item) => !item.done);
  const done = items.filter((item) => item.done);
  return [...pending, ...done].map(render);
}

export function ItemActions({
  title,
  rename,
  move,
  skip,
  removeLabel,
  remove,
}: {
  title: string;
  rename?: () => void;
  move?: () => void;
  skip?: () => void;
  removeLabel: 'Excluir' | 'Retirar do dia' | 'Encerrar repetição';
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
      <summary className="item-trigger" aria-label={`Opções para ${title}`} title="Opções" ref={trigger}>
        <span aria-hidden="true">···</span>
      </summary>
      <div className="item-options" role="group" aria-label={`Ações para ${title}`}>
        {(
          [
            ['Editar', rename],
            ['Mover para outra data', move],
            ['Retirar deste dia', skip],
            [removeLabel, remove],
          ] as const
        ).map(
          ([label, action]) =>
            action && (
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
            ),
        )}
      </div>
    </details>
  );
}
