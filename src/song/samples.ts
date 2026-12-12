/**
 * Samples de batería, sintetizados en código y codificados como DPCM del 2A03 con `encodeVoice`
 * (src/sound/dpcm.ts), a la velocidad 15. Todo es determinista: los bytes no deben cambiar nunca
 * (samples.test.ts guarda su huella).
 *
 * Seis de los generadores aceptan una forma (`DrumShape`) para la opción «Sintetizar» del creador
 * de sonidos (src/sound/drumSynth.ts). Sin forma, o con la de partida, dan el sample de siempre.
 */

import { type Voice, encodeVoice } from '../sound/dpcm';

/**
 * Cómo se deforma un golpe. Son factores: con 1 (y `noise` en su valor de partida) el golpe es el
 * de Pulso8, y las cuentas dan exactamente los mismos números.
 */
export interface DrumShape {
  /** Multiplica las frecuencias: más, más agudo. */
  pitch: number;
  /** Multiplica cuánto cae el tono (o cuánto pesa el golpe inicial) al empezar. */
  drop: number;
  /** Multiplica las caídas de volumen. */
  length: number;
  /**
   * Multiplica el ruido propio del golpe (caja, palmas, impacto; de partida 1). En los que no
   * tienen (bombo, tom, cencerro; de partida 0), es cuánto chasquido de ruido se les añade.
   */
  noise: number;
}

const TONAL: DrumShape = { pitch: 1, drop: 1, length: 1, noise: 0 };
const NOISY: DrumShape = { pitch: 1, drop: 1, length: 1, noise: 1 };

/** Ruido determinista (xorshift32) entre -1 y 1. */
function noiseSource(seed: number): () => number {
  let state = seed >>> 0 || 1;
  return () => {
    state ^= state << 13;
    state >>>= 0;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    return state / 0x7fffffff - 1;
  };
}

/**
 * Un chasquido de ruido al golpear, para los golpes que no tienen ruido propio. Con `amount` 0 no
 * hace nada: devuelve la señal tal cual, sin una sola cuenta de más.
 */
function withClick(voice: Voice, amount: number, seed: number): Voice {
  if (amount <= 0) return voice;
  const click = lowpassed(noiseSource(seed), 0.8);
  return (t, dt) => voice(t, dt) + 0.3 * amount * click() * decay(t, 0.004, 0.0002);
}

function kick(shape: DrumShape = TONAL): Voice {
  const { pitch, drop, length } = shape;
  let phase = 0;
  const voice: Voice = (t, dt) => {
    // El tono cae de 130 a 48 Hz: el golpe del bombo.
    phase += 2 * Math.PI * (48 * pitch + 82 * pitch * drop * Math.exp(-t / 0.035)) * dt;
    return Math.sin(phase) * Math.exp(-t / (0.085 * length)) * Math.min(1, t / 0.0015);
  };
  return withClick(voice, shape.noise, 0xb011);
}

function snare(shape: DrumShape = NOISY): Voice {
  const { pitch, drop, length, noise: hiss } = shape;
  const noise = noiseSource(0x5eed);
  // Más agudo, ruido más brillante.
  const bright = Math.min(1, 0.6 * pitch);
  let phase = 0;
  let smooth = 0;
  return (t, dt) => {
    phase += 2 * Math.PI * (210 * pitch - 40 * pitch * drop * Math.min(1, t / 0.05)) * dt;
    smooth += bright * (noise() - smooth);
    return (
      (0.75 * hiss * smooth * Math.exp(-t / (0.05 * length)) + 0.45 * Math.sin(phase) * Math.exp(-t / (0.03 * length))) *
      Math.min(1, t / 0.0008)
    );
  };
}

