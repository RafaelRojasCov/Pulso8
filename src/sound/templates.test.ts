import { describe, expect, test } from 'vitest';
import { parsePack } from '../song/pack';
import { BUILT_IN_PRESETS, DRUM_GROUPS } from '../song/presets';
import { shapeToMacros } from './shape';
import { TEMPLATES, templatesFor } from './templates';
import { DEFAULT_SHAPE, SHAPE_KNOBS, SOUND_TYPES, TYPE_CATEGORIES, TYPE_KIND, shapeRange, type Shape } from './types';

const fold = (name: string) => name.toLocaleLowerCase('es');

describe('plantillas', () => {
  test('de 5 a 7 por tipo, ninguna de sample', () => {
    for (const type of SOUND_TYPES) {
      const count = templatesFor(type).length;
      if (type === 'sample') expect(count).toBe(0);
      else expect(count, type).toBeGreaterThanOrEqual(5);
      expect(count, type).toBeLessThanOrEqual(7);
      for (const t of templatesFor(type)) expect(t.type).toBe(type);
    }
    expect(TEMPLATES.length).toBe(SOUND_TYPES.reduce((n, type) => n + templatesFor(type).length, 0));
  });

  test('ids y nombres únicos, cortos y que no son de Pulso8', () => {
    const builtIn = new Set(BUILT_IN_PRESETS.map((p) => fold(p.instrument.name)));
    expect(new Set(TEMPLATES.map((t) => t.id)).size).toBe(TEMPLATES.length);
    expect(new Set(TEMPLATES.map((t) => fold(t.name))).size).toBe(TEMPLATES.length);
    for (const t of TEMPLATES) {
      expect(builtIn.has(fold(t.name)), t.name).toBe(false);
      expect(t.name.length, t.name).toBeLessThanOrEqual(16);
      expect(t.id).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    }
  });

  test('categoría, apartado, altura y perillas en su sitio', () => {
    for (const t of TEMPLATES) {
      expect(TYPE_CATEGORIES[t.type], t.name).toContain(t.category);
      if (t.group !== undefined) {
        expect(t.category, t.name).toBe('bateria');
        expect(DRUM_GROUPS, t.name).toContain(t.group);
      }
      const kind = TYPE_KIND[t.type];
      if (kind === 'noise') {
        expect(t.pitch, t.name).toBeGreaterThanOrEqual(0);
        expect(t.pitch, t.name).toBeLessThanOrEqual(15);
      } else {
        expect(t.pitch, t.name).toBeGreaterThanOrEqual(24);
        expect(t.pitch, t.name).toBeLessThanOrEqual(96);
      }
      for (const key of Object.keys(t.shape) as (keyof Shape)[]) {
        if (key === 'chord') continue;
        const range = shapeRange(t.type, key);
        expect(t.shape[key], `${t.name}.${key}`).toBeGreaterThanOrEqual(range.min);
        expect(t.shape[key], `${t.name}.${key}`).toBeLessThanOrEqual(range.max);
      }
      // Solo usa perillas que se ven en su tipo: lo demás queda como en la forma por omisión.
      for (const key of Object.keys(t.shape) as (keyof Shape)[]) {
        if (!SHAPE_KNOBS[t.type].includes(key)) expect(t.shape[key], `${t.name}.${key}`).toBe(DEFAULT_SHAPE[key]);
      }
      if (t.type === 'armonia') expect(t.shape.chord, t.name).not.toBe('none');
    }
  });

  test('every template is a valid pack sound', () => {
    for (const t of TEMPLATES) {
      const instrument = { id: t.id, name: t.name, kind: TYPE_KIND[t.type], ...shapeToMacros(t.type, t.shape) };
      const sound = { category: t.category, ...(t.group ? { group: t.group } : {}), instrument, pitch: t.pitch };
      const text = JSON.stringify({ format: 'pulso8pack', formatVersion: 1, id: 'plantillas', name: 'Plantillas', version: '1', author: 'Pulso8', sounds: [sound] });
      const result = parsePack(text);
      expect(result.ok ? 'ok' : result.error, t.name).toBe('ok');
    }
  });

  test('suenan: ninguna plantilla es muda', () => {
    for (const t of TEMPLATES) {
      expect(Math.max(...shapeToMacros(t.type, t.shape).volume.values), t.name).toBeGreaterThan(0);
    }
  });
});
