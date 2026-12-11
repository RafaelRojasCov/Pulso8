/** Nota MIDI con la que un motor de juego toca el archivo a su altura original. */
const UNITY_NOTE = 60;

const FMT_BYTES = 16;
const SMPL_BYTES = 36 + 24;

export interface WavInput {
  left: Float32Array;
  right: Float32Array;
  sampleRate: number;
  /** Añade el trozo `smpl` con un loop de toda la duración, para que el motor de juego lo repita. */
  loop: boolean;
}

function writeTag(view: DataView, at: number, tag: string): void {
  for (let i = 0; i < 4; i++) view.setUint8(at + i, tag.charCodeAt(i));
}

function peakOf(...channels: Float32Array[]): number {
  let peak = 0;
  for (const channel of channels) {
    for (let i = 0; i < channel.length; i++) peak = Math.max(peak, Math.abs(channel[i]!));
  }
  return peak;
}

/**
 * WAV de 16 bits, estéreo, little-endian. Si algún pico pasa de 1 se baja todo el archivo lo justo
 * para que no recorte; si no, el nivel queda como está.
 */
export function encodeWav({ left, right, sampleRate, loop }: WavInput): Uint8Array {
  const frames = left.length;
  if (frames === 0 || right.length !== frames) throw new Error('WAV: canales vacíos o de distinto largo');

  const dataBytes = frames * 4;
  const total = 12 + 8 + FMT_BYTES + 8 + dataBytes + (loop ? 8 + SMPL_BYTES : 0);
  const bytes = new Uint8Array(total);
  const view = new DataView(bytes.buffer);

  writeTag(view, 0, 'RIFF');
  view.setUint32(4, total - 8, true);
  writeTag(view, 8, 'WAVE');

  writeTag(view, 12, 'fmt ');
  view.setUint32(16, FMT_BYTES, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 2, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 4, true);
  view.setUint16(32, 4, true);
  view.setUint16(34, 16, true);

  writeTag(view, 36, 'data');
  view.setUint32(40, dataBytes, true);
  const peak = peakOf(left, right);
  const gain = peak > 1 ? 1 / peak : 1;
  const quantize = (sample: number) => Math.max(-32767, Math.min(32767, Math.round(sample * gain * 32767)));
  for (let i = 0; i < frames; i++) {
    view.setInt16(44 + i * 4, quantize(left[i]!), true);
    view.setInt16(46 + i * 4, quantize(right[i]!), true);
  }

  if (loop) {
    const at = 44 + dataBytes;
    writeTag(view, at, 'smpl');
    view.setUint32(at + 4, SMPL_BYTES, true);
    view.setUint32(at + 16, Math.round(1e9 / sampleRate), true); // nanosegundos por muestra
    view.setUint32(at + 20, UNITY_NOTE, true);
    view.setUint32(at + 36, 1, true); // un solo loop
    // El loop: id 0, hacia delante (0), de la primera a la última muestra, sin fracción, infinito (0 veces).
    view.setUint32(at + 52, 0, true);
    view.setUint32(at + 56, frames - 1, true);
  }
  return bytes;
}
