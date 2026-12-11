// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MotionGlobalConfig } from 'motion/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { es } from '../../i18n/es';
import { createSong } from '../../song/factory';
import { useStudio } from '../../song/store';
import { VolumeKnob } from './VolumeKnob';

MotionGlobalConfig.skipAnimations = true;

const studio = () => useStudio.getState();
const volume = () => studio().song.tracks[0]!.volume;

/** El mando de la primera pista, siempre con la pista al día, como en la cuadrícula. */
function Harness() {
  const track = useStudio((s) => s.song.tracks[0]!);
  return <VolumeKnob track={track} color="#3cbcfc" />;
}

const knob = () => screen.getByRole('slider', { name: es.grid.volume('Melodía') });
const press = (key: string, repeat = false) => {
  fireEvent.keyDown(knob(), { key, repeat });
};
const release = (key: string) => fireEvent.keyUp(knob(), { key });
/** Pulsa y suelta una tecla. */
const tap = (key: string) => {
  press(key);
  release(key);
};
const undo = () => act(() => studio().undo());
/** Lo que marca el mando; durante un gesto, la canción se pone al día una vez por cuadro. */
/** Sin normalizar: el valor lleva un espacio que no se parte entre el número y el %. */
const exact = { normalizer: (text: string) => text };
const shown = () => Number(knob().getAttribute('aria-valuenow'));

beforeEach(() => {
  studio().replaceSong(createSong());
  render(<Harness />);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

test('es un control deslizante con nombre y el valor en %', () => {
  expect(knob().getAttribute('aria-valuenow')).toBe('100');
  expect(knob().getAttribute('aria-valuemin')).toBe('0');
  expect(knob().getAttribute('aria-valuemax')).toBe('100');
  expect(knob().getAttribute('aria-valuetext')).toBe('100 %');
  expect(knob().tabIndex).toBe(0);
});

describe('con el teclado', () => {
  test('flechas, Re Pág/Av Pág, Inicio y Fin', () => {
    tap('ArrowDown');
    expect(volume()).toBe(99);
    tap('ArrowLeft');
    expect(volume()).toBe(98);
    tap('PageDown');
    expect(volume()).toBe(88);
    tap('ArrowUp');
    tap('ArrowRight');
    tap('PageUp');
    expect(volume()).toBe(100);
    tap('PageUp');
    expect(volume()).toBe(100);
    tap('Home');
    expect(volume()).toBe(0);
    tap('ArrowDown');
    expect(volume()).toBe(0);
    tap('End');
    expect(volume()).toBe(100);
    expect(knob().getAttribute('aria-valuetext')).toBe('100 %');
  });

  test('cada pulsación es un paso de deshacer; una tecla mantenida, uno solo', () => {
    tap('PageDown');
    tap('PageDown');
    press('ArrowDown');
    for (let i = 0; i < 5; i++) press('ArrowDown', true);
    release('ArrowDown');
    expect(volume()).toBe(74);
    undo();
    expect(volume()).toBe(80);
    undo();
    expect(volume()).toBe(90);
    undo();
    expect(volume()).toBe(100);
    expect(studio().canUndo).toBe(false);
  });

  test('con Cmd o Ctrl las teclas no son del mando', () => {
    fireEvent.keyDown(knob(), { key: 'ArrowDown', metaKey: true });
    fireEvent.keyDown(knob(), { key: 'Home', ctrlKey: true });
    expect(volume()).toBe(100);
  });
});

describe('con el ratón', () => {
  const down = (y: number, altKey = false) => fireEvent.pointerDown(knob(), { button: 0, pointerId: 1, clientY: y, altKey });
  const move = (y: number, altKey = false) => fireEvent.pointerMove(knob(), { pointerId: 1, clientY: y, altKey });
  const up = () => fireEvent.pointerUp(knob(), { pointerId: 1 });

  test('arrastrar hacia abajo baja y hacia arriba sube; todo el arrastre es un paso de deshacer', () => {
    down(100);
    move(130);
    move(175);
    expect(shown()).toBe(50);
    // Mientras se arrastra se ve el valor.
    expect(screen.getByText(es.grid.percent(50), exact)).toBeTruthy();
    move(160);
    up();
    expect(volume()).toBe(60);
    expect(screen.queryByText(es.grid.percent(60), exact)).toBeNull();
    undo();
    expect(volume()).toBe(100);
    expect(studio().canUndo).toBe(false);
  });

  test('no pasa de 0 ni de 100', () => {
    down(100);
    move(400);
    expect(shown()).toBe(0);
    move(-400);
    up();
    expect(volume()).toBe(100);
  });

  test('con Alt va diez veces más fino, sin saltar al pulsarlo', () => {
    down(100);
    move(115);
    expect(shown()).toBe(90);
    move(115, true);
    move(190, true);
    up();
    expect(volume()).toBe(85);
  });

  test('un clic sin mover no deja nada que deshacer', () => {
    down(100);
    up();
    expect(studio().canUndo).toBe(false);
  });

  test('doble clic vuelve a 100 % en un paso de deshacer', () => {
    tap('Home');
    fireEvent.doubleClick(knob());
    expect(volume()).toBe(100);
    undo();
    expect(volume()).toBe(0);
  });

  test('la rueda sube y baja, y un giro seguido es un paso de deshacer', () => {
    vi.useFakeTimers();
    const wheel = (deltaY: number) => fireEvent.wheel(knob(), { deltaY });
    wheel(100);
    wheel(100);
    expect(shown()).toBe(90);
    wheel(-20);
    act(() => vi.advanceTimersByTime(500));
    expect(volume()).toBe(91);
    wheel(40);
    wheel(40);
    act(() => vi.advanceTimersByTime(500));
    expect(volume()).toBe(87);
    undo();
    expect(volume()).toBe(91);
    undo();
    expect(volume()).toBe(100);
  });

  test('una tecla en cualquier sitio cierra el giro de rueda: deshacer funciona al momento', () => {
    fireEvent.wheel(knob(), { deltaY: 200 });
    expect(volume()).toBe(90);
    fireEvent.keyDown(window, { key: 'z', metaKey: true });
    undo();
    expect(volume()).toBe(100);
  });
});
