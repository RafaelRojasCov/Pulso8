import { type KeyboardEvent, useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import type { MenuItem } from './Menu';

const GAP = 8;

interface PopupMenuProps {
  /** Nombre accesible del menú. */
  label: string;
  items: readonly MenuItem[];
  /** Dónde se abre (el puntero o la esquina de un botón); null = cerrado. */
  at: { x: number; y: number } | null;
  /** `refocus`: se cerró con el teclado o eligiendo, y el foco debe volver a quien lo abrió. */
  onClose: (refocus: boolean) => void;
}

/**
 * Menú que se abre en un punto (clic derecho o un botón «más»), por encima de todo y siempre
 * dentro de la ventana. Con flechas, Inicio, Fin y Escape, como `Menu`.
 */
export function PopupMenu({ label, items, at, onClose }: PopupMenuProps) {
  const list = useRef<HTMLDivElement>(null);
  const entries = () => [...(list.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];

  useLayoutEffect(() => {
    const element = list.current;
    if (!element || !at) return;
    const { offsetWidth: width, offsetHeight: height } = element;
    element.style.left = `${Math.max(GAP, Math.min(at.x, window.innerWidth - width - GAP))}px`;
    element.style.top = `${Math.max(GAP, Math.min(at.y, window.innerHeight - height - GAP))}px`;
    entries()[0]?.focus();
  }, [at]);

  useEffect(() => {
    if (!at) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!list.current?.contains(event.target as Node)) onClose(false);
    };
    const onBlur = () => onClose(false);
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('blur', onBlur);
    };
  }, [at, onClose]);

  if (!at) return null;

  const onKeyDown = (event: KeyboardEvent) => {
    const all = entries();
    const current = all.indexOf(document.activeElement as HTMLElement);
    const go = (index: number) => {
      event.preventDefault();
      all[(index + all.length) % all.length]?.focus();
    };
    if (event.key === 'ArrowDown') go(current + 1);
    else if (event.key === 'ArrowUp') go(current - 1);
    else if (event.key === 'Home') go(0);
    else if (event.key === 'End') go(all.length - 1);
    else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onClose(true);
    } else if (event.key === 'Tab') {
      event.preventDefault();
      onClose(true);
    }
  };

  return createPortal(
    <div
      ref={list}
      role="menu"
      aria-label={label}
      onKeyDown={onKeyDown}
      onContextMenu={(event) => event.preventDefault()}
      className="fixed z-40 flex min-w-48 flex-col rounded-well border border-edge bg-panel p-1 shadow-lg shadow-sunken/60"
    >
      {items.map((item) => (
        <button
          key={item.label}
          type="button"
          role="menuitem"
          tabIndex={-1}
          onClick={() => {
            onClose(true);
            item.onSelect();
          }}
          className="flex items-center rounded-control px-3 py-2 text-left text-ink transition-colors hover:bg-raised-hover focus-visible:bg-raised-hover"
        >
          {item.label}
        </button>
      ))}
    </div>,
    document.body,
  );
}
