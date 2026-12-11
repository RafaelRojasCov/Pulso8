// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { Select } from './Select';

const OPTIONS = [
  { value: 'c', label: 'Do' },
  { value: 'd', label: 'Re' },
  { value: 'e', label: 'Mi' },
  { value: 'f', label: 'Fa' },
  { value: 'g', label: 'Sol' },
  { value: 'a', label: 'La' },
  { value: 'b', label: 'Si' },
  { value: 'm', label: 'Mayor' },
  { value: 'n', label: 'Menor' },
  { value: 'x', label: 'Mixolidio' },
  { value: 'y', label: 'Mística' },
  { value: 'z', label: 'Zeta' },
];

let changes: string[] = [];
let outside: HTMLButtonElement;

function Harness({ initial = 'e' }: { initial?: string }) {
  const [value, setValue] = useState(initial);
  return (
    <Select
      label="Nota"
      value={value}
      options={OPTIONS}
      onChange={(next) => {
        changes.push(next);
        setValue(next);
      }}
    />
  );
}

const combo = () => screen.getByRole('combobox', { name: 'Nota' });
const listbox = () => screen.queryByRole('listbox');
const key = (name: string, init: KeyboardEventInit = {}) => fireEvent.keyDown(combo(), { key: name, ...init });
const activeLabel = () => document.getElementById(combo().getAttribute('aria-activedescendant')!)?.textContent;

function mockLayout(anchorTop: number, viewportHeight = 720) {
  window.innerHeight = viewportHeight;
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return this.tagName === 'BUTTON'
      ? ({ top: anchorTop, bottom: anchorTop + 24, left: 100, right: 164, width: 64, height: 24, x: 100, y: anchorTop } as DOMRect)
      : ({ top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0, x: 0, y: 0 } as DOMRect);
  });
  vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(500);
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(120);
}

