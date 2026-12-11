/** Medidas de la cuadrícula, en px. */
export const HEAD_WIDTH = 292;
export const RULER_HEIGHT = 20;
export const TRACK_HEIGHT = 40;
export const DRUM_HEIGHT = 32;
const MIN_STEP = 24;
const MAX_STEP = 48;

export const STEPS_PER_BEAT = 4;

/** Ancho de un paso para que el patrón llene la ventana; si no cabe, se desplaza. */
export function stepWidth(viewport: number, steps: number): number {
  const fit = Math.floor((viewport - HEAD_WIDTH) / steps);
  return Math.min(MAX_STEP, Math.max(MIN_STEP, fit));
}
