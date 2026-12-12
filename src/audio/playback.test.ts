import { describe, expect, test, vi } from 'vitest';
import { es } from '../i18n/es';
import { compilePattern } from '../song/compile';
import { createInstrument, createNote, createPattern } from '../song/factory';
import { createStudioStore } from '../song/store';
import { createPlayback, type PlayerLike, ticksToSeconds } from './playback';
import type { PlayerFrame } from './player';

vi.mock('../song/compile', async (original) => {
  const module = await original<typeof import('../song/compile')>();
  return { ...module, compilePattern: vi.fn(module.compilePattern) };
});

class FakePlayer implements PlayerLike {
  log: string[] = [];
  loads: Int32Array[] = [];
  previews: number[][] = [];
  frame: (frame: PlayerFrame) => void = () => {};
  error: (message: string) => void = () => {};
  /** Para rechazar canciones al cargarlas. */
  onLoad = () => {};
  start() {
    this.log.push('start');
    return Promise.resolve();
  }
  load(words: Int32Array) {
    this.log.push('load');
    this.loads.push(words);
    this.onLoad();
  }
  play(tick = 0) {
    this.log.push(`play ${tick}`);
  }
  pause() {
    this.log.push('pause');
  }
  resume() {
    this.log.push('resume');
  }
  seek(tick: number) {
    this.log.push(`seek ${tick}`);
  }
  stop() {
    this.log.push('stop');
  }
  sampleRate: number | null = 48_000;
  preview(...args: number[]) {
    this.log.push('preview');
    this.previews.push(args);
  }
  previewOff() {
    this.log.push('previewOff');
  }
  onFrame(callback: (frame: PlayerFrame) => void) {
    this.frame = callback;
    return () => {};
  }
  onError(callback: (message: string) => void) {
    this.error = callback;
    return () => {};
  }
  close() {
    this.log.push('close');
  }
}

function setup(hasGesture = true) {
  const players: FakePlayer[] = [];
  const studio = createStudioStore();
  const playback = createPlayback({
    createPlayer: () => {
      const player = new FakePlayer();
      players.push(player);
      return player;
    },
    studio,
    hasGesture: () => hasGesture,
  });
  const s = () => studio.getState();
  const state = () => playback.store.getState();
  const frame = (playing: boolean, tick = 0, paused = false, seeks = 0) =>
    players.at(-1)!.frame({ tick, playing, paused, seeks, scopes: [] });
  return { playback, players, player: players[0]!, studio, s, state, frame };
}

describe('cargar', () => {
  test('carga el patrón seleccionado al empezar', () => {
    const { player, s } = setup();
    expect(player.loads).toHaveLength(1);
    expect(player.loads[0]).toEqual(
      compilePattern(s().song, s().selectedPatternId, { loop: true }).words,
    );
  });

  test('recarga al editar la canción, cambiar de patrón y cambiar la repetición', () => {
    const { player, playback, s } = setup();
    const trackId = s().song.tracks[0]!.id;
    s().edit((song) => {
      song.patterns[0]!.notes.push(createNote({ trackId, start: 0, length: 24, pitch: 72 }));
      song.patterns.push(createPattern('Otro', 2));
    });
    expect(player.loads).toHaveLength(2);
    s().selectPattern(s().song.patterns[1]!.id);
    expect(player.loads).toHaveLength(3);
    expect(player.loads[2]![4]).toBe(2 * 4 * 96);
    playback.setLoop(false);
    expect(player.loads).toHaveLength(4);
    expect(player.loads[3]![9]! & 2).toBe(0);
  });

  test('nunca carga dos veces la misma canción', () => {
    const { player, playback, s } = setup();
    s().edit((song) => {
      song.title = 'Otro título';
    });
    s().selectTrack(s().song.tracks[2]!.id);
    playback.setLoop(true);
    playback.toggle();
    playback.stop();
    playback.toggle();
    expect(player.loads).toHaveLength(1);
  });

  test('no compila si no ha cambiado nada de lo que suena', () => {
    const { playback, s } = setup();
    const compiled = vi.mocked(compilePattern).mock.calls.length;
    s().selectTrack(s().song.tracks[3]!.id);
    s().selectHit(1);
    s().beginGesture();
    s().endGesture();
    s().markSaved(s().song);
    playback.preview(s().song.tracks[0]!.id, 60);
    playback.preview(s().song.tracks[0]!.id, 62);
    expect(compilePattern).toHaveBeenCalledTimes(compiled);
    s().edit((song) => void (song.bpm = 90));
    expect(compilePattern).toHaveBeenCalledTimes(compiled + 1);
  });

  test('editar mientras suena no reinicia la reproducción', () => {
    const { player, playback, s } = setup();
    playback.toggle();
    s().edit((song) => {
      song.bpm = 90;
    });
    expect(player.log.filter((entry) => entry.startsWith('play'))).toEqual(['play 0']);
    expect(player.log).not.toContain('stop');
  });
});

