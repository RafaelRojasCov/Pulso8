import { es } from '../i18n/es';

export function isMac(): boolean {
  return /Mac|iPhone|iPad/.test(globalThis.navigator?.userAgent ?? '');
}
const system = isMac() ? 'mac' : 'other';

/** Cómo se escriben los atajos en este sistema. */
export const SHORTCUTS = {
  toggle: es.shortcuts.toggle,
  stop: es.shortcuts.stop[system],
  undo: es.shortcuts.undo[system],
  redo: es.shortcuts.redo[system],
  open: es.menu.shortcuts.open[system],
  save: es.menu.shortcuts.save[system],
  saveAs: es.menu.shortcuts.saveAs[system],
  zoom: es.roll.zoomHint[system],
};

/** ¿Es un clic derecho? En macOS también lo es Ctrl + clic; en los demás sistemas, no. */
export function isSecondaryClick(event: { button: number; ctrlKey: boolean }): boolean {
  return event.button === 2 || (isMac() && event.button === 0 && event.ctrlKey);
}
