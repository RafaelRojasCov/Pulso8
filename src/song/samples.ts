/**
 * Samples de batería, sintetizados en código y codificados como DPCM del 2A03 con `encodeVoice`
 * (src/sound/dpcm.ts), a la velocidad 15. Todo es determinista: los bytes no deben cambiar nunca
 * (samples.test.ts guarda su huella).
 */

import { type Voice, encodeVoice } from '../sound/dpcm';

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

function kick(): Voice {
  let phase = 0;
  return (t, dt) => {
    // El tono cae de 130 a 48 Hz: el golpe del bombo.
    phase += 2 * Math.PI * (48 + 82 * Math.exp(-t / 0.035)) * dt;
    return Math.sin(phase) * Math.exp(-t / 0.085) * Math.min(1, t / 0.0015);
  };
}

function snare(): Voice {
  const noise = noiseSource(0x5eed);
  let phase = 0;
  let smooth = 0;
  return (t, dt) => {
    phase += 2 * Math.PI * (210 - 40 * Math.min(1, t / 0.05)) * dt;
    smooth += 0.6 * (noise() - smooth);
    return (0.75 * smooth * Math.exp(-t / 0.05) + 0.45 * Math.sin(phase) * Math.exp(-t / 0.03)) * Math.min(1, t / 0.0008);
  };
}

function tom(): Voice {
  let phase = 0;
  return (t, dt) => {
    phase += 2 * Math.PI * (92 + 70 * Math.exp(-t / 0.06)) * dt;
    return (Math.sin(phase) + 0.25 * Math.sin(2.1 * phase)) * 0.8 * Math.exp(-t / 0.13) * Math.min(1, t / 0.001);
  };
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
function cowbell(): Voice {
  let a = 0;
  let b = 0;
  return (t, dt) => {
    a += 540 * dt;
    b += 800 * dt;
    const square = (x: number) => (x % 1 < 0.5 ? 1 : -1);
    const body = 0.5 * square(a) + 0.5 * square(b);
    return body * (0.6 * decay(t, 0.012, 0.0003) + 0.4 * decay(t, 0.1, 0.0003));
  };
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

/** Palmas: tres golpes de ruido de banda media, pegados, y una cola de sala. */
function claps(): Voice {
  const hiss = noiseSource(0xc1a9);
  let slow = 0;
  let fast = 0;
  return (t) => {
    const n = hiss();
    slow += 0.18 * (n - slow);
    fast += 0.6 * (n - fast);
    const band = fast - slow;
    const burst = [0, 0.011, 0.022].reduce((sum, at) => sum + (t >= at ? decay(t - at, 0.0045, 0.0003) : 0), 0);
    return 2.2 * band * (burst + 0.45 * decay(t, 0.05, 0.0003) * (t > 0.022 ? 1 : 0));
  };
}

/** Impacto de juego: un golpe grave que cae y un estallido de ruido por encima. */
function impact(): Voice {
  const crack = lowpassed(noiseSource(0x1a2b), 0.55);
  let phase = 0;
  return (t, dt) => {
    phase += 2 * Math.PI * (45 + 190 * Math.exp(-t / 0.05)) * dt;
    return 0.7 * Math.sin(phase) * decay(t, 0.11, 0.0008) + 0.7 * crack() * decay(t, 0.045, 0.0003);
  };
}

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
