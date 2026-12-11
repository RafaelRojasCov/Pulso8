import { playback } from '../audio/playback';

/** Lo que suena una nota al ponerla o cambiarla. */
const TAP_MS = 250;

/** Fin pendiente de una nota que suena un momento. */
let timer: ReturnType<typeof setTimeout> | undefined;
/** Hay una tecla del ordenador pulsada. El motor suelta todo a la vez: soltar algo la cortaría. */
let keyHeld = false;

/** Suelta ya lo que iba a sonar un momento. */
function endTap(): void {
  if (timer === undefined) return;
  clearTimeout(timer);
  timer = undefined;
  playback.previewOff();
}

/** Hace sonar una nota un momento. En batería, `pitch` es la fila del kit. */
export function tapNote(trackId: string, pitch: number, velocity?: number): void {
  if (keyHeld) return;
  clearTimeout(timer);
  playback.preview(trackId, pitch, { velocity });
  timer = setTimeout(endTap, TAP_MS);
}

/**
 * La escucha de una edición. Con la canción sonando no hace falta, y ocuparía la pista:
 * callaría sus propias notas.
 */
export function previewEdit(trackId: string, pitch: number, velocity?: number): void {
  if (!playback.store.getState().playing) tapNote(trackId, pitch, velocity);
}

/** Hace sonar una nota hasta `releaseNote`. */
export function holdNote(trackId: string, pitch: number): void {
  endTap();
  playback.preview(trackId, pitch);
}

export function releaseNote(): void {
  playback.previewOff();
}

/** Una tecla del ordenador toca una nota hasta `keyOff`. */
export function keyOn(trackId: string, pitch: number): void {
  endTap();
  keyHeld = true;
  playback.preview(trackId, pitch);
}

export function keyOff(): void {
  keyHeld = false;
  playback.previewOff();
}
