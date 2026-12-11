import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { describe, expect, test, vi } from 'vitest';
import { compilePattern } from '../song/compile';
import { createNote, createSong } from '../song/factory';

const source = readFileSync(new URL('../../public/pulso8-worklet.js', import.meta.url), 'utf8');
const wasm = readFileSync(new URL('../../public/pulso8.wasm', import.meta.url));

interface Message {
  type: string;
  [key: string]: unknown;
}
interface Processor {
  port: { onmessage: (event: { data: unknown }) => void; posted: Message[] };
  process(inputs: unknown[], outputs: Float32Array[][]): boolean;
}

/** Cuántos Float32Array se han creado dentro del worklet. */
const created = { float32: 0 };
const CountingFloat32Array = new Proxy(Float32Array, {
  construct(target, args) {
    created.float32 += 1;
    return Reflect.construct(target, args);
  },
});

/** Ejecuta el worklet con un AudioWorkletGlobalScope falso. */
function loadProcessor(sampleRate: number): Processor {
  let Registered: (new () => Processor) | undefined;
  class AudioWorkletProcessor {
    port = {
      posted: [] as Message[],
      onmessage: (_event: { data: unknown }) => {},
      postMessage(message: Message) {
        this.posted.push(message);
      },
    };
  }
  vm.runInNewContext(source, {
    AudioWorkletProcessor,
    sampleRate,
    WebAssembly,
    Int32Array,
    Float32Array: CountingFloat32Array,
    String,
    registerProcessor: (_name: string, ctor: new () => Processor) => (Registered = ctor),
  });
  return new Registered!();
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 10));

