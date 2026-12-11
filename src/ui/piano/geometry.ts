import { es } from '../../i18n/es';
import { type PitchRange, pitchRange } from '../../song/notes';
import { isDrumKind, type Track } from '../../song/types';

/** Las filas del piano roll. */
export interface Lanes extends PitchRange {
  /** En batería, el primer golpe del kit va arriba; en el piano, la nota más aguda. */
  drum: boolean;
}

export interface RollGeometry {
  pixelsPerTick: number;
  laneHeight: number;
  lanes: Lanes;
}

export function trackLanes(track: Pick<Track, 'kind' | 'kit'>): Lanes {
  return { ...pitchRange(track), drum: isDrumKind(track.kind) };
}

export function laneCount({ min, max }: PitchRange): number {
  return max - min + 1;
}

export function tickToX(tick: number, { pixelsPerTick }: Pick<RollGeometry, 'pixelsPerTick'>): number {
  return tick * pixelsPerTick;
}

export function xToTick(x: number, { pixelsPerTick }: Pick<RollGeometry, 'pixelsPerTick'>): number {
  return x / pixelsPerTick;
}

/** Borde superior de la fila de una altura. */
export function pitchToY(pitch: number, { lanes, laneHeight }: Pick<RollGeometry, 'lanes' | 'laneHeight'>): number {
  return (lanes.drum ? pitch - lanes.min : lanes.max - pitch) * laneHeight;
}

/** Altura de la fila en `y`, sin salir del rango del chip. */
export function yToPitch(y: number, { lanes, laneHeight }: Pick<RollGeometry, 'lanes' | 'laneHeight'>): number {
  const lane = Math.min(laneCount(lanes) - 1, Math.max(0, Math.floor(y / laneHeight)));
  return lanes.drum ? lanes.min + lane : lanes.max - lane;
}

/** La división de la rejilla más cercana. */
export function snap(tick: number, grid: number): number {
  return Math.round(tick / grid) * grid + 0;
}

/** La división de la rejilla en la que cae. */
export function snapDown(tick: number, grid: number): number {
  return Math.floor(tick / grid) * grid;
}

/** Nombre de una nota MIDI: 60 es Do4. */
export function pitchName(pitch: number): string {
  return `${es.notes[pitch % 12]}${Math.floor(pitch / 12) - 1}`;
}
