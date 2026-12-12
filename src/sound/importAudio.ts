/**
 * Un archivo de audio hecho sample DPCM: se decodifica, se mezcla a mono, se le quita el silencio
 * del principio y del final, se normaliza y se codifica a la velocidad 15 con `encodePcm`, que
 * remuestrea y corta a 4081 bytes (~1 s) con un fundido.
 */

import { es } from '../i18n/es';
import { DPCM_MAX_BYTES, DPCM_RATE_HZ, encodePcm } from './dpcm';

/** Lo que se usa de un `AudioBuffer`. */
export interface DecodedAudio {
  sampleRate: number;
  numberOfChannels: number;
  getChannelData(channel: number): Float32Array;
}

export type ImportResult =
  | { ok: true; bytes: Uint8Array; seconds: number; truncated: boolean }
  | { ok: false; error: string };

/** -48 dBFS: lo que no llega a esto es silencio. */
const SILENCE = 10 ** (-48 / 20);
/** Pico tras normalizar: deja un poco de margen. */
const PEAK = 0.9;
/** Lo más largo que cabe en un sample, en segundos. */
const MAX_SECONDS = (DPCM_MAX_BYTES * 8) / DPCM_RATE_HZ;

/** El navegador decodifica WAV, MP3, OGG, FLAC, AAC… Sin Web Audio, lanza. */
async function decodeWithWebAudio(data: ArrayBuffer): Promise<DecodedAudio> {
  return new OfflineAudioContext(1, 1, 44_100).decodeAudioData(data);
}

const finite = (x: number) => (Number.isFinite(x) ? x : 0);

function peakOf(pcm: Float32Array, from = 0, to = pcm.length): number {
  let peak = 0;
  for (let i = from; i < to; i++) peak = Math.max(peak, Math.abs(pcm[i]!));
  return peak;
}

/**
 * La mezcla de todos los canales. Si se anulan entre sí (canales en contrafase) pero alguno suena,
 * se queda con el que más suena.
 */
function toMono(audio: DecodedAudio): Float32Array {
  const channels = Array.from({ length: audio.numberOfChannels }, (_, c) => audio.getChannelData(c));
  const length = Math.min(...channels.map((channel) => channel.length));
  const mono = new Float32Array(length);
  for (const channel of channels) for (let i = 0; i < length; i++) mono[i]! += finite(channel[i]!) / channels.length;
  if (channels.length === 1 || peakOf(mono) >= SILENCE) return mono;
  let loudest = channels[0]!;
  for (const channel of channels) if (peakOf(channel, 0, length) > peakOf(loudest, 0, length)) loudest = channel;
  for (let i = 0; i < length; i++) mono[i] = finite(loudest[i]!);
  return mono;
}

export async function importAudio(
  data: ArrayBuffer,
  decode: (data: ArrayBuffer) => Promise<DecodedAudio> = decodeWithWebAudio,
): Promise<ImportResult> {
  const unreadable = { ok: false, error: es.sampleImport.unreadable } as const;
  let audio: DecodedAudio;
  try {
    audio = await decode(data);
  } catch {
    return unreadable;
  }
  const rate = audio.sampleRate;
  if (!(rate > 0) || !Number.isFinite(rate) || !(audio.numberOfChannels >= 1)) return unreadable;

  const mono = toMono(audio);
  let start = 0;
  while (start < mono.length && Math.abs(mono[start]!) < SILENCE) start++;
  if (start === mono.length) return { ok: false, error: es.sampleImport.silent };
  let end = mono.length;
  while (Math.abs(mono[end - 1]!) < SILENCE) end--;

  // Se normaliza con el pico de lo que va a caber en el sample: lo de después se corta.
  const kept = Math.min(end, start + Math.ceil(MAX_SECONDS * rate) + 1);
  const gain = PEAK / peakOf(mono, start, kept);
  const pcm = mono.subarray(start, end);
  for (let i = 0; i < pcm.length; i++) pcm[i]! *= gain;

  const { bytes, seconds, truncated } = encodePcm(pcm, rate);
  return { ok: true, bytes, seconds, truncated };
}
