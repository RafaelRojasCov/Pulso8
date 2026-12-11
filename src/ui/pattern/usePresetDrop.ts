import { type DragEvent, useState } from 'react';
import { PRESET_MIME, presetFits } from '../../song/applyPreset';
import type { Track } from '../../song/types';
import { setDraggedPreset, useDraggedPreset } from '../presetDrag';

/** Hace de un elemento un sitio donde soltar sonidos de la biblioteca. */
export function usePresetDrop(
  track: Track,
  onDrop: (presetId: string, onlyThisPattern: boolean) => void,
) {
  const dragged = useDraggedPreset();
  const [inside, setInside] = useState(false);
  const refused = dragged !== null && !presetFits(dragged.preset, track);

  return {
    /** Se arrastra un sonido que no cabe en esta pista. */
    refused,
    /** El sonido está justo encima. */
    over: inside && dragged !== null,
    handlers: {
      onDragOver: (event: DragEvent) => {
        if (!event.dataTransfer.types.includes(PRESET_MIME)) return;
        event.stopPropagation();
        setInside(true);
        // Sin `preventDefault`, el navegador ya muestra que aquí no se puede soltar.
        if (refused) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'copy';
      },
      onDragLeave: (event: DragEvent) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setInside(false);
      },
      onDrop: (event: DragEvent) => {
        const presetId = event.dataTransfer.getData(PRESET_MIME);
        setInside(false);
        if (!presetId) return;
        event.preventDefault();
        event.stopPropagation();
        onDrop(presetId, dragged?.onlyThisPattern ?? false);
        setDraggedPreset(null);
      },
    },
  };
}
