import { useEffect, useRef } from 'react';
import { playback } from '../../audio/playback';

interface PlayheadProps {
  pixelsPerTick: number;
  /** Dónde está el tick 0, en px. */
  offset: number;
}

/** Línea que recorre el patrón al sonar. Se mueve sin pasar por React. */
export function Playhead({ pixelsPerTick, offset }: PlayheadProps) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(
    () =>
      playback.onFrame(({ tick, playing }) => {
        const line = ref.current;
        if (!line) return;
        line.style.visibility = playing ? 'visible' : 'hidden';
        if (playing) line.style.transform = `translateX(${tick * pixelsPerTick}px)`;
      }),
    [pixelsPerTick],
  );
  return (
    <div
      ref={ref}
      data-playhead
      aria-hidden
      className="pointer-events-none invisible absolute inset-y-0 z-5 w-0.5 bg-ink will-change-transform"
      style={{ left: offset }}
    />
  );
}
