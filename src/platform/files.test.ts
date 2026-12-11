import { describe, expect, test } from 'vitest';
import { songFileName } from './files';

describe('songFileName', () => {
  test('añade la extensión', () => {
    expect(songFileName('Bosque')).toBe('Bosque.pulso8');
  });

  test('quita lo que algún sistema no admite en un nombre', () => {
    expect(songFileName('a<b>c:d"e/f\\g|h?i*j')).toBe('a-b-c-d-e-f-g-h-i-j.pulso8');
    expect(songFileName('línea\nnueva\u0000')).not.toMatch(/[\u0000-\u001f]/);
  });

  test('no deja nombres vacíos, ocultos ni con punto o espacio al final', () => {
    expect(songFileName('')).toBe('Sin título.pulso8');
    expect(songFileName('   ')).toBe('Sin título.pulso8');
    expect(songFileName('...')).toBe('Sin título.pulso8');
    expect(songFileName('.oculto')).toBe('oculto.pulso8');
    expect(songFileName('Hola. ')).toBe('Hola.pulso8');
  });

  test('evita los nombres reservados de Windows', () => {
    for (const reserved of ['CON', 'nul', 'COM1', 'lpt9', 'Aux.']) {
      expect(songFileName(reserved)).toBe(`${reserved.replace(/\.$/, '')}_.pulso8`);
    }
    expect(songFileName('Consola')).toBe('Consola.pulso8');
  });

  test('limita el largo', () => {
    expect(songFileName('x'.repeat(500)).length).toBeLessThanOrEqual(100 + '.pulso8'.length);
  });
});
