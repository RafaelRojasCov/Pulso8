import type { Instrument, Macro, TrackKind } from './types';

export type PresetCategory = 'melodias' | 'bajos' | 'arpegios' | 'bateria' | 'efectos';

export interface Preset {
  category: PresetCategory;
  instrument: Instrument;
  /** Nota MIDI con la que se escucha (pulso y triángulo) o índice 0–15 del chip (ruido y DPCM). */
  pitch: number;
  /**
   * Apartado dentro de la categoría (hoy solo en batería): clave de `es.sounds.groups`, o el
   * título tal cual si no está ahí. Los que no tienen apartado van sin título.
   */
  group?: string;
  /** Paquete instalado del que viene; los incorporados no tienen. */
  pack?: { id: string; name: string };
  /** Es de Mis sonidos (los sonidos propios del usuario). */
  own?: true;
  /**
   * Samples DPCM que el sonido trae consigo, en base64 por id. Al ponerlo en una canción se copian
   * en ella (`Song.samples`): así la canción suena igual sin el paquete. Los incorporados no
   * tienen: sus samples están siempre en `SAMPLES`.
   */
  samples?: Record<string, string>;
}

export const CATEGORIES: readonly PresetCategory[] = ['melodias', 'bajos', 'arpegios', 'bateria', 'efectos'];

// Este archivo no importa factory.ts (que usa los presets para la canción nueva).
const macro = (values: number[], loop = -1, release = -1): Macro => ({ values, loop, release });

/**
 * Volumen que se sostiene mientras dura la nota (repitiendo desde `loopFrom`) y, al soltarla,
 * baja por `tail` en vez de cortarse de golpe.
 */
function held(sustain: number[], tail: number[], loopFrom = sustain.length - 1): Macro {
  return macro([...sustain, ...tail], loopFrom, sustain.length);
}

/** Un ciclo de vibrato de 8 cuadros (7,5 Hz), en 1/16 de semitono. */
function wobble(depth: number): number[] {
  return [0, 0.7, 1, 0.7, 0, -0.7, -1, -0.7].map((k) => Math.round(k * depth));
}

/** Vibrato que entra tras `delay` cuadros de nota firme. */
function vibrato(delay: number, depth: number): Macro {
  return macro([...new Array<number>(delay).fill(0), ...wobble(depth)], delay);
}

/** Desvío que va de `from` a 0 en `frames` cuadros. */
function glide(from: number, frames: number): number[] {
  return Array.from({ length: frames }, (_, i) => Math.round(from * (1 - i / frames))).concat(0);
}

const repeat = (value: number, times: number): number[] => new Array<number>(times).fill(value);

interface Parts {
  volume: Macro;
  arpeggio?: Macro;
  pitch?: Macro;
  timbre?: Macro;
  sampleId?: string;
  group?: string;
}

function preset(
  category: PresetCategory,
  slug: string,
  name: string,
  kind: TrackKind,
  pitch: number,
  parts: Parts,
): Preset {
  const instrument: Instrument = {
    id: `preset-${slug}`,
    name,
    kind,
    volume: parts.volume,
    arpeggio: parts.arpeggio ?? macro([0]),
    pitch: parts.pitch ?? macro([0]),
    timbre: parts.timbre ?? macro([0]),
  };
  if (parts.sampleId) instrument.sampleId = parts.sampleId;
  return parts.group ? { category, instrument, pitch, group: parts.group } : { category, instrument, pitch };
}

/** Los samples están codificados a la velocidad 15 del DPCM, la más alta. */
const DRUM_SAMPLE_PITCH = 15;

