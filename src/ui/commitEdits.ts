import { TEXT_FIELD } from './useShortcuts';

/**
 * Un campo de texto solo entrega lo escrito al perder el foco: se le quita.
 * Cualquier otra cosa con el foco (rejilla, piano roll, botón) lo conserva.
 */
export function commitEdits(): void {
  const active = document.activeElement;
  if (active instanceof HTMLElement && active.matches(TEXT_FIELD)) active.blur();
}
