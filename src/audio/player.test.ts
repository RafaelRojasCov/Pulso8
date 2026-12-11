import { describe, expect, test } from 'vitest';
import { es } from '../i18n/es';
import { type ContextLike, type NodeLike, openAudioContext, Player, type PlayerDeps } from './player';

interface Fakes {
  deps: PlayerDeps;
  contexts: FakeContext[];
  nodes: FakeNode[];
  /** Mensajes enviados al worklet, sin el init. */
  sent: () => { type: string }[];
  finishLoading(): void;
}

class FakeContext implements ContextLike {
  state = 'suspended';
  sampleRate = 44_100;
  destination = {};
  onstatechange: (() => void) | null = null;
  resumes = 0;
  closes = 0;
  canResume = true;
  audioWorklet = { addModule: () => Promise.resolve() };
  resume() {
    this.resumes++;
    if (!this.canResume) return Promise.reject(new Error('no'));
    this.state = 'running';
    return Promise.resolve();
  }
  close() {
    this.closes++;
    this.state = 'closed';
    return Promise.resolve();
  }
  setState(state: string) {
    this.state = state;
    this.onstatechange?.();
  }
}

class FakeNode implements NodeLike {
  messages: { type: string }[] = [];
  connected = false;
  port = {
    onmessage: null as ((event: { data: unknown }) => void) | null,
    postMessage: (message: unknown) => {
      this.messages.push(message as { type: string });
    },
  };
  connect() {
    this.connected = true;
  }
  disconnect() {
    this.connected = false;
  }
}

function setup(options: { failFetch?: boolean; noContext?: boolean } = {}): Fakes {
  const contexts: FakeContext[] = [];
  const nodes: FakeNode[] = [];
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const deps: PlayerDeps = {
    createContext() {
      if (options.noContext) return null;
      const context = new FakeContext();
      contexts.push(context);
      return context;
    },
    createNode() {
      const node = new FakeNode();
      nodes.push(node);
      // El worklet responde a `init` con `ready`.
      const post = node.port.postMessage;
      node.port.postMessage = (message) => {
        post(message);
        if ((message as { type: string }).type === 'init') {
          queueMicrotask(() => node.port.onmessage?.({ data: { type: 'ready' } }));
        }
      };
      return node;
    },
    async fetchBytes() {
      await gate;
      if (options.failFetch) throw new Error('red');
      return new ArrayBuffer(8);
    },
  };
  return {
    deps,
    contexts,
    nodes,
    sent: () => nodes[0]!.messages.filter((m) => m.type !== 'init'),
    finishLoading: release,
  };
}

function errors(player: Player): string[] {
  const list: string[] = [];
  player.onError((message) => list.push(message));
  return list;
}

