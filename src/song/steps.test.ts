import { beforeEach, describe, expect, test } from 'vitest';
import { createNote, createSong } from './factory';
import { isGridCompatible, rowNotes, setStep, stepMarks, toggleStep } from './steps';
import type { Pattern, Song, Track } from './types';

let song: Song;
let pattern: Pattern;
let lead: Track;
let noise: Track;

beforeEach(() => {
  song = createSong();
  pattern = song.patterns[0]!;
  lead = song.tracks[0]!;
  noise = song.tracks[3]!;
});

const add = (track: Track, start: number, length: number, pitch: number) =>
  pattern.notes.push(createNote({ trackId: track.id, start, length, pitch }));
const summary = () => pattern.notes.map((n) => [n.trackId, n.start, n.length, n.pitch, n.velocity]);

describe('toggleStep', () => {
  test('pone una nota de un paso en la altura base, con fuerza 12', () => {
    toggleStep(pattern, lead, 5);
    expect(summary()).toEqual([[lead.id, 120, 24, lead.basePitch, 12]]);
  });

  test('otra vez la quita', () => {
    toggleStep(pattern, lead, 5);
    toggleStep(pattern, lead, 5);
    expect(pattern.notes).toEqual([]);
  });

  test('quita todas las que empiezan dentro del paso, y solo esas', () => {
    add(lead, 24, 24, 72);
    add(lead, 47, 6, 60);
    add(lead, 48, 24, 72);
    add(lead, 0, 96, 72);
    add(noise, 24, 24, 0);
    toggleStep(pattern, lead, 1);
    expect(pattern.notes.map((n) => [n.trackId, n.start])).toEqual([
      [lead.id, 48],
      [lead.id, 0],
      [noise.id, 24],
    ]);
  });

  test('en batería, cada fila es independiente', () => {
    toggleStep(pattern, noise, 2, 0);
    toggleStep(pattern, noise, 2, 1);
    expect(summary()).toEqual([
      [noise.id, 48, 24, 0, 12],
      [noise.id, 48, 24, 1, 12],
    ]);
    toggleStep(pattern, noise, 2, 0);
    expect(summary()).toEqual([[noise.id, 48, 24, 1, 12]]);
  });

  test('setStep no duplica ni falla si el paso ya está como se pide', () => {
    setStep(pattern, lead, 3, true);
    setStep(pattern, lead, 3, true);
    expect(pattern.notes).toHaveLength(1);
    setStep(pattern, lead, 3, false);
    setStep(pattern, lead, 3, false);
    expect(pattern.notes).toHaveLength(0);
  });
});

describe('isGridCompatible', () => {
  test('una fila vacía lo es', () => {
    expect(isGridCompatible(pattern, lead)).toBe(true);
    expect(isGridCompatible(pattern, noise, 1)).toBe(true);
  });

  test('melódica: pasos enteros en la altura base', () => {
    add(lead, 48, 24, lead.basePitch);
    expect(isGridCompatible(pattern, lead)).toBe(true);
  });

  test.each([
    ['larga', 48, 48, 72],
    ['corta', 48, 12, 72],
    ['de otra altura', 48, 24, 74],
    ['fuera de la rejilla', 50, 24, 72],
  ])('melódica: una nota %s la hace incompatible', (_, start, length, pitch) => {
    add(lead, start, length, pitch);
    expect(isGridCompatible(pattern, lead)).toBe(false);
  });

  test('batería: importa dónde empieza, no cuánto dura, y solo las notas de su fila', () => {
    add(noise, 24, 96, 0);
    add(noise, 30, 24, 1);
    expect(isGridCompatible(pattern, noise, 0)).toBe(true);
    expect(isGridCompatible(pattern, noise, 1)).toBe(false);
  });

  test('las notas de otras pistas no cuentan', () => {
    add(song.tracks[1]!, 7, 99, 50);
    expect(isGridCompatible(pattern, lead)).toBe(true);
  });
});

describe('stepMarks', () => {
  test('marca los pasos encendidos y, aparte, los que no van a sonar', () => {
    toggleStep(pattern, noise, 0, 0);
    toggleStep(pattern, noise, 0, 1);
    toggleStep(pattern, noise, 3, 1);
    const all = pattern.notes.filter((n) => n.trackId === noise.id);
    expect(stepMarks(all, noise, 4, 96, 0)).toBe('#...');
    expect(stepMarks(all, noise, 4, 96, 1)).toBe('x..#');
  });

  test('lo que queda fuera del patrón no aparece', () => {
    toggleStep(pattern, lead, 20);
    expect(stepMarks(rowNotes(pattern.notes, lead), lead, 16, 384)).toBe('.'.repeat(16));
  });
});