describe('reproducir', () => {
  test('alternar arranca desde el principio, luego pausa y luego sigue', () => {
    const { player, playback, state } = setup();
    playback.toggle();
    expect(player.log).toEqual(['load', 'start', 'play 0']);
    expect(state()).toMatchObject({ playing: true, paused: false });
    playback.toggle();
    expect(player.log.at(-1)).toBe('pause');
    expect(state()).toMatchObject({ playing: false, paused: true });
    playback.toggle();
    expect(player.log.slice(-2)).toEqual(['start', 'resume']);
    expect(player.log.filter((entry) => entry.startsWith('play'))).toEqual(['play 0']);
    expect(state()).toMatchObject({ playing: true, paused: false });
  });

  test('parar vuelve al principio, también desde la pausa, y luego se reproduce desde 0', () => {
    const { player, playback, state, frame } = setup();
    playback.toggle();
    frame(true, 120);
    playback.toggle();
    frame(false, 130, true);
    expect(playback.position().tick).toBe(130);
    playback.stop();
    expect(player.log.at(-1)).toBe('stop');
    expect(state()).toMatchObject({ playing: false, paused: false });
    expect(playback.position()).toMatchObject({ status: 'stopped', tick: 0, settled: true });
    // Reanudar sin pausa no hace nada.
    playback.resume();
    expect(player.log.at(-1)).toBe('stop');
    playback.toggle();
    expect(player.log.at(-1)).toBe('play 0');
  });

  test('pausar solo vale sonando', () => {
    const { player, playback, state } = setup();
    playback.pause();
    expect(player.log).not.toContain('pause');
    expect(state().paused).toBe(false);
  });

  test('en pausa, los cuadros de antes de pausar no cambian nada y el del motor fija la posición', () => {
    const { playback, state, frame } = setup();
    playback.toggle();
    frame(true, 100);
    playback.toggle();
    // Aún llegan cuadros de antes de que el motor se enterara de la pausa.
    frame(true, 104);
    expect(playback.position()).toMatchObject({ status: 'paused', tick: 100, settled: false });
    frame(false, 105.5, true);
    expect(playback.position()).toMatchObject({ status: 'paused', tick: 105.5, settled: true });
    frame(false, 105.5, true);
    expect(state()).toMatchObject({ playing: false, paused: true });
    // Al reanudar, un cuadro viejo de pausa no lo detiene.
    playback.toggle();
    frame(false, 105.5, true);
    expect(state().playing).toBe(true);
    frame(true, 106);
    expect(playback.position()).toMatchObject({ status: 'playing', tick: 106, settled: true });
  });

  test('sin repetir, al acabar el patrón estando reproduciendo vuelve a cero; en pausa no cuenta como final', () => {
    const { playback, state, frame } = setup();
    playback.setLoop(false);
    playback.toggle();
    frame(true, 300);
    frame(false, 0);
    expect(state()).toMatchObject({ playing: false, paused: false });
    expect(playback.position()).toMatchObject({ status: 'stopped', tick: 0 });
    playback.toggle();
    frame(true, 10);
    playback.toggle();
    frame(false, 10, true);
    expect(state().paused).toBe(true);
  });

  test('cambiar de patrón en pausa para y vuelve al principio; sonando, no', () => {
    const { player, playback, state, s } = setup();
    s().edit((song) => void song.patterns.push(createPattern('Otro', 2)));
    const [first, second] = s().song.patterns;
    playback.toggle();
    s().selectPattern(second!.id);
    expect(state().playing).toBe(true);
    s().selectPattern(first!.id);
    playback.toggle();
    s().selectPattern(second!.id);
    expect(state()).toMatchObject({ playing: false, paused: false });
    expect(player.log).toContain('stop');
    expect(playback.position().tick).toBe(0);
    // Sin pausa, elegir patrón no manda nada de parar.
    player.log = [];
    s().selectPattern(first!.id);
    expect(player.log).not.toContain('stop');
  });

  test('editar en pausa carga lo nuevo (suena al reanudar) sin reanudar ni mover nada', () => {
    const { player, playback, s, frame } = setup();
    playback.toggle();
    frame(true, 50);
    playback.toggle();
    frame(false, 50, true);
    const loads = player.loads.length;
    const trackId = s().song.tracks[0]!.id;
    s().edit((song) => {
      song.patterns[0]!.notes.push(createNote({ trackId, start: 96, length: 24, pitch: 72 }));
    });
    expect(player.loads).toHaveLength(loads + 1);
    expect(player.log.at(-1)).toBe('load');
    expect(playback.position()).toMatchObject({ status: 'paused', tick: 50 });
  });

  test('repetir se puede cambiar en pausa y llega al motor', () => {
    const { player, playback, state, frame } = setup();
    playback.toggle();
    frame(true, 50);
    playback.toggle();
    playback.setLoop(false);
    expect(player.loads.at(-1)![9]! & 2).toBe(0);
    expect(state().paused).toBe(true);
  });

  test('un fallo del motor en pausa para del todo y no se retoma al reintentar', () => {
    const { players, playback, state } = setup();
    playback.toggle();
    playback.toggle();
    players[0]!.error(es.audio.outputLost);
    expect(state()).toMatchObject({ playing: false, paused: false, error: es.audio.outputLost });
    playback.retry();
    expect(players[1]!.log).toEqual(['load', 'start']);
  });

  test('sin repetir, al acabar el patrón deja de estar en marcha', () => {
    const { playback, state, frame } = setup();
    playback.setLoop(false);
    playback.toggle();
    frame(false); // aún no ha arrancado
    expect(state().playing).toBe(true);
    frame(true, 10);
    frame(false);
    expect(state().playing).toBe(false);
  });

  test('un cuadro atrasado no vuelve a ponerlo en marcha', () => {
    const { playback, state, frame } = setup();
    playback.toggle();
    frame(true);
    playback.stop();
    frame(true);
    expect(state().playing).toBe(false);
  });

  test('los cuadros llegan a onFrame y no cambian el estado', () => {
    const { playback, frame } = setup();
    const ticks: number[] = [];
    const changes = vi.fn();
    playback.toggle();
    playback.store.subscribe(changes);
    const off = playback.onFrame((f) => ticks.push(f.tick));
    frame(true, 1);
    frame(true, 2);
    off();
    frame(true, 3);
    expect(ticks).toEqual([1, 2]);
    expect(changes).not.toHaveBeenCalled();
  });
});