describe('Player', () => {
  test('recuerda load, play y preview hasta estar listo y los aplica en orden', async () => {
    const fakes = setup();
    const player = new Player(fakes.deps);
    const songA = Int32Array.of(1);
    const songB = Int32Array.of(2);
    player.load(songA);
    player.play(96);
    player.preview(0, 1, 60);
    player.load(songB);
    player.stop();
    const started = player.start();
    fakes.finishLoading();
    await started;
    const sent = fakes.sent() as { type: string; words?: Int32Array; tick?: number }[];
    expect(sent.map((m) => m.type)).toEqual(['load', 'play', 'preview', 'stop']);
    expect(sent[0]!.words).toBe(songB);
    expect(sent[1]!.tick).toBe(96);
    player.load(songA);
    expect(fakes.sent().at(-1)).toMatchObject({ type: 'load' });
    player.close();
  });

  test('pausa, reanudar y parar se envían en orden, y los fotogramas dicen si está en pausa', async () => {
    const fakes = setup();
    const player = new Player(fakes.deps);
    expect(player.sampleRate).toBeNull();
    player.play(0);
    player.pause();
    player.resume();
    player.stop();
    const frames: { tick: number; playing: boolean; paused: boolean }[] = [];
    player.onFrame((frame) => frames.push(frame));
    const started = player.start();
    fakes.finishLoading();
    await started;
    expect(fakes.sent().map((m) => m.type)).toEqual(['play', 'pause', 'resume', 'stop']);
    expect(player.sampleRate).toBe(44_100);
    const emit = (data: unknown) => fakes.nodes[0]!.port.onmessage?.({ data });
    const scopes = () => new Float32Array(5 * 256);
    emit({ type: 'frame', tick: 48, playing: false, paused: true, scopes: scopes() });
    emit({ type: 'frame', tick: 49, playing: true, scopes: scopes() });
    expect(frames.map(({ tick, playing, paused }) => ({ tick, playing, paused }))).toEqual([
      { tick: 48, playing: false, paused: true },
      { tick: 49, playing: true, paused: false },
    ]);
    player.close();
    expect(player.sampleRate).toBeNull();
  });

  test('saltar se envía en orden, también antes de que el motor esté listo, y los fotogramas cuentan los saltos', async () => {
    const fakes = setup();
    const player = new Player(fakes.deps);
    player.seek(120);
    const frames: { tick: number; seeks: number }[] = [];
    player.onFrame((frame) => frames.push(frame));
    const started = player.start();
    fakes.finishLoading();
    await started;
    player.seek(240.5);
    expect(fakes.sent()).toEqual([
      { type: 'seek', tick: 120 },
      { type: 'seek', tick: 240.5 },
    ]);
    const emit = (data: unknown) => fakes.nodes[0]!.port.onmessage?.({ data });
    emit({ type: 'frame', tick: 5, playing: true, paused: false, seeks: 1, scopes: new Float32Array(5 * 256) });
    // Un motor viejo que no cuenta saltos cuenta como cero.
    emit({ type: 'frame', tick: 6, playing: true, paused: false, scopes: new Float32Array(5 * 256) });
    expect(frames.map(({ tick, seeks }) => ({ tick, seeks }))).toEqual([
      { tick: 5, seeks: 1 },
      { tick: 6, seeks: 0 },
    ]);
    const before = fakes.sent().length;
    player.close();
    player.seek(10);
    expect(fakes.sent()).toHaveLength(before);
  });

  test('start es idempotente, también si se llama a la vez', async () => {
    const fakes = setup();
    const player = new Player(fakes.deps);
    const a = player.start();
    const b = player.start();
    fakes.finishLoading();
    await Promise.all([a, b]);
    await player.start();
    expect(fakes.contexts).toHaveLength(1);
    expect(fakes.nodes).toHaveLength(1);
    expect(fakes.nodes[0]!.connected).toBe(true);
    player.close();
  });

  test('sin audio o con el motor roto avisa por onError y no lanza', async () => {
    const none = new Player(setup({ noContext: true }).deps);
    const noneErrors = errors(none);
    await expect(none.start()).resolves.toBeUndefined();
    expect(noneErrors).toEqual([es.audio.unsupported]);
    expect(() => {
      none.load(Int32Array.of(1));
      none.play();
      none.pause();
      none.resume();
      none.stop();
      none.preview(0, 0, 60);
      none.previewOff();
    }).not.toThrow();

    const fakes = setup({ failFetch: true });
    const broken = new Player(fakes.deps);
    const brokenErrors = errors(broken);
    fakes.finishLoading();
    await broken.start();
    expect(brokenErrors).toEqual([es.audio.engineFailed]);
    expect(fakes.contexts[0]!.closes).toBe(1);
  });

  test('un error del worklet se traduce y los fotogramas se reparten por pista', async () => {
    const fakes = setup();
    const player = new Player(fakes.deps);
    const list = errors(player);
    const frames: { tick: number; playing: boolean; scopes: Float32Array[] }[] = [];
    const off = player.onFrame((frame) => frames.push(frame));
    fakes.finishLoading();
    await player.start();
    const emit = (data: unknown) => fakes.nodes[0]!.port.onmessage?.({ data });
    const packed = new Float32Array(5 * 256).map((_, i) => Math.floor(i / 256));
    emit({ type: 'frame', tick: 12, playing: true, scopes: packed });
    off();
    emit({ type: 'frame', tick: 13, playing: true, scopes: packed });
    emit({ type: 'error', kind: 'song', message: 'x' });
    emit({ type: 'error', kind: 'engine', message: 'x' });
    expect(frames).toHaveLength(1);
    expect(frames[0]!.scopes.map((s) => [s.length, s[0]])).toEqual([
      [256, 0],
      [256, 1],
      [256, 2],
      [256, 3],
      [256, 4],
    ]);
    expect(list).toEqual([es.audio.songFailed, es.audio.engineFailed]);
    player.close();
  });

  test('tras repartir un fotograma devuelve sus ondas al worklet para que las reutilice', async () => {
    const fakes = setup();
    const player = new Player(fakes.deps);
    const seen: number[] = [];
    player.onFrame((frame) => seen.push(frame.scopes[1]![0]!));
    // Un oyente roto no impide devolverlas.
    player.onFrame(() => {
      throw new Error('roto');
    });
    fakes.finishLoading();
    await player.start();
    const node = fakes.nodes[0]!;
    const transfers: unknown[] = [];
    const post = node.port.postMessage;
    node.port.postMessage = (message: unknown, transfer?: unknown) => {
      transfers.push(transfer);
      post(message);
    };
    const packed = new Float32Array(5 * 256).fill(0.5);
    expect(() => node.port.onmessage?.({ data: { type: 'frame', tick: 1, playing: true, scopes: packed } })).toThrow();
    expect(seen).toEqual([0.5]);
    const back = node.messages.at(-1) as { type: string; scopes?: Float32Array };
    expect(back.type).toBe('scopes');
    expect(back.scopes).toBe(packed);
    expect(transfers.at(-1)).toEqual([packed.buffer]);
    player.close();
  });

  test('si el contexto deja de sonar intenta reanudar y, si no puede, avisa', async () => {
    const fakes = setup();
    const player = new Player(fakes.deps);
    const list = errors(player);
    fakes.finishLoading();
    await player.start();
    const context = fakes.contexts[0]!;
    expect(context.state).toBe('running');

    const before = context.resumes;
    context.setState('interrupted');
    await Promise.resolve();
    await Promise.resolve();
    expect(context.resumes).toBe(before + 1);
    expect(context.state).toBe('running');
    expect(list).toEqual([]);

    context.canResume = false;
    context.setState('suspended');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(list).toEqual([es.audio.outputLost]);
    player.close();
  });

  test('close libera el contexto y después todo es inofensivo', async () => {
    const fakes = setup();
    const player = new Player(fakes.deps);
    fakes.finishLoading();
    await player.start();
    player.close();
    expect(fakes.contexts[0]!.closes).toBe(1);
    expect(fakes.nodes[0]!.connected).toBe(false);
    player.play();
    await player.start();
    expect(fakes.contexts).toHaveLength(1);
  });
});

