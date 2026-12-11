import { es } from '../i18n/es';

const system = /Mac|iPhone|iPad/.test(globalThis.navigator?.userAgent ?? '') ? 'mac' : 'other';

/** Cómo se escriben los atajos en este sistema. */
export const SHORTCUTS = {
  toggle: es.shortcuts.toggle,
  undo: es.shortcuts.undo[system],
  redo: es.shortcuts.redo[system],
  zoom: es.roll.zoomHint[system],
};
