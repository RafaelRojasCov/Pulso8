import { es } from '../../i18n/es';
import { PixelArt } from './PixelArt';

const WAVE = [
  '####...####',
  '#..#...#..#',
  '#..#...#..#',
  '#..#...#..#',
  '#..#...#..#',
  '#..#...#..#',
  '#..#####..#',
];

const NAME = [
  '####........#..............###.',
  '#...#.......#.............#...#',
  '#...#.#...#.#...###..###..#...#',
  '####..#...#.#..#....#...#..###.',
  '#.....#...#.#...##..#...#.#...#',
  '#.....#..##.#.....#.#...#.#...#',
  '#......##.#..#.###...###...###.',
];

export function Logo() {
  return (
    <h1 className="flex items-center gap-2.5">
      <PixelArt rows={WAVE} className="text-pulse-1" />
      <PixelArt rows={NAME} label={es.app.title} />
    </h1>
  );
}
