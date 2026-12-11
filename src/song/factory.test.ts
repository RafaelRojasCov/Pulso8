import { expect, test } from 'vitest';
import { createNote, createPattern, createSong, newId } from './factory';

test('canción nueva: cinco pistas fijas y un patrón de un compás', () => {
  const song = createSong();
  expect(song.title).toBe('Sin título');
  expect([song.bpm, song.beatsPerBar, song.scale, song.output]).toEqual([
    120,
    4,
    { root: 0, kind: 'major' },
    'clean',
  ]);
  expect(song.tracks.map((t) => [t.name, t.kind, t.basePitch, t.volume])).toEqual([
    ['Melodía', 'pulse', 72, 100],
    ['Armonía', 'pulse', 64, 100],
    ['Bajo', 'triangle', 36, 100],
    ['Ruido', 'noise', 0, 100],
    ['Samples', 'dpcm', 0, 100],
  ]);
  expect(song.tracks[3]!.kit!.map((h) => h.name)).toEqual(['Caja de ruido', 'Hi-hat']);
  expect(song.tracks[4]!.kit![0]).toMatchObject({ name: 'Bombo', instrument: { sampleId: 'bombo' } });
  expect(song.tracks[0]!.instrument!.name).toBe('Héroe');
  expect(song.tracks[2]!.instrument!.name).toBe('Bajo redondo');
  expect(song.patterns.map((p) => [p.name, p.bars])).toEqual([['Patrón 1', 1]]);
});

test('los ids son únicos y las notas nuevas suenan a tope', () => {
  expect(newId()).not.toBe(newId());
  expect(createPattern('X', 2)).toMatchObject({ name: 'X', bars: 2, notes: [], overrides: {} });
  expect(createNote({ trackId: 't', start: 0, length: 1, pitch: 60 }).velocity).toBe(15);
});

test('dos canciones no comparten instrumentos', () => {
  expect(createSong().tracks[0]!.instrument).not.toBe(createSong().tracks[0]!.instrument);
});
