import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { es } from '../i18n/es';
import { createAutosave, type KeyValue, AUTOSAVE_KEY, RESCUE_KEY } from './autosave';
import { createSong } from './factory';
import { parseSong, serializeSong } from './file';
import { createStudioStore } from './store';

function memory(initial: Record<string, unknown> = {}) {
  const data = new Map<string, unknown>(Object.entries(initial));
  const kv = {
    get: vi.fn(async (key: string) => data.get(key)),
    set: vi.fn(async (key: string, value: unknown) => void data.set(key, value)),
    del: vi.fn(async (key: string) => void data.delete(key)),
  } satisfies KeyValue;
  return { data, kv };
}

function setup(initial: Record<string, unknown> = {}) {
  const store = createStudioStore(createSong());
  const mem = memory(initial);
  const restored: Array<{ title: string; dirty: boolean }> = [];
  const notify = vi.fn();
  const autosave = createAutosave({
    studio: store,
    kv: mem.kv,
    onRestore: (song, dirty) => {
      restored.push({ title: song.title, dirty });
      store.getState().replaceSong(song, { dirty });
    },
    notify,
  });
  const edit = (title = 'Editada') => store.getState().edit((song) => void (song.title = title));
  return { store, ...mem, autosave, restored, notify, edit };
}

