import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { compilePattern } from '../song/compile';
import { createNote, createSong } from '../song/factory';
import type { Song } from '../song/types';
import { createEngine } from './wasm';

const wasm = readFileSync(new URL('../../public/pulso8.wasm', import.meta.url));

function oneNote(): Int32Array {
  const song = createSong();
  song.patterns[0]!.notes.push(
    createNote({ trackId: song.tracks[0]!.id, start: 0, length: 96, pitch: 72 }),
  );
  return compilePattern(song, song.patterns[0]!.id).words;
}

/** Notas en todas las pistas con sonido sintetizado (los samples llegan en la tarea 8). */
function busySong(bars: number): Song {
  const song = createSong();
  song.patterns[0]!.bars = bars;
  const ticks = bars * 4 * 96;
  const kitRows = [0, 1];
  song.tracks.forEach((track, t) => {
    for (let start = 0, i = 0; start < ticks; start += 24, i++) {
      song.patterns[0]!.notes.push(
        createNote({
          trackId: track.id,
          start,
          length: 24,
          pitch: track.kit ? kitRows[i % 2]! : 48 + t * 3 + (i % 12),
        }),
      );
    }
  });
  return song;
}

const peak = (samples: Float32Array) => samples.reduce((p, s) => Math.max(p, Math.abs(s)), 0);

describe('motor sin conexión', () => {
  test('una canción de una nota suena', async () => {
    const engine = await createEngine(48000, wasm);
    engine.load(oneNote());
    engine.play();
    const { left, right } = engine.render(48000);
    expect(left.length).toBe(48000);
    expect(left.every(Number.isFinite)).toBe(true);
    expect(peak(left)).toBeGreaterThan(0.01);
    expect(peak(left)).toBeLessThanOrEqual(1);
    expect(right).toEqual(left);
  });

  test('sin play no suena nada', async () => {
    const engine = await createEngine(48000, wasm);
    engine.load(oneNote());
    expect(peak(engine.render(4800).left)).toBe(0);
  });

  test('dos motores dan muestras idénticas y son independientes', async () => {
    const a = await createEngine(48000, wasm);
    const b = await createEngine(48000, wasm);
    a.load(oneNote());
    b.load(oneNote());
    a.play();
    const first = a.render(20000).left;
    b.play();
    expect(b.render(20000).left).toEqual(first);
  });

  test('el resultado no depende de cómo se parta el render', async () => {
    const whole = await createEngine(48000, wasm);
    const parts = await createEngine(48000, wasm);
    const song = busySong(1);
    const words = compilePattern(song, song.patterns[0]!.id).words;
    whole.load(words);
    parts.load(words);
    whole.play();
    parts.play();
    const expected = whole.render(5000).left;
    const got = new Float32Array(5000);
    let at = 0;
    for (const size of [0, 1, 127, 128, 1023, 1024, 1025, 1000, 672]) {
      got.set(parts.render(size).left, at);
      at += size;
    }
    expect(at).toBe(5000);
    expect(got).toEqual(expected);
  });

  test('render acepta cualquier largo y devuelve arreglos nuevos', async () => {
    const engine = await createEngine(48000, wasm);
    engine.load(oneNote());
    engine.play();
    expect(engine.render(0).left.length).toBe(0);
    expect(engine.render(-5).left.length).toBe(0);
    expect(engine.render(3.9).left.length).toBe(3);
    const a = engine.render(3000);
    const b = engine.render(3000);
    expect(a.left.length).toBe(3000);
    expect(a.left.buffer).not.toBe(b.left.buffer);
    expect(a.left.buffer).not.toBe(a.right.buffer);
  });

  test('una canción inválida lanza y no rompe la anterior', async () => {
    const engine = await createEngine(48000, wasm);
    expect(() => engine.load(new Int32Array([1, 2, 3]))).toThrow(Error);
    expect(() => engine.load(new Int32Array(0))).toThrow(Error);
    expect(() => engine.load(new Int32Array(100_000))).toThrow(Error);
    engine.load(oneNote());
    engine.play();
    expect(() => engine.load(new Int32Array([1, 2, 3]))).toThrow(Error);
    expect(peak(engine.render(24000).left)).toBeGreaterThan(0.01);
  });

  test('stop calla', async () => {
    const engine = await createEngine(48000, wasm);
    engine.load(oneNote());
    engine.play();
    const playing = peak(engine.render(2000).left);
    engine.stop();
    engine.render(4000); // la cola de los filtros de salida
    expect(peak(engine.render(4000).left)).toBeLessThan(playing / 10);
  });

  test('compilePattern con notas en todas las pistas suena', async () => {
    const song = busySong(1);
    const engine = await createEngine(48000, wasm);
    engine.load(compilePattern(song, song.patterns[0]!.id).words);
    engine.play();
    expect(peak(engine.render(48000).left)).toBeGreaterThan(0.05);
  });

  test.each([44100, 48000])('funciona a %i Hz', async (rate) => {
    const engine = await createEngine(rate, wasm);
    expect(engine.sampleRate).toBe(rate);
    const song = busySong(1);
    engine.load(compilePattern(song, song.patterns[0]!.id).words);
    engine.play();
    const { left } = engine.render(rate * 2);
    expect(left.every(Number.isFinite)).toBe(true);
    expect(peak(left)).toBeGreaterThan(0.05);
    expect(peak(left)).toBeLessThanOrEqual(1);
  });

  test('60 s de cinco pistas ocupadas a 48 kHz se renderizan en menos de 15 s', async () => {
    const song = busySong(16);
    const engine = await createEngine(48000, wasm);
    engine.load(compilePattern(song, song.patterns[0]!.id).words);
    engine.play();
    const started = performance.now();
    let sound = 0;
    for (let done = 0; done < 60 * 48000; done += 48000) {
      sound = Math.max(sound, peak(engine.render(48000).left));
    }
    const elapsed = performance.now() - started;
    expect(sound).toBeGreaterThan(0.05);
    expect(elapsed).toBeLessThan(15000);
  }, 30000);
});
