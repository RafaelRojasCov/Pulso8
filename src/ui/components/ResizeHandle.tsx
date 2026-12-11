import { type PointerEvent, useRef } from 'react';

const STEP = 16;

interface ResizeHandleProps {
  label: string;
  value: number;
  min: number;
  max: number;
  onResize: (value: number) => void;
  onReset: () => void;
  onDragChange?: (dragging: boolean) => void;
}

/** Borde superior de un panel; se arrastra o se mueve con las flechas. Doble clic: tamaño inicial. */
export function ResizeHandle({ label, value, min, max, onResize, onReset, onDragChange }: ResizeHandleProps) {
  const drag = useRef<{ y: number; value: number } | null>(null);

  const start = (event: PointerEvent) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    drag.current = { y: event.clientY, value };
    onDragChange?.(true);
  };
  const end = () => {
    drag.current = null;
    onDragChange?.(false);
  };

  return (
    <div
      role="separator"
      aria-orientation="horizontal"
      aria-label={label}
      aria-valuenow={value}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={0}
      onPointerDown={start}
      onPointerMove={(event) => {
        if (drag.current) onResize(drag.current.value + drag.current.y - event.clientY);
      }}
      onPointerUp={end}
      onLostPointerCapture={end}
      onDoubleClick={onReset}
      onKeyDown={(event) => {
        const next = {
          ArrowUp: value + STEP,
          ArrowDown: value - STEP,
          Home: min,
          End: max,
        }[event.key];
        if (next === undefined) return;
        event.preventDefault();
        onResize(next);
      }}
      className="absolute inset-x-0 -top-1 z-10 h-2 cursor-ns-resize touch-none before:absolute before:inset-x-0 before:top-1 before:h-px before:bg-line before:transition-colors hover:before:bg-edge focus-visible:outline-offset-0"
    />
  );
}
