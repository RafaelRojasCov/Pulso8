/** Rectángulo en coordenadas de la ventana (lo que da getBoundingClientRect). */
export interface Box {
  top: number;
  bottom: number;
  left: number;
  width: number;
}

export interface Placement {
  side: 'below' | 'above';
  top: number;
  left: number;
  maxHeight: number;
  maxWidth: number;
  minWidth: number;
}

/** Alto máximo de una lista antes de que se desplace. */
export const MAX_LIST_HEIGHT = 288;
/** Separación entre el botón y la lista. */
export const GAP = 4;
/** Margen que la lista deja siempre hasta el borde de la ventana. */
export const EDGE = 8;
/** Alto mínimo útil si el botón está pegado a un borde. */
const MIN_HEIGHT = 64;

/**
 * Dónde poner una lista junto a su botón sin que se salga de la ventana: abajo si cabe
 * (o si abajo hay más sitio que arriba), si no arriba; se acorta y se desplaza si no cabe
 * entera, y en horizontal se empuja hacia dentro. `content` es lo que mediría sin límites.
 */
export function placeList(
  anchor: Box,
  content: { width: number; height: number },
  viewport: { width: number; height: number },
): Placement {
  const below = viewport.height - anchor.top - (anchor.bottom - anchor.top) - GAP - EDGE;
  const above = anchor.top - GAP - EDGE;
  const wanted = Math.min(content.height, MAX_LIST_HEIGHT);
  const side = wanted <= below || below >= above ? 'below' : 'above';
  const room = Math.max(MIN_HEIGHT, side === 'below' ? below : above);
  const maxHeight = Math.min(MAX_LIST_HEIGHT, room);
  const height = Math.min(content.height, maxHeight);

  const maxWidth = Math.max(0, viewport.width - 2 * EDGE);
  const width = Math.min(Math.max(content.width, anchor.width), maxWidth);
  const left = Math.max(EDGE, Math.min(anchor.left, viewport.width - EDGE - width));
  const top = side === 'below' ? anchor.bottom + GAP : Math.max(EDGE, anchor.top - GAP - height);

  return { side, top: Math.round(top), left: Math.round(left), maxHeight: Math.floor(maxHeight), maxWidth, minWidth: anchor.width };
}
