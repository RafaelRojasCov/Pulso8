import { es } from '../../i18n/es';
import type { Fate } from '../../song/sounding';
import { type Note, TICKS_PER_STEP, type Track } from '../../song/types';
import { pitchName } from './geometry';

const t = es.roll;
const number = new Intl.NumberFormat('es', { maximumFractionDigits: 2 });

/** «Mi4» o, en batería, «Caja». */
export function noteName(note: Note, track: Track): string {
  return track.kit ? (track.kit[note.pitch]?.name ?? '') : pitchName(note.pitch);
}

/** Nombre accesible: qué es, dónde está y cuánto dura. */
export function noteLabel(note: Note, track: Track, stepsPerBar: number): string {
  const step = Math.floor(note.start / TICKS_PER_STEP);
  const steps = t.steps(number.format(note.length / TICKS_PER_STEP));
  return t.note(noteName(note, track), Math.floor(step / stepsPerBar) + 1, (step % stepsPerBar) + 1, steps, note.velocity);
}

/** Por qué una nota no suena, o no del todo. */
export function fateText(note: Note, fate: Fate, track: Track, patternEnd: number): { title: string; text: string } | undefined {
  if (fate.kind === 'outside') return { title: t.mutedTitle, text: t.outside };
  if (fate.kind === 'covered') return { title: t.mutedTitle, text: t.covered(noteName(fate.by, track)) };
  if (fate.until >= note.start + note.length) return undefined;
  return { title: t.cutTitle, text: fate.until === patternEnd ? t.cutByEnd : t.cutByNote };
}
