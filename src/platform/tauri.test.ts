import { beforeEach, describe, expect, test, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  const state = {
    closeHandler: null as null | ((event: { preventDefault(): void }) => Promise<void>),
    listener: null as null | ((event: { payload: string }) => void),
    dragDrop: null as null | ((event: { payload: unknown }) => void),
    ready: null as string | null,
  };
  return {
    state,
    destroy: vi.fn(async () => {}),
    open: vi.fn(),
    save: vi.fn(),
    readTextFile: vi.fn(),
    readFile: vi.fn(),
    invoke: vi.fn(async (command: string, ..._args: unknown[]): Promise<unknown> =>
      command === 'frontend_ready' ? state.ready : undefined,
    ),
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
    onDragDropEvent: async (handler: never) => {
      mocks.state.dragDrop = handler;
      return () => {};
    },
  }),
}));
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: mocks.open, save: mocks.save }));
vi.mock('@tauri-apps/plugin-fs', () => ({ readTextFile: mocks.readTextFile, readFile: mocks.readFile }));

const { createTauriHost } = await import('./tauri');
const { es } = await import('../i18n/es');

/** Lo que se pidió guardar con `save_file`: la ruta y el texto. */
function saved(call = 0): { path: string; text: string } {
  const calls = mocks.invoke.mock.calls.filter(([command]) => command === 'save_file');
  const [, bytes, options] = calls[call]! as unknown as [string, Uint8Array, { headers: { path: string } }];
  return { path: decodeURIComponent(options.headers.path), text: new TextDecoder().decode(bytes) };
}
const saveCalls = () => mocks.invoke.mock.calls.filter(([command]) => command === 'save_file');

beforeEach(() => {
  vi.clearAllMocks();
  mocks.state.ready = null;
});

