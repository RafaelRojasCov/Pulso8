import { describe, expect, test } from 'vitest';
import { es } from '../../i18n/es';
import { base64ToBytes } from '../../song/base64';
import { parsePack, PACK_FORMAT, PACK_FORMAT_VERSION } from '../../song/pack';
import { BUILT_IN_PRESETS } from '../../song/presets';
import { DRUM_DEFAULTS, synthDrum } from '../../sound/drumSynth';
import { shapeToMacros } from '../../sound/shape';
import { templatesFor } from '../../sound/templates';
import { SOUND_TYPES } from '../../sound/types';
import {
  applyTemplate,
  backToSynth,
  changeType,
  draftFromSound,
  draftInput,
  draftSound,
  editMacro,
  newDraft,
  normalizeMacro,
  randomize,
  setCategory,
  setDrum,
  setGroup,
  setKnob,
  setName,
  setPitch,
  setSampleFile,
} from './creatorState';

/** El borrador como paquete de un sonido, para pasarlo por el instalador. */
function asPack(input: ReturnType<typeof draftInput>) {
  const instrument = { ...input.instrument, id: 'prueba' } as Record<string, unknown>;
  if (input.sample) instrument.sampleId = 'prueba';
  return JSON.stringify({
    format: PACK_FORMAT,
    formatVersion: PACK_FORMAT_VERSION,
    id: 'prueba',
    name: 'Prueba',
    version: '1',
    author: 'Yo',
    sounds: [{ category: input.category, ...(input.group ? { group: input.group } : {}), instrument, pitch: input.pitch }],
    ...(input.sample ? { samples: { prueba: input.sample } } : {}),
  });
}

describe('tipo y plantillas', () => {
  test('cambiar de tipo reinicia la forma con la plantilla por omisión del tipo', () => {
    let draft = newDraft('melodia');
    draft = setKnob(draft, 'attack', 9);
    draft = editMacro(draft, 'volume', { values: [1, 2, 3], loop: -1, release: -1 });
    const bass = changeType(draft, 'bajo');
    const first = templatesFor('bajo')[0]!;
    expect(bass.type).toBe('bajo');
    expect(bass.shape).toEqual(first.shape);
    expect(bass.template).toBe(first.id);
    expect(bass.macros).toEqual(shapeToMacros('bajo', first.shape));
    expect(bass.custom).toBe(false);
    expect(bass.category).toBe('bajos');
    expect(bass.pitch).toBe(first.pitch);
    expect(bass.name).toBe(first.name);
  });

  test('el nombre escrito a mano sobrevive al cambio de tipo, a las plantillas y al azar', () => {
    let draft = setName(newDraft('melodia'), 'Mi silbido');
    draft = changeType(draft, 'armonia');
    expect(draft.name).toBe('Mi silbido');
    draft = applyTemplate(draft, templatesFor('armonia')[2]!);
    draft = randomize(draft, 7);
    expect(draft.name).toBe('Mi silbido');
    // Borrado del todo, el nombre vuelve a seguir a la plantilla.
    draft = applyTemplate(setName(draft, ''), templatesFor('armonia')[1]!);
    expect(draft.name).toBe(templatesFor('armonia')[1]!.name);
  });

  test('una plantilla de otro tipo no hace nada', () => {
    const draft = newDraft('melodia');
    expect(applyTemplate(draft, templatesFor('ruido')[0]!)).toBe(draft);
  });

  test('el sample empieza con un bombo sintetizado a la velocidad más alta', () => {
    const draft = newDraft('sample');
    expect(draft.sample?.bytes).toEqual(synthDrum(DRUM_DEFAULTS.bombo));
    expect(draft.pitch).toBe(15);
    expect(draft.category).toBe('bateria');
    expect(draft.group).toBe('bombos');
    expect(draft.name).toBe(es.creator.sample.synthName('Bombo'));
  });
});

describe('perillas y Avanzado', () => {
  test('mover una perilla tras editar a mano en Avanzado sustituye las secuencias', () => {
    let draft = newDraft('melodia');
    draft = editMacro(draft, 'volume', { values: [15, 1, 15, 1], loop: 0, release: -1 });
    draft = editMacro(draft, 'pitch', { values: [40, -40], loop: 0, release: -1 });
    expect(draft.custom).toBe(true);
    expect(draft.macros.volume.values).toEqual([15, 1, 15, 1]);
    draft = setKnob(draft, 'sustain', 6);
    expect(draft.custom).toBe(false);
    expect(draft.macros).toEqual(shapeToMacros('melodia', draft.shape));
    expect(draft.macros.pitch.values).not.toEqual([40, -40]);
  });

  test('una perilla deja de ser la plantilla', () => {
    const draft = setKnob(newDraft('armonia'), 'chord', 'minor');
    expect(draft.template).toBeNull();
    expect(draft.macros.arpeggio.values).toContain(3);
  });

  test('lo retocado a mano queda siempre dentro de lo que admite el canal', () => {
    const tooMany = Array.from({ length: 40 }, (_, i) => i);
    expect(normalizeMacro('volume', 'pulse', { values: [20, -3, 7.6], loop: 2, release: 1 })).toEqual({
      values: [15, 0, 8],
      loop: 2,
      release: -1,
    });
    expect(normalizeMacro('volume', 'pulse', { values: tooMany, loop: 40, release: 50 }).values).toHaveLength(32);
    expect(normalizeMacro('arpeggio', 'noise', { values: [30, -30], loop: -1, release: -1 }).values).toEqual([15, -15]);
    expect(normalizeMacro('timbre', 'triangle', { values: [3], loop: -1, release: -1 }).values).toEqual([0]);
    expect(normalizeMacro('pitch', 'pulse', { values: [], loop: 0, release: -1 })).toEqual({ values: [0], loop: 0, release: -1 });
  });

  test('la altura se queda en lo que el chip toca', () => {
    expect(setPitch(newDraft('melodia'), 200).pitch).toBe(108);
    expect(setPitch(newDraft('ruido'), -4).pitch).toBe(0);
  });
});

