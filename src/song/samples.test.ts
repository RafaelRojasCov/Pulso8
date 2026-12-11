import { describe, expect, test } from 'vitest';
import { SAMPLES, makeSamples } from './samples';

/** Lo que hace el DPCM del chip (crates/engine/src/dpcm.rs): LSB primero, ±2, entre 0 y 127. */
function decode(bytes: Uint8Array): number[] {
  let level = 0;
  const levels: number[] = [];
  for (const byte of bytes) {
    for (let bit = 0; bit < 8; bit++) {
      const next = (byte >> bit) & 1 ? level + 2 : level - 2;
      if (next >= 0 && next <= 127) level = next;
      levels.push(level);
    }
  }
  return levels;
}

describe('samples', () => {
  test('los tres de siempre y los nuevos, de hasta 4081 bytes', () => {
    expect(Object.keys(SAMPLES).sort()).toEqual([
      'bombo',
      'bombo-profundo',
      'bombo-seco',
      'caja',
      'cencerro',
      'impacto',
      'palmas',
      'timpani',
      'tom',
      'tom-agudo',
      'tom-grave',
      'tom-medio',
    ]);
    for (const bytes of Object.values(SAMPLES)) {
      expect(bytes).toBeInstanceOf(Uint8Array);
      expect(bytes.length).toBeGreaterThan(100);
      expect(bytes.length).toBeLessThanOrEqual(4081);
    }
  });

  test.each(Object.keys(SAMPLES))('%s empieza y acaba en nivel 0', (id) => {
    const levels = decode(SAMPLES[id]!);
    expect(levels.at(-1)!).toBeLessThanOrEqual(2);
    // Sube rápido al centro y recorre una buena parte de la escala.
    expect(Math.max(...levels.slice(0, 64))).toBeGreaterThanOrEqual(40);
    expect(Math.max(...levels) - Math.min(...levels.slice(64, -400))).toBeGreaterThan(30);
    expect(Math.max(...levels)).toBeLessThanOrEqual(126);
  });

  test.each(Object.keys(SAMPLES))('%s se apaga sin cortes al final', (id) => {
    const levels = decode(SAMPLES[id]!);
    const tail = levels.slice(-128);
    expect(tail.reduce((a, b) => a + b, 0) / tail.length).toBeLessThanOrEqual(20);
  });

  test('es determinista', () => {
    const again = makeSamples();
    for (const id of Object.keys(SAMPLES)) expect(again[id]).toEqual(SAMPLES[id]);
  });
});
