import { es } from '../i18n/es';
import { exportFileName } from '../platform/files';
import { compilePattern } from '../song/compile';
import type { Song } from '../song/types';
import { patternTicks } from '../song/types';
import type { ExportMessage, ExportRequest } from './exportRun';
import { assetUrl } from './wasm';

export type { ExportMessage, ExportRequest };

export interface ExportPlan {
  words: Int32Array;
  loopTicks: number;
  bpm: number;
  bars: number;
  patternName: string;
  fileName: string;
}

/**
 * Lo que se exporta es el patrón elegido, compilado como al reproducirlo en bucle y sin escucha:
 * los silencios, el solo y la salida (Limpio o Televisor) cuentan igual. Si no sonaría ninguna nota,
 * no hay nada que exportar.
 */
export function prepareExport(song: Song, patternId: string): ExportPlan | { error: 'nothing-to-export' } {
  const pattern = song.patterns.find((p) => p.id === patternId);
  if (!pattern) return { error: 'nothing-to-export' };
  const compiled = compilePattern(song, patternId, { loop: true });
  if (compiled.noteCount === 0) return { error: 'nothing-to-export' };
  return {
    words: compiled.words,
    loopTicks: patternTicks(pattern, song.beatsPerBar),
    bpm: song.bpm,
    bars: pattern.bars,
    patternName: pattern.name,
    fileName: exportFileName(song.title, pattern.name),
  };
}

/** Los bytes del motor, para el worker (que no puede resolver `public/` con una base relativa). */
let wasmLoading: Promise<ArrayBuffer> | null = null;
export function loadWasmBytes(): Promise<ArrayBuffer> {
  wasmLoading ??= (async () => {
    const response = await fetch(assetUrl('pulso8.wasm'));
    if (!response.ok) throw new Error(es.audio.engineFailed);
    return response.arrayBuffer();
  })();
  // Un fallo no se recuerda: la próxima vez se vuelve a intentar.
  wasmLoading.catch(() => (wasmLoading = null));
  return wasmLoading;
}

/** Lo que se usa de un Worker; permite probar sin uno. */
export interface WorkerLike {
  onmessage: ((event: MessageEvent<ExportMessage>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  onmessageerror: ((event: MessageEvent) => void) | null;
  postMessage(message: unknown, transfer?: Transferable[]): void;
  terminate(): void;
}

function createExportWorker(): WorkerLike {
  return new Worker(new URL('./exportWorker.ts', import.meta.url), { type: 'module' });
}

export interface ExportJob {
  /** Los bytes del WAV. Si se cancela, rechaza con un `AbortError`. */
  result: Promise<Uint8Array>;
  /** Termina el worker: después no llega ningún aviso. */
  cancel(): void;
}

export function startExport(
  request: ExportRequest,
  onProgress: (fraction: number) => void,
  createWorker: () => WorkerLike = createExportWorker,
): ExportJob {
  let resolve!: (wav: Uint8Array) => void;
  let reject!: (error: Error) => void;
  const result = new Promise<Uint8Array>((res, rej) => ((resolve = res), (reject = rej)));
  // Un rechazo por cancelar no debe quedar como error sin atender si nadie lo espera.
  result.catch(() => {});

  let worker: WorkerLike | null = null;
  let ended = false;
  /** Lo último que se hace: suelta el worker, que ya no puede avisar de nada, y resuelve. */
  const end = (settle: () => void) => {
    if (ended) return;
    ended = true;
    if (worker) {
      worker.onmessage = worker.onerror = worker.onmessageerror = null;
      worker.terminate();
    }
    settle();
  };
  const fail = (reason: string) => end(() => reject(new Error(reason)));

  try {
    worker = createWorker();
    worker.onmessage = ({ data }) => {
      if (data.type === 'progress') onProgress(data.fraction);
      else if (data.type === 'done') end(() => resolve(new Uint8Array(data.wav)));
      else fail(data.message);
    };
    worker.onerror = () => fail(es.export.workerFailed);
    worker.onmessageerror = () => fail(es.export.workerFailed);
    worker.postMessage(request);
  } catch {
    fail(es.export.workerFailed);
  }

  return {
    result,
    cancel: () => end(() => reject(new DOMException('exportación cancelada', 'AbortError'))),
  };
}
