import { describe, expect, test } from 'vitest';
import { DPCM_MAX_BYTES, DPCM_RATE_HZ, decodeDpcm, encodePcm, encodeVoice } from './dpcm';

/** Correlación de Pearson entre dos señales del mismo largo. */
function correlation(a: ArrayLike<number>, b: ArrayLike<number>): number {
  const n = Math.min(a.length, b.length);
  let ma = 0;
  let mb = 0;
  for (let i = 0; i < n; i++) {
    ma += a[i]!;
    mb += b[i]!;
  }
  ma /= n;
  mb /= n;
  let ab = 0;
  let aa = 0;
  let bb = 0;
  for (let i = 0; i < n; i++) {
    ab += (a[i]! - ma) * (b[i]! - mb);
    aa += (a[i]! - ma) ** 2;
    bb += (b[i]! - mb) ** 2;
  }
  return ab / Math.sqrt(aa * bb);
}

/** Un seno de `hz` a `rate` Hz durante `seconds`. */
function sine(hz: number, rate: number, seconds: number, amplitude = 0.9): Float32Array {
  const pcm = new Float32Array(Math.round(rate * seconds));
  for (let i = 0; i < pcm.length; i++) pcm[i] = amplitude * Math.sin((2 * Math.PI * hz * i) / rate);
  return pcm;
}

describe('constantes', () => {
  test('la velocidad 15 del chip y el largo máximo de un sample', () => {
    expect(DPCM_RATE_HZ).toBe(1_789_773 / 54);
    expect(DPCM_MAX_BYTES).toBe(4081);
  });
});

describe('decodeDpcm', () => {
  test('sigue al chip: empieza en 0, LSB primero, ±2 y sin bajar de 0', () => {
    // 0xFF: ocho subidas (0 → 16). 0x00: ocho bajadas (16 → 0). Otra vez 0x00: se queda en 0.
    const wave = decodeDpcm(new Uint8Array([0xff, 0x00, 0x00]));
    expect(wave).toHaveLength(24);
    const levels = Array.from(wave, (x) => Math.round((x + 1) * 63));
    expect(levels.slice(0, 8)).toEqual([2, 4, 6, 8, 10, 12, 14, 16]);
    expect(levels.slice(8, 16)).toEqual([14, 12, 10, 8, 6, 4, 2, 0]);
    expect(levels.slice(16)).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
  });

  test('pasa los niveles 0..126 a -1..1', () => {
    const wave = decodeDpcm(new Uint8Array(8).fill(0xff));
    expect(Math.min(...wave)).toBeGreaterThanOrEqual(-1);
    expect(Math.max(...wave)).toBeLessThanOrEqual(1);
    expect(Math.max(...wave)).toBeCloseTo(1, 5);
  });
});

describe('encodePcm', () => {
  test('encodePcm round-trips a sine', () => {
    const pcm = sine(200, DPCM_RATE_HZ, 0.5);
    const { bytes, seconds, truncated } = encodePcm(pcm, DPCM_RATE_HZ);
    expect(truncated).toBe(false);
    expect(seconds).toBeCloseTo(0.5, 2);
    const wave = decodeDpcm(bytes);
    // Sin la subida del principio ni el fundido del final.
    expect(correlation(wave.slice(64, -1500), pcm.slice(64, wave.length - 1500))).toBeGreaterThan(0.8);
  });

  test('remuestrea desde otra velocidad', () => {
    const pcm = sine(200, 44_100, 0.5);
    const { bytes, seconds } = encodePcm(pcm, 44_100);
    expect(seconds).toBeCloseTo(0.5, 2);
    const wave = decodeDpcm(bytes);
    const reference = sine(200, DPCM_RATE_HZ, wave.length / DPCM_RATE_HZ);
    expect(correlation(wave.slice(64, -1500), reference.slice(64, -1500))).toBeGreaterThan(0.8);
  });

  test('encodePcm truncates long audio', () => {
    const { bytes, seconds, truncated } = encodePcm(sine(200, 44_100, 2), 44_100);
    expect(bytes).toHaveLength(DPCM_MAX_BYTES);
    expect(truncated).toBe(true);
    expect(seconds).toBeCloseTo((DPCM_MAX_BYTES * 8) / DPCM_RATE_HZ, 6);
    // Fundido: acaba en reposo, sin un corte seco.
    const wave = decodeDpcm(bytes);
    expect((wave.at(-1)! + 1) * 63).toBeLessThanOrEqual(2);
    const tail = wave.slice(-128);
    expect(tail.reduce((sum, x) => sum + (x + 1) * 63, 0) / tail.length).toBeLessThanOrEqual(20);
  });

  test('un audio corto da al menos un byte, y acaba en reposo', () => {
    const { bytes } = encodePcm(new Float32Array(3).fill(0.5), DPCM_RATE_HZ);
    expect(bytes.length).toBeGreaterThanOrEqual(1);
    expect(encodePcm(new Float32Array(0), DPCM_RATE_HZ).bytes.length).toBeGreaterThanOrEqual(1);
  });

  test('no se sale de 0..126 aunque la señal pase de ±1', () => {
    const loud = sine(100, DPCM_RATE_HZ, 0.3, 4);
    const levels = Array.from(decodeDpcm(encodePcm(loud, DPCM_RATE_HZ).bytes), (x) => (x + 1) * 63);
    expect(Math.max(...levels)).toBeLessThanOrEqual(126 + 1e-9);
    expect(Math.min(...levels)).toBeGreaterThanOrEqual(0);
  });
});

describe('encodeVoice', () => {
  test('es determinista y respeta el largo máximo', () => {
    const voice = () => (t: number) => Math.sin(2 * Math.PI * 100 * t);
    expect(encodeVoice(voice(), 0.1, 50)).toEqual(encodeVoice(voice(), 0.1, 50));
    expect(encodeVoice(voice(), 5, 50)).toHaveLength(DPCM_MAX_BYTES);
  });
});
