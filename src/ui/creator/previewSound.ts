/**
 * La escucha del creador: cada cambio suena una vez, un momento, en la pista de su canal o, si la
 * canción no tiene ninguna, en una pista temporal del motor (`playback.audition`).
 */
import { playback } from '../../audio/playback';
import type { Instrument, Song, TrackKind } from '../../song/types';

/** Lo que suena cada escucha antes de soltar la nota (la cola de Soltar suena después). */
export const PREVIEW_MS = 500;

/** Lo que se usa de `playback`; permite probar sin audio. */
export type PreviewPort = Pick<typeof playback, 'audition' | 'previewOff' | 'store'>;

export function createPreviewSound(sound: PreviewPort) {
  let timer: ReturnType<typeof setTimeout> | undefined;

  const stopPreview = () => {
    if (timer === undefined) return;
    clearTimeout(timer);
    timer = undefined;
    sound.previewOff();
  };

  return {
    /**
     * Toca `instrument` un momento, con `pitch` como altura del chip (nota MIDI o índice 0–15).
     * `samples` son los que trae (el sample del borrador). Suena en `trackId` si es de su canal.
     * Con la canción sonando no se toca (ocuparía su pista): devuelve `'busy'`. Nunca lanza.
     */
    previewSound(
      instrument: Instrument,
      pitch: number,
      samples?: Record<string, string>,
      trackId?: string,
    ): 'played' | 'busy' {
      if (sound.store.getState().playing) return 'busy';
      clearTimeout(timer);
      timer = undefined;
      let track: number | null = null;
      try {
        track = sound.audition(instrument, pitch, { samples, trackId });
      } catch {
        // Un fallo del motor lo avisa `playback` por su cuenta; aquí no se rompe nada.
      }
      if (track === null) return 'busy';
      timer = setTimeout(stopPreview, PREVIEW_MS);
      return 'played';
    },
    stopPreview,
  };
}

const preview = createPreviewSound(playback);
export const previewSound = preview.previewSound;
export const stopPreview = preview.stopPreview;

/**
 * El nombre de la pista en la que sonaría un sonido de `kind`, si está callada (silencio, el solo
 * de otra o volumen 0); null si se oye o si suena en la pista temporal.
 */
export function silentTrack(song: Pick<Song, 'tracks'>, kind: TrackKind, trackId?: string): string | null {
  const preferred = song.tracks.find((t) => t.id === trackId && t.kind === kind);
  const track = preferred ?? song.tracks.find((t) => t.kind === kind);
  if (!track) return null;
  const anySolo = song.tracks.some((t) => t.solo);
  return track.muted || (anySolo && !track.solo) || track.volume === 0 ? track.name : null;
}
