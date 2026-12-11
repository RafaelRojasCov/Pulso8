// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MotionGlobalConfig } from 'motion/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { es } from '../../i18n/es';
import { createNote, createPattern, createSong } from '../../song/factory';
import { useStudio } from '../../song/store';

const sound = vi.hoisted(() => ({ preview: vi.fn(), previewOff: vi.fn(), onFrame: () => () => {} }));
vi.mock('../../audio/playback', () => ({ playback: sound }));

MotionGlobalConfig.skipAnimations = true;
const { PianoRoll } = await import('./PianoRoll');
const { noteLength, useRollView } = await import('./rollView');

const studio = () => useStudio.getState();
const pattern = () => studio().song.patterns.find((p) => p.id === studio().selectedPatternId)!;
const notes = () => pattern().notes.map((n) => [n.start, n.length, n.pitch]);
const lanes = () => screen.getByTestId('lanes');
const roll = () => screen.getByRole('application');
const els = () => [...document.querySelectorAll<HTMLElement>('[data-note]')];
const chosen = () => els().filter((el) => el.getAttribute('aria-pressed') === 'true').map((el) => el.dataset.note);

// Sin medidas reales, la zona de notas empieza en (0, 0): un paso mide 24 px y una fila, 14.
const x = (tick: number) => tick;
const y = (pitch: number) => (108 - pitch) * 14 + 7;
const point = (tick: number, pitch: number) => ({ clientX: x(tick), clientY: y(pitch), pointerId: 1, button: 0 });
const press = (el: Element, tick: number, pitch: number, init = {}) => fireEvent.pointerDown(el, { ...point(tick, pitch), ...init });
const move = (tick: number, pitch: number, init = {}) => fireEvent.pointerMove(lanes(), { ...point(tick, pitch), ...init });
const drop = () => fireEvent.pointerUp(lanes(), { pointerId: 1 });
const key = (name: string, init = {}) => fireEvent.keyDown(document.activeElement!, { key: name, ...init });

function put(...list: [start: number, length: number, pitch: number, velocity?: number][]) {
  act(() =>
    studio().edit((song) => {
      for (const [start, length, pitch, velocity = 15] of list) {
        song.patterns[0]!.notes.push(createNote({ trackId: studio().selectedTrackId, start, length, pitch, velocity }));
      }
    }),
  );
}
const choose = (track: number) => act(() => studio().selectTrack(studio().song.tracks[track]!.id));

beforeEach(() => {
  vi.clearAllMocks();
  noteLength.set(24);
  useRollView.setState({ fit: 24, chosen: null });
  studio().replaceSong(createSong());
  studio().selectTrack(studio().song.tracks[0]!.id);
  render(<PianoRoll />);
});
afterEach(cleanup);

