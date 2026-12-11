import { type PointerEvent, useRef } from 'react';
import { es } from '../../i18n/es';
import { changeVelocities } from '../../song/notes';
import type { Note, Track } from '../../song/types';
import { Tooltip } from '../components/Tooltip';
import { useEditGesture } from '../editGesture';
import { tickToX, xToTick } from './geometry';
import { KEYS_WIDTH, NO_VELOCITY_HEIGHT, VELOCITY_HEIGHT } from './layout';
import { velocityTarget } from './velocityTarget';

const MAX = 15;
const BAR_WIDTH = 8;
/** Espacio por encima de la barra más alta. */
const HEADROOM = 6;

/** ¿Deja el chip cambiar la fuerza de las notas de esta pista? */
export function hasVelocity(track: Pick<Track, 'kind'>): track is { kind: 'pulse' | 'noise' } {
  return track.kind === 'pulse' || track.kind === 'noise';
}

interface VelocityStripProps {
  track: Track;
  patternId: string;
  notes: readonly Note[];
  selected: ReadonlySet<string>;
  pixelsPerTick: number;
  color: string;
}

/** La fuerza de cada nota, en barras que se arrastran. */
export function VelocityStrip({ track, patternId, notes, selected, pixelsPerTick, color }: VelocityStripProps) {
  const drag = useRef<{ pointerId: number; grabbed: Note; originals: Note[] } | null>(null);
  const gesture = useEditGesture('roll', () => void (drag.current = null));

  if (!hasVelocity(track)) {
    return (
      <div className="sticky bottom-0 z-20 border-t border-line bg-panel" style={{ height: NO_VELOCITY_HEIGHT }}>
        <p className="sticky left-0 w-fit px-4 py-1 text-ink-soft">
          {es.roll.noVelocity[track.kind === 'triangle' ? 'triangle' : 'dpcm']}
        </p>
      </div>
    );
  }

  const set = (event: PointerEvent<HTMLElement>) => {
    const current = drag.current;
    if (!current) return;
    const { bottom } = event.currentTarget.getBoundingClientRect();
    const usable = VELOCITY_HEIGHT - HEADROOM;
    const wanted = Math.min(MAX, Math.max(1, Math.round(((bottom - event.clientY) / usable) * MAX)));
    const by = wanted - current.grabbed.velocity;
    gesture.edit((song) => {
      const pattern = song.patterns.find((p) => p.id === patternId);
      if (pattern) changeVelocities(pattern, current.originals, by);
    });
  };
  const end = () => {
    drag.current = null;
    gesture.end();
  };

  return (
    <div className="sticky bottom-0 z-20 flex border-t border-line bg-panel" style={{ height: VELOCITY_HEIGHT }}>
      <Tooltip label={es.roll.velocity} hint={es.roll.velocityHint}>
        <span className="sticky left-0 z-10 flex shrink-0 items-center border-r border-edge bg-panel px-2 text-label text-ink-soft" style={{ width: KEYS_WIDTH }}>
          {es.roll.velocity}
        </span>
      </Tooltip>
      <div
        aria-hidden
        data-testid="velocity"
        className="relative flex-1 cursor-ns-resize touch-none bg-sunken"
        onPointerDown={(event) => {
          if (event.button !== 0 || drag.current) return;
          const x = event.clientX - event.currentTarget.getBoundingClientRect().left;
          const geometry = { pixelsPerTick };
          const grabbed = velocityTarget(notes, xToTick(x, geometry), xToTick(BAR_WIDTH + 4, geometry), selected);
          if (!grabbed) return;
          event.currentTarget.setPointerCapture?.(event.pointerId);
          const originals = selected.has(grabbed.id) ? notes.filter((n) => selected.has(n.id)) : [grabbed];
          drag.current = { pointerId: event.pointerId, grabbed, originals };
          gesture.begin();
          set(event);
        }}
        onPointerMove={(event) => {
          if (drag.current?.pointerId === event.pointerId) set(event);
        }}
        onPointerUp={end}
        onPointerCancel={end}
        onLostPointerCapture={end}
      >
        {notes.map((note) => (
          <span
            key={note.id}
            className={`absolute bottom-0 rounded-t-control ${selected.has(note.id) ? 'bg-ink' : 'bg-current'}`}
            style={{
              left: tickToX(note.start, { pixelsPerTick }) + 1,
              width: BAR_WIDTH,
              height: `${(note.velocity / MAX) * (1 - HEADROOM / VELOCITY_HEIGHT) * 100}%`,
              ...(selected.has(note.id) ? {} : { color }),
            }}
          />
        ))}
      </div>
    </div>
  );
}
