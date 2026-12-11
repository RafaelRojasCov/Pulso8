import { createNote, createPattern, createSong } from './factory';
import { presetInstrument } from './presets';
import type { Note, Song } from './types';
import { TICKS_PER_STEP } from './types';

const STEPS_PER_BAR = 16;
const BARS = 4;

/** La melodía, como inicio:largo:altura en pasos de semicorchea. */
const LEAD = (
  '0:3:76 3:1:74 4:2:72 6:2:74 8:4:76 12:2:81 14:2:79 ' +
  '16:3:77 19:1:76 20:2:77 22:2:79 24:4:81 28:2:84 30:2:81 ' +
  '32:3:79 35:1:76 36:2:72 38:2:76 40:4:79 44:2:81 46:2:79 ' +
  '48:3:74 51:1:76 52:2:74 54:2:71 56:4:74 60:2:79 62:2:74'
)
  .split(' ')
  .map((item) => item.split(':').map(Number) as [number, number, number]);

/** Ocho corcheas por compás. */
const CHORDS = [
  [57, 60, 64, 60],
  [53, 57, 60, 57],
  [55, 60, 64, 60],
  [55, 59, 62, 59],
];

const BASS_ROOTS = [45, 41, 48, 43];
/** Inicio, largo y desplazamiento sobre la raíz, dentro de un compás. */
const BASS_SHAPE = [
  [0, 3, 0],
  [3, 3, 0],
  [6, 2, 0],
  [8, 2, 12],
  [10, 2, 0],
  [12, 2, 7],
  [14, 2, 12],
] as const;

/** Inicio y largo del bombo en cada compás: el largo deja sonar el sample entero. */
const KICKS = [
  [0, 3],
  [6, 2],
  [8, 3],
] as const;

/** «Bosque»: cuatro compases en La menor con las cinco pistas, para abrir la aplicación con algo que suena. */
export function demoSong(): Song {
  const song = createSong();
  song.title = 'Bosque';
  song.bpm = 140;
  song.beatsPerBar = 4;
  song.scale = { root: 9, kind: 'minor' };
  const [lead, harmony, bass, noise, samples] = song.tracks;
  lead!.instrument = presetInstrument('Héroe');
  harmony!.instrument = presetInstrument('Arpa');
  bass!.instrument = presetInstrument('Bajo redondo');

  const pattern = createPattern('Bosque', BARS);
  const notes: Note[] = [];
  const add = (trackId: string, step: number, steps: number, pitch: number, velocity: number) => {
    notes.push(
      createNote({
        trackId,
        start: step * TICKS_PER_STEP,
        length: steps * TICKS_PER_STEP,
        pitch,
        velocity,
      }),
    );
  };

  for (const [start, length, pitch] of LEAD) add(lead!.id, start, length, pitch, 15);

  CHORDS.forEach((arpeggio, bar) => {
    for (let i = 0; i < 8; i++) add(harmony!.id, bar * STEPS_PER_BAR + i * 2, 2, arpeggio[i % 4]!, 8);
  });

  BASS_ROOTS.forEach((root, bar) => {
    for (const [start, length, offset] of BASS_SHAPE) {
      add(bass!.id, bar * STEPS_PER_BAR + start, length, root + offset, 15);
    }
  });

  // Fila 0 del kit: la caja; fila 1: el hi-hat. La caja va arriba y gana si coinciden.
  const total = BARS * STEPS_PER_BAR;
  for (let step = 0; step < total; step += 2) add(noise!.id, step, 2, 1, step % 4 === 0 ? 10 : 6);
  const snares = [...Array.from({ length: BARS }, (_, bar) => [bar * STEPS_PER_BAR + 4, bar * STEPS_PER_BAR + 12]).flat(), 62, 63];
  for (const step of snares) add(noise!.id, step, Math.min(2, total - step), 0, 14);

  for (let bar = 0; bar < BARS; bar++) {
    for (const [start, length] of KICKS) add(samples!.id, bar * STEPS_PER_BAR + start, length, 0, 15);
  }

  pattern.notes = notes;
  song.patterns = [pattern];
  return song;
}