describe('con el ratón', () => {
  test('un clic pone una nota en la casilla, suena y queda elegida', () => {
    press(lanes(), 60, 72);
    drop();
    expect(notes()).toEqual([[48, 24, 72]]);
    expect(pattern().notes[0]!.velocity).toBe(12);
    expect(chosen()).toHaveLength(1);
    expect(sound.preview).toHaveBeenCalledExactlyOnceWith(studio().song.tracks[0]!.id, 72, { velocity: 12 });
  });

  test('arrastrar al ponerla la alarga, en un solo paso, y la siguiente dura lo mismo', () => {
    press(lanes(), 5, 72);
    move(40, 72);
    move(80, 72);
    drop();
    expect(notes()).toEqual([[0, 96, 72]]);
    press(lanes(), 200, 74);
    drop();
    expect(notes()[1]).toEqual([192, 96, 74]);
    act(() => studio().undo());
    act(() => studio().undo());
    expect(notes()).toEqual([]);
    expect(studio().canUndo).toBe(false);
  });

  test('Alt pone con ajuste fino, y la nota no se sale del patrón', () => {
    noteLength.set(48);
    press(lanes(), 377, 72, { altKey: true });
    drop();
    expect(notes()).toEqual([[372, 12, 72]]);
  });

  test('arrastrar una nota la mueve; parte de lo elegido se mueve con ella', () => {
    put([0, 24, 60], [48, 24, 64], [96, 24, 67]);
    press(els()[0]!, 5, 60);
    drop();
    press(els()[1]!, 50, 64, { shiftKey: true });
    press(els()[1]!, 50, 64);
    move(75, 66);
    drop();
    expect(notes()).toEqual([[24, 24, 62], [72, 24, 66], [96, 24, 67]]);
    expect(sound.preview).toHaveBeenLastCalledWith(studio().song.tracks[0]!.id, 66, expect.anything());
    act(() => studio().undo());
    expect(notes()[0]).toEqual([0, 24, 60]);
  });

  test('el grupo no pasa del principio ni del rango del chip', () => {
    put([24, 24, 34], [96, 24, 40]);
    press(els()[0]!, 30, 34);
    drop();
    press(els()[1]!, 100, 40, { shiftKey: true });
    press(els()[1]!, 100, 40);
    move(-400, 33);
    drop();
    expect(notes()).toEqual([[0, 24, 33], [72, 24, 39]]);
  });

  test('mover solo en vertical no ajusta a la rejilla una nota fina', () => {
    put([30, 24, 60]);
    press(els()[0]!, 35, 60);
    move(37, 62);
    drop();
    expect(notes()).toEqual([[30, 24, 62]]);
  });

  test('el borde derecho la alarga; con Alt, hasta 6', () => {
    put([0, 24, 60]);
    const edge = () => els()[0]!.querySelector('[data-edge]')!;
    press(edge(), 22, 60);
    move(70, 60);
    drop();
    expect(notes()).toEqual([[0, 72, 60]]);
    press(edge(), 70, 60);
    move(2, 60, { altKey: true });
    drop();
    expect(notes()).toEqual([[0, 6, 60]]);
  });

  test('el botón derecho borra, también con Ctrl + clic', () => {
    put([0, 24, 60], [48, 24, 62]);
    press(els()[0]!, 5, 60, { button: 2 });
    expect(notes()).toEqual([[48, 24, 62]]);
    press(els()[0]!, 50, 62, { ctrlKey: true });
    expect(notes()).toEqual([]);
    press(lanes(), 50, 62, { button: 2 });
    expect(notes()).toEqual([]);
  });

  test('Mayús + clic suma o quita; Mayús + arrastrar elige en un rectángulo sin poner notas', () => {
    put([0, 24, 60], [48, 24, 62], [192, 24, 80]);
    press(els()[0]!, 5, 60, { shiftKey: true });
    press(els()[2]!, 200, 80, { shiftKey: true });
    expect(chosen()).toHaveLength(2);
    press(els()[2]!, 200, 80, { shiftKey: true });
    expect(chosen()).toHaveLength(1);
    press(lanes(), 90, 66, { shiftKey: true });
    move(40, 61);
    drop();
    expect(chosen()).toEqual(els().slice(0, 2).map((el) => el.dataset.note));
    expect(notes()).toHaveLength(3);
  });

  test('cancelar el puntero o perder el foco termina el gesto sin dejarlo a medias', () => {
    put([0, 24, 60]);
    press(els()[0]!, 5, 60);
    move(60, 60);
    fireEvent.pointerCancel(lanes(), { pointerId: 1 });
    move(200, 60);
    expect(notes()).toEqual([[48, 24, 60]]);
    press(els()[0]!, 50, 60);
    move(80, 60);
    fireEvent(window, new Event('blur'));
    move(300, 60);
    expect(notes()).toEqual([[72, 24, 60]]);
    press(lanes(), 300, 60, { shiftKey: true });
    fireEvent(window, new Event('blur'));
    press(lanes(), 300, 60);
    drop();
    expect(notes()).toHaveLength(2);
    act(() => studio().undo());
    act(() => studio().undo());
    expect(notes()).toEqual([[48, 24, 60]]);
  });

  test('cambiar de pista o de patrón a mitad de un gesto lo termina y olvida lo elegido', () => {
    act(() => studio().edit((song) => void song.patterns.push(createPattern('Otro', 1))));
    put([0, 24, 60]);
    press(els()[0]!, 5, 60);
    move(60, 60);
    const before = lanes();
    choose(1);
    fireEvent.pointerMove(before, point(200, 60));
    choose(0);
    expect(chosen()).toEqual([]);
    expect(notes()).toEqual([[48, 24, 60]]);
    act(() => studio().undo());
    expect(notes()).toEqual([[0, 24, 60]]);
    act(() => studio().selectPattern(studio().song.patterns[1]!.id));
    expect(els()).toEqual([]);
  });

  test('deshacer no deja elegida una nota que ya no está', () => {
    press(lanes(), 5, 72);
    drop();
    act(() => studio().undo());
    roll().focus();
    key('Delete');
    key('ArrowRight');
    expect(notes()).toEqual([]);
    expect(studio().canUndo).toBe(false);
  });
});

describe('con el teclado', () => {
  test('flechas y tabulador van de nota en nota, en orden', () => {
    put([96, 24, 60], [0, 24, 64]);
    roll().focus();
    key('ArrowRight');
    expect(document.activeElement?.getAttribute('aria-label')).toContain('Mi4, compás 1, paso 1');
    key('Tab');
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Do4, compás 1, paso 5, dura 1 paso, fuerza 15');
    expect(chosen()).toEqual([pattern().notes[0]!.id]);
    // En el extremo, el tabulador sigue su camino.
    expect(key('Tab')).toBe(true);
  });

  test('las flechas mueven lo elegido; con Mayús, una octava; y no sale del rango', () => {
    put([24, 24, 60]);
    roll().focus();
    key('ArrowRight');
    key('ArrowRight');
    key('ArrowUp');
    expect(notes()).toEqual([[48, 24, 61]]);
    key('ArrowUp', { shiftKey: true });
    expect(notes()).toEqual([[48, 24, 73]]);
    for (let i = 0; i < 5; i++) key('ArrowDown', { shiftKey: true });
    for (let i = 0; i < 5; i++) key('ArrowLeft');
    expect(notes()).toEqual([[0, 24, 33]]);
    expect(sound.preview).toHaveBeenCalledTimes(6);
  });

  test('Intro añade detrás de la elegida; Suprimir borra; Escape deja de elegir', () => {
    roll().focus();
    key('Enter');
    key('Enter');
    expect(notes()).toEqual([[0, 24, 72], [24, 24, 72]]);
    expect(document.activeElement).toBe(els()[1]);
    key('Escape');
    expect(chosen()).toEqual([]);
    expect(document.activeElement).toBe(roll());
    key('Backspace');
    expect(notes()).toHaveLength(2);
    key('a', { metaKey: true });
    key('Delete');
    expect(notes()).toEqual([]);
    expect(document.activeElement).toBe(roll());
  });

  test('sin el foco en el piano roll, sus teclas no hacen nada', () => {
    put([0, 24, 60]);
    press(els()[0]!, 5, 60);
    drop();
    act(() => (document.activeElement as HTMLElement | null)?.blur());
    fireEvent.keyDown(document.body, { key: 'Delete' });
    expect(notes()).toHaveLength(1);
  });
});

