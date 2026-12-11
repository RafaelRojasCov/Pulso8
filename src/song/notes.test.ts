import { beforeEach, describe, expect, test } from 'vitest';
import { createNote, createPattern, createSong } from './factory';
import {
  changeVelocities,
  clampMove,
  moveNotes,
  nextNoteStart,
  pitchRange,
  removeNotes,
  resizeNotes,
} from './notes';
import type { Note, Pattern } from './types';

const range = { min: 33, max: 108 };
let pattern: Pattern;
const note = (start: number, length: number, pitch: number, velocity = 12) =>
  createNote({ trackId: 't', start, length, pitch, velocity });
const originals = () => structuredClone(pattern.notes);
const bodies = () => pattern.notes.map((n) => [n.start, n.length, n.pitch]);

beforeEach(() => {
  pattern = createPattern('P', 1);
});

test('el rango de cada pista es el del chip o el de su kit', () => {
  const [pulse, , triangle, noise, dpcm] = createSong().tracks;
  expect(pitchRange(pulse!)).toEqual({ min: 33, max: 108 });
  expect(pitchRange(triangle!)).toEqual({ min: 21, max: 108 });
  expect(pitchRange(noise!)).toEqual({ min: 0, max: 1 });
  expect(pitchRange(dpcm!)).toEqual({ min: 0, max: 0 });
});

describe('mover', () => {
  test('aplica el desplazamiento a las notas dadas y deja quietas las demás', () => {
    pattern.notes = [note(0, 24, 60), note(48, 24, 64)];
    const [first] = originals();
    moveNotes(pattern, [first!], 24, 2);
    expect(bodies()).toEqual([[24, 24, 62], [48, 24, 64]]);
  });

  test('parte siempre de las notas originales: repetirlo no acumula', () => {
    pattern.notes = [note(0, 24, 60)];
    const start = originals();
    moveNotes(pattern, start, 24, 2);
    moveNotes(pattern, start, 48, -1);
    expect(bodies()).toEqual([[48, 24, 59]]);
  });

  test('una nota que ya no está se ignora', () => {
    const gone: Note = note(0, 24, 60);
    moveNotes(pattern, [gone], 24, 0);
    expect(pattern.notes).toEqual([]);
  });

  test('el grupo no pasa del tick 0, del final del patrón ni del rango, y conserva sus distancias', () => {
    const group = [note(24, 24, 40), note(96, 24, 100)];
    expect(clampMove(group, -500, -50, range, 384)).toEqual({ ticks: -24, pitch: -7 });
    expect(clampMove(group, 500, 50, range, 384)).toEqual({ ticks: 264, pitch: 8 });
    expect(clampMove(group, 500, 0, range, 384, 6).ticks).toBe(282);
    expect(clampMove(group, 24, 1, range, 384)).toEqual({ ticks: 24, pitch: 1 });
  });

  test('lo que ya estaba fuera puede volver, pero no alejarse', () => {
    const outside = [note(400, 24, 20)];
    expect(clampMove(outside, 24, -1, range, 384)).toEqual({ ticks: 0, pitch: 0 });
    expect(clampMove(outside, -48, 5, range, 384)).toEqual({ ticks: -48, pitch: 5 });
  });
});

describe('alargar', () => {
  test('cambia todas, sin bajar de 6 ni pasar del final del patrón', () => {
    pattern.notes = [note(0, 24, 60), note(336, 30, 60)];
    const start = originals();
    resizeNotes(pattern, start, 48, 384);
    expect(bodies()).toEqual([[0, 72, 60], [336, 48, 60]]);
    resizeNotes(pattern, start, -100, 384);
    expect(bodies()).toEqual([[0, 6, 60], [336, 6, 60]]);
  });

  test('no recorta una que ya se salía del patrón si no se acorta', () => {
    pattern.notes = [note(336, 96, 60)];
    resizeNotes(pattern, originals(), 24, 384);
    expect(bodies()).toEqual([[336, 96, 60]]);
  });
});

test('la fuerza cambia en todas lo mismo, entre 1 y 15', () => {
  pattern.notes = [note(0, 24, 60, 5), note(24, 24, 60, 14)];
  const start = originals();
  changeVelocities(pattern, start, 3);
  expect(pattern.notes.map((n) => n.velocity)).toEqual([8, 15]);
  changeVelocities(pattern, start, -20);
  expect(pattern.notes.map((n) => n.velocity)).toEqual([1, 1]);
});

test('borrar quita solo las notas dadas', () => {
  pattern.notes = [note(0, 24, 60), note(24, 24, 62), note(48, 24, 64)];
  removeNotes(pattern, new Set([pattern.notes[0]!.id, pattern.notes[2]!.id]));
  expect(bodies()).toEqual([[24, 24, 62]]);
});

describe('dónde va la nota que se añade con el teclado', () => {
  test('justo después de las seleccionadas', () => {
    const a = note(0, 36, 60);
    const b = note(24, 48, 60);
    expect(nextNoteStart([a, b], [a, b], 384)).toBe(72);
  });
  test('sin selección, en el primer paso libre', () => {
    expect(nextNoteStart([], [], 384)).toBe(0);
    expect(nextNoteStart([note(0, 48, 60), note(72, 24, 60)], [], 384)).toBe(48);
  });
  test('si no cabe, en ninguna parte', () => {
    const last = note(360, 24, 60);
    expect(nextNoteStart([last], [last], 384)).toBeNull();
    expect(nextNoteStart([note(0, 384, 60)], [], 384)).toBeNull();
  });
});
