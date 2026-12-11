import { type RefObject, useEffect, useLayoutEffect, useRef } from 'react';
import { playback } from '../audio/playback';
import { type GestureView, gestureView } from './editGesture';
import { scrub } from './scrub';

/** Lo que se ve a la izquierda del cabezal tras pasar página, en px. */
const MARGIN = 24;

/**
 * Dónde hay que desplazar la vista para que se vea el cabezal, que está en `x`; null si ya se ve.
 * Pasa una página entera en vez de moverse sin parar.
 */
export function followScroll(x: number, scrollLeft: number, visible: number): number | null {
  if (visible <= 0 || (x >= scrollLeft && x < scrollLeft + visible)) return null;
  return Math.max(0, x - Math.min(MARGIN, visible / 4));
}

interface FollowOptions {
  scroller: RefObject<HTMLElement | null>;
  view: GestureView;
  pixelsPerTick: number;
  /** Ancho de la columna fija de la izquierda. */
  fixed: number;
  /** Ancho del contenido y de la ventana: si cambian, el desplazamiento no es cosa del usuario. */
  width: number;
  viewport: number;
  /** ¿Sigue al cabezal? Deja de hacerlo si el usuario mueve la vista o edita, hasta volver a reproducir. */
  following: RefObject<boolean>;
}

/** Al reproducir, la vista sigue al cabezal, sin pasar por React. */
export function useFollowPlayhead({ scroller, view, pixelsPerTick, fixed, width, viewport, following }: FollowOptions): void {
  /** Dónde se dejó la vista: si está en otro sitio, la ha movido el usuario. */
  const left = useRef(0);

  useLayoutEffect(() => {
    left.current = scroller.current?.scrollLeft ?? 0;
  }, [scroller, pixelsPerTick, width, viewport]);

  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const onScroll = () => {
      if (Math.abs(element.scrollLeft - left.current) <= 1) return;
      left.current = element.scrollLeft;
      following.current = false;
    };
    element.addEventListener('scroll', onScroll);
    const offFrame = playback.onFrame(({ tick, playing }) => {
      if (!playing) return;
      if (gestureView() === view) following.current = false;
      if (!following.current) return;
      const next = followScroll(tick * pixelsPerTick, element.scrollLeft, element.clientWidth - fixed);
      if (next === null) return;
      element.scrollLeft = next;
      left.current = element.scrollLeft;
    });
    const offStart = playback.store.subscribe((now, before) => {
      if (now.playing && !before.playing) following.current = true;
    });
    // Mover el cabezal a mano (clic, arrastre o teclado) lo lleva a la vista, como al reproducir.
    // Mientras se arrastra no: la página saltaría bajo el ratón y el cabezal se iría al final.
    const goTo = (tick: number) => {
      following.current = true;
      const next = followScroll(tick * pixelsPerTick, element.scrollLeft, element.clientWidth - fixed);
      if (next === null) return;
      element.scrollLeft = next;
      left.current = element.scrollLeft;
    };
    const offSeek = playback.onSeek((tick) => {
      if (scrub.getState().tick === null) goTo(tick);
    });
    const offScrub = scrub.subscribe((now, before) => {
      if (before.tick !== null && now.tick === null) goTo(playback.position().tick);
    });
    return () => {
      element.removeEventListener('scroll', onScroll);
      offFrame();
      offStart();
      offSeek();
      offScrub();
    };
  }, [scroller, view, pixelsPerTick, fixed, following]);
}
