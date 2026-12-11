import { readFileSync, writeFileSync } from 'node:fs';
import { beforeAll, describe, expect, test } from 'vitest';
import { createEngine } from '../audio/wasm';
import { compilePattern } from './compile';
import { createNote, createSong } from './factory';
import { BUILT_IN_PRESETS, type Preset } from './presets';
import { isDrumKind } from './types';

/**
 * Análisis de cada golpe de batería renderizado con el motor: no se oye nada, se mide. Los
 * umbrales son holgados a propósito (describen «qué tipo de sonido es», no un valor exacto).
 */

const wasm = readFileSync(new URL('../../public/pulso8.wasm', import.meta.url));
const RATE = 48000;
const SECONDS = 1.6;
const FFT_SIZE = 1 << 16;
/** Por debajo de esto no hay música: es el ruido de fondo del filtro de salida. */
const MIN_HZ = 40;

/** FFT de Cooley-Tukey, en el sitio; devuelve las magnitudes de la mitad de abajo. */
function spectrum(signal: Float32Array): Float64Array {
  const re = new Float64Array(FFT_SIZE);
  const im = new Float64Array(FFT_SIZE);
  // Sin la media (el canal de ruido y el DPCM suben el nivel continuo) y con ventana de Hann.
  const n = Math.min(signal.length, FFT_SIZE);
  const mean = signal.reduce((a, b) => a + b, 0) / signal.length;
  for (let i = 0; i < n; i++) re[i] = (signal[i]! - mean) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1)));
  for (let i = 1, j = 0; i < FFT_SIZE; i++) {
    let bit = FFT_SIZE >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) [re[i], re[j]] = [re[j]!, re[i]!];
  }
  for (let len = 2; len <= FFT_SIZE; len <<= 1) {
    const angle = (-2 * Math.PI) / len;
    const [wr, wi] = [Math.cos(angle), Math.sin(angle)];
    for (let start = 0; start < FFT_SIZE; start += len) {
      let [cr, ci] = [1, 0];
      for (let k = 0; k < len / 2; k++) {
        const a = start + k;
        const b = a + len / 2;
        const [tr, ti] = [re[b]! * cr - im[b]! * ci, re[b]! * ci + im[b]! * cr];
        [re[b], im[b]] = [re[a]! - tr, im[a]! - ti];
        [re[a], im[a]] = [re[a]! + tr, im[a]! + ti];
        [cr, ci] = [cr * wr - ci * wi, cr * wi + ci * wr];
      }
    }
  }
  return Float64Array.from({ length: FFT_SIZE / 2 }, (_, i) => Math.hypot(re[i]!, im[i]!));
}

interface Measure {
  /** Pico absoluto, de 0 a 1 (1 satura). */
  peak: number;
  /** Segundos desde el golpe hasta que el sonido baja de 1/50 de su pico. */
  duration: number;
  /** Pico absoluto de los últimos 100 ms. */
  tail: number;
  /** Parte de la energía por debajo de 250 Hz, entre 250 y 2 000 Hz, y por encima de 2 000 Hz. */
  low: number;
  mid: number;
  high: number;
  /** Centro de gravedad del espectro, en Hz. */
  centroid: number;
  /** Frecuencia del parcial más fuerte entre 30 Hz y 2 kHz. */
  fundamental: number;
  /** Energía en 12 bandas de media octava entre 60 Hz y 12 kHz, en dB relativos a la mayor. */
  bands: number[];
  /** Volumen (RMS) en ventanas de 5 ms durante los primeros 0,6 s, relativo al mayor. */
  envelope: number[];
}

