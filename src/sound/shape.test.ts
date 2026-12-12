import { describe, expect, test } from 'vitest';
import { parsePack } from '../song/pack';
import type { Macro } from '../song/types';
import { shapeToMacros } from './shape';
import { DEFAULT_SHAPE, SOUND_TYPES, TYPE_CATEGORIES, TYPE_KIND, type Shape, type SoundType } from './types';

const shape = (changes: Partial<Shape>): Shape => ({ ...DEFAULT_SHAPE, ...changes });
const flat: Macro = { values: [0], loop: -1, release: -1 };

/** El sonido envuelto en el paquete más pequeño posible, tal como lo leería el instalador. */
function asPack(type: SoundType, s: Shape): string {
  const kind = TYPE_KIND[type];
  const instrument = { id: 'prueba', name: 'Prueba', kind, ...shapeToMacros(type, s), ...(kind === 'dpcm' ? { sampleId: 'golpe' } : {}) };
  return JSON.stringify({
    format: 'pulso8pack',
    formatVersion: 1,
    id: 'prueba',
    name: 'Prueba',
    version: '1',
    author: 'Prueba',
    sounds: [{ category: TYPE_CATEGORIES[type][0], instrument, pitch: kind === 'pulse' || kind === 'triangle' ? 60 : 8 }],
    ...(kind === 'dpcm' ? { samples: { golpe: 'VVVV' } } : {}),
  });
}

describe('shapeToMacros: volumen', () => {
  test('shapeToMacros builds an ADSR', () => {
    const { volume } = shapeToMacros('melodia', shape({ attack: 2, decay: 2, sustain: 8, release: 3 }));
    // Sube a 15 en 2 cuadros, baja a 8 en 2, se sostiene en el 8 y al soltar cae a 0 en 3.
    expect(volume).toEqual({ values: [8, 15, 12, 8, 5, 3, 0], loop: 3, release: 4 });
  });

  test('sin ataque empieza arriba', () => {
    const { volume } = shapeToMacros('melodia', shape({ attack: 0, decay: 3, sustain: 6, release: 0 }));
    expect(volume).toEqual({ values: [15, 12, 9, 6], loop: 3, release: -1 });
  });

  test('sin caída el ataque llega al nivel de sostener', () => {
    const { volume } = shapeToMacros('melodia', shape({ attack: 3, decay: 0, sustain: 9, release: 2 }));
    expect(volume).toEqual({ values: [3, 6, 9, 5, 0], loop: 2, release: 3 });
  });

  test('un golpe sin sostener no lleva cola', () => {
    const { volume } = shapeToMacros('ruido', shape({ attack: 0, decay: 4, sustain: 0, release: 8 }));
    expect(volume).toEqual({ values: [15, 11, 8, 4, 0], loop: 4, release: -1 });
  });

  test('ni caída ni sostener: un cuadro, no silencio', () => {
    const { volume } = shapeToMacros('ruido', shape({ attack: 0, decay: 0, sustain: 0, release: 0 }));
    expect(volume.values).toEqual([15, 0]);
  });

  test('lo más largo cabe en 32 pasos: se acorta la caída', () => {
    const { volume } = shapeToMacros('melodia', shape({ attack: 15, decay: 30, sustain: 5, release: 15 }));
    expect(volume.values.length).toBeLessThanOrEqual(32);
    expect(volume.values.slice(0, 15)).toEqual(Array.from({ length: 15 }, (_, i) => Math.round((15 * (i + 1)) / 15)));
    expect(volume.values[volume.loop]).toBe(5);
    expect(volume.values.length - volume.release).toBe(15);
    expect(volume.values.at(-1)).toBe(0);
  });

  test('triangle volume is on/off', () => {
    const { volume } = shapeToMacros('bajo', shape({ attack: 6, decay: 5, sustain: 0, release: 4 }));
    for (const v of volume.values) expect([0, 15]).toContain(v);
    // Sin ataque: suena desde el primer cuadro, 5 cuadros, y calla.
    expect(volume).toEqual({ values: [15, 15, 15, 15, 15, 0], loop: 5, release: -1 });
    const held = shapeToMacros('bajo', shape({ decay: 0, sustain: 15, release: 3 })).volume;
    expect(held).toEqual({ values: [15, 15, 15, 0], loop: 0, release: 1 });
  });
});

describe('shapeToMacros: arpegio', () => {
  test('major chord arpeggio', () => {
    const { arpeggio } = shapeToMacros('armonia', shape({ chord: 'major', chordSpeed: 2 }));
    expect(arpeggio).toEqual({ values: [0, 0, 4, 4, 7, 7], loop: 0, release: -1 });
  });

  test('todos los acordes', () => {
    const notes = (chord: Shape['chord']) => shapeToMacros('armonia', shape({ chord, chordSpeed: 1 })).arpeggio.values;
    expect(notes('minor')).toEqual([0, 3, 7]);
    expect(notes('sus4')).toEqual([0, 5, 7]);
    expect(notes('seventh')).toEqual([0, 4, 7, 10]);
    expect(notes('fifth')).toEqual([0, 7]);
    expect(notes('octave')).toEqual([0, 12]);
    expect(shapeToMacros('armonia', shape({ chord: 'none' })).arpeggio).toEqual(flat);
  });

  test('fuera de la armonía no hay acorde', () => {
    expect(shapeToMacros('melodia', shape({ chord: 'major' })).arpeggio).toEqual(flat);
    expect(shapeToMacros('bajo', shape({ chord: 'major' })).arpeggio).toEqual(flat);
  });

  test('en ruido el barrido va al arpegio, en pasos del índice', () => {
    const macros = shapeToMacros('ruido', shape({ sweep: -4, sweepFrames: 4, vibratoDepth: 10 }));
    expect(macros.arpeggio).toEqual({ values: [-4, -3, -2, -1, 0], loop: -1, release: -1 });
    // El ruido no tiene desvío fino: el vibrato no hace nada.
    expect(macros.pitch).toEqual(flat);
  });

  test('en ruido el barrido no pasa de 15 pasos', () => {
    const { arpeggio } = shapeToMacros('ruido', shape({ sweep: 24, sweepFrames: 2 }));
    expect(arpeggio.values[0]).toBe(15);
  });
});