describe('batería', () => {
  test('las filas son los golpes del kit, en su orden', () => {
    choose(3);
    expect(screen.getByRole('button', { name: es.roll.playKey('Hi-hat') })).toBeTruthy();
    fireEvent.pointerDown(lanes(), { clientX: 30, clientY: 40, pointerId: 1, button: 0 });
    drop();
    expect(notes()).toEqual([[24, 24, 1]]);
    expect(els()[0]!.getAttribute('aria-label')).toContain('Hi-hat, compás 1, paso 2');
    roll().focus();
    key('ArrowUp');
    expect(notes()).toEqual([[24, 24, 0]]);
  });
});

describe('lo que no suena', () => {
  test('se explica en la nota', () => {
    put([0, 24, 60], [0, 24, 64], [48, 96, 60], [72, 24, 60], [400, 24, 60]);
    expect(els().map((el) => el.getAttribute('aria-description'))).toEqual([
      es.roll.covered('Mi4'),
      null,
      es.roll.cutByNote,
      null,
      es.roll.outside,
    ]);
  });
});

describe('fuerza', () => {
  const strip = () => screen.getByTestId('velocity');
  const at = (tick: number, clientY: number) => ({ clientX: tick, clientY, pointerId: 1, button: 0 });

  test('arrastrar una barra cambia su nota o, si está elegida, todas las elegidas; un paso de deshacer', () => {
    put([0, 24, 60, 10], [48, 24, 62, 6], [96, 24, 62, 6]);
    vi.spyOn(strip(), 'getBoundingClientRect').mockReturnValue({ left: 0, bottom: 46 } as DOMRect);
    const velocities = () => pattern().notes.map((n) => n.velocity);
    fireEvent.pointerDown(strip(), at(4, 31));
    fireEvent.pointerUp(strip(), { pointerId: 1 });
    expect(velocities()).toEqual([5, 6, 6]);
    press(els()[0]!, 5, 60, { shiftKey: true });
    press(els()[1]!, 50, 62, { shiftKey: true });
    fireEvent.pointerDown(strip(), at(50, 46));
    fireEvent.pointerMove(strip(), at(50, 0));
    fireEvent.pointerUp(strip(), { pointerId: 1 });
    expect(velocities()).toEqual([14, 15, 6]);
    act(() => studio().undo());
    expect(velocities()).toEqual([5, 6, 6]);
  });

  test('el triángulo y los samples explican por qué no la tienen', () => {
    choose(2);
    expect(screen.queryByTestId('velocity')).toBeNull();
    expect(screen.getByText(es.roll.noVelocity.triangle)).toBeTruthy();
    choose(4);
    expect(screen.getByText(es.roll.noVelocity.dpcm)).toBeTruthy();
    choose(3);
    expect(screen.getByTestId('velocity')).toBeTruthy();
  });
});

describe('teclas', () => {
  test('suenan mientras se pulsan y callan al soltar, al cancelar y al perder el foco', () => {
    const keys = screen.getByRole('group', { name: es.roll.keys });
    for (const end of [
      () => fireEvent.pointerUp(keys, { pointerId: 1 }),
      () => fireEvent.pointerCancel(keys, { pointerId: 1 }),
      () => fireEvent(window, new Event('blur')),
    ]) {
      vi.clearAllMocks();
      fireEvent.pointerDown(keys, { ...point(0, 60) });
      expect(sound.preview).toHaveBeenCalledExactlyOnceWith(studio().song.tracks[0]!.id, 60);
      expect(sound.previewOff).not.toHaveBeenCalled();
      end();
      expect(sound.previewOff).toHaveBeenCalledTimes(1);
    }
  });
});

test('cambiar de pista al poner una nota no deja sonando la escucha', () => {
  vi.useFakeTimers();
  press(lanes(), 5, 72);
  choose(1);
  act(() => void vi.advanceTimersByTime(1000));
  expect(sound.previewOff).toHaveBeenCalled();
  vi.useRealTimers();
});
