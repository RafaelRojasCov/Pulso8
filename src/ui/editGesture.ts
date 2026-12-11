import { useEffect, useRef, useState } from 'react';
import type { StoreApi } from 'zustand/vanilla';
import { type StudioState, useStudio } from '../song/store';
import type { Song } from '../song/types';

type Recipe = (song: Song) => void;

interface Frames {
  request(run: () => void): number;
  cancel(id: number): void;
}

/** Dónde ocurre un gesto. */
export type GestureView = 'pattern' | 'roll';

/** El gesto en curso: solo hay uno a la vez, porque todos comparten el paso de deshacer. */
let current: { view: GestureView; end(): void } | null = null;

/** Dónde hay un gesto en curso, si lo hay. */
export function gestureView(): GestureView | null {
  return current?.view ?? null;
}

const browserFrames: Frames = {
  request: (run) => requestAnimationFrame(run),
  cancel: (id) => cancelAnimationFrame(id),
};

/**
 * Un gesto de edición (arrastrar una nota, pintar pasos…): como mucho una edición por cuadro
 * y un solo paso de deshacer. Las recetas sustituyen a la anterior pendiente, así que cada una
 * debe valer por sí sola y no sumar sobre la anterior.
 */
export function createEditGesture(
  studio: Pick<StoreApi<StudioState>, 'getState'> = useStudio,
  frames: Frames = browserFrames,
  view: GestureView = 'pattern',
) {
  let active = false;
  let pending: Recipe | null = null;
  let frame: number | null = null;

  const flush = () => {
    if (!pending) return;
    const recipe = pending;
    pending = null;
    studio.getState().edit(recipe);
  };
  const onFrame = () => {
    frame = null;
    if (!active || !pending) return;
    flush();
    frame = frames.request(onFrame);
  };
  const end = () => {
    if (!active) return;
    if (frame !== null) frames.cancel(frame);
    frame = null;
    flush();
    active = false;
    if (current === self) current = null;
    studio.getState().endGesture();
  };

  const self = { view, end };

  return {
    active: () => active,
    begin(): void {
      current?.end();
      current = self;
      active = true;
      studio.getState().beginGesture();
    },
    edit(recipe: Recipe): void {
      if (!active) return;
      pending = recipe;
      if (frame !== null) return;
      flush();
      frame = frames.request(onFrame);
    },
    end,
  };
}

export type EditGesture = ReturnType<typeof createEditGesture>;

/** El gesto de un componente: acaba si el componente se va o la ventana pierde el foco. */
export function useEditGesture(view: GestureView, onInterrupt: () => void): EditGesture {
  const [gesture] = useState(() => createEditGesture(useStudio, browserFrames, view));
  const interrupt = useRef(onInterrupt);
  useEffect(() => {
    interrupt.current = onInterrupt;
  });
  useEffect(() => {
    const stop = () => {
      if (!gesture.active()) return;
      gesture.end();
      interrupt.current();
    };
    window.addEventListener('blur', stop);
    return () => {
      window.removeEventListener('blur', stop);
      gesture.end();
    };
  }, [gesture]);
  return gesture;
}
