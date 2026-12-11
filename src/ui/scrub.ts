import { createStore, type StoreApi } from 'zustand/vanilla';
import { formatMusical, formatTime, musicalParts, ticksToSeconds } from '../audio/clock';
import type { TransportStatus } from '../audio/playback';
import { es } from '../i18n/es';
import { TICKS_PER_BEAT, TICKS_PER_STEP } from '../song/types';

/** Un tick de diferencia no se oye ni se ve: es lo más fino que hay. */
const FREE = 1;
const EPSILON = 1e-9;

/** Dónde está el cabezal mientras se arrastra, o null si nadie lo arrastra. Lo comparten las dos vistas. */
export const scrub = createStore<{ tick: number | null }>()(() => ({ tick: null }));

interface PixelOptions {
  pixelsPerTick: number;
  /** Ticks de la división a la que se ajusta (un paso, por defecto). */
  grid: number;
  /** Alt/Opción: sin ajuste, al tick. */
  free: boolean;
  /** Lo que dura el patrón, en ticks. */
  max: number;
}

/** El tick al que corresponde `x` px desde el principio del patrón: ajustado, y dentro del patrón. */
export function pixelToTick(x: number, { pixelsPerTick, grid, free, max }: PixelOptions): number {
  const raw = x / pixelsPerTick;
  if (!Number.isFinite(raw)) return 0;
  const unit = free ? FREE : grid;
  return Math.min(Math.max(Math.round(raw / unit) * unit, 0), max);
}

interface KeyOptions {
  /** Dónde está el cabezal. */
  tick: number;
  grid: number;
  /** Ticks de un compás. */
  bar: number;
  max: number;
  shift: boolean;
  alt: boolean;
}

/**
 * Adónde lleva una tecla al cabezal enfocado, o null si no es suya. Las flechas van a la división
 * siguiente (o anterior) de la cuadrícula, Mayús al compás, Alt al tick; Inicio y Fin, a los extremos.
 */
export function keyToTick(key: string, { tick, grid, bar, max, shift, alt }: KeyOptions): number | null {
  const unit = shift ? bar : alt ? FREE : grid;
  let next: number;
  switch (key) {
    case 'ArrowRight':
    case 'ArrowUp':
      next = (Math.floor(tick / unit + EPSILON) + 1) * unit;
      break;
    case 'ArrowLeft':
    case 'ArrowDown':
      next = (Math.ceil(tick / unit - EPSILON) - 1) * unit;
      break;
    case 'Home':
      next = 0;
      break;
    case 'End':
      next = max;
      break;
    default:
      return null;
  }
  return Math.min(Math.max(next, 0), max);
}

/** El tiempo y la posición musical de un tick, como los enseña el temporizador. */
export function describeTick(tick: number, bpm: number, beatsPerBar: number): { time: string; musical: string; spoken: string } {
  const time = formatTime(ticksToSeconds(tick, bpm));
  const { bar, beat, step } = musicalParts(tick, beatsPerBar);
  return {
    time,
    musical: formatMusical(tick, beatsPerBar),
    spoken: es.playhead.valueText(time, bar, beat, step),
  };
}

/** Ticks de un compás. */
export const barTicks = (beatsPerBar: number): number => beatsPerBar * TICKS_PER_BEAT;
export const DEFAULT_GRID = TICKS_PER_STEP;

export interface ScrubDeps {
  seek(tick: number): void;
  status(): TransportStatus;
  store?: Pick<StoreApi<{ tick: number | null }>, 'setState'>;
}

/**
 * Un arrastre del cabezal. Parado o en pausa, el cabezal sigue al ratón de verdad (cada cambio es
 * un salto: no suena nada). Sonando no: cada salto vuelve a disparar las notas y a callar la
 * salida con su fundido, y moverlo con el ratón sería un tableteo. Ahí la reproducción sigue donde
 * iba mientras se arrastra, el cabezal enseña adónde se irá, y al soltar salta de una vez.
 */
export function createScrubber({ seek, status, store = scrub }: ScrubDeps) {
  let active = false;
  let live = false;
  let at: number | null = null;

  const goTo = (tick: number) => {
    if (tick === at) return;
    at = tick;
    store.setState({ tick });
    if (live) seek(tick);
  };

  return {
    get dragging(): boolean {
      return active;
    },
    begin(tick: number): void {
      if (active) return;
      active = true;
      live = status() !== 'playing';
      at = null;
      goTo(tick);
    },
    move(tick: number): void {
      if (active) goTo(tick);
    },
    /** Suelta: sonando, salta ahora al punto elegido. */
    end(): void {
      if (!active) return;
      active = false;
      if (!live && at !== null) seek(at);
      at = null;
      store.setState({ tick: null });
    },
    /** Se interrumpe sin saltar (sonando se queda donde iba; parado, donde ya está). */
    cancel(): void {
      if (!active) return;
      active = false;
      at = null;
      store.setState({ tick: null });
    },
  };
}
