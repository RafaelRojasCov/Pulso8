import { useStore } from 'zustand';
import { createStore, type StoreApi } from 'zustand/vanilla';
import { es } from '../i18n/es';
import { ticksToSeconds } from './clock';
import { compilePattern, type Compiled } from '../song/compile';
import { type StudioState, useStudio } from '../song/store';
import type { Instrument, Song, TrackKind } from '../song/types';
import { isDrumKind, patternTicks } from '../song/types';
import { Player, type PlayerFrame } from './player';

/** Lo que se usa de `Player`; permite probar sin audio. */
export type PlayerLike = Pick<
  Player,
  | 'start'
  | 'load'
  | 'play'
  | 'pause'
  | 'resume'
  | 'seek'
  | 'stop'
  | 'preview'
  | 'previewOff'
  | 'onFrame'
  | 'onError'
  | 'close'
  | 'sampleRate'
>;

export interface PlaybackState {
  /** Suena y avanza. */
  playing: boolean;
  /** En pausa: quieto donde estaba, sin sonido. Nunca a la vez que `playing`. */
  paused: boolean;
  loop: boolean;
  error: string | null;
}

export type TransportStatus = 'stopped' | 'playing' | 'paused';

/**
 * Dónde está la reproducción. Pensado para un reloj en pantalla: léelo con `playback.position()`
 * (o con `playback.positionAt(frame.tick)` dentro de `onFrame`).
 */
export interface TransportPosition {
  status: TransportStatus;
  /**
   * Posición dentro del patrón en ticks (96 por negra, decimales incluidos), la de la próxima
   * muestra que se va a generar. En pausa se queda quieta; tras parar es 0.
   */
  tick: number;
  /** `tick` en segundos, al tempo de la canción cargada (no depende de la frecuencia de muestreo). */
  seconds: number;
  /** `tick` en muestras: `round(seconds * sampleRate)`. null mientras el motor no está listo. */
  samples: number | null;
  /** Frecuencia del motor en Hz (la del dispositivo de audio), o null mientras no está listo. */
  sampleRate: number | null;
  /** Lo que dura el patrón, en ticks y en segundos (lo que tarda en dar una vuelta). */
  durationTicks: number;
  durationSeconds: number;
  /**
   * ¿Es ya la del motor? Es false solo en los ≲ 17 ms entre pulsar Reproducir, Pausa o Reanudar y
   * el primer fotograma que lo confirma: en ese instante `tick` es el último conocido.
   */
  settled: boolean;
}

export { ticksToSeconds };

export interface PlaybackDeps {
  createPlayer(): PlayerLike;
  studio: Pick<StoreApi<StudioState>, 'getState' | 'subscribe'>;
  /** ¿El navegador ya permite sonar? (hubo un clic o una tecla) */
  hasGesture(): boolean;
}

interface Inputs {
  song: Song;
  patternId: string;
  loop: boolean;
  audition: Instrument | undefined;
  auditionSamples: Record<string, string> | undefined;
  auditionKind: TrackKind | undefined;
}

function sameWords(a: Int32Array, b: Int32Array): boolean {
  return a.length === b.length && a.every((word, i) => word === b[i]);
}

