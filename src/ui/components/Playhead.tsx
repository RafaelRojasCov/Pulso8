import { type KeyboardEvent, type PointerEvent, useEffect, useMemo, useRef, useState } from 'react';
import { playback } from '../../audio/playback';
import { es } from '../../i18n/es';
import { useStudio } from '../../song/store';
import { barTicks, createScrubber, DEFAULT_GRID, describeTick, keyToTick, pixelToTick, scrub } from '../scrub';

interface PlayheadProps {
  pixelsPerTick: number;
  /** Dónde está el tick 0, en px. */
  offset: number;
}

interface Head {
  tick: number;
  /** ¿Hay reproducción (sonando o en pausa) o se está arrastrando el cabezal? */
  shown: boolean;
  playing: boolean;
  dragging: boolean;
}

/**
 * Dónde está el cabezal, sin pasar por React: lo que dice el motor (unas 60 veces por segundo) o,
 * mientras alguien lo arrastra, adónde lo lleva. Las dos vistas leen lo mismo, así que coinciden.
 */
function useHead(paint: (head: Head) => void, deps: readonly unknown[]): void {
  useEffect(() => {
    let last = { tick: 0, playing: false, paused: false };
    const show = () => {
      const dragged = scrub.getState().tick;
      if (dragged !== null) paint({ tick: dragged, shown: true, playing: last.playing, dragging: true });
      else paint({ tick: last.tick, shown: last.playing || last.paused, playing: last.playing, dragging: false });
    };
    const offFrame = playback.onFrame(({ tick, playing, paused }) => {
      last = { tick, playing, paused };
      show();
    });
    // Un salto se ve en el acto, sin esperar al siguiente cuadro del motor.
    const offSeek = playback.onSeek((tick) => {
      const { playing, paused } = playback.store.getState();
      last = { tick, playing, paused };
      show();
    });
    const offScrub = scrub.subscribe(show);
    show();
    return () => {
      offFrame();
      offSeek();
      offScrub();
    };
  }, deps);
}

/** Línea que recorre el patrón al sonar y se queda quieta en la pausa. Se mueve sin pasar por React. */
export function Playhead({ pixelsPerTick, offset }: PlayheadProps) {
  const ref = useRef<HTMLDivElement>(null);
  useHead(
    ({ tick, shown }) => {
      const line = ref.current;
      if (!line) return;
      // En pausa el cabezal se queda donde estaba; parado, se oculta y vuelve al principio: oculto
      // sigue contando para el ancho desplazable, y al final de un patrón largo que luego se acorta
      // dejaría la vista desplazada a un hueco vacío.
      line.style.visibility = shown ? 'visible' : 'hidden';
      line.style.transform = `translateX(${shown ? tick * pixelsPerTick : 0}px)`;
    },
    [pixelsPerTick],
  );
  // La línea no recoge clics: poner y quitar notas y golpes sigue igual debajo de ella.
  return (
    <div
      ref={ref}
      data-playhead
      aria-hidden
      className="pointer-events-none invisible absolute inset-y-0 z-5 w-0.5 bg-ink will-change-transform"
      style={{ left: offset }}
    />
  );
}

/** Mitad del ancho del asa, en px: su punta queda sobre la línea. */
const HALF_HANDLE = 12;
/** Con el asa enfocada y sonando, el valor que leen los lectores de pantalla se renueva así de a menudo (ms). */
const SPEAK_EVERY = 1000;

interface PlayheadHandleProps {
  pixelsPerTick: number;
  /** Dónde está el tick 0 dentro de la regla, en px. */
  offset: number;
  /** Lo que dura el patrón, en ticks: el cabezal no pasa de ahí. */
  ticks: number;
  /** Ticks de la división a la que se ajusta; por defecto, un paso. */
  grid?: number;
}

/**
 * El asa del cabezal y la zona de la regla desde la que se arrastra. Va dentro de la regla (que
 * debe estar posicionada): clic o arrastre en cualquier punto de ella coloca el cabezal, ajustado
 * a `grid`, o al tick con Alt/Opción. Es un deslizador accesible: flechas, Mayús, Alt, Inicio y Fin.
 */
