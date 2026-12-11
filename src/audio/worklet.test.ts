import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { describe, expect, test } from 'vitest';
import { compilePattern } from '../song/compile';
import { createNote, createSong } from '../song/factory';

const source = readFileSync(new URL('../../public/pulso8-worklet.js', import.meta.url), 'utf8');
const wasm = readFileSync(new URL('../../public/pulso8.wasm', import.meta.url));

interface Message {
  type: string;
  [key: string]: unknown;
}
interface Processor {
  port: { onmessage: (event: { data: unknown }) => void; posted: Message[] };
  process(inputs: unknown[], outputs: Float32Array[][]): boolean;
}

/** Ejecuta el worklet con un AudioWorkletGlobalScope falso. */
function loadProcessor(sampleRate: number): Processor {
  let Registered: (new () => Processor) | undefined;
  class AudioWorkletProcessor {
    port = {
      posted: [] as Message[],
      onmessage: (_event: { data: unknown }) => {},
      postMessage(message: Message) {
        this.posted.push(message);
      },
    };
  }
  vm.runInNewContext(source, {
    AudioWorkletProcessor,
    sampleRate,
    WebAssembly,
    Int32Array,
    Float32Array,
    String,
    registerProcessor: (_name: string, ctor: new () => Processor) => (Registered = ctor),
  });
  return new Registered!();
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 10));

describe('pulso8-worklet.js', () => {
  test('toca una canción, publica fotogramas ~60 por segundo y no revienta con bloques raros', async () => {
    const p = loadProcessor(48000);
    p.port.onmessage({ data: { type: 'init', bytes: wasm } });
    await tick();
    expect(p.port.posted.map((m) => m.type)).toEqual(['ready']);

    const song = createSong();
    song.patterns[0]!.notes.push(
      createNote({ trackId: song.tracks[0]!.id, start: 0, length: 96, pitch: 72 }),
    );
    const { words } = compilePattern(song, song.patterns[0]!.id);
    p.port.onmessage({ data: { type: 'load', words } });
    p.port.onmessage({ data: { type: 'play', tick: 0 } });

    let peak = 0;
    let rendered = 0;
    for (const size of [128, 128, 480, 1, 128, 2000, 128]) {
      const out = [new Float32Array(size), new Float32Array(size)];
      expect(p.process([], [out])).toBe(true);
      peak = Math.max(peak, ...out[0]!.map(Math.abs));
      expect(out[1]).toEqual(out[0]);
      rendered += size;
    }
    // Y con salida mono.
    expect(p.process([], [[new Float32Array(128)]])).toBe(true);
    expect(peak).toBeGreaterThan(0.01);

    const frames = p.port.posted.filter((m) => m.type === 'frame');
    expect(frames.length).toBeGreaterThanOrEqual(Math.floor(rendered / 800) - 1);
    expect(frames.length).toBeLessThanOrEqual(Math.ceil(rendered / 800) + 1);
    const last = frames.at(-1)!;
    expect((last.scopes as Float32Array).length).toBe(5 * 256);
    expect(last.playing).toBe(true);
    expect(last.tick as number).toBeGreaterThan(0);
    expect(p.port.posted.some((m) => m.type === 'error')).toBe(false);
  });

  test('una canción inválida avisa; un fallo interno da silencio y un único error', async () => {
    const p = loadProcessor(44100);
    p.port.onmessage({ data: { type: 'init', bytes: wasm } });
    await tick();
    p.port.onmessage({ data: { type: 'load', words: new Int32Array([1, 2, 3]) } });
    expect(p.port.posted.at(-1)).toMatchObject({ type: 'error', kind: 'song' });

    // Salida inutilizable: process no debe lanzar.
    const channel = { length: 128 };
    Object.defineProperty(channel, 0, {
      set() {
        throw new Error('boom');
      },
    });
    const broken = [channel] as unknown as Float32Array[];
    for (let i = 0; i < 3; i++) expect(p.process([], [broken])).toBe(true);
    const errors = p.port.posted.filter((m) => m.type === 'error' && m.kind === 'engine');
    expect(errors).toHaveLength(1);
    const out = [new Float32Array(128).fill(1)];
    expect(p.process([], [out])).toBe(true);
    expect(out[0]!.every((s) => s === 1)).toBe(true); // ya no escribe
  });

  test('con una frecuencia que el motor no admite, avisa en vez de sonar a otra velocidad', async () => {
    for (const rate of [22050, 384000]) {
      const p = loadProcessor(rate);
      p.port.onmessage({ data: { type: 'init', bytes: wasm } });
      await tick();
      expect(p.port.posted.map((m) => m.type)).toEqual(['error']);
      expect(p.port.posted[0]).toMatchObject({ kind: 'engine' });
    }
  });
});
