import { es } from '../i18n/es';
import { newId } from './factory';
import type { Pattern } from './types';

export const MIN_BARS = 1;
export const MAX_BARS = 16;

function firstFree(patterns: readonly Pattern[], name: (n: number) => string): string {
  const taken = new Set(patterns.map((p) => p.name));
  let n = 1;
  while (taken.has(name(n))) n++;
  return name(n);
}

/** «Patrón N» con el primer número libre. */
export function newPatternName(patterns: readonly Pattern[]): string {
  return firstFree(patterns, es.patterns.defaultName);
}

/** Copia con ids propios y un nombre libre. */
export function copyPattern(pattern: Pattern, patterns: readonly Pattern[]): Pattern {
  return {
    ...structuredClone(pattern),
    id: newId(),
    name: firstFree(patterns, (n) => es.patterns.copyName(pattern.name, n)),
    notes: pattern.notes.map((note) => ({ ...note, id: newId() })),
  };
}

/** El patrón que pasa a verse al eliminar `id`: el siguiente o, si era el último, el anterior. */
export function neighbourPattern(patterns: readonly Pattern[], id: string): Pattern | undefined {
  const index = patterns.findIndex((p) => p.id === id);
  return patterns[index + 1] ?? patterns[index - 1];
}
