// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MotionGlobalConfig } from 'motion/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { es } from '../../i18n/es';
import { PRESET_MIME } from '../../song/applyPreset';
import { createNote, createPattern, createSong } from '../../song/factory';
import { findPreset } from '../../song/presets';
import { useStudio } from '../../song/store';
import type { PlayerFrame } from '../../audio/player';
import { HEAD_WIDTH } from './layout';

const sound = vi.hoisted(() => ({
  preview: vi.fn(),
  previewOff: vi.fn(),
  playing: false,
  starts: new Set<(now: { playing: boolean }, before: { playing: boolean }) => void>(),
  store: {
    getState: () => ({ playing: sound.playing }),
    subscribe: (listener: (now: { playing: boolean }, before: { playing: boolean }) => void) => {
      sound.starts.add(listener);
      return () => sound.starts.delete(listener);
    },
  },
  listeners: new Set<(frame: unknown) => void>(),
  onFrame: (listener: (frame: unknown) => void) => {
    sound.listeners.add(listener);
    return () => sound.listeners.delete(listener);
  },
  seeks: new Set<(tick: number) => void>(),
  onSeek: (listener: (tick: number) => void) => {
    sound.seeks.add(listener);
    return () => sound.seeks.delete(listener);
  },
  seek: vi.fn(),
  position: () => ({ status: 'stopped', tick: 0 }),
}));
vi.mock('../../audio/playback', () => ({ playback: sound }));

MotionGlobalConfig.skipAnimations = true;
const { PatternView } = await import('./PatternView');
const { setDraggedPreset } = await import('../presetDrag');

const studio = () => useStudio.getState();
const notes = () => studio().song.patterns[0]!.notes;
const starts = (track: number, pitch?: number) =>
  notes()
    .filter((n) => n.trackId === studio().song.tracks[track]!.id && (pitch === undefined || n.pitch === pitch))
    .map((n) => n.start / 24)
    .sort((a, b) => a - b);
const step = (row: string, n: number, state: string = es.grid.off) =>
  screen.getByRole('button', { name: es.grid.step(row, Math.floor((n - 1) / 16) + 1, ((n - 1) % 16) + 1, state) });
const button = (name: string) => screen.getByRole('button', { name });
const openRoll = vi.fn();
/** Con el ancho mínimo, cada paso mide 24 px y la fila empieza en 0. */
const at = (n: number) => (n - 1) * 24 + 12;

const onSystem = (name: string) => void vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(name);

beforeEach(() => {
  vi.clearAllMocks();
  onSystem('Macintosh');
  sound.listeners.clear();
  sound.starts.clear();
  sound.playing = false;
  setDraggedPreset(null);
  studio().replaceSong(createSong());
  studio().selectTrack(studio().song.tracks[0]!.id);
  render(<PatternView onOpenRoll={openRoll} />);
});
afterEach(cleanup);

test('cada paso dice su fila, compás, número y estado', () => {
  act(() => studio().edit((song) => void (song.patterns[0]!.bars = 2)));
  fireEvent.click(step('Caja de ruido', 21));
  expect(button('Caja de ruido, compás 2, paso 5, activado')).toBeTruthy();
  expect(starts(3, 0)).toEqual([20]);
});

test('pulsar un paso lo enciende, suena y elige su fila', () => {
  fireEvent.pointerDown(step('Hi-hat', 3), { button: 0, pointerId: 1, clientX: at(3) });
  fireEvent.pointerUp(step('Hi-hat', 3, es.grid.on), { pointerId: 1 });
  expect(starts(3, 1)).toEqual([2]);
  const noise = studio().song.tracks[3]!.id;
  expect(sound.preview).toHaveBeenCalledExactlyOnceWith(noise, 1, { velocity: 12 });
  expect([studio().selectedTrackId, studio().selectedHit]).toEqual([noise, 1]);
});

test('la escucha siempre termina', () => {
  vi.useFakeTimers();
  fireEvent.click(step('Melodía', 1));
  act(() => void vi.advanceTimersByTime(1000));
  expect(sound.previewOff).toHaveBeenCalled();
  vi.useRealTimers();
});

