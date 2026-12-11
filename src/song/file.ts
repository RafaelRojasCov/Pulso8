import type {
  DrumHit,
  Instrument,
  Macro,
  Note,
  Pattern,
  ScaleKind,
  Song,
  Track,
  TrackKind,
} from './types';
import { MAX_VOLUME } from './types';
import { base64ToBytes } from './base64';

const SCALE_KINDS: readonly ScaleKind[] = [
  'major',
  'minor',
  'harmonicMinor',
  'dorian',
  'phrygian',
  'pentatonicMajor',
  'pentatonicMinor',
  'chromatic',
];
const TRACK_KINDS: readonly TrackKind[] = ['pulse', 'pulse', 'triangle', 'noise', 'dpcm'];
/**
 * Versión que se escribe. Las anteriores se abren y se convierten: la 1 tenía el volumen de pista
 * de 0 a 15, y la 1 y la 2 no tenían `samples` (todos los samples eran los de Pulso8).
 */
export const VERSION = 3;
/** En la versión 1, el volumen de pista iba de 0 a 15 (siempre 15: no había con qué cambiarlo). */
const V1_MAX_VOLUME = 15;
const MAX_STEPS = 32;
/** Notas por patrón: las mismas que el motor acepta en una canción compilada (`MAX_NOTES` en song.rs). */
export const MAX_NOTES_PER_PATTERN = 8192;
export const MAX_PATTERNS = 128;
export const MAX_KIT = 8;
/** Samples propios de una canción: de sobra para los dos kits y los instrumentos de los patrones. */
export const MAX_SONG_SAMPLES = 64;
/** Lo que el chip puede leer de un sample (`SAMPLE_CAPACITY` en dpcm.rs). */
const MAX_SAMPLE_BYTES = 4081;

/** Todos los `sampleId` que usa la canción: pistas, kits e instrumentos propios de los patrones. */
export function usedSampleIds(song: Song): Set<string> {
  const ids = new Set<string>();
  const add = (instrument: Instrument | null) => {
    if (instrument?.sampleId !== undefined) ids.add(instrument.sampleId);
  };
  for (const track of song.tracks) {
    add(track.instrument);
    for (const hit of track.kit ?? []) add(hit.instrument);
  }
  for (const pattern of song.patterns) Object.values(pattern.overrides).forEach(add);
  return ids;
}

/** La canción como archivo. Solo lleva los samples que usa: los que se dejaron de usar se quedan fuera. */
export function serializeSong(song: Song): string {
  const used = usedSampleIds(song);
  const samples = Object.fromEntries(Object.entries(song.samples ?? {}).filter(([id]) => used.has(id)));
  return JSON.stringify({ ...song, samples });
}

export type ParseResult = { ok: true; song: Song } | { ok: false; reason: 'damaged' | 'newer' };

class Damaged extends Error {}

function fail(): never {
  throw new Damaged();
}

type Raw = Record<string, unknown>;

function record(value: unknown): Raw {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) fail();
  return value as Raw;
}

function list(value: unknown, min: number, max: number): unknown[] {
  if (!Array.isArray(value) || value.length < min || value.length > max) fail();
  return value;
}

function text(value: unknown): string {
  if (typeof value !== 'string') fail();
  return value;
}

function bool(value: unknown): boolean {
  if (typeof value !== 'boolean') fail();
  return value;
}

function int(value: unknown, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) fail();
  return value;
}

function uniqueId(value: unknown, seen: Set<string>): string {
  const id = text(value);
  if (id === '' || seen.has(id)) fail();
  seen.add(id);
  return id;
}

function macro(value: unknown): Macro {
  const raw = record(value);
  const values = list(raw.values, 0, MAX_STEPS).map((v) => int(v, -1_000_000, 1_000_000));
  const loop = int(raw.loop, -1, values.length - 1);
  const release = int(raw.release, -1, values.length - 1);
  return { values, loop, release };
}

function instrument(value: unknown, kind: TrackKind): Instrument {
  const raw = record(value);
  if (raw.kind !== kind) fail();
  const result: Instrument = {
    id: text(raw.id),
    name: text(raw.name),
    kind,
    volume: macro(raw.volume),
    arpeggio: macro(raw.arpeggio),
    pitch: macro(raw.pitch),
    timbre: macro(raw.timbre),
  };
  if (raw.sampleId !== undefined) result.sampleId = text(raw.sampleId);
  return result;
}

function kit(value: unknown, kind: TrackKind): DrumHit[] {
  const ids = new Set<string>();
  return list(value, 1, MAX_KIT).map((item) => {
    const raw = record(item);
    return {
      id: uniqueId(raw.id, ids),
      name: text(raw.name),
      pitch: int(raw.pitch, 0, 15),
      instrument: instrument(raw.instrument, kind),
    };
  });
}

