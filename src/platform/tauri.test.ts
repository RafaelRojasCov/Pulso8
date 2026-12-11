import { beforeEach, describe, expect, test, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  const state = {
    closeHandler: null as null | ((event: { preventDefault(): void }) => Promise<void>),
    listener: null as null | ((event: { payload: string }) => void),
    ready: null as string | null,
  };
  return {
    state,
    destroy: vi.fn(async () => {}),
    open: vi.fn(),
    save: vi.fn(),
    readTextFile: vi.fn(),
    writeTextFile: vi.fn(async () => {}),
    writeFile: vi.fn(async () => {}),
    invoke: vi.fn(async () => state.ready),
  };
});

vi.mock('@tauri-apps/api/core', () => ({ invoke: mocks.invoke }));
vi.mock('@tauri-apps/api/event', () => ({
  listen: async (_name: string, handler: (event: { payload: string }) => void) => {
    mocks.state.listener = handler;
    return () => {};
  },
}));
vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({
    destroy: mocks.destroy,
    onCloseRequested: async (handler: never) => {
      mocks.state.closeHandler = handler;
      return () => {};
    },
  }),
}));
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: mocks.open, save: mocks.save }));
vi.mock('@tauri-apps/plugin-fs', () => ({
  readTextFile: mocks.readTextFile,
  writeTextFile: mocks.writeTextFile,
  writeFile: mocks.writeFile,
}));

const { createTauriHost } = await import('./tauri');

beforeEach(() => {
  vi.clearAllMocks();
  mocks.state.ready = null;
});

describe('archivos', () => {
  test('abrir lee la ruta elegida y la usa de handle', async () => {
    mocks.open.mockResolvedValue('/música/Bosque.pulso8');
    mocks.readTextFile.mockResolvedValue('{}');
    const opened = await createTauriHost().files.open();
    expect(opened).toEqual({ name: 'Bosque.pulso8', text: '{}', handle: '/música/Bosque.pulso8' });
    expect(mocks.open).toHaveBeenCalledWith(expect.objectContaining({ multiple: false, directory: false }));
  });

  test('abrir con cancelar da null', async () => {
    mocks.open.mockResolvedValue(null);
    expect(await createTauriHost().files.open()).toBeNull();
  });

  test('guardar pregunta la ruta la primera vez y la devuelve', async () => {
    mocks.save.mockResolvedValue('C:\\música\\a.pulso8');
    const handle = await createTauriHost().files.save('texto', 'a.pulso8');
    expect(handle).toBe('C:\\música\\a.pulso8');
    expect(mocks.writeTextFile).toHaveBeenCalledWith('C:\\música\\a.pulso8', 'texto');
  });

  test('guardar con una ruta conocida no pregunta', async () => {
    await createTauriHost().files.save('texto', 'a.pulso8', '/x/a.pulso8');
    expect(mocks.save).not.toHaveBeenCalled();
    expect(mocks.writeTextFile).toHaveBeenCalledWith('/x/a.pulso8', 'texto');
  });

  test('cancelar el guardado no escribe nada', async () => {
    mocks.save.mockResolvedValue(null);
    expect(await createTauriHost().files.save('texto', 'a.pulso8')).toBeNull();
    expect(mocks.writeTextFile).not.toHaveBeenCalled();
  });

  test('un fallo al escribir se propaga', async () => {
    mocks.writeTextFile.mockRejectedValueOnce(new Error('sin permiso'));
    await expect(createTauriHost().files.save('t', 'a.pulso8', '/x')).rejects.toThrow('sin permiso');
  });

  test('guardar binario usa el diálogo y escribe los bytes', async () => {
    mocks.save.mockResolvedValue('/x/a.wav');
    const bytes = new Uint8Array([1, 2]);
    expect(await createTauriHost().files.saveBinary(bytes, 'a.wav')).toBe(true);
    expect(mocks.save).toHaveBeenLastCalledWith({
      defaultPath: 'a.wav',
      filters: [{ name: 'Audio WAV', extensions: ['wav'] }],
    });
    expect(mocks.writeFile).toHaveBeenCalledWith('/x/a.wav', bytes);
    mocks.save.mockResolvedValue(null);
    expect(await createTauriHost().files.saveBinary(bytes, 'a.wav')).toBe(false);
  });
});

