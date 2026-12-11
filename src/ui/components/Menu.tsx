import type { LucideIcon } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { Tooltip } from './Tooltip';

export interface MenuItem {
  label: string;
  shortcut?: string;
  onSelect: () => void;
}

interface MenuProps {
  icon: LucideIcon;
  /** Nombre accesible del botón. */
  label: string;
  hint?: string;
  items: MenuItem[];
}

/** Botón de icono que despliega una lista de acciones, con flechas, Inicio, Fin y Escape. */
export function Menu({ icon: Icon, label, hint, items }: MenuProps) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const id = useId();

  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) button.current?.focus();
  };
  const entries = () => [...(list.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];

  useEffect(() => {
    if (!open) return;
    entries()[0]?.focus();
    const onPointerDown = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    return () => window.removeEventListener('pointerdown', onPointerDown, true);
  }, [open]);

  const onKeyDown = (event: React.KeyboardEvent) => {
    const all = entries();
    const at = all.indexOf(document.activeElement as HTMLElement);
    const go = (index: number) => {
      event.preventDefault();
      all[(index + all.length) % all.length]?.focus();
    };
    if (event.key === 'ArrowDown') go(at + 1);
    else if (event.key === 'ArrowUp') go(at - 1);
    else if (event.key === 'Home') go(0);
    else if (event.key === 'End') go(all.length - 1);
    else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close(true);
    } else if (event.key === 'Tab') close(false);
  };

  return (
    <div ref={root} className="relative">
      <Tooltip label={label} hint={hint} disabled={open}>
        <button
          ref={button}
          type="button"
          aria-label={label}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-controls={open ? id : undefined}
          onClick={() => setOpen(!open)}
          className="inline-flex size-7 shrink-0 items-center justify-center rounded-control text-ink-soft transition-colors hover:bg-raised-hover hover:text-ink aria-expanded:bg-raised aria-expanded:text-ink"
        >
          <Icon size={18} aria-hidden />
        </button>
      </Tooltip>
      {open && (
        <div
          ref={list}
          id={id}
          role="menu"
          aria-label={label}
          onKeyDown={onKeyDown}
          className="absolute top-full left-0 z-30 mt-2 flex min-w-56 flex-col rounded-well border border-edge bg-panel p-1 shadow-lg shadow-sunken/60"
        >
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              onClick={() => {
                close(true);
                item.onSelect();
              }}
              className="flex items-center justify-between gap-6 rounded-control px-3 py-2 text-left text-ink transition-colors hover:bg-raised-hover focus-visible:bg-raised-hover"
            >
              <span>{item.label}</span>
              {item.shortcut && <kbd className="font-sans text-label text-ink-soft">{item.shortcut}</kbd>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
