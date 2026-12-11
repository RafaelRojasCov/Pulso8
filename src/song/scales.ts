import type { ScaleKind } from './types';

export const SCALE_INTERVALS: Record<ScaleKind, readonly number[]> = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  harmonicMinor: [0, 2, 3, 5, 7, 8, 11],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  pentatonicMajor: [0, 2, 4, 7, 9],
  pentatonicMinor: [0, 3, 5, 7, 10],
  chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
};

/** ¿La nota MIDI pertenece a la escala? `root` es la clase de altura 0–11 (0 = Do). */
export function inScale(pitch: number, scale: { root: number; kind: ScaleKind }): boolean {
  const degree = (((pitch - scale.root) % 12) + 12) % 12;
  return SCALE_INTERVALS[scale.kind].includes(degree);
}
