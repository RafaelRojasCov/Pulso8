// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { fileUi } from './fileUi';
import { UnsavedDialog } from './UnsavedDialog';

afterEach(() => {
  cleanup();
  fileUi.askUnsaved('limpiar');
});

function ask() {
  render(<UnsavedDialog />);
  let answer: Promise<string> = Promise.resolve('');
  act(() => {
    answer = fileUi.askUnsaved('Bosque');
  });
  return answer;
}

test('es un diálogo nativo modal con el nombre de la canción y tres botones', () => {
  void ask();
  const dialog = document.querySelector('dialog')!;
  expect(dialog.open).toBe(true);
  expect(screen.getByRole('heading').textContent).toContain('Bosque');
  expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Guardar', 'No guardar', 'Cancelar']);
});

test('el foco empieza en Guardar', () => {
  void ask();
  expect(document.activeElement?.textContent).toBe('Guardar');
});

test.each([
  ['Guardar', 'save'],
  ['No guardar', 'discard'],
  ['Cancelar', 'cancel'],
])('«%s» responde %s y cierra el diálogo', async (name, choice) => {
  const answer = ask();
  fireEvent.click(screen.getByRole('button', { name }));
  expect(await answer).toBe(choice);
  expect(document.querySelector('dialog')!.open).toBe(false);
});

test('Escape cancela', async () => {
  const answer = ask();
  const event = new Event('cancel', { cancelable: true });
  act(() => void document.querySelector('dialog')!.dispatchEvent(event));
  expect(event.defaultPrevented).toBe(true);
  expect(await answer).toBe('cancel');
  expect(document.querySelector('dialog')!.open).toBe(false);
});
