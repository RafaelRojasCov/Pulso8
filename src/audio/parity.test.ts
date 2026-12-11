import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { demoSong } from '../song/demo';
import { BUILT_IN_PRESETS } from '../song/presets';
import { createStudioStore } from '../song/store';
import { patternTicks, type Song } from '../song/types';
import { prepareExport } from './exportClient';
import { createPlayback, type PlayerLike } from './playback';
import { renderLoop } from './renderLoop';
import { createEngine } from './wasm';

/**
 * Spec §9, «Igualdad»: lo que se oye al reproducir y lo que se exporta coinciden, con una diferencia
 * menor de −90 dB. Se comparan las palabras que la reproducción envía de verdad al motor (también
 * con un sonido de la biblioteca a prueba) con las que prepara la exportación.
 */

const wasm = readFileSync(new URL('../../public/pulso8.wasm', import.meta.url));
const LIMIT_DB = -90;

/** Las palabras que la reproducción carga en el motor, capturadas con un reproductor falso. */
function playbackWords(song: Song, audition = false): Int32Array {
  const loads: Int32Array[] = [];
  const player: PlayerLike = {
    start: () => Promise.resolve(),
    load: (words) => void loads.push(words),
    play: () => {},
    pause: () => {},
    resume: () => {},
    seek: () => {},
    sampleRate: 48_000,
    stop: () => {},
    preview: () => {},
    previewOff: () => {},
    onFrame: () => () => {},
    onError: () => () => {},
    close: () => {},
  };
  const studio = createStudioStore(song);
  const playback = createPlayback({ createPlayer: () => player, studio, hasGesture: () => true });
  if (audition) {
    const melodic = BUILT_IN_PRESETS.find((p) => p.instrument.kind === 'pulse')!;
    playback.preview(song.tracks[0]!.id, 60, { instrument: melodic.instrument });
  }
  playback.close();
  return loads.at(-1)!;
}

/** Diferencia mayor entre dos señales, en dB respecto al pico de la primera. */
function differenceDb(a: Float32Array, b: Float32Array): number {
  expect(a.length).toBe(b.length);
  let peak = 0;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    peak = Math.max(peak, Math.abs(a[i]!));
    diff = Math.max(diff, Math.abs(a[i]! - b[i]!));
  }
  expect(peak).toBeGreaterThan(0.01);
  return diff === 0 ? -Infinity : 20 * Math.log10(diff / peak);
}

async function renderPlain(words: Int32Array, rate: number, samples: number) {
  const engine = await createEngine(rate, wasm);
  engine.load(words);
  engine.play(0);
  return engine.render(samples);
}

describe('la reproducción y la exportación suenan igual', () => {
  test.each([
    [44100, false],
    [48000, false],
    [48000, true],
  ])('a %i Hz (con un sonido a prueba: %s)', async (rate, audition) => {
    const song = demoSong();
    const pattern = song.patterns[0]!;
    const plan = prepareExport(song, pattern.id);
    if ('error' in plan) throw new Error('el ejemplo debería tener algo que exportar');
    const played = playbackWords(song, audition);

    // Dos vueltas del motor tal cual, como suenan al reproducir en bucle.
    const ticks = patternTicks(pattern, song.beatsPerBar);
    const lap = Math.round(((ticks * 60) / (song.bpm * 96)) * rate);
    const a = await renderPlain(played, rate, 2 * lap);
    const b = await renderPlain(plan.words, rate, 2 * lap);
    expect(differenceDb(a.left, b.left)).toBeLessThan(LIMIT_DB);
    expect(differenceDb(a.right, b.right)).toBeLessThan(LIMIT_DB);

    // Y el loop del archivo, hecho con las palabras de una y otra.
    const fromPlayback = renderLoop(await createEngine(rate, wasm), played, ticks, song.bpm, rate);
    const exported = renderLoop(await createEngine(rate, wasm), plan.words, plan.loopTicks, plan.bpm, rate);
    expect(differenceDb(fromPlayback.left, exported.left)).toBeLessThan(LIMIT_DB);
    expect(differenceDb(fromPlayback.right, exported.right)).toBeLessThan(LIMIT_DB);
  });
});
