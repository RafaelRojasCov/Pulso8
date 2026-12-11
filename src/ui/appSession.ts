import { playback } from '../audio/playback';
import { es } from '../i18n/es';
import type { FilePort, Host } from '../platform/files';
import { loadHost } from '../platform';
import { createAutosave } from '../song/autosave';
import { createSession } from '../song/session';
import { useStudio } from '../song/store';
import { commitEdits } from './commitEdits';
import { fileUi } from './fileUi';

let hostLoading: Promise<Host> | null = null;
const host = () => (hostLoading ??= loadHost());

/** Los archivos de la plataforma, que se carga la primera vez que hace falta. */
export const files: FilePort = {
  open: async () => (await host()).files.open(),
  save: async (text, name, handle) => (await host()).files.save(text, name, handle),
  saveBinary: async (bytes, name) => (await host()).files.saveBinary(bytes, name),
};

export const autosave = createAutosave({
  studio: useStudio,
  onRestore: (song, dirty) => session.restore(song, dirty),
  notify: fileUi.notify,
});

export const session = createSession({
  studio: useStudio,
  files,
  stopPlayback: playback.stop,
  commitEdits,
  askUnsaved: () => fileUi.askUnsaved(useStudio.getState().song.title),
  notify: fileUi.notify,
  discardAutosave: () => autosave.clear(),
});

/** Antes de mostrar nada: recupera lo autoguardado y empieza a autoguardar. */
export async function startAutosave(): Promise<void> {
  await autosave.restore();
  autosave.start();
  // Lo que se está escribiendo solo entra en la canción al salir del campo: primero eso, luego el volcado.
  const flush = () => {
    commitEdits();
    void autosave.flush();
  };
  document.addEventListener('visibilitychange', () => document.hidden && flush());
  window.addEventListener('pagehide', flush);
  // En pagehide el documento ya se destruye y el navegador deja la escritura a medias: recargar
  // o cerrar justo después de editar perdía el cambio. En beforeunload la página sigue viva
  // mientras el navegador decide, y la escritura llega a terminar.
  window.addEventListener('beforeunload', flush);
}

/** Engancha el cierre de la ventana y los archivos que llegan de fuera. */
export async function attachHost(): Promise<void> {
  (await host()).attach({
    isDirty: () => {
      commitEdits();
      return useStudio.getState().dirty;
    },
    requestClose: () => session.requestClose(),
    beforeClose: async () => {
      // Lo pendiente del autoguardado y los guardados en curso, sin que uno estorbe al otro.
      await Promise.allSettled([autosave.flush(), session.settled()]);
    },
    openRequested: (file) => void session.openFile(file),
    openFailed: (reason) => fileUi.notify(es.file.openFailedAny(reason)),
  });
}
