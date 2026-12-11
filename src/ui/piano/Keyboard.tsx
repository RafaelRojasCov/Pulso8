import { memo, type PointerEvent, useEffect, useRef, useState } from 'react';
import { es } from '../../i18n/es';
import { inScale } from '../../song/scales';
import { useStudio } from '../../song/store';
import type { ScaleKind, Track } from '../../song/types';
import { holdNote, releaseNote, tapNote } from '../notePreview';
import { laneCount, pitchName, pitchToY, type RollGeometry, yToPitch } from './geometry';
import { KEYS_WIDTH } from './layout';

const BLACK = new Set([1, 3, 6, 8, 10]);

interface KeyboardProps {
  track: Track;
  geometry: RollGeometry;
  scale: { root: number; kind: ScaleKind };
}

/** Teclas a la izquierda del piano roll (en batería, los golpes del kit): al pulsarlas suenan. */
export const Keyboard = memo(function Keyboard({ track, geometry, scale }: KeyboardProps) {
  const { lanes, laneHeight } = geometry;
  const [pressed, setPressed] = useState<number | null>(null);
  const held = useRef<number | null>(null);

  const release = () => {
    if (held.current === null) return;
    held.current = null;
    setPressed(null);
    releaseNote();
  };
  const press = (event: PointerEvent<HTMLElement>) => {
    const pitch = yToPitch(event.clientY - event.currentTarget.getBoundingClientRect().top, geometry);
    if (pitch === held.current) return;
    held.current = pitch;
    setPressed(pitch);
    holdNote(track.id, pitch);
    if (lanes.drum) useStudio.getState().selectHit(pitch);
  };
  useEffect(() => {
    window.addEventListener('blur', release);
    return () => {
      window.removeEventListener('blur', release);
      release();
    };
  }, []);

  return (
    <div
      role="group"
      aria-label={es.roll.keys}
      className="sticky left-0 z-10 shrink-0 cursor-pointer touch-none border-r border-edge bg-sunken text-label"
      style={{ width: KEYS_WIDTH, height: laneCount(lanes) * laneHeight }}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture?.(event.pointerId);
        press(event);
      }}
      onPointerMove={(event) => {
        if (held.current !== null) press(event);
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
    >
      {Array.from({ length: laneCount(lanes) }, (_, i) => lanes.min + i).map((pitch) => {
        const black = !lanes.drum && BLACK.has(pitch % 12);
        const name = lanes.drum ? track.kit![pitch]!.name : pitchName(pitch);
        const tonic = !lanes.drum && pitch % 12 === 0;
        return (
          <button
            key={pitch}
            type="button"
            tabIndex={-1}
            aria-label={es.roll.playKey(name)}
            onClick={(event) => {
              if (event.detail === 0) tapNote(track.id, pitch);
            }}
            className={`absolute inset-x-0 flex items-center overflow-hidden border-b border-sunken px-2 leading-none ${
              pressed === pitch ? 'bg-ink text-on-color' : black ? 'bg-sunken' : lanes.drum || inScale(pitch, scale) ? 'bg-raised' : 'bg-panel'
            } ${pressed === pitch ? '' : tonic ? 'font-medium text-ink' : 'text-ink-soft'}`}
            style={{ top: pitchToY(pitch, geometry), height: laneHeight }}
          >
            {!black && <span className={`truncate ${!lanes.drum && !inScale(pitch, scale) && pressed !== pitch ? 'opacity-60' : ''}`}>{name}</span>}
          </button>
        );
      })}
    </div>
  );
});
