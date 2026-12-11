import { describe, expect, test, vi } from 'vitest';
import { es } from '../i18n/es';
import { compilePattern } from '../song/compile';
import { createInstrument, createNote, createPattern } from '../song/factory';
import { createStudioStore } from '../song/store';
import { createPlayback, type PlayerLike } from './playback';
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
  stop() {
    this.log.push('stop');
  }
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
  const frame = (playing: boolean, tick = 0) =>
    players.at(-1)!.frame({ tick, playing, scopes: [] });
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
  test('alternar arranca desde el principio y luego para', () => {
    const { player, playback, state } = setup();
    playback.toggle();
    expect(player.log).toEqual(['load', 'start', 'play 0']);
    expect(state().playing).toBe(true);
    playback.toggle();
    expect(player.log.at(-1)).toBe('stop');
    expect(state().playing).toBe(false);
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
