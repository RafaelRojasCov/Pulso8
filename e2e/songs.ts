import { demoSong } from '../src/song/demo';
import { createNote, newId } from '../src/song/factory';
import { serializeSong } from '../src/song/file';
import { BUILT_IN_PRESETS } from '../src/song/presets';
import { type Song, TICKS_PER_STEP } from '../src/song/types';

export { demoSong };

const BARS = 16;

/**
 * Lo más pesado que admite la aplicación para un patrón: 16 compases, las cinco pistas llenas y los
 * dos kits de batería con sus ocho golpes, cada uno con notas por todo el patrón.
 */
export function heavySong(): Song {
  const song = demoSong();
  song.title = 'Pesada';
  const pattern = song.patterns[0]!;
  const four = pattern.notes.slice();
  const ticksPerFour = 4 * 16 * TICKS_PER_STEP;
  // Los cuatro compases de «Bosque», repetidos hasta llenar los dieciséis.
  for (let copy = 1; copy < BARS / 4; copy++) {
    for (const note of four) pattern.notes.push({ ...note, id: newId(), start: note.start + copy * ticksPerFour });
  }
  pattern.bars = BARS;

  // Kits de ocho golpes (la biblioteca tiene cinco de ruido y tres de samples: se repiten).
  const [, , , noise, samples] = song.tracks;
  for (const track of [noise!, samples!]) {
    const drums = BUILT_IN_PRESETS.filter((p) => p.category === 'bateria' && p.instrument.kind === track.kind);
    while (track.kit!.length < 8) {
      const preset = drums[track.kit!.length % drums.length]!;
      track.kit!.push({ id: newId(), name: preset.instrument.name, pitch: preset.pitch, instrument: structuredClone(preset.instrument) });
    }
    // Quita lo de «Bosque» en esta pista y pone corcheas escalonadas por golpe: ninguna fila queda vacía.
    pattern.notes = pattern.notes.filter((n) => n.trackId !== track.id);
    const steps = BARS * 16;
    for (let row = 0; row < 8; row++) {
      for (let step = row; step < steps; step += 8) {
        pattern.notes.push(createNote({ trackId: track.id, start: step * TICKS_PER_STEP, length: TICKS_PER_STEP, pitch: row, velocity: 12 }));
      }
    }
  }
  return song;
}

export const heavySongFile = (): Buffer => Buffer.from(serializeSong(heavySong()), 'utf8');
