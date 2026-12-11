import { describe, expect, test } from 'vitest';
import { compilePattern } from './compile';
import { createInstrument, createNote, createSong } from './factory';
import type { Song } from './types';
import { TICKS_PER_BEAT, TICKS_PER_STEP, patternTicks } from './types';

const HEADER = 16;
const TRACK_WORDS = 4;
const INSTRUMENT_WORDS = 144;
const NOTE_WORDS = 6;

function parse(words: Int32Array) {
  const tracks = words[5]!;
  const instruments = words[6]!;
  const notes = words[7]!;
  const noteBase = HEADER + tracks * TRACK_WORDS + instruments * INSTRUMENT_WORDS;
  return {
    header: Array.from(words.slice(0, HEADER)),
    tracks: Array.from({ length: tracks }, (_, i) =>
      Array.from(words.slice(HEADER + i * TRACK_WORDS, HEADER + (i + 1) * TRACK_WORDS)),
    ),
    notes: Array.from({ length: notes }, (_, i) =>
      Array.from(words.slice(noteBase + i * NOTE_WORDS, noteBase + (i + 1) * NOTE_WORDS)),
    ),
    length: words.length,
    expectedLength: noteBase + notes * NOTE_WORDS,
  };
}

function setup() {
  const song = createSong();
  return { song, pattern: song.patterns[0]!, ids: song.tracks.map((t) => t.id) };
}

const compile = (song: Song, opts?: Parameters<typeof compilePattern>[2]) =>
  compilePattern(song, song.patterns[0]!.id, opts);

