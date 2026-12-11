import { es } from '../i18n/es';
import { assetUrl } from './wasm';

const TRACKS = 5;
const SCOPE_LEN = 256;

export interface PlayerFrame {
  tick: number;
  /** Suena (avanza). */
  playing: boolean;
  /** En pausa: quieto en `tick`, sin sonido. Con `playing` y `paused` falsos, está parado. */
  paused: boolean;
  /**
   * Cuántos saltos (`seek`) había recibido el motor al dar este fotograma. Si es menos de los que
   * se han enviado, el fotograma es anterior al último salto y su `tick` ya no vale.
   */
  seeks: number;
  /**
   * Una onda de 256 muestras (0 a 1) por pista del chip. Solo vale durante la llamada: después
   * vuelve al worklet para el siguiente fotograma.
   */
  scopes: Float32Array[];
}

/** Lo mínimo que `Player` usa del `AudioContext`; permite probarlo con dobles. */
export interface ContextLike {
  readonly state: string;
  /** Frecuencia a la que corre el motor, en Hz. */
  readonly sampleRate?: number;
  readonly destination: unknown;
  readonly audioWorklet: { addModule(url: string): Promise<void> };
  onstatechange: (() => void) | null;
  resume(): Promise<void>;
  close(): Promise<void>;
}

export interface NodeLike {
  readonly port: {
    postMessage(message: unknown, transfer?: Transferable[]): void;
    onmessage: ((event: { data: unknown }) => void) | null;
  };
  connect(destination: unknown): unknown;
  disconnect(): void;
}

export interface PlayerDeps {
  /** Devuelve null o lanza si el navegador no tiene audio. */
  createContext(): ContextLike | null;
  createNode(context: ContextLike): NodeLike;
  fetchBytes(url: string): Promise<ArrayBuffer>;
}

/** Frecuencias con las que el motor suena bien (ver `Engine::new`); fuera de ellas recorta la suya. */
export const ENGINE_MIN_RATE = 32_000;
export const ENGINE_MAX_RATE = 192_000;
/** Lo que se pide si el dispositivo está fuera de ese rango; el navegador convierte a la del dispositivo. */
const FALLBACK_RATE = 48_000;

/**
 * Un AudioContext a la frecuencia del dispositivo si el motor la admite; si no, a 48 kHz. El
 * worklet corre a la frecuencia del contexto, y un motor a otra distinta sonaría a otra velocidad y
 * altura. Si el navegador no admite 48 kHz, null: mejor sin audio que con el audio equivocado.
 */
export function openAudioContext(Ctor: typeof AudioContext): AudioContext | null {
  const native = new Ctor({ latencyHint: 'interactive' });
  if (native.sampleRate >= ENGINE_MIN_RATE && native.sampleRate <= ENGINE_MAX_RATE) return native;
  native.close().catch(() => {});
  try {
    return new Ctor({ latencyHint: 'interactive', sampleRate: FALLBACK_RATE });
  } catch {
    return null;
  }
}

