// @vitest-environment happy-dom
import { MotionGlobalConfig } from 'motion/react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { es } from '../i18n/es';
import { PRESET_MIME } from '../song/applyPreset';
import { createSong } from '../song/factory';
import { PRESETS, findPreset } from '../song/presets';
import { useStudio } from '../song/store';
import { attachShortcuts } from './useShortcuts';

const sound = vi.hoisted(() => ({ preview: vi.fn(), previewOff: vi.fn() }));
vi.mock('../audio/playback', () => ({ playback: sound }));

MotionGlobalConfig.skipAnimations = true;
const { SoundLibrary } = await import('./SoundLibrary');

const studio = () => useStudio.getState();
const item = (name: string) => screen.getByRole('button', { name });
const preset = (name: string) => PRESETS.find((p) => p.instrument.name === name)!;

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  studio().replaceSong(createSong());
  render(<SoundLibrary />);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

test('muestra las categorías y todos los presets', () => {
  for (const name of Object.values(es.sounds.categories)) {
    expect(screen.getByRole('heading', { name })).toBeTruthy();
  }
  for (const p of PRESETS) expect(item(p.instrument.name)).toBeTruthy();
  expect(screen.getByRole('complementary', { name: es.sounds.title })).toBeTruthy();
});

test('un clic escucha unos 400 ms en la pista seleccionada y se apaga solo', () => {
  const heroe = preset('Héroe');
  fireEvent.pointerDown(item('Héroe'));
  fireEvent.pointerUp(item('Héroe'));
  expect(sound.preview).toHaveBeenCalledWith(studio().song.tracks[0]!.id, heroe.pitch, {
    instrument: heroe.instrument,
  });
  expect(sound.previewOff).not.toHaveBeenCalled();
  act(() => void vi.advanceTimersByTime(399));
  expect(sound.previewOff).not.toHaveBeenCalled();
  act(() => void vi.advanceTimersByTime(2));
  expect(sound.previewOff).toHaveBeenCalledTimes(1);
});

test('si se mantiene pulsado suena mientras tanto y se apaga al soltar', () => {
  fireEvent.pointerDown(item('Héroe'));
  act(() => void vi.advanceTimersByTime(1500));
  expect(sound.previewOff).not.toHaveBeenCalled();
  fireEvent.pointerUp(item('Héroe'));
  expect(sound.previewOff).toHaveBeenCalledTimes(1);
  act(() => void vi.advanceTimersByTime(1000));
  expect(sound.previewOff).toHaveBeenCalledTimes(1);
});

test('escucha en la pista seleccionada si el tipo cuadra, si no en la primera de su tipo', () => {
  const { tracks } = studio().song;
  act(() => studio().selectTrack(tracks[1]!.id));
  fireEvent.pointerDown(item('Flauta'));
  expect(sound.preview.mock.calls.at(-1)![0]).toBe(tracks[1]!.id);
  fireEvent.pointerDown(item('Bajo redondo'));
  expect(sound.preview.mock.calls.at(-1)![0]).toBe(tracks[2]!.id);
  fireEvent.pointerDown(item('Tom'));
  expect(sound.preview.mock.calls.at(-1)![0]).toBe(tracks[4]!.id);
  expect(sound.preview.mock.calls.at(-1)![1]).toBe(preset('Tom').pitch);
});

test('un clic sin puntero (lector de pantalla) también escucha', () => {
  fireEvent.click(item('Moneda'));
  expect(sound.preview).toHaveBeenCalledTimes(1);
});

test('Espacio escucha mientras se mantiene y no reproduce la canción', () => {
  const toggle = vi.fn();
  const detach = attachShortcuts(window, {
    toggle,
    stop: vi.fn(),
    undo: vi.fn(),
    redo: vi.fn(),
    save: vi.fn(),
    saveAs: vi.fn(),
    open: vi.fn(),
    selectedTrack: () => studio().song.tracks[0]!,
    preview: vi.fn(),
    previewOff: vi.fn(),
  });
  const button = item('Héroe');
  button.focus();
  expect(fireEvent.keyDown(button, { code: 'Space', key: ' ' })).toBe(false);
  expect(sound.preview).toHaveBeenCalledTimes(1);
  fireEvent.keyDown(button, { code: 'Space', key: ' ', repeat: true });
  expect(sound.preview).toHaveBeenCalledTimes(1);
  act(() => void vi.advanceTimersByTime(1000));
  expect(sound.previewOff).not.toHaveBeenCalled();
  fireEvent.keyUp(button, { code: 'Space', key: ' ' });
  expect(sound.previewOff).toHaveBeenCalledTimes(1);
  expect(toggle).not.toHaveBeenCalled();
  detach();
});

