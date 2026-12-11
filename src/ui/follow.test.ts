import { describe, expect, test } from 'vitest';
import { followScroll } from './follow';

describe('followScroll', () => {
  test('mientras el cabezal se ve, no mueve nada', () => {
    expect(followScroll(0, 0, 400)).toBeNull();
    expect(followScroll(399, 0, 400)).toBeNull();
    expect(followScroll(500, 500, 400)).toBeNull();
  });

  test('al llegar al borde derecho pasa página: el cabezal queda cerca del izquierdo', () => {
    expect(followScroll(400, 0, 400)).toBe(376);
    expect(followScroll(1130, 376, 400)).toBe(1106);
  });

  test('al volver a empezar regresa al principio', () => {
    expect(followScroll(2, 800, 400)).toBe(0);
    expect(followScroll(0, 5, 400)).toBe(0);
  });

  test('nunca deja el cabezal fuera de la vista, aunque sea estrecha', () => {
    for (const visible of [10, 60, 400]) {
      for (const x of [0, 5, 95, 1000]) {
        const left = followScroll(x, 300, visible) ?? 300;
        expect(x - left).toBeGreaterThanOrEqual(0);
        expect(x - left).toBeLessThan(visible);
      }
    }
  });

  test('sin sitio para ver nada, no hace nada', () => {
    expect(followScroll(100, 0, 0)).toBeNull();
    expect(followScroll(100, 0, -50)).toBeNull();
  });
});
