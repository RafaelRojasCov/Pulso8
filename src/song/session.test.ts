import { beforeEach, describe, expect, test, vi } from 'vitest';
import { es } from '../i18n/es';
import type { FilePort } from '../platform/files';
import { createNote, createSong } from './factory';
import { createSession, type UnsavedChoice } from './session';
import { serializeSong } from './file';
import { createStudioStore } from './store';

/** Una promesa que se resuelve a mano, para controlar cuánto tarda un guardado. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function setup() {
  const studio = createStudioStore(createSong());
  const files = {
    open: vi.fn<FilePort['open']>(async () => null),
    save: vi.fn<FilePort['save']>(async () => 'handle-1'),
    openBinary: vi.fn<FilePort['openBinary']>(async () => null),
    saveBinary: vi.fn<FilePort['saveBinary']>(async () => true),
  };
  let choice: UnsavedChoice = 'cancel';
  const askUnsaved = vi.fn(async () => choice);
  const stopPlayback = vi.fn();
  const commitEdits = vi.fn();
  const notify = vi.fn();
  const discardAutosave = vi.fn();
  const session = createSession({
    studio,
    files,
    stopPlayback,
    commitEdits,
    askUnsaved,
    notify,
    discardAutosave,
  });
  const edit = () =>
    studio.getState().edit((song) => {
      song.title = `${song.title}!`;
    });
  return {
    studio,
    files,
    session,
    askUnsaved,
    stopPlayback,
    commitEdits,
    notify,
    discardAutosave,
    edit,
    answer: (next: UnsavedChoice) => void (choice = next),
    state: () => studio.getState(),
  };
}

const other = () => {
  const song = createSong();
  song.title = 'Otra';
  song.patterns[0]!.notes.push(createNote({ trackId: song.tracks[0]!.id, start: 0, length: 24, pitch: 60 }));
  return song;
};
const file = (text: string, name = 'otra.pulso8') => ({ name, text, handle: `h-${name}` });

describe('abrir', () => {
  test('cancelar no cambia nada', async () => {
    const t = setup();
    t.edit();
    const before = t.state().song;
    await t.session.open();
    expect(t.state().song).toBe(before);
    expect(t.state().dirty).toBe(true);
    expect(t.notify).not.toHaveBeenCalled();
    expect(t.askUnsaved).not.toHaveBeenCalled();
  });

  test('un archivo dañado muestra un mensaje y conserva la canción actual', async () => {
    const t = setup();
    const before = t.state().song;
    t.files.open.mockResolvedValue(file('{ esto no es una canción'));
    await t.session.open();
    expect(t.state().song).toBe(before);
    expect(t.notify).toHaveBeenCalledWith(expect.stringContaining('está dañado'));
    expect(t.notify).toHaveBeenCalledWith(expect.stringContaining('otra.pulso8'));
    expect(t.askUnsaved).not.toHaveBeenCalled();
    expect(t.stopPlayback).not.toHaveBeenCalled();
  });

  test('un archivo de una versión más nueva lo dice', async () => {
    const t = setup();
    const before = t.state().song;
    t.files.open.mockResolvedValue(file(JSON.stringify({ format: 'pulso8', version: 4 })));
    await t.session.open();
    expect(t.state().song).toBe(before);
    expect(t.notify).toHaveBeenCalledWith(expect.stringContaining('versión más nueva de Pulso8'));
  });

  test('un fallo al leer muestra el motivo y no cambia nada', async () => {
    const t = setup();
    const before = t.state().song;
    t.files.open.mockRejectedValue(new Error('permiso denegado'));
    await t.session.open();
    expect(t.state().song).toBe(before);
    expect(t.notify).toHaveBeenCalledWith(expect.stringContaining('permiso denegado'));
  });

  test('abre la canción, la deja limpia, para el sonido y recuerda el archivo', async () => {
    const t = setup();
    const song = other();
    t.files.open.mockResolvedValue(file(serializeSong(song)));
    await t.session.open();
    expect(t.state().song).toEqual(song);
    expect(t.state().dirty).toBe(false);
    expect(t.stopPlayback).toHaveBeenCalled();
    // Guardar enseguida usa el archivo abierto sin preguntar.
    await t.session.save();
    expect(t.files.save).toHaveBeenCalledWith(expect.any(String), expect.any(String), 'h-otra.pulso8');
  });

  test('con cambios pregunta, y Cancelar deja todo como estaba', async () => {
    const t = setup();
    t.edit();
    const before = t.state().song;
    t.files.open.mockResolvedValue(file(serializeSong(other())));
    t.answer('cancel');
    await t.session.open();
    expect(t.askUnsaved).toHaveBeenCalledTimes(1);
    expect(t.state().song).toBe(before);
    expect(t.files.save).not.toHaveBeenCalled();
    expect(t.stopPlayback).not.toHaveBeenCalled();
  });

  test('«No guardar» abre sin guardar', async () => {
    const t = setup();
    t.edit();
    t.files.open.mockResolvedValue(file(serializeSong(other())));
    t.answer('discard');
    await t.session.open();
    expect(t.state().song.title).toBe('Otra');
    expect(t.files.save).not.toHaveBeenCalled();
  });

  test('«Guardar» guarda y luego abre', async () => {
    const t = setup();
    t.edit();
    t.files.open.mockResolvedValue(file(serializeSong(other())));
    t.answer('save');
    await t.session.open();
    expect(t.files.save).toHaveBeenCalledTimes(1);
    expect(t.state().song.title).toBe('Otra');
  });

  test('si guardar desde la pregunta se cancela, no sigue abriendo', async () => {
    const t = setup();
    t.edit();
    const before = t.state().song;
    t.files.open.mockResolvedValue(file(serializeSong(other())));
    t.files.save.mockResolvedValue(null);
    t.answer('save');
    await t.session.open();
    expect(t.state().song).toBe(before);
    expect(t.state().dirty).toBe(true);
  });

  test('si guardar desde la pregunta falla, no sigue abriendo', async () => {
    const t = setup();
    t.edit();
    const before = t.state().song;
    t.files.open.mockResolvedValue(file(serializeSong(other())));
    t.files.save.mockRejectedValue(new Error('disco lleno'));
    t.answer('save');
    await t.session.open();
    expect(t.state().song).toBe(before);
    expect(t.state().dirty).toBe(true);
    expect(t.notify).toHaveBeenCalledWith(expect.stringContaining('disco lleno'));
  });

  test('un archivo dañado no pregunta por los cambios', async () => {
    const t = setup();
    t.edit();
    t.files.open.mockResolvedValue(file('[]'));
    await t.session.open();
    expect(t.askUnsaved).not.toHaveBeenCalled();
  });

  test('un archivo que llega de fuera (doble clic) pasa por la misma pregunta', async () => {
    const t = setup();
    t.edit();
    t.answer('cancel');
    await t.session.openFile(file(serializeSong(other())));
    expect(t.askUnsaved).toHaveBeenCalledTimes(1);
    expect(t.state().song.title).not.toBe('Otra');
    t.answer('discard');
    await t.session.openFile(file(serializeSong(other())));
    expect(t.state().song.title).toBe('Otra');
  });
});

describe('nueva', () => {
  test('da una canción nueva, limpia, y para el sonido', async () => {
    const t = setup();
    await t.session.newSong();
    expect(t.state().song.title).toBe('Sin título');
    expect(t.state().dirty).toBe(false);
    expect(t.stopPlayback).toHaveBeenCalled();
  });

  test('con cambios pregunta; Cancelar la deja como estaba', async () => {
    const t = setup();
    t.edit();
    const before = t.state().song;
    t.answer('cancel');
    await t.session.newSong();
    expect(t.askUnsaved).toHaveBeenCalledTimes(1);
    expect(t.state().song).toBe(before);
  });

  test('olvida el archivo: el primer guardado vuelve a preguntar', async () => {
    const t = setup();
    await t.session.save();
    await t.session.save();
    expect(t.files.save.mock.calls[1]![2]).toBe('handle-1');
    await t.session.newSong();
    await t.session.save();
    expect(t.files.save.mock.calls[2]![2]).toBeUndefined();
  });
});

describe('guardar', () => {
  test('deja la canción limpia y guarda el texto serializado', async () => {
    const t = setup();
    t.edit();
    const song = t.state().song;
    expect(await t.session.save()).toBe(true);
    expect(t.state().dirty).toBe(false);
    expect(t.files.save).toHaveBeenCalledWith(serializeSong(song), 'Sin título!.pulso8', undefined);
  });

  test('confirma el texto que se está escribiendo antes de guardar', async () => {
    const t = setup();
    t.commitEdits.mockImplementation(() => t.edit());
    await t.session.save();
    expect(t.files.save.mock.calls[0]![0]).toContain('Sin título!');
    expect(t.state().dirty).toBe(false);
  });

  test('si falla, sigue sin guardar y dice el motivo', async () => {
    const t = setup();
    t.edit();
    t.files.save.mockRejectedValue(new Error('sin espacio'));
    expect(await t.session.save()).toBe(false);
    expect(t.state().dirty).toBe(true);
    expect(t.notify).toHaveBeenCalledWith(expect.stringContaining('sin espacio'));
  });

  test('si el motivo no es un Error, lo muestra igualmente', async () => {
    const t = setup();
    t.edit();
    t.files.save.mockRejectedValue('ruta no permitida');
    await t.session.save();
    expect(t.notify).toHaveBeenCalledWith(expect.stringContaining('ruta no permitida'));
  });

  test('sin ningún motivo, lo dice en español', async () => {
    const t = setup();
    t.edit();
    t.files.save.mockRejectedValue(undefined);
    await t.session.save();
    expect(t.notify).toHaveBeenCalledWith(es.file.saveFailed(es.file.unknownError));
  });

  test('si se cancela, sigue sin guardar y no dice nada', async () => {
    const t = setup();
    t.edit();
    t.files.save.mockResolvedValue(null);
    expect(await t.session.save()).toBe(false);
    expect(t.state().dirty).toBe(true);
    expect(t.notify).not.toHaveBeenCalled();
  });

  test('lo editado mientras se guarda sigue sin guardar', async () => {
    const t = setup();
    t.edit();
    const slow = deferred<unknown>();
    t.files.save.mockReturnValue(slow.promise);
    const saving = t.session.save();
    await vi.waitFor(() => expect(t.files.save).toHaveBeenCalled());
    t.edit();
    slow.resolve('h');
    await saving;
    expect(t.state().dirty).toBe(true);
  });

  test('dos guardados a la vez no se mezclan', async () => {
    const t = setup();
    t.edit();
    const first = deferred<unknown>();
    t.files.save.mockReturnValueOnce(first.promise);
    const a = t.session.save();
    const b = t.session.save();
    await vi.waitFor(() => expect(t.files.save).toHaveBeenCalledTimes(1));
    await Promise.resolve();
    expect(t.files.save).toHaveBeenCalledTimes(1);
    first.resolve('h-first');
    await Promise.all([a, b]);
    expect(t.files.save).toHaveBeenCalledTimes(2);
    // El segundo ya conoce el archivo del primero y no vuelve a preguntar.
    expect(t.files.save.mock.calls[1]![2]).toBe('h-first');
  });

  test('un guardado que falla no bloquea los siguientes', async () => {
    const t = setup();
    t.edit();
    t.files.save.mockRejectedValueOnce(new Error('x'));
    await t.session.save();
    expect(await t.session.save()).toBe(true);
  });

  test('«Guardar como» siempre pregunta y recuerda el archivo nuevo', async () => {
    const t = setup();
    await t.session.save();
    t.files.save.mockResolvedValue('handle-2');
    await t.session.saveAs();
    expect(t.files.save.mock.calls[1]![2]).toBeUndefined();
    await t.session.save();
    expect(t.files.save.mock.calls[2]![2]).toBe('handle-2');
  });

  test('si «Guardar como» se cancela, conserva el archivo anterior', async () => {
    const t = setup();
    await t.session.save();
    t.files.save.mockResolvedValueOnce(null);
    await t.session.saveAs();
    await t.session.save();
    expect(t.files.save.mock.calls[2]![2]).toBe('handle-1');
  });
});

describe('cerrar', () => {
  test('sin cambios se cierra sin preguntar', async () => {
    const t = setup();
    expect(await t.session.requestClose()).toBe(true);
    expect(t.askUnsaved).not.toHaveBeenCalled();
  });

  test('Cancelar no cierra', async () => {
    const t = setup();
    t.edit();
    t.answer('cancel');
    expect(await t.session.requestClose()).toBe(false);
    expect(t.discardAutosave).not.toHaveBeenCalled();
  });

  test('«No guardar» cierra y borra el autoguardado', async () => {
    const t = setup();
    t.edit();
    t.answer('discard');
    expect(await t.session.requestClose()).toBe(true);
    expect(t.discardAutosave).toHaveBeenCalledTimes(1);
  });

  test('«Guardar» guarda y cierra; si falla, no cierra ni borra nada', async () => {
    const t = setup();
    t.edit();
    t.answer('save');
    expect(await t.session.requestClose()).toBe(true);
    t.edit();
    t.files.save.mockRejectedValue(new Error('x'));
    expect(await t.session.requestClose()).toBe(false);
    expect(t.discardAutosave).not.toHaveBeenCalled();
  });

  test('con una pregunta ya abierta, otra petición de cierre no abre otra', async () => {
    const t = setup();
    t.edit();
    const answer = deferred<UnsavedChoice>();
    t.askUnsaved.mockReturnValueOnce(answer.promise);
    const first = t.session.requestClose();
    expect(await t.session.requestClose()).toBe(false);
    expect(t.askUnsaved).toHaveBeenCalledTimes(1);
    answer.resolve('cancel');
    expect(await first).toBe(false);
  });
});

describe('recuperar', () => {
  test('pone la canción rescatada, para el sonido y conserva si estaba sin guardar', () => {
    const t = setup();
    const song = other();
    t.session.restore(song, true);
    expect(t.state().song).toBe(song);
    expect(t.state().dirty).toBe(true);
    expect(t.stopPlayback).toHaveBeenCalled();
  });
});

describe('un guardado lento mientras se cambia de canción', () => {
  /** Empieza un guardado que no termina hasta `finish`. */
  function slowSave() {
    const t = setup();
    t.edit();
    const slow = deferred<unknown>();
    t.files.save.mockReturnValueOnce(slow.promise);
    const saving = t.session.save();
    return { t, slow, saving };
  }
  const nextSaveHandle = async (t: ReturnType<typeof setup>) => {
    t.files.save.mockClear();
    t.files.save.mockResolvedValue('handle-new');
    await t.session.save();
    return t.files.save.mock.calls[0]![2];
  };

  test('Nueva: el guardado viejo no pone su archivo ni su línea base en la canción nueva', async () => {
    const { t, slow, saving } = slowSave();
    await vi.waitFor(() => expect(t.files.save).toHaveBeenCalled());
    t.answer('discard');
    await t.session.newSong();
    slow.resolve('handle-old');
    expect(await saving).toBe(false);
    expect(t.state().dirty).toBe(false);
    expect(await nextSaveHandle(t)).toBeUndefined();
  });

  test('Abrir: igual', async () => {
    const { t, slow, saving } = slowSave();
    await vi.waitFor(() => expect(t.files.save).toHaveBeenCalled());
    t.answer('discard');
    t.files.open.mockResolvedValue(file(serializeSong(other())));
    await t.session.open();
    slow.resolve('handle-old');
    await saving;
    expect(t.state().song.title).toBe('Otra');
    expect(t.state().dirty).toBe(false);
    expect(await nextSaveHandle(t)).toBe('h-otra.pulso8');
  });

  test('un archivo de fuera: igual', async () => {
    const { t, slow, saving } = slowSave();
    await vi.waitFor(() => expect(t.files.save).toHaveBeenCalled());
    t.answer('discard');
    await t.session.openFile(file(serializeSong(other()), 'fuera.pulso8'));
    slow.resolve('handle-old');
    await saving;
    expect(t.state().dirty).toBe(false);
    expect(await nextSaveHandle(t)).toBe('h-fuera.pulso8');
  });

  test('un guardado que sigue en la cola no escribe la canción nueva', async () => {
    const { t, slow, saving } = slowSave();
    await vi.waitFor(() => expect(t.files.save).toHaveBeenCalled());
    const queued = t.session.save();
    t.answer('discard');
    await t.session.newSong();
    slow.resolve('handle-old');
    await Promise.all([saving, queued]);
    expect(t.files.save).toHaveBeenCalledTimes(1);
    expect(await queued).toBe(false);
  });

  test('un guardado del mismo patrón sigue funcionando si no se cambió de canción', async () => {
    const { t, slow, saving } = slowSave();
    slow.resolve('h');
    expect(await saving).toBe(true);
    expect(t.state().dirty).toBe(false);
  });
});

