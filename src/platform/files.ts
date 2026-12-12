import { es } from '../i18n/es';

export const FILE_EXTENSION = 'pulso8';
export const PACK_EXTENSION = 'pulso8pack';
export const WAV_EXTENSION = 'wav';

/** Los archivos de texto que se abren: canciones y paquetes de sonidos. */
export type TextKind = 'song' | 'pack';
export const TEXT_TYPES: Record<TextKind, { extension: string; description: string }> = {
  song: { extension: FILE_EXTENSION, description: es.file.pickerDescription },
  pack: { extension: PACK_EXTENSION, description: es.packs.pickerDescription },
};

/** Qué tipo de archivo de texto es por su nombre: paquete si acaba en `.pulso8pack`; si no, canción. */
export function textKindOf(name: string): TextKind {
  return hasExtension(name, PACK_EXTENSION) ? 'pack' : 'song';
}

/** ¿Tiene el nombre esa extensión? Sin distinguir mayúsculas. */
export function hasExtension(name: string, extension: string): boolean {
  return name.toLowerCase().endsWith(`.${extension}`);
}

/** Cómo se presenta cada tipo de archivo binario en los selectores y las descargas. */
export const BINARY_TYPES: Record<string, { mime: string; description: string }> = {
  [WAV_EXTENSION]: { mime: 'audio/wav', description: es.export.fileDescription },
};

/** Tipo de un archivo binario según la extensión de su nombre; sin ella o desconocido, null. */
export function binaryTypeOf(name: string): { extension: string; mime: string; description: string } | null {
  const dot = name.lastIndexOf('.');
  const extension = dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
  const known = BINARY_TYPES[extension];
  return known ? { extension, ...known } : null;
}

/** Los archivos binarios que se abren: audio para hacer un sample. */
export type BinaryKind = 'audio';

/**
 * Formatos de audio que se pueden importar como sample. El `.dmc` ya es DPCM del chip: se usa tal
 * cual, sin decodificar; quien lo abre lo distingue por la extensión.
 */
export const AUDIO_EXTENSIONS = ['wav', 'mp3', 'ogg', 'flac', 'm4a', 'aac', 'dmc'];

export const BINARY_OPEN_TYPES: Record<BinaryKind, { extensions: string[]; description: string }> = {
  audio: { extensions: AUDIO_EXTENSIONS, description: es.sampleImport.pickerDescription },
};

export interface OpenedBinary {
  name: string;
  bytes: Uint8Array;
}

export interface OpenedFile {
  name: string;
  text: string;
  /** Lo que `save` necesita para volver a escribir en el mismo sitio. */
  handle: unknown;
}

export interface FilePort {
  /** Pide un archivo de ese tipo (por omisión, una canción); null si se canceló. */
  open(kind?: TextKind): Promise<OpenedFile | null>;
  /** Con `handle` escribe ahí sin preguntar; sin él pide dónde. Devuelve el handle, o null si se canceló. */
  save(text: string, name: string, handle?: unknown): Promise<unknown | null>;
  /** Pide un archivo binario de ese tipo y lo lee entero; null si se canceló. */
  openBinary(kind: BinaryKind): Promise<OpenedBinary | null>;
  /** false si se canceló. */
  saveBinary(bytes: Uint8Array, name: string): Promise<boolean>;
  /**
   * ¿El selector de `saveBinary` solo se abre poco después de un clic? En el navegador sí; el
   * diálogo nativo del escritorio no. Sin decir nada, se supone que sí.
   */
  readonly binaryNeedsGesture?: boolean;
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
  /**
   * Se soltaron paquetes de sonidos sobre la ventana, ya leídos. Solo en el escritorio: en el
   * navegador, soltar un archivo llega a la página como un evento normal.
   */
  packsDropped?(files: OpenedFile[]): void;
  /** Se está arrastrando (o se dejó de arrastrar) un paquete de sonidos sobre la ventana. */
  packDragging?(active: boolean): void;
}

export interface Host {
  files: FilePort;
  /** Engancha el cierre y la apertura desde fuera; devuelve cómo soltarlos. */
  attach(hooks: HostHooks): () => void;
}

const RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i;
const MAX_NAME = 100;

/** Un texto hecho nombre de archivo válido en Windows, macOS y Linux, con la extensión dada. */
export function safeFileName(text: string, extension: string): string {
  let base = text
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
  return `${base}.${extension}`;
}

/** El título de la canción hecho nombre de archivo, con su extensión. */
export function songFileName(title: string): string {
  return safeFileName(title, FILE_EXTENSION);
}

/** «título - patrón.wav» */
export function exportFileName(title: string, pattern: string): string {
  return safeFileName(`${title} - ${pattern}`, WAV_EXTENSION);
}