describe('saltar a otro punto (seek)', () => {
  /** Un patrón de 1 compás en 4/4: 384 ticks. */
  const END = 384;

  test('parado: queda en pausa en ese punto, sin reproducir, y Detener vuelve al principio', () => {
    const { player, playback, state, frame, s } = setup();
    playback.seek(192);
    expect(player.log.at(-1)).toBe('seek 192');
    expect(player.log).not.toContain('play 0');
    expect(state()).toMatchObject({ playing: false, paused: true });
    expect(playback.position()).toMatchObject({ status: 'paused', tick: 192, seconds: ticksToSeconds(192, s().song.bpm), settled: false });
    // Cuadros de antes del salto (parado, o un tick viejo): no lo estropean.
    frame(false, 0, false, 0);
    expect(playback.position()).toMatchObject({ status: 'paused', tick: 192, settled: false });
    // El primero que lo confirma.
    frame(false, 192, true, 1);
    expect(playback.position()).toMatchObject({ status: 'paused', tick: 192, settled: true });
    // Reproducir/Pausa sigue desde ahí: reanuda, no empieza de cero.
    playback.toggle();
    expect(player.log.at(-1)).toBe('resume');
    expect(player.log.filter((entry) => entry.startsWith('play'))).toEqual([]);
    expect(state()).toMatchObject({ playing: true, paused: false });
    playback.pause();
    playback.stop();
    expect(playback.position()).toMatchObject({ status: 'stopped', tick: 0 });
    playback.seek(96);
    playback.stop();
    expect(state()).toMatchObject({ playing: false, paused: false });
    expect(playback.position().tick).toBe(0);
  });

  test('parado: arranca el motor (el salto es un gesto) y le manda la canción antes', () => {
    const { player, playback } = setup();
    playback.seek(96);
    expect(player.log).toEqual(['load', 'start', 'seek 96']);
  });

  test('en pausa: cambia el punto de pausa y reanudar sigue desde el nuevo', () => {
    const { player, playback, state, frame } = setup();
    playback.toggle();
    frame(true, 100);
    playback.toggle();
    frame(false, 105, true);
    playback.seek(250);
    expect(player.log.at(-1)).toBe('seek 250');
    expect(state()).toMatchObject({ playing: false, paused: true });
    // El cuadro de pausa anterior al salto no devuelve el cabezal al sitio viejo.
    frame(false, 105, true, 0);
    expect(playback.position()).toMatchObject({ tick: 250, settled: false });
    frame(false, 250, true, 1);
    expect(playback.position()).toMatchObject({ tick: 250, settled: true });
    playback.toggle();
    expect(player.log.slice(-2)).toEqual(['start', 'resume']);
    expect(player.log.filter((entry) => entry.startsWith('play'))).toEqual(['play 0']);
  });

  test('sonando: sigue sonando, salta al punto nuevo y no cambia de estado', () => {
    const { player, playback, state, frame } = setup();
    playback.toggle();
    frame(true, 40);
    playback.seek(300);
    expect(player.log.at(-1)).toBe('seek 300');
    expect(state()).toMatchObject({ playing: true, paused: false });
    expect(playback.position()).toMatchObject({ status: 'playing', tick: 300, settled: true });
    // Los cuadros que ya venían en camino llevan el tick viejo: se ven en el punto nuevo.
    const seen: { tick: number; playing: boolean }[] = [];
    playback.onFrame((f) => seen.push({ tick: f.tick, playing: f.playing }));
    frame(true, 44, false, 0);
    expect(seen).toEqual([{ tick: 300, playing: true }]);
    expect(playback.position().tick).toBe(300);
    frame(true, 300.5, false, 1);
    expect(seen.at(-1)).toEqual({ tick: 300.5, playing: true });
    expect(playback.position().tick).toBe(300.5);
  });

  test('varios saltos seguidos: solo vale el cuadro posterior al último', () => {
    const { playback, frame } = setup();
    playback.toggle();
    frame(true, 10);
    playback.seek(100);
    playback.seek(200);
    frame(true, 100.2, false, 1);
    expect(playback.position().tick).toBe(200);
    frame(true, 200.1, false, 2);
    expect(playback.position().tick).toBe(200.1);
  });

  test('se acota al principio y al final del patrón, y lo que no es un número va al principio', () => {
    const { player, playback } = setup();
    playback.seek(-30);
    expect(player.log.at(-1)).toBe('seek 0');
    playback.seek(END + 500);
    expect(player.log.at(-1)).toBe(`seek ${END}`);
    playback.seek(Number.NaN);
    expect(player.log.at(-1)).toBe('seek 0');
    playback.seek(Number.POSITIVE_INFINITY);
    expect(player.log.at(-1)).toBe('seek 0');
  });

  test('sin repetir, saltar sonando al final termina la reproducción como al llegar al final', () => {
    const { playback, state, frame } = setup();
    playback.setLoop(false);
    playback.toggle();
    frame(true, 40);
    playback.seek(END);
    frame(true, END, false, 1);
    // El motor, al llegar al final sin repetir, vuelve al principio y se para.
    frame(false, 0, false, 1);
    expect(state()).toMatchObject({ playing: false, paused: false });
    expect(playback.position()).toMatchObject({ status: 'stopped', tick: 0 });
  });

  test('cambiar de patrón en pausa tras un salto vuelve al principio', () => {
    const { playback, s, state } = setup();
    s().edit((song) => void song.patterns.push(createPattern('Otro', 2)));
    playback.seek(100);
    s().selectPattern(s().song.patterns[1]!.id);
    expect(state()).toMatchObject({ playing: false, paused: false });
    expect(playback.position().tick).toBe(0);
  });

  test('reintentar tras un fallo empieza a contar saltos de nuevo', () => {
    const { players, playback, frame } = setup();
    playback.seek(100);
    playback.retry();
    playback.seek(50);
    expect(players).toHaveLength(2);
    frame(false, 50, true, 0);
    expect(playback.position()).toMatchObject({ tick: 50, settled: false });
    frame(false, 50, true, 1);
    expect(playback.position()).toMatchObject({ tick: 50, settled: true });
  });
});

