import { es } from '../i18n/es';

export const FILE_EXTENSION = 'pulso8';

export interface OpenedFile {
  name: string;
  text: string;
  /** Lo que `save` necesita para volver a escribir en el mismo sitio. */
  handle: unknown;
}

export interface FilePort {
  open(): Promise<OpenedFile | null>;
  /** Con `handle` escribe ahí sin preguntar; sin él pide dónde. Devuelve el handle, o null si se canceló. */
  save(text: string, name: string, handle?: unknown): Promise<unknown | null>;
  /** false si se canceló. */
  saveBinary(bytes: Uint8Array, name: string): Promise<boolean>;
}

/** Lo que la interfaz le pide a cada plataforma además de los archivos. */
export interface HostHooks {
  isDirty(): boolean;
  /** El usuario quiere cerrar la ventana: true si se puede cerrar. */
  requestClose(): Promise<boolean>;
  /** Último paso antes de cerrar la ventana: vuelca el autoguardado y espera a los guardados en curso. */
  beforeClose(): Promise<void>;
  /** Se pidió abrir un archivo desde fuera (doble clic en el sistema). */
  openRequested(file: OpenedFile): void;
  /** No se pudo leer el archivo que se pidió abrir desde fuera. */
  openFailed(reason: string): void;
}

export interface Host {
  files: FilePort;
  /** Engancha el cierre y la apertura desde fuera; devuelve cómo soltarlos. */
  attach(hooks: HostHooks): () => void;
}

const RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i;
const MAX_NAME = 100;

/** El título hecho nombre de archivo válido en Windows, macOS y Linux, con su extensión. */
export function songFileName(title: string): string {
  let base = title
    // eslint-disable-next-line no-control-regex
    .replace(/[<>:"/\\|?*\u0000-\u001f\u007f-\u009f]+/g, '-')
    .trim()
    .replace(/^\.+/, '')
    .replace(/[. ]+$/, '')
    .trim()
    .slice(0, MAX_NAME)
    .replace(/[. ]+$/, '');
  if (base === '') base = es.file.untitled;
  // Windows reserva estos nombres con cualquier extensión.
  if (RESERVED.test(base)) base += '_';
  return `${base}.${FILE_EXTENSION}`;
}
