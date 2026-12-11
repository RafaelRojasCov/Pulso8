import { type KeyboardEvent, useMemo, useRef } from 'react';
import { es } from '../../i18n/es';
import { useStudio } from '../../song/store';
import { patternTicks, TICKS_PER_STEP } from '../../song/types';
import { Playhead, PlayheadHandle } from '../components/Playhead';
import { useFollowPlayhead } from '../follow';
import { trackColor } from '../kinds';
import { useElementWidth } from '../useElementWidth';
import { HEAD_WIDTH, RULER_HEIGHT, STEPS_PER_BEAT, stepWidth as fitSteps } from './layout';
import { TrackRow } from './TrackRow';

export const PATTERN_VIEW_ID = 'patron';

/** Cuadrícula de pasos del patrón seleccionado. */
export function PatternView({ onOpenRoll }: { onOpenRoll: () => void }) {
  const patternId = useStudio((s) => s.selectedPatternId);
  const name = useStudio((s) => s.song.patterns.find((p) => p.id === s.selectedPatternId)?.name);
  const bars = useStudio((s) => s.song.patterns.find((p) => p.id === s.selectedPatternId)?.bars ?? 1);
  const beatsPerBar = useStudio((s) => s.song.beatsPerBar);
  const tracks = useStudio((s) => s.song.tracks);
  const scroller = useRef<HTMLDivElement>(null);
  const viewport = useElementWidth(scroller);

  const ticks = patternTicks({ bars }, beatsPerBar);
  const steps = ticks / TICKS_PER_STEP;
  const stepsPerBar = beatsPerBar * STEPS_PER_BEAT;
  const stepWidth = fitSteps(viewport, steps);
  const width = HEAD_WIDTH + steps * stepWidth;
  const layout = useMemo(
    () => ({ patternId, ticks, steps, stepsPerBar, stepWidth }),
    [patternId, ticks, steps, stepsPerBar, stepWidth],
  );
  const following = useRef(true);
  useFollowPlayhead({
    scroller,
    view: 'pattern',
    pixelsPerTick: stepWidth / TICKS_PER_STEP,
    fixed: HEAD_WIDTH,
    width,
    viewport,
    following,
  });
  const anySolo = tracks.some((t) => t.solo);

  return (
    <div
      ref={scroller}
      id={PATTERN_VIEW_ID}
      role="tabpanel"
      aria-label={name}
      onKeyDown={moveBetweenCells}
      className="min-h-0 flex-1 overflow-auto [scrollbar-color:var(--color-line)_transparent]"
      style={{ scrollPaddingLeft: HEAD_WIDTH, scrollPaddingTop: RULER_HEIGHT }}
    >
      <div className="relative min-w-full" style={{ width }}>
        <div className="sticky top-0 z-20 flex bg-ground text-label text-ink-soft" style={{ height: RULER_HEIGHT }}>
          <span className="sticky left-0 z-10 shrink-0 truncate bg-ground pl-4 leading-5" style={{ width: HEAD_WIDTH }}>
            {es.grid.hint}
          </span>
          {Array.from({ length: bars }, (_, bar) => (
            <span
              key={bar}
              aria-hidden
              className="shrink-0 border-l border-edge pl-1.5 leading-5"
              style={{ width: stepsPerBar * stepWidth }}
            >
              {bar + 1}
            </span>
          ))}
          <PlayheadHandle pixelsPerTick={stepWidth / TICKS_PER_STEP} offset={HEAD_WIDTH} ticks={ticks} />
        </div>
        {tracks.map((track, index) => (
          <TrackRow
            key={track.id}
            track={track}
            index={index}
            layout={layout}
            onOpenRoll={onOpenRoll}
            color={trackColor(tracks, track.id)}
            silent={track.muted || (anySolo && !track.solo)}
          />
        ))}
        <Playhead pixelsPerTick={stepWidth / TICKS_PER_STEP} offset={HEAD_WIDTH} />
      </div>
    </div>
  );
}

/** Flechas, Inicio y Fin mueven el foco por la cuadrícula. */
function moveBetweenCells(event: KeyboardEvent<HTMLElement>) {
  if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
  const cell = (event.target as Element).closest<HTMLElement>('[data-cell]');
  const row = cell?.closest('[data-grid-row]');
  if (!cell || !row) return;
  const cellsOf = (element: Element) => [...element.querySelectorAll<HTMLElement>('[data-cell]')];
  const cells = cellsOf(row);
  const at = cells.indexOf(cell);
  const rows = [...event.currentTarget.querySelectorAll('[data-grid-row]')];
  const inRow = (offset: number) => {
    const next = rows[rows.indexOf(row) + offset];
    if (!next) return undefined;
    const others = cellsOf(next);
    return others[Math.min(at, others.length - 1)];
  };
  let next: HTMLElement | undefined;
  switch (event.key) {
    case 'ArrowLeft': next = cells[at - 1]; break;
    case 'ArrowRight': next = cells[at + 1]; break;
    case 'Home': next = cells[0]; break;
    case 'End': next = cells.at(-1); break;
    case 'ArrowUp': next = inRow(-1); break;
    case 'ArrowDown': next = inRow(1); break;
    default: return;
  }
  event.preventDefault();
  next?.focus();
}
