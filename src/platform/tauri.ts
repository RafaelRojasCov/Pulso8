import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { open, save } from '@tauri-apps/plugin-dialog';
import { readTextFile, writeFile, writeTextFile } from '@tauri-apps/plugin-fs';
import { es } from '../i18n/es';
import { FILE_EXTENSION, type FilePort, type Host, type HostHooks, type OpenedFile } from './files';

const SONG_FILTER = { name: es.file.pickerDescription, extensions: [FILE_EXTENSION] };

/** Nombre de archivo de una ruta, con `/` o `\`. */
export function baseName(path: string): string {
  return path.split(/[\\/]/).pop() || path;
}

async function readSong(path: string): Promise<OpenedFile> {
  return { name: baseName(path), text: await readTextFile(path), handle: path };
}

function extensionOf(name: string): string | null {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1) : null;
}

/** En escritorio, el handle de un archivo es su ruta. Los diálogos dan permiso sobre la que se elige. */
const files: FilePort = {
  async open() {
    const path = await open({ multiple: false, directory: false, filters: [SONG_FILTER] });
    return path === null ? null : readSong(path);
  },

  async save(text, name, handle) {
    const path = typeof handle === 'string' ? handle : await save({ defaultPath: name, filters: [SONG_FILTER] });
    if (path === null) return null;
    await writeTextFile(path, text);
    return path;
  },

  async saveBinary(bytes, name) {
    const extension = extensionOf(name);
    const path = await save({
      defaultPath: name,
      filters: extension ? [{ name: extension.toUpperCase(), extensions: [extension] }] : undefined,
    });
    if (path === null) return false;
    await writeFile(path, bytes);
    return true;
  },
};

/** Engancha el cierre de la ventana y las canciones que el sistema pide abrir. */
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

function attach({ requestClose, beforeClose, openRequested, openFailed }: HostHooks): () => void {
  const disposers: Array<() => void> = [];
  let detached = false;
  const keep = (dispose: () => void) => (detached ? dispose() : void disposers.push(dispose));

  const openPath = async (path: string) => {
    try {
      openRequested(await readSong(path));
    } catch (error) {
      openFailed(error instanceof Error ? error.message : String(error));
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