function tom(shape: DrumShape = TONAL): Voice {
  const { pitch, drop, length } = shape;
  let phase = 0;
  const voice: Voice = (t, dt) => {
    phase += 2 * Math.PI * (92 * pitch + 70 * pitch * drop * Math.exp(-t / 0.06)) * dt;
    return (Math.sin(phase) + 0.25 * Math.sin(2.1 * phase)) * 0.8 * Math.exp(-t / (0.13 * length)) * Math.min(1, t / 0.001);
  };
  return withClick(voice, shape.noise, 0x7011);
}

/** Ruido con un solo polo: `k` cerca de 1 deja pasar casi todo (agudo), cerca de 0 solo lo grave. */
function lowpassed(noise: () => number, k: number): () => number {
  let state = 0;
  return () => (state += k * (noise() - state));
}

/** Envolvente que baja por una exponencial, con una subida corta para no empezar con un chasquido. */
const decay = (t: number, tau: number, attack = 0.0008) => Math.exp(-t / tau) * Math.min(1, t / attack);

// Los bombos y los toms nuevos van de más grave a más agudo, sin pisar al bombo y al tom de siempre.

/** Bombo hondo y largo, de los de baile: cae de 95 a 36 Hz y se queda sonando. */
function kickDeep(): Voice {
  let phase = 0;
  return (t, dt) => {
    phase += 2 * Math.PI * (36 + 59 * Math.exp(-t / 0.05)) * dt;
    return Math.sin(phase) * decay(t, 0.17, 0.002);
  };
}

/** Bombo seco y corto, con un clic de ruido al principio: se oye aunque el altavoz sea pequeño. */
function kickTight(): Voice {
  const click = lowpassed(noiseSource(0xb0b0), 0.9);
  let phase = 0;
  return (t, dt) => {
    phase += 2 * Math.PI * (62 + 120 * Math.exp(-t / 0.018)) * dt;
    return 0.85 * Math.sin(phase) * decay(t, 0.05, 0.0006) + 0.5 * click() * decay(t, 0.003, 0.0002);
  };
}

/** Un tom que cae de `from` a `to` Hz, con un poco de armónico para que no suene a seno puro. */
function tomAt(from: number, to: number, tau: number, pitchTau: number): Voice {
  let phase = 0;
  return (t, dt) => {
    phase += 2 * Math.PI * (to + (from - to) * Math.exp(-t / pitchTau)) * dt;
    return 0.8 * (Math.sin(phase) + 0.2 * Math.sin(2.3 * phase)) * decay(t, tau, 0.001);
  };
}

/** Cencerro: dos ondas cuadradas (540 y 800 Hz) con un golpe seco y una cola corta. */
function cowbell(shape: DrumShape = TONAL): Voice {
  const { pitch, drop, length } = shape;
  let a = 0;
  let b = 0;
  const voice: Voice = (t, dt) => {
    a += 540 * pitch * dt;
    b += 800 * pitch * dt;
    const square = (x: number) => (x % 1 < 0.5 ? 1 : -1);
    const body = 0.5 * square(a) + 0.5 * square(b);
    return body * (0.6 * drop * decay(t, 0.012, 0.0003) + 0.4 * decay(t, 0.1 * length, 0.0003));
  };
  return withClick(voice, shape.noise, 0xce11);
}

/** Timbal de orquesta: grave, con parciales que no son múltiplos exactos y una caída larga. */
function timpani(): Voice {
  let phase = 0;
  return (t, dt) => {
    phase += 2 * Math.PI * (88 + 10 * Math.exp(-t / 0.08)) * dt;
    const modes = [1, 1.504, 1.99, 2.44];
    const weights = [1, 0.5, 0.3, 0.15];
    let sum = 0;
    modes.forEach((m, i) => (sum += weights[i]! * Math.sin(m * phase) * Math.exp(-t / (0.4 - 0.07 * i))));
    return 0.6 * sum * Math.min(1, t / 0.002);
  };
}

/**
 * Palmas: tres golpes de ruido de banda media, pegados, y una cola de sala. Aquí `drop` es cuánto
 * pesan los golpes y `noise`, cuánto la cola.
 */
