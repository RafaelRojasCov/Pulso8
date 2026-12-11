import { del, get, set } from 'idb-keyval';
import type { StoreApi } from 'zustand/vanilla';
import { es } from '../i18n/es';
import { parseSong, serializeSong } from './file';
import type { StudioState } from './store';
import type { Song } from './types';

export const AUTOSAVE_KEY = 'pulso8:autosave';
export const RESCUE_KEY = 'pulso8:autosave:rescatado';

/** Lo que se guarda: la canción serializada y si tenía cambios sin guardar en un archivo. */
interface Stored {
  text: string;
  dirty: boolean;
}

export interface KeyValue {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
  del(key: string): Promise<void>;
}

export const idbKeyValue: KeyValue = {
  get: (key) => get(key),
  set: (key, value) => set(key, value),
  del: (key) => del(key),
};

export type RestoreResult =
  /** No había autoguardado. */
  | 'none'
  | 'restored'
  /** No se podía leer: se copió aparte y se empezó de cero. */
  | 'rescued'
  /** El almacén falla: no se autoguarda encima de lo que no se pudo leer. */
  | 'unavailable';

export interface AutosaveDeps {
  studio: Pick<StoreApi<StudioState>, 'getState' | 'subscribe'>;
  kv?: KeyValue;
  /** Milisegundos desde el primer cambio sin escribir: lo más que se pierde si la aplicación muere. */
  delay?: number;
  /** Cuánto se espera al almacén al arrancar. */
  readTimeout?: number;
  onRestore(song: Song, dirty: boolean): void;
  notify(message: string): void;
}

function isStored(value: unknown): value is Stored {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as Stored).text === 'string' &&
    typeof (value as Stored).dirty === 'boolean'
  );
}

export function createAutosave({
  studio,
  kv = idbKeyValue,
  delay = 500,
  readTimeout = 2000,
  onRestore,
  notify,
}: AutosaveDeps) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pending = false;
  /** false si no se pudo leer lo anterior: escribir encima lo perdería. */
  let writable = true;
  /** Se borró a propósito (cerrar sin guardar): nada lo vuelve a escribir hasta el próximo cambio. */
  let discarded = false;
  let unsubscribe: (() => void) | undefined;
  /** Las escrituras van una tras otra, en el orden en que se pidieron. */
  let queue: Promise<void> = Promise.resolve();
  /** Hay una escritura en la cola que aún no ha empezado: otra petición no añade nada. */
  let waiting = false;
  /** Ya se avisó de que no se puede autoguardar: una vez por sesión basta. */
  let warned = false;

  const enqueue = (job: () => Promise<void>) => {
    queue = queue.then(job).catch(() => {});
    return queue;
  };

  const write = () => {
    clearTimeout(timer);
    timer = undefined;
    pending = false;
    if (!writable || discarded || waiting) return queue;
    waiting = true;
    // Como mucho una escritura en curso y otra esperando, que al empezar toma lo último: un
    // almacén lento junta los cambios en vez de acumular copias.
    return enqueue(async () => {
      waiting = false;
      if (!writable || discarded) return;
      const { song, dirty } = studio.getState();
      try {
        await kv.set(AUTOSAVE_KEY, { text: serializeSong(song), dirty } satisfies Stored);
      } catch (error) {
        if (!warned) {
          warned = true;
          notify(es.file.autosaveFailed);
        }
        throw error;
      }
    });
  };

  /** El primer cambio pone el plazo; los siguientes no lo alargan, así un arrastre largo también se guarda. */
  const schedule = () => {
    if (!writable) return;
    discarded = false;
    pending = true;
    timer ??= setTimeout(() => void write(), delay);
  };

  const unavailable = (): RestoreResult => {
    writable = false;
    notify(es.file.unavailable);
    return 'unavailable';
  };

  async function read(): Promise<unknown> {
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const timedOut = new Promise<never>((_, reject) => {
      timeout = setTimeout(() => reject(new Error('timeout')), readTimeout);
    });
    try {
      return await Promise.race([kv.get(AUTOSAVE_KEY), timedOut]);
    } finally {
      clearTimeout(timeout);
    }
  }

  return {
    /** Recupera lo último autoguardado. Va antes de mostrar la canción. */
    async restore(): Promise<RestoreResult> {
      let value: unknown;
      try {
        value = await read();
      } catch {
        return unavailable();
      }
      if (value === undefined) return 'none';
      if (isStored(value)) {
        const parsed = parseSong(value.text);
        if (parsed.ok) {
          onRestore(parsed.song, value.dirty);
          return 'restored';
        }
      }
      // Antes de que nada lo pise, se guarda aparte lo que no se pudo leer.
      try {
        await kv.set(RESCUE_KEY, value);
      } catch {
        return unavailable();
      }
      notify(es.file.rescued);
      return 'rescued';
    },

    /** Empieza a autoguardar con cada cambio de la canción o de su estado. */
    start(): void {
      unsubscribe?.();
      let last = studio.getState();
      unsubscribe = studio.subscribe((state) => {
        if (state.song === last.song && state.dirty === last.dirty) return;
        last = state;
        schedule();
      });
    },

    /** Escribe ya lo pendiente (la página se oculta). */
    flush(): Promise<void> {
      return pending ? write() : queue;
    },

    /** Quita el autoguardado y lo que estaba por escribirse. */
    async clear(): Promise<void> {
      discarded = true;
      clearTimeout(timer);
      timer = undefined;
      pending = false;
      await enqueue(() => kv.del(AUTOSAVE_KEY));
    },

    stop(): void {
      unsubscribe?.();
      unsubscribe = undefined;
      clearTimeout(timer);
      timer = undefined;
    },
  };
}