describe('pulso8-worklet.js', () => {
  test('toca una canción, publica fotogramas ~60 por segundo y no revienta con bloques raros', async () => {
    const p = loadProcessor(48000);
    p.port.onmessage({ data: { type: 'init', bytes: wasm } });
    await tick();
    expect(p.port.posted.map((m) => m.type)).toEqual(['ready']);

    const song = createSong();
    song.patterns[0]!.notes.push(
      createNote({ trackId: song.tracks[0]!.id, start: 0, length: 96, pitch: 72 }),
    );
    const { words } = compilePattern(song, song.patterns[0]!.id);
    p.port.onmessage({ data: { type: 'load', words } });
    p.port.onmessage({ data: { type: 'play', tick: 0 } });

    let peak = 0;
    let rendered = 0;
    for (const size of [128, 128, 480, 1, 128, 2000, 128]) {
      const out = [new Float32Array(size), new Float32Array(size)];
      expect(p.process([], [out])).toBe(true);
      peak = Math.max(peak, ...out[0]!.map(Math.abs));
      expect(out[1]).toEqual(out[0]);
      rendered += size;
    }
    // Y con salida mono.
    expect(p.process([], [[new Float32Array(128)]])).toBe(true);
    expect(peak).toBeGreaterThan(0.01);

    const frames = p.port.posted.filter((m) => m.type === 'frame');
    expect(frames.length).toBeGreaterThanOrEqual(Math.floor(rendered / 800) - 1);
    expect(frames.length).toBeLessThanOrEqual(Math.ceil(rendered / 800) + 1);
    const last = frames.at(-1)!;
    expect((last.scopes as Float32Array).length).toBe(5 * 256);
    expect(last.playing).toBe(true);
    expect(last.tick as number).toBeGreaterThan(0);
    expect(p.port.posted.some((m) => m.type === 'error')).toBe(false);
  });

  test('pausa: el fotograma lo dice y la posición no avanza; reanudar sigue; parar vuelve al principio', async () => {
    const p = loadProcessor(48000);
    p.port.onmessage({ data: { type: 'init', bytes: wasm } });
    await vi.waitFor(() => expect(p.port.posted.map((m) => m.type)).toContain('ready'));
    const song = createSong();
    song.patterns[0]!.notes.push(
      createNote({ trackId: song.tracks[0]!.id, start: 0, length: 384, pitch: 72 }),
    );
    p.port.onmessage({ data: { type: 'load', words: compilePattern(song, song.patterns[0]!.id).words } });
    p.port.onmessage({ data: { type: 'play', tick: 0 } });
    const frames = () => p.port.posted.filter((m) => m.type === 'frame');
    const run = (size = 800) => {
      const out = [new Float32Array(size), new Float32Array(size)];
      p.process([], [out]);
      return out[0]!;
    };
    const give = () => p.port.onmessage({ data: { type: 'scopes', scopes: frames().at(-1)!.scopes } });
    run();
    expect(frames().at(-1)).toMatchObject({ playing: true, paused: false });
    p.port.onmessage({ data: { type: 'pause' } });
    run();
    give();
    run(); // un fotograma más, ya con todo quieto
    const paused = frames().at(-1)!;
    expect(paused).toMatchObject({ playing: false, paused: true });
    const at = paused.tick as number;
    expect(at).toBeGreaterThan(0);
    give();
    const silent = run(4800);
    expect(Math.max(...silent.map(Math.abs))).toBe(0);
    give();
    run();
    expect(frames().at(-1)).toMatchObject({ paused: true, tick: at });
    p.port.onmessage({ data: { type: 'resume' } });
    give();
    const resumed = run(4800);
    expect(Math.max(...resumed.map(Math.abs))).toBeGreaterThan(0.01);
    expect(frames().at(-1)).toMatchObject({ playing: true, paused: false });
    expect(frames().at(-1)!.tick as number).toBeGreaterThan(at);
    p.port.onmessage({ data: { type: 'pause' } });
    p.port.onmessage({ data: { type: 'stop' } });
    give();
    run();
    expect(frames().at(-1)).toMatchObject({ playing: false, paused: false, tick: 0 });
    expect(p.port.posted.some((m) => m.type === 'error')).toBe(false);
  });

  test('saltar: parado deja la pausa en ese punto; sonando, se calla un instante y sigue desde él; los fotogramas cuentan los saltos', async () => {
    const p = loadProcessor(48000);
    p.port.onmessage({ data: { type: 'init', bytes: wasm } });
    await vi.waitFor(() => expect(p.port.posted.map((m) => m.type)).toContain('ready'));
    const song = createSong();
    song.patterns[0]!.notes.push(
      createNote({ trackId: song.tracks[0]!.id, start: 0, length: 384, pitch: 72 }),
    );
    p.port.onmessage({ data: { type: 'load', words: compilePattern(song, song.patterns[0]!.id).words } });
    const frames = () => p.port.posted.filter((m) => m.type === 'frame');
    const run = (size = 800) => {
      const out = [new Float32Array(size), new Float32Array(size)];
      p.process([], [out]);
      return out[0]!;
    };
    const give = () => p.port.onmessage({ data: { type: 'scopes', scopes: frames().at(-1)!.scopes } });
    // Parado: queda en pausa en el punto, callado.
    p.port.onmessage({ data: { type: 'seek', tick: 192 } });
    expect(Math.max(...run().map(Math.abs))).toBe(0);
    expect(frames().at(-1)).toMatchObject({ playing: false, paused: true, tick: 192, seeks: 1 });
    give();
    // Reanudar sigue desde ahí.
    p.port.onmessage({ data: { type: 'resume' } });
    run(4800);
    expect(frames().at(-1)!.tick as number).toBeGreaterThan(192);
    give();
    // Sonando: un salto cambia la posición en el acto y el sonido vuelve tras el fundido.
    p.port.onmessage({ data: { type: 'seek', tick: 48 } });
    const jumped = run(4800);
    expect(frames().at(-1)).toMatchObject({ playing: true, paused: false, seeks: 2 });
    expect(frames().at(-1)!.tick as number).toBeGreaterThan(48);
    expect(frames().at(-1)!.tick as number).toBeLessThan(48 + 4800 * 0.004 + 1e-6);
    expect(Math.max(...jumped.slice(1000).map(Math.abs))).toBeGreaterThan(0.01);
    expect(p.port.posted.some((m) => m.type === 'error')).toBe(false);
  });

  test('una canción inválida avisa; un fallo interno da silencio y un único error', async () => {
    const p = loadProcessor(44100);
    p.port.onmessage({ data: { type: 'init', bytes: wasm } });
    await tick();
    p.port.onmessage({ data: { type: 'load', words: new Int32Array([1, 2, 3]) } });
    expect(p.port.posted.at(-1)).toMatchObject({ type: 'error', kind: 'song' });

    // Salida inutilizable: process no debe lanzar.
    const channel = { length: 128 };
    Object.defineProperty(channel, 0, {
      set() {
        throw new Error('boom');
      },
    });
    const broken = [channel] as unknown as Float32Array[];
    for (let i = 0; i < 3; i++) expect(p.process([], [broken])).toBe(true);
    const errors = p.port.posted.filter((m) => m.type === 'error' && m.kind === 'engine');
    expect(errors).toHaveLength(1);
    const out = [new Float32Array(128).fill(1)];
    expect(p.process([], [out])).toBe(true);
    expect(out[0]!.every((s) => s === 1)).toBe(true); // ya no escribe
  });

  test('con una frecuencia que el motor no admite, avisa en vez de sonar a otra velocidad', async () => {
    for (const rate of [22050, 384000]) {
      const p = loadProcessor(rate);
      p.port.onmessage({ data: { type: 'init', bytes: wasm } });
      await tick();
      expect(p.port.posted.map((m) => m.type)).toEqual(['error']);
      expect(p.port.posted[0]).toMatchObject({ kind: 'engine' });
    }
  });

  describe('ondas de los fotogramas', () => {
    async function playing() {
      const p = loadProcessor(48000);
      p.port.onmessage({ data: { type: 'init', bytes: wasm } });
      await tick();
      const song = createSong();
      song.patterns[0]!.notes.push(createNote({ trackId: song.tracks[0]!.id, start: 0, length: 96, pitch: 72 }));
      p.port.onmessage({ data: { type: 'load', words: compilePattern(song, song.patterns[0]!.id).words } });
      p.port.onmessage({ data: { type: 'play', tick: 0 } });
      const out = [new Float32Array(800), new Float32Array(800)];
      const frames = () => p.port.posted.filter((m) => m.type === 'frame');
      return { p, frames, run: () => p.process([], [out]) };
    }

    test('si se devuelven, el hilo de audio no crea ninguna onda nueva', async () => {
      const { p, frames, run } = await playing();
      // Calentamiento: el primer fotograma ya existe.
      run();
      expect(frames()).toHaveLength(1);
      const before = created.float32;
      for (let i = 0; i < 300; i++) {
        run();
        // La ventana principal devuelve cada onda tras dibujarla.
        const last = frames().at(-1)!;
        p.port.onmessage({ data: { type: 'scopes', scopes: last.scopes } });
      }
      expect(frames().length).toBeGreaterThanOrEqual(300);
      expect(created.float32 - before).toBe(0);
    });

    test('sin devolverlas, agota la reserva y deja de enviar fotogramas sin dejar de sonar', async () => {
      const { p, frames, run } = await playing();
      for (let i = 0; i < 40; i++) expect(run()).toBe(true);
      const sent = frames().length;
      expect(sent).toBeGreaterThan(0);
      expect(sent).toBeLessThan(40);
      // Al devolver una, la siguiente la reutiliza.
      const back = frames()[0]!.scopes as Float32Array;
      p.port.onmessage({ data: { type: 'scopes', scopes: back } });
      run();
      expect(frames()).toHaveLength(sent + 1);
      expect(frames().at(-1)!.scopes).toBe(back);
      expect(p.port.posted.some((m) => m.type === 'error')).toBe(false);
    });

    test('lo que no es una onda del tamaño justo no entra en la reserva', async () => {
      const { p, frames, run } = await playing();
      for (let i = 0; i < 40; i++) run();
      const sent = frames().length;
      p.port.onmessage({ data: { type: 'scopes', scopes: new Float32Array(3) } });
      p.port.onmessage({ data: { type: 'scopes', scopes: 'x' } });
      run();
      expect(frames()).toHaveLength(sent);
    });
  });
});
