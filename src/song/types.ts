export type TrackKind = 'pulse' | 'triangle' | 'noise' | 'dpcm';

export type ScaleKind =
  | 'major'
  | 'minor'
  | 'harmonicMinor'
  | 'dorian'
  | 'phrygian'
  | 'pentatonicMajor'
  | 'pentatonicMinor'
  | 'chromatic';

/** Secuencia de instrumento a 60 por segundo. -1 en `loop` o `release` = no tiene. */
export interface Macro {
  values: number[];
  loop: number;
  release: number;
}

export interface Instrument {
  id: string;
  name: string;
  kind: TrackKind;
  volume: Macro;
  arpeggio: Macro;
  pitch: Macro;
  timbre: Macro;
  sampleId?: string;
}

export interface DrumHit {
  id: string;
  name: string;
  /** Índice 0–15 del ruido o del DPCM. */
  pitch: number;
  instrument: Instrument;
}

export interface Track {
  id: string;
  name: string;
  kind: TrackKind;
  instrument: Instrument | null;
  kit: DrumHit[] | null;
  basePitch: number;
  volume: number;
  muted: boolean;
  solo: boolean;
}

export interface Note {
  id: string;
  trackId: string;
  start: number;
  length: number;
  /** En batería, la fila del kit (0..7). */
  pitch: number;
  velocity: number;
}

export interface Pattern {
  id: string;
  name: string;
  bars: number;
  notes: Note[];
  /** Instrumento propio del patrón por id de pista. */
  overrides: Record<string, Instrument>;
}

export interface Song {
  format: 'pulso8';
  version: 1;
  title: string;
  bpm: number;
  beatsPerBar: 3 | 4;
  scale: { root: number; kind: ScaleKind };
  output: 'clean' | 'tv';
  tracks: Track[];
  patterns: Pattern[];
}

export const TICKS_PER_STEP = 24;
export const TICKS_PER_BEAT = 96;

export function isDrumKind(kind: TrackKind): boolean {
  return kind === 'noise' || kind === 'dpcm';
}

/** Duración del patrón en ticks. */
export function patternTicks(pattern: Pick<Pattern, 'bars'>, beatsPerBar: number): number {
  return pattern.bars * beatsPerBar * TICKS_PER_BEAT;
}
