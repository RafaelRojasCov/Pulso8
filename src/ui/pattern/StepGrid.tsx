import { memo, type PointerEvent, useRef, useState } from 'react';
import { es } from '../../i18n/es';
import { NEW_VELOCITY, setStep } from '../../song/steps';
import { isDrumKind, type Track } from '../../song/types';
import { useEditGesture } from '../editGesture';
import { isSecondaryClick } from '../keys';
import { previewEdit } from '../notePreview';
import { STEPS_PER_BEAT } from './layout';

const t = es.grid;

interface StepGridProps {
  track: Track;
  patternId: string;
  /** Fila del kit, en batería. */
  hit?: number;
  /** Nombre de la fila. */
  name: string;
  /** Los pasos, según `stepMarks`. */
  marks: string;
  stepsPerBar: number;
  stepWidth: number;
  color: string;
  /** La pista no se oye. */
  dimmed: boolean;
  /** Se ha tocado un paso de esta fila. */
  onTouch: () => void;
}

interface Stroke {
  pointerId: number;
  on: boolean;
  last: number;
  steps: Set<number>;
}

const STATES: Record<string, string> = { '#': t.on, x: t.silent, '.': t.off };

/** Pasos de una fila: un clic pone o quita, y arrastrar pinta o borra según el primero. */
export const StepGrid = memo(
  function StepGrid({ track, patternId, hit, name, marks, stepsPerBar, stepWidth, color, dimmed, onTouch }: StepGridProps) {
    const stroke = useRef<Stroke | null>(null);
    const gesture = useEditGesture('pattern', () => void (stroke.current = null));
    const [tabStop, setTabStop] = useState(0);
    const steps = marks.length;

    const paint = ({ on, steps: painted }: Stroke) =>
      gesture.edit((song) => {
        const pattern = song.patterns.find((p) => p.id === patternId);
        const target = song.tracks.find((other) => other.id === track.id);
        if (pattern && target) for (const step of painted) setStep(pattern, target, step, on, hit);
      });
    const begin = (step: number, on: boolean, pointerId: number) => {
      onTouch();
      stroke.current = { pointerId, on, last: step, steps: new Set([step]) };
      gesture.begin();
      paint(stroke.current);
      if (on) previewEdit(track.id, isDrumKind(track.kind) ? (hit ?? 0) : track.basePitch, NEW_VELOCITY);
    };
    const end = () => {
      stroke.current = null;
      gesture.end();
    };

    const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
      const cell = (event.target as Element).closest<HTMLElement>('[data-step]');
      const erase = isSecondaryClick(event);
      if (!cell || stroke.current || (event.button !== 0 && !erase)) return;
      event.currentTarget.setPointerCapture?.(event.pointerId);
      const step = Number(cell.dataset.step);
      begin(step, !erase && marks[step] === '.', event.pointerId);
    };
    const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
      const current = stroke.current;
      if (!current || event.pointerId !== current.pointerId) return;
      const x = event.clientX - event.currentTarget.getBoundingClientRect().left;
      const step = Math.min(steps - 1, Math.max(0, Math.floor(x / stepWidth)));
      if (step === current.last) return;
      // Un arrastre rápido salta pasos: se pintan también los de en medio.
      for (let s = Math.min(step, current.last); s <= Math.max(step, current.last); s++) current.steps.add(s);
      current.last = step;
      paint(current);
    };

    return (
      <div
        role="group"
        aria-label={t.steps(name)}
        className={`flex h-full transition-opacity ${dimmed ? 'opacity-40' : ''}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={end}
        onPointerCancel={end}
        onLostPointerCapture={end}
        onContextMenu={(event) => event.preventDefault()}
        onFocus={(event) => {
          const step = event.target.closest<HTMLElement>('[data-step]')?.dataset.step;
          if (step !== undefined) setTabStop(Number(step));
        }}
      >
        {[...marks].map((mark, step) => {
          const bar = Math.floor(step / stepsPerBar);
          const inBar = step % stepsPerBar;
          const oddBeat = Math.floor(inBar / STEPS_PER_BEAT) % 2 === 1;
          return (
            <button
              key={step}
              type="button"
              data-cell
              data-step={step}
              tabIndex={step === Math.min(tabStop, steps - 1) ? 0 : -1}
              aria-label={t.step(name, bar + 1, inBar + 1, STATES[mark]!)}
              onKeyDown={(event) => {
                // Mantener Intro no enciende y apaga sin parar.
                if (event.key === 'Enter' && event.repeat) event.preventDefault();
              }}
              onClick={(event) => {
                // Con el ratón ya actuó al pulsar; esto es Intro o un lector de pantalla.
                if (event.detail !== 0) return;
                begin(step, mark === '.', -1);
                end();
              }}
              className="group/step relative h-full shrink-0 p-0.5 focus-visible:z-1 focus-visible:outline-offset-0"
              style={{ width: stepWidth }}
            >
              <span
                className={`block h-full rounded-control transition-colors ${
                  mark === '#'
                    ? 'bg-current'
                    : mark === 'x'
                      ? 'inset-ring-2 inset-ring-current'
                      : `${oddBeat ? 'bg-panel' : 'bg-raised'} group-hover/step:bg-raised-hover`
                }`}
                style={mark === '.' ? undefined : { color }}
              />
            </button>
          );
        })}
      </div>
    );
  },
  // `onTouch` cambia en cada render, pero siempre hace lo mismo para la misma fila.
  (a, b) =>
    (Object.keys(a) as (keyof StepGridProps)[]).every((key) => key === 'onTouch' || a[key] === b[key]),
);
