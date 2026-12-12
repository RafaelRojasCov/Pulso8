/**
 * Los cinco tipos de sonido del creador y las perillas con las que se dan forma. Las perillas
 * hablan en términos llanos (ataque, caída, vibrato…); `shape.ts` las pasa a las cuatro
 * secuencias del chip.
 */
import type { PresetCategory } from '../song/presets';
import type { TrackKind } from '../song/types';

export type SoundType = 'melodia' | 'armonia' | 'bajo' | 'ruido' | 'sample';

export const SOUND_TYPES: readonly SoundType[] = ['melodia', 'armonia', 'bajo', 'ruido', 'sample'];

/** El canal del chip de cada tipo: un canal toca una nota a la vez. */
export const TYPE_KIND: Record<SoundType, TrackKind> = {
  melodia: 'pulse',
  armonia: 'pulse',
  bajo: 'triangle',
  ruido: 'noise',
  sample: 'dpcm',
};

/** Categorías de la biblioteca que admite cada tipo; la primera es la de por omisión. */
export const TYPE_CATEGORIES: Record<SoundType, readonly PresetCategory[]> = {
  melodia: ['melodias', 'efectos'],
  armonia: ['arpegios'],
  bajo: ['bajos'],
  ruido: ['bateria', 'efectos'],
  sample: ['bateria', 'efectos'],
};

/** El tipo de un sonido: lo dice el canal; entre los de pulso, los arpegios son armonía. */
export function typeOf(kind: TrackKind, category: PresetCategory): SoundType {
  switch (kind) {
    case 'pulse':
      return category === 'arpegios' ? 'armonia' : 'melodia';
    case 'triangle':
      return 'bajo';
    case 'noise':
      return 'ruido';
    case 'dpcm':
      return 'sample';
  }
}

/** Acorde que la armonía toca como arpegio rápido. */
export type ChordKind = 'none' | 'major' | 'minor' | 'sus4' | 'seventh' | 'fifth' | 'octave';

export const CHORD_KINDS: readonly ChordKind[] = ['none', 'major', 'minor', 'sus4', 'seventh', 'fifth', 'octave'];

export interface Shape {
  /** Cuadros que tarda en subir al máximo, 0–15. */
  attack: number;
  /** Cuadros que tarda en bajar del máximo al nivel de sostener, 0–30. */
  decay: number;
  /** Volumen mientras se sostiene la nota, 0–15; 0 es un golpe que se apaga solo. */
  sustain: number;
  /** Cuadros que tarda en apagarse al soltar la nota, 0–15. */
  release: number;
  /** Cuadros de nota firme antes del vibrato, 0–20. */
  vibratoDelay: number;
  /** Amplitud del vibrato en 1/16 de semitono, 0–48; 0 es sin vibrato. */
  vibratoDepth: number;
  /** Cuadros por ciclo de vibrato, 4–16: más, más lento. */
  vibratoSpeed: number;
  /**
   * Semitonos de partida respecto a la nota, -24–24: positivo empieza más agudo y baja. En ruido,
   * pasos del índice del chip, -15–15: positivo empieza más grave (el índice alto es el grave).
   */
  sweep: number;
  /** Cuadros que tarda el barrido en llegar a la nota, 0–30; 0 es sin barrido. */
  sweepFrames: number;
  /** Pulso: ciclo de 12,5, 25, 50 o 75 % (0–3). Ruido: 0 largo, 1 corto (metálico). Otros: 0. */
  timbre: number;
  /** Solo en armonía. */
  chord: ChordKind;
  /** Cuadros por nota del arpegio, 1–4. */
  chordSpeed: number;
}

export type ShapeKnob = Exclude<keyof Shape, 'chord'>;
export interface KnobRange {
  min: number;
  max: number;
  step: number;
}

export const SHAPE_RANGES: Record<ShapeKnob, KnobRange> = {
  attack: { min: 0, max: 15, step: 1 },
  decay: { min: 0, max: 30, step: 1 },
  sustain: { min: 0, max: 15, step: 1 },
  release: { min: 0, max: 15, step: 1 },
  vibratoDelay: { min: 0, max: 20, step: 1 },
  vibratoDepth: { min: 0, max: 48, step: 1 },
  vibratoSpeed: { min: 4, max: 16, step: 1 },
  sweep: { min: -24, max: 24, step: 1 },
  sweepFrames: { min: 0, max: 30, step: 1 },
  timbre: { min: 0, max: 3, step: 1 },
  chordSpeed: { min: 1, max: 4, step: 1 },
};

/** El rango de una perilla en un tipo: el ruido tiene menos barrido y timbre, el triángulo ningún timbre. */
export function shapeRange(type: SoundType, key: ShapeKnob): KnobRange {
  if (key === 'timbre' && type === 'ruido') return { min: 0, max: 1, step: 1 };
  if (key === 'timbre' && (type === 'bajo' || type === 'sample')) return { min: 0, max: 0, step: 1 };
  if (key === 'sweep' && type === 'ruido') return { min: -15, max: 15, step: 1 };
  return SHAPE_RANGES[key];
}

const ENVELOPE = ['attack', 'decay', 'sustain', 'release'] as const;
const VIBRATO = ['vibratoDelay', 'vibratoDepth', 'vibratoSpeed'] as const;
const SWEEP = ['sweep', 'sweepFrames'] as const;

/**
 * Qué perillas se ven en cada tipo (el sample no tiene: usa las de la tarea 3). Las que no se
 * ven no cambian el sonido de ese tipo, o se quedan como en `DEFAULT_SHAPE`.
 */
export const SHAPE_KNOBS: Record<SoundType, readonly (keyof Shape)[]> = {
  melodia: [...ENVELOPE, ...VIBRATO, ...SWEEP, 'timbre'],
  armonia: ['chord', 'chordSpeed', ...ENVELOPE, ...VIBRATO, 'timbre'],
  // El triángulo solo suena o calla: sin ataque ni timbre.
  bajo: ['decay', 'sustain', 'release', ...VIBRATO, ...SWEEP],
  // El ruido no tiene afinación fina: sin vibrato.
  ruido: [...ENVELOPE, ...SWEEP, 'timbre'],
  sample: [],
};

/** Una nota que se sostiene y se apaga sin prisa, sin adornos. */
export const DEFAULT_SHAPE: Shape = {
  attack: 0,
  decay: 4,
  sustain: 10,
  release: 4,
  vibratoDelay: 0,
  vibratoDepth: 0,
  vibratoSpeed: 8,
  sweep: 0,
  sweepFrames: 0,
  timbre: 0,
  chord: 'none',
  chordSpeed: 1,
};
