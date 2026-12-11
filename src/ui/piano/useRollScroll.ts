import { type RefObject, useLayoutEffect, useRef } from 'react';
import type { Note } from '../../song/types';
import { pitchToY, type RollGeometry, tickToX } from './geometry';
import { KEYS_WIDTH, RULER_HEIGHT } from './layout';
import { zoomRoll } from './rollView';

/** Alto que se supone con el panel plegado. */
const USUAL_VIEW = 170;
const MARGIN = 48;

interface RollScrollOptions {
  scroller: RefObject<HTMLElement | null>;
  geometry: RollGeometry;
  notes: readonly Note[];
  /** Altura que se centra si no hay notas. */
  basePitch: number;
  bottom: number;
}

/** Dónde mira el piano roll: se abre en las notas, y el zoom no mueve lo que está bajo el cursor. */
export function useRollScroll({ scroller, geometry, notes, basePitch, bottom }: RollScrollOptions): void {
  /** Punto que no se mueve con el zoom, en px desde el borde de las teclas. */
  const anchor = useRef<number | null>(null);
  const { pixelsPerTick, laneHeight } = geometry;
  const before = useRef(pixelsPerTick);

  useLayoutEffect(() => {
    const view = scroller.current;
    if (!view) return;
    const pitches = notes.length > 0 ? notes.map((n) => n.pitch) : [basePitch];
    const rows = pitches.map((pitch) => pitchToY(pitch, geometry) + laneHeight / 2);
    const height = view.clientHeight > 0 ? view.clientHeight - RULER_HEIGHT - bottom : USUAL_VIEW;
    view.scrollTop = (Math.min(...rows) + Math.max(...rows) - height) / 2;
    const first = notes.length > 0 ? tickToX(Math.min(...notes.map((n) => n.start)), geometry) : 0;
    view.scrollLeft = first > view.clientWidth - KEYS_WIDTH - MARGIN ? Math.max(0, first - MARGIN) : 0;
    // Solo al abrir: después, la vista es del usuario.
  }, []);

  useLayoutEffect(() => {
    const view = scroller.current;
    const ratio = pixelsPerTick / before.current;
    before.current = pixelsPerTick;
    if (!view || ratio === 1) return;
    const x = anchor.current ?? (view.clientWidth - KEYS_WIDTH) / 2;
    anchor.current = null;
    view.scrollLeft = (view.scrollLeft + x) * ratio - x;
  }, [pixelsPerTick, scroller]);

  useLayoutEffect(() => {
    const view = scroller.current;
    if (!view) return;
    // React registra la rueda como pasiva, y así no se podría evitar el zoom de la página.
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      if (event.deltaY === 0) return;
      anchor.current = Math.max(0, event.clientX - view.getBoundingClientRect().left - KEYS_WIDTH);
      zoomRoll(event.deltaY < 0 ? 1 : -1, Math.exp(Math.min(50, Math.abs(event.deltaY)) * 0.005));
    };
    view.addEventListener('wheel', onWheel, { passive: false });
    return () => view.removeEventListener('wheel', onWheel);
  }, [scroller]);
}