test('doble clic, Enter y «Usar» aplican el sonido a la pista', () => {
  const name = () => studio().song.tracks[0]!.instrument!.name;
  fireEvent.doubleClick(item('Flauta'));
  expect(name()).toBe('Flauta');
  fireEvent.keyDown(item('Campana'), { key: 'Enter' });
  expect(name()).toBe('Campana');
  fireEvent.click(within(screen.getByTestId('preset-Trompeta')).getByRole('button', { name: /^Usar/ }));
  expect(name()).toBe('Trompeta');
});

test('un sonido de otro tipo no se aplica, avisa y sigue sonando al escucharlo', () => {
  fireEvent.doubleClick(item('Bajo redondo'));
  expect(studio().song.tracks[0]!.instrument!.name).toBe('Héroe');
  expect(screen.getByTestId('sounds-message').textContent).toContain('Bajo redondo');
  expect(studio().canUndo).toBe(false);
});

test('los que no sirven para la pista se atenúan y dicen para cuál son', () => {
  expect(item('Bajo redondo').getAttribute('data-fits')).toBe('false');
  expect(item('Flauta').getAttribute('data-fits')).toBe('true');
  expect(item('Bajo redondo').getAttribute('aria-description') ?? '').toContain('Bajo');
  expect(item('Hi-hat').getAttribute('aria-description') ?? '').toContain('Ruido');
  expect(item('Moneda').getAttribute('aria-description') ?? '').toBe('');
  act(() => studio().selectTrack(studio().song.tracks[2]!.id));
  expect(item('Bajo redondo').getAttribute('data-fits')).toBe('true');
  expect(item('Flauta').getAttribute('data-fits')).toBe('false');
});

test('marca el sonido en uso en la pista y en el golpe seleccionados', async () => {
  expect(item('Héroe').getAttribute('aria-current')).toBe('true');
  expect(item('Flauta').getAttribute('aria-current')).toBeNull();
  act(() => {
    studio().selectTrack(studio().song.tracks[3]!.id);
    studio().selectHit(1);
  });
  expect(item('Hi-hat').getAttribute('aria-current')).toBe('true');
  expect(item('Caja de ruido').getAttribute('aria-current')).toBeNull();
  expect(item('Héroe').getAttribute('aria-current')).toBeNull();
});

test('«Solo en este patrón» solo en pistas melódicas y crea un override', () => {
  const toggle = screen.getByRole('switch', { name: es.sounds.onlyPattern });
  expect(toggle.getAttribute('aria-checked')).toBe('false');
  fireEvent.click(toggle);
  expect(toggle.getAttribute('aria-checked')).toBe('true');
  fireEvent.doubleClick(item('Flauta'));
  const lead = studio().song.tracks[0]!;
  expect(lead.instrument!.name).toBe('Héroe');
  expect(studio().song.patterns[0]!.overrides[lead.id]!.name).toBe('Flauta');
  expect(item('Flauta').getAttribute('aria-current')).toBe('true');
  expect(item('Héroe').getAttribute('aria-current')).toBeNull();
  act(() => studio().selectTrack(studio().song.tracks[3]!.id));
  expect(screen.queryByRole('switch')).toBeNull();
});

test('en batería aplica al golpe seleccionado', () => {
  act(() => {
    studio().selectTrack(studio().song.tracks[3]!.id);
    studio().selectHit(1);
  });
  fireEvent.doubleClick(item('Platillo'));
  expect(studio().song.tracks[3]!.kit!.map((h) => h.name)).toEqual(['Caja de ruido', 'Platillo']);
});

