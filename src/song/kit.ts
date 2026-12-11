import type { StoreApi } from 'zustand/vanilla';
import { embedPresetSamples, presetFits } from './applyPreset';
import { newId } from './factory';
import { MAX_KIT } from './file';
import { findPreset, libraryPresets, type Preset } from './presets';
import { type StudioState, useStudio } from './store';
import type { Track } from './types';

export { MAX_KIT };

type Studio = Pick<StoreApi<StudioState>, 'getState'>;

export function canAddHit(track: Track): boolean {
  return track.kit !== null && track.kit.length < MAX_KIT;
}

/** El primer sonido de batería que el kit aún no tiene; si los tiene todos, el primero. */
export function nextHitPreset(track: Track): Preset | undefined {
  if (!track.kit) return undefined;
  const drums = libraryPresets().filter((p) => p.category === 'bateria' && presetFits(p, track));
  const used = new Set(track.kit.map((hit) => hit.name));
  return drums.find((p) => !used.has(p.instrument.name)) ?? drums[0];
}

/**
 * Añade un golpe al kit, con el sonido pedido o el siguiente de la biblioteca, en un paso de deshacer.
 * Devuelve su fila, o null si no cabe o el sonido no es para esa pista.
 */
export function addHit(trackId: string, presetId?: string, studio: Studio = useStudio): number | null {
  const { song, edit } = studio.getState();
  const track = song.tracks.find((t) => t.id === trackId);
  if (!track || !canAddHit(track)) return null;
  const preset = presetId === undefined ? nextHitPreset(track) : findPreset(presetId);
  if (!preset || !presetFits(preset, track)) return null;
  edit((draft) => {
    embedPresetSamples(draft, preset);
    draft.tracks.find((t) => t.id === trackId)!.kit!.push({
      id: newId(),
      name: preset.instrument.name,
      pitch: preset.pitch,
      instrument: structuredClone(preset.instrument),
    });
  });
  return track.kit!.length;
}

/**
 * Quita un golpe y sus notas de todos los patrones, en un paso de deshacer. Las notas de los golpes
 * siguientes se quedan con el suyo. El último golpe no se puede quitar: devuelve falso.
 */
export function removeHit(trackId: string, row: number, studio: Studio = useStudio): boolean {
  const { song, selectedTrackId, selectedHit, edit, selectHit } = studio.getState();
  const kit = song.tracks.find((t) => t.id === trackId)?.kit;
  if (!kit || kit.length < 2 || !kit[row]) return false;
  edit((draft) => {
    draft.tracks.find((t) => t.id === trackId)!.kit!.splice(row, 1);
    for (const pattern of draft.patterns) {
      pattern.notes = pattern.notes.filter((n) => n.trackId !== trackId || n.pitch !== row);
      for (const note of pattern.notes) {
        if (note.trackId === trackId && note.pitch > row) note.pitch--;
      }
    }
  });
  if (trackId === selectedTrackId && selectedHit > row) selectHit(selectedHit - 1);
  return true;
}
