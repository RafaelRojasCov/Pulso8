import { expect, test } from 'vitest';
import { EDGE, GAP, MAX_LIST_HEIGHT, placeList } from './placeList';

const VIEW = { width: 1280, height: 720 };
const anchor = (top: number, left = 100, width = 64) => ({ top, bottom: top + 24, left, width });

test('con sitio abajo, se abre hacia abajo pegada al botón', () => {
  const p = placeList(anchor(100), { width: 120, height: 200 }, VIEW);
  expect(p.side).toBe('below');
  expect(p.top).toBe(124 + GAP);
  expect(p.maxHeight).toBe(MAX_LIST_HEIGHT);
});

test('sin sitio abajo y con arriba, se abre hacia arriba y termina junto al botón', () => {
  const p = placeList(anchor(660), { width: 120, height: 200 }, VIEW);
  expect(p.side).toBe('above');
  expect(p.top + 200).toBe(660 - GAP);
});

test('si no cabe entera en ningún lado, usa el lado con más sitio y se acorta para desplazarse', () => {
  const p = placeList(anchor(660), { width: 120, height: 900 }, VIEW);
  expect(p.side).toBe('above');
  expect(p.maxHeight).toBe(MAX_LIST_HEIGHT);
  expect(p.top).toBeGreaterThanOrEqual(EDGE);
  const small = placeList(anchor(300), { width: 120, height: 900 }, { width: 1280, height: 400 });
  expect(small.top + small.maxHeight).toBeLessThanOrEqual(400 - EDGE);
});

test('nunca pasa del borde de abajo ni del de arriba', () => {
  for (let top = 0; top <= 700; top += 20) {
    const p = placeList(anchor(top), { width: 120, height: 600 }, VIEW);
    const height = Math.min(600, p.maxHeight);
    expect(p.top).toBeGreaterThanOrEqual(EDGE);
    expect(p.top + height).toBeLessThanOrEqual(VIEW.height - EDGE);
  }
});

test('en horizontal se empuja hacia dentro a izquierda y derecha', () => {
  const right = placeList(anchor(100, 1250), { width: 200, height: 100 }, VIEW);
  expect(right.left + 200).toBe(VIEW.width - EDGE);
  const left = placeList(anchor(100, -20), { width: 200, height: 100 }, VIEW);
  expect(left.left).toBe(EDGE);
});

test('es al menos tan ancha como el botón', () => {
  expect(placeList(anchor(100, 100, 130), { width: 50, height: 100 }, VIEW).minWidth).toBe(130);
});