const stored = (title: string, dirty: boolean) => {
  const song = createSong();
  song.title = title;
  return { text: serializeSong(song), dirty };
};

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('guardar', () => {
  test('medio segundo después del primer cambio, con lo último y si estaba sin guardar', async () => {
    const t = setup();
    await t.autosave.restore();
    t.autosave.start();
    t.edit('Uno');
    await vi.advanceTimersByTimeAsync(300);
    t.edit('Dos');
    await vi.advanceTimersByTimeAsync(150);
    expect(t.kv.set).not.toHaveBeenCalled();
    // Un cambio nuevo no aplaza lo que ya esperaba: lo que acabe la aplicación pierde menos de 1 s.
    await vi.advanceTimersByTimeAsync(50);
    expect(t.kv.set).toHaveBeenCalledTimes(1);
    const value = t.data.get(AUTOSAVE_KEY) as { text: string; dirty: boolean };
    expect(value.dirty).toBe(true);
    const parsed = parseSong(value.text);
    expect(parsed.ok && parsed.song.title).toBe('Dos');
  });

  test('guarda también el estado limpio tras guardar un archivo', async () => {
    const t = setup();
    await t.autosave.restore();
    t.autosave.start();
    t.edit();
    t.store.getState().markSaved(t.store.getState().song);
    await vi.advanceTimersByTimeAsync(500);
    expect((t.data.get(AUTOSAVE_KEY) as { dirty: boolean }).dirty).toBe(false);
  });

  test('al ocultarse la página guarda en el acto lo pendiente', async () => {
    const t = setup();
    await t.autosave.restore();
    t.autosave.start();
    t.edit();
    await t.autosave.flush();
    expect(t.kv.set).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5000);
    expect(t.kv.set).toHaveBeenCalledTimes(1);
  });

  test('sin cambios pendientes, flush no escribe', async () => {
    const t = setup();
    await t.autosave.restore();
    t.autosave.start();
    await t.autosave.flush();
    expect(t.kv.set).not.toHaveBeenCalled();
  });

  test('un error del almacén no rompe nada y se reintenta con el siguiente cambio', async () => {
    const t = setup();
    await t.autosave.restore();
    t.autosave.start();
    t.kv.set.mockRejectedValueOnce(new Error('cuota'));
    t.edit('Uno');
    await vi.advanceTimersByTimeAsync(500);
    t.edit('Dos');
    await vi.advanceTimersByTimeAsync(500);
    expect(t.kv.set).toHaveBeenCalledTimes(2);
    expect(t.data.has(AUTOSAVE_KEY)).toBe(true);
  });

  test('mientras se arrastra, escribe como mucho cada medio segundo y nunca dos a la vez', async () => {
    const t = setup();
    await t.autosave.restore();
    t.autosave.start();
    // Un almacén lento: cada escritura tarda más que el intervalo.
    let inFlight = 0;
    let most = 0;
    t.kv.set.mockImplementation(async (key: string, value: unknown) => {
      inFlight += 1;
      most = Math.max(most, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 700));
      t.data.set(key, value);
      inFlight -= 1;
    });
    // Un arrastre de 3 s: un cambio por fotograma.
    for (let ms = 0; ms < 3000; ms += 16) {
      t.edit(`Paso ${ms}`);
      await vi.advanceTimersByTimeAsync(16);
    }
    t.edit('Final');
    await vi.advanceTimersByTimeAsync(5000);
    expect(most).toBe(1);
    // Sin almacén lento serían 6; con uno que tarda 700 ms se juntan.
    expect(t.kv.set.mock.calls.length).toBeLessThanOrEqual(6);
    expect(t.kv.set.mock.calls.length).toBeGreaterThanOrEqual(3);
    const parsed = parseSong((t.data.get(AUTOSAVE_KEY) as { text: string }).text);
    expect(parsed.ok && parsed.song.title).toBe('Final');
  });

  test('flush durante una escritura espera también a lo último', async () => {
    const t = setup();
    await t.autosave.restore();
    t.autosave.start();
    let release!: () => void;
    t.kv.set.mockImplementationOnce(async (key: string, value: unknown) => {
      await new Promise<void>((resolve) => (release = resolve));
      t.data.set(key, value);
    });
    t.edit('Uno');
    await vi.advanceTimersByTimeAsync(500);
    t.edit('Dos');
    const flushed = t.autosave.flush();
    let done = false;
    void flushed.then(() => (done = true));
    await vi.advanceTimersByTimeAsync(0);
    expect(done).toBe(false);
    release();
    await flushed;
    const parsed = parseSong((t.data.get(AUTOSAVE_KEY) as { text: string }).text);
    expect(parsed.ok && parsed.song.title).toBe('Dos');
  });

  test('si no se puede escribir, avisa una vez por sesión de lo que supone', async () => {
    const t = setup();
    await t.autosave.restore();
    t.autosave.start();
    t.kv.set.mockRejectedValue(new Error('cuota'));
    for (const title of ['Uno', 'Dos', 'Tres']) {
      t.edit(title);
      await vi.advanceTimersByTimeAsync(600);
    }
    expect(t.kv.set).toHaveBeenCalledTimes(3);
    expect(t.notify).toHaveBeenCalledTimes(1);
    expect(t.notify).toHaveBeenCalledWith(es.file.autosaveFailed);
  });

  test('los guardados se escriben en orden', async () => {
    const t = setup();
    await t.autosave.restore();
    t.autosave.start();
    const order: string[] = [];
    let release!: () => void;
    t.kv.set.mockImplementationOnce(async (_key, value) => {
      await new Promise<void>((resolve) => (release = resolve));
      order.push((value as { text: string }).text.includes('Uno') ? 'Uno' : 'otro');
    });
    t.kv.set.mockImplementationOnce(async (_key, value) => {
      order.push((value as { text: string }).text.includes('Dos') ? 'Dos' : 'otro');
    });
    t.edit('Uno');
    await vi.advanceTimersByTimeAsync(500);
    t.edit('Dos');
    await vi.advanceTimersByTimeAsync(500);
    expect(order).toEqual([]);
    release();
    await vi.advanceTimersByTimeAsync(0);
    expect(order).toEqual(['Uno', 'Dos']);
  });
});

