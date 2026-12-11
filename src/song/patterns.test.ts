import { expect, test } from 'vitest';
import { createInstrument, createNote, createPattern } from './factory';
import { copyPattern, neighbourPattern, newPatternName } from './patterns';

test('el nombre nuevo usa el primer número libre', () => {
  expect(newPatternName([])).toBe('Patrón 1');
  expect(newPatternName([createPattern('Patrón 1', 1), createPattern('Estribillo', 1)])).toBe('Patrón 2');
  expect(newPatternName([createPattern('Patrón 2', 1)])).toBe('Patrón 1');
});

test('duplicar conserva la música con ids propios y un nombre libre', () => {
  const original = createPattern('Verso', 4);
  original.notes.push(createNote({ trackId: 't', start: 24, length: 48, pitch: 60 }));
  original.overrides.t = createInstrument('Pulso', 'pulse');
  const copy = copyPattern(original, [original]);
  expect(copy).toEqual({
    ...original,
    id: expect.any(String),
    name: 'Verso (copia)',
    notes: [{ ...original.notes[0], id: expect.any(String) }],
  });
  expect(copy.id).not.toBe(original.id);
  expect(copy.notes[0]!.id).not.toBe(original.notes[0]!.id);
  expect(copy.overrides.t).not.toBe(original.overrides.t);
  expect(copyPattern(original, [original, copy]).name).toBe('Verso (copia 2)');
});

test('al eliminar se pasa al siguiente o, si era el último, al anterior', () => {
  const all = ['a', 'b', 'c'].map((name) => createPattern(name, 1));
  expect(neighbourPattern(all, all[0]!.id)).toBe(all[1]);
  expect(neighbourPattern(all, all[2]!.id)).toBe(all[1]);
  expect(neighbourPattern([all[0]!], all[0]!.id)).toBeUndefined();
});
