import { useLayoutEffect, useRef, useState } from 'react';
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

type ItemAction = { label: string; run?: () => void };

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
  const actions = [
    { label: 'Editar', run: rename },
    { label: 'Mover para outra data', run: move },
    { label: 'Retirar deste dia', run: skip },
    { label: removeLabel, run: remove },
  ];
  return <ItemMenu title={title} actions={actions.filter((action) => action.run)} />;
}

/** Uma ação sem função aparece desligada. */
export function ItemMenu({ title, actions }: { title: string; actions: ItemAction[] }) {
  const menu = useRef<HTMLDetailsElement>(null);
  const trigger = useRef<HTMLElement>(null);

  const [open, setOpen] = useState(false);
  const options = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const root = menu.current;
    const list = options.current;
    if (!open || !root || !list) return;
    const position = () => {
      const { top, bottom } = root.getBoundingClientRect();
      const below = window.innerHeight - bottom;
      list.toggleAttribute('data-above', below < list.offsetHeight + 6 && top > below);
    };
    const dismiss = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.contains(event.target)) root.open = false;
    };
    position();
    window.addEventListener('resize', position);
    document.addEventListener('pointerdown', dismiss);
    return () => {
      window.removeEventListener('resize', position);
      document.removeEventListener('pointerdown', dismiss);
    };
  }, [open]);

  function close() {
    if (menu.current) menu.current.open = false;
    trigger.current?.focus();
  }

  return (
    <details
      className="item-menu"
      ref={menu}
      onToggle={(event) => setOpen(event.currentTarget.open)}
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
      <div ref={options} className="item-options" role="group" aria-label={`Ações para ${title}`}>
        {actions.map(({ label, run }) => (
          <button
            key={label}
            type="button"
            disabled={!run}
            onClick={() => {
              close();
              run?.();
            }}
          >
            {label}
          </button>
        ))}
      </div>
    </details>
  );
}
