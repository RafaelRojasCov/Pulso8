import type { Note } from '../../song/types';

/** La nota cuya barra de fuerza se toca en `tick`; entre varias, la elegida o la que empieza más cerca. */
export function velocityTarget(
  notes: readonly Note[],
  tick: number,
  reach: number,
  selected: ReadonlySet<string>,
): Note | undefined {
  const distance = (n: Note) => Math.abs(n.start - tick);
  return notes
    .filter((n) => tick >= n.start - reach && tick < n.start + Math.max(n.length, reach))
    .sort((a, b) => b.start - a.start || Number(selected.has(b.id)) - Number(selected.has(a.id)) || distance(a) - distance(b))
    .at(0);
}
