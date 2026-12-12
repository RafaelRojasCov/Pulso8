import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { createPlayback, type PlayerLike } from '../../audio/playback';
import { createSong } from '../../song/factory';
import { createStudioStore } from '../../song/store';
import { newDraft, draftSound } from './creatorState';
import { createPreviewSound, PREVIEW_MS, silentTrack } from './previewSound';

/** Un reproductor sin audio que apunta lo que se le pide. */
function fakePlayer() {
  const previews: number[][] = [];
  const log: string[] = [];
  const player: PlayerLike = {
    start: () => Promise.resolve(),
    load: () => void log.push('load'),
    play: () => {},
    pause: () => {},
    resume: () => {},
    seek: () => {},
    stop: () => {},
    preview: (...args: number[]) => void previews.push(args),
    previewOff: () => void log.push('previewOff'),
    onFrame: () => () => {},
    onError: () => () => {},
    close: () => {},
    sampleRate: 48_000,
  };
  return { player, previews, log };
}

function setup(song = createSong()) {
  const studio = createStudioStore(song);
  const fake = fakePlayer();
  const playback = createPlayback({ createPlayer: () => fake.player, studio, hasGesture: () => true });
  return { ...fake, studio, playback, ...createPreviewSound(playback) };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe('previewSound', () => {
  test('sin pista de ese tipo suena en una pista temporal, sin lanzar ningún error', () => {
    const song = createSong();
    song.tracks = song.tracks.filter((t) => t.kind !== 'dpcm');
    const { previewSound, previews, log, studio } = setup(song);
    const { instrument, samples } = draftSound(newDraft('sample'), 'creador');
    let result: string | undefined;
    expect(() => (result = previewSound(instrument, 15, samples))).not.toThrow();
    expect(result).toBe('played');
    // La pista temporal va detrás de las cuatro de la canción.
    expect(previews.at(-1)![0]).toBe(4);
    expect(studio.getState().song.tracks).toHaveLength(4);
    vi.advanceTimersByTime(PREVIEW_MS);
    expect(log.at(-1)).toBe('previewOff');
  });

  test('con pista de su tipo suena en ella, o en la pedida si es de su canal', () => {
    const { previewSound, previews, studio } = setup();
    const { instrument } = draftSound(newDraft('melodia'), 'creador');
    expect(previewSound(instrument, 72)).toBe('played');
    expect(previews.at(-1)![0]).toBe(0);
    expect(previewSound(instrument, 72, undefined, studio.getState().song.tracks[1]!.id)).toBe('played');
    expect(previews.at(-1)![0]).toBe(1);
  });

  test('con la canción sonando no suena y lo dice', () => {
    const { previewSound, previews, playback } = setup();
    playback.toggle();
    const { instrument } = draftSound(newDraft('bajo'), 'creador');
    expect(previewSound(instrument, 36)).toBe('busy');
    expect(previews).toEqual([]);
  });

  test('cada escucha nueva alarga la anterior en vez de cortarla a medias', () => {
    const { previewSound, log } = setup();
    const { instrument } = draftSound(newDraft('melodia'), 'creador');
    previewSound(instrument, 72);
    vi.advanceTimersByTime(PREVIEW_MS - 100);
    previewSound(instrument, 74);
    vi.advanceTimersByTime(PREVIEW_MS - 100);
    expect(log.filter((l) => l === 'previewOff')).toHaveLength(0);
    vi.advanceTimersByTime(100);
    expect(log.filter((l) => l === 'previewOff')).toHaveLength(1);
  });
});

describe('silentTrack', () => {
  test('dice qué pista callada no deja oír el sonido', () => {
    const song = createSong();
    expect(silentTrack(song, 'triangle')).toBeNull();
    song.tracks[2]!.muted = true;
    expect(silentTrack(song, 'triangle')).toBe(song.tracks[2]!.name);
    song.tracks[2]!.muted = false;
    song.tracks[0]!.solo = true;
    expect(silentTrack(song, 'triangle')).toBe(song.tracks[2]!.name);
    expect(silentTrack(song, 'pulse')).toBeNull();
    song.tracks[0]!.solo = false;
    song.tracks[1]!.volume = 0;
    expect(silentTrack(song, 'pulse', song.tracks[1]!.id)).toBe(song.tracks[1]!.name);
    expect(silentTrack({ tracks: song.tracks.filter((t) => t.kind !== 'noise') }, 'noise')).toBeNull();
  });
});
