import { playback } from '../audio/playback';

/** Lo que suena una nota al ponerla o cambiarla. */
const TAP_MS = 250;

let timer: ReturnType<typeof setTimeout> | undefined;

/** Hace sonar una nota un momento. En batería, `pitch` es la fila del kit. */
export function tapNote(trackId: string, pitch: number, velocity?: number): void {
  clearTimeout(timer);
  playback.preview(trackId, pitch, { velocity });
  timer = setTimeout(() => playback.previewOff(), TAP_MS);
}

/** Hace sonar una nota hasta `releaseNote`. */
export function holdNote(trackId: string, pitch: number): void {
  clearTimeout(timer);
  playback.preview(trackId, pitch);
}

export function releaseNote(): void {
  clearTimeout(timer);
  playback.previewOff();
}
