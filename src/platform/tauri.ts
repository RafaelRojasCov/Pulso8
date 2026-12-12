import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { open, save } from '@tauri-apps/plugin-dialog';
import { readFile, readTextFile } from '@tauri-apps/plugin-fs';
import { es } from '../i18n/es';
import {
  BINARY_OPEN_TYPES,
  type BinaryKind,
  binaryTypeOf,
  type FilePort,
  hasExtension,
  type Host,
  type HostHooks,
  type OpenedFile,
  PACK_EXTENSION,
  TEXT_TYPES,
  type TextKind,
} from './files';

const filterOf = (kind: TextKind) => ({ name: TEXT_TYPES[kind].description, extensions: [TEXT_TYPES[kind].extension] });
const SONG_FILTER = filterOf('song');

/** Nombre de archivo de una ruta, con `/` o `\`. */
export function baseName(path: string): string {
  return path.split(/[\\/]/).pop() || path;
}

type WriteErrorKind = keyof typeof es.file.writeErrors;

/** Un error cuyo mensaje ya está en español. */
class SpanishError extends Error {}

/** Un error de Tauri hecho texto en español: los conocidos traducidos, el resto con una explicación delante. */
export function describeError(error: unknown): string {
  if (error instanceof SpanishError) return error.message;
  if (typeof error === 'object' && error !== null && 'kind' in error) {
    const { kind, message } = error as { kind: unknown; message?: unknown };
    if (typeof kind === 'string' && kind in es.file.writeErrors) return es.file.writeErrors[kind as WriteErrorKind];
    if (typeof message === 'string' && message) return es.file.systemError(message);
  }
  const detail = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  return detail ? es.file.systemError(detail) : es.file.unknownError;
}

/** Corre una llamada a Tauri; si falla, lanza un Error con el motivo en español. */
async function inSpanish<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (error) {
    throw new SpanishError(describeError(error));
  }
}

async function readText(path: string): Promise<OpenedFile> {
  return { name: baseName(path), text: await inSpanish(() => readTextFile(path)), handle: path };
}

/**
 * Escribe con el comando `save_file` de la aplicación: una copia al lado, forzada al disco y
 * cambiada por el archivo de una vez. Un fallo o un cierre a mitad deja el archivo de antes.
 */
function writeBytes(path: string, bytes: Uint8Array): Promise<void> {
  return inSpanish(() => invoke<void>('save_file', bytes, { headers: { path: encodeURIComponent(path) } }));
}

/** En escritorio, el handle de un archivo es su ruta. Los diálogos dan permiso sobre la que se elige. */
const files: FilePort = {
  binaryNeedsGesture: false,

  async open(kind: TextKind = 'song') {
    const path = await inSpanish(() => open({ multiple: false, directory: false, filters: [filterOf(kind)] }));
    return path === null ? null : readText(path);
  },

  async openBinary(kind: BinaryKind) {
    const { description, extensions } = BINARY_OPEN_TYPES[kind];
    const path = await inSpanish(() =>
      open({ multiple: false, directory: false, filters: [{ name: description, extensions }] }),
    );
    if (path === null) return null;
    return { name: baseName(path), bytes: await inSpanish(() => readFile(path)) };
  },

  async save(text, name, handle) {
    const path =
      typeof handle === 'string' ? handle : await inSpanish(() => save({ defaultPath: name, filters: [SONG_FILTER] }));
    if (path === null) return null;
    await writeBytes(path, new TextEncoder().encode(text));
    return path;
  },

  async saveBinary(bytes, name) {
    const type = binaryTypeOf(name);
    const path = await inSpanish(() =>
      save({
        defaultPath: name,
        filters: type ? [{ name: type.description, extensions: [type.extension] }] : undefined,
      }),
    );
    if (path === null) return false;
    await writeBytes(path, bytes);
    return true;
  },
};

/** Lo máximo que se espera, al cerrar, a que el almacén o un guardado respondan. */
export const CLOSE_WAIT_MS = 3000;

async function within(task: Promise<void>, ms: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<void>((resolve) => (timer = setTimeout(resolve, ms)));
  try {
    await Promise.race([task, limit]);
  } finally {
    clearTimeout(timer);
  }
}

/** Engancha el cierre de la ventana, las canciones que el sistema pide abrir y los paquetes que se sueltan. */
function attach({ requestClose, beforeClose, openRequested, openFailed, packsDropped, packDragging }: HostHooks): () => void {
  const disposers: Array<() => void> = [];
  let detached = false;
  const keep = (dispose: () => void) => (detached ? dispose() : void disposers.push(dispose));

  const openPath = async (path: string) => {
    try {
      openRequested(await readText(path));
    } catch (error) {
      openFailed(describeError(error));
    }
  };

  const win = getCurrentWindow();
  win
    .onCloseRequested(async (event) => {
      // Siempre se pasa por aquí: antes de cerrar hay que volcar el autoguardado.
      event.preventDefault();
      let close = true;
      try {
        close = await requestClose();
      } catch {
        // El diálogo falló: se cierra igualmente, el autoguardado conserva la canción.
      }
      if (!close) return;
      try {
        await within(beforeClose(), CLOSE_WAIT_MS);
      } catch {
        // Un almacén roto no debe impedir cerrar.
      }
      await win.destroy();
    })
    .then(keep, () => {});

  // Los archivos que se sueltan en la ventana los recibe Tauri, no la página: llegan sus rutas,
  // que el plugin de archivos deja leer. Solo se toman los paquetes de sonidos.
  const packs = (paths: string[]) => paths.filter((path) => hasExtension(path, PACK_EXTENSION));
  const dropPacks = async (paths: string[]) => {
    const files: OpenedFile[] = [];
    for (const path of paths) {
      try {
        files.push(await readText(path));
      } catch (error) {
        openFailed(describeError(error));
      }
    }
    if (files.length > 0) packsDropped?.(files);
  };
  win
    .onDragDropEvent((event) => {
      const { payload } = event;
      if (payload.type === 'enter') packDragging?.(packs(payload.paths).length > 0);
      else if (payload.type === 'leave') packDragging?.(false);
      else if (payload.type === 'drop') {
        packDragging?.(false);
        const dropped = packs(payload.paths);
        if (dropped.length > 0) void dropPacks(dropped);
      }
    })
    .then(keep, () => {});

  // Primero se escucha y luego se avisa de que se está listo: así no se pierde ninguna petición.
  listen<string>('open-file', (event) => void openPath(event.payload))
    .then(async (unlisten) => {
      keep(unlisten);
      const launched = await invoke<string | null>('frontend_ready');
      if (launched) await openPath(launched);
    })
    .catch(() => {});

  return () => {
    detached = true;
    disposers.splice(0).forEach((dispose) => dispose());
  };
}

export function createTauriHost(): Host {
  return { files, attach };
}
