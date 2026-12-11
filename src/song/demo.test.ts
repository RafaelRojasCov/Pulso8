import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { createEngine } from '../audio/wasm';
import { compilePattern } from './compile';
import { demoSong } from './demo';
import { BUILT_IN_PRESETS } from './presets';
import { TICKS_PER_STEP } from './types';

const wasm = readFileSync(new URL('../../public/pulso8.wasm', import.meta.url));
const STEP = TICKS_PER_STEP;

describe('demoSong «Bosque»', () => {
  const song = demoSong();
  const pattern = song.patterns[0]!;
  const notesOf = (t: number) => pattern.notes.filter((n) => n.trackId === song.tracks[t]!.id);

  test('ajustes: 140 bpm, 4/4, La menor, un patrón de 4 compases', () => {
    expect(song.title).toBe('Bosque');
    expect([song.bpm, song.beatsPerBar, song.scale]).toEqual([140, 4, { root: 9, kind: 'minor' }]);
    expect(song.patterns).toHaveLength(1);
    expect(pattern.bars).toBe(4);
  });

  test('usa las 5 pistas y presets de la biblioteca', () => {
    for (let t = 0; t < 5; t++) expect(notesOf(t).length).toBeGreaterThan(0);
    expect(song.tracks[0]!.instrument!.name).toBe('Héroe');
    const names = new Set(BUILT_IN_PRESETS.map((p) => p.instrument.name));
    expect(names.has(song.tracks[1]!.instrument!.name)).toBe(true);
    expect(song.tracks[2]!.instrument!.name).toBe('Bajo redondo');
    expect(song.tracks[3]!.kit!.map((h) => h.name)).toEqual(['Caja de ruido', 'Hi-hat']);
    expect(song.tracks[4]!.kit![0]!.name).toBe('Bombo');
  });

  test('melodía exacta', () => {
    const score =
      '0:3:76 3:1:74 4:2:72 6:2:74 8:4:76 12:2:81 14:2:79 16:3:77 19:1:76 20:2:77 22:2:79 24:4:81 28:2:84 30:2:81 ' +
      '32:3:79 35:1:76 36:2:72 38:2:76 40:4:79 44:2:81 46:2:79 48:3:74 51:1:76 52:2:74 54:2:71 56:4:74 60:2:79 62:2:74';
    expect(notesOf(0).map((n) => `${n.start / STEP}:${n.length / STEP}:${n.pitch}`).join(' ')).toBe(score);
    expect(notesOf(0).every((n) => n.velocity === 15)).toBe(true);
  });

  test('armonía: corcheas de 2 pasos, velocidad 8', () => {
    const bars = [
      [57, 60, 64, 60, 57, 60, 64, 60],
      [53, 57, 60, 57, 53, 57, 60, 57],
      [55, 60, 64, 60, 55, 60, 64, 60],
      [55, 59, 62, 59, 55, 59, 62, 59],
    ].flat();
    const notes = notesOf(1);
    expect(notes.map((n) => n.pitch)).toEqual(bars);
    expect(notes.map((n) => n.start / STEP)).toEqual(bars.map((_, i) => i * 2));
    expect(notes.every((n) => n.length === 2 * STEP && n.velocity === 8)).toBe(true);
  });

  test('bajo: patrón por compás con las raíces 45, 41, 48, 43', () => {
    const shape = [[0, 3, 0], [3, 3, 0], [6, 2, 0], [8, 2, 12], [10, 2, 0], [12, 2, 7], [14, 2, 12]] as const;
    const expected = [45, 41, 48, 43].flatMap((r, bar) =>
      shape.map(([s, l, o]) => `${bar * 16 + s}:${l}:${r + o}`),
    );
    expect(notesOf(2).map((n) => `${n.start / STEP}:${n.length / STEP}:${n.pitch}`)).toEqual(expected);
  });

  test('ruido: hi-hat, caja (fila 0, arriba) y relleno', () => {
    const notes = notesOf(3);
    const hats = notes.filter((n) => n.pitch === 1);
    const snares = notes.filter((n) => n.pitch === 0);
    expect(hats.map((n) => n.start / STEP)).toEqual(Array.from({ length: 32 }, (_, i) => i * 2));
    expect(hats.every((n) => n.velocity === ((n.start / STEP) % 4 === 0 ? 10 : 6))).toBe(true);
    const bars = [0, 1, 2, 3].flatMap((b) => [b * 16 + 4, b * 16 + 12]);
    expect(snares.map((n) => n.start / STEP)).toEqual([...bars, 62, 63]);
    expect(snares.every((n) => n.velocity === 14)).toBe(true);
  });

  test('samples: bombo en los pasos 0, 6 y 8 de cada compás', () => {
    expect(notesOf(4).map((n) => n.start / STEP)).toEqual(
      [0, 1, 2, 3].flatMap((b) => [0, 6, 8].map((s) => b * 16 + s)),
    );
    expect(notesOf(4).every((n) => n.pitch === 0)).toBe(true);
  });

  test('todas las notas caben en el patrón y son enteras', () => {
    const ticks = 4 * 4 * 96;
    for (const n of pattern.notes) {
      expect(n.start).toBeGreaterThanOrEqual(0);
      expect(n.start + n.length).toBeLessThanOrEqual(ticks);
    }
  });

  test('suena en las 5 pistas', async () => {
    const compiled = compilePattern(song, pattern.id);
    const engine = await createEngine(48000, wasm);
    engine.load(compiled.words);
    engine.play();
    const { left } = engine.render(48000 * 4);
    expect(left.reduce((p, s) => Math.max(p, Math.abs(s)), 0)).toBeGreaterThan(0.05);
    expect(compiled.noteCount).toBeGreaterThan(100);
  });
});
