import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

const css = readFileSync(new URL('./theme.css', import.meta.url), 'utf8');

function color(name: string): string {
  const match = css.match(new RegExp(`--color-${name}:\\s*(#[0-9a-f]{6})\\b`, 'i'));
  if (!match) throw new Error(`Falta --color-${name}`);
  return match[1]!;
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const c = parseInt(hex.slice(at, at + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [x, y] = [luminance(color(a)), luminance(color(b))];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

const SURFACES = ['sunken', 'ground', 'panel', 'raised', 'raised-hover'];
const KINDS = ['pulse-1', 'pulse-2', 'triangle', 'noise', 'dpcm'];

describe('contraste WCAG AA', () => {
  test.each(SURFACES.flatMap((s) => ['ink', 'ink-soft'].map((t) => [t, s] as const)))(
    'texto %s sobre %s: 4,5 o más',
    (text, surface) => expect(contrast(text, surface)).toBeGreaterThanOrEqual(4.5),
  );

  test.each(['accent', 'accent-hover', ...KINDS])('texto on-color sobre %s: 4,5 o más', (fill) =>
    expect(contrast('on-color', fill)).toBeGreaterThanOrEqual(4.5),
  );

  test.each(SURFACES.flatMap((s) => [...KINDS, 'accent', 'edge', 'focus'].map((c) => [c, s] as const)))(
    'control %s sobre %s: 3 o más',
    (control, surface) => expect(contrast(control, surface)).toBeGreaterThanOrEqual(3),
  );
});
