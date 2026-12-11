// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MotionGlobalConfig } from 'motion/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { es } from '../i18n/es';

const sound = vi.hoisted(() => ({ toggle: vi.fn(), stop: vi.fn(), setLoop: vi.fn() }));
const state = vi.hoisted(() => ({ playing: false, paused: false, loop: true, error: null as string | null }));
vi.mock('./TimeDisplay', () => ({ TimeDisplay: () => null }));
vi.mock('../audio/playback', () => ({ playback: sound, usePlayback: () => state }));
vi.mock('./appSession', () => ({
  session: { newSong: vi.fn(), open: vi.fn(), save: vi.fn(), saveAs: vi.fn() },
}));

MotionGlobalConfig.skipAnimations = true;
const { TopBar } = await import('./TopBar');

const t = es.topBar;
const stopName = `${t.stop} (${es.shortcuts.stop.other})`;
const button = (name: string) => screen.getByRole('button', { name });
const setState = (next: Partial<typeof state>) => Object.assign(state, { playing: false, paused: false }, next);

beforeEach(() => {
  vi.clearAllMocks();
  setState({});
});
afterEach(cleanup);

describe('parado', () => {
  test('Reproducir está activo y Detener, deshabilitado pero alcanzable con el teclado', () => {
    render(<TopBar />);
    expect(button(t.play).getAttribute('aria-disabled')).toBeNull();
    const stop = button(stopName);
    expect(stop.getAttribute('aria-disabled')).toBe('true');
    stop.focus();
    expect(document.activeElement).toBe(stop);
    fireEvent.click(stop);
    expect(sound.stop).not.toHaveBeenCalled();
  });

  test('Reproducir llama a alternar', () => {
    render(<TopBar />);
    fireEvent.click(button(t.play));
    expect(sound.toggle).toHaveBeenCalledTimes(1);
  });
});

describe('sonando', () => {
  beforeEach(() => setState({ playing: true }));

  test('el botón principal pasa a ser Pausar y Detener se activa', () => {
    render(<TopBar />);
    expect(screen.queryByRole('button', { name: t.play })).toBeNull();
    fireEvent.click(button(t.pause));
    expect(sound.toggle).toHaveBeenCalledTimes(1);
    const stop = button(stopName);
    expect(stop.getAttribute('aria-disabled')).toBeNull();
    fireEvent.click(stop);
    expect(sound.stop).toHaveBeenCalledTimes(1);
  });
});

describe('en pausa', () => {
  beforeEach(() => setState({ paused: true }));

  test('el botón principal pasa a ser Reanudar; Detener sigue activo', () => {
    render(<TopBar />);
    expect(screen.queryByRole('button', { name: t.pause })).toBeNull();
    fireEvent.click(button(t.resume));
    expect(sound.toggle).toHaveBeenCalledTimes(1);
    fireEvent.click(button(stopName));
    expect(sound.stop).toHaveBeenCalledTimes(1);
  });
});

test('los iconos se cambian al pasar de reproducir a pausar y a reanudar', async () => {
  const { rerender, container } = render(<TopBar />);
  const icons = () =>
    [...container.querySelectorAll('[role="group"] [data-icon]')].map((el) => el.getAttribute('data-icon'));
  expect(icons()).toEqual(['play']);
  setState({ playing: true });
  rerender(<TopBar />);
  await waitFor(() => expect(icons()).toEqual(['pause']));
  setState({ paused: true });
  rerender(<TopBar />);
  await waitFor(() => expect(icons()).toEqual(['play']));
});

test('los atajos están en los lectores de pantalla y en las explicaciones', async () => {
  render(<TopBar />);
  expect(button(t.play).getAttribute('aria-keyshortcuts')).toBe('Space');
  expect(button(stopName).getAttribute('aria-keyshortcuts')).toBe('Shift+Space');
  setState({ playing: true });
  vi.useFakeTimers();
  try {
    cleanup();
    render(<TopBar />);
    const stop = button(stopName);
    fireEvent.pointerEnter(stop, { pointerType: 'mouse' });
    fireEvent.pointerOver(stop, { pointerType: 'mouse' });
    act(() => void vi.advanceTimersByTime(500));
    const tip = screen.getByRole('tooltip');
    expect(tip.textContent).toContain(es.shortcuts.stop.other);
    expect(tip.textContent).toContain(t.stopHint);
  } finally {
    vi.useRealTimers();
  }
});

test('el grupo de reproducción tiene nombre y el botón de repetir sigue ahí', () => {
  render(<TopBar />);
  expect(screen.getByRole('group', { name: t.transport })).toBeTruthy();
  fireEvent.click(button(t.loop));
  expect(sound.setLoop).toHaveBeenCalledWith(false);
});