test('las flechas, Inicio y Fin mueven el foco; solo uno está en el orden de tabulación', () => {
  const buttons = PRESETS.map((p) => item(p.instrument.name));
  expect(buttons.filter((b) => b.tabIndex === 0)).toHaveLength(1);
  buttons[0]!.focus();
  fireEvent.keyDown(buttons[0]!, { key: 'ArrowDown' });
  expect(document.activeElement).toBe(buttons[1]);
  fireEvent.keyDown(buttons[1]!, { key: 'ArrowUp' });
  expect(document.activeElement).toBe(buttons[0]);
  fireEvent.keyDown(buttons[0]!, { key: 'End' });
  expect(document.activeElement).toBe(buttons.at(-1));
  fireEvent.keyDown(buttons.at(-1)!, { key: 'ArrowDown' });
  expect(document.activeElement).toBe(buttons.at(-1));
  fireEvent.keyDown(buttons.at(-1)!, { key: 'Home' });
  expect(document.activeElement).toBe(buttons[0]);
});

test('se arrastra con el tipo de preset y deja de sonar', () => {
  const button = item('Flauta');
  expect(button.getAttribute('draggable')).toBe('true');
  const data = new Map<string, string>();
  fireEvent.pointerDown(button);
  fireEvent.dragStart(button, {
    dataTransfer: { setData: (k: string, v: string) => data.set(k, v), effectAllowed: '' },
  });
  expect(findPreset(data.get(PRESET_MIME)!)!.instrument.name).toBe('Flauta');
  expect(sound.previewOff).toHaveBeenCalled();
});

test('al pulsar otro sonido, el foco que sale del anterior no corta el que suena', () => {
  const a = item('Flauta');
  const b = item('Héroe');
  a.focus();
  fireEvent.pointerDown(b);
  b.focus();
  act(() => void vi.advanceTimersByTime(1500));
  expect(sound.previewOff).not.toHaveBeenCalled();
  fireEvent.pointerUp(b);
  expect(sound.previewOff).toHaveBeenCalledTimes(1);
});

test('si el dueño pierde el foco mientras suena, se apaga', () => {
  const a = item('Flauta');
  a.focus();
  fireEvent.keyDown(a, { code: 'Space', key: ' ' });
  item('Héroe').focus();
  act(() => void vi.advanceTimersByTime(401));
  expect(sound.previewOff).toHaveBeenCalledTimes(1);
});

test('la batería se reparte en apartados con título, y cada sonido está en su apartado', () => {
  for (const [key, title] of Object.entries(es.sounds.groups)) {
    const list = screen.getByRole('list', { name: title });
    const expected = PRESETS.filter((p) => p.group === key).map((p) => p.instrument.name);
    expect(expected.length, key).toBeGreaterThan(0);
    expect(within(list).getAllByRole('button', { name: (n) => expected.includes(n) }).length, key).toBe(expected.length);
  }
  expect(within(screen.getByRole('list', { name: es.sounds.groups.toms! })).getByRole('button', { name: 'Timbal' })).toBeTruthy();
});

test('un golpe nuevo de ruido se pone en el golpe elegido de la pista de ruido', () => {
  const noise = studio().song.tracks[3]!;
  act(() => studio().selectTrack(noise.id));
  fireEvent.doubleClick(item('Crash'));
  expect(studio().song.tracks[3]!.kit![0]!).toMatchObject({ name: 'Crash', pitch: preset('Crash').pitch });
  expect(studio().song.tracks[3]!.kit![0]!.instrument.volume).toEqual(preset('Crash').instrument.volume);
  // Los de samples no caben en el ruido.
  fireEvent.doubleClick(item('Cencerro'));
  expect(studio().song.tracks[3]!.kit![0]!.name).toBe('Crash');
});

test('un golpe nuevo de samples se escucha en la pista de samples', () => {
  fireEvent.pointerDown(item('Cencerro'));
  expect(sound.preview.mock.calls.at(-1)![0]).toBe(studio().song.tracks[4]!.id);
  expect(sound.preview.mock.calls.at(-1)![1]).toBe(preset('Cencerro').pitch);
});
