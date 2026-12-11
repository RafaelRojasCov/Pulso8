import { createStore } from 'zustand/vanilla';
import { es } from '../i18n/es';
import { idbKeyValue, type KeyValue } from './autosave';
import { packPresets, parsePack, serializePack, type SoundPack } from './pack';
import { setPackPresets, type Preset } from './presets';

/** Dónde se guardan los paquetes instalados, en el mismo almacén que el autoguardado (IndexedDB). */
export const PACKS_KEY = 'pulso8:paquetes';

/** Lo que se guarda: cada paquete como su archivo, para volver a validarlo al leerlo. */
interface Stored {
  packs: string[];
}

function isStored(value: unknown): value is Stored {
  return (
    typeof value === 'object' &&
    value !== null &&
    Array.isArray((value as Stored).packs) &&
    (value as Stored).packs.every((p) => typeof p === 'string')
  );
}

export interface PackLibraryState {
  /** Los instalados, en el orden en que se instalaron (una actualización conserva el sitio). */
  packs: SoundPack[];
}

export type InstallResult =
  | { ok: true; kind: 'installed' | 'updated' | 'reinstalled'; pack: SoundPack; message: string }
  | { ok: false; message: string };

export interface PackLibraryDeps {
  kv?: KeyValue;
  /** Lleva los sonidos a la biblioteca. */
  publish?: (presets: readonly Preset[]) => void;
  /** Cuánto se espera al almacén al arrancar. */
  readTimeout?: number;
}

const t = es.packs;

/** Los paquetes de sonidos instalados: instalar, actualizar, desinstalar y guardarlos en el equipo. */
export function createPackLibrary({ kv = idbKeyValue, publish = setPackPresets, readTimeout = 2000 }: PackLibraryDeps = {}) {
  const store = createStore<PackLibraryState>()(() => ({ packs: [] }));
  /** false si no se pudo leer lo guardado: escribir encima lo borraría. */
  let writable = true;
  /** Lo guardado que esta versión no sabe leer (de una más nueva): se conserva tal cual. */
  let unreadable: string[] = [];
  /** Las escrituras van una tras otra, en el orden en que se pidieron. */
  let queue: Promise<unknown> = Promise.resolve();

  const set = (packs: SoundPack[]) => {
    store.setState({ packs });
    publish(packs.flatMap(packPresets));
  };

  /** Guarda la lista actual; true si quedó guardada. */
  const persist = (): Promise<boolean> => {
    const run = queue.then(async () => {
      if (!writable) return false;
      const value: Stored = { packs: [...store.getState().packs.map(serializePack), ...unreadable] };
      try {
        await kv.set(PACKS_KEY, value);
        return true;
      } catch {
        return false;
      }
    });
    queue = run;
    return run;
  };

  async function read(): Promise<unknown> {
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const timedOut = new Promise<never>((_, reject) => {
      timeout = setTimeout(() => reject(new Error('timeout')), readTimeout);
    });
    try {
      return await Promise.race([kv.get(PACKS_KEY), timedOut]);
    } finally {
      clearTimeout(timeout);
    }
  }

  return {
    store,

    /** Lee los instalados. Va antes de mostrar la biblioteca. */
    async load(): Promise<'none' | 'loaded' | 'unavailable'> {
      let value: unknown;
      try {
        value = await read();
      } catch {
        writable = false;
        return 'unavailable';
      }
      if (value === undefined || !isStored(value)) return 'none';
      const packs: SoundPack[] = [];
      unreadable = [];
      for (const text of value.packs) {
        const parsed = parsePack(text);
        if (!parsed.ok) {
          unreadable.push(text);
          continue;
        }
        const at = packs.findIndex((p) => p.id === parsed.pack.id);
        if (at >= 0) packs[at] = parsed.pack;
        else packs.push(parsed.pack);
      }
      set(packs);
      return 'loaded';
    },

    /** Instala (o actualiza, si ya hay uno con el mismo id) el paquete de un archivo ya leído. */
    async install(text: string, fileName: string): Promise<InstallResult> {
      const parsed = parsePack(text);
      if (!parsed.ok) return { ok: false, message: t.invalid(fileName, parsed.error) };
      const { pack } = parsed;
      const packs = [...store.getState().packs];
      const at = packs.findIndex((p) => p.id === pack.id);
      const previous = at >= 0 ? packs[at]! : null;
      if (previous) packs[at] = pack;
      else packs.push(pack);
      set(packs);
      const sounds = t.sounds(pack.sounds.length);
      let kind: 'installed' | 'updated' | 'reinstalled' = 'installed';
      let message = t.installed(pack.name, pack.version, sounds);
      if (previous && previous.version === pack.version) {
        kind = 'reinstalled';
        message = t.reinstalled(pack.name, pack.version);
      } else if (previous) {
        kind = 'updated';
        message = t.updated(pack.name, previous.version, pack.version, sounds);
      }
      if (!(await persist())) message = `${message} ${t.notStored}`;
      return { ok: true, kind, pack, message };
    },

    /** Quita un paquete: sus sonidos salen de la biblioteca. Las canciones no cambian. */
    async uninstall(id: string): Promise<string | null> {
      const packs = store.getState().packs;
      const pack = packs.find((p) => p.id === id);
      if (!pack) return null;
      set(packs.filter((p) => p !== pack));
      await persist();
      return t.uninstalled(pack.name);
    },
  };
}

export type PackLibrary = ReturnType<typeof createPackLibrary>;
