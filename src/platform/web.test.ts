// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from 'vitest';
import { createWebHost } from './web';

afterEach(() => vi.restoreAllMocks());

function fakeHandle(name: string, text = '') {
  const writes: string[] = [];
  const writable = {
    write: vi.fn(async (data: string) => void writes.push(data)),
    close: vi.fn(async () => {}),
    abort: vi.fn(async () => {}),
  };
  return {
    name,
    writes,
    writable,
    getFile: async () => new File([text], name),
    createWritable: async () => writable,
  };
}

const abort = () => new DOMException('cancelado', 'AbortError');

test('el selector del navegador solo se abre poco después de un clic', () => {
  expect(createWebHost(window).files.binaryNeedsGesture).toBe(true);
});

describe('con File System Access', () => {
  test('abre con el selector y devuelve el handle', async () => {
    const handle = fakeHandle('a.pulso8', '{"x":1}');
    const win = Object.assign(window, { showOpenFilePicker: vi.fn(async () => [handle]) });
    const opened = await createWebHost(win).files.open();
    expect(opened).toEqual({ name: 'a.pulso8', text: '{"x":1}', handle });
  });

  test('para un paquete de sonidos, el selector ofrece archivos .pulso8pack', async () => {
    const handle = fakeHandle('extra.pulso8pack', '{}');
    const picker = vi.fn(async () => [handle]);
    const win = Object.assign(window, { showOpenFilePicker: picker });
    expect(await createWebHost(win).files.open('pack')).toMatchObject({ name: 'extra.pulso8pack', text: '{}' });
    expect(picker).toHaveBeenCalledWith({
      multiple: false,
      types: [{ description: 'Paquete de sonidos de Pulso8', accept: { 'application/json': ['.pulso8pack'] } }],
    });
    await createWebHost(win).files.open();
    expect(picker).toHaveBeenLastCalledWith({
      multiple: false,
      types: [{ description: 'Canción de Pulso8', accept: { 'application/json': ['.pulso8'] } }],
    });
  });

  test('AbortError al abrir es cancelar', async () => {
    const win = Object.assign(window, {
      showOpenFilePicker: vi.fn(async () => {
        throw abort();
      }),
    });
    expect(await createWebHost(win).files.open()).toBeNull();
  });

  test('otro error al abrir se propaga', async () => {
    const win = Object.assign(window, {
      showOpenFilePicker: vi.fn(async () => {
        throw new Error('sin permiso');
      }),
    });
    await expect(createWebHost(win).files.open()).rejects.toThrow('sin permiso');
  });

  test('guarda en un archivo nuevo y devuelve su handle', async () => {
    const handle = fakeHandle('b.pulso8');
    const picker = vi.fn(async () => handle);
    const win = Object.assign(window, { showSaveFilePicker: picker });
    const result = await createWebHost(win).files.save('texto', 'Bosque.pulso8');
    expect(result).toBe(handle);
    expect(picker).toHaveBeenCalledWith(expect.objectContaining({ suggestedName: 'Bosque.pulso8' }));
    expect(handle.writes).toEqual(['texto']);
    expect(handle.writable.close).toHaveBeenCalled();
  });

  test('un paquete se guarda con el filtro de paquetes, no el de canciones', async () => {
    const handle = fakeHandle('b.pulso8pack');
    const picker = vi.fn(async () => handle);
    const win = Object.assign(window, { showSaveFilePicker: picker });
    await createWebHost(win).files.save('texto', 'Mis sonidos.pulso8pack');
    expect(picker).toHaveBeenCalledWith(
      expect.objectContaining({
        suggestedName: 'Mis sonidos.pulso8pack',
        types: [expect.objectContaining({ accept: { 'application/json': ['.pulso8pack'] } })],
      }),
    );
  });

  test('con un handle conocido no vuelve a preguntar', async () => {
    const handle = fakeHandle('b.pulso8');
    const picker = vi.fn();
    const win = Object.assign(window, { showSaveFilePicker: picker });
    expect(await createWebHost(win).files.save('texto', 'x.pulso8', handle)).toBe(handle);
    expect(picker).not.toHaveBeenCalled();
    expect(handle.writes).toEqual(['texto']);
  });

  test('AbortError al guardar es cancelar', async () => {
    const win = Object.assign(window, {
      showSaveFilePicker: vi.fn(async () => {
        throw abort();
      }),
    });
    expect(await createWebHost(win).files.save('t', 'x.pulso8')).toBeNull();
  });

  test('si falla al escribir, aborta la escritura y propaga el error', async () => {
    const handle = fakeHandle('b.pulso8');
    handle.writable.write.mockRejectedValue(new Error('disco lleno'));
    const win = Object.assign(window, { showSaveFilePicker: vi.fn(async () => handle) });
    await expect(createWebHost(win).files.save('t', 'x.pulso8')).rejects.toThrow('disco lleno');
    expect(handle.writable.abort).toHaveBeenCalled();
    expect(handle.writable.close).not.toHaveBeenCalled();
  });
});

