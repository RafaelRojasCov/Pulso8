import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { compilePattern } from '../song/compile';
import { demoSong } from '../song/demo';
import { createNote, createSong } from '../song/factory';
import { type Song, patternTicks } from '../song/types';
import { renderLoop } from './renderLoop';
import { createEngine } from './wasm';

const wasm = readFileSync(new URL('../../public/pulso8.wasm', import.meta.url));
const RATES = [44100, 48000];

const lapLength = (ticks: number, bpm: number, rate: number) => Math.round(((ticks * 60) / (bpm * 96)) * rate);

async function render(song: Song, rate: number) {
  const pattern = song.patterns[0]!;
  const ticks = patternTicks(pattern, song.beatsPerBar);
  const { words } = compilePattern(song, pattern.id, { loop: true });
  const engine = await createEngine(rate, wasm);
  return { ticks, words, engine, out: renderLoop(engine, words, ticks, song.bpm, rate) };
}

/** Un compás de 4/4 con una nota en la pista de `kind` (0 pulso, 2 triángulo, 3 ruido). */
function barWith(trackIndex: number, pitch: number, length: number, bpm = 120): Song {
  const song = createSong();
  song.bpm = bpm;
  song.patterns[0]!.bars = 1;
  song.patterns[0]!.notes.push(createNote({ trackId: song.tracks[trackIndex]!.id, start: 0, length, pitch }));
  return song;
}

const maxStep = (x: Float32Array) => x.reduce((m, v, i) => (i === 0 ? m : Math.max(m, Math.abs(v - x[i - 1]!))), 0);
const peak = (x: Float32Array) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);

describe('largo del loop', () => {
  test('un compás a 120 bpm y 48 kHz mide 96000 muestras', async () => {
    const { out } = await render(barWith(0, 72, 96), 48000);
    expect(out.left.length).toBe(96000);
    expect(out.right.length).toBe(96000);
  });

  test('a 44,1 kHz mide 88200', async () => {
    const { out } = await render(barWith(0, 72, 96), 44100);
    expect(out.left.length).toBe(88200);
  });

  test('con un tempo que no da muestras enteras, se redondea', async () => {
    // 384 ticks a 137 bpm = 1,75182 s: 77255,47 muestras a 44,1 kHz.
    const { out, ticks } = await render(barWith(0, 72, 96, 137), 44100);
    expect(ticks).toBe(384);
    expect(out.left.length).toBe(lapLength(384, 137, 44100));
    expect(out.left.length).toBe(77255);
  });
});

describe('costura del loop', () => {
  const cases: Array<[string, () => Song]> = [
    ['Bosque', demoSong],
    ['triángulo sostenido a todo lo largo', () => barWith(1, 48, 384)],
    ['triángulo sostenido a un tempo fraccionario', () => barWith(1, 52, 384, 137)],
    ['pulso sostenido', () => barWith(0, 69, 384, 173)],
    ['ruido', () => barWith(3, 0, 96)],
  ];

  describe.each(cases)('%s', (_name, make) => {
    test.each(RATES)('a %i Hz, el salto de la última a la primera muestra no supera el mayor salto interno', async (rate) => {
      const { out } = await render(make(), rate);
      for (const channel of [out.left, out.right]) {
        expect(peak(channel)).toBeGreaterThan(0.01);
        const seam = Math.abs(channel[0]! - channel[channel.length - 1]!);
        expect(seam).toBeLessThanOrEqual(maxStep(channel));
      }
    });
  });

  /** Bosque a su tempo, y a 137 bpm, donde una vuelta no es un número entero de muestras. */
  const continuity: Array<[string, number, number | null]> = [
    ['Bosque a su tempo, 44,1 kHz', 44100, null],
    ['Bosque a 137 bpm, 48 kHz (vuelta de muestras no enteras)', 48000, 137],
  ];

  test.each(continuity)('el principio del archivo continúa su final: %s', async (_name, rate, bpm) => {
    const song = demoSong();
    if (bpm !== null) song.bpm = bpm;
    const { out, words, ticks } = await render(song, rate);
    const exact = ((ticks * 60) / (song.bpm * 96)) * rate;
    if (bpm !== null) expect(Number.isInteger(exact)).toBe(false);
    const n = lapLength(ticks, song.bpm, rate);
    const fade = Math.round(0.005 * rate);
    // Referencia: otra instancia del motor tocando dos vueltas y 5 ms.
    const reference = await createEngine(rate, wasm);
    reference.load(words);
    reference.play(0);
    const all = reference.render(2 * n + fade);
    for (const [file, engine] of [
      [out.left, all.left],
      [out.right, all.right],
    ] as const) {
      expect(file.length).toBe(n);
      // La última muestra del archivo va seguida, al repetirlo, de la primera: la que el motor da justo después.
      expect(file[0]).toBe(engine[2 * n]);
      // Fuera de la mezcla es la segunda vuelta tal cual.
      expect(Array.from(file.subarray(fade))).toEqual(Array.from(engine.subarray(n + fade, 2 * n)));
      // Dentro, una mezcla de la continuación y del principio de la propia vuelta.
      for (const i of [1, fade >> 1, fade - 1]) {
        const [low, high] = [engine[2 * n + i]!, engine[n + i]!].sort((a, b) => a - b);
        expect(file[i]!).toBeGreaterThanOrEqual(low! - 1e-6);
        expect(file[i]!).toBeLessThanOrEqual(high! + 1e-6);
      }
    }
  });

  test('la mezcla del principio es gradual: no añade saltos', async () => {
    const { out } = await render(demoSong(), 48000);
    const head = out.left.subarray(0, 480);
    expect(maxStep(head)).toBeLessThanOrEqual(maxStep(out.left.subarray(480)) + 1e-6);
  });
});

describe('progreso', () => {
  test('avisa de 0 a 1, sin bajar', async () => {
    const song = barWith(0, 72, 96);
    const { words, ticks } = await render(song, 44100);
    const engine = await createEngine(44100, wasm);
    const seen: number[] = [];
    renderLoop(engine, words, ticks, song.bpm, 44100, (fraction) => seen.push(fraction));
    expect(seen.length).toBeGreaterThan(2);
    expect(seen.every((v, i) => v >= 0 && v <= 1 && (i === 0 || v >= seen[i - 1]!))).toBe(true);
    expect(seen.at(-1)).toBe(1);
  });

  test('con la misma canción da el mismo audio, haya o no avisos de progreso', async () => {
    const song = barWith(0, 72, 96);
    const { words, ticks, out } = await render(song, 44100);
    const again = renderLoop(await createEngine(44100, wasm), words, ticks, song.bpm, 44100, () => {});
    expect(again.left).toEqual(out.left);
  });
});
