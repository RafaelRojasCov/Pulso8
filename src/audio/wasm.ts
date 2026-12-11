import { es } from '../i18n/es';

/** Motor de audio sin conexión (WAV, pruebas). Cada `createEngine` es su propia instancia wasm. */
export interface OfflineEngine {
  readonly sampleRate: number;
  /** Lanza un `Error` si la canción no es válida (la anterior sigue cargada). */
  load(words: Int32Array): void;
  play(tick?: number): void;
  stop(): void;
  /** Cualquier largo; devuelve arreglos nuevos. */
  render(frames: number): { left: Float32Array; right: Float32Array };
}

/** Exportaciones del .wasm (ver crates/engine-wasm). */
export interface EngineExports {
  memory: WebAssembly.Memory;
  p8_init(sampleRate: number): void;
  p8_song_ptr(): number;
  p8_song_capacity(): number;
  p8_load_song(words: number): number;
  p8_play(tick: number): void;
  p8_stop(): void;
  p8_position(): number;
  p8_is_playing(): number;
  p8_preview(track: number, instrument: number, pitch: number, velocity: number): void;
  p8_preview_off(): void;
  p8_left_ptr(): number;
  p8_right_ptr(): number;
  p8_render(frames: number): void;
  p8_scope_ptr(track: number): number;
}

/** Fotogramas por llamada a `p8_render`; coincide con el límite del motor. */
const MAX_FRAMES = 1024;

const SONG_ERRORS: Record<number, string> = {
  [-1]: 'firma incorrecta',
  [-2]: 'versión no admitida',
  [-3]: 'datos incompletos',
  [-4]: 'demasiado grande',
  [-5]: 'valor fuera de rango',
  [-6]: 'motor no iniciado',
};

/**
 * URL de un archivo de `public/`, respetando `import.meta.env.BASE_URL`. Se resuelve contra
 * la página; dentro de un Web Worker con una base relativa, pasa los bytes a `createEngine`.
 */
export function assetUrl(name: string): string {
  const origin = globalThis.document?.baseURI ?? globalThis.location?.href;
  const path = `${import.meta.env.BASE_URL}${name}`;
  return origin ? new URL(path, origin).href : path;
}

export function songErrorMessage(code: number): string {
  return `${es.audio.songFailed} (${SONG_ERRORS[code] ?? `código ${code}`})`;
}

export async function instantiateEngine(wasm: BufferSource): Promise<EngineExports> {
  const { instance } = await WebAssembly.instantiate(wasm, {});
  return instance.exports as unknown as EngineExports;
}

/** Sin `wasm`, descarga `pulso8.wasm`; las pruebas en Node y los Workers pasan los bytes. */
export async function createEngine(sampleRate: number, wasm?: BufferSource): Promise<OfflineEngine> {
  const bytes = wasm ?? (await (await fetch(assetUrl('pulso8.wasm'))).arrayBuffer());
  const x = await instantiateEngine(bytes);
  x.p8_init(sampleRate);

  return {
    sampleRate,
    load(words) {
      if (words.length > x.p8_song_capacity()) throw new Error(songErrorMessage(-4));
      new Int32Array(x.memory.buffer, x.p8_song_ptr(), words.length).set(words);
      const code = x.p8_load_song(words.length);
      if (code !== 0) throw new Error(songErrorMessage(code));
    },
    play(tick = 0) {
      x.p8_play(tick);
    },
    stop() {
      x.p8_stop();
    },
    render(frames) {
      const total = Number.isFinite(frames) ? Math.max(0, Math.floor(frames)) : 0;
      const left = new Float32Array(total);
      const right = new Float32Array(total);
      for (let done = 0; done < total; done += MAX_FRAMES) {
        const count = Math.min(MAX_FRAMES, total - done);
        x.p8_render(count);
        // La memoria puede haber crecido: se vuelve a mirar en cada bloque.
        left.set(new Float32Array(x.memory.buffer, x.p8_left_ptr(), count), done);
        right.set(new Float32Array(x.memory.buffer, x.p8_right_ptr(), count), done);
      }
      return { left, right };
    },
  };
}
