// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { PlayerFrame } from '../audio/player';
import { formatTime } from '../audio/clock';
import { es } from '../i18n/es';

const fake = vi.hoisted(() => ({
  frame: (_: PlayerFrame) => {},
  error: (_: string) => {},
  sampleRate: 48_000 as number | null,
  /** Saltos que ha recibido el motor falso: los cuadros que manda lo dicen, como el de verdad. */
  seeks: 0,
}));

vi.mock('../audio/playback', async (original) => {
  const module = await original<typeof import('../audio/playback')>();
  const { useStudio } = await import('../song/store');
  const { useStore } = await import('zustand');
  const playback = module.createPlayback({
    createPlayer: () => ({
      start: () => Promise.resolve(),
      load() {},
      play() {},
      pause() {},
      resume() {},
      seek() {
        fake.seeks += 1;
      },
      stop() {},
      preview() {},
      previewOff() {},
      onFrame(cb: (frame: PlayerFrame) => void) {
        fake.frame = cb;
        return () => {};
      },
      onError(cb: (message: string) => void) {
        fake.error = cb;
        return () => {};
      },
      close() {},
      get sampleRate() {
        return fake.sampleRate;
      },
    }),
    studio: useStudio,
    hasGesture: () => true,
  });
  return { ...module, playback, usePlayback: () => useStore(playback.store) };
});

const { playback } = await import('../audio/playback');
const { useStudio } = await import('../song/store');
const { TimeDisplay } = await import('./TimeDisplay');

const t = es.time;
const send = (playing: boolean, tick: number, paused = false) =>
  act(() => fake.frame({ tick, playing, paused, seeks: fake.seeks, scopes: [] }));
