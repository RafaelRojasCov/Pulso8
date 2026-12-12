/**
 * Paquetes de sonidos (`.pulso8pack`): un JSON con sonidos que tienen la forma de un preset y los
 * samples DPCM que usan, en base64. Son solo datos, nunca código: se validan enteros antes de
 * instalarse, con los mismos límites que aceptan el motor y el formato `.pulso8`.
 * El formato está explicado en docs/paquetes-de-sonidos.md.
 */
import { es } from '../i18n/es';
import { base64ToBytes, contentHash } from './base64';
import { BUILT_IN_PRESETS, CATEGORIES, type Preset, type PresetCategory } from './presets';
import type { Instrument, Macro, TrackKind } from './types';

export const PACK_EXTENSION = 'pulso8pack';
export const PACK_FORMAT = 'pulso8pack';
export const PACK_FORMAT_VERSION = 1;
/** Id del paquete local de sonidos propios (Mis sonidos). Reservado: no se puede instalar. */
export const USER_PACK_ID = 'mis-sonidos';
/** Ids reservados: el de los sonidos que trae Pulso8 y el de Mis sonidos. */
const RESERVED_IDS = new Set(['pulso8', USER_PACK_ID]);

export const PACK_LIMITS = {
  /** Bytes del archivo: de sobra para 64 sonidos y 16 samples del tamaño máximo. */
  fileBytes: 512 * 1024,
  sounds: 64,
  /** Los que caben en una canción compilada (`MAX_SAMPLES` en song.rs). */
  samples: 16,
  /** Lo que el chip puede leer de un sample (`SAMPLE_CAPACITY` en dpcm.rs). */
  sampleBytes: 4081,
  /** Pasos de una secuencia (`MAX_STEPS` en macros.rs). */
  steps: 32,
  id: 48,
  packName: 60,
  author: 60,
  description: 400,
  soundName: 40,
  group: 40,
} as const;

const KINDS: readonly TrackKind[] = ['pulse', 'triangle', 'noise', 'dpcm'];
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const VERSION = /^\d{1,4}(?:\.\d{1,4}){0,3}$/;

/** Rangos de cada secuencia según el canal, en las unidades del motor. */
export const RANGES: Record<'volume' | 'arpeggio' | 'pitch' | 'timbre', Record<TrackKind, [number, number]>> = {
  // Volumen 0–15; en el triángulo, más de 0 es encendido.
  volume: { pulse: [0, 15], triangle: [0, 15], noise: [0, 15], dpcm: [0, 15] },
  // Semitonos; en ruido y DPCM, pasos del índice 0–15 del chip.
  arpeggio: { pulse: [-96, 96], triangle: [-96, 96], noise: [-15, 15], dpcm: [-15, 15] },
  // Desvío fino en 1/16 de semitono: ±128 semitonos.
  pitch: { pulse: [-2048, 2048], triangle: [-2048, 2048], noise: [-2048, 2048], dpcm: [-2048, 2048] },
  // Pulso: ciclo de 12,5, 25, 50 o 75 %. Ruido: largo o corto (metálico). Los demás no tienen.
  timbre: { pulse: [0, 3], triangle: [0, 0], noise: [0, 1], dpcm: [0, 0] },
};
/** Nota MIDI (pulso y triángulo) o índice 0–15 del chip (ruido y DPCM). */
const PITCH: Record<TrackKind, [number, number]> = { pulse: [0, 127], triangle: [0, 127], noise: [0, 15], dpcm: [0, 15] };

export interface PackSound {
  category: PresetCategory;
  group?: string;
  /** `id` es el del sonido dentro del paquete; `sampleId`, el nombre de un sample del paquete. */
  instrument: Instrument;
  pitch: number;
}

export interface SoundPack {
  id: string;
  name: string;
  version: string;
  author: string;
  description: string;
  sounds: PackSound[];
  /** Samples DPCM en base64, por nombre. */
  samples: Record<string, string>;
}

export type PackParse = { ok: true; pack: SoundPack } | { ok: false; error: string };

const E = es.packs.errors;

/** Un fallo con el mensaje ya completo, en español. */
class Invalid extends Error {
  constructor(
    message: string,
    /** `name` si el problema es el nombre del sonido (repetido o ya usado por Pulso8). */
    readonly reason: 'name' | 'other' = 'other',
  ) {
    super(message);
  }
}