describe('recuperar', () => {
  test('sin autoguardado no cambia nada', async () => {
    const t = setup();
    expect(await t.autosave.restore()).toBe('none');
    expect(t.restored).toEqual([]);
  });

  test('recupera la última canción y si estaba sin guardar', async () => {
    const t = setup({ [AUTOSAVE_KEY]: stored('Rescatada', true) });
    expect(await t.autosave.restore()).toBe('restored');
    expect(t.restored).toEqual([{ title: 'Rescatada', dirty: true }]);
    expect(t.store.getState().dirty).toBe(true);
  });

  test('recupera también una canción que estaba limpia', async () => {
    const t = setup({ [AUTOSAVE_KEY]: stored('Limpia', false) });
    await t.autosave.restore();
    expect(t.store.getState().dirty).toBe(false);
    expect(t.store.getState().song.title).toBe('Limpia');
  });

  test('si no se puede leer, la copia aparte antes de que nada la pise y avisa', async () => {
    const damaged = { text: '{ roto', dirty: true };
    const t = setup({ [AUTOSAVE_KEY]: damaged });
    expect(await t.autosave.restore()).toBe('rescued');
    expect(t.data.get(RESCUE_KEY)).toEqual(damaged);
    expect(t.restored).toEqual([]);
    expect(t.notify).toHaveBeenCalledWith(es.file.rescued);
    // Con la copia a salvo, ya se puede autoguardar.
    t.autosave.start();
    t.edit();
    await vi.advanceTimersByTimeAsync(500);
    expect((t.data.get(AUTOSAVE_KEY) as { text: string }).text).not.toBe('{ roto');
    expect(t.data.get(RESCUE_KEY)).toEqual(damaged);
  });

  test('un valor de otra forma también se copia aparte', async () => {
    const t = setup({ [AUTOSAVE_KEY]: 42 });
    expect(await t.autosave.restore()).toBe('rescued');
    expect(t.data.get(RESCUE_KEY)).toBe(42);
  });

  test('si no se puede copiar aparte, no se autoguarda encima', async () => {
    const t = setup({ [AUTOSAVE_KEY]: 'roto' });
    t.kv.set.mockRejectedValue(new Error('cuota'));
    expect(await t.autosave.restore()).toBe('unavailable');
    t.autosave.start();
    t.edit();
    await vi.advanceTimersByTimeAsync(500);
    expect(t.data.get(AUTOSAVE_KEY)).toBe('roto');
    expect(t.notify).toHaveBeenCalled();
  });

  test('si el almacén falla al leer, la aplicación sigue y no autoguarda encima', async () => {
    const t = setup();
    t.kv.get.mockRejectedValue(new Error('IndexedDB no disponible'));
    expect(await t.autosave.restore()).toBe('unavailable');
    t.autosave.start();
    t.edit();
    await vi.advanceTimersByTimeAsync(500);
    expect(t.kv.set).not.toHaveBeenCalled();
    expect(t.notify).toHaveBeenCalled();
  });

  test('si el almacén no responde, no deja la aplicación esperando', async () => {
    const t = setup();
    t.kv.get.mockReturnValue(new Promise(() => {}));
    const result = t.autosave.restore();
    await vi.advanceTimersByTimeAsync(5000);
    expect(await result).toBe('unavailable');
  });
});

describe('borrar', () => {
  test('quita el autoguardado y cancela el que estaba por escribirse', async () => {
    const t = setup({ [AUTOSAVE_KEY]: stored('Vieja', true) });
    await t.autosave.restore();
    t.autosave.start();
    t.edit();
    await t.autosave.clear();
    await vi.advanceTimersByTimeAsync(5000);
    expect(t.data.has(AUTOSAVE_KEY)).toBe(false);
  });

  test('tras borrar, flush no vuelve a escribirlo (No guardar al cerrar)', async () => {
    const t = setup();
    await t.autosave.restore();
    t.autosave.start();
    t.edit();
    await t.autosave.clear();
    await t.autosave.flush();
    await vi.advanceTimersByTimeAsync(5000);
    expect(t.kv.set).not.toHaveBeenCalled();
    expect(t.data.has(AUTOSAVE_KEY)).toBe(false);
  });

  test('un cambio posterior a borrar vuelve a autoguardar', async () => {
    const t = setup();
    await t.autosave.restore();
    t.autosave.start();
    t.edit('Uno');
    await t.autosave.clear();
    t.edit('Dos');
    await vi.advanceTimersByTimeAsync(500);
    expect(t.data.has(AUTOSAVE_KEY)).toBe(true);
  });

  test('un error al borrar no rompe nada', async () => {
    const t = setup();
    t.kv.del.mockRejectedValue(new Error('x'));
    await expect(t.autosave.clear()).resolves.toBeUndefined();
  });
});