describe('sin File System Access', () => {
  const plain = () => {
    const win = window as unknown as Record<string, unknown>;
    delete win.showOpenFilePicker;
    delete win.showSaveFilePicker;
    return window;
  };

  test('abrir: lee el archivo elegido en un campo de archivo', async () => {
    const win = plain();
    const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (this: HTMLInputElement) {
      Object.defineProperty(this, 'files', { value: [new File(['{"a":2}'], 'c.pulso8')] });
      this.dispatchEvent(new Event('change'));
    });
    const opened = await createWebHost(win).files.open();
    expect(click).toHaveBeenCalled();
    expect(opened).toMatchObject({ name: 'c.pulso8', text: '{"a":2}' });
    expect(opened!.handle).not.toBeNull();
  });

  test('abrir un paquete: el campo de archivo acepta .pulso8pack', async () => {
    const win = plain();
    let accept = '';
    vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (this: HTMLInputElement) {
      accept = this.accept;
      Object.defineProperty(this, 'files', { value: [new File(['{}'], 'extra.pulso8pack')] });
      this.dispatchEvent(new Event('change'));
    });
    expect(await createWebHost(win).files.open('pack')).toMatchObject({ name: 'extra.pulso8pack', text: '{}' });
    expect(accept).toBe('.pulso8pack');
  });

  test('abrir: detecta que se canceló', async () => {
    const win = plain();
    vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (this: HTMLInputElement) {
      this.dispatchEvent(new Event('cancel'));
    });
    expect(await createWebHost(win).files.open()).toBeNull();
  });

  test('guardar: descarga y devuelve una señal que no es nula', async () => {
    const win = plain();
    Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:x'), revokeObjectURL: vi.fn() });
    let download = '';
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      download = this.download;
    });
    const token = await createWebHost(win).files.save('t', 'Bosque.pulso8');
    expect(download).toBe('Bosque.pulso8');
    expect(token).not.toBeNull();
    expect(token).not.toBeUndefined();
    // Volver a guardar con ese token descarga otra vez, sin preguntar.
    expect(await createWebHost(win).files.save('t', 'Bosque.pulso8', token)).not.toBeNull();
  });
});

describe('beforeunload', () => {
  test('pregunta solo con cambios', () => {
    let dirty = false;
    const detach = createWebHost(window).attach({
      isDirty: () => dirty,
      requestClose: async () => true,
      beforeClose: async () => {},
      openRequested: () => {},
      openFailed: () => {},
    });
    const event = () => {
      const e = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(e);
      return e;
    };
    expect(event().defaultPrevented).toBe(false);
    dirty = true;
    expect(event().defaultPrevented).toBe(true);
    detach();
    expect(event().defaultPrevented).toBe(false);
  });
});