describe('frecuencia del contexto de audio', () => {
  /** Un AudioContext falso que, sin pedir frecuencia, toma la del dispositivo. */
  function device(rate: number) {
    const made: Array<{ options: AudioContextOptions; closed: boolean; sampleRate: number }> = [];
    class Ctor {
      sampleRate: number;
      record: (typeof made)[number];
      constructor(options: AudioContextOptions = {}) {
        this.sampleRate = options.sampleRate ?? rate;
        this.record = { options, closed: false, sampleRate: this.sampleRate };
        made.push(this.record);
      }
      close() {
        this.record.closed = true;
        return Promise.resolve();
      }
    }
    return { Ctor: Ctor as unknown as typeof AudioContext, made };
  }

  test.each([44100, 48000, 96000])('a %i Hz usa la del dispositivo', (rate) => {
    const { Ctor, made } = device(rate);
    const context = openAudioContext(Ctor) as unknown as { sampleRate: number };
    expect(context.sampleRate).toBe(rate);
    expect(made).toHaveLength(1);
    expect(made[0]!.options.sampleRate).toBeUndefined();
  });

  test.each([8000, 16000, 22050, 24000, 384000])(
    'a %i Hz, fuera de lo que admite el motor, pide 48 kHz (si no, sonaría a otra velocidad y altura)',
    (rate) => {
      const { Ctor, made } = device(rate);
      const context = openAudioContext(Ctor) as unknown as { sampleRate: number };
      expect(context.sampleRate).toBe(48000);
      expect(made.map((m) => m.options.sampleRate)).toEqual([undefined, 48000]);
      // El primero no se queda abierto.
      expect(made[0]!.closed).toBe(true);
    },
  );

  test('si el navegador no admite 48 kHz, no hay audio en vez de un audio equivocado', () => {
    const fake = device(22050);
    const Refusing = class extends (fake.Ctor as unknown as new (o?: AudioContextOptions) => object) {
      constructor(options: AudioContextOptions = {}) {
        if (options.sampleRate !== undefined) throw new Error('NotSupportedError');
        super(options);
      }
    } as unknown as typeof AudioContext;
    expect(openAudioContext(Refusing)).toBeNull();
    expect(fake.made[0]!.closed).toBe(true);
  });
});