describe('archivos', () => {
  test('el diálogo nativo de guardar no necesita un clic reciente', () => {
    expect(createTauriHost().files.binaryNeedsGesture).toBe(false);
  });

  test('abrir lee la ruta elegida y la usa de handle', async () => {
    mocks.open.mockResolvedValue('/música/Bosque.pulso8');
    mocks.readTextFile.mockResolvedValue('{}');
    const opened = await createTauriHost().files.open();
    expect(opened).toEqual({ name: 'Bosque.pulso8', text: '{}', handle: '/música/Bosque.pulso8' });
    expect(mocks.open).toHaveBeenCalledWith(expect.objectContaining({ multiple: false, directory: false }));
  });

  test('abrir un paquete filtra por .pulso8pack', async () => {
    mocks.open.mockResolvedValue('/x/extra.pulso8pack');
    mocks.readTextFile.mockResolvedValue('{}');
    expect(await createTauriHost().files.open('pack')).toEqual({ name: 'extra.pulso8pack', text: '{}', handle: '/x/extra.pulso8pack' });
    expect(mocks.open).toHaveBeenCalledWith(
      expect.objectContaining({ filters: [{ name: 'Paquete de sonidos de Pulso8', extensions: ['pulso8pack'] }] }),
    );
  });

  test('abrir con cancelar da null', async () => {
    mocks.open.mockResolvedValue(null);
    expect(await createTauriHost().files.open()).toBeNull();
  });

  test('guardar pregunta la ruta la primera vez y la devuelve', async () => {
    mocks.save.mockResolvedValue('C:\\música\\a.pulso8');
    const handle = await createTauriHost().files.save('texto', 'a.pulso8');
    expect(handle).toBe('C:\\música\\a.pulso8');
    expect(saved()).toEqual({ path: 'C:\\música\\a.pulso8', text: 'texto' });
  });

  test('un paquete se guarda con el filtro de paquetes', async () => {
    mocks.save.mockResolvedValue('/x/a.pulso8pack');
    await createTauriHost().files.save('texto', 'a.pulso8pack');
    expect(mocks.save).toHaveBeenCalledWith(
      expect.objectContaining({ defaultPath: 'a.pulso8pack', filters: [expect.objectContaining({ extensions: ['pulso8pack'] })] }),
    );
  });

  test('guardar con una ruta conocida no pregunta', async () => {
    await createTauriHost().files.save('texto', 'a.pulso8', '/x/a.pulso8');
    expect(mocks.save).not.toHaveBeenCalled();
    expect(saved()).toEqual({ path: '/x/a.pulso8', text: 'texto' });
  });

  test('cancelar el guardado no escribe nada', async () => {
    mocks.save.mockResolvedValue(null);
    expect(await createTauriHost().files.save('texto', 'a.pulso8')).toBeNull();
    expect(saveCalls()).toHaveLength(0);
  });

  test('guarda con save_file, que escribe aparte y cambia el archivo de una vez', async () => {
    await createTauriHost().files.save('ñandú ♪', 'a.pulso8', '/x/canción con espacios.pulso8');
    const [command, bytes, options] = saveCalls()[0]! as unknown as [string, unknown, { headers: Record<string, string> }];
    expect(command).toBe('save_file');
    expect(bytes).toBeInstanceOf(Uint8Array);
    // La ruta va codificada: una cabecera no admite cualquier carácter.
    expect(options.headers.path).toBe(encodeURIComponent('/x/canción con espacios.pulso8'));
    expect(saved().text).toBe('ñandú ♪');
  });

  test.each([
    ['storageFull', es.file.writeErrors.storageFull],
    ['permissionDenied', es.file.writeErrors.permissionDenied],
    ['notFound', es.file.writeErrors.notFound],
    ['readOnly', es.file.writeErrors.readOnly],
    ['notAllowed', es.file.writeErrors.notAllowed],
  ])('un fallo %s llega en español', async (kind, text) => {
    mocks.invoke.mockRejectedValueOnce({ kind, message: 'No space left on device (os error 28)' });
    await expect(createTauriHost().files.save('t', 'a.pulso8', '/x')).rejects.toThrow(text);
  });

  test('un fallo desconocido del sistema lleva delante una explicación en español', async () => {
    mocks.invoke.mockRejectedValueOnce({ kind: 'other', message: 'Input/output error (os error 5)' });
    await expect(createTauriHost().files.save('t', 'a.pulso8', '/x')).rejects.toThrow(
      es.file.systemError('Input/output error (os error 5)'),
    );
    mocks.save.mockResolvedValueOnce('/x/a.wav');
    mocks.invoke.mockRejectedValueOnce('forbidden path');
    await expect(createTauriHost().files.saveBinary(new Uint8Array(1), 'a.wav')).rejects.toThrow(
      es.file.systemError('forbidden path'),
    );
  });

  test('un fallo al leer también llega con la explicación en español', async () => {
    mocks.open.mockResolvedValue('/x/a.pulso8');
    mocks.readTextFile.mockRejectedValueOnce('forbidden path');
    await expect(createTauriHost().files.open()).rejects.toThrow(es.file.systemError('forbidden path'));
  });

  test('guardar binario usa el diálogo y escribe los bytes', async () => {
    mocks.save.mockResolvedValue('/x/a.wav');
    const bytes = new Uint8Array([1, 2]);
    expect(await createTauriHost().files.saveBinary(bytes, 'a.wav')).toBe(true);
    expect(mocks.save).toHaveBeenLastCalledWith({
      defaultPath: 'a.wav',
      filters: [{ name: 'Audio WAV', extensions: ['wav'] }],
    });
    const [, sent, options] = saveCalls()[0]! as unknown as [string, Uint8Array, { headers: { path: string } }];
    expect(sent).toEqual(bytes);
    expect(decodeURIComponent(options.headers.path)).toBe('/x/a.wav');
    mocks.save.mockResolvedValue(null);
    expect(await createTauriHost().files.saveBinary(bytes, 'a.wav')).toBe(false);
  });
});

