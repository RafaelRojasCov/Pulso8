import { produce } from 'immer';
import { create } from 'zustand';
import { createSong } from './factory';
import type { Song } from './types';

export const MAX_HISTORY = 200;

export interface StudioState {
  song: Song;
  selectedTrackId: string;
  selectedPatternId: string;
  /** La canción actual no es la última guardada o cargada. */
  dirty: boolean;
  canUndo: boolean;
  canRedo: boolean;
  edit: (recipe: (draft: Song) => void) => void;
  undo: () => void;
  redo: () => void;
  replaceSong: (song: Song) => void;
  markSaved: () => void;
  beginGesture: () => void;
  endGesture: () => void;
  selectTrack: (id: string) => void;
  selectPattern: (id: string) => void;
}

/** Los snapshots son inmutables, así que comparar por referencia basta. */
interface Internals {
  past: Song[];
  future: Song[];
  saved: Song;
  gestureBase: Song | null;
}

function keepSelection(song: Song, trackId: string, patternId: string) {
  return {
    selectedTrackId: song.tracks.some((t) => t.id === trackId) ? trackId : song.tracks[0]!.id,
    selectedPatternId: song.patterns.some((p) => p.id === patternId)
      ? patternId
      : song.patterns[0]!.id,
  };
}

export function createStudioStore(initial: Song = createSong()) {
  const internals: Internals = { past: [], future: [], saved: initial, gestureBase: null };

  return create<StudioState>()((set, get) => {
    /** Aplica una canción nueva con el historial ya actualizado. */
    const apply = (song: Song) => {
      const state = get();
      set({
        song,
        dirty: song !== internals.saved,
        canUndo: internals.past.length > 0,
        canRedo: internals.future.length > 0,
        ...keepSelection(song, state.selectedTrackId, state.selectedPatternId),
      });
    };

    return {
      song: initial,
      selectedTrackId: initial.tracks[0]!.id,
      selectedPatternId: initial.patterns[0]!.id,
      dirty: false,
      canUndo: false,
      canRedo: false,

      edit: (recipe) => {
        const current = get().song;
        const next = produce(current, recipe);
        if (next === current) return;
        if (internals.gestureBase === null) {
          internals.past.push(current);
          if (internals.past.length > MAX_HISTORY) internals.past.shift();
          internals.future = [];
        }
        apply(next);
      },

      undo: () => {
        if (internals.gestureBase !== null) return;
        const previous = internals.past.pop();
        if (previous === undefined) return;
        internals.future.push(get().song);
        apply(previous);
      },

      redo: () => {
        if (internals.gestureBase !== null) return;
        const next = internals.future.pop();
        if (next === undefined) return;
        internals.past.push(get().song);
        apply(next);
      },

      replaceSong: (song) => {
        internals.past = [];
        internals.future = [];
        internals.gestureBase = null;
        internals.saved = song;
        apply(song);
      },

      markSaved: () => {
        internals.saved = get().song;
        set({ dirty: false });
      },

      beginGesture: () => {
        internals.gestureBase ??= get().song;
      },

      endGesture: () => {
        const base = internals.gestureBase;
        internals.gestureBase = null;
        if (base === null || base === get().song) return;
        internals.past.push(base);
        if (internals.past.length > MAX_HISTORY) internals.past.shift();
        internals.future = [];
        apply(get().song);
      },

      selectTrack: (id) => {
        if (get().song.tracks.some((t) => t.id === id)) set({ selectedTrackId: id });
      },
      selectPattern: (id) => {
        if (get().song.patterns.some((p) => p.id === id)) set({ selectedPatternId: id });
      },
    };
  });
}

export const useStudio = createStudioStore();
