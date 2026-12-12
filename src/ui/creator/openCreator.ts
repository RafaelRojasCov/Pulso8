import { create } from 'zustand';

/** Desde dónde se abre el creador, que decide con qué empieza y adónde va lo que se aplica o guarda. */
export type CreatorSource =
  /** Un sonido nuevo, del tipo de la pista elegida. */
  | { kind: 'new' }
  /** Uno de Mis sonidos: guardar lo actualiza. */
  | { kind: 'edit'; id: string }
  /** Uno de Pulso8 o de un paquete: guardar crea uno nuevo en Mis sonidos. */
  | { kind: 'copy'; presetId: string }
  /** Lo que suena en una pista en el patrón actual: aplicar lo vuelve a escribir ahí. */
  | { kind: 'track'; trackId: string };

interface CreatorStore {
  /** null: cerrado. */
  source: CreatorSource | null;
  /** Sube cada vez que se abre: el diálogo empieza de cero aunque la fuente sea la misma. */
  session: number;
}

export const useCreator = create<CreatorStore>()(() => ({ source: null, session: 0 }));

/** Abre el creador de sonidos. */
export function openCreator(source: CreatorSource): void {
  useCreator.setState((state) => ({ source, session: state.session + 1 }));
}

export function closeCreator(): void {
  useCreator.setState({ source: null });
}