describe('compilePattern', () => {
  test('cabecera, pistas y largo del bloque', () => {
    const { song, pattern, ids } = setup();
    pattern.notes.push(createNote({ trackId: ids[0]!, start: 0, length: 96, pitch: 72 }));
    const out = parse(compile(song).words);
    expect(out.header.slice(0, 10)).toEqual([0x50554c38, 1, 12000, 0, 384, 5, 6, 1, 0, 2]);
    expect(out.tracks.map((t) => t[0])).toEqual([0, 0, 1, 2, 3]);
    expect(out.length).toBe(out.expectedLength);
    expect(patternTicks(pattern, 4)).toBe(4 * TICKS_PER_BEAT);
    expect(TICKS_PER_STEP * 4).toBe(TICKS_PER_BEAT);
  });

  test('opciones: tv y loop', () => {
    const { song } = setup();
    song.output = 'tv';
    expect(compile(song).words[9]).toBe(3);
    expect(compile(song, { loop: false }).words[9]).toBe(1);
  });

  test('el fin del loop sigue al compás y al número de compases', () => {
    const { song, pattern } = setup();
    song.beatsPerBar = 3;
    pattern.bars = 2;
    expect(compile(song).words[4]).toBe(2 * 3 * 96);
  });

  test('dos notas a la vez: suena la más aguda', () => {
    const { song, pattern, ids } = setup();
    pattern.notes.push(
      createNote({ trackId: ids[0]!, start: 0, length: 24, pitch: 60 }),
      createNote({ trackId: ids[0]!, start: 0, length: 24, pitch: 67 }),
      createNote({ trackId: ids[0]!, start: 0, length: 24, pitch: 64 }),
    );
    expect(parse(compile(song).words).notes.map((n) => n[3])).toEqual([67]);
  });

  test('dos golpes a la vez: suena el de más arriba en el kit', () => {
    const { song, pattern, ids } = setup();
    pattern.notes.push(
      createNote({ trackId: ids[3]!, start: 0, length: 24, pitch: 1 }),
      createNote({ trackId: ids[3]!, start: 0, length: 24, pitch: 0 }),
    );
    const notes = parse(compile(song).words).notes;
    expect(notes).toHaveLength(1);
    expect(notes[0]![3]).toBe(8); // fila 0 = Caja, índice 8
  });

  test('un golpe de una fila que no existe se descarta sin tapar a los demás', () => {
    const { song, pattern, ids } = setup();
    pattern.notes.push(
      createNote({ trackId: ids[4]!, start: 0, length: 24, pitch: 0 }),
      createNote({ trackId: ids[4]!, start: 0, length: 24, pitch: 5 }),
      createNote({ trackId: ids[4]!, start: 48, length: 24, pitch: 7 }),
    );
    const notes = parse(compile(song).words).notes;
    expect(notes.map((n) => [n[1], n[3]])).toEqual([[0, 12]]);
  });

  test('una nota nueva corta a la anterior', () => {
    const { song, pattern, ids } = setup();
    pattern.notes.push(
      createNote({ trackId: ids[0]!, start: 0, length: 96, pitch: 60 }),
      createNote({ trackId: ids[0]!, start: 48, length: 24, pitch: 62 }),
    );
    expect(parse(compile(song).words).notes.map((n) => [n[1], n[2]])).toEqual([
      [0, 48],
      [48, 24],
    ]);
  });

  test('una nota que cruza el final del patrón se recorta', () => {
    const { song, pattern, ids } = setup();
    pattern.notes.push(createNote({ trackId: ids[0]!, start: 360, length: 96, pitch: 60 }));
    expect(parse(compile(song).words).notes.map((n) => [n[1], n[2]])).toEqual([[360, 24]]);
  });

  test('al acortar el patrón, las notas de fuera no suenan pero siguen', () => {
    const { song, pattern, ids } = setup();
    pattern.bars = 2;
    pattern.notes.push(
      createNote({ trackId: ids[0]!, start: 0, length: 24, pitch: 60 }),
      createNote({ trackId: ids[0]!, start: 500, length: 24, pitch: 62 }),
    );
    expect(parse(compile(song).words).notes).toHaveLength(2);
    pattern.bars = 1;
    const out = compile(song);
    expect(parse(out.words).notes).toHaveLength(1);
    expect(out.noteCount).toBe(1);
    expect(pattern.notes).toHaveLength(2);
  });

  test('las notas salen ordenadas por inicio', () => {
    const { song, pattern, ids } = setup();
    pattern.notes.push(
      createNote({ trackId: ids[2]!, start: 96, length: 24, pitch: 40 }),
      createNote({ trackId: ids[0]!, start: 96, length: 24, pitch: 60 }),
      createNote({ trackId: ids[1]!, start: 24, length: 24, pitch: 60 }),
    );
    expect(parse(compile(song).words).notes.map((n) => [n[1], n[0]])).toEqual([
      [24, 1],
      [96, 0],
      [96, 2],
    ]);
  });

  test('solo silencia a las demás pistas; solo y silenciada queda en silencio', () => {
    const { song, pattern, ids } = setup();
    for (const id of ids.slice(0, 3)) {
      pattern.notes.push(createNote({ trackId: id, start: 0, length: 24, pitch: 60 }));
    }
    song.tracks[1]!.solo = true;
    let out = compile(song);
    expect(parse(out.words).tracks.map((t) => t[2])).toEqual([1, 0, 1, 1, 1]);
    expect(out.noteCount).toBe(1);
    song.tracks[1]!.muted = true;
    out = compile(song);
    expect(parse(out.words).tracks.map((t) => t[2])).toEqual([1, 1, 1, 1, 1]);
    expect(out.noteCount).toBe(0);
  });

  test('noteCount solo cuenta lo audible', () => {
    const { song, pattern, ids } = setup();
    pattern.notes.push(
      createNote({ trackId: ids[0]!, start: 0, length: 24, pitch: 60, velocity: 0 }),
      createNote({ trackId: ids[1]!, start: 0, length: 24, pitch: 60 }),
      createNote({ trackId: ids[2]!, start: 0, length: 24, pitch: 40 }),
    );
    song.tracks[1]!.volume = 0;
    song.tracks[2]!.muted = true;
    expect(compile(song).noteCount).toBe(0);
    song.tracks[1]!.volume = 15;
    expect(compile(song).noteCount).toBe(1);
  });

  test('overrides usa el instrumento del patrón', () => {
    const { song, pattern, ids } = setup();
    const own = createInstrument('Propio', 'pulse');
    own.volume.values = [7, 3];
    pattern.overrides[ids[0]!] = own;
    pattern.overrides[ids[3]!] = createInstrument('Ignorado', 'noise');
    pattern.notes.push(createNote({ trackId: ids[0]!, start: 0, length: 24, pitch: 60 }));
    const out = compile(song);
    const parsed = parse(out.words);
    // 2 pulsos + triángulo + 2 golpes de ruido + 1 de DPCM = 6, luego el override
    expect(parsed.header[6]).toBe(7);
    expect(parsed.notes[0]![5]).toBe(6);
    const base = HEADER + 5 * TRACK_WORDS + 6 * INSTRUMENT_WORDS;
    expect(Array.from(out.words.slice(base, base + 5))).toEqual([2, -1, -1, 7, 3]);
  });

  test('índices estables: pistas, overrides y al final la audición', () => {
    const { song, pattern, ids } = setup();
    expect(compile(song).auditionIndex).toBe(-1);
    pattern.overrides[ids[1]!] = createInstrument('Propio', 'pulse');
    const audition = createInstrument('Prueba', 'triangle');
    const out = compile(song, { audition });
    expect(out.auditionIndex).toBe(7);
    expect(out.words[6]).toBe(8);
  });

  test('los instrumentos DPCM compilan con sample -1 y los kits aportan cada golpe', () => {
    const { song, pattern, ids } = setup();
    pattern.notes.push(createNote({ trackId: ids[4]!, start: 0, length: 24, pitch: 0 }));
    const out = compile(song);
    const parsed = parse(out.words);
    expect(parsed.notes[0]!.slice(3, 6)).toEqual([12, 15, 5]);
    for (let i = 0; i < parsed.header[6]!; i++) {
      const base = HEADER + 5 * TRACK_WORDS + i * INSTRUMENT_WORDS;
      expect(out.words[base + 140]).toBe(-1);
    }
  });

  test('patrón inexistente lanza un error claro', () => {
    expect(() => compilePattern(createSong(), 'nope')).toThrow(/nope/);
  });
});
