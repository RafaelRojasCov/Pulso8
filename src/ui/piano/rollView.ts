import { create } from 'zustand';
import { TICKS_PER_STEP } from '../../song/types';

const MIN_STEP = 6;
const MAX_STEP = 96;
const MIN_FIT = 14;
const MAX_FIT = 72;
const ZOOM = 1.3;

interface RollView {
  /** Ancho de un paso con el que el patrón llena el panel. */
  fit: number;
  /** El elegido por el usuario, si lo hay. */
  chosen: number | null;
}

/** Cómo se ve el piano roll; se conserva al cambiar de pista o de patrón. */
export const useRollView = create<RollView>()(() => ({ fit: MIN_FIT, chosen: null }));

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Ancho de un paso, en px enteros para que las líneas queden nítidas. */
export function stepPixels({ fit, chosen }: RollView): number {
  return chosen ?? fit;
}

export function fitRoll(viewport: number, steps: number): void {
  const fit = clamp(Math.floor(viewport / steps), MIN_FIT, MAX_FIT);
  if (fit !== useRollView.getState().fit) useRollView.setState({ fit });
}

/** Acerca (1) o aleja (-1); `factor` para la rueda. */
export function zoomRoll(direction: 1 | -1, factor = ZOOM): void {
  const now = stepPixels(useRollView.getState());
  const wanted = direction > 0 ? now * factor : now / factor;
  // Al menos un px, para que un giro lento de rueda también se note.
  const next = direction > 0 ? Math.max(now + 1, Math.round(wanted)) : Math.min(now - 1, Math.round(wanted));
  useRollView.setState({ chosen: clamp(next, MIN_STEP, MAX_STEP) });
}

export function canZoom(view: RollView, direction: 1 | -1): boolean {
  const now = stepPixels(view);
  return direction > 0 ? now < MAX_STEP : now > MIN_STEP;
}

/** Duración de la próxima nota: la última que se usó. */
let lastLength: number = TICKS_PER_STEP;
export const noteLength = {
  get: () => lastLength,
  set: (ticks: number) => void (lastLength = ticks),
};
