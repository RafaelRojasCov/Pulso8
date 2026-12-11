import { readFileSync } from 'node:fs';
import { describe, expect, test, vi } from 'vitest';
import { createEngine } from '../audio/wasm';
import { compilePattern } from './compile';
import { createNote, createSong } from './factory';
import { MAX_NOTES_PER_PATTERN, parseSong, serializeSong } from './file';
import { setStep } from './steps';
import { createStudioStore } from './store';
import type { Song } from './types';

/**
 * Lo que la aplicación deja guardar, lo deja abrir y sonar: el límite de notas por patrón es el
 * mismo en el almacén (al editar), en el archivo (al abrir) y en el motor (al reproducir).
 */

const wasm = readFileSync(new URL('../../public/pulso8.wasm', import.meta.url));

/** Un patrón de 16 compases con `count` notas repartidas por las cinco pistas, todas dentro. */
function fullSong(count: number): Song {
  const song = createSong();
  const pattern = song.patterns[0]!;
  pattern.bars = 16;
  for (let i = 0; i < count; i++) {
    const track = song.tracks[i % song.tracks.length]!;
    const start = Math.floor(i / song.tracks.length) * 3;
    pattern.notes.push(createNote({ trackId: track.id, start, length: 3, pitch: track.kit ? 0 : 60 }));
  }
  return song;
}

describe('notas por patrón', () => {
  test('un patrón en el límite se guarda, se abre y el motor lo acepta', async () => {
    const song = fullSong(MAX_NOTES_PER_PATTERN);
    const parsed = parseSong(serializeSong(song));
    expect(parsed.ok).toBe(true);
    const compiled = compilePattern(song, song.patterns[0]!.id, { loop: true });
    expect(compiled.noteCount).toBe(MAX_NOTES_PER_PATTERN);
    const engine = await createEngine(48000, wasm);
    expect(() => engine.load(compiled.words)).not.toThrow();
    engine.play(0);
    expect(engine.render(4800).left.some((v) => v !== 0)).toBe(true);
  });

  test('el almacén no deja pasar del límite: la edición no se hace y se avisa', () => {
    const onRefused = vi.fn();
    const store = createStudioStore(fullSong(MAX_NOTES_PER_PATTERN), { onRefused });
    const before = store.getState().song;
    store.getState().edit((song) => {
      song.patterns[0]!.notes.push(createNote({ trackId: song.tracks[0]!.id, start: 1, length: 3, pitch: 61 }));
    });
    expect(store.getState().song).toBe(before);
    expect(store.getState().canUndo).toBe(false);
    expect(store.getState().dirty).toBe(false);
    expect(onRefused).toHaveBeenCalledWith('tooManyNotes');
    // Lo que se guardaría sigue abriéndose.
    expect(parseSong(serializeSong(store.getState().song)).ok).toBe(true);
  });

  test('pintar pasos en un patrón lleno tampoco pasa del límite', () => {
    const onRefused = vi.fn();
    const store = createStudioStore(fullSong(MAX_NOTES_PER_PATTERN - 1), { onRefused });
    store.getState().edit((song) => {
      const track = song.tracks[0]!;
      for (let step = 0; step < 4; step++) setStep(song.patterns[0]!, track, 240 + step, true);
    });
    expect(store.getState().song.patterns[0]!.notes).toHaveLength(MAX_NOTES_PER_PATTERN - 1);
    expect(onRefused).toHaveBeenCalledTimes(1);
  });

  test('en el límite se puede seguir editando lo que hay, y quitar notas', () => {
    const onRefused = vi.fn();
    const store = createStudioStore(fullSong(MAX_NOTES_PER_PATTERN), { onRefused });
    store.getState().edit((song) => void (song.patterns[0]!.notes[0]!.pitch = 62));
    store.getState().edit((song) => void song.patterns[0]!.notes.pop());
    expect(store.getState().song.patterns[0]!.notes).toHaveLength(MAX_NOTES_PER_PATTERN - 1);
    expect(store.getState().song.patterns[0]!.notes[0]!.pitch).toBe(62);
    expect(onRefused).not.toHaveBeenCalled();
  });

  test('el archivo rechaza un patrón con más notas que el límite', () => {
    expect(parseSong(serializeSong(fullSong(MAX_NOTES_PER_PATTERN + 1)))).toEqual({ ok: false, reason: 'damaged' });
  });
});
