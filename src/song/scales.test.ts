import { describe, expect, test } from 'vitest';
import { inScale } from './scales';

describe('inScale', () => {
  test('Do mayor deja fuera las alteradas', () => {
    const major = { root: 0, kind: 'major' as const };
    expect([60, 62, 64, 65, 67, 69, 71, 72].every((p) => inScale(p, major))).toBe(true);
    expect([61, 63, 66, 68, 70].some((p) => inScale(p, major))).toBe(false);
  });
  test('respeta la tónica y las octavas', () => {
    const aMinor = { root: 9, kind: 'minor' as const };
    expect(inScale(9, aMinor)).toBe(true);
    expect(inScale(0, aMinor)).toBe(true);
    expect(inScale(1, aMinor)).toBe(false);
    expect(inScale(3, aMinor)).toBe(false);
  });
  test('la cromática lo admite todo', () => {
    expect(inScale(61, { root: 5, kind: 'chromatic' })).toBe(true);
  });
});