describe('shapeToMacros: desvío fino', () => {
  test('barrido de sweep*16 a 0', () => {
    const { pitch } = shapeToMacros('melodia', shape({ sweep: 2, sweepFrames: 4, vibratoDepth: 0 }));
    expect(pitch).toEqual({ values: [32, 24, 16, 8, 0], loop: -1, release: -1 });
  });

  test('vibrato tras unos cuadros firmes, en bucle', () => {
    const { pitch } = shapeToMacros('melodia', shape({ vibratoDelay: 3, vibratoDepth: 8, vibratoSpeed: 4 }));
    expect(pitch).toEqual({ values: [0, 0, 0, 0, 8, 0, -8], loop: 3, release: -1 });
  });

  test('barrido y luego vibrato', () => {
    const { pitch } = shapeToMacros('melodia', shape({ sweep: -1, sweepFrames: 2, vibratoDelay: 1, vibratoDepth: 4, vibratoSpeed: 4 }));
    expect(pitch).toEqual({ values: [-16, -8, 0, 0, 4, 0, -4], loop: 3, release: -1 });
  });

  test('si no caben, gana el barrido y el vibrato se recorta', () => {
    const s = shape({ sweep: 12, sweepFrames: 20, vibratoDelay: 20, vibratoDepth: 6, vibratoSpeed: 8 });
    const { pitch } = shapeToMacros('melodia', s);
    expect(pitch.values.length).toBeLessThanOrEqual(32);
    expect(pitch.values.slice(0, 20)).toEqual(shapeToMacros('melodia', { ...s, vibratoDepth: 0 }).pitch.values.slice(0, 20));
    expect(pitch.loop).toBe(32 - 8);
    // Con un barrido tan largo que no deja un ciclo entero, no hay vibrato.
    const long = shapeToMacros('melodia', { ...s, sweepFrames: 30 }).pitch;
    expect(long.loop).toBe(-1);
    expect(long.values.at(-1)).toBe(0);
  });

  test('el triángulo también tiene barrido y vibrato', () => {
    const { pitch } = shapeToMacros('bajo', shape({ sweep: 1, sweepFrames: 2 }));
    expect(pitch.values).toEqual([16, 8, 0]);
  });
});

describe('shapeToMacros: timbre y sample', () => {
  test('timbre por canal', () => {
    expect(shapeToMacros('melodia', shape({ timbre: 3 })).timbre).toEqual({ values: [3], loop: -1, release: -1 });
    expect(shapeToMacros('ruido', shape({ timbre: 3 })).timbre.values).toEqual([1]);
    expect(shapeToMacros('bajo', shape({ timbre: 2 })).timbre.values).toEqual([0]);
  });

  test('el sample suena tal cual', () => {
    const macros = shapeToMacros('sample', shape({ attack: 5, sweep: 3, sweepFrames: 3, vibratoDepth: 8, timbre: 2 }));
    expect(macros).toEqual({ volume: { values: [15], loop: -1, release: -1 }, arpeggio: flat, pitch: flat, timbre: flat });
  });

  test('las formas extremas dan sonidos válidos', () => {
    const extremes: Partial<Shape>[] = [
      { attack: 15, decay: 30, sustain: 15, release: 15, vibratoDelay: 20, vibratoDepth: 48, vibratoSpeed: 16, sweep: 24, sweepFrames: 30, timbre: 3, chord: 'seventh', chordSpeed: 4 },
      { attack: 15, decay: 30, sustain: 1, release: 15, vibratoDelay: 0, vibratoDepth: 48, vibratoSpeed: 4, sweep: -24, sweepFrames: 1, timbre: 0, chord: 'octave', chordSpeed: 1 },
      { attack: 0, decay: 0, sustain: 0, release: 0, vibratoDelay: 20, vibratoDepth: 1, vibratoSpeed: 16, sweep: 0, sweepFrames: 30, timbre: 1, chord: 'none', chordSpeed: 4 },
      { attack: 1, decay: 1, sustain: 15, release: 1, vibratoDelay: 0, vibratoDepth: 0, vibratoSpeed: 4, sweep: 24, sweepFrames: 0, timbre: 2, chord: 'fifth', chordSpeed: 3 },
    ];
    for (const type of SOUND_TYPES) {
      for (const changes of extremes) {
        const result = parsePack(asPack(type, shape(changes)));
        expect(result.ok ? 'ok' : result.error, `${type} ${JSON.stringify(changes)}`).toBe('ok');
      }
    }
  });
});
