import { BUILT_IN_PRESETS, presetInstrument } from './presets';
import type { DrumHit, Instrument, Macro, Note, Pattern, Song, Track, TrackKind } from './types';
import { DEFAULT_VOLUME } from './types';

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
    volume: DEFAULT_VOLUME,
    muted: false,
    solo: false,
  };
}

/** Un golpe de batería con el sonido y la altura de un preset. */
function presetHit(name: string): DrumHit {
  const preset = BUILT_IN_PRESETS.find((p) => p.instrument.name === name)!;
  return hit(name, preset.pitch, presetInstrument(name));
}

/** Canción nueva: cinco pistas fijas, un patrón de un compás y los instrumentos de la biblioteca. */
export function createSong(): Song {
  return {
    format: 'pulso8',
    version: 3,
    title: 'Sin título',
    bpm: 120,
    beatsPerBar: 4,
    scale: { root: 0, kind: 'major' },
    output: 'clean',
    tracks: [
      track('Melodía', 'pulse', 72, { instrument: presetInstrument('Héroe') }),
      track('Armonía', 'pulse', 64, { instrument: presetInstrument('Arpa') }),
      track('Bajo', 'triangle', 36, { instrument: presetInstrument('Bajo redondo') }),
      track('Ruido', 'noise', 0, { kit: [presetHit('Caja de ruido'), presetHit('Hi-hat')] }),
      track('Samples', 'dpcm', 0, { kit: [presetHit('Bombo')] }),
    ],
    patterns: [createPattern('Patrón 1', 1)],
    samples: {},
  };
}