describe('saveBinary: WAV', () => {
  const bytes = new Uint8Array([82, 73, 70, 70]);

  test('el selector ofrece solo archivos WAV, sin extensión de canción', async () => {
    const handle = fakeHandle('a.wav');
    const picker = vi.fn(async () => handle);
    const win = Object.assign(window, { showSaveFilePicker: picker });
    expect(await createWebHost(win).files.saveBinary(bytes, 'Bosque - Patrón.wav')).toBe(true);
    const options = (picker.mock.calls as unknown as Array<[Record<string, unknown>]>)[0]![0];
    expect(options.suggestedName).toBe('Bosque - Patrón.wav');
    expect(options.types).toEqual([{ description: 'Audio WAV', accept: { 'audio/wav': ['.wav'] } }]);
    expect(JSON.stringify(options)).not.toContain('pulso8');
    expect(handle.writes).toEqual([bytes]);
  });

  test('AbortError es cancelar y devuelve false', async () => {
    const win = Object.assign(window, {
      showSaveFilePicker: vi.fn(async () => {
        throw abort();
      }),
    });
    expect(await createWebHost(win).files.saveBinary(bytes, 'a.wav')).toBe(false);
  });

  test('otros errores, como SecurityError, se propagan para que se vean', async () => {
    const win = Object.assign(window, {
      showSaveFilePicker: vi.fn(async () => {
        throw new DOMException('hace falta un clic', 'SecurityError');
      }),
    });
    await expect(createWebHost(win).files.saveBinary(bytes, 'a.wav')).rejects.toMatchObject({ name: 'SecurityError' });
  });

  test('sin selector, descarga un audio/wav con ese nombre', async () => {
    const blobs: Blob[] = [];
    vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => (blobs.push(blob as Blob), 'blob:x'));
    const link = document.createElement('a');
    const click = vi.spyOn(link, 'click').mockImplementation(() => {});
    vi.spyOn(document, 'createElement').mockReturnValue(link);
    const win = Object.assign(window, { showSaveFilePicker: undefined });
    expect(await createWebHost(win).files.saveBinary(bytes, 'a.wav')).toBe(true);
    expect(link.download).toBe('a.wav');
    expect(click).toHaveBeenCalled();
    expect(blobs[0]!.type).toBe('audio/wav');
  });
});

describe('openBinary: audio', () => {
  /** Simula elegir `file` en el campo de archivo y guarda lo que aceptaba. */
  function pick(file: File | null) {
    const seen = { accept: '' };
    vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (this: HTMLInputElement) {
      seen.accept = this.accept;
      if (!file) {
        this.dispatchEvent(new Event('cancel'));
        return;
      }
      Object.defineProperty(this, 'files', { value: [file] });
      this.dispatchEvent(new Event('change'));
    });
    return seen;
  }

  test('usa un campo de archivo que acepta audio y DPCM, y devuelve los bytes', async () => {
    const seen = pick(new File([new Uint8Array([82, 73, 70, 70, 0, 255])], 'golpe.wav'));
    // Aunque haya File System Access: el campo de archivo vale en todos los navegadores.
    const picker = vi.fn();
    const win = Object.assign(window, { showOpenFilePicker: picker });
    const opened = await createWebHost(win).files.openBinary('audio');
    expect(opened).toEqual({ name: 'golpe.wav', bytes: new Uint8Array([82, 73, 70, 70, 0, 255]) });
    expect(seen.accept).toBe('.wav,.mp3,.ogg,.flac,.m4a,.aac,.dmc');
    expect(picker).not.toHaveBeenCalled();
  });

  test('un .dmc llega tal cual', async () => {
    pick(new File([new Uint8Array([0xff, 0x00, 0x55])], 'bombo.dmc'));
    expect(await createWebHost(window).files.openBinary('audio')).toEqual({
      name: 'bombo.dmc',
      bytes: new Uint8Array([0xff, 0x00, 0x55]),
    });
  });

  test('cancelar da null', async () => {
    pick(null);
    expect(await createWebHost(window).files.openBinary('audio')).toBeNull();
  });
});
