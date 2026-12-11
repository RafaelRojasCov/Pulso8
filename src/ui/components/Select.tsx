import { AnimatePresence, motion } from 'motion/react';
import { Check, ChevronDown } from 'lucide-react';
import {
  type KeyboardEvent as ReactKeyboardEvent,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { FAST, useTransition } from '../motion';
import { placeList } from './placeList';

export interface SelectOption<T extends string> {
  value: T;
  label: string;
}

export interface SelectProps<T extends string> {
  /** Nombre accesible del selector. */
  label: string;
  value: T;
  options: readonly SelectOption<T>[];
  onChange: (value: T) => void;
  /** Ancho, con una clase de Tailwind. */
  className?: string;
}

const PAGE = 10;
const TYPE_AHEAD_MS = 600;

/** Deja a la vista la opción `item` dentro de la lista desplazable; `center` la pone en medio. */
function reveal(list: HTMLElement, item: HTMLElement, center: boolean) {
  const top = item.offsetTop;
  const bottom = top + item.offsetHeight;
  if (center) list.scrollTop = top - (list.clientHeight - item.offsetHeight) / 2;
  else if (top < list.scrollTop) list.scrollTop = top;
  else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
}

/**
 * Selector propio (patrón «select-only combobox» de la APG): un botón con la opción elegida y una
 * lista que se abre en un portal, siempre dentro de la ventana. El foco no sale del botón; la
 * opción activa se anuncia con aria-activedescendant. Se usa igual que un `<select>`:
 * `<Select label="Compás" value={v} options={[{ value, label }]} onChange={…} className="w-24" />`.
 */
export function Select<T extends string>({ label, value, options, onChange, className = '' }: SelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [host, setHost] = useState<Element | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  /** La opción activa la movió el teclado: solo entonces la lista se desplaza para mostrarla. */
  const byKey = useRef(true);
  const typed = useRef({ text: '', timer: undefined as ReturnType<typeof setTimeout> | undefined });
  const id = useId();
  const optionId = (index: number) => `${id}-${index}`;
  const selected = Math.max(
    0,
    options.findIndex((option) => option.value === value),
  );

  const openAt = (index: number) => {
    // Dentro de un <dialog> modal solo se ve lo que está dentro de él: la lista va ahí.
    setHost(button.current?.closest('dialog') ?? document.body);
    // Safari y WebKit no dan el foco a un botón al hacer clic: sin él, el teclado no llegaría a la lista.
    button.current?.focus();
    setActive(index);
    setOpen(true);
  };
  const close = () => setOpen(false);
  const choose = (index: number) => {
    const option = options[index];
    if (option && option.value !== value) onChange(option.value);
  };
  const commit = (index: number) => {
    choose(index);
    close();
    button.current?.focus();
  };

  // Elegida con el ratón, se suelta el foco (como el selector nativo): Espacio vuelve a reproducir.
  const pick = (index: number) => {
    choose(index);
    close();
    button.current?.blur();
  };

  useEffect(() => () => clearTimeout(typed.current.timer), []);

  // Cerrar al pulsar fuera.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!button.current?.contains(target) && !list.current?.contains(target)) setOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    return () => window.removeEventListener('pointerdown', onPointerDown, true);
  }, [open]);

  const typeAhead = (key: string): number | null => {
    const state = typed.current;
    clearTimeout(state.timer);
    state.timer = setTimeout(() => (state.text = ''), TYPE_AHEAD_MS);
    state.text += key.toLowerCase();
    const same = [...state.text].every((char) => char === state.text[0]);
    // Una misma letra repetida recorre las opciones que empiezan por ella.
    const prefix = same ? state.text[0]! : state.text;
    const from = same ? active + 1 : active;
    const order = options.map((_, i) => (from + i) % options.length);
    const found = order.find((i) => options[i]!.label.toLowerCase().startsWith(prefix));
    return found ?? null;
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    const { key } = event;
    const last = options.length - 1;
    const printable = key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey;
    const typing = printable && (key !== ' ' || typed.current.text !== '');
    const go = (index: number) => {
      event.preventDefault();
      byKey.current = true;
      if (!open) openAt(index);
      else setActive(Math.max(0, Math.min(last, index)));
    };

    if (!open) {
      if (key === 'Enter' || key === ' ' || key === 'ArrowDown' || key === 'ArrowUp') go(selected);
      else if (key === 'Home') go(0);
      else if (key === 'End') go(last);
      else if (typing) {
        const found = typeAhead(key);
        if (found !== null) go(found);
      }
      return;
    }
    if (key === 'ArrowDown' && event.altKey) go(active);
    else if (key === 'ArrowUp' && event.altKey) {
      event.preventDefault();
      commit(active);
    } else if (key === 'ArrowDown') go(active + 1);
    else if (key === 'ArrowUp') go(active - 1);
    else if (key === 'Home') go(0);
    else if (key === 'End') go(last);
    else if (key === 'PageDown') go(active + PAGE);
    else if (key === 'PageUp') go(active - PAGE);
    else if (key === 'Enter' || (key === ' ' && !typing)) {
      event.preventDefault();
      commit(active);
    } else if (key === 'Escape') {
      event.preventDefault();
      // Que no cierre también el diálogo que contiene al selector.
      event.stopPropagation();
      close();
    } else if (key === 'Tab') {
      // Elige y deja que el Tab siga su camino.
      choose(active);
      close();
    } else if (typing) {
      const found = typeAhead(key);
      if (found !== null) go(found);
      else event.preventDefault();
    }
  };

  return (
    <div className={`relative ${className}`}>
      <button
        ref={button}
        type="button"
        role="combobox"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-activedescendant={open ? optionId(active) : undefined}
        onKeyDown={onKeyDown}
        // El espacio abre con la tecla pulsada; que al soltarla no cuente además como un clic.
        onKeyUp={(event) => {
          if (event.key === ' ') event.preventDefault();
        }}
        onClick={(event) => {
          // Un clic de teclado (detail 0) ya lo atendió onKeyDown.
          if (event.detail === 0) return;
          if (open) close();
          else openAt(selected);
        }}
        className="flex h-6 w-full cursor-pointer items-center rounded-control bg-transparent pr-6 pl-1.5 text-left font-medium text-ink transition-colors hover:bg-raised-hover aria-expanded:bg-raised-hover"
      >
        <span className="truncate">{options[selected]?.label}</span>
      </button>
      <ChevronDown
        size={14}
        aria-hidden
        className="pointer-events-none absolute top-1/2 right-1.5 -translate-y-1/2 text-ink-soft"
      />
      {host &&
        createPortal(
          <AnimatePresence>
            {open && (
              <List
                key="list"
                id={id}
                label={label}
                anchor={button}
                listRef={list}
                options={options}
                selected={selected}
                active={active}
                optionId={optionId}
                byKey={byKey}
                onActive={(index) => {
                  byKey.current = false;
                  setActive(index);
                }}
                onPick={pick}
              />
            )}
          </AnimatePresence>,
          host,
        )}
    </div>
  );
}

