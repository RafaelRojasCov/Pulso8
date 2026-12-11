import type { DrumHit, Instrument, Macro, Note, Song, TrackKind } from './types';
import { SAMPLES } from './samples';
import { isDrumKind, patternTicks } from './types';

const MAGIC = 0x50554c38;
/** 2: la segunda palabra de cada pista es su volumen en % (`VERSION` en song.rs). */
const VERSION = 2;
const HEADER_WORDS = 16;
const SEQUENCE_STEPS = 32;
const KIND_CODE: Record<TrackKind, number> = { pulse: 0, triangle: 1, noise: 2, dpcm: 3 };

export interface Compiled {
  words: Int32Array;
  auditionIndex: number;
  /** Índice del instrumento que usa cada pista; -1 en las de batería. */
  trackInstrument: number[];
  /** Por pista, el índice del instrumento de cada golpe de su kit. */
  kitInstrument: number[][];
  noteCount: number;
}

interface CompiledNote {
  track: number;
  start: number;
  length: number;
  pitch: number;
  velocity: number;
  instrument: number;
}

function macroWords(macro: Macro): number[] {
  const values = macro.values.slice(0, SEQUENCE_STEPS);
  const padded = values.concat(new Array<number>(SEQUENCE_STEPS - values.length).fill(0));
  return [values.length, macro.loop, macro.release, ...padded];
}

function instrumentWords(instrument: Instrument, sample: number): number[] {
  return [
    ...macroWords(instrument.volume),
    ...macroWords(instrument.arpeggio),
    ...macroWords(instrument.pitch),
    ...macroWords(instrument.timbre),
    sample,
    0,
    0,
    0,
  ];
}

/** Bytes de un sample: su largo y luego 4 por palabra, el primero en la parte baja. */
function sampleWords(bytes: Uint8Array): number[] {
  const words: number[] = [bytes.length];
  for (let i = 0; i < bytes.length; i += 4) {
    words.push(
      (bytes[i]! | ((bytes[i + 1] ?? 0) << 8) | ((bytes[i + 2] ?? 0) << 16) | ((bytes[i + 3] ?? 0) << 24)) | 0,
    );
  }
  return words;
}

/** De varias notas con el mismo inicio, la que suena: la más aguda; en batería, la fila más alta del kit (la menor). */
export function resolveSimultaneous(notes: Note[], drum: boolean): Note[] {
  const winners = new Map<number, Note>();
  for (const note of notes) {
    const current = winners.get(note.start);
    if (!current || (drum ? note.pitch < current.pitch : note.pitch > current.pitch)) {
      winners.set(note.start, note);
    }
  }
  return [...winners.values()].sort((a, b) => a.start - b.start);
}

export function compilePattern(
  song: Song,
  patternId: string,
  opts: { audition?: Instrument; loop?: boolean } = {},
): Compiled {
  const pattern = song.patterns.find((p) => p.id === patternId);
  if (!pattern) throw new Error(`Patrón inexistente: ${patternId}`);
  const ticks = patternTicks(pattern, song.beatsPerBar);
  const anySolo = song.tracks.some((t) => t.solo);

  // Instrumentos: los de las pistas (cada kit en orden), luego los del patrón, al final la audición.
  const instruments: Instrument[] = [];
  const trackInstrument: number[] = song.tracks.map(() => -1);
  const kitInstrument: number[][] = song.tracks.map(() => []);
  song.tracks.forEach((track, t) => {
    if (track.kit) {
      for (const hit of track.kit) {
        kitInstrument[t]!.push(instruments.length);
        instruments.push(hit.instrument);
      }
    } else if (track.instrument) {
      trackInstrument[t] = instruments.length;
      instruments.push(track.instrument);
    }
  });
  song.tracks.forEach((track, t) => {
    const override = pattern.overrides[track.id];
    if (override && !isDrumKind(track.kind) && trackInstrument[t]! >= 0) {
      trackInstrument[t] = instruments.length;
      instruments.push(override);
    }
  });
  let auditionIndex = -1;
  if (opts.audition) {
    auditionIndex = instruments.length;
    instruments.push(opts.audition);
  }

  const notes: CompiledNote[] = [];
  let noteCount = 0;
  song.tracks.forEach((track, t) => {
    const drum = isDrumKind(track.kind);
    const silent = track.muted || (anySolo && !track.solo);
    const kit: DrumHit[] = track.kit ?? [];
    const inside = pattern.notes.filter(
      (n) =>
        n.trackId === track.id &&
        n.start >= 0 &&
        n.start < ticks &&
        (!drum || kit[n.pitch] !== undefined),
    );
    const resolved = resolveSimultaneous(inside, drum);
    resolved.forEach((note, i) => {
      const end = Math.min(resolved[i + 1]?.start ?? ticks, ticks, note.start + note.length);
      const length = end - note.start;
      if (length < 1) return;
      notes.push({
        track: t,
        start: note.start,
        length,
        pitch: drum ? kit[note.pitch]!.pitch : note.pitch,
        velocity: note.velocity,
        instrument: drum ? kitInstrument[t]![note.pitch]! : trackInstrument[t]!,
      });
      if (!silent && track.volume > 0 && note.velocity > 0) noteCount++;
    });
  });
  notes.sort((a, b) => a.start - b.start || a.track - b.track);

  // Solo viajan los samples que algún instrumento usa; un id desconocido queda sin sample (-1).
  const sampleIds: string[] = [];
  const sampleIndex = (instrument: Instrument): number => {
    const id = instrument.sampleId;
    if (id === undefined || !Object.hasOwn(SAMPLES, id)) return -1;
    if (!sampleIds.includes(id)) sampleIds.push(id);
    return sampleIds.indexOf(id);
  };
  const instrumentBlock = instruments.flatMap((instrument) =>
    instrumentWords(instrument, sampleIndex(instrument)),
  );

  const words: number[] = new Array<number>(HEADER_WORDS).fill(0);
  words[0] = MAGIC;
  words[1] = VERSION;
  words[2] = Math.round(song.bpm * 100);
  words[3] = 0;
  words[4] = ticks;
  words[5] = song.tracks.length;
  words[6] = instruments.length;
  words[7] = notes.length;
  words[8] = sampleIds.length;
  words[9] = (song.output === 'tv' ? 1 : 0) | ((opts.loop ?? true) ? 2 : 0);
  for (const track of song.tracks) {
    const silent = track.muted || (anySolo && !track.solo);
    words.push(KIND_CODE[track.kind], track.volume, silent ? 1 : 0, 0);
  }
  words.push(...instrumentBlock);
  for (const n of notes) {
    words.push(n.track, n.start, n.length, n.pitch, n.velocity, n.instrument);
  }
  for (const id of sampleIds) words.push(...sampleWords(SAMPLES[id]!));
  return {
    words: Int32Array.from(words),
    auditionIndex,
    trackInstrument,
    kitInstrument,
    noteCount,
  };
}
