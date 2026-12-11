// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, expect, test } from 'vitest';
import { NumberField } from './NumberField';

let log: string[] = [];

function Tempo() {
  const [value, setValue] = useState(120);
  return (
    <NumberField
      label="Tempo"
      value={value}
      min={60}
      max={240}
      onChange={(next) => {
        log.push(String(next));
        setValue(next);
      }}
      onGestureStart={() => log.push('inicio')}
      onGestureEnd={() => log.push('fin')}
    />
  );
}

function setup() {
  log = [];
  render(<Tempo />);
  return screen.getByRole('spinbutton') as HTMLInputElement;
}

afterEach(cleanup);

function type(input: HTMLInputElement, text: string) {
  input.focus();
  fireEvent.change(input, { target: { value: text } });
}

test('escribir aplica el número al pulsar Intro y suelta el foco', () => {
  const input = setup();
  type(input, '90');
  expect(log).toEqual([]);
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(log).toEqual(['90']);
  expect(document.activeElement).not.toBe(input);
});

test('escribir aplica el número al salir, dentro de los límites', () => {
  const input = setup();
  type(input, '999');
  fireEvent.blur(input);
  type(input, '3');
  fireEvent.blur(input);
  expect(log).toEqual(['240', '60']);
});

test('lo que no es un número, o Escape, deja el valor anterior', () => {
  const input = setup();
  type(input, 'rápido');
  fireEvent.blur(input);
  type(input, '');
  fireEvent.blur(input);
  type(input, '90');
  fireEvent.keyDown(input, { key: 'Escape' });
  expect(log).toEqual([]);
  expect(input.value).toBe('120');
});

test('una flecha mantenida es un solo gesto', () => {
  const input = setup();
  input.focus();
  fireEvent.keyDown(input, { key: 'ArrowUp' });
  fireEvent.keyDown(input, { key: 'ArrowUp', repeat: true });
  fireEvent.keyDown(input, { key: 'ArrowDown', repeat: true });
  fireEvent.keyUp(input, { key: 'ArrowUp' });
  expect(log).toEqual(['inicio', '121', '122', '121', 'fin']);
});

test('la flecha parte de lo que se está escribiendo', () => {
  const input = setup();
  type(input, '90');
  fireEvent.keyDown(input, { key: 'ArrowUp' });
  fireEvent.keyUp(input, { key: 'ArrowUp' });
  expect(log).toEqual(['inicio', '91', 'fin']);
});

test('arrastrar cambia el valor en un solo gesto y no pasa de los límites', () => {
  const input = setup();
  fireEvent.pointerDown(input, { button: 0, pointerId: 1, clientY: 500 });
  fireEvent.pointerMove(input, { pointerId: 1, clientY: 499 });
  expect(log).toEqual([]);
  fireEvent.pointerMove(input, { pointerId: 1, clientY: 480 });
  fireEvent.pointerMove(input, { pointerId: 1, clientY: 0 });
  fireEvent.pointerUp(input, { pointerId: 1, clientY: 0 });
  fireEvent.pointerMove(input, { pointerId: 1, clientY: 900 });
  expect(log).toEqual(['inicio', '130', '240', 'fin']);
  expect(document.activeElement).not.toBe(input);
});

test('también se arrastra hacia los lados', () => {
  const input = setup();
  fireEvent.pointerDown(input, { button: 0, pointerId: 1, clientX: 100, clientY: 500 });
  fireEvent.pointerMove(input, { pointerId: 1, clientX: 60, clientY: 500 });
  fireEvent.pointerUp(input, { pointerId: 1, clientX: 60, clientY: 500 });
  expect(log).toEqual(['inicio', '100', 'fin']);
});

test('un clic sin arrastrar lo deja listo para escribir', () => {
  const input = setup();
  fireEvent.pointerDown(input, { button: 0, pointerId: 1, clientY: 500 });
  fireEvent.pointerUp(input, { pointerId: 1, clientY: 500 });
  expect(document.activeElement).toBe(input);
  expect(log).toEqual([]);
});

test('si desaparece a medio gesto, lo cierra', () => {
  const input = setup();
  input.focus();
  fireEvent.keyDown(input, { key: 'ArrowUp' });
  cleanup();
  expect(log.at(-1)).toBe('fin');
});