test('arrastrar pinta lo de en medio, suena una vez y es un paso de deshacer', () => {
  const first = step('Melodía', 2);
  fireEvent.pointerDown(first, { button: 0, pointerId: 1, clientX: at(2) });
  fireEvent.pointerMove(first, { pointerId: 1, clientX: at(6) });
  fireEvent.pointerMove(first, { pointerId: 1, clientX: at(8) });
  fireEvent.pointerUp(first, { pointerId: 1 });
  expect(starts(0)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  expect(sound.preview).toHaveBeenCalledTimes(1);
  act(() => studio().undo());
  expect(notes()).toEqual([]);
  expect(studio().canUndo).toBe(false);
});

test('si el primero estaba encendido, arrastrar borra; y no enciende los apagados', () => {
  for (const n of [1, 2, 4]) fireEvent.click(step('Melodía', n));
  vi.clearAllMocks();
  const first = step('Melodía', 1, es.grid.on);
  fireEvent.pointerDown(first, { button: 0, pointerId: 1, clientX: at(1) });
  fireEvent.pointerMove(first, { pointerId: 1, clientX: at(5) });
  fireEvent.pointerCancel(first, { pointerId: 1 });
  expect(starts(0)).toEqual([]);
  expect(sound.preview).not.toHaveBeenCalled();
});

test('perder el foco o cambiar de patrón termina el trazo', () => {
  const press = () => {
    const first = step('Melodía', 1);
    fireEvent.pointerDown(first, { button: 0, pointerId: 1, clientX: at(1) });
    return first;
  };
  let first = press();
  fireEvent(window, new Event('blur'));
  fireEvent.pointerMove(first, { pointerId: 1, clientX: at(9) });
  expect(starts(0)).toEqual([0]);
  act(() => studio().undo());
  expect(notes()).toEqual([]);

  act(() => studio().edit((song) => void song.patterns.push({ ...createPattern('Otro', 1), id: 'otro' })));
  first = press();
  act(() => studio().selectPattern('otro'));
  fireEvent.pointerMove(first, { pointerId: 1, clientX: at(9) });
  expect(studio().song.patterns[1]!.notes).toEqual([]);
  act(() => studio().undo());
  expect(notes()).toEqual([]);
});

test('Ctrl + clic solo hace de clic derecho en macOS', () => {
  onSystem('Windows');
  fireEvent.pointerDown(step('Melodía', 1), { button: 0, ctrlKey: true, pointerId: 1, clientX: at(1) });
  fireEvent.pointerUp(step('Melodía', 1, es.grid.on), { pointerId: 1 });
  onSystem('Macintosh');
  fireEvent.pointerDown(step('Melodía', 2), { button: 0, ctrlKey: true, pointerId: 1, clientX: at(2) });
  expect(starts(0)).toEqual([0]);
});

test('clic derecho quita y no pone', () => {
  fireEvent.click(step('Melodía', 1));
  fireEvent.pointerDown(step('Melodía', 1, es.grid.on), { button: 2, pointerId: 1, clientX: at(1) });
  fireEvent.pointerUp(step('Melodía', 1), { pointerId: 1 });
  fireEvent.pointerDown(step('Melodía', 2), { button: 2, pointerId: 1, clientX: at(2) });
  expect(notes()).toEqual([]);
});

test('con el teclado: las flechas mueven el foco entre pasos y filas', () => {
  const first = step('Melodía', 1);
  first.focus();
  const press = (key: string) => fireEvent.keyDown(document.activeElement!, { key });
  press('ArrowRight');
  expect(document.activeElement).toBe(step('Melodía', 2));
  press('ArrowDown');
  expect(document.activeElement).toBe(step('Armonía', 2));
  press('End');
  expect(document.activeElement).toBe(step('Armonía', 16));
  press('Home');
  press('ArrowUp');
  expect(document.activeElement).toBe(step('Melodía', 1));
  press('ArrowLeft');
  expect(document.activeElement).toBe(step('Melodía', 1));
});

test('una melodía que no cabe en pasos se ve en miniatura y abre el piano roll', () => {
  const bass = studio().song.tracks[2]!;
  act(() =>
    studio().edit((song) => void song.patterns[0]!.notes.push(createNote({ trackId: bass.id, start: 0, length: 96, pitch: 40 }))),
  );
  expect(screen.queryByRole('button', { name: es.grid.step('Bajo', 1, 1, es.grid.off) })).toBeNull();
  fireEvent.click(button(es.grid.openRoll('Bajo', 1)));
  expect(studio().selectedTrackId).toBe(bass.id);
  expect(openRoll).toHaveBeenCalledTimes(1);
});

test('el golpe que otro tapa lo dice', () => {
  fireEvent.click(step('Caja de ruido', 1));
  fireEvent.click(step('Hi-hat', 1));
  expect(step('Hi-hat', 1, es.grid.silent)).toBeTruthy();
});

test('elegir, silenciar y dejar sola una pista', () => {
  fireEvent.click(button(es.grid.select('Bajo')));
  expect(studio().selectedTrackId).toBe(studio().song.tracks[2]!.id);
  fireEvent.click(button(es.grid.mute('Bajo')));
  fireEvent.click(button(es.grid.solo('Armonía')));
  expect(studio().song.tracks.map((t) => t.muted)).toEqual([false, false, true, false, false]);
  expect(studio().song.tracks.map((t) => t.solo)).toEqual([false, true, false, false, false]);
  expect(button(es.grid.mute('Bajo')).getAttribute('aria-pressed')).toBe('true');
});

test('añadir un golpe lo elige y suena; quitarlo se puede deshacer', () => {
  const noise = within(screen.getByRole('group', { name: es.grid.track('Ruido') }));
  fireEvent.click(noise.getByRole('button', { name: es.grid.addHit }));
  expect(studio().song.tracks[3]!.kit!.map((h) => h.name)).toEqual(['Caja de ruido', 'Hi-hat', 'Chasquido']);
  expect(studio().selectedHit).toBe(2);
  expect(sound.preview).toHaveBeenLastCalledWith(studio().song.tracks[3]!.id, 2, expect.anything());
  fireEvent.click(button(es.grid.removeHit('Caja de ruido')));
  expect(studio().song.tracks[3]!.kit!.map((h) => h.name)).toEqual(['Hi-hat', 'Chasquido']);
  expect(studio().selectedHit).toBe(1);
  act(() => studio().undo());
  expect(studio().song.tracks[3]!.kit).toHaveLength(3);
});

test('el único golpe no se puede quitar', () => {
  const remove = button(es.grid.removeHit('Bombo'));
  expect(remove.getAttribute('aria-disabled')).toBe('true');
  fireEvent.click(remove);
  expect(studio().song.tracks[4]!.kit).toHaveLength(1);
});

test('las pistas de batería se pliegan', () => {
  fireEvent.click(button(es.grid.collapse('Ruido')));
  expect(screen.queryByRole('button', { name: es.grid.select('Hi-hat') })).toBeNull();
  expect(button(es.grid.openRoll('Ruido', 0))).toBeTruthy();
  fireEvent.click(button(es.grid.expand('Ruido')));
  expect(button(es.grid.select('Hi-hat'))).toBeTruthy();
});

function dragging(id: string) {
  act(() => setDraggedPreset({ preset: findPreset(id)!, onlyThisPattern: false }));
  return { types: [PRESET_MIME], getData: () => id, dropEffect: '' };
}

test('soltar un sonido en un golpe lo cambia y lo elige', () => {
  const dataTransfer = dragging('preset-platillo');
  const row = button(es.grid.select('Hi-hat'));
  // Cancelar el evento es lo que permite soltar.
  expect(fireEvent.dragOver(row, { dataTransfer })).toBe(false);
  fireEvent.drop(row, { dataTransfer });
  expect(studio().song.tracks[3]!.kit!.map((h) => h.name)).toEqual(['Caja de ruido', 'Platillo']);
  expect(studio().selectedHit).toBe(1);
});

test('soltar un sonido en «Añadir golpe» lo añade', () => {
  const dataTransfer = dragging('preset-tom');
  const add = within(screen.getByRole('group', { name: es.grid.track('Samples') })).getByRole('button', { name: es.grid.addHit });
  expect(fireEvent.dragOver(add, { dataTransfer })).toBe(false);
  fireEvent.drop(add, { dataTransfer });
  expect(studio().song.tracks[4]!.kit!.map((h) => h.name)).toEqual(['Bombo', 'Tom']);
});

test('«Solo en este patrón» también vale al soltar', () => {
  const dataTransfer = dragging('preset-flauta');
  act(() => setDraggedPreset({ preset: findPreset('preset-flauta')!, onlyThisPattern: true }));
  fireEvent.drop(button(es.grid.select('Melodía')), { dataTransfer });
  const { tracks, patterns } = studio().song;
  expect(tracks[0]!.instrument!.name).toBe('Héroe');
  expect(patterns[0]!.overrides[tracks[0]!.id]!.name).toBe('Flauta');
});

test('una pista que no admite el sonido lo dice y no deja soltar', () => {
  const dataTransfer = dragging('preset-platillo');
  const row = button(es.grid.select('Melodía'));
  expect(fireEvent.dragOver(row, { dataTransfer })).toBe(true);
  expect(screen.getByText(es.grid.wrongSound)).toBeTruthy();
});

describe('la vista sigue al cabezal', () => {
  /** La cabecera de las pistas y 240 px para diez pasos; un tick es un px. */
  const view = () => document.getElementById('patron')!;
  const send = (tick: number, playing = true, paused = false) =>
    act(() => sound.listeners.forEach((l) => l({ tick, playing, paused, seeks: 0, scopes: [] } satisfies PlayerFrame)));
  const start = () => sound.starts.forEach((l) => l({ playing: true }, { playing: false }));
  const scrollTo = (left: number) => {
    view().scrollLeft = left;
    fireEvent.scroll(view());
  };
  beforeEach(() => {
    act(() => studio().edit((song) => void (song.patterns[0]!.bars = 4)));
    Object.defineProperty(view(), 'clientWidth', { value: HEAD_WIDTH + 240 });
    start();
  });

  test('pasa página al llegar al borde y vuelve al empezar otra vez', () => {
    send(239);
    expect(view().scrollLeft).toBe(0);
    send(241);
    expect(view().scrollLeft).toBe(217);
    fireEvent.scroll(view());
    send(460);
    expect(view().scrollLeft).toBe(436);
    send(1);
    expect(view().scrollLeft).toBe(0);
  });

  test('parado no se mueve', () => {
    send(900, false);
    expect(view().scrollLeft).toBe(0);
  });

  test('en pausa no se mueve, y al reanudar vuelve a seguir aunque se haya movido a mano', () => {
    send(100);
    send(300, false, true);
    expect(view().scrollLeft).toBe(0);
    scrollTo(500);
    send(300, false, true);
    expect(view().scrollLeft).toBe(500);
    // Reanudar es «empezar a sonar» para la vista.
    start();
    send(300);
    expect(view().scrollLeft).toBe(276);
  });

  test('desplazarla a mano la deja quieta hasta volver a reproducir', () => {
    scrollTo(500);
    send(10);
    send(1200);
    expect(view().scrollLeft).toBe(500);
    start();
    send(10);
    expect(view().scrollLeft).toBe(0);
  });

  test('desplazarla en vertical no cuenta', () => {
    view().scrollTop = 40;
    fireEvent.scroll(view());
    send(241);
    expect(view().scrollLeft).toBe(217);
  });

  test('mover el cabezal a mano lo lleva a la vista, aunque se hubiera movido la vista a mano', () => {
    const seek = (tick: number) => act(() => sound.seeks.forEach((l) => l(tick)));
    scrollTo(500);
    // Estando en la vista no se mueve nada.
    seek(600);
    expect(view().scrollLeft).toBe(500);
    // Fuera de ella, la vista lo sigue, también parado o en pausa.
    seek(50);
    expect(view().scrollLeft).toBe(26);
    seek(700);
    expect(view().scrollLeft).toBe(676);
    // Y vuelve a seguir al sonar.
    send(750);
    expect(view().scrollLeft).toBe(676);
  });

  test('mientras se arrastra no pasa página bajo el ratón; al soltar, sí', async () => {
    const { scrub } = await import('../scrub');
    const seek = (tick: number) => act(() => sound.seeks.forEach((l) => l(tick)));
    act(() => scrub.setState({ tick: 100 }));
    seek(900);
    expect(view().scrollLeft).toBe(0);
    sound.position = () => ({ status: 'paused', tick: 900 });
    act(() => scrub.setState({ tick: null }));
    expect(view().scrollLeft).toBe(876);
    sound.position = () => ({ status: 'stopped', tick: 0 });
  });

  test('pintar pasos la deja quieta hasta volver a reproducir', () => {
    const cell = step('Melodía', 3);
    fireEvent.pointerDown(cell, { button: 0, pointerId: 1, clientX: at(3) });
    send(300);
    fireEvent.pointerUp(cell, { pointerId: 1 });
    send(400);
    expect(view().scrollLeft).toBe(0);
    start();
    send(400);
    expect(view().scrollLeft).toBe(376);
  });
});

test('la regla tiene su asa, con el nombre del cabezal, y la línea no tapa los pasos', () => {
  const slider = screen.getByRole('slider', { name: es.playhead.label });
  expect(slider.getAttribute('aria-valuemax')).toBe(String(384));
  // El asa está en la regla de compases, no entre las pistas.
  expect(slider.closest('[data-playhead-ruler]')!.parentElement!.className).toContain('sticky');
  expect(document.querySelector('[data-playhead]')!.className).toContain('pointer-events-none');
  fireEvent.click(step('Melodía', 2));
  expect(starts(0)).toEqual([1]);
});

test('con la canción sonando, poner un paso no tapa la pista', () => {
  sound.playing = true;
  fireEvent.click(step('Melodía', 1));
  expect(starts(0)).toEqual([0]);
  expect(sound.preview).not.toHaveBeenCalled();
});

test('el cabezal se mueve con la reproducción sin volver a dibujar', () => {
  const line = () => document.querySelector<HTMLElement>('[data-playhead]')!;
  const send = (frame: Partial<PlayerFrame>) => sound.listeners.forEach((l) => l({ tick: 0, playing: true, scopes: [], ...frame }));
  send({ tick: 48 });
  expect(line().style.transform).toBe('translateX(48px)');
  expect(line().style.visibility).toBe('visible');
  send({ playing: false });
  expect(line().style.visibility).toBe('hidden');
});

test('el clic derecho en la cabecera de una pista o de un golpe abre «Editar el sonido»', async () => {
  const { useCreator } = await import('../creator/openCreator');
  const [, , bass, noise] = studio().song.tracks;
  const head = screen.getByRole('button', { name: es.grid.select(bass!.name) }).parentElement!.parentElement!;
  fireEvent.contextMenu(head, { clientX: 20, clientY: 30 });
  const menu = screen.getByRole('menu', { name: es.creator.track.menu(bass!.name) });
  fireEvent.click(within(menu).getByRole('menuitem', { name: es.creator.track.editSoundTitle }));
  expect(useCreator.getState().source).toEqual({ kind: 'track', trackId: bass!.id });
  // Al elegir, el foco vuelve a la pista: al cerrar el creador, vuelve ahí.
  expect(document.activeElement).toBe(screen.getByRole('button', { name: es.grid.select(bass!.name) }));

  const hit = noise!.kit![1]!;
  fireEvent.contextMenu(screen.getByRole('button', { name: es.grid.select(hit.name) }), { clientX: 20, clientY: 30 });
  fireEvent.click(screen.getByRole('menuitem', { name: es.creator.track.editSoundTitle }));
  expect(useCreator.getState().source).toEqual({ kind: 'track', trackId: noise!.id });
  expect(studio().selectedTrackId).toBe(noise!.id);
  expect(studio().selectedHit).toBe(1);
  useCreator.setState({ source: null });
});
