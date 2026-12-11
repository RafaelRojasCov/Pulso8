import { createNote } from './factory';
import { noteFates } from './sounding';
import { isDrumKind, type Note, type Pattern, TICKS_PER_STEP, type Track } from './types';

/** Fuerza de una nota nueva. */
export const NEW_VELOCITY = 12;

/** Notas de una fila de la cuadrícula: las de la pista o, en batería, las de un golpe. */
export function rowNotes(notes: readonly Note[], t: Track, hit = 0): Note[] {
  const drum = isDrumKind(t.kind);
  return notes.filter((n) => n.trackId === t.id && (!drum || n.pitch === hit));
}

function startsIn(note: Note, step: number): boolean {
  return Math.floor(note.start / TICKS_PER_STEP) === step;
}

/** Enciende o apaga un paso (receta de Immer). Si ya está así, no cambia nada. */
export function setStep(p: Pattern, t: Track, step: number, on: boolean, hit = 0): void {
  const inside = rowNotes(p.notes, t, hit).filter((n) => startsIn(n, step));
  if (!on) {
    if (inside.length === 0) return;
    const ids = new Set(inside.map((n) => n.id));
    p.notes = p.notes.filter((n) => !ids.has(n.id));
  } else if (inside.length === 0) {
    p.notes.push(
      createNote({
        trackId: t.id,
        start: step * TICKS_PER_STEP,
        length: TICKS_PER_STEP,
        pitch: isDrumKind(t.kind) ? hit : t.basePitch,
        velocity: NEW_VELOCITY,
      }),
    );
  }
}

/** Pone una nota de un paso o quita las que empiezan en él (receta de Immer). */
export function toggleStep(p: Pattern, t: Track, step: number, hit = 0): void {
  const on = rowNotes(p.notes, t, hit).some((n) => startsIn(n, step));
  setStep(p, t, step, !on, hit);
}

/** ¿Se puede ver y editar esta fila como pasos? Si no, se muestra en miniatura. */
export function isGridCompatible(p: { readonly notes: readonly Note[] }, t: Track, hit = 0): boolean {
  const drum = isDrumKind(t.kind);
  return rowNotes(p.notes, t, hit).every(
    (n) =>
      n.start % TICKS_PER_STEP === 0 &&
      (drum || (n.length === TICKS_PER_STEP && n.pitch === t.basePitch)),
  );
}

/**
 * Los pasos de una fila, uno por carácter: `#` encendido, `x` encendido pero no sonará, `.` apagado.
 * Al ser texto, una fila que no cambia no se vuelve a dibujar.
 */
export function stepMarks(
  trackNotes: readonly Note[],
  t: Track,
  steps: number,
  ticks: number,
  hit = 0,
): string {
  const marks = new Array<string>(steps).fill('.');
  const fates = noteFates(t, trackNotes, ticks);
  for (const note of rowNotes(trackNotes, t, hit)) {
    const step = Math.floor(note.start / TICKS_PER_STEP);
    if (step >= steps) continue;
    if (fates.get(note.id)!.kind === 'sounds') marks[step] = '#';
    else if (marks[step] === '.') marks[step] = 'x';
  }
  return marks.join('');
}
