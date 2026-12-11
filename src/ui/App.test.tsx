// @vitest-environment happy-dom
import { MotionGlobalConfig } from 'motion/react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { es } from '../i18n/es';
import { createNote, createSong } from '../song/factory';
import { useStudio } from '../song/store';

const sound = vi.hoisted(() => ({
  toggle: vi.fn(),
  stop: vi.fn(),
  setLoop: vi.fn(),
  preview: vi.fn(),
  previewOff: vi.fn(),
  start: vi.fn(),
  retry: vi.fn(),
  dismissError: vi.fn(),
  onFrame: vi.fn(() => () => {}),
  onSeek: vi.fn(() => () => {}),
  seek: vi.fn(),
  position: vi.fn(() => ({ status: 'stopped', tick: 0, seconds: 0, durationTicks: 1536, durationSeconds: 6.857, settled: true })),
  positionAt: vi.fn(),
  store: { getState: () => ({ playing: false, loop: true }), subscribe: () => () => {} },
}));
const playing = vi.hoisted(() => ({ playing: false, paused: false, loop: true, error: null as string | null }));
vi.mock('../audio/playback', () => ({ playback: sound, usePlayback: () => playing }));

const session = vi.hoisted(() => ({
  newSong: vi.fn(),
  open: vi.fn(),
  save: vi.fn(),
  saveAs: vi.fn(),
}));
vi.mock('./appSession', () => ({ session }));

MotionGlobalConfig.skipAnimations = true;
const { App } = await import('./App');

const studio = () => useStudio.getState();
const names = () => studio().song.patterns.map((p) => p.name);
const button = (name: string) => screen.getByRole('button', { name });
const tab = (name: string) => screen.getByRole('tab', { name });

beforeEach(() => {
  vi.clearAllMocks();
  playing.error = null;
  studio().replaceSong(createSong());
  render(<App />);
});
afterEach(cleanup);

test('la ventana tiene sus regiones con nombre', () => {
  expect(screen.getByRole('banner')).toBeTruthy();
  expect(screen.getByRole('complementary', { name: 'Sonidos' })).toBeTruthy();
  expect(screen.getByRole('main', { name: 'Patrón' })).toBeTruthy();
  expect(screen.getByRole('region', { name: 'Panel inferior' })).toBeTruthy();
});

test('Exportar es el último botón de la barra superior', () => {
  const buttons = within(screen.getByRole('banner')).getAllByRole('button');
  expect(buttons.at(-1)?.textContent).toBe('Exportar');
});

test('todos los botones tienen nombre', () => {
  for (const element of screen.getAllByRole('button')) {
    expect(element.getAttribute('aria-label') || element.textContent).toBeTruthy();
  }
});

test('espacio con un botón enfocado reproduce sin pulsar el botón', () => {
  const loop = button(es.topBar.loop);
  loop.focus();
  expect(fireEvent.keyDown(loop, { code: 'Space', key: ' ' })).toBe(false);
  expect(fireEvent.keyUp(loop, { code: 'Space', key: ' ' })).toBe(false);
  expect(sound.toggle).toHaveBeenCalledTimes(1);
  expect(sound.setLoop).not.toHaveBeenCalled();
});

test('la primera tecla o clic prepara el motor, una sola vez', () => {
  fireEvent.pointerDown(document.body);
  fireEvent.keyDown(document.body, { code: 'KeyZ' });
  expect(sound.start).toHaveBeenCalledTimes(1);
});

test('el título se edita en un paso; vacío o con Escape no cambia', () => {
  const field = screen.getByRole('textbox', { name: es.topBar.songTitle }) as HTMLInputElement;
  const write = (text: string, key: string) => {
    field.focus();
    fireEvent.change(field, { target: { value: text } });
    fireEvent.keyDown(field, { key });
  };
  write('  Bosque ', 'Enter');
  expect(studio().song.title).toBe('Bosque');
  write('', 'Enter');
  write('Cueva', 'Escape');
  expect(studio().song.title).toBe('Bosque');
  expect(field.value).toBe('Bosque');
  act(() => studio().undo());
  expect(studio().song.title).toBe('Sin título');
  expect(studio().canUndo).toBe(false);
});

