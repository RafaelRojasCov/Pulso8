import { useStore } from 'zustand';
import { createStore, type StoreApi } from 'zustand/vanilla';
import { es } from '../i18n/es';
import { compilePattern, type Compiled } from '../song/compile';
import { type StudioState, useStudio } from '../song/store';
import type { Instrument, Song } from '../song/types';
import { isDrumKind } from '../song/types';
import { Player, type PlayerFrame } from './player';

/** Lo que se usa de `Player`; permite probar sin audio. */
export type PlayerLike = Pick<
  Player,
  'start' | 'load' | 'play' | 'stop' | 'preview' | 'previewOff' | 'onFrame' | 'onError' | 'close'
>;

export interface PlaybackState {
  playing: boolean;
  loop: boolean;
  error: string | null;
}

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
}

function sameWords(a: Int32Array, b: Int32Array): boolean {
  return a.length === b.length && a.every((word, i) => word === b[i]);
}

export function createPlayback({ createPlayer, studio, hasGesture }: PlaybackDeps) {
  const store = createStore<PlaybackState>()(() => ({ playing: false, loop: true, error: null }));
  const frameListeners = new Set<(frame: PlayerFrame) => void>();
  let audition: Instrument | undefined;
  let inputs: Inputs | null = null;
  /** Lo último enviado al motor: los índices de instrumento salen de aquí. */
  let loaded: Compiled | null = null;
  /** El motor ya confirmó que suena; hasta entonces sus cuadros son de antes de reproducir. */
  let confirmed = false;
  /** Un fallo cortó la reproducción: al reintentar se retoma. */
  let interrupted = false;
  let player = connect();

  function connect(): PlayerLike {
    const next = createPlayer();
    next.onFrame((frame) => {
      if (frame.playing) confirmed = true;
      else if (confirmed && store.getState().playing) store.setState({ playing: false });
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
      if (!store.getState().playing) return;
      interrupted = true;
      next.stop();
      store.setState({ playing: false });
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
      inputs.audition === audition;
    if (loaded && same) return loaded;
    const compiled = compilePattern(song, patternId, { audition, loop });
    const changed = !loaded || !sameWords(compiled.words, loaded.words);
    inputs = { song, patternId, loop, audition };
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
    store.setState({ playing: true, error: null });
  }

  function stop(): void {
    interrupted = false;
    player.stop();
    store.setState({ playing: false });
  }

  const unsubscribe = studio.subscribe(() => void sync());
  sync();

  return {
    store,

    /** Reproduce desde el principio o, si ya suena, para. */
    toggle(): void {
      if (store.getState().playing) stop();
      else play();
    },

    stop,

    setLoop(on: boolean): void {
      store.setState({ loop: on });
      sync();
    },

    /**
     * Toca una nota suelta hasta `previewOff`. En batería, `pitch` es la fila del kit.
     * Con `instrument` suena ese sonido, aunque no esté en la canción, y `pitch` es la altura del chip.
     */
    preview(
      trackId: string,
      pitch: number,
      { velocity = 15, instrument }: { velocity?: number; instrument?: Instrument } = {},
    ): void {
      const { tracks } = studio.getState().song;
      const index = tracks.findIndex((t) => t.id === trackId);
      const track = tracks[index];
      if (!track || !hasGesture()) return;
      if (instrument) audition = instrument;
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

    previewOff(): void {
      player.previewOff();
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