describe('posición del transporte', () => {
  test('da ticks, segundos, muestras y frecuencia, y la duración del patrón', () => {
    const { playback, s, frame } = setup();
    s().edit((song) => {
      song.bpm = 120;
      song.beatsPerBar = 4;
      song.patterns[0]!.bars = 2;
    });
    // 120 ppm: una negra (96 ticks) dura 0,5 s; dos compases de 4/4, 4 s.
    expect(playback.position()).toEqual({
      status: 'stopped',
      tick: 0,
      seconds: 0,
      samples: 0,
      sampleRate: 48_000,
      durationTicks: 768,
      durationSeconds: 4,
      settled: true,
    });
    playback.toggle();
    frame(true, 144);
    expect(playback.position()).toMatchObject({ status: 'playing', tick: 144, seconds: 0.75, samples: 36_000 });
    expect(playback.positionAt(96)).toMatchObject({ seconds: 0.5, samples: 24_000 });
    playback.toggle();
    frame(false, 150, true);
    expect(playback.position()).toMatchObject({ status: 'paused', tick: 150, seconds: 0.78125, samples: 37_500 });
  });

  test('sigue el tempo de ahora y la frecuencia del motor, y sin motor no inventa muestras', () => {
    const { player, playback, s } = setup();
    s().edit((song) => void (song.bpm = 60));
    expect(playback.positionAt(96).seconds).toBe(1);
    player.sampleRate = 44_100;
    expect(playback.positionAt(96)).toMatchObject({ samples: 44_100, sampleRate: 44_100 });
    player.sampleRate = null;
    expect(playback.positionAt(96)).toMatchObject({ samples: null, sampleRate: null, seconds: 1 });
    expect(ticksToSeconds(96, 240)).toBe(0.25);
  });
});

