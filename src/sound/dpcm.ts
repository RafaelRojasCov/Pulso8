/**
 * Codificador y decodificador del DPCM del 2A03.
 *
 * El chip empieza cada sample desde su nivel actual (0 al sonar la primera vez), suma o resta 2
 * por bit, primero el bit menos significativo, y se queda en 0..127 (ver crates/engine/src/dpcm.rs).
 * Pulso8 codifica siempre a la velocidad 15 (33 143 Hz), la más alta. Todo es determinista.
 */

/** Bits por segundo a la velocidad 15: el reloj del chip entre 54 ciclos por bit. */
export const DPCM_RATE_HZ = 1_789_773 / 54;
/** Bytes máximos de un sample del chip. */
export const DPCM_MAX_BYTES = 4081;

/** Nivel alrededor del que oscila la señal: deja sitio por arriba y por abajo. */
const CENTER = 64;
const MAX_LEVEL = 126;
/** Bits en los que el centro baja a 0 al final, para que el nivel acabe en reposo sin chasquido. */
const FADE_BITS = 1200;
/** Cuánto se aleja del centro una señal de ±1 al codificar audio: de 2 a 126. */
const PCM_AMPLITUDE = 62;

/** Señal entre -1 y 1 en el instante `t` (segundos); cada sonido tiene su propia memoria. */
export type Voice = (t: number, dt: number) => number;

/** Bits que ocupan `seconds` a la velocidad 15, en bytes enteros y sin pasar del máximo. */
function bitsFor(seconds: number): number {
  return Math.min(DPCM_MAX_BYTES * 8, Math.ceil((seconds * DPCM_RATE_HZ) / 8) * 8);
}

/**
 * Pasa una señal por el codificador del chip: en cada bit, sube o baja el nivel 2 unidades para
 * seguir a `CENTER + amplitude · signal(i)`. Al final el centro baja a 0, y el nivel con él.
 */
function deltaEncode(bits: number, amplitude: number, signal: (i: number) => number): Uint8Array {
  const bytes = new Uint8Array(bits / 8);
  const fadeStart = bits - FADE_BITS;
  let level = 0;
  for (let i = 0; i < bits; i++) {
    // El centro sube de 0 a CENTER en cuanto empieza y baja suave hasta 0 al final.
    const fade = i < fadeStart ? 1 : 0.5 + 0.5 * Math.cos((Math.PI * (i - fadeStart)) / FADE_BITS);
    const target = fade * (CENTER + amplitude * signal(i));
    if (level < target && level + 2 <= MAX_LEVEL) {
      level += 2;
      bytes[i >> 3]! |= 1 << (i & 7);
    } else if (level >= 2) {
      level -= 2;
    }
  }
  return bytes;
}

/** Pasa una voz sintetizada por el codificador del chip. Es el de los samples de Pulso8. */
export function encodeVoice(voice: Voice, seconds: number, amplitude: number): Uint8Array {
  const dt = 1 / DPCM_RATE_HZ;
  return deltaEncode(bitsFor(seconds), amplitude, (i) => voice(i * dt, dt));
}

/**
 * PCM mono (-1..1) a `rate` Hz → DPCM a la velocidad 15, con fundido final. Remuestrea por
 * interpolación lineal y solo lo que cabe: lo que pase de 4081 bytes se corta (`truncated`).
 */
export function encodePcm(pcm: Float32Array, rate: number): { bytes: Uint8Array; seconds: number; truncated: boolean } {
  const length = rate > 0 && Number.isFinite(rate) ? pcm.length / rate : 0;
  // Al menos un byte: un sample del chip no puede estar vacío.
  const bits = Math.max(8, bitsFor(length));
  const truncated = length * DPCM_RATE_HZ > bits;
  const step = rate / DPCM_RATE_HZ;
  const last = pcm.length - 1;
  const at = (i: number) => {
    const position = i * step;
    const index = Math.floor(position);
    if (index >= last) return last >= 0 ? pcm[last]! : 0;
    const a = pcm[index]!;
    return a + (pcm[index + 1]! - a) * (position - index);
  };
  const bytes = deltaEncode(bits, PCM_AMPLITUDE, at);
  return { bytes, seconds: bits / DPCM_RATE_HZ, truncated };
}

/** Para dibujar la onda: el nivel del chip tras cada bit (0..126), pasado a -1..1. */
export function decodeDpcm(bytes: Uint8Array): Float32Array {
  const wave = new Float32Array(bytes.length * 8);
  let level = 0;
  for (let i = 0; i < wave.length; i++) {
    const next = (bytes[i >> 3]! >> (i & 7)) & 1 ? level + 2 : level - 2;
    if (next >= 0 && next <= 127) level = next;
    wave[i] = level / 63 - 1;
  }
  return wave;
}