/** Volumen de pista en %; el de la versión 1 se pasa a su proporción, y 15 da 100 %. */
function volume(value: unknown, version: number): number {
  if (version === 1) return Math.round((int(value, 0, V1_MAX_VOLUME) * MAX_VOLUME) / V1_MAX_VOLUME);
  return int(value, 0, MAX_VOLUME);
}

function tracks(value: unknown, version: number): Track[] {
  const ids = new Set<string>();
  return list(value, TRACK_KINDS.length, TRACK_KINDS.length).map((item, index) => {
    const raw = record(item);
    const kind = TRACK_KINDS[index]!;
    if (raw.kind !== kind) fail();
    const drum = kind === 'noise' || kind === 'dpcm';
    if (drum ? raw.instrument != null || raw.kit == null : raw.kit != null || raw.instrument == null) {
      fail();
    }
    return {
      id: uniqueId(raw.id, ids),
      name: text(raw.name),
      kind,
      instrument: drum ? null : instrument(raw.instrument, kind),
      kit: drum ? kit(raw.kit, kind) : null,
      basePitch: int(raw.basePitch, 0, 127),
      volume: volume(raw.volume, version),
      muted: bool(raw.muted),
      solo: bool(raw.solo),
    };
  });
}

function patterns(value: unknown, song: Track[]): Pattern[] {
  const ids = new Set<string>();
  const kinds = new Map(song.map((t) => [t.id, t.kind]));
  return list(value, 1, MAX_PATTERNS).map((item) => {
    const raw = record(item);
    const noteIds = new Set<string>();
    const notes: Note[] = list(raw.notes, 0, MAX_NOTES_PER_PATTERN).map((n) => {
      const note = record(n);
      const trackId = text(note.trackId);
      if (!kinds.has(trackId)) fail();
      return {
        id: uniqueId(note.id, noteIds),
        trackId,
        start: int(note.start, 0, Number.MAX_SAFE_INTEGER),
        length: int(note.length, 1, Number.MAX_SAFE_INTEGER),
        pitch: int(note.pitch, 0, 127),
        velocity: int(note.velocity, 0, 15),
      };
    });
    const overrides = Object.entries(record(raw.overrides)).map(([trackId, inst]) => {
      const kind = kinds.get(trackId);
      if (kind === undefined) fail();
      return [trackId, instrument(inst, kind)] as const;
    });
    return {
      id: uniqueId(raw.id, ids),
      name: text(raw.name),
      bars: int(raw.bars, 1, 16),
      notes,
      overrides: Object.fromEntries(overrides),
    };
  });
}

function samples(value: unknown): Record<string, string> {
  const entries = Object.entries(record(value));
  if (entries.length > MAX_SONG_SAMPLES) fail();
  return Object.fromEntries(
    entries.map(([id, data]) => {
      const bytes = base64ToBytes(text(data));
      if (id === '' || bytes === null || bytes.length < 1 || bytes.length > MAX_SAMPLE_BYTES) fail();
      return [id, data as string];
    }),
  );
}

function song(raw: Raw, version: number): Song {
  const scale = record(raw.scale);
  if (!SCALE_KINDS.includes(scale.kind as ScaleKind)) fail();
  if (raw.output !== 'clean' && raw.output !== 'tv') fail();
  if (raw.beatsPerBar !== 3 && raw.beatsPerBar !== 4) fail();
  if (typeof raw.bpm !== 'number' || !(raw.bpm >= 60 && raw.bpm <= 240)) fail();
  const parsedTracks = tracks(raw.tracks, version);
  return {
    format: 'pulso8',
    version: VERSION,
    title: text(raw.title),
    bpm: raw.bpm,
    beatsPerBar: raw.beatsPerBar,
    scale: { root: int(scale.root, 0, 11), kind: scale.kind as ScaleKind },
    output: raw.output,
    tracks: parsedTracks,
    patterns: patterns(raw.patterns, parsedTracks),
    // La versión 1 no tenía samples propios: todos eran los de Pulso8.
    samples: version < 3 ? {} : samples(raw.samples),
  };
}

/** Nunca lanza: cualquier texto que no sea una canción válida da `damaged` (o `newer`). */
export function parseSong(source: string): ParseResult {
  try {
    const raw: unknown = JSON.parse(source);
    const top = record(raw);
    if (top.format !== 'pulso8') return { ok: false, reason: 'damaged' };
    if (typeof top.version === 'number' && top.version > VERSION) return { ok: false, reason: 'newer' };
    if (top.version !== 1 && top.version !== 2 && top.version !== VERSION) return { ok: false, reason: 'damaged' };
    return { ok: true, song: song(top, top.version) };
  } catch {
    return { ok: false, reason: 'damaged' };
  }
}