describe('confirma lo que se está escribiendo antes de mirar si hay cambios', () => {
  const typing = (t: ReturnType<typeof setup>) => t.commitEdits.mockImplementation(() => t.edit());

  test('Nueva', async () => {
    const t = setup();
    typing(t);
    await t.session.newSong();
    expect(t.askUnsaved).toHaveBeenCalledTimes(1);
  });

  test('Abrir', async () => {
    const t = setup();
    typing(t);
    t.files.open.mockResolvedValue(file(serializeSong(other())));
    await t.session.open();
    expect(t.askUnsaved).toHaveBeenCalledTimes(1);
  });

  test('un archivo de fuera', async () => {
    const t = setup();
    typing(t);
    await t.session.openFile(file(serializeSong(other())));
    expect(t.askUnsaved).toHaveBeenCalledTimes(1);
  });

  test('cerrar', async () => {
    const t = setup();
    typing(t);
    expect(await t.session.requestClose()).toBe(false);
    expect(t.askUnsaved).toHaveBeenCalledTimes(1);
  });
});

describe('settled', () => {
  test('espera a los guardados en curso', async () => {
    const t = setup();
    const slow = deferred<unknown>();
    t.files.save.mockReturnValueOnce(slow.promise);
    void t.session.save();
    let done = false;
    void t.session.settled().then(() => (done = true));
    await Promise.resolve();
    expect(done).toBe(false);
    slow.resolve('h');
    await vi.waitFor(() => expect(done).toBe(true));
  });
});

beforeEach(() => vi.clearAllMocks());