describe('categoría y apartado', () => {
  test('solo las categorías del tipo, y el apartado solo en batería', () => {
    let draft = newDraft('ruido');
    expect(draft.category).toBe('bateria');
    expect(setCategory(draft, 'melodias')).toBe(draft);
    draft = setGroup(draft, '  Mis golpes  ');
    expect(draft.group).toBe('Mis golpes');
    draft = setCategory(draft, 'efectos');
    expect(draft.group).toBeUndefined();
    expect(setGroup(draft, 'cajas').group).toBeUndefined();
  });
});

describe('al azar', () => {
  test('es igual con la misma semilla y en ruido también elige el tono', () => {
    const draft = newDraft('ruido');
    expect(randomize(draft, 42)).toEqual(randomize(draft, 42));
    const pitches = new Set(Array.from({ length: 20 }, (_, i) => randomize(draft, i).pitch));
    expect(pitches.size).toBeGreaterThan(3);
    expect(randomize(draft, 3).name).toBe(es.creator.randomName('Ruido'));
  });

  test('el sample al azar sintetiza un golpe', () => {
    const draft = randomize(newDraft('sample'), 5);
    expect(draft.sample?.origin).toBe('synth');
    expect(draft.sample?.bytes).toEqual(synthDrum(draft.sample!.drum));
  });
});

describe('sample', () => {
  test('las perillas de golpe vuelven a sintetizar, e importar un audio lo sustituye y le da nombre', () => {
    let draft = setDrum(newDraft('sample'), { ...DRUM_DEFAULTS.caja, tone: 0.8 });
    expect(draft.group).toBe('cajas');
    expect(draft.sample?.bytes).toEqual(synthDrum({ ...DRUM_DEFAULTS.caja, tone: 0.8 }));
    const bytes = new Uint8Array([1, 2, 3]);
    draft = setSampleFile(draft, bytes, 'Mi grito.wav');
    expect(draft.sample).toMatchObject({ origin: 'file', bytes, fileName: 'Mi grito.wav' });
    expect(draft.name).toBe('Mi grito');
    // Volver a sintetizar recupera las perillas de antes.
    draft = backToSynth(draft);
    expect(draft.sample?.drum).toEqual({ ...DRUM_DEFAULTS.caja, tone: 0.8 });
  });

  test('un sample vacío o demasiado grande no entra', () => {
    const draft = newDraft('sample');
    expect(setSampleFile(draft, new Uint8Array(0), 'a.dmc')).toBe(draft);
    expect(setSampleFile(draft, new Uint8Array(4082), 'a.dmc')).toBe(draft);
  });
});

describe('sonidos que ya existen', () => {
  test('conserva sus secuencias, su nombre, su categoría y su altura', () => {
    const heroe = BUILT_IN_PRESETS.find((p) => p.instrument.name === 'Héroe')!;
    const draft = draftFromSound(heroe);
    expect(draft.type).toBe('melodia');
    expect(draft.custom).toBe(true);
    expect(draft.name).toBe('Héroe');
    expect(draft.pitch).toBe(heroe.pitch);
    expect(draft.macros.volume).toEqual(heroe.instrument.volume);
  });

  test('sin categoría, un pulso que arpegia es armonía y un DPCM es sample con sus bytes', () => {
    const arp = BUILT_IN_PRESETS.find((p) => p.category === 'arpegios')!;
    expect(draftFromSound({ instrument: arp.instrument, pitch: 60 }).type).toBe('armonia');
    const bytes = new Uint8Array([9, 9, 9]);
    const kick = BUILT_IN_PRESETS.find((p) => p.instrument.kind === 'dpcm')!;
    const draft = draftFromSound({ instrument: kick.instrument, pitch: 15, sample: bytes });
    expect(draft.type).toBe('sample');
    expect(draft.sample?.bytes).toEqual(bytes);
  });
});

describe('lo que sale del creador', () => {
  test('cada tipo, de cada plantilla y al azar, lo acepta el instalador de paquetes', () => {
    for (const type of SOUND_TYPES) {
      const drafts = [newDraft(type), ...templatesFor(type).map((t) => applyTemplate(newDraft(type), t))];
      for (let seed = 0; seed < 20; seed++) drafts.push(randomize(newDraft(type), seed));
      for (const draft of drafts) {
        const result = parsePack(asPack(draftInput(draft)));
        expect(result.ok, `${type} ${draft.name}: ${result.ok ? '' : result.error}`).toBe(true);
      }
    }
  });

  test('el sample viaja en base64 con un id por su contenido', () => {
    const draft = newDraft('sample');
    const { instrument, samples } = draftSound(draft, 'x');
    expect(instrument.sampleId).toMatch(/^creador:/);
    expect(base64ToBytes(samples![instrument.sampleId!]!)).toEqual(draft.sample!.bytes);
    const input = draftInput(draft);
    expect(input.instrument.sampleId).toBeUndefined();
    expect(base64ToBytes(input.sample!)).toEqual(draft.sample!.bytes);
    expect(input.group).toBe('bombos');
  });
});