type Raw = Record<string, unknown>;

/** Comprueba un trozo del paquete; los problemas salen con `where` delante. */
class Checker {
  constructor(private readonly where: (problem: string) => string) {}

  fail(problem: string, reason: 'name' | 'other' = 'other'): never {
    throw new Invalid(this.where(problem), reason);
  }

  object(value: unknown, field: string): Raw {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) this.fail(E.notObject(field));
    return value as Raw;
  }

  /** Sin campos de más (una errata no pasa callada) y con los obligatorios. */
  fields(raw: Raw, prefix: string, required: readonly string[], optional: readonly string[]): void {
    for (const key of Object.keys(raw)) {
      if (!required.includes(key) && !optional.includes(key)) this.fail(E.unknown(prefix + key));
    }
    for (const key of required) if (raw[key] === undefined) this.fail(E.missing(prefix + key));
  }

  list(value: unknown, field: string, min: number, max: number): unknown[] {
    if (!Array.isArray(value)) this.fail(E.notList(field));
    if (value.length < min || value.length > max) this.fail(E.listSize(field, min, max));
    return value;
  }

  text(value: unknown, field: string, min: number, max: number): string {
    if (typeof value !== 'string') this.fail(E.notText(field));
    const trimmed = value.trim();
    if (trimmed.length < min || trimmed.length > max) this.fail(E.textSize(field, min, max));
    return trimmed;
  }

  slug(value: unknown, field: string): string {
    if (typeof value !== 'string') this.fail(E.notText(field));
    if (value.length > PACK_LIMITS.id || !SLUG.test(value)) this.fail(E.slug(field));
    return value;
  }

  int(value: unknown, field: string, [min, max]: readonly [number, number]): number {
    if (typeof value !== 'number' || !Number.isInteger(value)) this.fail(E.notInt(field));
    if (value < min || value > max) this.fail(E.range(field, value, min, max));
    return value;
  }
}

const packChecker: Checker = new Checker(E.inPack);

function macro(check: Checker, value: unknown, field: string, range: [number, number]): Macro {
  const raw = check.object(value, field);
  check.fields(raw, `${field}.`, ['values'], ['loop', 'release']);
  const values = check
    .list(raw.values, `${field}.values`, 1, PACK_LIMITS.steps)
    .map((v, i) => check.int(v, `${field}.values[${i}]`, range));
  const bounds: [number, number] = [-1, values.length - 1];
  const loop = raw.loop === undefined ? -1 : check.int(raw.loop, `${field}.loop`, bounds);
  const release = raw.release === undefined ? -1 : check.int(raw.release, `${field}.release`, bounds);
  // Con salida, solo lo anterior a ella se sostiene (y se repite): un loop después no haría nada.
  if (loop >= 0 && release >= 0 && loop >= release) check.fail(E.loopAfterRelease(field));
  return { values, loop, release };
}

/** El nombre que se ve de un sonido, para decir cuál falla; null si aún no es válido. */
function displayName(raw: unknown): string | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const name = (raw as Raw).instrument;
  if (typeof name !== 'object' || name === null) return null;
  const text = (name as Raw).name;
  if (typeof text !== 'string') return null;
  const trimmed = text.trim();
  return trimmed.length > 0 && trimmed.length <= PACK_LIMITS.soundName ? trimmed : null;
}

const fold = (name: string) => name.toLocaleLowerCase('es');
const BUILT_IN_NAMES = new Set(BUILT_IN_PRESETS.map((p) => fold(p.instrument.name)));

