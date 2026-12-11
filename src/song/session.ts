import type { StoreApi } from 'zustand/vanilla';
import { es } from '../i18n/es';
import { type FilePort, type OpenedFile, songFileName } from '../platform/files';
import { createSong } from './factory';
import { parseSong, serializeSong } from './file';
import type { StudioState } from './store';
import type { Song } from './types';

export type UnsavedChoice = 'save' | 'discard' | 'cancel';

export interface SessionDeps {
  studio: Pick<StoreApi<StudioState>, 'getState'>;
  files: FilePort;
  stopPlayback(): void;
  /** Confirma el texto que se está escribiendo, para que entre en lo que se guarda. */
  commitEdits(): void;
  /** Pregunta Guardar, No guardar o Cancelar. */
  askUnsaved(): Promise<UnsavedChoice>;
  notify(message: string): void;
  /** Se cierra sin guardar: el autoguardado ya no sirve. */
  discardAutosave(): void | Promise<void>;
}

function reasonOf(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return typeof error === 'string' && error ? error : es.file.unknownError;
}

/** Guardar, abrir y crear canciones. Sin React: lo usa la interfaz y lo prueban los tests. */
export function createSession(deps: SessionDeps) {
  const { studio, files } = deps;
  /** Dónde se guardó o de dónde se abrió la canción actual; null si aún no tiene archivo. */
  let handle: unknown = null;
  let saves: Promise<unknown> = Promise.resolve();
  /** Sube cada vez que se pone otra canción: un guardado de la anterior ya no puede tocar nada. */
  let generation = 0;
  /** Hay una pregunta o una apertura a medias: no se empieza otra. */
  let busy = false;

  async function writeSong(forceAsk: boolean, requested: number): Promise<boolean> {
    // Pedido para otra canción que ya no está: no hay nada que guardar.
    if (requested !== generation) return false;
    deps.commitEdits();
    // Lo que se guarda y lo que se da por guardado es esta misma canción.
    const song = studio.getState().song;
    let result: unknown;
    try {
      result = await files.save(
        serializeSong(song),
        songFileName(song.title),
        forceAsk || handle === null ? undefined : handle,
      );
    } catch (error) {
      if (requested === generation) deps.notify(es.file.saveFailed(reasonOf(error)));
      return false;
    }
    if (result === null || result === undefined) return false;
    // La canción cambió mientras se escribía: ese archivo no es el de la actual.
    if (requested !== generation) return false;
    handle = result;
    studio.getState().markSaved(song);
    return true;
  }

  /** Los guardados se hacen de uno en uno, en el orden pedido. */
  function save(forceAsk: boolean): Promise<boolean> {
    const requested = generation;
    const run = saves.then(() => writeSong(forceAsk, requested));
    saves = run.catch(() => {});
    return run;
  }

  /** ¿Se puede seguir con lo que iba a reemplazar la canción? Pregunta si hay cambios. */
  async function canReplace(): Promise<boolean> {
    deps.commitEdits();
    if (!studio.getState().dirty) return true;
    const choice = await deps.askUnsaved();
    if (choice === 'cancel') return false;
    if (choice === 'discard') return true;
    if (!(await save(false))) return false;
    // Si algo cambió mientras se guardaba, esos cambios no están en el archivo.
    return !studio.getState().dirty;
  }

  /** Corre `action` si no hay otra pregunta abierta. */
  async function exclusive<T>(action: () => Promise<T>, otherwise: T): Promise<T> {
    if (busy) return otherwise;
    busy = true;
    try {
      return await action();
    } finally {
      busy = false;
    }
  }

  function replace(song: Song, next: unknown, dirty = false): void {
    generation += 1;
    deps.stopPlayback();
    handle = next;
    studio.getState().replaceSong(song, { dirty });
  }

  async function loadFile(file: OpenedFile): Promise<void> {
    const parsed = parseSong(file.text);
    if (!parsed.ok) {
      deps.notify(parsed.reason === 'newer' ? es.file.newer(file.name) : es.file.damaged(file.name));
      return;
    }
    if (!(await canReplace())) return;
    replace(parsed.song, file.handle);
  }

  return {
    save: () => save(false),

    /** Termina cuando acaban los guardados en curso (sirve a quien va a cerrar). */
    settled: () => saves.then(() => {}),
    saveAs: () => save(true),

    newSong: () =>
      exclusive(async () => {
        if (await canReplace()) replace(createSong(), null);
      }, undefined),

    open: () =>
      exclusive(async () => {
        let file: OpenedFile | null;
        try {
          file = await files.open();
        } catch (error) {
          deps.notify(es.file.openFailedAny(reasonOf(error)));
          return;
        }
        if (file) await loadFile(file);
      }, undefined),

    /** Un archivo que llega de fuera, ya leído (doble clic en el sistema). */
    openFile: (file: OpenedFile) => exclusive(() => loadFile(file), undefined),

    /** Para el cierre de la ventana: true si se puede cerrar. */
    requestClose: () =>
      exclusive(async () => {
        deps.commitEdits();
        if (!studio.getState().dirty) return true;
        const choice = await deps.askUnsaved();
        if (choice === 'cancel') return false;
        if (choice === 'save') return (await save(false)) && !studio.getState().dirty;
        await deps.discardAutosave();
        return true;
      }, false),

    /** Pone la canción rescatada del autoguardado. */
    restore: (song: Song, dirty: boolean) => replace(song, null, dirty),
  };
}

export type Session = ReturnType<typeof createSession>;