export function PlayheadHandle({ pixelsPerTick, offset, ticks, grid = DEFAULT_GRID }: PlayheadHandleProps) {
  const bpm = useStudio((s) => s.song.bpm);
  const beatsPerBar = useStudio((s) => s.song.beatsPerBar);
  const area = useRef<HTMLDivElement>(null);
  const handle = useRef<HTMLDivElement>(null);
  const bubble = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  const scrubber = useMemo(
    () => createScrubber({ seek: (tick) => playback.seek(tick), status: () => playback.position().status }),
    [],
  );
  const spokenAt = useRef(0);

  useHead(
    ({ tick, playing, dragging: dragged }) => {
      const element = handle.current;
      if (!element) return;
      const text = describeTick(tick, bpm, beatsPerBar);
      element.style.transform = `translateX(${tick * pixelsPerTick - HALF_HANDLE}px)`;
      // Sonando, los lectores de pantalla no deben recibir 60 cambios por segundo.
      const now = performance.now();
      if (!playing || dragged || now - spokenAt.current > SPEAK_EVERY) {
        spokenAt.current = now;
        element.setAttribute('aria-valuenow', String(Math.round(tick)));
        element.setAttribute('aria-valuetext', text.spoken);
      }
      const label = bubble.current;
      if (label && dragged) {
        label.textContent = es.playhead.bubble(text.time, text.musical);
        label.style.left = `${tick * pixelsPerTick}px`;
      }
    },
    [pixelsPerTick, dragging, bpm, beatsPerBar],
  );

  const tickAt = (event: PointerEvent<HTMLElement>) =>
    pixelToTick(event.clientX - area.current!.getBoundingClientRect().left, {
      pixelsPerTick,
      grid,
      free: event.altKey,
      max: ticks,
    });

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    // Sin esto el navegador selecciona texto de la regla al arrastrar.
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    handle.current?.focus({ preventScroll: true });
    setDragging(true);
    scrubber.begin(tickAt(event));
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (scrubber.dragging) scrubber.move(tickAt(event));
  };
  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    if (!scrubber.dragging) return;
    scrubber.move(tickAt(event));
    scrubber.end();
    setDragging(false);
  };
  const onPointerCancel = () => {
    scrubber.cancel();
    setDragging(false);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.metaKey || event.ctrlKey) return;
    const to = keyToTick(event.key, {
      tick: playback.position().tick,
      grid,
      bar: barTicks(beatsPerBar),
      max: ticks,
      shift: event.shiftKey,
      alt: event.altKey,
    });
    if (to === null) return;
    // Solo con el asa enfocada: ni la cuadrícula ni el piano roll ven estas teclas.
    event.preventDefault();
    event.stopPropagation();
    playback.seek(to);
  };

  return (
    <div
      ref={area}
      data-playhead-ruler
      className="absolute inset-y-0 right-0 z-0 cursor-ew-resize touch-none"
      style={{ left: offset }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onContextMenu={(event) => event.preventDefault()}
    >
      <div
        ref={handle}
        data-playhead-handle
        role="slider"
        tabIndex={0}
        aria-label={es.playhead.label}
        aria-description={es.playhead.description}
        aria-orientation="horizontal"
        aria-valuemin={0}
        aria-valuemax={ticks}
        onKeyDown={onKeyDown}
        className="absolute top-0 left-0 flex h-6 w-6 cursor-grab justify-center text-ink will-change-transform active:cursor-grabbing"
        style={{ transform: `translateX(${-HALF_HANDLE}px)` }}
      >
        {/* Una pestaña con la punta hacia abajo, sobre la línea. */}
        <svg aria-hidden viewBox="0 0 14 20" className="h-5 w-3.5" fill="currentColor">
          <path d="M1 1.5h12v10.5L7 19 1 12z" stroke="var(--color-ground)" strokeWidth="1" />
        </svg>
      </div>
      {dragging && (
        <div
          ref={bubble}
          aria-hidden
          data-playhead-bubble
          className="pointer-events-none absolute top-full z-30 mt-1 -translate-x-1/2 rounded-well bg-raised px-2 py-1 text-label whitespace-nowrap text-ink tabular-nums shadow-lg"
        />
      )}
    </div>
  );
}
