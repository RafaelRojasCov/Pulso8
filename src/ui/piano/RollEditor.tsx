import { type RefObject, useEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { es } from '../../i18n/es';
import { noteFates } from '../../song/sounding';
import { NEW_VELOCITY } from '../../song/steps';
import { useStudio } from '../../song/store';
import { patternTicks, TICKS_PER_BEAT, TICKS_PER_STEP, type Track } from '../../song/types';
import { Playhead, PlayheadHandle } from '../components/Playhead';
import { useFollowPlayhead } from '../follow';
import { trackColor } from '../kinds';
import { useElementWidth } from '../useElementWidth';
import { laneCount, pitchToY, type RollGeometry, tickToX, trackLanes } from './geometry';
import { Keyboard } from './Keyboard';
import { DRUM_LANE_HEIGHT, KEYS_WIDTH, LANE_HEIGHT, NO_VELOCITY_HEIGHT, RULER_HEIGHT, VELOCITY_HEIGHT } from './layout';
import { fateText, noteLabel } from './noteText';
import { RollGrid } from './RollGrid';
import { RollNote } from './RollNote';
import { fitRoll, stepPixels, useRollView } from './rollView';
import { useRollKeys } from './useRollKeys';
import { useRollPointer } from './useRollPointer';
import { useRollScroll } from './useRollScroll';
import { hasVelocity, VelocityStrip } from './VelocityStrip';

export const PIANO_ROLL_ID = 'piano-roll';

const t = es.roll;
const NONE: ReadonlySet<string> = new Set();

interface RollEditorProps {
  track: Track;
  patternId: string;
  /** ¿La vista sigue al cabezal? */
  following: RefObject<boolean>;
}

/** Piano roll de una pista en un patrón. */
export function RollEditor({ track, patternId, following }: RollEditorProps) {
  const notes = useStudio(
    useShallow((s) => s.song.patterns.find((p) => p.id === patternId)?.notes.filter((n) => n.trackId === track.id) ?? []),
  );
  const bars = useStudio((s) => s.song.patterns.find((p) => p.id === patternId)?.bars ?? 1);
  const beatsPerBar = useStudio((s) => s.song.beatsPerBar);
  const scale = useStudio((s) => s.song.scale);
  const color = useStudio((s) => trackColor(s.song.tracks, track.id));
  const step = useRollView(stepPixels);

  const root = useRef<HTMLDivElement>(null);
  const lanesRef = useRef<HTMLDivElement>(null);
  const viewport = useElementWidth(root);
  const ticks = patternTicks({ bars }, beatsPerBar);
  const stepsPerBar = (beatsPerBar * TICKS_PER_BEAT) / TICKS_PER_STEP;
  useEffect(() => {
    if (viewport > 0) fitRoll(viewport - KEYS_WIDTH, ticks / TICKS_PER_STEP);
  }, [viewport, ticks]);

  const geometry = useMemo<RollGeometry>(
    () => ({
      pixelsPerTick: step / TICKS_PER_STEP,
      laneHeight: track.kit ? DRUM_LANE_HEIGHT : LANE_HEIGHT,
      lanes: trackLanes({ kind: track.kind, kit: track.kit }),
    }),
    [step, track.kind, track.kit],
  );
  const { pixelsPerTick, laneHeight, lanes } = geometry;

  // Lo elegido se guarda por id: lo que se haya borrado o deshecho deja de contar.
  const [chosen, setChosen] = useState<ReadonlySet<string>>(NONE);
  const selected = useMemo(() => {
    const alive = notes.filter((n) => chosen.has(n.id)).map((n) => n.id);
    return alive.length === 0 ? NONE : new Set(alive);
  }, [notes, chosen]);

  const bottom = hasVelocity(track) ? VELOCITY_HEIGHT : NO_VELOCITY_HEIGHT;
  useRollScroll({ scroller: root, geometry, notes, basePitch: track.kit ? 0 : track.basePitch, bottom });
  const { marquee, handlers, onScroll } = useRollPointer({
    scroller: root,
    lanes: lanesRef,
    geometry,
    trackId: track.id,
    patternId,
    ticks,
    bottom,
    velocity: NEW_VELOCITY,
    selected,
    onSelect: setChosen,
  });
  const keys = useRollKeys({ root, track, patternId, ticks, velocity: NEW_VELOCITY, selected, onSelect: setChosen });

  const fates = useMemo(() => noteFates(track, notes, ticks), [track, notes, ticks]);
  // Lo que queda fuera del patrón también se ve, para poder recuperarlo.
  const shownTicks = Math.max(ticks, ...notes.map((n) => n.start + n.length));
  const width = tickToX(shownTicks, geometry);
  useFollowPlayhead({ scroller: root, view: 'roll', pixelsPerTick, fixed: KEYS_WIDTH, width, viewport, following });

  return (
    <div className="relative h-full">
      <div
        ref={root}
        id={PIANO_ROLL_ID}
        role="application"
        aria-label={t.label(track.name)}
        aria-description={t.description}
        tabIndex={0}
        onKeyDown={keys.onKeyDown}
        onPointerDownCapture={keys.release}
        onScroll={onScroll}
        className="peer h-full overflow-auto bg-ground outline-none [scrollbar-color:var(--color-edge)_transparent]"
        style={{ scrollPadding: `${RULER_HEIGHT}px 0 ${bottom}px ${KEYS_WIDTH}px` }}
      >
        <div className="relative" style={{ width: KEYS_WIDTH + width }}>
          <div className="sticky top-0 z-20 flex bg-panel text-label text-ink-soft" style={{ height: RULER_HEIGHT }}>
            <span aria-hidden className="sticky left-0 z-10 shrink-0 border-r border-edge bg-panel" style={{ width: KEYS_WIDTH }} />
            {Array.from({ length: bars }, (_, bar) => (
              <span key={bar} aria-hidden className="shrink-0 overflow-hidden border-l border-edge pl-1.5 leading-5" style={{ width: stepsPerBar * step }}>
                {bar + 1}
              </span>
            ))}
            <PlayheadHandle pixelsPerTick={pixelsPerTick} offset={KEYS_WIDTH} ticks={ticks} />
          </div>
          <div className="flex">
            <Keyboard track={track} geometry={geometry} scale={scale} />
            <div
              ref={lanesRef}
              data-testid="lanes"
              className="relative shrink-0 cursor-crosshair touch-none"
              style={{ width, height: laneCount(lanes) * laneHeight }}
              onMouseDown={(event) => {
                // El foco queda en el piano roll, no en la nota: así sobrevive a borrarla.
                event.preventDefault();
                root.current?.focus({ preventScroll: true });
              }}
              onContextMenu={(event) => event.preventDefault()}
              {...handlers}
            >
              <RollGrid geometry={geometry} scale={scale} beatsPerBar={beatsPerBar} ticks={ticks} />
              {notes.map((note) => {
                const fate = fates.get(note.id)!;
                if (lanes.drum && note.pitch > lanes.max) return null;
                const lane = Math.min(lanes.max, Math.max(lanes.min, note.pitch));
                const noteWidth = Math.max(4, tickToX(note.length, geometry) - 1);
                const ends = fate.kind === 'sounds' ? fate.until : note.start;
                const why = fateText(note, fate, track, ticks);
                return (
                  <RollNote
                    key={note.id}
                    id={note.id}
                    x={tickToX(note.start, geometry) + 1}
                    y={pitchToY(lane, geometry)}
                    width={noteWidth}
                    height={laneHeight - 1}
                    soundWidth={why ? tickToX(ends - note.start, geometry) : noteWidth}
                    color={color}
                    selected={selected.has(note.id)}
                    label={noteLabel(note, track, stepsPerBar)}
                    whyTitle={why?.title}
                    whyText={why?.text}
                  />
                );
              })}
              {marquee && (
                <div
                  aria-hidden
                  className="pointer-events-none absolute z-5 border border-focus bg-focus/10"
                  style={{ left: marquee.x, top: marquee.y, width: marquee.width, height: marquee.height }}
                />
              )}
            </div>
          </div>
          <VelocityStrip track={track} patternId={patternId} notes={notes} selected={selected} pixelsPerTick={pixelsPerTick} color={color} />
          <Playhead pixelsPerTick={pixelsPerTick} offset={KEYS_WIDTH} />
        </div>
      </div>
      {/* El anillo de foco va por encima: lo fijo taparía el del propio elemento. */}
      <div aria-hidden className="pointer-events-none absolute inset-0 z-30 hidden inset-ring-2 inset-ring-focus peer-focus-visible:block" />
    </div>
  );
}
