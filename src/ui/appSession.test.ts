// @vitest-environment happy-dom
import { beforeEach, expect, test, vi } from 'vitest';
import type { Host, HostHooks } from '../platform/files';

const hooks = vi.hoisted(() => ({ current: null as HostHooks | null }));
vi.mock('../audio/playback', () => ({ playback: { stop: vi.fn() } }));
vi.mock('../platform', () => ({
  loadHost: async (): Promise<Host> => ({
    files: { open: async () => null, save: async () => null, openBinary: async () => null, saveBinary: async () => false },
    attach: (given) => {
      hooks.current = given;
      return () => {};
    },
  }),
}));

const { attachHost, autosave, session, startAutosave } = await import('./appSession');
const { useStudio } = await import('../song/store');
const { createSong } = await import('../song/factory');

beforeEach(async () => {
  useStudio.getState().replaceSong(createSong());
  await attachHost();
});

test('isDirty confirma antes el campo que se está escribiendo', () => {
  document.body.innerHTML = '<input id="f" />';
  const field = document.getElementById('f') as HTMLInputElement;
  field.addEventListener('blur', () => useStudio.getState().edit((song) => void (song.bpm = 99)));
  field.focus();
  expect(hooks.current!.isDirty()).toBe(true);
});

test('beforeClose vuelca el autoguardado y espera a los guardados en curso', async () => {
  const flush = vi.spyOn(autosave, 'flush').mockResolvedValue();
  let finished = false;
  const settled = vi.spyOn(session, 'settled').mockImplementation(
    () => new Promise<void>((resolve) => setTimeout(() => ((finished = true), resolve()), 20)),
  );
  await hooks.current!.beforeClose();
  expect(flush).toHaveBeenCalled();
  expect(settled).toHaveBeenCalled();
  expect(finished).toBe(true);
});

test('beforeClose no falla aunque el autoguardado falle', async () => {
  vi.spyOn(autosave, 'flush').mockRejectedValue(new Error('x'));
  vi.spyOn(session, 'settled').mockResolvedValue();
  await expect(hooks.current!.beforeClose()).resolves.toBeUndefined();
});

test('al salir de la página se vuelca el autoguardado ya en beforeunload, que es cuando el navegador aún lo termina', async () => {
  // En pagehide el documento se destruye y la escritura queda a medias (lo comprueba e2e/primer-loop.spec.ts).
  vi.spyOn(autosave, 'restore').mockResolvedValue('none');
  vi.spyOn(autosave, 'start').mockImplementation(() => {});
  const flush = vi.spyOn(autosave, 'flush').mockResolvedValue();
  await startAutosave();
  window.dispatchEvent(new Event('beforeunload'));
  expect(flush).toHaveBeenCalledTimes(1);
});

test('al salir de la página (beforeunload y pagehide) se confirma antes el campo que se está escribiendo y luego se vuelca', async () => {
  vi.spyOn(autosave, 'restore').mockResolvedValue('none');
  vi.spyOn(autosave, 'start').mockImplementation(() => {});
  const order: string[] = [];
  vi.spyOn(autosave, 'flush').mockImplementation(async () => void order.push('flush'));
  await startAutosave();
  document.body.innerHTML = '<input id="f" />';
  const field = document.getElementById('f') as HTMLInputElement;
  field.addEventListener('blur', () => order.push('commit'));
  for (const type of ['beforeunload', 'pagehide']) {
    order.length = 0;
    field.focus();
    window.dispatchEvent(new Event(type));
    // (startAutosave de pruebas anteriores dejó otros grupos de oyentes: puede haber varios volcados.)
    expect(order[0], type).toBe('commit');
    expect(order.filter((x) => x === 'commit'), type).toHaveLength(1);
    expect(order, type).toContain('flush');
  }
});

test('al cambiar de pestaña se vuelca sin quitarle el foco al campo que se está escribiendo', async () => {
  vi.spyOn(autosave, 'restore').mockResolvedValue('none');
  vi.spyOn(autosave, 'start').mockImplementation(() => {});
  const flush = vi.spyOn(autosave, 'flush').mockResolvedValue();
  await startAutosave();
  document.body.innerHTML = '<input id="f" />';
  const field = document.getElementById('f') as HTMLInputElement;
  const blurred = vi.fn();
  field.addEventListener('blur', blurred);
  const before = useStudio.getState();
  field.focus();
  try {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));
    expect(flush).toHaveBeenCalled();
    expect(blurred).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(field);
    expect(useStudio.getState().canUndo).toBe(before.canUndo);
  } finally {
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
  }
});