describe('escuchar', () => {
  test('una pista de melodía usa su instrumento, o el del patrón si lo tiene', () => {
    const { player, playback, s } = setup();
    const [, pad] = s().song.tracks;
    playback.preview(pad!.id, 64);
    expect(player.previews.at(-1)).toEqual([1, 1, 64, 15]);
    s().edit((song) => {
      song.patterns[0]!.overrides[pad!.id] = createInstrument('Otro', 'pulse');
    });
    playback.preview(pad!.id, 64, { velocity: 8 });
    // 3 instrumentos de pista + 3 golpes, y el del patrón detrás.
    expect(player.previews.at(-1)).toEqual([1, 6, 64, 8]);
  });

  test('en batería, la altura es la fila del kit', () => {
    const { player, playback, s } = setup();
    const noise = s().song.tracks[3]!;
    playback.preview(noise.id, 1);
    expect(player.previews.at(-1)).toEqual([3, 4, noise.kit![1]!.pitch, 15]);
    playback.preview(noise.id, 5);
    playback.preview('no existe', 60);
    expect(player.previews).toHaveLength(1);
  });

  test('un sonido de fuera se carga antes de sonar, en su índice, y con altura del chip', () => {
    const { player, playback, s } = setup();
    const noise = s().song.tracks[3]!;
    const sound = createInstrument('Explosión', 'noise');
    playback.preview(noise.id, 9, { instrument: sound });
    expect(player.log.slice(-3)).toEqual(['load', 'start', 'preview']);
    const expected = compilePattern(s().song, s().selectedPatternId, { audition: sound });
    expect(player.loads.at(-1)).toEqual(expected.words);
    expect(player.previews.at(-1)).toEqual([3, expected.auditionIndex, 9, 15]);
    playback.preview(noise.id, 9, { instrument: sound });
    expect(player.loads).toHaveLength(2);
  });

  test('un sonido de paquete se escucha con el sample que trae', () => {
    const { player, playback, s } = setup();
    const dpcm = s().song.tracks[4]!;
    const sound = createInstrument('Bongó', 'dpcm', { sampleId: 'pack:p/bongo#1' });
    const samples = { 'pack:p/bongo#1': 'AQID' };
    playback.preview(dpcm.id, 15, { instrument: sound, samples });
    const expected = compilePattern(s().song, s().selectedPatternId, { audition: sound, auditionSamples: samples });
    expect(player.loads.at(-1)).toEqual(expected.words);
    // Lleva el sample: sin él, el bloque sería distinto.
    expect(expected.words).not.toEqual(compilePattern(s().song, s().selectedPatternId, { audition: sound }).words);
    expect(player.previews.at(-1)).toEqual([4, expected.auditionIndex, 15, 15]);
  });

  test('el índice sigue a la canción cargada', () => {
    const { player, playback, s } = setup();
    const lead = s().song.tracks[0]!;
    const sound = createInstrument('Héroe', 'pulse');
    playback.preview(lead.id, 60, { instrument: sound });
    expect(player.previews.at(-1)![1]).toBe(6);
    s().edit((song) => {
      song.patterns[0]!.overrides[lead.id] = createInstrument('Otro', 'pulse');
    });
    playback.preview(lead.id, 60, { instrument: sound });
    expect(player.previews.at(-1)![1]).toBe(7);
  });

  test('un sonido suelto suena en la pista pedida si es de su canal; si no, en la primera de su canal', () => {
    const { player, playback, s } = setup();
    const [, pad] = s().song.tracks;
    const sound = createInstrument('Prueba', 'pulse');
    expect(playback.audition(sound, 72, { trackId: pad!.id })).toBe(1);
    expect(player.previews.at(-1)).toEqual([1, 6, 72, 15]);
    // La pista pedida es de otro canal: la primera de pulso.
    expect(playback.audition(sound, 72, { trackId: s().song.tracks[2]!.id })).toBe(0);
    expect(player.previews.at(-1)).toEqual([0, 6, 72, 15]);
  });

  test('sin pista de su canal suena en una pista temporal, sin tocar la canción', () => {
    const { player, playback, s } = setup();
    const song = s().song;
    s().replaceSong({ ...song, tracks: song.tracks.filter((t) => t.kind !== 'dpcm') });
    const sound = createInstrument('Golpe', 'dpcm', { sampleId: 'mio' });
    const samples = { mio: 'AQID' };
    expect(() => playback.audition(sound, 15, { samples })).not.toThrow();
    const expected = compilePattern(s().song, s().selectedPatternId, {
      audition: sound,
      auditionSamples: samples,
      auditionKind: 'dpcm',
    });
    expect(expected.auditionTrack).toBe(4);
    expect(player.loads.at(-1)).toEqual(expected.words);
    expect(player.previews.at(-1)).toEqual([4, expected.auditionIndex, 15, 15]);
    expect(s().song.tracks).toHaveLength(4);
    // Escuchar luego en una pista de verdad quita la temporal.
    playback.preview(s().song.tracks[0]!.id, 60, { instrument: createInstrument('Otro', 'pulse') });
    expect(player.loads.at(-1)![5]).toBe(4);
  });

  test('un sonido suelto no suena antes del primer gesto', () => {
    const { player, playback } = setup(false);
    expect(playback.audition(createInstrument('Prueba', 'pulse'), 60)).toBeNull();
    expect(player.previews).toEqual([]);
  });

  test('arranca el motor, pero no antes del primer gesto', () => {
    const before = setup(false);
    before.playback.preview(before.s().song.tracks[0]!.id, 60);
    expect(before.player.log).toEqual(['load']);
    const after = setup();
    after.playback.preview(after.s().song.tracks[0]!.id, 60);
    expect(after.player.log).toEqual(['load', 'start', 'preview']);
    after.playback.previewOff();
    expect(after.player.log.at(-1)).toBe('previewOff');
  });
});