const browserDeps: PlayerDeps = {
  createContext() {
    const Ctor: typeof AudioContext | undefined =
      globalThis.AudioContext ??
      (globalThis as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor || typeof AudioWorkletNode === 'undefined') return null;
    return openAudioContext(Ctor) as unknown as ContextLike | null;
  },
  createNode(context) {
    return new AudioWorkletNode(context as unknown as AudioContext, 'pulso8-processor', {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [2],
    }) as unknown as NodeLike;
  },
  async fetchBytes(url) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url}: ${response.status}`);
    return response.arrayBuffer();
  },
};

type Command =
  | { type: 'play'; tick: number }
  | { type: 'pause' }
  | { type: 'resume' }
  | { type: 'seek'; tick: number }
  | { type: 'stop' }
  | { type: 'preview'; track: number; instrument: number; pitch: number; velocity: number }
  | { type: 'previewOff' };

/**
 * Reproduce canciones compiladas con el motor wasm dentro de un AudioWorklet.
 * Ninguna llamada lanza: los fallos llegan por `onError`. Lo pedido antes de que el motor
 * esté listo se recuerda y se aplica en orden (la última canción cargada gana).
 */
export class Player {
  private readonly deps: PlayerDeps;
  private context: ContextLike | null = null;
  private node: NodeLike | null = null;
  private starting: Promise<void> | null = null;
  private ready = false;
  private closed = false;
  private recovering = false;
  private pendingSong: Int32Array | null = null;
  private pending: Command[] = [];
  private readonly frameListeners = new Set<(frame: PlayerFrame) => void>();
  private readonly errorListeners = new Set<(message: string) => void>();

  constructor(deps: PlayerDeps = browserDeps) {
    this.deps = deps;
  }

  /** Crea o reanuda el AudioContext. Hay que llamarla tras un gesto del usuario. */
  start(): Promise<void> {
    if (this.closed) return Promise.resolve();
    if (this.ready) return this.resumeContext();
    this.starting ??= this.boot().finally(() => {
      this.starting = null;
    });
    return this.starting;
  }

  load(words: Int32Array): void {
    if (this.closed) return;
    if (this.ready) this.send({ type: 'load', words });
    else this.pendingSong = words;
  }

  play(fromTick = 0): void {
    this.command({ type: 'play', tick: fromTick });
  }

  /** Se queda donde está, en silencio y sin soltar nada. */
  pause(): void {
    this.command({ type: 'pause' });
  }

  /** Sigue desde donde se pausó. */
  resume(): void {
    this.command({ type: 'resume' });
  }

  /**
   * Salta a `tick`. En pausa o parado, deja la pausa ahí; sonando, se calla con un fundido corto
   * y sigue desde ahí. Cada salto cuenta en `PlayerFrame.seeks`.
   */
  seek(tick: number): void {
    this.command({ type: 'seek', tick });
  }

  /** Para y vuelve al principio; también desde la pausa. */
  stop(): void {
    this.command({ type: 'stop' });
  }

  /** Frecuencia del motor en Hz, o null mientras no está listo. */
  get sampleRate(): number | null {
    return this.ready ? (this.context?.sampleRate ?? null) : null;
  }

  preview(track: number, instrument: number, pitch: number, velocity = 15): void {
    this.command({ type: 'preview', track, instrument, pitch, velocity });
  }

  previewOff(): void {
    this.command({ type: 'previewOff' });
  }

  onFrame(callback: (frame: PlayerFrame) => void): () => void {
    this.frameListeners.add(callback);
    return () => this.frameListeners.delete(callback);
  }

  onError(callback: (message: string) => void): () => void {
    this.errorListeners.add(callback);
    return () => this.errorListeners.delete(callback);
  }

  /** Libera el contexto de audio (pruebas, recarga en caliente). */
  close(): void {
    this.closed = true;
    this.ready = false;
    this.pending = [];
    this.pendingSong = null;
    this.teardown();
  }

  private command(command: Command): void {
    if (this.closed) return;
    if (this.ready) this.send(command);
    else this.pending.push(command);
  }

  private send(message: unknown): void {
    try {
      this.node?.port.postMessage(message);
    } catch {
      this.report(es.audio.songFailed);
    }
  }

  private report(message: string): void {
    for (const listener of [...this.errorListeners]) {
      try {
        listener(message);
      } catch {
        // Un oyente roto no debe tumbar al reproductor.
      }
    }
  }

  private teardown(): void {
    const { context, node } = this;
    this.context = null;
    this.node = null;
    if (node) {
      node.port.onmessage = null;
      try {
        node.disconnect();
      } catch {
        // Ya desconectado.
      }
    }
    if (context) {
      context.onstatechange = null;
      context.close().catch(() => {});
    }
  }

  private async boot(): Promise<void> {
    let context: ContextLike | null;
    try {
      context = this.deps.createContext();
    } catch {
      context = null;
    }
    if (!context) {
      this.report(es.audio.unsupported);
      return;
    }
    this.context = context;
    try {
      const [bytes] = await Promise.all([
        this.deps.fetchBytes(assetUrl('pulso8.wasm')),
        context.audioWorklet.addModule(assetUrl('pulso8-worklet.js')),
        // Si falla, `resumeContext` lo avisa al final con el estado real.
        context.resume().catch(() => {}),
      ]);
      const node = this.deps.createNode(context);
      this.node = node;
      await new Promise<void>((resolve, reject) => {
        node.port.onmessage = (event) => {
          const data = event.data as { type?: string };
          if (data.type === 'ready') resolve();
          else if (data.type === 'error') reject(new Error('worklet'));
        };
        node.port.postMessage({ type: 'init', bytes }, [bytes]);
      });
      if (this.closed) {
        this.teardown();
        return;
      }
      node.port.onmessage = (event) => this.onWorkletMessage(event.data);
      node.connect(context.destination);
      context.onstatechange = () => void this.recover();
      this.ready = true;
      this.flush();
      await this.resumeContext();
    } catch {
      this.teardown();
      if (!this.closed) this.report(es.audio.engineFailed);
    }
  }

  private flush(): void {
    const song = this.pendingSong;
    const commands = this.pending;
    this.pendingSong = null;
    this.pending = [];
    if (song) this.send({ type: 'load', words: song });
    for (const command of commands) this.send(command);
  }

  private onWorkletMessage(data: unknown): void {
    const message = data as {
      type?: string;
      kind?: string;
      tick?: number;
      playing?: boolean;
      paused?: boolean;
      seeks?: number;
      scopes?: Float32Array;
    };
    if (message.type === 'frame' && message.scopes) {
      const packed = message.scopes;
      const scopes = Array.from({ length: TRACKS }, (_, i) =>
        packed.subarray(i * SCOPE_LEN, (i + 1) * SCOPE_LEN),
      );
      const frame = {
        tick: message.tick ?? 0,
        playing: message.playing === true,
        paused: message.paused === true,
        seeks: message.seeks ?? 0,
        scopes,
      };
      try {
        for (const listener of [...this.frameListeners]) listener(frame);
      } finally {
        // Ya dibujadas: el worklet las reutiliza en vez de crear otras en el hilo de audio.
        try {
          this.node?.port.postMessage({ type: 'scopes', scopes: packed }, [packed.buffer]);
        } catch {
          // Sin worklet no hay a quién devolverlas.
        }
      }
    } else if (message.type === 'error') {
      this.report(message.kind === 'song' ? es.audio.songFailed : es.audio.engineFailed);
    }
  }

  private async resumeContext(): Promise<void> {
    const context = this.context;
    if (!context || this.closed) return;
    try {
      if (context.state !== 'running' && context.state !== 'closed') await context.resume();
    } catch {
      // Se comprueba el estado abajo.
    }
    if (!this.closed && context.state !== 'running') this.report(es.audio.outputLost);
  }

  /** El contexto dejó de sonar sin que se pidiera (cambio de salida, 'interrupted' de Safari). */
  private async recover(): Promise<void> {
    const context = this.context;
    if (!context || !this.ready || this.closed || this.recovering) return;
    if (context.state === 'running') return;
    if (context.state === 'closed') {
      this.report(es.audio.outputLost);
      return;
    }
    this.recovering = true;
    try {
      await this.resumeContext();
    } finally {
      this.recovering = false;
    }
  }
}
