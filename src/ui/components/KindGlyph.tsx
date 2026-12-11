import type { TrackKind } from '../../song/types';
import { PixelArt } from './PixelArt';

/** La forma de onda de cada canal del chip, para no depender solo del color. */
const WAVES: Record<TrackKind, readonly string[]> = {
  pulse: [
    '####...###',
    '...#...#..',
    '...#...#..',
    '...#...#..',
    '...#####..',
  ],
  triangle: [
    '..#.......',
    '.#.#.....#',
    '#...#...#.',
    '.....#.#..',
    '......#...',
  ],
  noise: [
    '.#...#....',
    '.#.#.#..#.',
    '##.#.##.##',
    '#.##.#.##.',
    '#..#...#..',
  ],
  dpcm: [
    '..#.......',
    '.##.#.....',
    '#.####....',
    '...#.##.#.',
    '......####',
  ],
};

export function KindGlyph({ kind, color }: { kind: TrackKind; color: string }) {
  return (
    <span style={{ color }} className="shrink-0">
      <PixelArt rows={WAVES[kind]} />
    </span>
  );
}