function attach(overrides: Partial<Parameters<ReturnType<typeof createTauriHost>['attach']>[0]> = {}) {
  const hooks = {
    isDirty: () => true,
    requestClose: vi.fn(async () => true),
    beforeClose: vi.fn(async () => {}),
    openRequested: vi.fn(),
    openFailed: vi.fn(),
    ...overrides,
  };
  createTauriHost().attach(hooks);
  return hooks;
}
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('cerrar la ventana', () => {
  const close = async () => {
    const event = { preventDefault: vi.fn() };
    await mocks.state.closeHandler!(event);
    return event;
  };

  test('sin cambios también espera al guardado de salida antes de cerrar', async () => {
    const order: string[] = [];
    const hooks = attach({
      beforeClose: async () => void order.push('flush'),
    });
    mocks.destroy.mockImplementationOnce(async () => void order.push('destroy'));
    await flush();
    const event = await close();
    expect(event.preventDefault).toHaveBeenCalled();
    expect(hooks.requestClose).toHaveBeenCalled();
    expect(order).toEqual(['flush', 'destroy']);
  });

  test('con cambios, si se puede cerrar, antes se vuelca el autoguardado', async () => {
    const order: string[] = [];
    attach({
      requestClose: async () => (order.push('ask'), true),
      beforeClose: async () => void order.push('flush'),
    });
    mocks.destroy.mockImplementationOnce(async () => void order.push('destroy'));
    await flush();
    await close();
    expect(order).toEqual(['ask', 'flush', 'destroy']);
  });

  test('con Cancelar no cierra ni vuelca nada', async () => {
    const hooks = attach({ requestClose: async () => false });
    await flush();
    await close();
    expect(mocks.destroy).not.toHaveBeenCalled();
    expect(hooks.beforeClose).not.toHaveBeenCalled();
  });

  test('si el diálogo falla, se cierra igualmente', async () => {
    attach({
      requestClose: async () => {
        throw new Error('diálogo roto');
      },
    });
    await flush();
    await close();
    expect(mocks.destroy).toHaveBeenCalled();
  });

  test('si el guardado de salida falla, se cierra igualmente', async () => {
    attach({
      beforeClose: async () => {
        throw new Error('almacén roto');
      },
    });
    await flush();
    await close();
    expect(mocks.destroy).toHaveBeenCalled();
  });

  test('si el guardado de salida no responde, se cierra pasado un tiempo', async () => {
    vi.useFakeTimers();
    try {
      attach({ beforeClose: () => new Promise(() => {}) });
      await vi.advanceTimersByTimeAsync(0);
      const closing = close();
      await vi.advanceTimersByTimeAsync(500);
      expect(mocks.destroy).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(5000);
      await closing;
      expect(mocks.destroy).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('abrir desde el sistema', () => {
  test('al estar lista pide la canción con la que arrancó y la entrega', async () => {
    mocks.state.ready = '/x/a.pulso8';
    mocks.readTextFile.mockResolvedValue('{}');
    const hooks = attach();
    await flush();
    expect(mocks.invoke).toHaveBeenCalledWith('frontend_ready');
    expect(hooks.openRequested).toHaveBeenCalledWith({ name: 'a.pulso8', text: '{}', handle: '/x/a.pulso8' });
  });

  test('sin canción de arranque no entrega nada', async () => {
    const hooks = attach();
    await flush();
    expect(hooks.openRequested).not.toHaveBeenCalled();
  });

  test('con la aplicación abierta, el evento entrega la canción', async () => {
    mocks.readTextFile.mockResolvedValue('{"a":1}');
    const hooks = attach();
    await flush();
    mocks.state.listener!({ payload: '/y/b.pulso8' });
    await flush();
    expect(hooks.openRequested).toHaveBeenCalledWith({ name: 'b.pulso8', text: '{"a":1}', handle: '/y/b.pulso8' });
  });

  test('si no se puede leer, lo dice con el motivo', async () => {
    mocks.readTextFile.mockRejectedValue('ruta no permitida');
    const hooks = attach();
    await flush();
    mocks.state.listener!({ payload: '/y/b.pulso8' });
    await flush();
    expect(hooks.openRequested).not.toHaveBeenCalled();
    expect(hooks.openFailed).toHaveBeenCalledWith('ruta no permitida');
  });
});
