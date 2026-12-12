import { type KeyboardEvent, type PointerEvent, type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Tooltip } from './Tooltip';

/** Píxeles de arrastre vertical para recorrer todo el mando. */
const DRAG_RANGE = 150;
/** Con Alt, el arrastre va diez veces más fino. */
const FINE = 0.1;
/** Unidades por píxel de rueda: una muesca (unos 100 px) mueve 5 unidades de 100. */
const WHEEL_UNITS_PER_PIXEL = 0.05;
const LINE_PIXELS = 16;
/** La rueda forma un solo cambio mientras no pase este tiempo sin moverla. */
const WHEEL_IDLE = 400;
const KEY_STEPS: Record<string, number> = {
  ArrowUp: 1,
  ArrowRight: 1,
  ArrowDown: -1,
  ArrowLeft: -1,
  PageUp: 10,
  PageDown: -10,
};

/** Recorrido del mando: 270°, desde abajo a la izquierda hasta abajo a la derecha. */
const SWEEP = 270;
const SIZE = 20;
const RADIUS = 7.5;
const CENTER = SIZE / 2;

type Mode = 'drag' | 'keys' | 'wheel';

interface KnobProps {
  /** Nombre accesible, sin el valor (el valor va en `aria-valuetext`). */
  label: string;
  /** Título de la explicación, con el valor ya escrito. */
  tip: (valueText: string) => string;
  hint?: string;
  value: number;
  min: number;
  max: number;
  /** Al que vuelve el doble clic. */
  defaultValue: number;
  /** El valor como se lee: «80 %». */
  format: (value: number) => string;
  color: string;
  /** Rodean cada cambio (un arrastre, una tecla mantenida, un giro de rueda, un doble clic), para que sea un solo paso de deshacer. */
  onBegin: () => void;
  /** El valor nuevo, entero y dentro de los límites. Vale por sí solo: no se suma al anterior. */
  onChange: (value: number) => void;
  onEnd: () => void;
}

/** Punto de la circunferencia del mando en la fracción `t` (0..1) del recorrido. */
function point(t: number, radius = RADIUS): [number, number] {
  const angle = ((-SWEEP / 2 + t * SWEEP - 90) * Math.PI) / 180;
  return [CENTER + radius * Math.cos(angle), CENTER + radius * Math.sin(angle)];
}

/** Arco del recorrido de 0 a `t`. */
function arc(t: number): string {
  const [x0, y0] = point(0);
  const [x1, y1] = point(t);
  const large = t * SWEEP > 180 ? 1 : 0;
  return `M ${x0} ${y0} A ${RADIUS} ${RADIUS} 0 ${large} 1 ${x1} ${y1}`;
}

/**
 * Mando giratorio pequeño, como los de FL Studio: se arrastra arriba o abajo, se gira con la
 * rueda, se mueve con el teclado (flechas, Re Pág/Av Pág, Inicio/Fin) y el doble clic lo
 * devuelve a su valor por defecto. Mientras se mueve con el ratón, enseña el valor encima.
 */