/** Los sonidos que trae Pulso8, en orden: el de la lista es el de la biblioteca y el de «Añadir golpe». */
export const BUILT_IN_PRESETS: readonly Preset[] = [
  // Melodías: pulso. Timbre 0 a 3 = ciclo de 12,5, 25, 50 y 75 %.
  preset('melodias', 'heroe', 'Héroe', 'pulse', 72, {
    volume: held([15, 14, 13, 12, 12, 12, 11, 11], [8, 5, 3, 1, 0], 4),
    timbre: macro([1, 1, 2]),
    pitch: vibrato(10, 5),
  }),
  preset('melodias', 'campana', 'Campana', 'pulse', 84, {
    volume: held([15, 13, 11, 10, 9, 8, 7, 6, 5, 5, 4, 4, 3, 3, 2, 2, 2, 1], [1, 0]),
    arpeggio: macro([19, 12, 0]),
    timbre: macro([2]),
  }),
  preset('melodias', 'flauta', 'Flauta', 'pulse', 76, {
    volume: held([5, 8, 10, 11, 12], [8, 4, 2, 0]),
    timbre: macro([2]),
    pitch: vibrato(14, 4),
  }),
  preset('melodias', 'trompeta', 'Trompeta', 'pulse', 67, {
    volume: held([11, 14, 15, 14, 14], [10, 6, 3, 0]),
    timbre: macro([1]),
    pitch: macro([...glide(-28, 5), ...repeat(0, 7), ...wobble(4)], 12),
  }),
  preset('melodias', 'cristal', 'Cristal', 'pulse', 84, {
    volume: held([12, 11, 10, 9, 8, 8], [5, 3, 1, 0]),
    arpeggio: macro([0, 12], 0),
    timbre: macro([0]),
    pitch: vibrato(6, 3),
  }),
  preset('melodias', 'organo', 'Órgano', 'pulse', 60, {
    volume: held([12, 12], [6, 0]),
    timbre: macro([1, 2], 0),
    pitch: vibrato(20, 3),
  }),
  preset('melodias', 'arpa', 'Arpa', 'pulse', 64, {
    volume: held([12, 10, 8, 7, 6, 5, 4, 4, 3, 3, 2], [1, 0]),
    timbre: macro([2, 2, 1]),
  }),

  // Bajos: el triángulo no tiene volumen (más de 0 es encendido); el pulso grave sí.
  preset('bajos', 'bajo-redondo', 'Bajo redondo', 'triangle', 36, {
    volume: held([15], [0]),
  }),
  preset('bajos', 'bajo-gordo', 'Bajo gordo', 'pulse', 36, {
    volume: held([15, 15, 14, 13, 12, 12], [8, 4, 2, 0]),
    timbre: macro([2]),
    pitch: macro([-32, -16, -6, 0]),
  }),
  preset('bajos', 'bajo-saltarin', 'Bajo saltarín', 'triangle', 36, {
    volume: held([...repeat(15, 9), 0], [0]),
    pitch: macro([48, 28, 14, 5, 0]),
  }),
  preset('bajos', 'bajo-gruñon', 'Bajo gruñón', 'pulse', 36, {
    volume: held([15, 15, 14, 14, 13], [8, 4, 0]),
    timbre: macro([0, 2], 0),
    pitch: macro([3, -3], 0),
  }),

  // Arpegios: la nota se reparte entre varias alturas a 60 por segundo.
  preset('arpegios', 'acorde-mayor', 'Acorde mayor', 'pulse', 60, {
    volume: held([13, 13, 12, 12], [8, 4, 0]),
    arpeggio: macro([0, 4, 7], 0),
    timbre: macro([1]),
  }),
  preset('arpegios', 'acorde-menor', 'Acorde menor', 'pulse', 60, {
    volume: held([13, 13, 12, 12], [8, 4, 0]),
    arpeggio: macro([0, 3, 7], 0),
    timbre: macro([1]),
  }),
  preset('arpegios', 'octavas', 'Octavas', 'pulse', 60, {
    volume: held([13, 12, 12], [8, 4, 0]),
    arpeggio: macro([0, 0, 12, 12], 0),
    timbre: macro([2]),
  }),
  preset('arpegios', 'misterio', 'Misterio', 'pulse', 60, {
    volume: held([4, 6, 8, 10, 12, 13, 12, 10, 8, 6], [4, 2, 0], 1),
    arpeggio: macro([0, 0, 3, 3, 6, 6, 9, 9, 6, 6, 3, 3], 0),
    timbre: macro([0]),
    pitch: vibrato(8, 6),
  }),

  // Batería: DPCM con samples propios, y ruido (índice más alto, más grave; timbre 1, metálico).
  // En ambos, `pitch` es el índice 0–15 del chip.
  preset('bateria', 'bombo', 'Bombo', 'dpcm', DRUM_SAMPLE_PITCH, { volume: macro([15]), sampleId: 'bombo', group: 'bombos' }),
  preset('bateria', 'caja', 'Caja', 'dpcm', DRUM_SAMPLE_PITCH, { volume: macro([15]), sampleId: 'caja', group: 'cajas' }),
  preset('bateria', 'tom', 'Tom', 'dpcm', DRUM_SAMPLE_PITCH, { volume: macro([15]), sampleId: 'tom', group: 'toms' }),
  preset('bateria', 'caja-de-ruido', 'Caja de ruido', 'noise', 7, {
    volume: macro([15, 12, 10, 7, 5, 3, 2, 1, 0]),
    group: 'cajas',
  }),
  preset('bateria', 'chasquido', 'Chasquido', 'noise', 6, {
    volume: macro([15, 2, 13, 2, 11, 6, 3, 1, 0]),
    group: 'percusion',
  }),
  preset('bateria', 'hi-hat', 'Hi-hat', 'noise', 2, {
    volume: macro([12, 6, 2, 0]),
    timbre: macro([1]),
    group: 'platillos',
  }),
  preset('bateria', 'hi-hat-abierto', 'Hi-hat abierto', 'noise', 2, {
    volume: macro([12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0]),
    timbre: macro([1]),
    group: 'platillos',
  }),
  preset('bateria', 'platillo', 'Platillo', 'noise', 1, {
    volume: macro([15, 15, 14, 14, 13, 13, 12, 12, 11, 11, 10, 10, 9, 9, 8, 8, 7, 7, 6, 6, 5, 5, 4, 4, 3, 2, 1, 0]),
    timbre: macro([1]),
    group: 'platillos',
  }),

  // Más batería, al estilo de los kits de FamiTracker y de los juegos de NES. Van detrás de la
  // de siempre: el orden decide qué golpe ofrece «Añadir golpe» y no se reordena lo que ya había.
  // Ruido: cuanto más alto el índice, más grave; el timbre 1 es el modo corto, metálico.
  preset('bateria', 'caja-corta', 'Caja corta', 'noise', 5, {
    volume: macro([15, 6, 0]),
    group: 'cajas',
  }),
  preset('bateria', 'caja-larga', 'Caja larga', 'noise', 6, {
    volume: macro([15, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0]),
    group: 'cajas',
  }),
  preset('bateria', 'caja-con-cola', 'Caja con cola', 'noise', 7, {
    volume: macro([15, 11, 7, 5, 4, 4, 3, 3, 3, 2, 2, 2, 2, 1, 1, 1, 1, 1, 0]),
    group: 'cajas',
  }),
  preset('bateria', 'rimshot', 'Rimshot', 'noise', 11, {
    volume: macro([15, 10, 5, 0]),
    timbre: macro([1]),
    group: 'cajas',
  }),
  preset('bateria', 'palmas-ruido', 'Palmas', 'noise', 5, {
    volume: macro([15, 0, 14, 0, 13, 0, 12, 8, 5, 3, 1, 0]),
    group: 'percusion',
  }),
  preset('bateria', 'shaker', 'Shaker', 'noise', 3, {
    volume: macro([3, 7, 9, 6, 3, 1, 0]),
    group: 'percusion',
  }),
  preset('bateria', 'hi-hat-pedal', 'Hi-hat pedal', 'noise', 4, {
    volume: macro([9, 3, 0]),
    group: 'platillos',
  }),
  preset('bateria', 'crash', 'Crash', 'noise', 0, {
    // Titila: sube y baja el volumen cada cuadro, como un platillo que vibra.
    volume: macro([15, 9, 15, 10, 14, 9, 13, 9, 12, 8, 11, 8, 10, 7, 9, 6, 8, 6, 7, 5, 6, 4, 5, 3, 4, 3, 3, 2, 2, 1, 1, 0]),
    group: 'platillos',
  }),
  preset('bateria', 'tom-ruido-agudo', 'Tom de ruido agudo', 'noise', 7, {
    volume: macro([15, 14, 12, 10, 8, 6, 4, 2, 1, 0]),
    arpeggio: macro([0, 0, 1, 1, 2, 2, 3, 3, 4]),
    timbre: macro([1]),
    group: 'toms',
  }),
  preset('bateria', 'tom-ruido-medio', 'Tom de ruido medio', 'noise', 9, {
    volume: macro([15, 14, 13, 11, 9, 7, 5, 3, 2, 1, 0]),
    arpeggio: macro([0, 0, 1, 1, 2, 2, 3, 3, 4, 4]),
    timbre: macro([1]),
    group: 'toms',
  }),
  preset('bateria', 'tom-ruido-grave', 'Tom de ruido grave', 'noise', 11, {
    volume: macro([15, 15, 14, 13, 11, 9, 7, 5, 3, 2, 1, 0]),
    arpeggio: macro([0, 0, 0, 1, 1, 1, 2, 2, 2, 3, 3]),
    timbre: macro([1]),
    group: 'toms',
  }),
  // DPCM: samples propios de samples.ts.
  preset('bateria', 'bombo-profundo', 'Bombo profundo', 'dpcm', DRUM_SAMPLE_PITCH, {
    volume: macro([15]),
    sampleId: 'bombo-profundo',
    group: 'bombos',
  }),
  preset('bateria', 'bombo-seco', 'Bombo seco', 'dpcm', DRUM_SAMPLE_PITCH, {
    volume: macro([15]),
    sampleId: 'bombo-seco',
    group: 'bombos',
  }),
  preset('bateria', 'tom-grave', 'Tom grave', 'dpcm', DRUM_SAMPLE_PITCH, {
    volume: macro([15]),
    sampleId: 'tom-grave',
    group: 'toms',
  }),
  preset('bateria', 'tom-medio', 'Tom medio', 'dpcm', DRUM_SAMPLE_PITCH, {
    volume: macro([15]),
    sampleId: 'tom-medio',
    group: 'toms',
  }),
  preset('bateria', 'tom-agudo', 'Tom agudo', 'dpcm', DRUM_SAMPLE_PITCH, {
    volume: macro([15]),
    sampleId: 'tom-agudo',
    group: 'toms',
  }),
  preset('bateria', 'timpani', 'Timbal', 'dpcm', DRUM_SAMPLE_PITCH, {
    volume: macro([15]),
    sampleId: 'timpani',
    group: 'toms',
  }),
  preset('bateria', 'cencerro', 'Cencerro', 'dpcm', DRUM_SAMPLE_PITCH, {
    volume: macro([15]),
    sampleId: 'cencerro',
    group: 'percusion',
  }),
  preset('bateria', 'palmas-sample', 'Palmas de estudio', 'dpcm', DRUM_SAMPLE_PITCH, {
    volume: macro([15]),
    sampleId: 'palmas',
    group: 'percusion',
  }),

  // Efectos: sonidos de juego, de una sola vez.
  preset('efectos', 'moneda', 'Moneda', 'pulse', 76, {
    volume: held([15, 15, 15, 15, 15, 15], [14, 12, 10, 8, 6, 4, 3, 2, 1, 0]),
    arpeggio: macro([0, 0, 0, 0, 0, 9]),
    timbre: macro([2]),
  }),
  preset('efectos', 'salto', 'Salto', 'pulse', 60, {
    volume: held([13, 13, 13, 12, 12, 11, 10, 9, 8, 6, 4, 2], [0]),
    pitch: macro(Array.from({ length: 12 }, (_, i) => i * 16)),
    timbre: macro([1]),
  }),
  preset('efectos', 'laser', 'Láser', 'pulse', 84, {
    volume: held([15, 14, 14, 13, 13, 12, 11, 10, 9, 8, 7, 5, 3, 2, 1], [0]),
    pitch: macro(Array.from({ length: 16 }, (_, i) => Math.round(384 - i * 26))),
    timbre: macro([0, 1]),
  }),
  preset('efectos', 'explosion', 'Explosión', 'noise', 4, {
    volume: macro([15, 15, 14, 14, 13, 13, 12, 12, 11, 11, 10, 10, 9, 9, 8, 8, 7, 6, 5, 5, 4, 4, 3, 3, 2, 2, 1, 1, 0]),
    arpeggio: macro(Array.from({ length: 30 }, (_, i) => Math.floor(i / 3))),
  }),
  preset('efectos', 'subida-de-nivel', 'Subida de nivel', 'pulse', 72, {
    volume: held(
      [...[15, 15, 15, 15, 15, 12], ...[15, 15, 15, 15, 15, 12], ...[15, 15, 15, 15, 15, 12], ...repeat(15, 6)],
      [10, 6, 3, 0],
    ),
    arpeggio: macro([...repeat(0, 6), ...repeat(4, 6), ...repeat(7, 6), ...repeat(12, 6)]),
    timbre: macro([2]),
  }),
  preset('efectos', 'impacto', 'Impacto', 'dpcm', DRUM_SAMPLE_PITCH, {
    volume: macro([15]),
    sampleId: 'impacto',
  }),
];

