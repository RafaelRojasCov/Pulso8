import { TICKS_PER_BEAT } from '../song/types';
import type { OfflineEngine } from './wasm';

/** Lo que se mezcla al principio del archivo con la continuación de su final. */
const SEAM_SECONDS = 0.005;
/** Cuánto audio se pide al motor de una vez; entre una petición y otra se avisa del progreso. */
const CHUNK_SECONDS = 0.25;

/** Muestras que dura una vuelta del patrón. */
export function loopLength(loopTicks: number, bpm: number, sampleRate: number): number {
  return Math.round(((loopTicks * 60) / (bpm * TICKS_PER_BEAT)) * sampleRate);
}

/**
 * El patrón como un loop sin cortes. Se tocan dos vueltas y 5 ms más; se conserva la segunda, que ya
 * no tiene el arranque del motor, y sus primeros 5 ms se funden con los 5 ms sobrantes. Así el
 * principio del archivo continúa exactamente su final, también cuando la vuelta no es un número
 * entero de muestras o hay notas y filtros que no se reinician al volver.
 */
export function renderLoop(
  engine: OfflineEngine,
  words: Int32Array,
  loopTicks: number,
  bpm: number,
  sampleRate: number,
  onProgress?: (fraction: number) => void,
): { left: Float32Array; right: Float32Array } {
  const length = loopLength(loopTicks, bpm, sampleRate);
  const seam = Math.min(Math.round(SEAM_SECONDS * sampleRate), length);
  const total = 2 * length + seam;
  const chunk = Math.max(1, Math.round(CHUNK_SECONDS * sampleRate));

  engine.load(words);
  engine.play(0);
  const left = new Float32Array(total);
  const right = new Float32Array(total);
  onProgress?.(0);
  for (let done = 0; done < total; done += chunk) {
    const part = engine.render(Math.min(chunk, total - done));
    left.set(part.left, done);
    right.set(part.right, done);
    onProgress?.((done + part.left.length) / total);
  }

  const result = { left: left.slice(length, 2 * length), right: right.slice(length, 2 * length) };
  for (let i = 0; i < seam; i++) {
    // Empieza siendo la continuación del final y termina siendo la propia vuelta.
    const own = i / seam;
    result.left[i] = left[2 * length + i]! * (1 - own) + result.left[i]! * own;
    result.right[i] = right[2 * length + i]! * (1 - own) + result.right[i]! * own;
  }
  return result;
}
