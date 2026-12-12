import { Minus, Plus } from 'lucide-react';
import { type KeyboardEvent, type PointerEvent, useRef, useState } from 'react';
import { es } from '../../i18n/es';
import { PACK_LIMITS, RANGES } from '../../song/pack';
import type { Macro, TrackKind } from '../../song/types';
import { IconButton } from '../components/Button';
import { Select } from '../components/Select';
import { Tooltip } from '../components/Tooltip';
import { MACRO_KEYS, type MacroKey, type Macros } from './creatorState';

const t = es.creator;

const STEP_WIDTH = 12;
const GRAPH_HEIGHT = 56;

/** Lo que se ve de una secuencia: el volumen y el timbre desde 0; los desvíos, arriba y abajo del 0. */
function viewRange(key: MacroKey, kind: TrackKind, values: readonly number[]): { min: number; max: number } {
  const [min, max] = RANGES[key][kind];
  if (min >= 0) return { min, max: Math.max(max, 1) };
  // Los desvíos admiten mucho más de lo que se usa: se ve hasta lo que haya, con un mínimo.
  const usual = key === 'pitch' ? 32 : Math.min(max, 24);
  const far = Math.max(usual, ...values.map(Math.abs));
  return { min: -far, max: far };
}

interface MacroEditorProps {
  kind: TrackKind;
  macros: Macros;
  color: string;
  onChange: (key: MacroKey, macro: Macro) => void;
  /** Al acabar un gesto: se escucha. */
  onCommit: () => void;
}

/** Avanzado: las cuatro secuencias del chip como barras, para retocarlas paso a paso. */
export function MacroEditor({ kind, macros, color, onChange, onCommit }: MacroEditorProps) {
  return (
    <div className="flex flex-col gap-3">
      <p className="text-label text-ink-soft">{t.graphHint}</p>
      {MACRO_KEYS.map((key) => (
        <Sequence key={key} sequence={key} kind={kind} macro={macros[key]} color={color} onChange={(m) => onChange(key, m)} onCommit={onCommit} />
      ))}
    </div>
  );
}

interface SequenceProps {
  sequence: MacroKey;
  kind: TrackKind;
  macro: Macro;
  color: string;
  onChange: (macro: Macro) => void;
  onCommit: () => void;
}

