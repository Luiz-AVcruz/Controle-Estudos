import { useEffect, useRef, useState, type ReactNode } from 'react';

// Só a janela do Linux abre sem moldura (ver main.rs). Nas outras, a barra é a do sistema.
const ownFrame = !!window.__TAURI__ && navigator.userAgent.includes('Linux');

const call = <T,>(command: string) =>
  window.__TAURI__!.core.invoke<T>(`plugin:window|${command}`, { label: 'main' }).catch((error) => {
    console.error(command, error);
  });

const contains = (element: Element, { clientX: x, clientY: y }: MouseEvent) => {
  const box = element.getBoundingClientRect();
  return x >= box.left && x < box.right && y >= box.top && y < box.bottom;
};

/** Um diálogo aberto cobre a barra, e o clique no fundo dele chega ao próprio diálogo. */
const onBackdrop = (event: MouseEvent) => event.target instanceof HTMLDialogElement && !contains(event.target, event);

const DRAG_AREAS = '.top, .top nav, .brand, .brand img';

/** Cabeçalho do Horas, que também faz o papel de barra de título. */
export function WindowBar({ children }: { children: ReactNode }) {
  const bar = useRef<HTMLElement>(null);
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    if (!ownFrame) return;
    const root = document.documentElement;
    const update = () =>
      void call<boolean>('is_maximized').then((value) => {
        setMaximized(!!value);
        root.dataset.frame = value ? 'maximized' : 'normal';
      });
    const control = (event: MouseEvent) =>
      Array.from(bar.current!.querySelectorAll<HTMLButtonElement>('.window-controls button')).find((button) =>
        contains(button, event),
      );
    const draggable = (event: MouseEvent) =>
      event.button === 0 &&
      contains(bar.current!, event) &&
      (onBackdrop(event) ? !control(event) : (event.target as Element).matches(DRAG_AREAS));
    let start: MouseEvent | null = null;
    const down = (event: MouseEvent) => {
      start = draggable(event) ? event : null;
      if (start) event.preventDefault();
    };
    // Espera o ponteiro andar um pouco para não engolir o duplo clique.
    const move = (event: MouseEvent) => {
      if (!start || !(event.buttons & 1)) return;
      if (Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) <= 3) return;
      start = null;
      void call('start_dragging');
    };
    const double = (event: MouseEvent) => {
      if (draggable(event)) void call('toggle_maximize');
    };
    const click = (event: MouseEvent) => {
      if (onBackdrop(event)) control(event)?.click();
    };
    update();
    addEventListener('resize', update);
    addEventListener('mousedown', down);
    addEventListener('mousemove', move);
    addEventListener('dblclick', double);
    addEventListener('click', click);
    return () => {
      removeEventListener('resize', update);
      removeEventListener('mousedown', down);
      removeEventListener('mousemove', move);
      removeEventListener('dblclick', double);
      removeEventListener('click', click);
    };
  }, []);

  const button = (label: string, command: string, path: string) => (
    <button type="button" aria-label={label} title={label} data-command={command} onClick={() => void call(command)}>
      <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
        <path d={path} />
      </svg>
    </button>
  );

  return (
    <header className="top" ref={bar}>
      {children}
      {ownFrame && (
        <div className="window-controls" role="group" aria-label="Janela">
          {button('Minimizar', 'minimize', 'M1.5 6h9')}
          {button(
            maximized ? 'Restaurar' : 'Maximizar',
            'toggle_maximize',
            maximized ? 'M1.5 3.5h7v7h-7zM3.5 3.5v-2h7v7h-2' : 'M1.5 1.5h9v9h-9z',
          )}
          {button('Fechar', 'close', 'M1.5 1.5l9 9M10.5 1.5l-9 9')}
        </div>
      )}
    </header>
  );
}
