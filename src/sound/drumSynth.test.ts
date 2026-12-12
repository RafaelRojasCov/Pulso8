import { describe, expect, test } from 'vitest';
import { SAMPLES } from '../song/samples';
import { DPCM_MAX_BYTES, decodeDpcm } from './dpcm';
import { DRUM_DEFAULTS, type DrumModel, type DrumParams, synthDrum } from './drumSynth';

const MODELS = Object.keys(DRUM_DEFAULTS) as DrumModel[];
const KNOBS = ['tone', 'punch', 'decay', 'noise'] as const;

const levelsOf = (bytes: Uint8Array) => Array.from(decodeDpcm(bytes), (x) => (x + 1) * 63);

describe('drumSynth', () => {
  test('los seis modelos', () => {
    expect(MODELS.sort()).toEqual(['bombo', 'caja', 'cencerro', 'impacto', 'palmas', 'tom']);
    for (const model of MODELS) {
      expect(DRUM_DEFAULTS[model].model).toBe(model);
      for (const knob of KNOBS) {
        expect(DRUM_DEFAULTS[model][knob]).toBeGreaterThanOrEqual(0);
        expect(DRUM_DEFAULTS[model][knob]).toBeLessThanOrEqual(1);
      }
    }
  });

  test.each(MODELS)('%s: con los valores de partida es el sample de Pulso8', (model) => {
    expect(synthDrum(DRUM_DEFAULTS[model])).toEqual(SAMPLES[model]);
  });

  test('synthDrum is deterministic and within limits', () => {
    for (const model of MODELS) {
      // Cada perilla en sus extremos y en el medio, de una en una y todas a la vez.
      const variants: DrumParams[] = [{ ...DRUM_DEFAULTS[model] }];
      for (const knob of KNOBS) for (const value of [0, 1]) variants.push({ ...DRUM_DEFAULTS[model], [knob]: value });
      for (const value of [0, 1]) variants.push({ model, tone: value, punch: value, decay: value, noise: value });
      for (const params of variants) {
        const bytes = synthDrum(params);
        expect(synthDrum({ ...params })).toEqual(bytes);
        expect(bytes.length).toBeGreaterThanOrEqual(1);
        expect(bytes.length).toBeLessThanOrEqual(DPCM_MAX_BYTES);
        const levels = levelsOf(bytes);
        expect(Math.max(...levels)).toBeLessThanOrEqual(126);
        // Acaba en reposo: el siguiente golpe empieza sin chasquido.
        expect(levels.at(-1)!).toBeLessThanOrEqual(2);
      }
    }
  });

  test('las perillas cambian el sonido', () => {
    for (const model of MODELS) {
      const base = synthDrum(DRUM_DEFAULTS[model]);
      for (const knob of KNOBS) {
        const changed = synthDrum({ ...DRUM_DEFAULTS[model], [knob]: DRUM_DEFAULTS[model][knob] === 1 ? 0 : 1 });
        expect([model, knob, changed]).not.toEqual([model, knob, base]);
      }
    }
  });

  test('más caída, más largo', () => {
    for (const model of MODELS) {
      const short = synthDrum({ ...DRUM_DEFAULTS[model], decay: 0 });
      const long = synthDrum({ ...DRUM_DEFAULTS[model], decay: 1 });
      expect(long.length).toBeGreaterThan(short.length);
    }
  });

  test('valores fuera de 0..1 o que no son números se quedan dentro', () => {
    const wild = synthDrum({ model: 'caja', tone: 9, punch: -3, decay: Number.NaN, noise: Infinity });
    expect(wild.length).toBeGreaterThanOrEqual(1);
    expect(wild.length).toBeLessThanOrEqual(DPCM_MAX_BYTES);
    expect(wild).toEqual(synthDrum({ model: 'caja', tone: 1, punch: 0, decay: DRUM_DEFAULTS.caja.decay, noise: 1 }));
  });
});
