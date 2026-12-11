import { create } from 'zustand';
import type { Preset } from '../song/presets';

interface DraggedPreset {
  preset: Preset;
  onlyThisPattern: boolean;
}

/** El sonido que se está arrastrando desde la biblioteca: el navegador no deja leerlo hasta soltarlo. */
const useDrag = create<{ dragged: DraggedPreset | null }>()(() => ({ dragged: null }));

export function setDraggedPreset(dragged: DraggedPreset | null): void {
  useDrag.setState({ dragged });
}

export function useDraggedPreset(): DraggedPreset | null {
  return useDrag((s) => s.dragged);
}
