/**
 * **Al azar**: una forma nueva por tipo, igual para la misma semilla (para deshacer y para las
 * pruebas). No elige por todo el rango de cada perilla, sino entre arquetipos que suenan bien
 * (una voz sostenida o un punteo, un golpe o un ruido largo…) y con valores dentro de lo musical.
 * Las perillas que no se ven en el tipo se quedan como en `DEFAULT_SHAPE`.
 */
import { DEFAULT_SHAPE, type ChordKind, type Shape, type SoundType } from './types';

interface Dice {
  /** Entero de `min` a `max`, los dos incluidos. */
  int(min: number, max: number): number;
  pick<T>(options: readonly T[]): T;
  chance(probability: number): boolean;
}

/** mulberry32: pequeño, rápido y suficiente para elegir sonidos. */
function dice(seed: number): Dice {
  let state = (Number.isFinite(seed) ? Math.trunc(seed) : 0) >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    int: (min, max) => min + Math.floor(next() * (max - min + 1)),
    pick: (options) => options[Math.floor(next() * options.length)]!,
    chance: (probability) => next() < probability,
  };
}

// El 75 % suena igual que el 25 %: sale poco. El 25 % y el 50 % son los de siempre.
const PULSE_TIMBRES = [0, 1, 1, 2, 2] as const;

function melody(d: Dice): Partial<Shape> {
  const timbre = d.pick(PULSE_TIMBRES);
  const shape: Partial<Shape> = { timbre };
  if (d.chance(0.6)) {
    // Voz sostenida.
    Object.assign(shape, { attack: d.chance(0.5) ? 0 : d.int(1, 6), decay: d.int(2, 10), sustain: d.int(7, 13), release: d.int(2, 8) });
    if (d.chance(0.65)) Object.assign(shape, { vibratoDelay: d.int(4, 16), vibratoDepth: d.int(2, 8), vibratoSpeed: d.int(6, 10) });
  } else {
    // Punteo: cae solo, con un resto de sonido o sin él.
    const sustain = d.chance(0.5) ? 0 : d.int(2, 5);
    Object.assign(shape, { attack: d.chance(0.8) ? 0 : d.int(1, 2), decay: d.int(8, 24), sustain, release: sustain > 0 ? d.int(2, 6) : 0 });
    if (d.chance(0.15)) Object.assign(shape, { vibratoDelay: d.int(6, 12), vibratoDepth: d.int(2, 4), vibratoSpeed: d.int(6, 10) });
  }
  // A veces entra desde un poco más arriba o más abajo: un adorno, no una sirena.
  if (d.chance(0.2)) Object.assign(shape, { sweep: d.pick([-3, -2, -1, 1, 2]), sweepFrames: d.int(2, 5) });
  return shape;
}

const CHORD_CHOICES: readonly ChordKind[] = ['major', 'major', 'minor', 'minor', 'sus4', 'seventh', 'fifth', 'octave'];

function harmony(d: Dice): Partial<Shape> {
  const shape: Partial<Shape> = {
    chord: d.pick(CHORD_CHOICES),
    chordSpeed: d.pick([1, 1, 2, 2, 3]),
    timbre: d.pick(PULSE_TIMBRES),
    attack: d.chance(0.6) ? 0 : d.int(1, 4),
  };
  if (d.chance(0.75)) Object.assign(shape, { decay: d.int(2, 8), sustain: d.int(8, 12), release: d.int(2, 6) });
  else Object.assign(shape, { decay: d.int(12, 24), sustain: 0, release: 0 });
  if (d.chance(0.25)) Object.assign(shape, { vibratoDelay: d.int(8, 16), vibratoDepth: d.int(2, 4), vibratoSpeed: d.int(8, 12) });
  return shape;
}

function bass(d: Dice): Partial<Shape> {
  const shape: Partial<Shape> = d.chance(0.4)
    ? { decay: d.int(3, 10), sustain: 0, release: 0 }
    : { sustain: 15, release: d.int(0, 4) };
  const bend = d.int(0, 99);
  // Golpe: cae unos semitonos en un instante. Deslizado: entra desde abajo.
  if (bend < 25) Object.assign(shape, { sweep: d.int(2, 7), sweepFrames: d.int(2, 4) });
  else if (bend < 35) Object.assign(shape, { sweep: d.int(-7, -2), sweepFrames: d.int(4, 10) });
  if (d.chance(0.2)) Object.assign(shape, { vibratoDelay: d.int(8, 20), vibratoDepth: d.int(2, 6), vibratoSpeed: d.int(8, 12) });
  return shape;
}

function noise(d: Dice): Partial<Shape> {
  if (d.chance(0.7)) {
    // Un golpe: casi siempre seco, a veces metálico, a veces cae de agudo a grave.
    const shape: Partial<Shape> = {
      attack: d.chance(0.8) ? 0 : d.int(1, 3),
      decay: d.int(2, 14),
      sustain: 0,
      release: 0,
      timbre: d.chance(0.25) ? 1 : 0,
    };
    if (d.chance(0.35)) Object.assign(shape, { sweep: d.int(-6, -1), sweepFrames: d.int(2, 6) });
    return shape;
  }
  // Un ruido largo (viento, motor, zumbido) que dura lo que la nota.
  const shape: Partial<Shape> = {
    attack: d.int(0, 8),
    decay: d.int(0, 6),
    sustain: d.int(8, 12),
    release: d.int(4, 12),
    timbre: d.chance(0.3) ? 1 : 0,
  };
  if (d.chance(0.4)) Object.assign(shape, { sweep: d.pick([-8, -6, -4, -2, 2, 4, 6, 8]), sweepFrames: d.int(6, 20) });
  return shape;
}

const BY_TYPE: Record<SoundType, (d: Dice) => Partial<Shape>> = {
  melodia: melody,
  armonia: harmony,
  bajo: bass,
  ruido: noise,
  sample: () => ({}),
};

export function randomShape(type: SoundType, seed: number): Shape {
  return { ...DEFAULT_SHAPE, ...BY_TYPE[type](dice(seed)) };
}