const now = () => screen.getByTestId('time-now').textContent;
const total = () => screen.getByTestId('time-total').textContent;
const secondsAt = (tick: number) => formatTime(playback.positionAt(tick).seconds);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'setTimeout', 'clearTimeout'] });
  act(() => {
    playback.stop();
    playback.setLoop(true);
    useStudio.getState().edit((song) => void (song.bpm = 140));
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('parado', () => {
  test('00:00.000 y la duración del patrón; el grupo tiene nombre y cifras tabulares', () => {
    render(<TimeDisplay />);
    expect(now()).toBe('00:00.000');
    expect(total()).toBe(formatTime(playback.position().durationSeconds));
    expect(total()).not.toBe('00:00.000');
    expect(screen.getByRole('group', { name: t.label })).toBeTruthy();
    expect(screen.getByTestId('time-now').parentElement!.className).toContain('tabular-nums');
  });
});

describe('al mover el cabezal a mano', () => {
  test('parado: el temporizador enseña ese tiempo en el acto, y Detener lo devuelve a cero', () => {
    render(<TimeDisplay />);
    act(() => playback.seek(192));
    expect(now()).toBe(secondsAt(192));
    expect(now()).not.toBe('00:00.000');
    // Los cuadros del motor, antes y después de saltar, no lo mueven de ahí.
    act(() => fake.frame({ tick: 0, playing: false, paused: false, seeks: fake.seeks - 1, scopes: [] }));
    expect(now()).toBe(secondsAt(192));
    send(false, 192, true);
    expect(now()).toBe(secondsAt(192));
    act(() => playback.stop());
    expect(now()).toBe('00:00.000');
  });

  test('en pausa: cambia el tiempo; sonando: pasa a ser el del punto nuevo y sigue desde ahí', () => {
    render(<TimeDisplay />);
    act(() => playback.toggle());
    send(true, 96);
    act(() => playback.toggle());
    send(false, 100, true);
    act(() => playback.seek(288));
    expect(now()).toBe(secondsAt(288));
    act(() => playback.toggle());
    send(true, 288);
    act(() => playback.seek(48));
    expect(now()).toBe(secondsAt(48));
  });
});

describe('sonando', () => {
  test('avanza entre cuadros, interpolando al tempo', () => {
    render(<TimeDisplay />);
    act(() => playback.toggle());
    send(true, 96);
    const base = now();
    expect(base).toBe(secondsAt(96));
    act(() => void vi.advanceTimersByTime(50));
    const later = now()!;
    expect(later > base!).toBe(true);
    // 50 ms de reloj = 50 ms de música (a lo sumo 17 ms por redondeo de cuadros de pantalla).
    const ms = (s: string) => Number(s.slice(3, 5)) * 1000 + Number(s.slice(6));
    expect(Math.abs(ms(later) - ms(base!) - 50)).toBeLessThanOrEqual(20);
  });

  test('no se adelanta si dejan de llegar cuadros', () => {
    render(<TimeDisplay />);
    act(() => playback.toggle());
    send(true, 96);
    act(() => void vi.advanceTimersByTime(5000));
    const ms = (s: string) => Number(s.slice(3, 5)) * 1000 + Number(s.slice(6));
    expect(ms(now()!) - ms(secondsAt(96))).toBeLessThanOrEqual(101);
  });

  test('con repetir vuelve a 0 en cada vuelta', () => {
    render(<TimeDisplay />);
    act(() => playback.toggle());
    const end = playback.position().durationTicks;
    send(true, end - 1);
    act(() => void vi.advanceTimersByTime(80));
    expect(now()! < '00:01.000').toBe(true);
    send(true, 5);
    expect(now()).toBe(secondsAt(5));
  });

  test('sin repetir se queda en la duración al llegar al final', () => {
    render(<TimeDisplay />);
    act(() => playback.setLoop(false));
    act(() => playback.toggle());
    const end = playback.position().durationTicks;
    send(true, end - 1);
    act(() => void vi.advanceTimersByTime(80));
    expect(now()).toBe(total());
  });

  test('no avisa a los lectores de pantalla mientras suena', () => {
    render(<TimeDisplay />);
    act(() => playback.toggle());
    send(true, 200);
    act(() => void vi.advanceTimersByTime(300));
    expect(screen.getByRole('status').textContent).toBe('');
    expect(screen.getByTestId('time-now').getAttribute('aria-hidden')).toBe('true');
  });
});

describe('en pausa', () => {
  function pausedAt(tick: number) {
    act(() => playback.toggle());
    send(true, tick - 10);
    act(() => playback.toggle());
    send(false, tick, true);
  }

  test('muestra exactamente el instante de position() y no se mueve', () => {
    render(<TimeDisplay />);
    pausedAt(250);
    expect(now()).toBe(formatTime(playback.position().seconds));
    expect(now()).toBe(secondsAt(250));
    act(() => void vi.advanceTimersByTime(1000));
    send(false, 250, true);
    expect(now()).toBe(secondsAt(250));
  });

  test('anuncia dónde quedó, y se calla al reanudar', () => {
    render(<TimeDisplay />);
    pausedAt(250);
    expect(screen.getByRole('status').textContent).toBe(t.pausedAt(secondsAt(250), total()!));
    act(() => playback.toggle());
    expect(screen.getByRole('status').textContent).toBe('');
  });

  test('cambiar el tempo cambia el tiempo actual y la duración', () => {
    render(<TimeDisplay />);
    pausedAt(250);
    const [nowBefore, totalBefore] = [now(), total()];
    act(() => useStudio.getState().edit((song) => void (song.bpm = 70)));
    expect(now()).not.toBe(nowBefore);
    expect(total()).not.toBe(totalBefore);
    expect(now()).toBe(secondsAt(250));
    expect(total()).toBe(formatTime(playback.position().durationSeconds));
  });

  test('añadir compases alarga la duración sin mover el instante', () => {
    render(<TimeDisplay />);
    pausedAt(250);
    const before = playback.position().durationTicks;
    act(() => useStudio.getState().edit((song) => void (song.patterns.find((p) => p.id === useStudio.getState().selectedPatternId)!.bars += 2)));
    expect(playback.position().durationTicks).toBeGreaterThan(before);
    expect(total()).toBe(formatTime(playback.position().durationSeconds));
    expect(now()).toBe(secondsAt(250));
  });
});

describe('detener, cambiar de patrón y errores', () => {
  test('Detener vuelve a 00:00.000 y anuncia «Detenido»', () => {
    render(<TimeDisplay />);
    act(() => playback.toggle());
    send(true, 300);
    act(() => playback.stop());
    send(false, 0);
    expect(now()).toBe('00:00.000');
    expect(screen.getByRole('status').textContent).toBe(t.stopped);
  });

  test('un error del motor mientras suena deja 00:00.000', () => {
    render(<TimeDisplay />);
    act(() => playback.toggle());
    send(true, 300);
    act(() => fake.error('se rompió'));
    expect(now()).toBe('00:00.000');
  });

  test('otro patrón: la duración es la suya', () => {
    render(<TimeDisplay />);
    const { song, selectedPatternId } = useStudio.getState();
    const other = song.patterns.find((p) => p.id !== selectedPatternId);
    if (!other) return;
    act(() => useStudio.getState().selectPattern(other.id));
    expect(total()).toBe(formatTime(playback.position().durationSeconds));
  });
});

describe('posición musical', () => {
  test('un clic alterna entre tiempo y compás.tiempo.paso', () => {
    render(<TimeDisplay />);
    act(() => playback.toggle());
    send(true, 96 + 24);
    act(() => playback.toggle());
    send(false, 96 + 24, true);
    fireEvent.click(screen.getByRole('button', { name: t.toMusical }));
    expect(now()).toBe('01.2.2');
    expect(total()).toMatch(/^\d+ compa/);
    fireEvent.click(screen.getByRole('button', { name: t.toTime }));
    expect(now()).toBe(secondsAt(120));
  });
});