interface ListProps<T extends string> {
  id: string;
  label: string;
  anchor: React.RefObject<HTMLElement | null>;
  listRef: React.RefObject<HTMLDivElement | null>;
  options: readonly SelectOption<T>[];
  selected: number;
  active: number;
  optionId: (index: number) => string;
  byKey: React.RefObject<boolean>;
  onActive: (index: number) => void;
  onPick: (index: number) => void;
}

function List<T extends string>({
  id,
  label,
  anchor,
  listRef,
  options,
  selected,
  active,
  optionId,
  byKey,
  onActive,
  onPick,
}: ListProps<T>) {
  const transition = useTransition(FAST);
  const opened = useRef(false);

  const place = useCallback(() => {
    const el = listRef.current;
    const box = anchor.current?.getBoundingClientRect();
    if (!el || !box) return;
    // Medir sin límite de alto hace que el navegador recorte el desplazamiento: se guarda y se devuelve.
    const scrolled = el.scrollTop;
    // Se mide sin límite de alto para saber cuánto ocuparía entera.
    el.style.maxHeight = 'none';
    el.style.minWidth = '0';
    el.style.maxWidth = 'none';
    const chrome = el.offsetHeight - el.clientHeight;
    const where = placeList(
      box,
      { width: el.offsetWidth, height: el.scrollHeight + chrome },
      { width: document.documentElement.clientWidth || window.innerWidth, height: window.innerHeight },
    );
    Object.assign(el.style, {
      top: `${where.top}px`,
      left: `${where.left}px`,
      maxHeight: `${where.maxHeight}px`,
      maxWidth: `${where.maxWidth}px`,
      minWidth: `${where.minWidth}px`,
      transformOrigin: where.side === 'below' ? 'top' : 'bottom',
    });
    el.scrollTop = scrolled;
  }, [anchor, listRef]);

  // Colocar y, la primera vez, dejar a la vista la opción elegida; antes de pintar.
  useLayoutEffect(() => {
    place();
    const el = listRef.current;
    const item = el?.children[active] as HTMLElement | undefined;
    // Con el ratón no: la lista no debe moverse bajo el cursor.
    if (el && item && (!opened.current || byKey.current)) reveal(el, item, !opened.current);
    opened.current = true;
  });

  // Recolocar al cambiar la ventana o desplazarse cualquier contenedor (menos la propia lista).
  useEffect(() => {
    const onScroll = (event: Event) => {
      if (event.target instanceof Node && listRef.current?.contains(event.target)) return;
      place();
    };
    window.addEventListener('resize', place);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [place, listRef]);

  return (
    <motion.div
      ref={listRef}
      id={id}
      role="listbox"
      aria-label={label}
      initial={{ opacity: 0, scale: 0.97 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.97 }}
      transition={transition}
      // El botón conserva el foco: pulsar en la lista no debe quitárselo.
      onMouseDown={(event) => event.preventDefault()}
      className="fixed top-0 left-0 z-50 overflow-y-auto overscroll-contain rounded-well border border-edge bg-panel p-1 shadow-lg shadow-sunken/60"
    >
      {options.map((option, index) => (
        <div
          key={option.value}
          id={optionId(index)}
          role="option"
          aria-selected={index === selected}
          onClick={() => onPick(index)}
          onPointerMove={() => index !== active && onActive(index)}
          className={`flex cursor-pointer items-center gap-2 rounded-control py-1.5 pr-3 pl-2 whitespace-nowrap text-ink transition-colors ${
            index === active ? 'bg-raised-hover' : ''
          } ${index === selected ? 'font-medium' : ''}`}
        >
          <span className="flex size-4 shrink-0 items-center justify-center text-accent">
            {index === selected && <Check size={14} aria-hidden />}
          </span>
          <span>{option.label}</span>
        </div>
      ))}
    </motion.div>
  );
}