test('arrastrar el tempo es un solo paso de deshacer', () => {
  const tempo = screen.getByRole('spinbutton', { name: 'Tempo' });
  fireEvent.pointerDown(tempo, { button: 0, pointerId: 1, clientY: 300 });
  fireEvent.pointerMove(tempo, { pointerId: 1, clientY: 280 });
  fireEvent.pointerMove(tempo, { pointerId: 1, clientY: 260 });
  fireEvent.pointerUp(tempo, { pointerId: 1 });
  expect(studio().song.bpm).toBe(140);
  act(() => studio().undo());
  expect(studio().song.bpm).toBe(120);
  expect(studio().canUndo).toBe(false);
});

test('cambiar el compás no altera las notas', () => {
  const trackId = studio().song.tracks[0]!.id;
  act(() =>
    studio().edit((song) => {
      song.patterns[0]!.notes.push(createNote({ trackId, start: 360, length: 24, pitch: 72 }));
    }),
  );
  const before = studio().song.patterns;
  fireEvent.click(screen.getByRole('radio', { name: '3/4' }));
  expect(studio().song.beatsPerBar).toBe(3);
  expect(studio().song.patterns).toBe(before);
});

test('escala y salida', () => {
  fireEvent.click(screen.getByRole('combobox', { name: es.topBar.scaleRoot }), { detail: 1 });
  fireEvent.click(screen.getByRole('option', { name: es.notes[9]! }));
  fireEvent.click(screen.getByRole('combobox', { name: es.topBar.scaleKind }), { detail: 1 });
  fireEvent.click(screen.getByRole('option', { name: es.scales.minor.name }));
  expect(studio().song.scale).toEqual({ root: 9, kind: 'minor' });
  const clean = screen.getByRole('radio', { name: 'Limpio' });
  fireEvent.keyDown(clean, { key: 'ArrowRight' });
  expect(studio().song.output).toBe('tv');
  expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'Televisor' }));
});

test('deshacer y rehacer se apagan cuando no hay nada que hacer', () => {
  expect(button('Deshacer').getAttribute('aria-disabled')).toBe('true');
  act(() => studio().edit((song) => void (song.bpm = 90)));
  fireEvent.click(button('Deshacer'));
  expect(studio().song.bpm).toBe(120);
  fireEvent.click(button('Rehacer'));
  expect(studio().song.bpm).toBe(90);
});

test('añadir, duplicar y eliminar patrones; el último no se puede eliminar', () => {
  expect(button(es.patterns.remove).getAttribute('aria-disabled')).toBe('true');
  fireEvent.click(button(es.patterns.remove));
  expect(names()).toEqual(['Patrón 1']);

  fireEvent.click(button(es.patterns.add));
  expect(tab('Patrón 2').getAttribute('aria-selected')).toBe('true');
  fireEvent.click(tab('Patrón 1'));
  fireEvent.click(button(es.patterns.duplicate));
  expect(names()).toEqual(['Patrón 1', 'Patrón 1 (copia)', 'Patrón 2']);
  expect(tab('Patrón 1 (copia)').getAttribute('aria-selected')).toBe('true');

  fireEvent.click(button(es.patterns.remove));
  expect(names()).toEqual(['Patrón 1', 'Patrón 2']);
  expect(tab('Patrón 2').getAttribute('aria-selected')).toBe('true');
  fireEvent.click(button('Deshacer'));
  expect(names()).toEqual(['Patrón 1', 'Patrón 1 (copia)', 'Patrón 2']);
});

test('cambiar el nombre de un patrón', () => {
  fireEvent.doubleClick(tab('Patrón 1'));
  const field = screen.getByRole('textbox', { name: es.patterns.name });
  expect(document.activeElement).toBe(field);
  fireEvent.change(field, { target: { value: 'Estribillo' } });
  fireEvent.keyDown(field, { key: 'Enter' });
  expect(tab('Estribillo')).toBeTruthy();
});

test('la duración del patrón va de 1 a 16 compases', () => {
  expect(button(es.patterns.fewerBars).getAttribute('aria-disabled')).toBe('true');
  fireEvent.click(button(es.patterns.moreBars));
  expect(studio().song.patterns[0]!.bars).toBe(2);
  const bars = screen.getByRole('spinbutton', { name: es.patterns.bars });
  bars.focus();
  fireEvent.change(bars, { target: { value: '40' } });
  fireEvent.keyDown(bars, { key: 'Enter' });
  expect(studio().song.patterns[0]!.bars).toBe(16);
  expect(button(es.patterns.moreBars).getAttribute('aria-disabled')).toBe('true');
});

