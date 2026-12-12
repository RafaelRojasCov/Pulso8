/**
 * La opción «Sintetizar» del creador de sonidos: los golpes de Pulso8 (src/song/samples.ts) con
 * cuatro perillas, codificados en DPCM con `encodeVoice`. Con los valores de partida, cada modelo
 * da exactamente su sample de Pulso8. Todo es determinista.
 */

import { DRUM_BASES, type DrumShape } from '../song/samples';
import { encodeVoice } from './dpcm';

export type DrumModel = 'bombo' | 'caja' | 'tom' | 'palmas' | 'cencerro' | 'impacto';

export interface DrumParams {
  model: DrumModel;
  /** 0..1, de grave a agudo: una octava abajo o arriba. */
  tone: number;
  /** 0..1, caída del tono: de nada al doble. */
  punch: number;
  /** 0..1, de corta a larga: de la mitad al doble. */
  decay: number;
  /** 0..1, cuánto ruido. */
  noise: number;
}

/** El ruido de partida: a medias en los golpes que ya lo tienen y nada en los demás. */
const noiseOf = (model: DrumModel) => DRUM_BASES[model].shape.noise / 2;

const defaults = (model: DrumModel): DrumParams => ({ model, tone: 0.5, punch: 0.5, decay: 0.5, noise: noiseOf(model) });

export const DRUM_DEFAULTS: Record<DrumModel, DrumParams> = {
  bombo: defaults('bombo'),
  caja: defaults('caja'),
  tom: defaults('tom'),
  palmas: defaults('palmas'),
  cencerro: defaults('cencerro'),
  impacto: defaults('impacto'),
};

/** Una perilla dentro de 0..1; si no es un número, la de partida. */
const knob = (value: number, fallback: number) => (Number.isNaN(value) ? fallback : Math.min(1, Math.max(0, value)));

/** De una perilla a un factor entre la mitad y el doble; el medio (0,5) da justo 1. */
const octave = (value: number) => 2 ** (2 * value - 1);

export function synthDrum(params: DrumParams): Uint8Array {
  const base = DRUM_BASES[params.model];
  const start = DRUM_DEFAULTS[params.model];
  const tone = knob(params.tone, start.tone);
  const punch = knob(params.punch, start.punch);
  const decay = knob(params.decay, start.decay);
  const noise = knob(params.noise, start.noise);
  const shape: DrumShape = { pitch: octave(tone), drop: 2 * punch, length: octave(decay), noise: 2 * noise };
  return encodeVoice(base.voice(shape), base.seconds * shape.length, base.amplitude);
}
