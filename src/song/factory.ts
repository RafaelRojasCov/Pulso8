import type { DrumHit, Instrument, Macro, Note, Pattern, Song, Track, TrackKind } from './types';

export function newId(): string {
  return crypto.randomUUID();
}

export function createMacro(values: number[] = [], loop = -1, release = -1): Macro {
  return { values, loop, release };
}

export function createInstrument(
  name: string,
  kind: TrackKind,
  parts: Partial<Pick<Instrument, 'volume' | 'arpeggio' | 'pitch' | 'timbre' | 'sampleId'>> = {},
): Instrument {
  return {
    id: newId(),
    name,
    kind,
    volume: createMacro([15]),
    arpeggio: createMacro([0]),
    pitch: createMacro([0]),
    timbre: createMacro([0]),
    ...parts,
  };
}

export function createPattern(name: string, bars: number): Pattern {
  return { id: newId(), name, bars, notes: [], overrides: {} };
}

export function createNote(
  fields: Pick<Note, 'trackId' | 'start' | 'length' | 'pitch'> & { velocity?: number },
): Note {
  return { id: newId(), velocity: 15, ...fields };
}

function hit(name: string, pitch: number, instrument: Instrument): DrumHit {
  return { id: newId(), name, pitch, instrument };
}

function track(
  name: string,
  kind: TrackKind,
  basePitch: number,
  content: { instrument: Instrument } | { kit: DrumHit[] },
): Track {
  return {
    id: newId(),
    name,
    kind,
    instrument: 'instrument' in content ? content.instrument : null,
    kit: 'kit' in content ? content.kit : null,
    basePitch,
    volume: 15,
    muted: false,
    solo: false,
  };
}

/** Canción nueva: cinco pistas fijas, un patrón de un compás y instrumentos mínimos. */
export function createSong(): Song {
  const lead = createInstrument('Pulso', 'pulse', { timbre: createMacro([2]) });
  const pad = createInstrument('Pulso suave', 'pulse', {
    volume: createMacro([10]),
    timbre: createMacro([1]),
  });
  const bass = createInstrument('Triángulo', 'triangle');
  const snare = createInstrument('Caja', 'noise', { volume: createMacro([15, 10, 6, 3, 0]) });
  const hat = createInstrument('Hi-hat', 'noise', {
    volume: createMacro([12, 5, 0]),
    timbre: createMacro([1]),
  });
  const kick = createInstrument('Bombo', 'dpcm', { sampleId: 'bombo' });
  return {
    format: 'pulso8',
    version: 1,
    title: 'Sin título',
    bpm: 120,
    beatsPerBar: 4,
    scale: { root: 0, kind: 'major' },
    output: 'clean',
    tracks: [
      track('Melodía', 'pulse', 72, { instrument: lead }),
      track('Armonía', 'pulse', 64, { instrument: pad }),
      track('Bajo', 'triangle', 36, { instrument: bass }),
      track('Ruido', 'noise', 0, { kit: [hit('Caja', 8, snare), hit('Hi-hat', 2, hat)] }),
      track('Samples', 'dpcm', 0, { kit: [hit('Bombo', 12, kick)] }),
    ],
    patterns: [createPattern('Patrón 1', 1)],
  };
}