beforeEach(() => {
  changes = [];
  // «Reducir movimiento»: la lista aparece y se va sin animación, y así se puede comprobar al instante.
  window.matchMedia = ((query: string) => ({
    matches: query.includes('reduce'),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    onchange: null,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
  render(
    <>
      <Harness />
      <button type="button">fuera</button>
    </>,
  );
  outside = screen.getByRole('button', { name: 'fuera' });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

test('cerrado es un combobox con la opción elegida y sin lista', () => {
  expect(combo().textContent).toBe('Mi');
  expect(combo().getAttribute('aria-haspopup')).toBe('listbox');
  expect(combo().getAttribute('aria-expanded')).toBe('false');
  expect(listbox()).toBeNull();
});

test.each([['Enter'], [' '], ['ArrowDown'], ['ArrowUp']])('%j abre la lista en la opción elegida', (open) => {
  combo().focus();
  key(open);
  expect(listbox()).not.toBeNull();
  expect(combo().getAttribute('aria-expanded')).toBe('true');
  expect(combo().getAttribute('aria-controls')).toBe(listbox()!.id);
  expect(activeLabel()).toBe('Mi');
});

test('Alt+Flecha abajo también abre', () => {
  key('ArrowDown', { altKey: true });
  expect(listbox()).not.toBeNull();
});

test('la lista expone opciones con aria-selected solo en la elegida y la marca con un icono', () => {
  key('Enter');
  const options = screen.getAllByRole('option');
  expect(options).toHaveLength(OPTIONS.length);
  expect(options.filter((o) => o.getAttribute('aria-selected') === 'true').map((o) => o.textContent)).toEqual(['Mi']);
  expect(options[2]!.querySelector('svg')).not.toBeNull();
  expect(options[3]!.querySelector('svg')).toBeNull();
  expect(listbox()!.getAttribute('aria-label')).toBe('Nota');
});

test('las flechas, Inicio, Fin y Re Pág/Av Pág mueven la opción activa sin salirse de la lista', () => {
  key('Enter');
  key('ArrowDown');
  expect(activeLabel()).toBe('Fa');
  key('ArrowUp');
  key('ArrowUp');
  expect(activeLabel()).toBe('Re');
  key('Home');
  expect(activeLabel()).toBe('Do');
  key('ArrowUp');
  expect(activeLabel()).toBe('Do');
  key('End');
  expect(activeLabel()).toBe('Zeta');
  key('PageUp');
  expect(activeLabel()).toBe('Re');
  key('PageDown');
  expect(activeLabel()).toBe('Zeta');
  expect(changes).toEqual([]);
});

test('escribir las primeras letras salta a la opción; repetir una letra recorre las que empiezan por ella', () => {
  combo().focus();
  key('Enter');
  for (const expected of ['Mayor', 'Menor', 'Mixolidio', 'Mística', 'Mi']) {
    vi.useFakeTimers();
    key('m');
    vi.advanceTimersByTime(700);
    vi.useRealTimers();
    expect(activeLabel()).toBe(expected);
  }
  key('Home');
  key('m');
  key('i');
  key('x');
  expect(activeLabel()).toBe('Mixolidio');
});

test('escribir con el selector cerrado lo abre en la opción que coincide', () => {
  key('z');
  expect(activeLabel()).toBe('Zeta');
});

test('Enter elige, cierra y devuelve el foco al botón', () => {
  combo().focus();
  key('Enter');
  key('End');
  key('Enter');
  expect(changes).toEqual(['z']);
  return waitFor(() => {
    expect(listbox()).toBeNull();
    expect(combo().textContent).toBe('Zeta');
    expect(document.activeElement).toBe(combo());
  });
});

test('Espacio elige', () => {
  key('Enter');
  key('ArrowDown');
  key(' ');
  expect(changes).toEqual(['f']);
});

test('Escape cierra sin cambiar y devuelve el foco', async () => {
  combo().focus();
  key('Enter');
  key('End');
  key('Escape');
  await waitFor(() => expect(listbox()).toBeNull());
  expect(changes).toEqual([]);
  expect(combo().textContent).toBe('Mi');
  expect(document.activeElement).toBe(combo());
});

test('Tab elige la opción activa y cierra sin impedir el Tab', async () => {
  key('Enter');
  key('ArrowDown');
  const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
  act(() => void combo().dispatchEvent(tab));
  expect(tab.defaultPrevented).toBe(false);
  expect(changes).toEqual(['f']);
  await waitFor(() => expect(listbox()).toBeNull());
});

test('un clic abre; un clic en una opción la elige', async () => {
  fireEvent.click(combo(), { detail: 1 });
  expect(listbox()).not.toBeNull();
  fireEvent.click(screen.getByRole('option', { name: 'Sol' }));
  expect(changes).toEqual(['g']);
  await waitFor(() => expect(listbox()).toBeNull());
  // Elegida con el ratón, el selector suelta el foco para que Espacio vuelva a reproducir.
  expect(document.activeElement).not.toBe(combo());
});

test('pasar el cursor resalta la opción sin elegirla', () => {
  key('Enter');
  fireEvent.pointerMove(screen.getByRole('option', { name: 'La' }));
  expect(activeLabel()).toBe('La');
  expect(changes).toEqual([]);
});

test('pulsar fuera cierra sin cambiar', async () => {
  key('Enter');
  fireEvent.pointerDown(outside);
  await waitFor(() => expect(listbox()).toBeNull());
  expect(changes).toEqual([]);
});

test('con espacio abajo la lista se abre hacia abajo', () => {
  mockLayout(100);
  key('Enter');
  const style = listbox()!.style;
  expect(parseInt(style.top)).toBe(124 + 4);
  expect(parseInt(style.maxHeight)).toBe(288);
});

test('sin espacio abajo se abre hacia arriba y no pasa del borde', () => {
  mockLayout(680);
  key('Enter');
  const style = listbox()!.style;
  expect(parseInt(style.top)).toBeLessThan(680);
  expect(parseInt(style.top) + Math.min(500, parseInt(style.maxHeight))).toBe(680 - 4);
  expect(parseInt(style.top)).toBeGreaterThanOrEqual(8);
});

test('al cambiar el tamaño de la ventana se recoloca', () => {
  mockLayout(100);
  key('Enter');
  expect(parseInt(listbox()!.style.top)).toBe(128);
  vi.restoreAllMocks();
  mockLayout(680);
  act(() => void window.dispatchEvent(new Event('resize')));
  expect(parseInt(listbox()!.style.top)).toBeLessThan(680);
});

test('dentro de un <dialog> la lista se monta dentro del diálogo', () => {
  cleanup();
  render(
    <dialog open>
      <Harness />
    </dialog>,
  );
  fireEvent.keyDown(screen.getByRole('combobox', { name: 'Nota' }), { key: 'Enter' });
  expect(listbox()!.closest('dialog')).not.toBeNull();
});

test('recolocar la lista no cambia hasta dónde está desplazada', () => {
  mockLayout(100);
  key('Enter');
  const el = listbox()!;
  el.scrollTop = 40;
  const before = el.scrollTop;
  act(() => void window.dispatchEvent(new Event('resize')));
  expect(el.scrollTop).toBe(before);
});
