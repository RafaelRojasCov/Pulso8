import { describe, expect, test } from 'vitest';
import { parsePack } from '../song/pack';
import { randomShape } from './randomize';
import { shapeToMacros } from './shape';
import { DEFAULT_SHAPE, SHAPE_KNOBS, SOUND_TYPES, TYPE_CATEGORIES, TYPE_KIND, shapeRange, type Shape, type SoundType } from './types';

const SEEDS = Array.from({ length: 200 }, (_, i) => i * 7919 + 1);

function validate(type: SoundType, shape: Shape): string {
  const kind = TYPE_KIND[type];
  const instrument = { id: 'azar', name: 'Azar', kind, ...shapeToMacros(type, shape), ...(kind === 'dpcm' ? { sampleId: 'golpe' } : {}) };
  const text = JSON.stringify({
    format: 'pulso8pack',
    formatVersion: 1,
    id: 'azar',
    name: 'Azar',
    version: '1',
    author: 'Pulso8',
    sounds: [{ category: TYPE_CATEGORIES[type][0], instrument, pitch: kind === 'pulse' || kind === 'triangle' ? 60 : 8 }],
    ...(kind === 'dpcm' ? { samples: { golpe: 'VVVV' } } : {}),
  });
  const result = parsePack(text);
  return result.ok ? 'ok' : result.error;
}

describe('al azar', () => {
  test('random is deterministic', () => {
    for (const type of SOUND_TYPES) {
      expect(randomShape(type, 42)).toEqual(randomShape(type, 42));
    }
    const melodies = new Set(SEEDS.map((seed) => JSON.stringify(randomShape('melodia', seed))));
    expect(melodies.size).toBeGreaterThan(150);
  });

  test('random shapes stay valid', () => {
    for (const type of SOUND_TYPES) {
      for (const seed of SEEDS) {
        const shape = randomShape(type, seed);
        expect(validate(type, shape), `${type} ${seed}`).toBe('ok');
        for (const key of Object.keys(shape) as (keyof Shape)[]) {
          if (key === 'chord') continue;
          const range = shapeRange(type, key);
          expect(Number.isInteger(shape[key]), `${type} ${seed} ${key}`).toBe(true);
          expect(shape[key], `${type} ${seed} ${key}`).toBeGreaterThanOrEqual(range.min);
          expect(shape[key], `${type} ${seed} ${key}`).toBeLessThanOrEqual(range.max);
        }
      }
    }
  });

  test('cualquier número sirve de semilla', () => {
    for (const seed of [0, -1, 1.5, 2 ** 40, Number.NaN]) expect(validate('melodia', randomShape('melodia', seed))).toBe('ok');
  });

  test('suena útil: se oye, no es eterno y cada tipo tiene su carácter', () => {
    for (const type of SOUND_TYPES) {
      for (const seed of SEEDS) {
        const shape = randomShape(type, seed);
        const { volume } = shapeToMacros(type, shape);
        // Se oye con fuerza en algún momento.
        expect(Math.max(...volume.values), `${type} ${seed}`).toBeGreaterThanOrEqual(8);
        if (type === 'armonia') expect(shape.chord).not.toBe('none');
        // Las perillas que no se ven en el tipo no cambian: lo que se oye es lo que se ve.
        for (const key of Object.keys(shape) as (keyof Shape)[]) {
          if (!SHAPE_KNOBS[type].includes(key)) expect(shape[key], `${type} ${seed} ${key}`).toBe(DEFAULT_SHAPE[key]);
        }
        if (type === 'melodia' || type === 'armonia') {
          // Afinado: el barrido es un adorno de pocos semitonos, no una sirena.
          expect(Math.abs(shape.sweep), `${type} ${seed}`).toBeLessThanOrEqual(3);
          expect(shape.vibratoDepth, `${type} ${seed}`).toBeLessThanOrEqual(10);
        }
      }
    }
  });
});
