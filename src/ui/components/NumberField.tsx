import { type PointerEvent, useEffect, useRef, useState } from 'react';

const DRAG_THRESHOLD = 3;

interface NumberFieldProps {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
  /** Rodean todo un arrastre o una flecha mantenida, para que sea un solo paso de deshacer. */
  onGestureStart?: () => void;
  onGestureEnd?: () => void;
  /** Cuánto hay que arrastrar para subir una unidad. */
  pixelsPerUnit?: number;
  className?: string;
  'aria-describedby'?: string;
}

/** Número entero: se escribe, se cambia con las flechas o se arrastra (a la derecha o arriba, sube). */
export function NumberField({
  label,
  value,
  min,
  max,
  onChange,
  onGestureStart,
  onGestureEnd,
  pixelsPerUnit = 2,
  className = '',
  'aria-describedby': describedBy,
}: NumberFieldProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const discard = useRef(false);
  const drag = useRef<{ x: number; y: number; value: number; moved: boolean } | null>(null);
  const inGesture = useRef(false);
  const onEnd = useRef(onGestureEnd);

  const set = (next: number) => {
    const clamped = Math.min(max, Math.max(min, Math.round(next)));
    if (clamped !== value) onChange(clamped);
  };
  const parse = (text: string): number | null => {
    const number = Number(text.trim().replace(',', '.'));
    return text.trim() === '' || !Number.isFinite(number) ? null : number;
  };
  const begin = () => {
    if (inGesture.current) return;
    inGesture.current = true;
    onGestureStart?.();
  };
  const end = () => {
    if (!inGesture.current) return;
    inGesture.current = false;
    onEnd.current?.();
  };

  useEffect(() => {
    onEnd.current = onGestureEnd;
  });
  useEffect(() => end, []);

  const onPointerDown = (event: PointerEvent<HTMLInputElement>) => {
    if (event.button !== 0 || event.currentTarget === document.activeElement) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    drag.current = { x: event.clientX, y: event.clientY, value, moved: false };
  };
  const onPointerMove = (event: PointerEvent) => {
    const current = drag.current;
    if (!current) return;
    // También hacia arriba y abajo: cada cual lo arrastra como está acostumbrado.
    const distance = event.clientX - current.x + current.y - event.clientY;
    if (!current.moved && Math.abs(distance) < DRAG_THRESHOLD) return;
    current.moved = true;
    begin();
    set(current.value + distance / pixelsPerUnit);
  };
  const endDrag = () => {
    drag.current = null;
    end();
  };

  return (
    <input
      type="text"
      inputMode="numeric"
      role="spinbutton"
      aria-label={label}
      aria-describedby={describedBy}
      aria-valuenow={value}
      aria-valuemin={min}
      aria-valuemax={max}
      autoComplete="off"
      value={draft ?? String(value)}
      onChange={(event) => setDraft(event.target.value)}
      onKeyDown={(event) => {
        const step = { ArrowUp: 1, ArrowDown: -1, PageUp: 10, PageDown: -10 }[event.key];
        if (step !== undefined) {
          event.preventDefault();
          begin();
          set((draft === null ? value : (parse(draft) ?? value)) + step);
          setDraft(null);
        } else if (event.key === 'Enter' || event.key === 'Escape') {
          discard.current = event.key === 'Escape';
          event.currentTarget.blur();
        }
      }}
      onKeyUp={end}
      onBlur={() => {
        const typed = draft === null || discard.current ? null : parse(draft);
        discard.current = false;
        setDraft(null);
        if (typed !== null) set(typed);
        end();
      }}
      // Sin foco, arrastrar cambia el valor y un clic lo deja listo para escribir.
      onMouseDown={(event) => {
        if (event.currentTarget !== document.activeElement) event.preventDefault();
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(event) => {
        const clicked = drag.current !== null && !drag.current.moved;
        endDrag();
        if (!clicked) return;
        event.currentTarget.focus();
        event.currentTarget.select();
      }}
      onLostPointerCapture={endDrag}
      className={`h-6 cursor-ew-resize touch-none rounded-control bg-transparent px-1.5 font-medium tabular-nums transition-colors hover:bg-raised-hover focus:cursor-text focus:bg-sunken ${className}`}
    />
  );
}
