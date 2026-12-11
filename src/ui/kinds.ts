import type { Track, TrackKind } from '../song/types';

/** Color de un tipo de sonido, para estilos y canvas. */
export const KIND_COLOR: Record<TrackKind, string> = {
  pulse: 'var(--color-pulse-1)',
  triangle: 'var(--color-triangle)',
  noise: 'var(--color-noise)',
  dpcm: 'var(--color-dpcm)',
};

/** Color de una pista: el de su tipo; la segunda pista de pulso usa su propio tono. */
export function trackColor(tracks: readonly Track[], trackId: string): string {
  const track = tracks.find((t) => t.id === trackId);
  if (!track) return 'var(--color-ink-soft)';
  const firstPulse = tracks.find((t) => t.kind === 'pulse');
  if (track.kind === 'pulse' && track !== firstPulse) return 'var(--color-pulse-2)';
  return KIND_COLOR[track.kind];
}
