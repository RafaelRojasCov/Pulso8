import { describe, expect, test } from 'vitest';
import { CATEGORIES } from '../song/presets';
import { DEFAULT_SHAPE, SHAPE_KNOBS, SHAPE_RANGES, SOUND_TYPES, TYPE_CATEGORIES, TYPE_KIND, shapeRange, typeOf } from './types';

describe('tipos de sonido', () => {
  test('cinco tipos, cada uno con su canal', () => {
    expect(SOUND_TYPES).toEqual(['melodia', 'armonia', 'bajo', 'ruido', 'sample']);
    expect(TYPE_KIND).toEqual({ melodia: 'pulse', armonia: 'pulse', bajo: 'triangle', ruido: 'noise', sample: 'dpcm' });
  });

  test('categorías de la sección 7.5, la primera por omisión', () => {
    expect(TYPE_CATEGORIES).toEqual({
      melodia: ['melodias', 'efectos'],
      armonia: ['arpegios'],
      bajo: ['bajos'],
      ruido: ['bateria', 'efectos'],
      sample: ['bateria', 'efectos'],
    });
    for (const type of SOUND_TYPES) for (const c of TYPE_CATEGORIES[type]) expect(CATEGORIES).toContain(c);
  });

  test('typeOf', () => {
    expect(typeOf('pulse', 'arpegios')).toBe('armonia');
    expect(typeOf('pulse', 'efectos')).toBe('melodia');
    expect(typeOf('pulse', 'melodias')).toBe('melodia');
    // Un pulso grave que vino de la categoría de bajos sigue siendo un pulso: melodía.
    expect(typeOf('pulse', 'bajos')).toBe('melodia');
    expect(typeOf('triangle', 'bajos')).toBe('bajo');
    expect(typeOf('triangle', 'melodias')).toBe('bajo');
    expect(typeOf('noise', 'efectos')).toBe('ruido');
    expect(typeOf('dpcm', 'bateria')).toBe('sample');
    for (const type of SOUND_TYPES) expect(typeOf(TYPE_KIND[type], TYPE_CATEGORIES[type][0]!)).toBe(type);
  });

  test('la forma por omisión está dentro de los rangos', () => {
    for (const [key, range] of Object.entries(SHAPE_RANGES)) {
      const value = DEFAULT_SHAPE[key as keyof typeof SHAPE_RANGES];
      expect(value, key).toBeGreaterThanOrEqual(range.min);
      expect(value, key).toBeLessThanOrEqual(range.max);
    }
  });

  test('perillas por tipo', () => {
    expect(SHAPE_KNOBS.sample).toEqual([]);
    expect(SHAPE_KNOBS.armonia).toContain('chord');
    expect(SHAPE_KNOBS.melodia).not.toContain('chord');
    // El triángulo no tiene timbre ni ataque (solo suena o calla); el ruido no tiene vibrato.
    expect(SHAPE_KNOBS.bajo).not.toContain('timbre');
    expect(SHAPE_KNOBS.bajo).not.toContain('attack');
    expect(SHAPE_KNOBS.ruido).not.toContain('vibratoDepth');
  });

  test('shapeRange ajusta el rango al canal', () => {
    expect(shapeRange('melodia', 'timbre')).toEqual({ min: 0, max: 3, step: 1 });
    expect(shapeRange('ruido', 'timbre')).toEqual({ min: 0, max: 1, step: 1 });
    expect(shapeRange('bajo', 'timbre')).toEqual({ min: 0, max: 0, step: 1 });
    expect(shapeRange('ruido', 'sweep')).toEqual({ min: -15, max: 15, step: 1 });
    expect(shapeRange('melodia', 'sweep')).toEqual(SHAPE_RANGES.sweep);
  });
});