/** Las reglas de un sonido; `check` dice cómo sale cada problema. No anota el id ni el nombre como usados. */
function buildSound(check: Checker, value: unknown, field: string, taken: Taken, samples: Raw): PackSound {
  const raw = check.object(value, field);
  check.fields(raw, '', ['category', 'instrument', 'pitch'], ['group']);
  if (!CATEGORIES.includes(raw.category as PresetCategory)) {
    check.fail(E.category(typeof raw.category === 'string' ? raw.category : JSON.stringify(raw.category)));
  }
  const category = raw.category as PresetCategory;

  const inst = check.object(raw.instrument, 'instrument');
  check.fields(inst, 'instrument.', ['id', 'name', 'kind', 'volume'], ['arpeggio', 'pitch', 'timbre', 'sampleId']);
  const id = check.slug(inst.id, 'instrument.id');
  const name = check.text(inst.name, 'instrument.name', 1, PACK_LIMITS.soundName);
  if (!KINDS.includes(inst.kind as TrackKind)) {
    check.fail(E.kind(typeof inst.kind === 'string' ? inst.kind : JSON.stringify(inst.kind)));
  }
  const kind = inst.kind as TrackKind;
  const sequence = (key: keyof typeof RANGES) =>
    inst[key] === undefined ? { values: [0], loop: -1, release: -1 } : macro(check, inst[key], `instrument.${key}`, RANGES[key][kind]);
  const instrument: Instrument = {
    id,
    name,
    kind,
    volume: macro(check, inst.volume, 'instrument.volume', RANGES.volume[kind]),
    arpeggio: sequence('arpeggio'),
    pitch: sequence('pitch'),
    timbre: sequence('timbre'),
  };
  if (kind === 'dpcm') {
    if (inst.sampleId === undefined) check.fail(E.needsSample);
    const sampleId = check.slug(inst.sampleId, 'instrument.sampleId');
    if (!Object.hasOwn(samples, sampleId)) check.fail(E.unknownSample(sampleId));
    instrument.sampleId = sampleId;
  } else if (inst.sampleId !== undefined) {
    check.fail(E.noSample);
  }
  const pitch = check.int(raw.pitch, 'pitch', PITCH[kind]);

  if (taken.ids.has(id)) check.fail(E.duplicateId(id));
  if (taken.names.has(fold(name))) check.fail(E.duplicateName(name), 'name');
  if (BUILT_IN_NAMES.has(fold(name))) check.fail(E.builtInName(name), 'name');

  const result: PackSound = { category, instrument, pitch };
  if (raw.group !== undefined) result.group = check.text(raw.group, 'group', 1, PACK_LIMITS.group);
  return result;
}

function sound(value: unknown, index: number, seen: { ids: Set<string>; names: Set<string> }, samples: Raw): PackSound {
  const check = new Checker((problem) => E.inSound(index + 1, displayName(value), problem));
  const result = buildSound(check, value, `sounds[${index}]`, seen, samples);
  seen.ids.add(result.instrument.id);
  seen.names.add(fold(result.instrument.name));
  return result;
}

/** Lo que ya está usado: ids y nombres (nombres plegados con `toLocaleLowerCase('es')`). */
export interface Taken {
  ids: ReadonlySet<string>;
  names: ReadonlySet<string>;
}

export type SoundCheck = { ok: true; sound: PackSound } | { ok: false; error: string; reason: 'name' | 'other' };

/**
 * Valida un sonido suelto con las mismas reglas que los de un paquete. `samples` son los del
 * paquete (por nombre); `taken`, lo que ya está usado. No anota nada en `taken`.
 */
export function validateSound(value: unknown, samples: Record<string, string>, taken: Taken): SoundCheck {
  const check = new Checker((problem) => E.soundProblem(displayName(value), problem));
  try {
    return { ok: true, sound: buildSound(check, value, 'sound', taken, samples) };
  } catch (error) {
    if (error instanceof Invalid) return { ok: false, error: error.message, reason: error.reason };
    throw error;
  }
}

/** Un texto hecho id de paquete o de sonido: minúsculas sin tildes, con guiones; `sonido` si queda vacío. */
export function slugify(text: string): string {
  const slug = text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, PACK_LIMITS.id)
    .replace(/-+$/g, '');
  return slug === '' ? 'sonido' : slug;
}

function samplesOf(value: unknown): Record<string, string> {
  if (value === undefined) return {};
  const raw = packChecker.object(value, 'samples');
  const keys = Object.keys(raw);
  if (keys.length > PACK_LIMITS.samples) packChecker.fail(E.tooManySamples(PACK_LIMITS.samples));
  const result: Record<string, string> = {};
  for (const key of keys) {
    packChecker.slug(key, `samples.${key}`);
    const check: Checker = new Checker((problem) => E.inSample(key, problem));
    const text = raw[key];
    if (typeof text !== 'string') check.fail(E.notText(`samples.${key}`));
    const bytes = base64ToBytes(text);
    if (bytes === null) check.fail(E.base64);
    if (bytes.length < 1 || bytes.length > PACK_LIMITS.sampleBytes) {
      check.fail(E.sampleSize(bytes.length, PACK_LIMITS.sampleBytes));
    }
    result[key] = text;
  }
  return result;
}

