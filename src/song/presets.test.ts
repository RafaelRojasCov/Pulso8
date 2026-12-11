import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { createEngine } from '../audio/wasm';
import { compilePattern } from './compile';
import { createNote, createSong } from './factory';
import { PRESETS, findPreset, sameSound } from './presets';
import { SAMPLES } from './samples';
import { isDrumKind, type Macro } from './types';

const wasm = readFileSync(new URL('../../public/pulso8.wasm', import.meta.url));
const CATEGORIES = ['melodias', 'bajos', 'arpegios', 'bateria', 'efectos'] as const;

describe('presets', () => {
  test('hay al menos 24 y 3 por categoría', () => {
    expect(PRESETS.length).toBeGreaterThanOrEqual(24);
    for (const category of CATEGORIES) {
      expect(PRESETS.filter((p) => p.category === category).length).toBeGreaterThanOrEqual(3);
    }
  });

  test('nombres e ids únicos, y se encuentran por id', () => {
    const names = PRESETS.map((p) => p.instrument.name);
    expect(new Set(names).size).toBe(names.length);
    const ids = PRESETS.map((p) => p.instrument.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const p of PRESETS) expect(findPreset(p.instrument.id)).toBe(p);
    expect(findPreset('no existe')).toBeUndefined();
  });

  test('secuencias válidas para el motor', () => {
    const check = (macro: Macro, min: number, max: number) => {
      expect(macro.values.length).toBeGreaterThan(0);
      expect(macro.values.length).toBeLessThanOrEqual(32);
      expect(macro.values.every((v) => Number.isInteger(v) && v >= min && v <= max)).toBe(true);
      for (const index of [macro.loop, macro.release]) {
        expect(index).toBeGreaterThanOrEqual(-1);
        expect(index).toBeLessThan(macro.values.length);
      }
    };
    for (const { instrument: i, category, pitch } of PRESETS) {
      check(i.volume, 0, 15);
      check(i.arpeggio, -48, 48);
      check(i.pitch, -1024, 1024);
      check(i.timbre, 0, i.kind === 'pulse' ? 3 : i.kind === 'noise' ? 1 : 0);
      if (isDrumKind(i.kind)) expect(pitch).toBeGreaterThanOrEqual(0), expect(pitch).toBeLessThanOrEqual(15);
      else expect(pitch).toBeGreaterThanOrEqual(24), expect(pitch).toBeLessThanOrEqual(108);
      if (category !== 'efectos') expect(category === 'bateria').toBe(isDrumKind(i.kind));
      if (i.kind === 'dpcm') expect(SAMPLES[i.sampleId!]).toBeDefined();
      else expect(i.sampleId).toBeUndefined();
    }
  });

  test('los sonidos sostenidos tienen salida de volumen', () => {
    for (const { category, instrument } of PRESETS) {
      if (category === 'melodias' || category === 'bajos' || category === 'arpegios') {
        expect(instrument.volume.release, instrument.name).toBeGreaterThanOrEqual(0);
      }
    }
  });

  test('hay triángulos, ruido y DPCM, y los de batería son de ruido o DPCM', () => {
    const kinds = new Set(PRESETS.map((p) => p.instrument.kind));
    expect([...kinds].sort()).toEqual(['dpcm', 'noise', 'pulse', 'triangle']);
  });

  test('sameSound ignora el id pero no el sonido', () => {
    const [a, b] = [PRESETS[0]!.instrument, PRESETS[1]!.instrument];
    expect(sameSound(a, { ...structuredClone(a), id: 'otro' })).toBe(true);
    expect(sameSound(a, b)).toBe(false);
  });

  test.each(PRESETS.map((p) => [p.instrument.name, p] as const))('%s suena', async (_name, preset) => {
    const song = createSong();
    const track = song.tracks.find((t) => t.kind === preset.instrument.kind)!;
    if (track.kit) {
      track.kit[0] = { ...track.kit[0]!, pitch: preset.pitch, instrument: preset.instrument };
    } else {
      track.instrument = preset.instrument;
    }
    song.patterns[0]!.notes.push(
      createNote({ trackId: track.id, start: 0, length: 96, pitch: track.kit ? 0 : preset.pitch }),
    );
    const engine = await createEngine(48000, wasm);
    engine.load(compilePattern(song, song.patterns[0]!.id).words);
    engine.play();
    const { left } = engine.render(24000);
    expect(left.reduce((peak, s) => Math.max(peak, Math.abs(s)), 0)).toBeGreaterThan(0.01);
  });
});
