/**
 * Plantillas del creador: un punto de partida por sonido típico de cada tipo, con nombres llanos.
 * La primera de cada tipo es la de por omisión. Los valores salen de escuchar los incorporados de
 * `presets.ts` (Héroe, Flauta, Bajo saltarín, Hi-hat…) y de los trucos de la música de NES.
 */
import type { PresetCategory } from '../song/presets';
import { DEFAULT_SHAPE, type Shape, type SoundType } from './types';

export interface Template {
  id: string;
  name: string;
  type: SoundType;
  category: PresetCategory;
  group?: string;
  /** Nota MIDI con la que se escucha (pulso y triángulo) o índice 0–15 del ruido (alto = grave). */
  pitch: number;
  shape: Shape;
}

function template(
  type: SoundType,
  id: string,
  name: string,
  category: PresetCategory,
  pitch: number,
  shape: Partial<Shape>,
  group?: string,
): Template {
  const result: Template = { id, name, type, category, pitch, shape: { ...DEFAULT_SHAPE, ...shape } };
  if (group !== undefined) result.group = group;
  return result;
}

// Pulso: timbre 0–3 = ciclo de 12,5 % (fino, de caña), 25 % (brillante), 50 % (redondo) y 75 %.
const MELODIES: Template[] = [
  // Una voz cantable: entra un poco blanda, se queda a media fuerza y vibra al rato.
  template('melodia', 'suave', 'Suave', 'melodias', 72, {
    timbre: 2, attack: 2, decay: 6, sustain: 10, release: 6, vibratoDelay: 14, vibratoDepth: 4, vibratoSpeed: 8,
  }),
  // El solista típico de NES: ciclo del 25 %, ataque seco y vibrato pronto.
  template('melodia', 'brillante', 'Brillante', 'melodias', 76, {
    timbre: 1, attack: 0, decay: 5, sustain: 12, release: 4, vibratoDelay: 10, vibratoDepth: 5, vibratoSpeed: 8,
  }),
  // Agudo y redondo, entra desde un semitono por debajo y vibra enseguida.
  template('melodia', 'silbido', 'Silbido', 'melodias', 84, {
    timbre: 2, attack: 4, decay: 0, sustain: 11, release: 5, vibratoDelay: 6, vibratoDepth: 6, vibratoSpeed: 7, sweep: -1, sweepFrames: 3,
  }),
  // Cuerda pellizcada: golpe y caída hasta el silencio, se suelte o no.
  template('melodia', 'punteo', 'Punteo', 'melodias', 72, {
    timbre: 1, attack: 0, decay: 14, sustain: 0, release: 0,
  }),
  // El ciclo más estrecho suena nasal, de caña; vibrato leve y rápido.
  template('melodia', 'oboe', 'Oboe', 'melodias', 69, {
    timbre: 0, attack: 1, decay: 8, sustain: 9, release: 4, vibratoDelay: 12, vibratoDepth: 3, vibratoSpeed: 6,
  }),
  // Cae dos octavas en un cuarto de segundo y se apaga.
  template('melodia', 'disparo', 'Disparo', 'efectos', 79, {
    timbre: 0, attack: 0, decay: 16, sustain: 0, release: 0, sweep: 24, sweepFrames: 14,
  }),
  // Sube y baja dos semitonos y medio, lento, mientras dura la nota.
  template('melodia', 'alarma', 'Alarma', 'efectos', 76, {
    timbre: 1, attack: 0, decay: 0, sustain: 13, release: 3, vibratoDelay: 0, vibratoDepth: 40, vibratoSpeed: 16,
  }),
];

// Armonía: el canal toca una nota a la vez, así que el acorde es un arpegio rápido.
const HARMONIES: Template[] = [
  template('armonia', 'alegre', 'Alegre', 'arpegios', 60, {
    chord: 'major', chordSpeed: 1, timbre: 2, attack: 0, decay: 6, sustain: 10, release: 5,
  }),
  template('armonia', 'triste', 'Triste', 'arpegios', 60, {
    chord: 'minor', chordSpeed: 2, timbre: 2, attack: 2, decay: 4, sustain: 9, release: 6, vibratoDelay: 12, vibratoDepth: 3, vibratoSpeed: 10,
  }),
  // Sin tercera, ni mayor ni menor: queda en el aire. Fino y con entrada lenta.
  template('armonia', 'suspenso', 'Suspenso', 'arpegios', 60, {
    chord: 'sus4', chordSpeed: 2, timbre: 0, attack: 4, decay: 0, sustain: 10, release: 6,
  }),
  template('armonia', 'septima', 'Séptima', 'arpegios', 60, {
    chord: 'seventh', chordSpeed: 1, timbre: 1, attack: 0, decay: 6, sustain: 10, release: 4,
  }),
  // Quinta en grave, a toda fuerza: el acorde de guitarra eléctrica.
  template('armonia', 'quintas', 'Quintas', 'arpegios', 48, {
    chord: 'fifth', chordSpeed: 1, timbre: 2, attack: 0, decay: 3, sustain: 12, release: 3,
  }),
  // Un acorde mayor agudo que chispea y se apaga solo.
  template('armonia', 'destello', 'Destello', 'arpegios', 72, {
    chord: 'major', chordSpeed: 1, timbre: 0, attack: 0, decay: 20, sustain: 0, release: 0,
  }),
  template('armonia', 'rebote', 'Rebote', 'arpegios', 60, {
    chord: 'octave', chordSpeed: 3, timbre: 1, attack: 0, decay: 4, sustain: 11, release: 4,
  }),
];