async function measure(preset: Preset): Promise<Measure> {
  const song = createSong();
  const track = song.tracks.find((t) => t.kind === preset.instrument.kind)!;
  track.kit![0] = { ...track.kit![0]!, pitch: preset.pitch, instrument: preset.instrument };
  song.patterns[0]!.notes.push(createNote({ trackId: track.id, start: 0, length: 96, pitch: 0 }));
  const engine = await createEngine(RATE, wasm);
  engine.load(compilePattern(song, song.patterns[0]!.id, { loop: false }).words);
  engine.play();
  const { left } = engine.render(Math.round(SECONDS * RATE));

  const peak = left.reduce((m, s) => Math.max(m, Math.abs(s)), 0);
  let last = 0;
  left.forEach((s, i) => {
    if (Math.abs(s) >= peak / 50) last = i;
  });
  const tail = left.subarray(left.length - RATE / 10).reduce((m, s) => Math.max(m, Math.abs(s)), 0);

  const mags = spectrum(left);
  const hz = (bin: number) => (bin * RATE) / FFT_SIZE;
  let [low, mid, high, total, weighted] = [0, 0, 0, 0, 0];
  let [fundamental, strongest] = [0, 0];
  mags.forEach((m, i) => {
    const f = hz(i);
    const e = m * m;
    if (f < MIN_HZ) return;
    total += e;
    weighted += e * f;
    if (f < 250) low += e;
    else if (f < 2000) mid += e;
    else if (f < 12000) high += e;
    if (f <= 2000 && m > strongest) [strongest, fundamental] = [m, f];
  });
  const bands = Array.from({ length: 12 }, (_, b) => {
    const [from, to] = [60 * 2 ** (b / 1.5), 60 * 2 ** ((b + 1) / 1.5)];
    let e = 0;
    mags.forEach((m, i) => {
      if (hz(i) >= from && hz(i) < to) e += m * m;
    });
    return e;
  });
  const top = Math.max(...bands);
  const window = RATE / 200;
  const rms = Array.from({ length: 120 }, (_, w) => {
    let e = 0;
    for (let i = w * window; i < (w + 1) * window; i++) e += (left[i]! - left[0]!) ** 2;
    return Math.sqrt(e / window);
  });
  const loud = Math.max(...rms);
  return {
    envelope: rms.map((v) => v / loud),
    peak,
    duration: (last + 1) / RATE,
    tail,
    low: low / total,
    mid: mid / total,
    high: high / total,
    centroid: weighted / total,
    fundamental,
    bands: bands.map((e) => 10 * Math.log10((e + 1e-12) / top)),
  };
}

const drums = BUILT_IN_PRESETS.filter((p) => isDrumKind(p.instrument.kind) || p.instrument.sampleId);
const results = new Map<string, Measure>();

/** Los sonidos de siempre: no se tocan, y no se les pide ser distintos entre sí. */
const CLASSIC = ['Bombo', 'Caja', 'Tom', 'Caja de ruido', 'Chasquido', 'Hi-hat', 'Hi-hat abierto', 'Platillo', 'Explosión'];

const get = (name: string) => results.get(name)!;

beforeAll(async () => {
  for (const preset of drums) results.set(preset.instrument.name, await measure(preset));
  // Con PULSO8_DRUMS_REPORT=<archivo> se deja la tabla de números para el informe.
  if (process.env.PULSO8_DRUMS_REPORT) {
    const rows = [...results].map(([name, m]) =>
      [
        name.padEnd(20),
        `pico ${m.peak.toFixed(2)}`,
        `dur ${m.duration.toFixed(3)} s`,
        `cola ${m.tail.toFixed(4)}`,
        `grave ${m.low.toFixed(2)} medio ${m.mid.toFixed(2)} agudo ${m.high.toFixed(2)}`,
        `centro ${m.centroid.toFixed(0)} Hz`,
        `fund ${m.fundamental.toFixed(0)} Hz`,
      ].join(' | '),
    );
    writeFileSync(process.env.PULSO8_DRUMS_REPORT, rows.join('\n'));
  }
}, 60_000);