function pack(raw: Raw): SoundPack {
  const check: Checker = packChecker;
  check.fields(
    raw,
    '',
    ['format', 'formatVersion', 'id', 'name', 'version', 'author', 'sounds'],
    ['$schema', 'description', 'samples'],
  );
  const id = check.slug(raw.id, 'id');
  if (RESERVED_IDS.has(id)) throw new Invalid(E.reservedId(id));
  const name = check.text(raw.name, 'name', 1, PACK_LIMITS.packName);
  if (typeof raw.version !== 'string' || !VERSION.test(raw.version)) check.fail(E.version('version'));
  const author = check.text(raw.author, 'author', 1, PACK_LIMITS.author);
  const description = raw.description === undefined ? '' : check.text(raw.description, 'description', 0, PACK_LIMITS.description);
  const samples = samplesOf(raw.samples);
  const seen = { ids: new Set<string>(), names: new Set<string>() };
  const sounds = check.list(raw.sounds, 'sounds', 1, PACK_LIMITS.sounds).map((item, i) => sound(item, i, seen, samples));
  const used = new Set(sounds.map((s) => s.instrument.sampleId));
  for (const key of Object.keys(samples)) {
    if (!used.has(key)) throw new Invalid(E.inSample(key, E.unusedSample));
  }
  return { id, name, version: raw.version, author, description, sounds, samples };
}

/** Lee y valida un paquete. Nunca lanza: si no es válido, dice por qué en español. */
export function parsePack(text: string): PackParse {
  const bytes = new TextEncoder().encode(text).length;
  if (bytes > PACK_LIMITS.fileBytes) {
    return { ok: false, error: E.tooBig(Math.ceil(bytes / 1024), PACK_LIMITS.fileBytes / 1024) };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: E.notJson };
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw) || (raw as Raw).format !== PACK_FORMAT) {
    return { ok: false, error: E.notPack };
  }
  const top = raw as Raw;
  try {
    if (typeof top.formatVersion === 'number' && top.formatVersion > PACK_FORMAT_VERSION) {
      return { ok: false, error: E.newer(top.formatVersion) };
    }
    packChecker.int(top.formatVersion, 'formatVersion', [PACK_FORMAT_VERSION, PACK_FORMAT_VERSION]);
    return { ok: true, pack: pack(top) };
  } catch (error) {
    if (error instanceof Invalid) return { ok: false, error: error.message };
    throw error;
  }
}

/** El paquete como archivo, con todos sus campos: lo que se guarda en el equipo. */
export function serializePack(pack: SoundPack): string {
  return JSON.stringify({ format: PACK_FORMAT, formatVersion: PACK_FORMAT_VERSION, ...pack });
}

/** Id del sample de un paquete en una canción: por paquete, nombre y contenido. */
function songSampleId(packId: string, key: string, data: string): string {
  return `pack:${packId}/${key}#${contentHash(base64ToBytes(data)!)}`;
}

/**
 * Los sonidos del paquete como presets de la biblioteca: con id propio (`pack:<paquete>/<sonido>`),
 * la marca del paquete y, si usan sample, una copia para llevarla a la canción.
 */
export function packPresets(pack: SoundPack): Preset[] {
  return pack.sounds.map((s) => {
    const instrument: Instrument = { ...structuredClone(s.instrument), id: `pack:${pack.id}/${s.instrument.id}` };
    const preset: Preset = { category: s.category, instrument, pitch: s.pitch, pack: { id: pack.id, name: pack.name } };
    if (s.group !== undefined) preset.group = s.group;
    const key = s.instrument.sampleId;
    if (key !== undefined) {
      const data = pack.samples[key]!;
      const sampleId = songSampleId(pack.id, key, data);
      instrument.sampleId = sampleId;
      preset.samples = { [sampleId]: data };
    }
    return preset;
  });
}