export function Knob({ label, tip, hint, value: stored, min, max, defaultValue, format, color, onBegin, onChange, onEnd }: KnobProps) {
  const ref = useRef<HTMLDivElement>(null);
  const mode = useRef<Mode | null>(null);
  // Durante un cambio, el último valor pedido: lo de fuera puede ir un cuadro por detrás.
  const [live, setLive] = useState<number | null>(null);
  const value = live ?? stored;
  const drag = useRef<{ y: number; value: number; fine: boolean } | null>(null);
  const wheel = useRef({ rest: 0, timer: undefined as ReturnType<typeof setTimeout> | undefined });
  const [showing, setShowing] = useState(false);
  // Los manejadores de la rueda y de la ventana se registran una vez: leen lo último por aquí.
  const latest = useRef({ value, min, max, onBegin, onChange, onEnd });
  useLayoutEffect(() => {
    latest.current = { value, min, max, onBegin, onChange, onEnd };
  });

  const clamp = (next: number) => Math.min(latest.current.max, Math.max(latest.current.min, Math.round(next)));
  const finish = () => {
    clearTimeout(wheel.current.timer);
    drag.current = null;
    setShowing(false);
    setLive(null);
    if (mode.current === null) return;
    mode.current = null;
    latest.current.onEnd();
  };
  const begin = (next: Mode) => {
    if (mode.current === next) return;
    finish();
    mode.current = next;
    latest.current.onBegin();
  };
  const set = (next: number) => {
    const clamped = clamp(next);
    if (clamped === latest.current.value) return;
    latest.current.value = clamped;
    setLive(clamped);
    latest.current.onChange(clamped);
  };

  useEffect(() => {
    const element = ref.current!;
    // React registra la rueda como pasiva: aquí sí se puede evitar que desplace la cuadrícula.
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) return;
      const pixels = (event.deltaMode === 1 ? LINE_PIXELS : 1) * (Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : -event.deltaX);
      if (pixels === 0) return;
      event.preventDefault();
      begin('wheel');
      setShowing(true);
      const state = wheel.current;
      // Si se pasa del borde, lo que sobra no se guarda para la vuelta.
      const wanted = latest.current.value + state.rest - pixels * WHEEL_UNITS_PER_PIXEL;
      const next = clamp(wanted);
      state.rest = next === latest.current.min || next === latest.current.max ? 0 : wanted - next;
      set(next);
      clearTimeout(state.timer);
      state.timer = setTimeout(finish, WHEEL_IDLE);
    };
    // Una tecla en cualquier sitio (deshacer, por ejemplo) cierra el giro de rueda antes de actuar.
    const onAnyKey = () => {
      if (mode.current === 'wheel') finish();
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('keydown', onAnyKey, true);
    window.addEventListener('blur', finish);
    return () => {
      element.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onAnyKey, true);
      window.removeEventListener('blur', finish);
      finish();
    };
    // `finish`, `begin` y `set` solo leen refs: basta con registrarlos una vez.
  }, []);

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    // Sin evitar lo de por defecto: el clic le da el foco (sin anillo, porque es con el ratón)
    // y luego valen las flechas; `select-none` impide que el arrastre seleccione texto.
    event.currentTarget.setPointerCapture?.(event.pointerId);
    begin('drag');
    drag.current = { y: event.clientY, value, fine: event.altKey };
  };
  const onPointerMove = (event: PointerEvent) => {
    const current = drag.current;
    if (!current) return;
    // Al pulsar o soltar Alt a medio camino, el arrastre sigue desde donde está, sin saltar.
    if (event.altKey !== current.fine) Object.assign(current, { y: event.clientY, value, fine: event.altKey });
    const units = ((current.y - event.clientY) / DRAG_RANGE) * (max - min) * (current.fine ? FINE : 1);
    if (units !== 0) setShowing(true);
    set(current.value + units);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.altKey || event.metaKey || event.ctrlKey) return;
    const step = KEY_STEPS[event.key];
    const next = step !== undefined ? value + step : event.key === 'Home' ? min : event.key === 'End' ? max : null;
    if (next === null) return;
    event.preventDefault();
    begin('keys');
    set(next);
  };

  const fraction = max > min ? (value - min) / (max - min) : 0;
  const [tipX, tipY] = point(fraction, RADIUS - 3.5);
  return (
    <Tooltip label={tip(format(value))} hint={hint} disabled={showing}>
      <div
        ref={ref}
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={format(value)}
        aria-orientation="vertical"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={() => mode.current === 'drag' && finish()}
        onLostPointerCapture={() => mode.current === 'drag' && finish()}
        onDoubleClick={() => {
          begin('drag');
          set(defaultValue);
          finish();
        }}
        onKeyDown={onKeyDown}
        onKeyUp={() => mode.current === 'keys' && finish()}
        onBlur={finish}
        className="flex size-6 shrink-0 cursor-ns-resize touch-none items-center select-none justify-center rounded-control transition-colors hover:bg-raised-hover"
      >
        <svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`} aria-hidden>
          <path d={arc(1)} fill="none" stroke="var(--color-edge)" strokeWidth={2} strokeLinecap="round" />
          {fraction > 0 && <path d={arc(fraction)} fill="none" stroke={color} strokeWidth={2.5} strokeLinecap="round" />}
          <line x1={CENTER} y1={CENTER} x2={tipX} y2={tipY} stroke="var(--color-ink)" strokeWidth={1.75} strokeLinecap="round" />
        </svg>
        {showing && <Readout anchor={ref} text={format(value)} />}
      </div>
    </Tooltip>
  );
}

/** El valor encima del mando mientras se mueve con el ratón. */
function Readout({ anchor, text }: { anchor: RefObject<HTMLElement | null>; text: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const bubble = ref.current;
    const target = anchor.current?.getBoundingClientRect();
    if (!bubble || !target) return;
    const gap = 6;
    const above = target.top - gap - bubble.offsetHeight;
    bubble.style.top = `${above >= gap ? above : target.bottom + gap}px`;
    bubble.style.left = `${target.left + target.width / 2 - bubble.offsetWidth / 2}px`;
  });
  return createPortal(
    <div
      ref={ref}
      aria-hidden
      className="pointer-events-none fixed z-50 rounded-control border border-line bg-raised px-2 py-0.5 font-medium tabular-nums shadow-lg shadow-sunken/60"
    >
      {text}
    </div>,
    // Dentro de un <dialog> modal solo se ve lo que está dentro de él.
    anchor.current?.closest('dialog') ?? document.body,
  );
}
