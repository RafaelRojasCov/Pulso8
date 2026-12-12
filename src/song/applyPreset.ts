import type { StoreApi } from 'zustand/vanilla';
import { findPreset, type Preset } from './presets';
import { type StudioState, useStudio } from './store';
import type { Song, Track } from './types';

/** Tipo de dato de un preset arrastrado desde la biblioteca; su valor es el id del preset. */
export const PRESET_MIME = 'application/x-pulso8-preset';

/** ¿Sirve este sonido para esta pista? Cada tipo de sonido va en su canal. */
export function presetFits(preset: Pick<Preset, 'instrument'>, track: Pick<Track, 'kind'>): boolean {
  return preset.instrument.kind === track.kind;
}

/**
 * Copia en la canción los samples que trae el sonido (los de un paquete): así suena igual en otro
 * equipo y aunque se desinstale el paquete. Va dentro de la misma edición que pone el sonido.
 */
export function embedPresetSamples(song: Song, preset: Pick<Preset, 'samples'>): void {
  for (const [id, data] of Object.entries(preset.samples ?? {})) song.samples[id] = data;
}

interface ApplyOptions {
  trackId: string;
  /** Fila del kit, en pistas de batería. Sin ella, el golpe seleccionado si la pista lo está; si no, el primero. */
  hit?: number;
  /** En pistas melódicas: solo para el patrón seleccionado, no para toda la pista. */
  onlyThisPattern?: boolean;
}

/**
 * Pone un sonido de la biblioteca en una pista (o en un golpe de su kit), en un solo paso de deshacer.
 * Devuelve falso, sin tocar nada, si no cuadra: sonido o pista que no existen, otro tipo o golpe fuera del kit.
 */
export function applyPreset(
  presetId: string,
  options: ApplyOptions,
  studio: Pick<StoreApi<StudioState>, 'getState'> = useStudio,
): boolean {
  const preset = findPreset(presetId);
  return preset ? applySound(preset, options, studio) : false;
}

/**
 * Lo mismo que `applyPreset` con un sonido que no está en la biblioteca (el del creador de
 * sonidos): su instrumento, su altura y los samples que trae.
 */
export function applySound(
  preset: Pick<Preset, 'instrument' | 'pitch' | 'samples'>,
  { trackId, hit, onlyThisPattern = false }: ApplyOptions,
  studio: Pick<StoreApi<StudioState>, 'getState'> = useStudio,
): boolean {
  const state = studio.getState();
  const track = state.song.tracks.find((t) => t.id === trackId);
  if (!track || !presetFits(preset, track)) return false;
  const instrument = structuredClone(preset.instrument);

  if (track.kit) {
    const row = hit ?? (trackId === state.selectedTrackId ? state.selectedHit : 0);
    if (!Number.isInteger(row) || row < 0 || row >= track.kit.length) return false;
    state.edit((song) => {
      embedPresetSamples(song, preset);
      const target = song.tracks.find((t) => t.id === trackId)!.kit![row]!;
      target.name = preset.instrument.name;
      target.pitch = preset.pitch;
      target.instrument = instrument;
    });
    return true;
  }

  const patternId = state.selectedPatternId;
  state.edit((song) => {
    embedPresetSamples(song, preset);
    if (onlyThisPattern) {
      song.patterns.find((p) => p.id === patternId)!.overrides[trackId] = instrument;
    } else {
      song.tracks.find((t) => t.id === trackId)!.instrument = instrument;
      delete song.patterns.find((p) => p.id === patternId)!.overrides[trackId];
    }
  });
  return true;
}
