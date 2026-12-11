/**
 * Samples de batería, sintetizados en código y codificados como DPCM del 2A03.
 *
 * El chip empieza cada sample desde su nivel actual (0 al sonar la primera vez), suma o resta 2
 * por bit, primero el bit menos significativo, y se queda en 0..126 (ver crates/engine/src/dpcm.rs).
 * Se codifican a la velocidad 15 (33 143 Hz), la más alta. Todo es determinista.
 */

const RATE_HZ = 1_789_773 / 54;
/** Bytes máximos de un sample del chip. */
const MAX_BYTES = 4081;
/** Nivel alrededor del que oscila la señal: deja sitio por arriba y por abajo. */
const CENTER = 64;
const MAX_LEVEL = 126;
/** Bits en los que el centro baja a 0 al final, para que el nivel acabe en reposo sin chasquido. */
const FADE_BITS = 1200;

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

/** Señal entre -1 y 1 en el instante `t` (segundos); cada sonido tiene su propia memoria. */
type Voice = (t: number, dt: number) => number;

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

/** Pasa la señal por el codificador del chip: cada bit sube o baja el nivel 2 unidades. */
function encode(voice: Voice, seconds: number, amplitude: number): Uint8Array {
  const bits = Math.min(MAX_BYTES * 8, Math.ceil((seconds * RATE_HZ) / 8) * 8);
  const bytes = new Uint8Array(bits / 8);
  const dt = 1 / RATE_HZ;
  const fadeStart = bits - FADE_BITS;
  let level = 0;
  for (let i = 0; i < bits; i++) {
    // El centro sube de 0 a CENTER en cuanto empieza y baja suave hasta 0 al final.
    const fade = i < fadeStart ? 1 : 0.5 + 0.5 * Math.cos((Math.PI * (i - fadeStart)) / FADE_BITS);
    const target = fade * (CENTER + amplitude * voice(i * dt, dt));
    if (level < target && level + 2 <= MAX_LEVEL) {
      level += 2;
      bytes[i >> 3]! |= 1 << (i & 7);
    } else if (level >= 2) {
      level -= 2;
    }
  }
  return bytes;
}

export function makeSamples(): Record<string, Uint8Array> {
  return {
    bombo: encode(kick(), 0.2, 54),
    caja: encode(snare(), 0.2, 50),
    tom: encode(tom(), 0.3, 52),
  };
}

/** Samples DPCM por id (el `sampleId` de un instrumento). */
export const SAMPLES: Record<string, Uint8Array> = makeSamples();
