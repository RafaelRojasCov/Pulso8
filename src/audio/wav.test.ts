import { describe, expect, test } from 'vitest';
import { encodeWav } from './wav';

function ramp(n: number, scale = 0.5): Float32Array {
  return Float32Array.from({ length: n }, (_, i) => Math.sin(i / 7) * scale);
}
const view = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
const tag = (bytes: Uint8Array, at: number) => String.fromCharCode(...bytes.subarray(at, at + 4));

/** Los trozos del archivo, por nombre. */
function chunks(bytes: Uint8Array): Record<string, { at: number; size: number }> {
  const v = view(bytes);
  const found: Record<string, { at: number; size: number }> = {};
  for (let at = 12; at < bytes.length; ) {
    const size = v.getUint32(at + 4, true);
    found[tag(bytes, at)] = { at: at + 8, size };
    at += 8 + size + (size % 2);
  }
  return found;
}

describe('encodeWav', () => {
  const left = ramp(1000);
  const right = ramp(1000, 0.25);
  const bytes = encodeWav({ left, right, sampleRate: 48000, loop: true });
  const v = view(bytes);

  test('RIFF/WAVE, PCM de 16 bits, estéreo, con la frecuencia pedida', () => {
    expect(tag(bytes, 0)).toBe('RIFF');
    expect(tag(bytes, 8)).toBe('WAVE');
    expect(v.getUint32(4, true)).toBe(bytes.length - 8);
    const fmt = chunks(bytes)['fmt '];
    expect(fmt).toEqual({ at: 20, size: 16 });
    expect(v.getUint16(fmt!.at, true)).toBe(1);
    expect(v.getUint16(fmt!.at + 2, true)).toBe(2);
    expect(v.getUint32(fmt!.at + 4, true)).toBe(48000);
    expect(v.getUint32(fmt!.at + 8, true)).toBe(48000 * 4);
    expect(v.getUint16(fmt!.at + 12, true)).toBe(4);
    expect(v.getUint16(fmt!.at + 14, true)).toBe(16);
  });

  test('las muestras van entrelazadas, izquierda y derecha, en little-endian', () => {
    const { data } = chunks(bytes);
    expect(data!.size).toBe(1000 * 4);
    for (const i of [0, 1, 500, 999]) {
      expect(v.getInt16(data!.at + i * 4, true)).toBe(Math.round(left[i]! * 32767));
      expect(v.getInt16(data!.at + i * 4 + 2, true)).toBe(Math.round(right[i]! * 32767));
    }
  });

  test('smpl: un loop hacia delante, infinito, de 0 a N−1, nota 60', () => {
    const { smpl } = chunks(bytes);
    expect(smpl!.size).toBe(36 + 24);
    const at = smpl!.at;
    expect(v.getUint32(at + 8, true)).toBe(Math.round(1e9 / 48000));
    expect(v.getUint32(at + 12, true)).toBe(60);
    expect(v.getUint32(at + 28, true)).toBe(1);
    expect(v.getUint32(at + 32, true)).toBe(0);
    const loop = at + 36;
    expect(v.getUint32(loop + 4, true)).toBe(0);
    expect(v.getUint32(loop + 8, true)).toBe(0);
    expect(v.getUint32(loop + 12, true)).toBe(999);
    expect(v.getUint32(loop + 20, true)).toBe(0);
  });

  test('sin loop no lleva smpl', () => {
    const plain = encodeWav({ left, right, sampleRate: 44100, loop: false });
    expect(Object.keys(chunks(plain))).toEqual(['fmt ', 'data']);
    expect(view(plain).getUint32(4, true)).toBe(plain.length - 8);
  });

  test('si el pico pasa de 1, baja todo el archivo lo justo para no recortar', () => {
    const loud = Float32Array.from([0, 2, -4, 1]);
    const quiet = Float32Array.from([1, -1, 0.5, 0]);
    const out = encodeWav({ left: loud, right: quiet, sampleRate: 44100, loop: false });
    const { data } = chunks(out);
    const sample = (i: number) => view(out).getInt16(data!.at + i * 2, true);
    expect(sample(2 * 2)).toBe(-32767); // el pico (-4) queda justo en el tope
    expect(sample(1 * 2)).toBe(Math.round(0.5 * 32767)); // 2 / 4
    expect(sample(0 * 2 + 1)).toBe(Math.round(0.25 * 32767)); // la otra pista baja igual
  });

  test('si el pico no pasa de 1, el nivel no cambia', () => {
    const edge = Float32Array.from([1, -1, 0.3]);
    const out = encodeWav({ left: edge, right: edge, sampleRate: 44100, loop: false });
    const { data } = chunks(out);
    expect(view(out).getInt16(data!.at, true)).toBe(32767);
    expect(view(out).getInt16(data!.at + 4, true)).toBe(-32767);
    expect(view(out).getInt16(data!.at + 8, true)).toBe(Math.round(0.3 * 32767));
  });

  test('rechaza canales de distinto largo y archivos vacíos', () => {
    expect(() => encodeWav({ left: ramp(3), right: ramp(4), sampleRate: 44100, loop: true })).toThrow();
    expect(() => encodeWav({ left: ramp(0), right: ramp(0), sampleRate: 44100, loop: true })).toThrow();
  });
});
