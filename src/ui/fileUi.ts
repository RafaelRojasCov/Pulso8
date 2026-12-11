import { create } from 'zustand';
import type { UnsavedChoice } from '../song/session';

interface FileUiState {
  /** Aviso sobre archivos, autoguardado o límites de la canción; null = ninguno. */
  message: string | null;
  /** La pregunta «¿Guardar los cambios?» abierta, con el nombre de la canción. */
  unsaved: { title: string; resolve: (choice: UnsavedChoice) => void } | null;
}

export const useFileUi = create<FileUiState>()(() => ({ message: null, unsaved: null }));

/** Lo que la interfaz de archivos ofrece al resto, fuera de React. */
export const fileUi = {
  notify(message: string): void {
    useFileUi.setState({ message });
  },

  dismiss(): void {
    useFileUi.setState({ message: null });
  },

  /** Abre la pregunta y espera la respuesta. Una pregunta nueva cancela la anterior. */
  askUnsaved(title: string): Promise<UnsavedChoice> {
    useFileUi.getState().unsaved?.resolve('cancel');
    return new Promise((resolve) => {
      useFileUi.setState({
        unsaved: {
          title,
          resolve: (choice) => {
            useFileUi.setState({ unsaved: null });
            resolve(choice);
          },
        },
      });
    });
  },
};
