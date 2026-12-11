// @vitest-environment happy-dom
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';

const sound = vi.hoisted(() => ({
  listeners: new Set<(frame: unknown) => void>(),
  onFrame: (listener: (frame: unknown) => void) => {
    sound.listeners.add(listener);
    return () => sound.listeners.delete(listener);
  },
}));
vi.mock('../../audio/playback', () => ({ playback: sound }));

const { Playhead } = await import('./Playhead');

afterEach(cleanup);

const send = (tick: number, playing: boolean, paused: boolean) =>
  act(() => sound.listeners.forEach((listener) => listener({ tick, playing, paused, scopes: [] })));

test('se ve al sonar, se queda quieto en su sitio en pausa y se oculta al parar', () => {
  const { container } = render(<Playhead pixelsPerTick={2} offset={10} />);
  const line = container.querySelector<HTMLElement>('[data-playhead]')!;
  send(0, false, false);
  expect(line.style.visibility).toBe('hidden');
  send(50, true, false);
  expect(line.style.visibility).toBe('visible');
  expect(line.style.transform).toBe('translateX(100px)');
  // En pausa, los cuadros siguen llegando con la misma posición.
  send(60, false, true);
  send(60, false, true);
  expect(line.style.visibility).toBe('visible');
  expect(line.style.transform).toBe('translateX(120px)');
  send(60, true, false);
  send(61, true, false);
  expect(line.style.transform).toBe('translateX(122px)');
  send(0, false, false);
  expect(line.style.visibility).toBe('hidden');
});
