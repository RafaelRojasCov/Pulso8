import type { ReactNode } from 'react';
import { es } from '../../i18n/es';
import { templatesFor } from '../../sound/templates';
import {
  CHORD_KINDS,
  DEFAULT_SHAPE,
  SHAPE_KNOBS,
  shapeRange,
  TYPE_KIND,
  type ChordKind,
  type Shape,
  type ShapeKnob,
  type SoundType,
} from '../../sound/types';
import { Knob } from '../components/Knob';
import { Segmented } from '../components/Segmented';
import { Select } from '../components/Select';

const t = es.creator;

const FRAME_MS = 1000 / 60;
const ms = (frames: number) => t.ms(Math.round(frames * FRAME_MS));
const decimal = (value: number) => value.toLocaleString('es', { maximumFractionDigits: 2 });

/** Grupos de perillas, en el orden en que se ven. */
const SECTIONS: ReadonlyArray<{ id: keyof typeof t.sections; knobs: readonly (keyof Shape)[] }> = [
  { id: 'chord', knobs: ['chord', 'chordSpeed'] },
  { id: 'envelope', knobs: ['attack', 'decay', 'sustain', 'release'] },
  { id: 'vibrato', knobs: ['vibratoDelay', 'vibratoDepth', 'vibratoSpeed'] },
  { id: 'sweep', knobs: ['sweep', 'sweepFrames'] },
  { id: 'timbre', knobs: ['timbre'] },
];

/**
 * El barrido del ruido va en pasos del índice del chip, y un índice menor es más agudo: en la
 * perilla se invierte para que, como en los demás tipos, arriba sea «empieza más agudo».
 */
export const knobValue = (type: SoundType, key: ShapeKnob, shape: Shape) =>
  key === 'sweep' && type === 'ruido' ? -shape.sweep : shape[key];
const fromKnob = (type: SoundType, key: ShapeKnob, value: number) => (key === 'sweep' && type === 'ruido' ? -value : value);

/** El valor de una perilla como se lee. */
export function formatKnob(type: SoundType, key: ShapeKnob, value: number): string {
  switch (key) {
    case 'sustain':
      return t.level(value);
    case 'vibratoDepth':
      return value === 0 ? t.noVibrato : t.semitones(decimal(value / 16));
    case 'sweep': {
      const unit = type === 'ruido' ? 'steps' : 'semitones';
      return value === 0 ? t.noSweep : value > 0 ? t.sweepUp(value, unit) : t.sweepDown(-value, unit);
    }
    case 'sweepFrames':
      return value === 0 ? t.noSweep : ms(value);
    case 'timbre':
      return (TYPE_KIND[type] === 'noise' ? t.timbres.noise : t.timbres.pulse)[value] ?? String(value);
    default:
      return ms(value);
  }
}

interface ShapeKnobsProps {
  type: SoundType;
  shape: Shape;
  color: string;
  /** Rodean cada gesto de una perilla. */
  onBegin: () => void;
  onChange: <K extends keyof Shape>(key: K, value: Shape[K]) => void;
  /** Al acabar un gesto: el cambio ya está y se escucha. */
  onEnd: () => void;
}

/** Las perillas del tipo, en grupos con título (Volumen, Vibrato, Barrido…). */
export function ShapeKnobs({ type, shape, color, onBegin, onChange, onEnd }: ShapeKnobsProps) {
  const visible = SHAPE_KNOBS[type];
  const start = templatesFor(type)[0]?.shape ?? DEFAULT_SHAPE;

  const knob = (key: ShapeKnob) => {
    const { min, max } = shapeRange(type, key);
    const value = knobValue(type, key, shape);
    return (
      <div key={key} className="flex w-20 flex-col items-center gap-1">
        <Knob
          label={t.knobLabels[key]}
          tip={(text) => t.knobTip(t.knobLabels[key], text)}
          hint={`${t.knobHints[key]} ${t.knobHelp}`}
          value={value}
          min={Math.min(min, max)}
          max={Math.max(min, max)}
          defaultValue={knobValue(type, key, start)}
          format={(v) => formatKnob(type, key, v)}
          color={color}
          onBegin={onBegin}
          onChange={(next) => onChange(key, fromKnob(type, key, next))}
          onEnd={onEnd}
        />
        <span aria-hidden className="text-label text-ink-soft">
          {t.knobs[key]}
        </span>
        <span aria-hidden className="text-center text-label tabular-nums">
          {formatKnob(type, key, value)}
        </span>
      </div>
    );
  };

  const control = (key: keyof Shape): ReactNode => {
    if (key === 'chord') {
      return (
        <div key={key} className="flex flex-col items-start gap-1 self-start pt-0.5">
          <Select
            label={t.chord}
            value={shape.chord}
            options={CHORD_KINDS.map((value) => ({ value, label: t.chords[value] }))}
            onChange={(value: ChordKind) => {
              onChange('chord', value);
              onEnd();
            }}
            className="w-32"
          />
          <span className="max-w-40 text-label text-ink-soft">{t.chordHint}</span>
        </div>
      );
    }
    if (key === 'timbre') {
      const names = TYPE_KIND[type] === 'noise' ? t.timbres.noise : t.timbres.pulse;
      return (
        <div key={key} className="self-start pt-0.5">
          <Segmented
            label={t.knobLabels.timbre}
            value={shape.timbre}
            options={names.map((label, value) => ({ value, label }))}
            onChange={(value) => {
              onChange('timbre', value);
              onEnd();
            }}
          />
        </div>
      );
    }
    return knob(key);
  };

  return (
    <div className="flex flex-wrap gap-x-6 gap-y-4">
      {SECTIONS.map(({ id, knobs }) => {
        const shown = knobs.filter((key) => visible.includes(key));
        if (shown.length === 0) return null;
        return (
          <section key={id} aria-labelledby={`creator-section-${id}`} className="flex flex-col gap-2">
            <h3 id={`creator-section-${id}`} className="text-label font-medium text-ink-soft">
              {t.sections[id]}
            </h3>
            <div className="flex gap-1">{shown.map(control)}</div>
          </section>
        );
      })}
    </div>
  );
}
