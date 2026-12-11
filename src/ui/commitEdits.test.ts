// @vitest-environment happy-dom
import { afterEach, expect, test } from 'vitest';
import { commitEdits } from './commitEdits';

afterEach(() => (document.body.innerHTML = ''));

function focused(html: string): HTMLElement {
  document.body.innerHTML = html;
  const target = document.querySelector<HTMLElement>('[data-target]')!;
  target.focus();
  expect(document.activeElement).toBe(target);
  return target;
}

test.each([
  '<input data-target type="text" />',
  '<input data-target />',
  '<textarea data-target></textarea>',
  '<div data-target contenteditable="true" tabindex="0"></div>',
])('quita el foco a un campo de texto: %s', (html) => {
  const target = focused(html);
  commitEdits();
  expect(document.activeElement).not.toBe(target);
});

test.each([
  '<button data-target>a</button>',
  '<div data-target tabindex="0" role="grid"></div>',
  '<input data-target type="checkbox" />',
  '<input data-target type="range" />',
  '<canvas data-target tabindex="0"></canvas>',
])('no le quita el foco a otra cosa: %s', (html) => {
  const target = focused(html);
  commitEdits();
  expect(document.activeElement).toBe(target);
});