function Sequence({ sequence, kind, macro, color, onChange, onCommit }: SequenceProps) {
  const name = t.sequences[sequence];
  const { values, loop, release } = macro;
  const [limitMin, limitMax] = RANGES[sequence][kind];
  const view = viewRange(sequence, kind, values);
  const [focused, setFocused] = useState(0);
  const at = Math.min(focused, values.length - 1);
  const graph = useRef<HTMLDivElement>(null);
  const painting = useRef(false);

  const setValue = (index: number, value: number) => {
    const clamped = Math.min(limitMax, Math.max(limitMin, Math.round(value)));
    if (values[index] === clamped) return;
    const next = [...values];
    next[index] = clamped;
    onChange({ ...macro, values: next });
  };

  const resize = (length: number) => {
    const count = Math.min(PACK_LIMITS.steps, Math.max(1, length));
    const next = values.slice(0, count);
    while (next.length < count) next.push(next.at(-1) ?? 0);
    const keep = (mark: number) => (mark < count ? mark : -1);
    onChange({ values: next, loop: keep(loop), release: keep(release) });
    onCommit();
  };

  const focusStep = (index: number) => {
    const clamped = Math.min(values.length - 1, Math.max(0, index));
    setFocused(clamped);
    graph.current?.querySelectorAll<HTMLElement>('[role="slider"]')[clamped]?.focus();
  };

  const onKeyDown = (event: KeyboardEvent, index: number) => {
    const big = Math.max(1, Math.round((view.max - view.min) / 8));
    const move = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: values.length - 1 }[event.key];
    const change = { ArrowUp: 1, ArrowDown: -1, PageUp: big, PageDown: -big }[event.key];
    if (move !== undefined) {
      event.preventDefault();
      focusStep(move);
    } else if (change !== undefined) {
      event.preventDefault();
      setValue(index, values[index]! + change);
    }
  };

  /** De la posición del puntero al paso y al valor. */
  const paint = (event: PointerEvent) => {
    const box = graph.current?.getBoundingClientRect();
    if (!box) return;
    const index = Math.min(values.length - 1, Math.max(0, Math.floor((event.clientX - box.left) / STEP_WIDTH)));
    const fraction = 1 - Math.min(1, Math.max(0, (event.clientY - box.top) / GRAPH_HEIGHT));
    setValue(index, view.min + fraction * (view.max - view.min));
    setFocused(index);
  };

  const zero = view.min < 0 ? (view.max / (view.max - view.min)) * GRAPH_HEIGHT : GRAPH_HEIGHT;
  const marks = (index: number) => [
    ...(index === loop ? [t.loopMark] : []),
    ...(index === release ? [t.releaseMark] : []),
  ];
  const markOptions = (from: number, to: number) => [
    { value: '-1', label: t.none },
    ...Array.from({ length: Math.max(0, to - from) }, (_, i) => ({ value: String(from + i), label: t.stepN(from + i + 1) })),
  ];

  return (
    <div role="group" aria-label={name} className="flex items-start gap-3">
      <Tooltip label={name} hint={t.sequenceHints[sequence]}>
        <span className="w-24 shrink-0 pt-1 text-label font-medium text-ink-soft">
          {name}
        </span>
      </Tooltip>
      <div className="flex flex-col gap-1">
        <div
          ref={graph}
          data-testid={`sequence-${sequence}`}
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            event.currentTarget.setPointerCapture?.(event.pointerId);
            painting.current = true;
            paint(event);
          }}
          onPointerMove={(event) => painting.current && paint(event)}
          onPointerUp={() => {
            if (!painting.current) return;
            painting.current = false;
            onCommit();
          }}
          onLostPointerCapture={() => {
            if (!painting.current) return;
            painting.current = false;
            onCommit();
          }}
          className="relative flex shrink-0 cursor-crosshair touch-none rounded-control bg-sunken select-none"
          style={{ width: PACK_LIMITS.steps * STEP_WIDTH, height: GRAPH_HEIGHT }}
        >
          {view.min < 0 && <div aria-hidden className="absolute inset-x-0 h-px bg-line" style={{ top: zero }} />}
          {values.map((value, index) => {
            const top = GRAPH_HEIGHT - ((Math.min(view.max, Math.max(view.min, value)) - view.min) / (view.max - view.min)) * GRAPH_HEIGHT;
            const [y, height] = top < zero ? [top, zero - top] : [zero, top - zero];
            return (
              <div
                key={index}
                role="slider"
                tabIndex={index === at ? 0 : -1}
                aria-label={t.step(name, index + 1)}
                aria-valuemin={limitMin}
                aria-valuemax={limitMax}
                aria-valuenow={value}
                aria-valuetext={t.stepText(value, marks(index))}
                aria-orientation="vertical"
                onFocus={() => setFocused(index)}
                onKeyDown={(event) => onKeyDown(event, index)}
                onKeyUp={(event) => {
                  if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown'].includes(event.key)) onCommit();
                }}
                className="relative h-full shrink-0 focus-visible:outline-offset-0"
                style={{ width: STEP_WIDTH }}
              >
                <div
                  aria-hidden
                  className="absolute inset-x-px rounded-[2px]"
                  style={{ top: y, height: Math.max(height, value === 0 ? 1 : 2), background: color, opacity: release >= 0 && index >= release ? 0.55 : 1 }}
                />
              </div>
            );
          })}
        </div>
        {/* Dónde empieza la repetición y dónde la salida, bajo su paso. */}
        <div aria-hidden className="relative h-3 text-[11px] leading-none text-ink-soft" style={{ width: PACK_LIMITS.steps * STEP_WIDTH }}>
          {loop >= 0 && (
            <span className="absolute text-center" style={{ left: loop * STEP_WIDTH, width: STEP_WIDTH }}>
              ⟲
            </span>
          )}
          {release >= 0 && (
            <span className="absolute text-center" style={{ left: release * STEP_WIDTH, width: STEP_WIDTH }}>
              ↘
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <div className="flex items-center gap-1">
            <IconButton size="sm" icon={Minus} label={t.removeStep(name)} disabled={values.length <= 1} onClick={() => resize(values.length - 1)} />
            <span className="w-14 text-center text-label tabular-nums text-ink-soft">{t.steps(values.length)}</span>
            <IconButton size="sm" icon={Plus} label={t.addStep(name)} disabled={values.length >= PACK_LIMITS.steps} onClick={() => resize(values.length + 1)} />
          </div>
          <div className="flex items-center gap-1 text-label text-ink-soft">
            <span aria-hidden>{t.loop}</span>
            <Select
              label={t.loopFor(name)}
              value={String(loop)}
              options={markOptions(0, release >= 0 ? release : values.length)}
              onChange={(value) => {
                onChange({ ...macro, loop: Number(value) });
                onCommit();
              }}
              className="w-24"
            />
          </div>
          <div className="flex items-center gap-1 text-label text-ink-soft">
            <span aria-hidden>{t.release}</span>
            <Select
              label={t.releaseFor(name)}
              value={String(release)}
              options={markOptions(loop + 1, values.length)}
              onChange={(value) => {
                onChange({ ...macro, release: Number(value) });
                onCommit();
              }}
              className="w-24"
            />
          </div>
        </div>
      </div>
    </div>
  );
}
