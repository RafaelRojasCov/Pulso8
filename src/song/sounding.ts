import { resolveSimultaneous } from './compile';
import { isDrumKind, type Note, type Track } from './types';

/** Qué pasará con una nota al reproducir el patrón. */
export type Fate =
  /** Suena hasta `until`: su final, la nota siguiente o el final del patrón. */
  | { kind: 'sounds'; until: number }
  /** Empieza fuera del patrón, o su golpe ya no existe. */
  | { kind: 'outside' }
  /** Otra que empieza a la vez gana. */
  | { kind: 'covered'; by: Note };

/** El destino de cada nota de una pista, con las mismas reglas que `compilePattern`. */
export function noteFates(track: Track, notes: readonly Note[], ticks: number): Map<string, Fate> {
  const drum = isDrumKind(track.kind);
  const inside = notes.filter(
    (n) => n.start >= 0 && n.start < ticks && (!drum || track.kit?.[n.pitch] !== undefined),
  );
  const winners = resolveSimultaneous(inside, drum);
  const fates = new Map<string, Fate>(notes.map((n) => [n.id, { kind: 'outside' }]));
  const byStart = new Map(winners.map((n) => [n.start, n]));
  for (const note of inside) fates.set(note.id, { kind: 'covered', by: byStart.get(note.start)! });
  winners.forEach((note, i) => {
    const until = Math.min(note.start + note.length, winners[i + 1]?.start ?? ticks, ticks);
    fates.set(note.id, { kind: 'sounds', until });
  });
  return fates;
}
