// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { es } from '../../i18n/es';
import { useStudio } from '../../song/store';

const sound = vi.hoisted(() => ({
  listeners: new Set<(frame: unknown) => void>(),
  onFrame: (listener: (frame: unknown) => void) => {
    sound.listeners.add(listener);
    return () => sound.listeners.delete(listener);
  },
  seekListeners: new Set<(tick: number) => void>(),
  onSeek: (listener: (tick: number) => void) => {
    sound.seekListeners.add(listener);
    return () => sound.seekListeners.delete(listener);
  },
  status: 'stopped' as 'stopped' | 'playing' | 'paused',
  at: 0,
  seeks: [] as number[],
  seek: (tick: number) => {
    sound.seeks.push(tick);
    sound.at = tick;
    if (sound.status === 'stopped') sound.status = 'paused';
    sound.seekListeners.forEach((listener) => listener(tick));
  },
  position: () => ({ status: sound.status, tick: sound.at }),
  store: {
    getState: () => ({ playing: sound.status === 'playing', paused: sound.status === 'paused' }),
  },
}));
vi.mock('../../audio/playback', () => ({ playback: sound }));

const { Playhead, PlayheadHandle } = await import('./Playhead');
const { scrub } = await import('../scrub');

beforeEach(() => {
  sound.status = 'stopped';
  sound.at = 0;
  sound.seeks.length = 0;
  // 120 ppm, 4/4: un compás son 2 s.
  useStudio.getState().edit((song) => {
    song.bpm = 120;
    song.beatsPerBar = 4;
  });
});
afterEach(cleanup);

const send = (tick: number, playing: boolean, paused: boolean) =>
  act(() => sound.listeners.forEach((listener) => listener({ tick, playing, paused, seeks: 0, scopes: [] })));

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

test('oculta, la línea vuelve al principio: no ensancha la vista con una posición vieja', () => {
  // Si se quedara al final de un patrón largo, al acortarlo la vista podría quedar desplazada a un hueco vacío.
  const { container } = render(<Playhead pixelsPerTick={2} offset={10} />);
  const line = container.querySelector<HTMLElement>('[data-playhead]')!;
  send(2000, true, false);
  expect(line.style.transform).toBe('translateX(4000px)');
  send(0, false, false);
  expect(line.style.visibility).toBe('hidden');
  expect(line.style.transform).toBe('translateX(0px)');
});

test('la línea no recoge clics: no se interpone con lo que hay debajo', () => {
  const { container } = render(<Playhead pixelsPerTick={2} offset={10} />);
  const line = container.querySelector<HTMLElement>('[data-playhead]')!;
  expect(line.className).toContain('pointer-events-none');
  expect(line.getAttribute('aria-hidden')).toBe('true');
});

test('un salto a mano se ve en el acto, antes del cuadro del motor; mientras se arrastra manda el arrastre', () => {
  const { container } = render(<Playhead pixelsPerTick={2} offset={10} />);
  const line = container.querySelector<HTMLElement>('[data-playhead]')!;
  sound.status = 'paused';
  act(() => sound.seek(40));
  expect(line.style.visibility).toBe('visible');
  expect(line.style.transform).toBe('translateX(80px)');
  act(() => scrub.setState({ tick: 100 }));
  expect(line.style.transform).toBe('translateX(200px)');
  // Sonando mientras se arrastra: el cuadro del motor no mueve la línea de donde se arrastra.
  send(10, true, false);
  expect(line.style.transform).toBe('translateX(200px)');
  act(() => scrub.setState({ tick: null }));
  expect(line.style.transform).toBe('translateX(20px)');
});

/** Un patrón de 2 compases (768 ticks) a 1 px por tick; la regla empieza a 100 px. */
function handleSetup(extra: Partial<Parameters<typeof PlayheadHandle>[0]> = {}) {
  /** Lo que ve un ancestro con su propio `onKeyDown`, como el piano roll. */
  const outside = vi.fn();
  const view = render(
    <div style={{ position: 'relative', width: 1000 }} onKeyDown={outside}>
      <PlayheadHandle pixelsPerTick={1} offset={100} ticks={768} {...extra} />
    </div>,
  );
  const area = view.container.querySelector<HTMLElement>('[data-playhead-ruler]')!;
  // happy-dom no hace maquetación: la zona empieza en x = 100.
  area.getBoundingClientRect = () => ({ left: 100, top: 0, right: 1000, bottom: 20, width: 900, height: 20, x: 100, y: 0, toJSON() {} });
  area.setPointerCapture = vi.fn();
  return { ...view, area, outside, handle: () => screen.getByRole('slider', { name: es.playhead.label }) };
}
const pointer = (type: string, init: PointerEventInit) =>
  new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, pointerId: 1, ...init });