describe('errores', () => {
  test('un fallo del motor para y avisa; reproducir otra vez lo borra', () => {
    const { player, playback, state } = setup();
    playback.toggle();
    player.error(es.audio.outputLost);
    expect(state()).toMatchObject({ playing: false, error: es.audio.outputLost });
    expect(player.log.at(-1)).toBe('stop');
    playback.toggle();
    expect(state()).toMatchObject({ playing: true, error: null });
  });

  test('una canción que no carga no para la anterior', () => {
    const { player, playback, state } = setup();
    playback.toggle();
    player.error(es.audio.songFailed);
    expect(state()).toMatchObject({ playing: true, error: es.audio.songFailed });
    playback.dismissError();
    expect(state().error).toBeNull();
  });

  test('tras rechazar el motor una canción, se reenvía antes de la siguiente nota', () => {
    const { player, playback, s } = setup();
    const lead = s().song.tracks[0]!;
    const sound = createInstrument('Héroe', 'pulse');
    playback.preview(lead.id, 60, { instrument: sound });
    player.error(es.audio.songFailed);
    player.log = [];
    playback.preview(lead.id, 60, { instrument: sound });
    expect(player.log).toEqual(['load', 'start', 'preview']);
    const expected = compilePattern(s().song, s().selectedPatternId, { audition: sound });
    expect(player.loads.at(-1)).toEqual(expected.words);
    expect(player.previews.at(-1)![1]).toBe(expected.auditionIndex);
    // Aceptada ya, no se vuelve a enviar.
    playback.preview(lead.id, 60, { instrument: sound });
    expect(player.log.filter((entry) => entry === 'load')).toHaveLength(1);
  });

  test('también si la rechaza en el mismo momento de cargarla', () => {
    const { player, playback, s } = setup();
    const lead = s().song.tracks[0]!;
    player.onLoad = () => player.error(es.audio.songFailed);
    s().edit((song) => void (song.bpm = 90));
    player.onLoad = () => {};
    player.log = [];
    playback.preview(lead.id, 60);
    expect(player.log).toEqual(['load', 'start', 'preview']);
  });

  test('si el motor la rechaza siempre, se reenvía una vez por acción y nunca por sí sola', async () => {
    const { player, playback, s } = setup();
    const lead = s().song.tracks[0]!;
    for (const reject of [
      () => player.error(es.audio.songFailed),
      () => void Promise.resolve().then(() => player.error(es.audio.songFailed)),
    ]) {
      player.onLoad = reject;
      player.loads = [];
      s().edit((song) => void song.bpm++);
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(player.loads).toHaveLength(1);
      playback.preview(lead.id, 60);
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(player.loads).toHaveLength(2);
    }
  });

  test('reintentar usa un reproductor nuevo y retoma lo que sonaba', () => {
    const { players, playback, state } = setup();
    playback.toggle();
    players[0]!.error(es.audio.engineFailed);
    playback.retry();
    expect(players[0]!.log.at(-1)).toBe('close');
    expect(players).toHaveLength(2);
    expect(players[1]!.log).toEqual(['load', 'start', 'play 0']);
    expect(state()).toMatchObject({ playing: true, error: null });
  });

  test('reintentar sin que sonara nada no reproduce', () => {
    const { players, playback, state } = setup();
    players[0]!.error(es.audio.engineFailed);
    playback.retry();
    expect(players[1]!.log).toEqual(['load', 'start']);
    expect(state()).toMatchObject({ playing: false, error: null });
  });

  test('los oyentes de cuadros sobreviven al reintento', () => {
    const { playback, players, frame } = setup();
    const ticks: number[] = [];
    playback.onFrame((f) => ticks.push(f.tick));
    players[0]!.error(es.audio.engineFailed);
    playback.retry();
    frame(false, 7);
    expect(ticks).toEqual([7]);
  });
});

test('al cerrar deja de seguir a la canción', () => {
  const { player, playback, s } = setup();
  playback.close();
  s().edit((song) => {
    song.bpm = 200;
  });
  expect(player.loads).toHaveLength(1);
  expect(player.log.at(-1)).toBe('close');
});
