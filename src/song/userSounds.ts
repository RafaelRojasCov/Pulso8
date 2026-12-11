import { createStore, type StoreApi } from 'zustand/vanilla';
import { es } from '../i18n/es';
import { safeFileName } from '../platform/files';
import { idbKeyValue, type KeyValue } from './autosave';
import { base64ToBytes } from './base64';
import {
  PACK_EXTENSION,
  PACK_FORMAT,
  PACK_FORMAT_VERSION,
  PACK_LIMITS,
  packPresets,
  parsePack,
  slugify,
  USER_PACK_ID,
  validateSound,
  type PackSound,
  type SoundPack,
} from './pack';
import { setUserPresets, type Preset, type PresetCategory } from './presets';
import type { Instrument } from './types';

/** Dónde se guarda Mis sonidos, en el mismo almacén que el autoguardado (IndexedDB). */
export const USER_SOUNDS_KEY = 'pulso8:mis-sonidos';

const STORED_VERSION = 1;

/** Lo que se guarda: los sonidos como los de un paquete (cada uno se valida al leerlo) y sus samples. */
interface Stored {
  version: typeof STORED_VERSION;
  sounds: unknown[];
  samples: Record<string, string>;
}

function isStored(value: unknown): value is Stored {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Partial<Stored>;
  return (
    v.version === STORED_VERSION &&
    Array.isArray(v.sounds) &&
    typeof v.samples === 'object' &&
    v.samples !== null &&
    !Array.isArray(v.samples)
  );
}

export interface UserSoundInput {
  category: PresetCategory;
  group?: string;
  /** `id` se ignora al añadir: se saca del nombre. */
  instrument: Instrument;
  pitch: number;
  /** Sample DPCM en base64; obligatorio si `instrument.kind === 'dpcm'`. */
  sample?: string;
}

/** Un sonido guardado: su `instrument.id` es `id` y, si es DPCM, su `sampleId` también. */
export interface UserSound extends UserSoundInput {
  id: string;
  presetId: string;
}

export type SaveResult =
  | { ok: true; sound: UserSound; message: string }
  | { ok: false; error: string; reason: 'name' | 'full' | 'other' };

export interface PackMeta {
  id: string;
  name: string;
  version: string;
  author: string;
  description: string;
}

export type ExportResult = { ok: true; text: string; fileName: string } | { ok: false; error: string };

/** Id del preset de un sonido de Mis sonidos, como los de `packPresets`. */
export function userPresetId(id: string): string {
  return `pack:${USER_PACK_ID}/${id}`;
}

export interface UserSoundsDeps {
  kv?: KeyValue;
  /** Lleva los sonidos a la biblioteca. */
  publish?: (presets: readonly Preset[]) => void;
  /** Cuánto se espera al almacén al arrancar. */
  readTimeout?: number;
}

const t = es.userSounds;
const fold = (name: string) => name.toLocaleLowerCase('es');

/** El texto con el que acaba un recorte: `slugify` + sufijo `-n` sin pasar del largo de un id. */
function withSuffix(base: string, n: number): string {
  if (n === 1) return base;
  const suffix = `-${n}`;
  return `${base.slice(0, PACK_LIMITS.id - suffix.length).replace(/-+$/, '')}${suffix}`;
}

