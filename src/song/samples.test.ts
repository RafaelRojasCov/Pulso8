import { createHash } from 'node:crypto';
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

/**
 * SHA-256 y largo de cada sample de Pulso8, fijados antes de mover el codificador a
 * `src/sound/dpcm.ts`. Las canciones guardan copias, pero los paquetes y las pruebas de oro
 * dependen de que estos bytes no cambien nunca.
 */
const PINNED: Record<string, [string, number]> = {
    'bombo': ['f3adeacefa059127eae935e51dafac777aefcb941a6e262652640062d94a2a64', 829],
    'caja': ['16b6e5d6794a429549ee3a33494768e51f7de2ac28b4f851156f63f273178ad1', 829],
    'tom': ['0b470cda9026693b7126a5ac5588054822472c6e97e4c67861a5521859c2a4d6', 1243],
    'bombo-profundo': ['8824a0d6998bfaed51a8f43097801f01e084352b845f2c325c07318b2863bf7e', 2072],
    'bombo-seco': ['8a43b8f09b1f497ff506072f0674e212181b7aaf367680cb37e74a38ad8c1969', 663],
    'tom-grave': ['0bdff853e314a537a15a6b08b4afeac5ccab99dd56b710943e1206a16dfac7e9', 1865],
    'tom-medio': ['9394f73afc8921a39d27e72711949818ecfd0fb5090896377f6d66b7eaf0845f', 1451],
    'tom-agudo': ['5978c9e5653585c85e0fadbc23bde324896069c3d56376d72fe7f11dc559e604', 1161],
    'cencerro': ['ceffc18f8617c94e28283286699336e55782d4a63da89310f6b6dcc2e3c0e2da', 1243],
    'timpani': ['4a206a7b6d8b4e08e3b874aa09a39eb05ea973e38303d5e38b2a1940572560df', 4019],
    'palmas': ['d1321c73d441b6d533e94d14483ed4f11a444c93e2021000b06e7b778a4c4174', 1161],
    'impacto': ['9def1e8a78982c0137a6e90f46b941e1114e99a747bccb6c8c75eb47ff683633', 1658],
};

test('built-in samples are byte-identical', () => {
  const samples = makeSamples();
  expect(Object.keys(samples).sort()).toEqual(Object.keys(PINNED).sort());
  for (const [id, [hash, length]] of Object.entries(PINNED)) {
    const bytes = samples[id]!;
    expect([id, bytes.length]).toEqual([id, length]);
    expect([id, createHash('sha256').update(bytes).digest('hex')]).toEqual([id, hash]);
  }
});
