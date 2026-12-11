/**
 * El menú contextual del sistema (en el navegador, «Recargar», «Inspeccionar»…) no sirve en una
 * aplicación de música: el clic derecho es para las acciones propias de la app. Se bloquea en toda
 * la interfaz, salvo en los campos de texto, donde el menú nativo sirve para copiar, pegar y corregir.
 */

/** Lo que hace falta saber de un elemento para decidir. */
export interface ContextTarget {
  tagName: string;
  /** Solo para `<input>`: su tipo. */
  type?: string;
  /** Es o está dentro de un elemento `contenteditable`. */
  editable: boolean;
}

/** Tipos de `<input>` que son texto escrito a mano. Los de número, color, rango o fecha no. */
const TEXT_INPUT_TYPES = new Set(['', 'text', 'search', 'url', 'tel', 'email', 'password']);

/** ¿Deja este elemento el menú nativo? Solo los campos de texto editables. */
export function keepsNativeContextMenu({ tagName, type = '', editable }: ContextTarget): boolean {
  if (editable) return true;
  const tag = tagName.toUpperCase();
  if (tag === 'TEXTAREA') return true;
  return tag === 'INPUT' && TEXT_INPUT_TYPES.has(type.toLowerCase());
}

/**
 * Bloquea el menú contextual nativo en `target` (por defecto, el documento). Un único escucha en
 * fase de captura: llega antes que cualquier otro, y los elementos que quieran un clic derecho propio
 * siguen recibiendo sus eventos de puntero, que no se ven afectados por `preventDefault`.
 * Devuelve la función que lo quita.
 */
export function blockNativeContextMenu(target: Document = document): () => void {
  const onContextMenu = (event: Event) => {
    const element = event.target instanceof Element ? event.target : null;
    if (!element) return;
    const keeps = keepsNativeContextMenu({
      tagName: element.tagName,
      type: element instanceof HTMLInputElement ? element.type : undefined,
      editable: !!element.closest('[contenteditable]:not([contenteditable="false"])'),
    });
    if (!keeps) event.preventDefault();
  };
  target.addEventListener('contextmenu', onContextMenu, true);
  return () => target.removeEventListener('contextmenu', onContextMenu, true);
}
