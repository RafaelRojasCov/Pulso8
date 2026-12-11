// @vitest-environment happy-dom
import { renderHook } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { NONE, NORMAL, useTransition } from './motion';

test('con «reducir movimiento» no hay animación; sin él, sí', () => {
  let onChange = () => {};
  const query = { matches: true, addEventListener: (_: string, fn: () => void) => (onChange = fn) };
  vi.stubGlobal('matchMedia', () => query);
  expect(renderHook(() => useTransition(NORMAL)).result.current).toBe(NONE);
  query.matches = false;
  onChange();
  expect(renderHook(() => useTransition(NORMAL)).result.current).toBe(NORMAL);
});
