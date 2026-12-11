import { useEffect, useRef } from 'react';
import { playback } from '../../audio/playback';

interface PlayheadProps {
  pixelsPerTick: number;
  /** Dónde está el tick 0, en px. */
  offset: number;
}

/** Línea que recorre el patrón al sonar y se queda quieta en la pausa. Se mueve sin pasar por React. */
export function Playhead({ pixelsPerTick, offset }: PlayheadProps) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(
    () =>
      playback.onFrame(({ tick, playing, paused }) => {
        const line = ref.current;
        if (!line) return;
        // En pausa el cabezal se queda donde estaba; parado, se oculta.
        const shown = playing || paused;
        line.style.visibility = shown ? 'visible' : 'hidden';
        if (shown) line.style.transform = `translateX(${tick * pixelsPerTick}px)`;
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