describe('openBinary: audio', () => {
  test('filtra por los formatos de audio y el DPCM, y lee los bytes de la ruta elegida', async () => {
    mocks.open.mockResolvedValue('/música/golpe.WAV');
    mocks.readFile.mockResolvedValue(new Uint8Array([82, 73, 70, 70]));
    expect(await createTauriHost().files.openBinary('audio')).toEqual({
      name: 'golpe.WAV',
      bytes: new Uint8Array([82, 73, 70, 70]),
    });
    expect(mocks.open).toHaveBeenCalledWith({
      multiple: false,
      directory: false,
      filters: [
        { name: es.sampleImport.pickerDescription, extensions: ['wav', 'mp3', 'ogg', 'flac', 'm4a', 'aac', 'dmc'] },
      ],
    });
    expect(mocks.readFile).toHaveBeenCalledWith('/música/golpe.WAV');
  });

  test('un .dmc llega tal cual', async () => {
    mocks.open.mockResolvedValue('C:\\samples\\bombo.dmc');
    mocks.readFile.mockResolvedValue(new Uint8Array([0xff, 0x00]));
    expect(await createTauriHost().files.openBinary('audio')).toEqual({ name: 'bombo.dmc', bytes: new Uint8Array([0xff, 0x00]) });
  });

  test('cancelar da null y no lee nada', async () => {
    mocks.open.mockResolvedValue(null);
    expect(await createTauriHost().files.openBinary('audio')).toBeNull();
    expect(mocks.readFile).not.toHaveBeenCalled();
  });

  test('un fallo al leer llega en español', async () => {
    mocks.open.mockResolvedValue('/x/a.mp3');
    mocks.readFile.mockRejectedValueOnce('forbidden path');
    await expect(createTauriHost().files.openBinary('audio')).rejects.toThrow(es.file.systemError('forbidden path'));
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
    expect(hooks.openFailed).toHaveBeenCalledWith(es.file.systemError('ruta no permitida'));
  });
});

describe('arrastrar paquetes a la ventana', () => {
  const drag = (payload: unknown) => mocks.state.dragDrop!({ payload });

  test('mientras se arrastra un .pulso8pack lo dice, y al soltarlo lo entrega leído', async () => {
    mocks.readTextFile.mockImplementation(async (path: string) => `texto de ${path}`);
    const hooks = attach({ packsDropped: vi.fn(), packDragging: vi.fn() });
    await flush();
    drag({ type: 'enter', paths: ['/x/extra.pulso8pack', '/x/foto.png'], position: { x: 1, y: 1 } });
    expect(hooks.packDragging).toHaveBeenLastCalledWith(true);
    drag({ type: 'drop', paths: ['/x/extra.pulso8pack', '/x/foto.png', '/x/OTRO.PULSO8PACK'], position: { x: 1, y: 1 } });
    expect(hooks.packDragging).toHaveBeenLastCalledWith(false);
    await flush();
    expect(hooks.packsDropped).toHaveBeenCalledWith([
      { name: 'extra.pulso8pack', text: 'texto de /x/extra.pulso8pack', handle: '/x/extra.pulso8pack' },
      { name: 'OTRO.PULSO8PACK', text: 'texto de /x/OTRO.PULSO8PACK', handle: '/x/OTRO.PULSO8PACK' },
    ]);
  });

  test('otros archivos no cuentan, y salir de la ventana lo apaga', async () => {
    const hooks = attach({ packsDropped: vi.fn(), packDragging: vi.fn() });
    await flush();
    drag({ type: 'enter', paths: ['/x/a.pulso8'], position: { x: 1, y: 1 } });
    expect(hooks.packDragging).toHaveBeenLastCalledWith(false);
    drag({ type: 'enter', paths: ['/x/b.pulso8pack'], position: { x: 1, y: 1 } });
    drag({ type: 'leave' });
    expect(hooks.packDragging).toHaveBeenLastCalledWith(false);
    drag({ type: 'drop', paths: ['/x/a.pulso8'], position: { x: 1, y: 1 } });
    await flush();
    expect(hooks.packsDropped).not.toHaveBeenCalled();
  });

  test('si uno no se puede leer, lo dice y entrega los demás', async () => {
    mocks.readTextFile.mockImplementation(async (path: string) => {
      if (path.includes('roto')) throw 'sin permiso';
      return '{}';
    });
    const hooks = attach({ packsDropped: vi.fn(), packDragging: vi.fn() });
    await flush();
    drag({ type: 'drop', paths: ['/x/roto.pulso8pack', '/x/bien.pulso8pack'], position: { x: 1, y: 1 } });
    await flush();
    expect(hooks.openFailed).toHaveBeenCalledWith(es.file.systemError('sin permiso'));
    expect(hooks.packsDropped).toHaveBeenCalledWith([{ name: 'bien.pulso8pack', text: '{}', handle: '/x/bien.pulso8pack' }]);
  });
});
