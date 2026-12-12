import { motion } from 'motion/react';
import {
  cloneElement,
  type ReactElement,
  type RefObject,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { FAST, useTransition } from '../motion';

const HOVER_DELAY = 450;
const FOCUS_DELAY = 200;
/** Margen para llevar el cursor hasta la explicación sin que se cierre. */
const LEAVE_DELAY = 120;
const GAP = 8;

export interface TooltipContent {
  label: string;
  hint?: string;
  shortcut?: string;
}

interface TooltipProps extends TooltipContent {
  /** No hay nada que explicar ahora mismo. */
  disabled?: boolean;
  /** Un único elemento que acepte `aria-describedby`. */
  children: ReactElement<{ 'aria-describedby'?: string }>;
}

/** Explicación de un control, al pasar el cursor o llegar con el teclado. */
export function Tooltip({ children, disabled = false, ...content }: TooltipProps) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLSpanElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const pressed = useRef(false);
  const id = useId();

  const schedule = (next: boolean, delay: number) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setOpen(next), delay);
  };
  const close = () => {
    clearTimeout(timer.current);
    setOpen(false);
  };

  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  return (
    <span
      ref={anchor}
      className="contents"
      onPointerEnter={(event) => {
        if (event.pointerType !== 'touch' && !pressed.current) schedule(true, HOVER_DELAY);
      }}
      onPointerLeave={() => {
        pressed.current = false;
        schedule(false, LEAVE_DELAY);
      }}
      onPointerDown={() => {
        // Ya se está usando: la explicación estorba hasta que el cursor salga.
        pressed.current = true;
        close();
      }}
      onFocus={(event) => {
        if (!pressed.current && event.target.matches(':focus-visible')) schedule(true, FOCUS_DELAY);
      }}
      onBlur={close}
    >
      {cloneElement(children, open && !disabled && content.hint ? { 'aria-describedby': id } : {})}
      {open &&
        !disabled &&
        // Dentro de un <dialog> modal solo se ve lo que está dentro de él: la explicación va ahí.
        createPortal(<Bubble {...content} id={id} anchor={anchor} />, anchor.current?.closest('dialog') ?? document.body)}
    </span>
  );
}

interface BubbleProps extends TooltipContent {
  id: string;
  anchor: RefObject<HTMLElement | null>;
}

function Bubble({ label, hint, shortcut, id, anchor }: BubbleProps) {
  const transition = useTransition(FAST);
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const bubble = ref.current;
    const target = anchor.current?.firstElementChild?.getBoundingClientRect();
    if (!bubble || !target) return;
    const { offsetWidth: width, offsetHeight: height } = bubble;
    const above = target.top - GAP - height;
    const below = target.bottom + GAP;
    const fitsBelow = below + height <= window.innerHeight - GAP;
    const top = fitsBelow ? below : above;
    const left = target.left + target.width / 2 - width / 2;
    bubble.style.top = `${top}px`;
    bubble.style.left = `${Math.max(GAP, Math.min(left, window.innerWidth - width - GAP))}px`;
  });

  return (
    <motion.div
      ref={ref}
      role="tooltip"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={transition}
      className="fixed z-50 max-w-64 rounded-control border border-line bg-raised px-3 py-2 shadow-lg shadow-sunken/60"
    >
      <div className="flex items-baseline justify-between gap-4">
        <span className="font-medium">{label}</span>
        {shortcut && <kbd className="shrink-0 font-sans text-label text-ink-soft">{shortcut}</kbd>}
      </div>
      {hint && (
        <p id={id} className="mt-0.5 text-ink-soft">
          {hint}
        </p>
      )}
    </motion.div>
  );
}
