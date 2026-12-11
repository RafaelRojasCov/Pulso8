import { produce } from 'immer';
import { create } from 'zustand';
import { demoSong } from './demo';
import { createSong } from './factory';
import { MAX_NOTES_PER_PATTERN } from './file';
import type { Song } from './types';

export const MAX_HISTORY = 200;

export interface StudioState {
  song: Song;
  selectedTrackId: string;
  selectedPatternId: string;
  /** Fila del kit del golpe seleccionado, si la pista seleccionada es de batería; si no, 0. */
  selectedHit: number;
  /** La canción actual no es la última guardada o cargada. */
  dirty: boolean;
  canUndo: boolean;
  canRedo: boolean;
  edit: (recipe: (draft: Song) => void) => void;
  undo: () => void;
  redo: () => void;
  /** Pone otra canción y borra el historial. `dirty` la deja como sin guardar (al recuperarla). */
  replaceSong: (song: Song, options?: { dirty?: boolean }) => void;
  /** Da por guardada `song`, la que se escribió: lo editado desde entonces sigue sin guardar. */
  markSaved: (song: Song) => void;
  beginGesture: () => void;
  endGesture: () => void;
  selectTrack: (id: string) => void;
  selectPattern: (id: string) => void;
  selectHit: (row: number) => void;
}

/** Los snapshots son inmutables, así que comparar por referencia basta. */
interface Internals {
  past: Song[];
  future: Song[];
  /** null: nada de lo que hay coincide con lo guardado. */
  saved: Song | null;
  gestureBase: Song | null;
}

/** Filas del kit de una pista: 1 en las melódicas, que solo tienen un sonido. */
function hitCount(song: Song, trackId: string): number {
  return song.tracks.find((t) => t.id === trackId)?.kit?.length ?? 1;
}

function keepSelection(song: Song, trackId: string, patternId: string, hit: number) {
  const selectedTrackId = song.tracks.some((t) => t.id === trackId) ? trackId : song.tracks[0]!.id;
  return {
    selectedTrackId,
    // Otra pista empieza en su primer golpe; la misma conserva el suyo mientras siga en el kit.
    selectedHit: selectedTrackId === trackId ? Math.min(hit, hitCount(song, trackId) - 1) : 0,
    selectedPatternId: song.patterns.some((p) => p.id === patternId)
      ? patternId
      : song.patterns[0]!.id,
  };
}

/** Por qué el almacén no hizo una edición. */
export type Refusal = 'tooManyNotes';

export interface StudioHooks {
  /** Una edición no se hizo porque la canción ya no se podría abrir ni tocar. */
  onRefused?: (reason: Refusal) => void;
}

/** ¿Cabe la canción en lo que el archivo y el motor aceptan? */
function refusalOf(song: Song): Refusal | null {
  return song.patterns.some((p) => p.notes.length > MAX_NOTES_PER_PATTERN) ? 'tooManyNotes' : null;
}

export function createStudioStore(initial: Song = createSong(), hooks: StudioHooks = {}) {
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
        ...keepSelection(song, state.selectedTrackId, state.selectedPatternId, state.selectedHit),
      });
    };

    return {
      song: initial,
      selectedTrackId: initial.tracks[0]!.id,
      selectedPatternId: initial.patterns[0]!.id,
      selectedHit: 0,
      dirty: false,
      canUndo: false,
      canRedo: false,

      edit: (recipe) => {
        const current = get().song;
        const next = produce(current, recipe);
        if (next === current) return;
        // Lo que no se podría volver a abrir no entra: así todo lo que se guarda se puede abrir.
        const refusal = refusalOf(next);
        if (refusal) {
          hooks.onRefused?.(refusal);
          return;
        }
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

      replaceSong: (song, { dirty = false } = {}) => {
        internals.past = [];
        internals.future = [];
        internals.gestureBase = null;
        internals.saved = dirty ? null : song;
        apply(song);
      },

      markSaved: (song) => {
        internals.saved = song;
        set({ dirty: get().song !== song });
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
        if (!get().song.tracks.some((t) => t.id === id)) return;
        set(id === get().selectedTrackId ? {} : { selectedTrackId: id, selectedHit: 0 });
      },
      selectPattern: (id) => {
        if (get().song.patterns.some((p) => p.id === id)) set({ selectedPatternId: id });
      },
      selectHit: (row) => {
        const { song, selectedTrackId } = get();
        if (Number.isInteger(row) && row >= 0 && row < hitCount(song, selectedTrackId)) {
          set({ selectedHit: row });
        }
      },
    };
  });
}

/** Al abrir la aplicación por primera vez: «Bosque», sin cambios pendientes. */
export const studioHooks: StudioHooks = {};
export const useStudio = createStudioStore(demoSong(), studioHooks);