export function createPlayback({ createPlayer, studio, hasGesture }: PlaybackDeps) {
  const store = createStore<PlaybackState>()(() => ({
    playing: false,
    paused: false,
    loop: true,
    error: null,
  }));
  const frameListeners = new Set<(frame: PlayerFrame) => void>();
  const seekListeners = new Set<(tick: number) => void>();
  let audition: Instrument | undefined;
  /** Samples que trae el sonido que se escucha (uno de un paquete aún no puesto en la canción). */
  let auditionSamples: Record<string, string> | undefined;
  /** Canal de la pista temporal con la que se escucha un sonido de un tipo que la canción no tiene. */
  let auditionKind: TrackKind | undefined;
  let inputs: Inputs | null = null;
  /** Lo último enviado al motor: los índices de instrumento salen de aquí. */
  let loaded: Compiled | null = null;
  /** El motor ya confirmó que suena; hasta entonces sus cuadros son de antes de reproducir. */
  let confirmed = false;
  /** Última posición que dio el motor (o 0 tras parar). */
  let lastTick = 0;
  /** Patrón de la última sincronización: cambiar de patrón en pausa vuelve al principio. */
  let lastPatternId = studio.getState().selectedPatternId;
  /** Un fallo cortó la reproducción: al reintentar se retoma. */
  let interrupted = false;
  /** Saltos enviados al motor y adónde fue el último: los fotogramas anteriores a él traen un tick viejo. */
  let seeksSent = 0;
  let seekTarget = 0;
  let player = connect();

  function connect(): PlayerLike {
    const next = createPlayer();
    seeksSent = 0;
    next.onFrame((frame) => {
      const state = store.getState();
      if (frame.seeks < seeksSent) {
        // Es de antes del último salto: el motor aún no lo había recibido. Se enseña ya el punto
        // nuevo en vez de volver un instante al viejo.
        const shown = { ...frame, tick: seekTarget, playing: state.playing, paused: state.paused };
        for (const listener of [...frameListeners]) listener(shown);
        return;
      }
      if (state.paused) {
        // Los cuadros de antes de pausar (playing) son viejos: solo vale el que dice «en pausa».
        if (frame.paused) {
          confirmed = true;
          lastTick = frame.tick;
        }
      } else if (state.playing) {
        if (frame.playing) {
          confirmed = true;
          lastTick = frame.tick;
        } else if (confirmed) {
          // Sin repetir, llegó al final: el motor ya volvió al principio.
          lastTick = frame.tick;
          store.setState({ playing: false });
        }
      } else if (!frame.playing && !frame.paused) {
        lastTick = frame.tick;
      }
      for (const listener of [...frameListeners]) listener(frame);
    });
    next.onError((message) => {
      store.setState({ error: message });
      if (message === es.audio.songFailed) {
        // El motor sigue con la canción anterior: lo enviado ya no dice qué tiene cargado.
        // Se reenvía con la próxima acción, no aquí: si la rechaza siempre, sería un bucle.
        inputs = null;
        loaded = null;
        return;
      }
      const { playing, paused } = store.getState();
      if (!playing && !paused) return;
      // Pausado, retomar sería empezar de cero: no hay nada que retomar.
      interrupted = playing;
      next.stop();
      lastTick = 0;
      store.setState({ playing: false, paused: false });
    });
    return next;
  }

  /** Pone al motor al día con la canción; no envía nada si no ha cambiado. */
  function sync(): Compiled {
    const { song, selectedPatternId: patternId } = studio.getState();
    const { loop } = store.getState();
    const same =
      inputs !== null &&
      inputs.song === song &&
      inputs.patternId === patternId &&
      inputs.loop === loop &&
      inputs.audition === audition &&
      inputs.auditionSamples === auditionSamples &&
      inputs.auditionKind === auditionKind;
    if (loaded && same) return loaded;
    const compiled = compilePattern(song, patternId, { audition, auditionSamples, auditionKind, loop });
    const changed = !loaded || !sameWords(compiled.words, loaded.words);
    inputs = { song, patternId, loop, audition, auditionSamples, auditionKind };
    loaded = compiled;
    // Lo último: `load` puede avisar de un fallo en el acto y olvidar lo recién anotado.
    if (changed) player.load(compiled.words);
    return compiled;
  }

  function start(): void {
    void player.start();
  }

  function play(): void {
    start();
    confirmed = false;
    interrupted = false;
    player.play(0);
    store.setState({ playing: true, paused: false, error: null });
  }

  /** Se queda donde está, sin sonido. */
  function pause(): void {
    if (!store.getState().playing) return;
    confirmed = false;
    player.pause();
    store.setState({ playing: false, paused: true });
  }

  /** Sigue desde donde se pausó, con lo editado entretanto. */
  function resume(): void {
    if (!store.getState().paused) return;
    start();
    confirmed = false;
    interrupted = false;
    sync();
    player.resume();
    store.setState({ playing: true, paused: false, error: null });
  }

  /**
   * Lleva la reproducción a `tick` (se acota al patrón). Parado, queda en pausa ahí; en pausa,
   * cambia el punto de pausa; sonando, el motor se calla con un fundido corto y sigue desde ahí
   * (volviendo a disparar las notas que cubren el punto, como al reanudar).
   */
  function seek(tick: number): void {
    const { playing, paused } = store.getState();
    sync();
    const target = Math.min(Math.max(Number.isFinite(tick) ? tick : 0, 0), positionAt(0).durationTicks);
    start();
    interrupted = false;
    seeksSent += 1;
    seekTarget = target;
    lastTick = target;
    player.seek(target);
    if (!playing) {
      // Hasta que el motor lo confirme, sus cuadros son de antes del salto.
      confirmed = false;
      if (!paused) store.setState({ playing: false, paused: true, error: null });
    }
    for (const listener of [...seekListeners]) listener(target);
  }

  function stop(): void {
    interrupted = false;
    player.stop();
    // El motor vuelve al principio al parar: no hace falta esperar a su cuadro.
    lastTick = 0;
    confirmed = true;
    store.setState({ playing: false, paused: false });
  }

  function positionAt(tick: number): TransportPosition {
    const { playing, paused } = store.getState();
    // Lo cargado en el motor; si no se sabe (un fallo lo olvidó), lo de la canción abierta.
    const song = inputs?.song ?? studio.getState().song;
    const patternId = inputs?.patternId ?? studio.getState().selectedPatternId;
    const pattern = song.patterns.find((p) => p.id === patternId);
    const durationTicks = pattern ? patternTicks(pattern, song.beatsPerBar) : 0;
    const seconds = ticksToSeconds(tick, song.bpm);
    const sampleRate = player.sampleRate;
    return {
      status: playing ? 'playing' : paused ? 'paused' : 'stopped',
      tick,
      seconds,
      samples: sampleRate === null ? null : Math.round(seconds * sampleRate),
      sampleRate,
      durationTicks,
      durationSeconds: ticksToSeconds(durationTicks, song.bpm),
      settled: (!playing && !paused) || confirmed,
    };
  }

  const unsubscribe = studio.subscribe(() => {
    // Otro patrón es otro tiempo: en pausa, se vuelve al principio.
    const { selectedPatternId } = studio.getState();
    if (selectedPatternId !== lastPatternId) {
      lastPatternId = selectedPatternId;
      if (store.getState().paused) stop();
    }
    sync();
  });
  sync();

  return {
    store,

    /** Reproduce desde el principio; si suena, pausa; si está en pausa, sigue. */
    toggle(): void {
      const { playing, paused } = store.getState();
      if (playing) pause();
      else if (paused) resume();
      else play();
    },

    pause,
    resume,
    seek,

    /** Para y vuelve al principio del patrón; también desde la pausa. */
    stop,

    /**
     * Dónde está la reproducción ahora (ver `TransportPosition`). Barato: se puede llamar en cada
     * cuadro. Dentro de `onFrame`, mejor `positionAt(frame.tick)`, que usa el tick del cuadro.
     */
    position(): TransportPosition {
      return positionAt(lastTick);
    },

    /** Lo mismo que `position()` para un tick dado, con el estado y el tempo de ahora. */
    positionAt,

    setLoop(on: boolean): void {
      store.setState({ loop: on });
      sync();
    },

    /**
     * Toca una nota suelta hasta `previewOff`. En batería, `pitch` es la fila del kit.
     * Con `instrument` suena ese sonido, aunque no esté en la canción, y `pitch` es la altura del chip;
     * `samples` son los que trae ese sonido, si es de un paquete.
     */
    preview(
      trackId: string,
      pitch: number,
      {
        velocity = 15,
        instrument,
        samples,
      }: { velocity?: number; instrument?: Instrument; samples?: Record<string, string> } = {},
    ): void {
      const { tracks } = studio.getState().song;
      const index = tracks.findIndex((t) => t.id === trackId);
      const track = tracks[index];
      if (!track || !hasGesture()) return;
      if (instrument) {
        audition = instrument;
        auditionSamples = samples;
        auditionKind = undefined;
      }
      const compiled = sync();
      let sound = compiled.trackInstrument[index]!;
      let chipPitch = pitch;
      if (instrument) {
        sound = compiled.auditionIndex;
      } else if (isDrumKind(track.kind)) {
        const hit = track.kit?.[pitch];
        if (!hit) return;
        sound = compiled.kitInstrument[index]![pitch]!;
        chipPitch = hit.pitch;
      }
      start();
      player.preview(index, sound, chipPitch, velocity);
    },

    /**
     * Toca un sonido suelto hasta `previewOff`, con `pitch` como altura del chip. Suena en la pista
     * `trackId` si es de su canal; si no, en la primera de su canal; y si la canción no tiene
     * ninguna, en una pista temporal que solo existe en lo que se compila para escuchar (la
     * canción no cambia). Devuelve la pista en la que suena: su índice, `tracks.length` si es la
     * temporal, o null si no pudo sonar (sin gesto o sin sitio para la temporal).
     */
    audition(
      instrument: Instrument,
      pitch: number,
      { velocity = 15, samples, trackId }: { velocity?: number; samples?: Record<string, string>; trackId?: string } = {},
    ): number | null {
      if (!hasGesture()) return null;
      const { tracks } = studio.getState().song;
      const preferred = tracks.findIndex((t) => t.id === trackId && t.kind === instrument.kind);
      const index = preferred >= 0 ? preferred : tracks.findIndex((t) => t.kind === instrument.kind);
      audition = instrument;
      auditionSamples = samples;
      auditionKind = index < 0 ? instrument.kind : undefined;
      const compiled = sync();
      const track = index >= 0 ? index : compiled.auditionTrack;
      if (track < 0) return null;
      start();
      player.preview(track, compiled.auditionIndex, pitch, velocity);
      return track;
    },

    previewOff(): void {
      player.previewOff();
    },

    /** Avisa de cada salto (`seek`) con el tick al que fue, ya acotado. */
    onSeek(callback: (tick: number) => void): () => void {
      seekListeners.add(callback);
      return () => seekListeners.delete(callback);
    },

    /** Posición y ondas, unas 60 veces por segundo. No guardar en estado de React. */
    onFrame(callback: (frame: PlayerFrame) => void): () => void {
      frameListeners.add(callback);
      return () => frameListeners.delete(callback);
    },

    /** Prepara el motor para que la primera nota suene sin espera. */
    start,

    /** Empieza de cero con un reproductor nuevo: el anterior puede haber quedado inservible. */
    retry(): void {
      const resume = interrupted;
      player.close();
      player = connect();
      loaded = null;
      store.setState({ playing: false, error: null });
      sync();
      if (resume) play();
      else start();
    },

    dismissError(): void {
      store.setState({ error: null });
    },

    close(): void {
      unsubscribe();
      frameListeners.clear();
      seekListeners.clear();
      player.close();
    },
  };
}

/** La única puerta de la interfaz al sonido. */
export const playback = createPlayback({
  createPlayer: () => new Player(),
  studio: useStudio,
  hasGesture: () => globalThis.navigator?.userActivation?.hasBeenActive ?? true,
});

export function usePlayback(): PlaybackState {
  return useStore(playback.store);
}

import.meta.hot?.dispose(() => playback.close());
