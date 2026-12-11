import { expect } from '@playwright/test';
import { compilePattern } from '../src/song/compile';
import { demoSong } from './songs';
import { test } from './support';

/**
 * El motor en WebAssembly, en un navegador de verdad y con la construcción de producción: tocar
 * 60 s de «Bosque» (el ejemplo, en bucle) tiene que costar menos del 25 % de esos 60 s.
 * Se hace en un Worker, sin DOM, en bloques de 128 muestras como los pide un AudioWorklet.
 */

const AUDIO_SECONDS = 60;
const LIMIT = 0.25;
const QUANTUM = 128;

interface Measure {
  seconds: number;
  frames: number;
  peak: number;
}

/** Corre en el navegador: instancia el .wasm y lo toca `seconds` s de audio, midiendo solo el cómputo. */
async function renderInBrowser(args: { words: number[]; sampleRate: number; seconds: number; quantum: number }): Promise<Measure> {
  const worker = `
    self.onmessage = async ({ data: { wasm, words, sampleRate, seconds, quantum } }) => {
      const { instance } = await WebAssembly.instantiate(wasm, {});
      const x = instance.exports;
      x.p8_init(sampleRate);
      new Int32Array(x.memory.buffer, x.p8_song_ptr(), words.length).set(words);
      const code = x.p8_load_song(words.length);
      if (code !== 0) { self.postMessage({ error: 'load ' + code }); return; }
      x.p8_play(0);
      const total = Math.round(seconds * sampleRate);
      const out = new Float32Array(quantum * 2);
      let peak = 0;
      let done = 0;
      const t0 = performance.now();
      while (done < total) {
        const n = Math.min(quantum, total - done);
        x.p8_render(n);
        // Lo que haría el worklet: copiar los dos canales a la salida.
        const left = new Float32Array(x.memory.buffer, x.p8_left_ptr(), n);
        const right = new Float32Array(x.memory.buffer, x.p8_right_ptr(), n);
        out.set(left, 0);
        out.set(right, quantum);
        for (let i = 0; i < n; i += 16) peak = Math.max(peak, Math.abs(left[i]));
        done += n;
      }
      self.postMessage({ seconds: (performance.now() - t0) / 1000, frames: done, peak });
    };`;
  const url = URL.createObjectURL(new Blob([worker], { type: 'text/javascript' }));
  const wasm = await (await fetch('/pulso8.wasm')).arrayBuffer();
  const w = new Worker(url);
  return new Promise((resolve, reject) => {
    w.onmessage = ({ data }) => (data.error ? reject(new Error(data.error)) : resolve(data));
    w.onerror = (e) => reject(new Error(e.message));
    w.postMessage({ wasm, words: args.words, sampleRate: args.sampleRate, seconds: args.seconds, quantum: args.quantum }, [wasm]);
  });
}

for (const sampleRate of [44_100, 48_000]) {
  test(`el motor toca 60 s de «Bosque» a ${sampleRate} Hz en menos del 25 % del tiempo de audio`, async ({ page, browserName }, info) => {
    const song = demoSong();
    const { words } = compilePattern(song, song.patterns[0]!.id, { loop: true });
    await page.goto('/');
    // Una vuelta de calentamiento: compila y optimiza el wasm antes de medir.
    await page.evaluate(renderInBrowser, { words: [...words], sampleRate, seconds: 2, quantum: QUANTUM });
    const result = await page.evaluate(renderInBrowser, { words: [...words], sampleRate, seconds: AUDIO_SECONDS, quantum: QUANTUM });
    const ratio = result.seconds / AUDIO_SECONDS;
    info.annotations.push({
      type: 'motor',
      description: `${browserName} ${sampleRate} Hz: ${result.seconds.toFixed(3)} s para ${AUDIO_SECONDS} s de audio = ${(ratio * 100).toFixed(2)} % (pico ${result.peak.toFixed(2)})`,
    });
    expect(result.frames).toBe(AUDIO_SECONDS * sampleRate);
    expect(result.peak, 'lo que se tocó no es silencio').toBeGreaterThan(0.1);
    expect(ratio, `el motor usó ${(ratio * 100).toFixed(2)} % del tiempo de audio`).toBeLessThan(LIMIT);
  });
}
