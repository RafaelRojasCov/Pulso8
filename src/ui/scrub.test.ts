import { describe, expect, test } from 'vitest';
import type { TransportStatus } from '../audio/playback';
import { barTicks, createScrubber, describeTick, keyToTick, pixelToTick, scrub } from './scrub';

describe('pixelToTick', () => {
  const base = { pixelsPerTick: 2, grid: 24, free: false, max: 384 };

  test('se ajusta al paso más cercano', () => {
    expect(pixelToTick(0, base)).toBe(0);
    expect(pixelToTick(23, base)).toBe(0); // 11,5 ticks: más cerca del 0
    expect(pixelToTick(25, base)).toBe(24); // 12,5 ticks
    expect(pixelToTick(48, base)).toBe(24);
    expect(pixelToTick(100, base)).toBe(48);
    expect(pixelToTick(384, base)).toBe(192);
  });

  test('con Alt va al tick, sin ajuste', () => {
    expect(pixelToTick(23, { ...base, free: true })).toBe(12); // 11,5 -> 12
    expect(pixelToTick(25, { ...base, free: true })).toBe(13);
    expect(pixelToTick(101, { ...base, free: true })).toBe(51);
  });

  test('con otra división (el ajuste del piano roll) usa esa', () => {
    expect(pixelToTick(100, { ...base, grid: 48 })).toBe(48);
    expect(pixelToTick(150, { ...base, grid: 48 })).toBe(96);
    expect(pixelToTick(100, { ...base, grid: 96 })).toBe(96);
  });

  test('nunca sale del inicio ni del final del patrón', () => {
    expect(pixelToTick(-500, base)).toBe(0);
    expect(pixelToTick(-500, { ...base, free: true })).toBe(0);
    expect(pixelToTick(99_999, base)).toBe(384);
    expect(pixelToTick(99_999, { ...base, free: true })).toBe(384);
    // Un final que no es múltiplo de la división: el tope manda.
    expect(pixelToTick(99_999, { ...base, max: 100 })).toBe(100);
  });

  test('lo que no es un número va al principio', () => {
    expect(pixelToTick(Number.NaN, base)).toBe(0);
    expect(pixelToTick(10, { ...base, pixelsPerTick: 0 })).toBe(0);
  });
});

describe('keyToTick', () => {
  const o = { tick: 96, grid: 24, bar: 384, max: 1536, shift: false, alt: false };

  test('las flechas mueven un paso', () => {
    expect(keyToTick('ArrowRight', o)).toBe(120);
    expect(keyToTick('ArrowLeft', o)).toBe(72);
    expect(keyToTick('ArrowUp', o)).toBe(120);
    expect(keyToTick('ArrowDown', o)).toBe(72);
  });

  test('con Mayús, un compás; con Alt, un tick', () => {
    expect(keyToTick('ArrowRight', { ...o, shift: true })).toBe(384);
    expect(keyToTick('ArrowLeft', { ...o, shift: true, tick: 400 })).toBe(384);
    expect(keyToTick('ArrowLeft', { ...o, shift: true, tick: 384 })).toBe(0);
    expect(keyToTick('ArrowRight', { ...o, alt: true })).toBe(97);
    expect(keyToTick('ArrowLeft', { ...o, alt: true })).toBe(95);
  });

  test('desde un punto entre dos divisiones va a la siguiente o a la anterior, no se salta ninguna', () => {
    expect(keyToTick('ArrowRight', { ...o, tick: 100.7 })).toBe(120);
    expect(keyToTick('ArrowLeft', { ...o, tick: 100.7 })).toBe(96);
    expect(keyToTick('ArrowRight', { ...o, tick: 119.9999999999 })).toBe(144);
    expect(keyToTick('ArrowRight', { ...o, tick: 100.7, alt: true })).toBe(101);
    expect(keyToTick('ArrowLeft', { ...o, tick: 100.7, alt: true })).toBe(100);
  });

  test('Inicio y Fin van a los extremos', () => {
    expect(keyToTick('Home', o)).toBe(0);
    expect(keyToTick('End', o)).toBe(1536);
  });

  test('no pasa del inicio ni del final', () => {
    expect(keyToTick('ArrowLeft', { ...o, tick: 0 })).toBe(0);
    expect(keyToTick('ArrowLeft', { ...o, tick: 10 })).toBe(0);
    expect(keyToTick('ArrowRight', { ...o, tick: 1536 })).toBe(1536);
    expect(keyToTick('ArrowRight', { ...o, tick: 1530, shift: true })).toBe(1536);
  });

  test('las demás teclas no son suyas', () => {
    for (const key of ['a', 'Enter', ' ', 'Tab', 'PageUp', 'Escape']) expect(keyToTick(key, o)).toBeNull();
  });
});