// Triángulo: no tiene volumen, solo suena o calla; la caída con sostener 0 es cuánto dura.
const BASSES: Template[] = [
  // Sostenido, con una cola corta al soltar que liga las notas y un vibrato leve al final.
  template('bajo', 'bajo-suave', 'Bajo suave', 'bajos', 36, {
    sustain: 15, release: 3, vibratoDelay: 16, vibratoDepth: 3, vibratoSpeed: 12,
  }),
  // Staccato: 6 cuadros y calla, aunque la nota siga.
  template('bajo', 'bajo-corto', 'Bajo corto', 'bajos', 36, {
    decay: 6, sustain: 0, release: 0,
  }),
  // Cae cuatro semitonos en 3 cuadros: el golpe de un bajo de dedo.
  template('bajo', 'bajo-golpeado', 'Bajo golpeado', 'bajos', 36, {
    sustain: 15, release: 1, sweep: 4, sweepFrames: 3,
  }),
  // Entra desde una cuarta por debajo, como un bajo sin trastes.
  template('bajo', 'bajo-deslizado', 'Bajo deslizado', 'bajos', 36, {
    sustain: 15, release: 2, sweep: -5, sweepFrames: 8,
  }),
  template('bajo', 'bajo-ondulado', 'Bajo ondulado', 'bajos', 36, {
    sustain: 15, release: 2, vibratoDelay: 4, vibratoDepth: 8, vibratoSpeed: 10,
  }),
  // El bombo de muchos juegos de NES: el triángulo cae dos octavas en un instante.
  template('bajo', 'patada', 'Patada', 'bajos', 36, {
    decay: 7, sustain: 0, release: 0, sweep: 24, sweepFrames: 6,
  }),
];

// Ruido: el índice alto es el grave; el timbre 1 es el modo corto, metálico.
// En ruido el barrido negativo empieza más agudo (índice menor) y baja hasta la nota.
const NOISES: Template[] = [
  template('ruido', 'hi-hat-cerrado', 'Hi-hat cerrado', 'bateria', 1, {
    timbre: 0, attack: 0, decay: 3, sustain: 0, release: 0,
  }, 'platillos'),
  // Un chasquido agudo y luego el cuerpo de la caja.
  template('ruido', 'tarola', 'Tarola', 'bateria', 6, {
    timbre: 0, attack: 0, decay: 10, sustain: 0, release: 0, sweep: -2, sweepFrames: 3,
  }, 'cajas'),
  template('ruido', 'bombo-de-ruido', 'Bombo de ruido', 'bateria', 14, {
    timbre: 0, attack: 0, decay: 5, sustain: 0, release: 0, sweep: -6, sweepFrames: 3,
  }, 'bombos'),
  // Entra blando: un barrido de escobilla, no un golpe.
  template('ruido', 'escobillas', 'Escobillas', 'bateria', 3, {
    timbre: 0, attack: 3, decay: 6, sustain: 0, release: 0,
  }, 'percusion'),
  // Medio segundo que pasa de chasquido a retumbo.
  template('ruido', 'estallido', 'Estallido', 'efectos', 12, {
    timbre: 0, attack: 0, decay: 30, sustain: 0, release: 0, sweep: -10, sweepFrames: 24,
  }),
  // Sube despacio, se queda mientras dura la nota y se va despacio.
  template('ruido', 'viento', 'Viento', 'efectos', 5, {
    timbre: 0, attack: 12, decay: 0, sustain: 8, release: 12,
  }),
  template('ruido', 'zumbido', 'Zumbido', 'efectos', 9, {
    timbre: 1, attack: 0, decay: 4, sustain: 11, release: 4,
  }),
];

export const TEMPLATES: readonly Template[] = [...MELODIES, ...HARMONIES, ...BASSES, ...NOISES];

/** Las plantillas de un tipo, la de por omisión primero. El sample no tiene. */
export function templatesFor(type: SoundType): readonly Template[] {
  return TEMPLATES.filter((t) => t.type === type);
}