test('el asa es un deslizador con nombre, límites y valor con el tiempo y el compás', () => {
  const { handle } = handleSetup();
  const slider = handle();
  expect(slider.getAttribute('aria-valuemin')).toBe('0');
  expect(slider.getAttribute('aria-valuemax')).toBe('768');
  expect(slider.getAttribute('aria-orientation')).toBe('horizontal');
  expect(slider.tabIndex).toBe(0);
  expect(slider.getAttribute('aria-description')).toBe(es.playhead.description);
  expect(slider.getAttribute('aria-valuenow')).toBe('0');
  expect(slider.getAttribute('aria-valuetext')).toBe('00:00.000, compás 1, tiempo 1, paso 1');
  // 504 ticks a 120 ppm: 2,625 s, en el compás 2, tiempo 2, paso 2.
  send(504, false, true);
  expect(slider.getAttribute('aria-valuenow')).toBe('504');
  expect(slider.getAttribute('aria-valuetext')).toBe('00:02.625, compás 2, tiempo 2, paso 2');
  expect(slider.style.transform).toBe('translateX(492px)');
});

test('sonando, el valor leído no cambia en cada cuadro', () => {
  vi.useFakeTimers({ toFake: ['performance'] });
  try {
    const { handle } = handleSetup();
    const slider = handle();
    send(24, true, false);
    send(48, true, false);
    send(72, true, false);
    // Se mueve el asa, pero lo que leería un lector de pantalla se renueva cada cierto tiempo.
    expect(slider.style.transform).toBe('translateX(60px)');
    expect(slider.getAttribute('aria-valuenow')).toBe('0');
    vi.advanceTimersByTime(1500);
    send(96, true, false);
    expect(slider.getAttribute('aria-valuenow')).toBe('96');
  } finally {
    vi.useRealTimers();
  }
});

test('parado, clic en la regla coloca el cabezal en el paso más cercano y lo deja en pausa ahí', () => {
  const { area } = handleSetup();
  // x = 100 + 400 px: 400 ticks, que ajustan al paso 408 (17 pasos).
  act(() => void area.dispatchEvent(pointer('pointerdown', { clientX: 500 })));
  expect(sound.seeks).toEqual([408]);
  expect(sound.status).toBe('paused');
  act(() => void area.dispatchEvent(pointer('pointerup', { clientX: 500 })));
  expect(sound.seeks).toEqual([408]);
  expect(scrub.getState().tick).toBeNull();
});

test('arrastrar: sigue al ratón con ajuste a los pasos; con Alt, al tick; dentro del patrón', () => {
  const { area } = handleSetup();
  act(() => void area.dispatchEvent(pointer('pointerdown', { clientX: 100 })));
  act(() => void area.dispatchEvent(pointer('pointermove', { clientX: 140 }))); // 40 -> 48
  act(() => void area.dispatchEvent(pointer('pointermove', { clientX: 143 }))); // 43 -> 48: sin cambio
  act(() => void area.dispatchEvent(pointer('pointermove', { clientX: 143, altKey: true }))); // 43
  act(() => void area.dispatchEvent(pointer('pointermove', { clientX: 5000 }))); // más allá del final
  act(() => void area.dispatchEvent(pointer('pointermove', { clientX: -300 }))); // antes del principio
  act(() => void area.dispatchEvent(pointer('pointerup', { clientX: -300 })));
  expect(sound.seeks).toEqual([0, 48, 43, 768, 0]);
});

