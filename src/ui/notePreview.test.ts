import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const sound = vi.hoisted(() => ({
  log: [] as string[],
  playing: false,
  preview: (track: string, pitch: number) => void sound.log.push(`${track} ${pitch}`),
  previewOff: () => void sound.log.push('off'),
  store: { getState: () => ({ playing: sound.playing }) },
}));
vi.mock('../audio/playback', () => ({ playback: sound }));

const { holdNote, keyOff, keyOn, previewEdit, releaseNote, tapNote } = await import('./notePreview');

beforeEach(() => {
  vi.useFakeTimers();
  sound.playing = false;
  sound.log = [];
});
afterEach(() => {
  keyOff();
  vi.runAllTimers();
  vi.useRealTimers();
});

test('una edición suena un momento', () => {
  previewEdit('t', 60);
  expect(sound.log).toEqual(['t 60']);
  vi.advanceTimersByTime(1000);
  expect(sound.log).toEqual(['t 60', 'off']);
});

test('con la canción sonando, una edición no tapa la pista', () => {
  sound.playing = true;
  previewEdit('t', 60);
  vi.advanceTimersByTime(1000);
  expect(sound.log).toEqual([]);
});

test('con la canción sonando, las teclas sí suenan', () => {
  sound.playing = true;
  holdNote('t', 60);
  releaseNote();
  tapNote('t', 61);
  vi.advanceTimersByTime(1000);
  keyOn('t', 62);
  expect(sound.log).toEqual(['t 60', 'off', 't 61', 'off', 't 62']);
});

test('una tecla pulsada tras una edición no la corta el fin de la edición', () => {
  previewEdit('t', 60);
  vi.advanceTimersByTime(100);
  keyOn('u', 62);
  // La nota de la edición se suelta ya: después, soltarla cortaría también la tecla.
  expect(sound.log).toEqual(['t 60', 'off', 'u 62']);
  vi.advanceTimersByTime(5000);
  expect(sound.log).toHaveLength(3);
  keyOff();
  expect(sound.log.at(-1)).toBe('off');
});

test('editar con una tecla pulsada no la corta', () => {
  keyOn('u', 62);
  previewEdit('t', 60);
  tapNote('t', 61);
  vi.advanceTimersByTime(5000);
  expect(sound.log).toEqual(['u 62']);
  keyOff();
  previewEdit('t', 60);
  expect(sound.log).toEqual(['u 62', 'off', 't 60']);
});

test('encadenar dos teclas no suelta la primera', () => {
  keyOn('u', 62);
  keyOn('u', 64);
  expect(sound.log).toEqual(['u 62', 'u 64']);
});
