/**
 * De las perillas a las cuatro secuencias del chip. Cada secuencia cabe en 32 pasos, está dentro
 * de los rangos del canal y, si tiene bucle y salida, el bucle va antes (como pide `parsePack`).
 */
import type { Instrument, Macro } from '../song/types';
import { shapeRange, TYPE_KIND, type ChordKind, type Shape, type ShapeKnob, type SoundType } from './types';

type Macros = Pick<Instrument, 'volume' | 'arpeggio' | 'pitch' | 'timbre'>;

/** Pasos de una secuencia (`MAX_STEPS` en macros.rs). */
const MAX_STEPS = 32;
const MAX_VOLUME = 15;

const CHORDS: Record<Exclude<ChordKind, 'none'>, readonly number[]> = {
  major: [0, 4, 7],
  minor: [0, 3, 7],
  sus4: [0, 5, 7],
  seventh: [0, 4, 7, 10],
  fifth: [0, 7],
  octave: [0, 12],
};

const macro = (values: number[], loop = -1, release = -1): Macro => ({ values, loop, release });
/** Redondea sin dejar `-0`, que en JSON se lee igual pero en las comparaciones no. */
const round = (value: number): number => Math.round(value) + 0;

/** La perilla como entero dentro del rango de su tipo: una forma a medio editar no rompe nada. */
function knob(type: SoundType, shape: Shape, key: ShapeKnob): number {
  const { min, max } = shapeRange(type, key);
  const value = Number.isFinite(shape[key]) ? Math.round(shape[key]) : min;
  return Math.min(max, Math.max(min, value));
}

/** `count` pasos de `from` hacia `to`, sin incluir `from` y acabando en `to`. */
function ramp(from: number, to: number, count: number): number[] {
  return Array.from({ length: count }, (_, i) => round(from + ((to - from) * (i + 1)) / count));
}

/**
 * Sube en `attack` cuadros hasta 15 y baja en `decay` hasta `sustain`, donde se sostiene (bucle);
 * al soltar, cae de `sustain` a 0 en `release` cuadros. Sin caída, el ataque sube directamente al
 * nivel de sostener. Si no cabe en 32 pasos, se acorta la caída.
 */
function volume(type: SoundType, shape: Shape): Macro {
  const triangle = TYPE_KIND[type] === 'triangle';
  // El triángulo no tiene volumen: el ataque no se oiría y solo ocuparía pasos.
  const attack = triangle ? 0 : knob(type, shape, 'attack');
  const sustain = knob(type, shape, 'sustain');
  // Con el sostener al máximo no hay nada que caer; sin caída ni sostener, un cuadro y no silencio.
  let decay = sustain === MAX_VOLUME ? 0 : knob(type, shape, 'decay');
  if (decay === 0 && sustain === 0) decay = 1;
  // Un golpe que se apaga solo (sostener 0) no tiene cola que tocar al soltarlo.
  const release = sustain === 0 ? 0 : knob(type, shape, 'release');

  const head = Math.max(attack, 1);
  if (head + decay + release > MAX_STEPS) decay = MAX_STEPS - head - release;

  const peak = decay > 0 ? MAX_VOLUME : sustain;
  const values = [...(attack > 0 ? ramp(0, peak, attack) : [peak]), ...ramp(peak, sustain, decay)];
  const loop = values.length - 1;
  const tail = ramp(sustain, 0, release);
  values.push(...tail);
  return macro(triangle ? values.map((v) => (v > 0 ? MAX_VOLUME : 0)) : values, loop, tail.length > 0 ? loop + 1 : -1);
}

/** De `from` a 0 en `frames` cuadros, sin llegar a 0 (lo que sigue empieza en la nota). */
function glide(from: number, frames: number): number[] {
  if (from === 0 || frames === 0) return [];
  return Array.from({ length: frames }, (_, i) => round(from * (1 - i / frames)));
}

/** Desvío fino: el barrido hasta la nota y, tras unos cuadros firmes, el vibrato en bucle. */
function pitch(type: SoundType, shape: Shape): Macro {
  const sweep = glide(knob(type, shape, 'sweep') * 16, knob(type, shape, 'sweepFrames'));
  const depth = knob(type, shape, 'vibratoDepth');
  const speed = knob(type, shape, 'vibratoSpeed');
  // Gana el barrido: el vibrato pierde primero cuadros firmes y, si no cabe un ciclo, no está.
  const room = MAX_STEPS - sweep.length;
  if (depth === 0 || speed > room) return sweep.length === 0 ? macro([0]) : macro([...sweep, 0]);
  const delay = Math.min(knob(type, shape, 'vibratoDelay'), room - speed);
  const cycle = Array.from({ length: speed }, (_, i) => round(depth * Math.sin((2 * Math.PI * i) / speed)));
  return macro([...sweep, ...new Array<number>(delay).fill(0), ...cycle], sweep.length + delay);
}

/** Las notas del acorde en bucle, cada una `chordSpeed` cuadros. */
function chord(type: SoundType, shape: Shape): Macro {
  if (shape.chord === 'none' || !Object.hasOwn(CHORDS, shape.chord)) return macro([0]);
  const speed = knob(type, shape, 'chordSpeed');
  return macro(
    CHORDS[shape.chord].flatMap((note) => new Array<number>(speed).fill(note)),
    0,
  );
}

export function shapeToMacros(type: SoundType, shape: Shape): Macros {
  if (type === 'sample') {
    // El sample suena tal cual: el chip no le cambia el volumen ni la altura durante la nota.
    return { volume: macro([15]), arpeggio: macro([0]), pitch: macro([0]), timbre: macro([0]) };
  }
  const noise = type === 'ruido';
  let arpeggio = macro([0]);
  if (type === 'armonia') arpeggio = chord(type, shape);
  // El ruido no tiene desvío fino: su barrido mueve el índice del chip por el arpegio.
  if (noise) {
    const sweep = glide(knob(type, shape, 'sweep'), knob(type, shape, 'sweepFrames'));
    if (sweep.length > 0) arpeggio = macro([...sweep, 0]);
  }
  return {
    volume: volume(type, shape),
    arpeggio,
    pitch: noise ? macro([0]) : pitch(type, shape),
    timbre: macro([knob(type, shape, 'timbre')]),
  };
}
