import { type Note, type Pattern, TICKS_PER_STEP, type Track, type TrackKind } from './types';

/** Edición de notas del piano roll. Las recetas de Immer parten siempre de las notas originales
 *  del gesto: aplicarlas varias veces no acumula. */

/** La nota más corta. */
export const MIN_LENGTH = 6;
const MAX_VELOCITY = 15;
const MAX_PITCH = 108;
/** La nota más grave que el chip toca afinada. */
const MIN_PITCH: Partial<Record<TrackKind, number>> = { pulse: 33, triangle: 21 };

export interface PitchRange {
  min: number;
  max: number;
}

/** Alturas que admite una pista: las del chip o, en batería, las filas de su kit. */
export function pitchRange(track: Pick<Track, 'kind' | 'kit'>): PitchRange {
  if (track.kit) return { min: 0, max: track.kit.length - 1 };
  return { min: MIN_PITCH[track.kind] ?? 0, max: MAX_PITCH };
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Hasta dónde se puede mover un grupo sin separar sus notas ni sacarlas del patrón o del rango. */
export function clampMove(
  notes: readonly Note[],
  ticks: number,
  pitch: number,
  range: PitchRange,
  patternEnd: number,
  grid: number = TICKS_PER_STEP,
): { ticks: number; pitch: number } {
  const starts = notes.map((n) => n.start);
  const pitches = notes.map((n) => n.pitch);
  // `+ 0` evita el -0. Lo que ya está fuera puede volver, pero no alejarse más.
  return {
    ticks: clamp(ticks, -Math.min(...starts), Math.max(0, patternEnd - grid - Math.max(...starts))) + 0,
    pitch:
      clamp(
        pitch,
        Math.min(0, range.min - Math.min(...pitches)),
        Math.max(0, range.max - Math.max(...pitches)),
      ) + 0,
  };
}

/** Aplica `change` a cada nota del patrón que esté en `originals`, junto con su versión original. */
function changeEach(p: Pattern, originals: readonly Note[], change: (note: Note, original: Note) => void) {
  const byId = new Map(originals.map((n) => [n.id, n]));
  for (const note of p.notes) {
    const original = byId.get(note.id);
    if (original) change(note, original);
  }
}

export function moveNotes(p: Pattern, originals: readonly Note[], ticks: number, pitch: number): void {
  changeEach(p, originals, (note, original) => {
    note.start = original.start + ticks;
    note.pitch = original.pitch + pitch;
  });
}

export function resizeNotes(p: Pattern, originals: readonly Note[], ticks: number, patternEnd: number): void {
  changeEach(p, originals, (note, original) => {
    const longest = Math.max(patternEnd - original.start, original.length, MIN_LENGTH);
    note.length = clamp(original.length + ticks, MIN_LENGTH, longest);
  });
}

export function changeVelocities(p: Pattern, originals: readonly Note[], by: number): void {
  changeEach(p, originals, (note, original) => {
    note.velocity = clamp(original.velocity + by, 1, MAX_VELOCITY);
  });
}

export function removeNotes(p: Pattern, ids: ReadonlySet<string>): void {
  p.notes = p.notes.filter((n) => !ids.has(n.id));
}

/** Dónde empieza la nota que se añade con el teclado: tras las seleccionadas o en el primer paso libre. */
export function nextNoteStart(
  notes: readonly Note[],
  selected: readonly Note[],
  patternEnd: number,
): number | null {
  const end = (n: Note) => n.start + n.length;
  if (selected.length > 0) {
    const start = Math.max(...selected.map(end));
    return start < patternEnd ? start : null;
  }
  for (let start = 0; start < patternEnd; start += TICKS_PER_STEP) {
    if (!notes.some((n) => n.start < start + TICKS_PER_STEP && end(n) > start)) return start;
  }
  return null;
}