function claps(shape: DrumShape = NOISY): Voice {
  const { pitch, drop, length, noise } = shape;
  const hiss = noiseSource(0xc1a9);
  // La banda sube y baja con el tono.
  const low = Math.min(1, 0.18 * pitch);
  const high = Math.min(1, 0.6 * pitch);
  let slow = 0;
  let fast = 0;
  return (t) => {
    const n = hiss();
    slow += low * (n - slow);
    fast += high * (n - fast);
    const band = fast - slow;
    const burst = [0, 0.011, 0.022].reduce((sum, at) => sum + (t >= at ? decay(t - at, 0.0045, 0.0003) : 0), 0);
    return 2.2 * band * (burst * drop + 0.45 * noise * decay(t, 0.05 * length, 0.0003) * (t > 0.022 ? 1 : 0));
  };
}

/** Impacto de juego: un golpe grave que cae y un estallido de ruido por encima. */
function impact(shape: DrumShape = NOISY): Voice {
  const { pitch, drop, length, noise } = shape;
  const crack = lowpassed(noiseSource(0x1a2b), 0.55);
  let phase = 0;
  return (t, dt) => {
    phase += 2 * Math.PI * (45 * pitch + 190 * pitch * drop * Math.exp(-t / 0.05)) * dt;
    return 0.7 * Math.sin(phase) * decay(t, 0.11 * length, 0.0008) + 0.7 * noise * crack() * decay(t, 0.045 * length, 0.0003);
  };
}

/** Lo que hace falta para sintetizar cada golpe: su generador, cuánto dura y con qué amplitud se codifica. */
export interface DrumBase {
  voice: (shape?: DrumShape) => Voice;
  /** La forma con la que da el sample de Pulso8. */
  shape: DrumShape;
  seconds: number;
  amplitude: number;
}

/** Los golpes que el creador de sonidos puede sintetizar con perillas. */
export const DRUM_BASES = {
  bombo: { voice: kick, shape: TONAL, seconds: 0.2, amplitude: 54 },
  caja: { voice: snare, shape: NOISY, seconds: 0.2, amplitude: 50 },
  tom: { voice: tom, shape: TONAL, seconds: 0.3, amplitude: 52 },
  palmas: { voice: claps, shape: NOISY, seconds: 0.28, amplitude: 48 },
  cencerro: { voice: cowbell, shape: TONAL, seconds: 0.3, amplitude: 44 },
  impacto: { voice: impact, shape: NOISY, seconds: 0.4, amplitude: 50 },
} satisfies Record<string, DrumBase>;

export function makeSamples(): Record<string, Uint8Array> {
  return {
    bombo: encodeVoice(kick(), 0.2, 54),
    caja: encodeVoice(snare(), 0.2, 50),
    tom: encodeVoice(tom(), 0.3, 52),
    // Los que se añadieron después. Cada uno con su amplitud: el ruido pide menos para no recortar.
    'bombo-profundo': encodeVoice(kickDeep(), 0.5, 54),
    'bombo-seco': encodeVoice(kickTight(), 0.16, 52),
    'tom-grave': encodeVoice(tomAt(112, 66, 0.2, 0.07), 0.45, 52),
    'tom-medio': encodeVoice(tomAt(250, 150, 0.14, 0.04), 0.35, 52),
    'tom-agudo': encodeVoice(tomAt(420, 270, 0.1, 0.03), 0.28, 52),
    cencerro: encodeVoice(cowbell(), 0.3, 44),
    timpani: encodeVoice(timpani(), 0.97, 52),
    palmas: encodeVoice(claps(), 0.28, 48),
    impacto: encodeVoice(impact(), 0.4, 50),
  };
}

/** Samples DPCM por id (el `sampleId` de un instrumento). */
export const SAMPLES: Record<string, Uint8Array> = makeSamples();