describe('golpes de batería, medidos con el motor', () => {
  test('hay golpes nuevos de ruido y de DPCM', () => {
    expect(drums.length - CLASSIC.length).toBeGreaterThanOrEqual(12);
  });

  test.each(drums.map((p) => p.instrument.name))('%s: pico sin saturar, duración razonable y acaba en silencio', (name) => {
    const m = get(name);
    expect(m.peak).toBeGreaterThan(0.05);
    expect(m.peak).toBeLessThan(0.9);
    expect(m.duration).toBeGreaterThan(0.05);
    expect(m.duration).toBeLessThan(1.3);
    expect(m.tail).toBeLessThan(0.002);
  });

  test('bombos: energía grave y de fondo bajo', () => {
    for (const name of ['Bombo profundo', 'Bombo seco']) {
      expect(get(name).low, name).toBeGreaterThan(0.5);
      expect(get(name).fundamental, name).toBeLessThan(90);
    }
    expect(get('Bombo profundo').duration).toBeGreaterThan(get('Bombo seco').duration * 1.5);
    expect(get('Bombo profundo').fundamental).toBeLessThan(get('Bombo seco').fundamental);
  });

  test('toms y timbal: la altura sube de grave a agudo', () => {
    const fundamentals = ['Tom grave', 'Tom medio', 'Tom agudo'].map((n) => get(n).fundamental);
    expect(fundamentals[0]).toBeGreaterThan(55);
    expect(fundamentals[0]).toBeLessThan(85);
    expect(fundamentals[1]).toBeGreaterThan(125);
    expect(fundamentals[1]).toBeLessThan(180);
    expect(fundamentals[2]).toBeGreaterThan(230);
    expect(fundamentals[2]).toBeLessThan(320);
    expect(get('Timbal').low).toBeGreaterThan(0.5);
    expect(get('Timbal').duration).toBeGreaterThan(0.8);
    const noise = ['Tom de ruido grave', 'Tom de ruido medio', 'Tom de ruido agudo'].map((n) => get(n).centroid);
    expect(noise[0]).toBeLessThan(noise[1]!);
    expect(noise[1]).toBeLessThan(noise[2]!);
  });

  test('cencerro: suena a 540 y 800 Hz', () => {
    expect(get('Cencerro').fundamental).toBeGreaterThan(520);
    expect(get('Cencerro').fundamental).toBeLessThan(830);
    expect(get('Cencerro').low).toBeLessThan(0.2);
  });

  test('platillos, shaker y palmas: energía aguda', () => {
    for (const name of ['Crash', 'Shaker', 'Hi-hat pedal', 'Palmas', 'Palmas de estudio']) {
      expect(get(name).high, name).toBeGreaterThan(0.35);
      expect(get(name).high, name).toBeGreaterThan(get(name).low);
    }
    expect(get('Crash').duration).toBeGreaterThan(get('Hi-hat pedal').duration * 3);
    expect(get('Crash').centroid).toBeGreaterThan(5000);
  });

  test('cajas: las cortas duran menos que las largas', () => {
    expect(get('Caja corta').duration).toBeLessThan(get('Caja de ruido').duration);
    expect(get('Caja larga').duration).toBeGreaterThan(get('Caja de ruido').duration);
    expect(get('Caja con cola').duration).toBeGreaterThan(get('Caja de ruido').duration);
    expect(get('Rimshot').mid + get('Rimshot').low).toBeGreaterThan(0.5);
  });

  test('impacto: golpe grave con estallido', () => {
    expect(get('Impacto').low).toBeGreaterThan(0.5);
    expect(get('Impacto').duration).toBeGreaterThan(0.3);
  });

  test('no hay dos casi idénticos', () => {
    const names = [...results.keys()];
    const twins: string[] = [];
    for (let i = 0; i < names.length; i++) {
      for (let j = i + 1; j < names.length; j++) {
        if (CLASSIC.includes(names[i]!) && CLASSIC.includes(names[j]!)) continue;
        const [a, b] = [get(names[i]!), get(names[j]!)];
        const ratio = (x: number, y: number) => Math.max(x, y) / Math.min(x, y);
        const envelope = a.envelope.reduce((sum, v, k) => sum + Math.abs(v - b.envelope[k]!), 0) / a.envelope.length;
        // Se distinguen si cambia el largo, el color del sonido o la forma en que se apaga.
        if (ratio(a.duration, b.duration) < 1.25 && ratio(a.centroid, b.centroid) < 1.25 && envelope < 0.06) {
          twins.push(`${names[i]} / ${names[j]}`);
        }
      }
    }
    expect(twins).toEqual([]);
  });
});