test('mientras se arrastra se ve un globo con el tiempo y la posición musical, y se quita al soltar', () => {
  const { area, container } = handleSetup();
  expect(container.querySelector('[data-playhead-bubble]')).toBeNull();
  act(() => void area.dispatchEvent(pointer('pointerdown', { clientX: 100 + 384 })));
  const bubble = container.querySelector('[data-playhead-bubble]')!;
  expect(bubble.textContent).toBe(es.playhead.bubble('00:02.000', '02.1.1'));
  expect(bubble.getAttribute('aria-hidden')).toBe('true');
  act(() => void area.dispatchEvent(pointer('pointermove', { clientX: 100 + 408 })));
  expect(bubble.textContent).toBe(es.playhead.bubble('00:02.125', '02.1.2'));
  act(() => void area.dispatchEvent(pointer('pointerup', { clientX: 100 + 408 })));
  expect(container.querySelector('[data-playhead-bubble]')).toBeNull();
});

test('sonando, arrastrar no salta hasta soltar, y entonces salta una sola vez', () => {
  const { area, handle } = handleSetup();
  sound.status = 'playing';
  act(() => void area.dispatchEvent(pointer('pointerdown', { clientX: 100 + 96 })));
  act(() => void area.dispatchEvent(pointer('pointermove', { clientX: 100 + 192 })));
  act(() => void area.dispatchEvent(pointer('pointermove', { clientX: 100 + 384 })));
  expect(sound.seeks).toEqual([]);
  // El asa enseña adónde se irá.
  expect(handle().style.transform).toBe('translateX(372px)');
  act(() => void area.dispatchEvent(pointer('pointerup', { clientX: 100 + 384 })));
  expect(sound.seeks).toEqual([384]);
});

test('solo el botón principal arrastra, y cancelar un arrastre sonando no salta', () => {
  const { area } = handleSetup();
  sound.status = 'playing';
  act(() => void area.dispatchEvent(pointer('pointerdown', { clientX: 200, button: 2 })));
  expect(scrub.getState().tick).toBeNull();
  act(() => void area.dispatchEvent(pointer('pointerdown', { clientX: 200 })));
  expect(scrub.getState().tick).toBe(96);
  act(() => void area.dispatchEvent(pointer('pointercancel', {})));
  expect(scrub.getState().tick).toBeNull();
  expect(sound.seeks).toEqual([]);
});

test('el teclado mueve el asa enfocada: paso, compás, tick, Inicio y Fin; y no deja pasar las teclas', () => {
  const { handle, outside } = handleSetup();
  const slider = handle();
  const press = (key: string, init: KeyboardEventInit = {}) => fireEvent.keyDown(slider, { key, ...init });
  press('ArrowRight');
  press('ArrowRight');
  press('ArrowRight', { shiftKey: true });
  press('ArrowLeft');
  press('ArrowRight', { altKey: true });
  press('End');
  press('Home');
  expect(sound.seeks).toEqual([24, 48, 384, 360, 361, 768, 0]);
  // Ni la cuadrícula ni el piano roll (que escuchan en un ancestro) reciben estas teclas.
  expect(outside).not.toHaveBeenCalled();
  // Las demás teclas siguen su camino.
  press('a');
  press('Enter');
  expect(outside).toHaveBeenCalledTimes(2);
  expect(sound.seeks).toHaveLength(7);
  // Con Cmd o Ctrl no son del asa.
  press('ArrowRight', { ctrlKey: true });
  press('ArrowRight', { metaKey: true });
  expect(sound.seeks).toHaveLength(7);
});

test('el teclado no pasa del inicio ni del final', () => {
  const { handle } = handleSetup();
  fireEvent.keyDown(handle(), { key: 'ArrowLeft' });
  expect(sound.seeks).toEqual([0]);
  sound.at = 768;
  fireEvent.keyDown(handle(), { key: 'ArrowRight' });
  expect(sound.seeks).toEqual([0, 768]);
});

test('con otra división, el ajuste y las flechas usan esa', () => {
  const { area, handle } = handleSetup({ grid: 96 });
  act(() => void area.dispatchEvent(pointer('pointerdown', { clientX: 100 + 130 })));
  expect(sound.seeks).toEqual([96]);
  fireEvent.keyDown(handle(), { key: 'ArrowRight' });
  expect(sound.seeks.at(-1)).toBe(192);
});