/** Los sonidos de los paquetes instalados y los propios, detrás de los incorporados. */
let library: readonly Preset[] = BUILT_IN_PRESETS;
let packPresetList: readonly Preset[] = [];
let userPresetList: readonly Preset[] = [];
const listeners = new Set<() => void>();

function rebuild(): void {
  const extra = [...userPresetList, ...packPresetList];
  library = extra.length === 0 ? BUILT_IN_PRESETS : [...BUILT_IN_PRESETS, ...extra];
  for (const listener of [...listeners]) listener();
}

/**
 * Todos los sonidos que ve la biblioteca: los incorporados, los de Mis sonidos y luego los de los
 * paquetes, en el orden en que se instalaron. «Añadir golpe» recorre esta lista, así que ofrece
 * antes los incorporados.
 */
export function libraryPresets(): readonly Preset[] {
  return library;
}

/** Cambia los sonidos de paquetes (cada `id` debe ser único y no ser el de un incorporado). */
export function setPackPresets(presets: readonly Preset[]): void {
  packPresetList = presets;
  rebuild();
}

/** Cambia los sonidos de Mis sonidos. Los pone `userSounds.ts`. */
export function setUserPresets(presets: readonly Preset[]): void {
  userPresetList = presets;
  rebuild();
}

/** Avisa cuando cambian los sonidos de la biblioteca; devuelve cómo dejar de escuchar. */
export function subscribeLibrary(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Apartados de la batería, en el orden en que salen en la biblioteca. */
export const DRUM_GROUPS: readonly string[] = ['bombos', 'cajas', 'toms', 'platillos', 'percusion'];

export function findPreset(id: string): Preset | undefined {
  return library.find((p) => p.instrument.id === id);
}

/** ¿Suenan igual? Compara todo menos el id (un instrumento aplicado a una pista es una copia). */
export function sameSound(a: Instrument, b: Instrument): boolean {
  const same = (x: Macro, y: Macro) =>
    x.loop === y.loop && x.release === y.release && x.values.join() === y.values.join();
  return (
    a.name === b.name &&
    a.kind === b.kind &&
    a.sampleId === b.sampleId &&
    same(a.volume, b.volume) &&
    same(a.arpeggio, b.arpeggio) &&
    same(a.pitch, b.pitch) &&
    same(a.timbre, b.timbre)
  );
}

/** Copia de un preset incorporado lista para ponerla en una canción. */
export function presetInstrument(name: string): Instrument {
  const found = BUILT_IN_PRESETS.find((p) => p.instrument.name === name);
  if (!found) throw new Error(`Preset inexistente: ${name}`);
  return structuredClone(found.instrument);
}