test('describeTick da el tiempo del temporizador y la posición musical', () => {
  // 120 ppm: un compás de 4/4 son 2 s.
  const text = describeTick(384 + 96 + 24, 120, 4);
  expect(text.time).toBe('00:02.625');
  expect(text.musical).toBe('02.2.2');
  expect(text.spoken).toBe('00:02.625, compás 2, tiempo 2, paso 2');
  expect(describeTick(0, 120, 3).spoken).toBe('00:00.000, compás 1, tiempo 1, paso 1');
  expect(barTicks(3)).toBe(288);
});

describe('el arrastre según el estado', () => {
  function setup(status: TransportStatus) {
    const seeks: number[] = [];
    const states: (number | null)[] = [];
    const scrubber = createScrubber({
      seek: (tick) => seeks.push(tick),
      status: () => status,
      store: { setState: (state) => void states.push((state as { tick: number | null }).tick) },
    });
    return { scrubber, seeks, states };
  }

  test('parado: cada cambio deja el cabezal en pausa en ese punto, al momento', () => {
    const { scrubber, seeks, states } = setup('stopped');
    scrubber.begin(96);
    scrubber.move(96); // mismo sitio: nada
    scrubber.move(120);
    scrubber.move(144);
    expect(seeks).toEqual([96, 120, 144]);
    scrubber.end();
    expect(seeks).toEqual([96, 120, 144]);
    expect(states).toEqual([96, 120, 144, null]);
    expect(scrubber.dragging).toBe(false);
  });

  test('en pausa: también se mueve el punto de pausa mientras se arrastra', () => {
    const { scrubber, seeks } = setup('paused');
    scrubber.begin(48);
    scrubber.move(72);
    scrubber.end();
    expect(seeks).toEqual([48, 72]);
  });

  test('sonando: no salta mientras se arrastra, y al soltar salta una sola vez al último punto', () => {
    const { scrubber, seeks, states } = setup('playing');
    scrubber.begin(96);
    scrubber.move(120);
    scrubber.move(240);
    expect(seeks).toEqual([]);
    expect(states).toEqual([96, 120, 240]);
    scrubber.end();
    expect(seeks).toEqual([240]);
    expect(states.at(-1)).toBeNull();
  });

  test('un clic sonando (sin mover) salta al soltar', () => {
    const { scrubber, seeks } = setup('playing');
    scrubber.begin(192);
    scrubber.end();
    expect(seeks).toEqual([192]);
  });

  test('cancelar sonando no salta; sin arrastre, nada hace nada', () => {
    const { scrubber, seeks, states } = setup('playing');
    scrubber.move(10);
    scrubber.end();
    scrubber.cancel();
    expect(seeks).toEqual([]);
    expect(states).toEqual([]);
    scrubber.begin(96);
    scrubber.move(120);
    scrubber.cancel();
    expect(seeks).toEqual([]);
    expect(states.at(-1)).toBeNull();
    scrubber.end();
    expect(seeks).toEqual([]);
  });

  test('un arrastre nuevo empieza limpio', () => {
    const { scrubber, seeks } = setup('paused');
    scrubber.begin(24);
    scrubber.end();
    scrubber.begin(24);
    scrubber.end();
    expect(seeks).toEqual([24, 24]);
  });
});

test('por defecto el arrastre se publica en el almacén que comparten las vistas', () => {
  expect(scrub.getState().tick).toBeNull();
  const scrubber = createScrubber({ seek: () => {}, status: () => 'paused' });
  scrubber.begin(48);
  expect(scrub.getState().tick).toBe(48);
  scrubber.end();
  expect(scrub.getState().tick).toBeNull();
});