/** Mis sonidos: los sonidos propios del usuario, guardados en el equipo y publicados en la biblioteca. */
export function createUserSounds({ kv = idbKeyValue, publish = setUserPresets, readTimeout = 2000 }: UserSoundsDeps = {}) {
  const store: StoreApi<{ sounds: UserSound[] }> = createStore<{ sounds: UserSound[] }>()(() => ({ sounds: [] }));
  /** false si no se pudo leer lo guardado: escribir encima lo borraría. */
  let writable = true;
  /** Lo guardado que esta versión no sabe leer: se conserva tal cual. */
  let unreadable: unknown[] = [];
  /** Los samples de lo ilegible, para no perderlos. */
  let unreadableSamples: Record<string, string> = {};
  let queue: Promise<unknown> = Promise.resolve();

  const sounds = () => store.getState().sounds;

  const toPackSound = (s: UserSound): PackSound => {
    const result: PackSound = { category: s.category, instrument: structuredClone(s.instrument), pitch: s.pitch };
    if (s.group !== undefined) result.group = s.group;
    return result;
  };

  const asPack = (list: readonly UserSound[]): SoundPack => ({
    id: USER_PACK_ID,
    name: t.name,
    version: '1',
    author: '',
    description: '',
    sounds: list.map(toPackSound),
    samples: Object.fromEntries(list.filter((s) => s.sample !== undefined).map((s) => [s.id, s.sample!])),
  });

  const set = (list: UserSound[]) => {
    store.setState({ sounds: list });
    publish(packPresets(asPack(list)).map((p): Preset => ({ ...p, own: true })));
  };

  const persist = (): Promise<boolean> => {
    const run = queue.then(async () => {
      if (!writable) return false;
      const list = sounds();
      const value: Stored = {
        version: STORED_VERSION,
        sounds: [...list.map(toPackSound), ...unreadable],
        // Solo los samples que alguien usa.
        samples: { ...unreadableSamples, ...asPack(list).samples },
      };
      try {
        await kv.set(USER_SOUNDS_KEY, value);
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
      return await Promise.race([kv.get(USER_SOUNDS_KEY), timedOut]);
    } finally {
      clearTimeout(timeout);
    }
  }

  /** Ids y nombres ya usados, sin contar `except`; los ids de lo ilegible también cuentan. */
  const taken = (except?: string) => {
    const others = sounds().filter((s) => s.id !== except);
    const ids = new Set(others.map((s) => s.id));
    for (const raw of unreadable) {
      const id = (raw as { instrument?: { id?: unknown } } | null)?.instrument?.id;
      if (typeof id === 'string') ids.add(id);
    }
    return { ids, names: new Set(others.map((s) => fold(s.instrument.name))) };
  };

  /** Valida `input` con el id `id` y lo deja como un sonido guardado. */
  function build(id: string, input: UserSoundInput, used: ReturnType<typeof taken>): SaveResult {
    const instrument: Instrument = structuredClone(input.instrument);
    instrument.id = id;
    delete instrument.sampleId;
    const samples: Record<string, string> = {};
    if (instrument.kind === 'dpcm') {
      if (input.sample === undefined) return { ok: false, error: t.needsSample, reason: 'other' };
      const bytes = base64ToBytes(input.sample);
      if (bytes === null) return { ok: false, error: t.badSample, reason: 'other' };
      if (bytes.length < 1 || bytes.length > PACK_LIMITS.sampleBytes) {
        return { ok: false, error: t.sampleSize(bytes.length, PACK_LIMITS.sampleBytes), reason: 'other' };
      }
      instrument.sampleId = id;
      samples[id] = input.sample;
    }
    const raw: PackSound = { category: input.category, instrument, pitch: input.pitch };
    if (input.group !== undefined) raw.group = input.group;
    const checked = validateSound(raw, samples, used);
    if (!checked.ok) return { ok: false, error: checked.error, reason: checked.reason };
    const { sound } = checked;
    const result: UserSound = {
      id,
      presetId: userPresetId(id),
      category: sound.category,
      instrument: sound.instrument,
      pitch: sound.pitch,
    };
    if (sound.group !== undefined) result.group = sound.group;
    if (instrument.kind === 'dpcm') result.sample = input.sample!;
    return { ok: true, sound: result, message: '' };
  }

  const samplesIn = (list: readonly UserSound[]) => list.filter((s) => s.sample !== undefined).length;

  async function save(list: UserSound[], sound: UserSound, message: string): Promise<SaveResult> {
    set(list);
    const stored = await persist();
    return { ok: true, sound, message: stored ? message : `${message} ${t.notStored}` };
  }

  return {
    store,

    /** Lee Mis sonidos. Va antes de mostrar la biblioteca. */
    async load(): Promise<'none' | 'loaded' | 'unavailable'> {
      let value: unknown;
      try {
        value = await read();
      } catch {
        writable = false;
        return 'unavailable';
      }
      if (value === undefined) return 'none';
      if (!isStored(value)) {
        // De una versión más nueva o dañado del todo: no se escribe encima.
        writable = false;
        return 'unavailable';
      }
      const loaded: UserSound[] = [];
      unreadable = [];
      unreadableSamples = {};
      const used = { ids: new Set<string>(), names: new Set<string>() };
      for (const raw of value.sounds) {
        const result = validateSound(raw, value.samples, used);
        const key = result.ok ? result.sound.instrument.sampleId : undefined;
        const data = key === undefined ? undefined : value.samples[key];
        const sampleBytes = data === undefined ? undefined : base64ToBytes(data);
        const sampleOk = key === undefined || (sampleBytes != null && sampleBytes.length >= 1 && sampleBytes.length <= PACK_LIMITS.sampleBytes);
        // Un sonido solo es de Mis sonidos si su sample (el id del sonido) se llama como él.
        if (!result.ok || !sampleOk || (key !== undefined && key !== result.sound.instrument.id) || loaded.length >= PACK_LIMITS.sounds) {
          unreadable.push(raw);
          const ref = (raw as { instrument?: { sampleId?: unknown } } | null)?.instrument?.sampleId;
          if (typeof ref === 'string' && typeof value.samples[ref] === 'string') unreadableSamples[ref] = value.samples[ref]!;
          continue;
        }
        const { sound } = result;
        used.ids.add(sound.instrument.id);
        used.names.add(fold(sound.instrument.name));
        const entry: UserSound = {
          id: sound.instrument.id,
          presetId: userPresetId(sound.instrument.id),
          category: sound.category,
          instrument: sound.instrument,
          pitch: sound.pitch,
        };
        if (sound.group !== undefined) entry.group = sound.group;
        if (key !== undefined) entry.sample = data!;
        loaded.push(entry);
      }
      set(loaded);
      return 'loaded';
    },

    get(id: string): UserSound | undefined {
      return sounds().find((s) => s.id === id);
    },

    async add(input: UserSoundInput): Promise<SaveResult> {
      const list = sounds();
      if (list.length >= PACK_LIMITS.sounds) {
        return { ok: false, error: t.full(PACK_LIMITS.sounds), reason: 'full' };
      }
      if (input.instrument.kind === 'dpcm' && samplesIn(list) >= PACK_LIMITS.samples) {
        return { ok: false, error: t.fullSamples(PACK_LIMITS.samples), reason: 'full' };
      }
      const used = taken();
      // Un nombre repetido se dice en el campo del nombre, antes de buscar un id libre.
      const name = input.instrument.name.trim();
      if (used.names.has(fold(name))) {
        const clash = validateSound({ ...input, instrument: { ...input.instrument, id: 'x' } }, {}, used);
        if (!clash.ok && clash.reason === 'name') return { ok: false, error: clash.error, reason: 'name' };
      }
      const base = slugify(name);
      let n = 1;
      while (used.ids.has(withSuffix(base, n))) n++;
      const id = withSuffix(base, n);
      const built = build(id, input, used);
      if (!built.ok) return built;
      return save([...list, built.sound], built.sound, t.added(built.sound.instrument.name));
    },

    async update(id: string, input: UserSoundInput): Promise<SaveResult> {
      const list = sounds();
      const at = list.findIndex((s) => s.id === id);
      if (at < 0) return { ok: false, error: t.notFound, reason: 'other' };
      // El tipo de sample puede cambiar: cuenta los demás.
      if (input.instrument.kind === 'dpcm' && samplesIn(list.filter((s) => s.id !== id)) >= PACK_LIMITS.samples) {
        return { ok: false, error: t.fullSamples(PACK_LIMITS.samples), reason: 'full' };
      }
      const built = build(id, input, taken(id));
      if (!built.ok) return built;
      const next = [...list];
      next[at] = built.sound;
      return save(next, built.sound, t.updated(built.sound.instrument.name));
    },

    async remove(id: string): Promise<boolean> {
      const list = sounds();
      if (!list.some((s) => s.id === id)) return false;
      set(list.filter((s) => s.id !== id));
      await persist();
      return true;
    },

    /** «X (copia)», «X (copia 2)»…, a 40 caracteres y libre en Mis sonidos y entre los incorporados. */
    copyName(name: string): string {
      const free = (candidate: string) => validateSound(
        { category: 'melodias', instrument: { id: 'x', name: candidate, kind: 'pulse', volume: { values: [0] } }, pitch: 60 },
        {},
        { ids: new Set(), names: taken().names },
      ).ok;
      const max = PACK_LIMITS.soundName;
      const base = name.trim();
      for (let n = 1; ; n++) {
        const suffix = es.patterns.copyName('', n);
        const candidate = `${base.slice(0, Math.max(1, max - suffix.length)).trimEnd()}${suffix}`;
        if (free(candidate)) return candidate;
      }
    },

    /** El paquete `.pulso8pack` con los sonidos elegidos. Pasa por `parsePack` antes de devolverse. */
    exportPack(ids: readonly string[], meta: PackMeta): ExportResult {
      const chosen = ids.map((id) => sounds().find((s) => s.id === id)).filter((s): s is UserSound => s !== undefined);
      if (chosen.length === 0) return { ok: false, error: t.exportNothing };
      const pack: SoundPack = { ...asPack(chosen), ...meta };
      const text = JSON.stringify({ format: PACK_FORMAT, formatVersion: PACK_FORMAT_VERSION, ...pack });
      const parsed = parsePack(text);
      if (!parsed.ok) return { ok: false, error: t.exportInvalid(parsed.error) };
      return { ok: true, text, fileName: safeFileName(meta.name, PACK_EXTENSION) };
    },
  };
}

export type UserSounds = ReturnType<typeof createUserSounds>;
