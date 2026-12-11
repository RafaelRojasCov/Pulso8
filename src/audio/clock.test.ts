import { describe, expect, test } from 'vitest';
import { formatMusical, formatTime } from './clock';
import { loopLength } from './renderLoop';
import { ticksToSeconds } from './playback';

describe('formatTime', () => {
  test('mm:ss.mmm con ceros a la izquierda', () => {
    expect(formatTime(0)).toBe('00:00.000');
    expect(formatTime(6.857)).toBe('00:06.857');
    expect(formatTime(75.5)).toBe('01:15.500');
  });

  test('redondea al milisegundo, y 59,9996 s sube al minuto', () => {
    expect(formatTime(1.2344)).toBe('00:01.234');
    expect(formatTime(1.2346)).toBe('00:01.235');
    expect(formatTime(59.9996)).toBe('01:00.000');
    expect(formatTime(0.0004)).toBe('00:00.000');
  });

  test('más de 60 minutos sigue contando minutos', () => {
    expect(formatTime(3600)).toBe('60:00.000');
    expect(formatTime(7325.25)).toBe('122:05.250');
  });

  test('valores raros dan cero', () => {
    expect(formatTime(-1)).toBe('00:00.000');
    expect(formatTime(Number.NaN)).toBe('00:00.000');
    expect(formatTime(Number.POSITIVE_INFINITY)).toBe('00:00.000');
  });
});

describe('formatMusical', () => {
  test('compás.tiempo.paso desde 1', () => {
    expect(formatMusical(0, 4)).toBe('01.1.1');
    expect(formatMusical(24, 4)).toBe('01.1.2');
    expect(formatMusical(96, 4)).toBe('01.2.1');
    expect(formatMusical(4 * 96, 4)).toBe('02.1.1');
    expect(formatMusical(3 * 96 + 72 + 23.9, 3)).toBe('02.1.4');
  });
});

describe('la duración mostrada es la del WAV exportado', () => {
  for (const sampleRate of [44_100, 48_000]) {
    test(`a ${sampleRate} Hz, en varios tempos y compases`, () => {
      for (const bpm of [60, 90, 120, 128, 133, 140, 173, 240]) {
        for (const beatsPerBar of [3, 4]) {
          for (const bars of [1, 2, 4, 7, 16]) {
            const ticks = bars * beatsPerBar * 96;
            const shown = ticksToSeconds(ticks, bpm);
            const exported = loopLength(ticks, bpm, sampleRate) / sampleRate;
            expect(Math.abs(shown - exported), `${bars}x${beatsPerBar} a ${bpm}`).toBeLessThanOrEqual(0.5 / sampleRate + 1e-12);
            // El WAV dura un número entero de muestras: al milisegundo puede caer en el vecino.
            const ms = (text: string) => Number(text.slice(0, 2)) * 60_000 + Number(text.slice(3, 5)) * 1000 + Number(text.slice(6));
            expect(Math.abs(ms(formatTime(shown)) - ms(formatTime(exported)))).toBeLessThanOrEqual(1);
          }
        }
      }
    });
  }

  test('4 compases 4/4 a 140: 00:06.857', () => {
    expect(formatTime(ticksToSeconds(4 * 4 * 96, 140))).toBe('00:06.857');
  });
});
