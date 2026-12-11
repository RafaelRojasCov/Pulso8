import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

interface Exports {
  memory: WebAssembly.Memory;
  pulso8_init(sampleRate: number): void;
  pulso8_block_frames(): number;
  pulso8_render(): void;
  pulso8_left_ptr(): number;
  pulso8_right_ptr(): number;
}

async function load(): Promise<Exports> {
  const bytes = readFileSync(new URL('../../public/pulso8.wasm', import.meta.url));
  const { instance } = await WebAssembly.instantiate(bytes, {});
  return instance.exports as unknown as Exports;
}

describe('public/pulso8.wasm', () => {
  test.each([44100, 48000])('produce muestras que no son silencio a %i Hz', async (rate) => {
    const x = await load();
    x.pulso8_init(rate);
    const frames = x.pulso8_block_frames();
    let peak = 0;
    for (let block = 0; block < 100; block++) {
      x.pulso8_render();
      const left = new Float32Array(x.memory.buffer, x.pulso8_left_ptr(), frames);
      const right = new Float32Array(x.memory.buffer, x.pulso8_right_ptr(), frames);
      for (let i = 0; i < frames; i++) {
        expect(Number.isFinite(left[i])).toBe(true);
        expect(right[i]).toBe(left[i]);
        peak = Math.max(peak, Math.abs(left[i]));
      }
    }
    expect(frames).toBe(128);
    expect(peak).toBeGreaterThan(0.1);
    expect(peak).toBeLessThanOrEqual(1);
  });
});
