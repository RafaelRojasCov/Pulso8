import { memo } from 'react';
import { inScale } from '../../song/scales';
import { type ScaleKind, TICKS_PER_BEAT, TICKS_PER_STEP } from '../../song/types';
import { laneCount, pitchToY, type RollGeometry } from './geometry';

interface RollGridProps {
  geometry: RollGeometry;
  scale: { root: number; kind: ScaleKind };
  beatsPerBar: number;
  /** Final del patrón; lo que sigue está fuera. */
  ticks: number;
}

const vertical = (color: string) => `linear-gradient(to right, ${color} 1px, transparent 1px)`;

/** Fondo del piano roll: filas (las de fuera de la escala, más oscuras), pasos, pulsos y compases. */
export const RollGrid = memo(function RollGrid({ geometry, scale, beatsPerBar, ticks }: RollGridProps) {
  const { pixelsPerTick, laneHeight, lanes } = geometry;
  const px = (length: number) => `${length * pixelsPerTick}px 100%`;
  const pitches = Array.from({ length: laneCount(lanes) }, (_, i) => lanes.min + i);
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0">
      {pitches.map((pitch) => (
        <div
          key={pitch}
          className={`absolute inset-x-0 border-b border-sunken ${
            lanes.drum || inScale(pitch, scale) ? (pitch % 12 === scale.root && !lanes.drum ? 'bg-raised' : 'bg-panel') : 'bg-sunken'
          }`}
          style={{ top: pitchToY(pitch, geometry), height: laneHeight }}
        />
      ))}
      <div
        className="absolute inset-0"
        style={{
          backgroundImage: [
            vertical('var(--color-edge)'),
            vertical('color-mix(in srgb, var(--color-edge) 45%, transparent)'),
            vertical('color-mix(in srgb, var(--color-edge) 18%, transparent)'),
          ].join(','),
          backgroundSize: [px(TICKS_PER_BEAT * beatsPerBar), px(TICKS_PER_BEAT), px(TICKS_PER_STEP)].join(','),
        }}
      />
      <div className="absolute inset-y-0 right-0 border-l border-edge bg-ground/85" style={{ left: ticks * pixelsPerTick }} />
    </div>
  );
});