test('un fallo de audio se avisa sin interrumpir, con reintentar y cerrar', () => {
  cleanup();
  playing.error = es.audio.engineFailed;
  render(<App />);
  const notice = screen.getAllByRole('status').find((el) => el.textContent?.includes(es.audio.engineFailed))!;
  expect(notice.textContent).toContain(es.audio.engineFailed);
  fireEvent.click(within(notice).getByRole('button', { name: 'Reintentar' }));
  fireEvent.click(within(notice).getByRole('button', { name: es.notice.dismiss }));
  expect(sound.retry).toHaveBeenCalledTimes(1);
  expect(sound.dismissError).toHaveBeenCalledTimes(1);
});

test('el panel inferior se pliega y cambia de altura con el teclado', () => {
  const handle = () => screen.queryByRole('separator', { name: es.panel.resize });
  fireEvent.keyDown(handle()!, { key: 'Home' });
  expect(handle()!.getAttribute('aria-valuenow')).toBe('160');
  fireEvent.keyDown(handle()!, { key: 'ArrowDown' });
  expect(handle()!.getAttribute('aria-valuenow')).toBe('160');
  fireEvent.keyDown(handle()!, { key: 'ArrowUp' });
  expect(handle()!.getAttribute('aria-valuenow')).toBe('176');
  fireEvent.click(button(es.panel.hide));
  expect(handle()).toBeNull();
  expect(button(es.panel.show)).toBeTruthy();
});

test('la explicación aparece al pasar el cursor, con el atajo, y se cierra con Escape', async () => {
  const play = button(es.topBar.play);
  vi.useFakeTimers();
  try {
    fireEvent.pointerEnter(play, { pointerType: 'mouse' });
    fireEvent.pointerOver(play, { pointerType: 'mouse' });
    act(() => void vi.advanceTimersByTime(500));
    const tip = screen.getByRole('tooltip');
    expect(tip.textContent).toContain('Espacio');
    expect(document.getElementById(play.getAttribute('aria-describedby')!)?.textContent).toBe(es.topBar.playHint);
    act(() => void fireEvent.keyDown(window, { key: 'Escape' }));
    expect(screen.queryByRole('tooltip')).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

describe('archivo', () => {
  test('el menú ofrece Nueva, Abrir, Guardar y Guardar como, y cada uno hace lo suyo', () => {
    const menuButton = button('Archivo');
    expect(menuButton.getAttribute('aria-haspopup')).toBe('menu');
    for (const [name, action] of [
      ['Nueva', session.newSong],
      ['Abrir…', session.open],
      ['Guardar', session.save],
      ['Guardar como…', session.saveAs],
    ] as const) {
      fireEvent.click(button('Archivo'));
      expect(menuButton.getAttribute('aria-expanded')).toBe('true');
      fireEvent.click(screen.getByText(name, { selector: '[role="menuitem"] span' }));
      expect(action).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole('menu')).toBeNull();
    }
  });

  test('Escape cierra el menú y devuelve el foco al botón', () => {
    fireEvent.click(button('Archivo'));
    const items = screen.getAllByRole('menuitem');
    expect(document.activeElement).toBe(items[0]);
    fireEvent.keyDown(items[0]!, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(items.at(-1));
    fireEvent.keyDown(items.at(-1)!, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(button('Archivo'));
  });

  test('los atajos llaman a guardar, guardar como y abrir', () => {
    fireEvent.keyDown(window, { code: 'KeyS', ctrlKey: true });
    fireEvent.keyDown(window, { code: 'KeyS', ctrlKey: true, shiftKey: true });
    fireEvent.keyDown(window, { code: 'KeyO', ctrlKey: true });
    expect(session.save).toHaveBeenCalledTimes(1);
    expect(session.saveAs).toHaveBeenCalledTimes(1);
    expect(session.open).toHaveBeenCalledTimes(1);
  });

  test('el punto de cambios sin guardar aparece y desaparece con un nombre accesible', () => {
    expect(screen.queryByRole('img', { name: 'Cambios sin guardar' })).toBeNull();
    act(() => studio().edit((song) => void (song.bpm = 99)));
    expect(screen.getByRole('img', { name: 'Cambios sin guardar' })).toBeTruthy();
    act(() => studio().markSaved(studio().song));
    expect(screen.queryByRole('img', { name: 'Cambios sin guardar' })).toBeNull();
  });
});
