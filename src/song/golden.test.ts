import { readFileSync, writeFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { compilePattern } from './compile';
import { createInstrument, createNote, createSong } from './factory';

// Mismo fichero que lee crates/engine/tests/golden.rs con el lector de Rust.
const FIXTURE = new URL('./fixtures/compiled-golden.json', import.meta.url);

function goldenWords(): number[] {
  const song = createSong();
  song.bpm = 140;
  song.output = 'tv';
  song.tracks.forEach((track, i) => {
    track.id = `t${i}`;
  });
  const pattern = song.patterns[0]!;
  pattern.bars = 2;
  pattern.overrides.t1 = createInstrument('Propio', 'pulse', {
    volume: { values: [15, 12, 8, 4, 0], loop: 1, release: 3 },
  });
  pattern.notes.push(
    createNote({ trackId: 't0', start: 0, length: 96, pitch: 72 }),
    createNote({ trackId: 't0', start: 0, length: 96, pitch: 76 }),
    createNote({ trackId: 't0', start: 48, length: 96, pitch: 74, velocity: 9 }),
    createNote({ trackId: 't1', start: 24, length: 48, pitch: 64 }),
    createNote({ trackId: 't2', start: 576, length: 96, pitch: 36 }),
    createNote({ trackId: 't3', start: 0, length: 24, pitch: 0 }),
    createNote({ trackId: 't3', start: 96, length: 24, pitch: 1 }),
    createNote({ trackId: 't4', start: 192, length: 48, pitch: 0 }),
    createNote({ trackId: 't4', start: 192, length: 48, pitch: 3 }),
  );
  return Array.from(compilePattern(song, pattern.id).words);
}

test('la canción compilada coincide con la que lee el motor de Rust', () => {
  const words = goldenWords();
  if (process.env.UPDATE_GOLDEN) writeFileSync(FIXTURE, JSON.stringify(words) + '\n');
  expect(words).toEqual(JSON.parse(readFileSync(FIXTURE, 'utf8')));
});
