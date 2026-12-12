/**
 * El borrador del creador de sonidos y lo que se le puede hacer, sin React. Cada función devuelve
 * un borrador nuevo. Las perillas (`shape`) generan las cuatro secuencias del chip (`macros`); en
 * Avanzado se retocan a mano (`custom`) hasta que se vuelve a mover una perilla.
 */
import { es } from '../../i18n/es';
import { bytesToBase64, contentHash } from '../../song/base64';
import { PACK_LIMITS, RANGES } from '../../song/pack';
import type { PresetCategory } from '../../song/presets';
import type { Instrument, Macro, TrackKind } from '../../song/types';
import type { UserSoundInput } from '../../song/userSounds';
import { DRUM_DEFAULTS, synthDrum, type DrumModel, type DrumParams } from '../../sound/drumSynth';
import { randomShape } from '../../sound/randomize';
import { shapeToMacros } from '../../sound/shape';
import { templatesFor, type Template } from '../../sound/templates';
import { DEFAULT_SHAPE, TYPE_CATEGORIES, TYPE_KIND, typeOf, type Shape, type SoundType } from '../../sound/types';

export type Macros = Pick<Instrument, 'volume' | 'arpeggio' | 'pitch' | 'timbre'>;
export type MacroKey = keyof Macros;
export const MACRO_KEYS: readonly MacroKey[] = ['volume', 'arpeggio', 'pitch', 'timbre'];

export const DRUM_MODELS: readonly DrumModel[] = ['bombo', 'caja', 'tom', 'palmas', 'cencerro', 'impacto'];

/** El apartado de la batería en el que cae cada golpe sintetizado. */
const DRUM_GROUP: Record<DrumModel, string | undefined> = {
  bombo: 'bombos',
  caja: 'cajas',
  tom: 'toms',
  palmas: 'percusion',
  cencerro: 'percusion',
  impacto: undefined,
};

/** Alturas con las que se escucha y se guarda: notas que el chip toca afinadas, o el índice 0–15. */
export const PITCH_RANGE: Record<TrackKind, { min: number; max: number }> = {
  pulse: { min: 33, max: 108 },
  triangle: { min: 21, max: 108 },
  noise: { min: 0, max: 15 },
  dpcm: { min: 0, max: 15 },
};

/** La altura de partida de un tipo: la de su primera plantilla o, en sample, la velocidad más alta. */
export function defaultPitch(type: SoundType): number {
  return templatesFor(type)[0]?.pitch ?? PITCH_RANGE[TYPE_KIND[type]].max;
}

/** Alturas del ruido que da **Al azar** (índice alto = grave): del hi-hat al retumbo. */
const NOISE_PITCHES = [1, 2, 3, 5, 6, 8, 10, 12, 14] as const;

export interface DraftSample {
  /** Sintetizado con las perillas de golpe o importado de un archivo (o ya guardado). */
  origin: 'synth' | 'file';
  /** Las perillas de golpe; se conservan al importar, para volver a ellas. */
  drum: DrumParams;
  /** El sample DPCM, de 1 a 4081 bytes. */
  bytes: Uint8Array;
  /** Nombre del archivo importado; null si es sintetizado o ya estaba guardado. */
  fileName: string | null;
}

export interface Draft {
  type: SoundType;
  name: string;
  /** El nombre lo escribió la persona: las plantillas y el azar ya no lo cambian. */
  nameEdited: boolean;
  category: PresetCategory;
  /** Apartado de la batería; solo con la categoría `bateria`. */
  group: string | undefined;
  /** Nota MIDI (pulso y triángulo) o índice 0–15 del chip (ruido y sample). */
  pitch: number;
  shape: Shape;
  /** La plantilla tal cual; null si se movió algo o vino de otro sitio. */
  template: string | null;
  macros: Macros;
  /** Las secuencias se retocaron a mano: no salen de las perillas. */
  custom: boolean;
  /** Solo en el tipo sample. */
  sample: DraftSample | null;
}

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, Number.isFinite(value) ? Math.round(value) : min));

function synthSample(drum: DrumParams): DraftSample {
  return { origin: 'synth', drum, bytes: synthDrum(drum), fileName: null };
}

/** Lo que se lee de un golpe: «Bombo sintetizado». */
const drumName = (model: DrumModel) => es.creator.sample.synthName(es.creator.sample.models[model]);

/** El nombre si la persona aún no escribió uno. */
const autoName = (draft: Draft, name: string) => (draft.nameEdited ? draft.name : name);

function fromTemplate(template: Template): Draft {
  return {
    type: template.type,
    name: template.name,
    nameEdited: false,
    category: template.category,
    group: template.group,
    pitch: template.pitch,
    shape: { ...template.shape },
    template: template.id,
    macros: shapeToMacros(template.type, template.shape),
    custom: false,
    sample: null,
  };
}

/** Un borrador nuevo de un tipo: su plantilla de por omisión o, en sample, un bombo sintetizado. */
export function newDraft(type: SoundType = 'melodia'): Draft {
  const template = templatesFor(type)[0];
  if (template) return fromTemplate(template);
  const drum = DRUM_DEFAULTS.bombo;
  return {
    type,
    name: drumName(drum.model),
    nameEdited: false,
    category: TYPE_CATEGORIES[type][0]!,
    group: DRUM_GROUP[drum.model],
    pitch: defaultPitch(type),
    shape: { ...DEFAULT_SHAPE },
    template: null,
    macros: shapeToMacros(type, DEFAULT_SHAPE),
    custom: false,
    sample: synthSample(drum),
  };
}

/** Otro tipo: todo vuelve a la plantilla de por omisión del tipo, salvo el nombre escrito a mano. */
export function changeType(draft: Draft, type: SoundType): Draft {
  if (type === draft.type) return draft;
  const next = newDraft(type);
  return draft.nameEdited ? { ...next, name: draft.name, nameEdited: true } : next;
}

export function applyTemplate(draft: Draft, template: Template): Draft {
  if (template.type !== draft.type) return draft;
  const next = fromTemplate(template);
  return { ...next, name: autoName(draft, template.name), nameEdited: draft.nameEdited };
}

/** mulberry32, para el azar de los golpes (la forma usa el de `randomShape`). */
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** **Al azar**: otra forma del mismo tipo, igual para la misma semilla. */
export function randomize(draft: Draft, seed: number): Draft {
  const type = draft.type;
  const typeName = es.creator.types[type];
  if (type === 'sample') {
    const next = random(seed);
    const model = DRUM_MODELS[Math.floor(next() * DRUM_MODELS.length)]!;
    // Lejos de los extremos: un golpe, no un chasquido ni un zumbido.
    const knob = () => Math.round((0.2 + next() * 0.6) * 100) / 100;
    const drum: DrumParams = { model, tone: knob(), punch: knob(), decay: knob(), noise: next() < 0.5 ? 0 : knob() };
    return {
      ...draft,
      name: autoName(draft, drumName(model)),
      group: draft.category === 'bateria' ? DRUM_GROUP[model] : draft.group,
      sample: synthSample(drum),
    };
  }
  const shape = randomShape(type, seed);
  const pitch = type === 'ruido' ? NOISE_PITCHES[(seed >>> 0) % NOISE_PITCHES.length]! : draft.pitch;
  return {
    ...draft,
    name: autoName(draft, es.creator.randomName(typeName)),
    pitch,
    shape,
    template: null,
    macros: shapeToMacros(type, shape),
    custom: false,
  };
}

/** Una perilla: las secuencias se vuelven a hacer con las perillas, aunque se hubieran retocado a mano. */
export function setKnob<K extends keyof Shape>(draft: Draft, key: K, value: Shape[K]): Draft {
  const shape = { ...draft.shape, [key]: value };
  return { ...draft, shape, template: null, macros: shapeToMacros(draft.type, shape), custom: false };
}

/** Una secuencia dentro de lo que admite el canal: de 1 a 32 pasos, en rango y con el bucle antes de la salida. */
export function normalizeMacro(key: MacroKey, kind: TrackKind, macro: Macro): Macro {
  const [min, max] = RANGES[key][kind];
  const values = (macro.values.length > 0 ? macro.values : [0]).slice(0, PACK_LIMITS.steps).map((v) => clamp(v, min, max));
  const mark = (at: number) => (Number.isInteger(at) && at >= 0 && at < values.length ? at : -1);
  const loop = mark(macro.loop);
  let release = mark(macro.release);
  if (loop >= 0 && release >= 0 && loop >= release) release = -1;
  return { values, loop, release };
}

/** Un retoque a mano en Avanzado. */
export function editMacro(draft: Draft, key: MacroKey, macro: Macro): Draft {
  const normalized = normalizeMacro(key, TYPE_KIND[draft.type], macro);
  return { ...draft, macros: { ...draft.macros, [key]: normalized }, template: null, custom: true };
}

export function setName(draft: Draft, name: string): Draft {
  const text = name.slice(0, PACK_LIMITS.soundName);
  // Si se borra del todo, las plantillas vuelven a ponerle nombre.
  return { ...draft, name: text, nameEdited: text.trim() !== '' };
}

export function setCategory(draft: Draft, category: PresetCategory): Draft {
  if (!TYPE_CATEGORIES[draft.type].includes(category)) return draft;
  return { ...draft, category, group: category === 'bateria' ? draft.group : undefined };
}

export function setGroup(draft: Draft, group: string | undefined): Draft {
  const text = group?.trim().slice(0, PACK_LIMITS.group);
  return { ...draft, group: draft.category === 'bateria' && text ? text : undefined };
}

export function setPitch(draft: Draft, pitch: number): Draft {
  const { min, max } = PITCH_RANGE[TYPE_KIND[draft.type]];
  return { ...draft, pitch: clamp(pitch, min, max) };
}

/** Las perillas de golpe del sample: se vuelve a sintetizar. */
export function setDrum(draft: Draft, drum: DrumParams): Draft {
  if (draft.type !== 'sample') return draft;
  const changedModel = draft.sample?.drum.model !== drum.model;
  return {
    ...draft,
    name: autoName(draft, drumName(drum.model)),
    group: changedModel && draft.category === 'bateria' ? DRUM_GROUP[drum.model] : draft.group,
    sample: synthSample(drum),
  };
}

/** Un sample importado (ya en DPCM). El nombre del archivo, sin extensión, nombra el sonido. */
export function setSampleFile(draft: Draft, bytes: Uint8Array, fileName: string): Draft {
  if (draft.type !== 'sample' || bytes.length < 1 || bytes.length > PACK_LIMITS.sampleBytes) return draft;
  const base = fileName.replace(/\.[^.]*$/, '').trim().slice(0, PACK_LIMITS.soundName).trim();
  return {
    ...draft,
    name: autoName(draft, base || draft.name),
    sample: { origin: 'file', drum: draft.sample?.drum ?? DRUM_DEFAULTS.bombo, bytes, fileName },
  };
}

/** Vuelve a las perillas de golpe tras importar un audio. */
export function backToSynth(draft: Draft): Draft {
  if (draft.type !== 'sample' || draft.sample?.origin === 'synth') return draft;
  return setDrum(draft, draft.sample?.drum ?? DRUM_DEFAULTS.bombo);
}

/** Un sonido que ya existe, para editarlo. */
export interface ExistingSound {
  instrument: Instrument;
  /** Sin categoría (el sonido de una pista), se deduce del canal. */
  category?: PresetCategory;
  group?: string;
  pitch: number;
  /** Los bytes del sample, si es DPCM. */
  sample?: Uint8Array | null;
}

/** El tipo de un instrumento sin categoría: un pulso que arpegia es armonía. */
function guessType(instrument: Instrument): SoundType {
  if (instrument.kind === 'pulse') return instrument.arpeggio.values.some((v) => v !== 0) ? 'armonia' : 'melodia';
  return typeOf(instrument.kind, 'bateria');
}

/**
 * Un borrador con un sonido que ya existe. Sus secuencias se conservan tal cual (personalizado):
 * las perillas parten de la plantilla del tipo y, al moverlas, las sustituyen.
 */
export function draftFromSound({ instrument, category, group, pitch, sample }: ExistingSound): Draft {
  const type = category ? typeOf(instrument.kind, category) : guessType(instrument);
  const kind = TYPE_KIND[type];
  const base = newDraft(type);
  const allowed = TYPE_CATEGORIES[type];
  const chosen = category && allowed.includes(category) ? category : allowed[0]!;
  const macros = Object.fromEntries(
    MACRO_KEYS.map((key) => [key, normalizeMacro(key, kind, instrument[key])]),
  ) as unknown as Macros;
  let draftSample = base.sample;
  if (type === 'sample' && sample && sample.length >= 1 && sample.length <= PACK_LIMITS.sampleBytes) {
    draftSample = { origin: 'file', drum: DRUM_DEFAULTS.bombo, bytes: sample, fileName: null };
  }
  const { min, max } = PITCH_RANGE[kind];
  return {
    ...base,
    name: instrument.name.slice(0, PACK_LIMITS.soundName),
    nameEdited: true,
    category: chosen,
    group: chosen === 'bateria' ? group : undefined,
    pitch: clamp(pitch, min, max),
    template: null,
    macros,
    custom: true,
    sample: draftSample,
  };
}

/** El id del sample de un borrador: por su contenido, para no confundirlo con otro de la canción. */
export const draftSampleId = (bytes: Uint8Array) => `creador:${contentHash(bytes)}`;

/** El borrador como instrumento, para escucharlo o ponerlo en una pista, y los samples que trae. */
export function draftSound(draft: Draft, id: string): { instrument: Instrument; samples?: Record<string, string> } {
  const instrument: Instrument = {
    id,
    name: draft.name.trim(),
    kind: TYPE_KIND[draft.type],
    ...structuredClone(draft.macros),
  };
  if (draft.type !== 'sample' || !draft.sample) return { instrument };
  const sampleId = draftSampleId(draft.sample.bytes);
  instrument.sampleId = sampleId;
  return { instrument, samples: { [sampleId]: bytesToBase64(draft.sample.bytes) } };
}

/** Lo que se guarda en Mis sonidos. */
export function draftInput(draft: Draft): UserSoundInput {
  const { instrument, samples } = draftSound(draft, 'creador');
  delete instrument.sampleId;
  const input: UserSoundInput = { category: draft.category, instrument, pitch: draft.pitch };
  if (draft.category === 'bateria' && draft.group) input.group = draft.group;
  if (samples) input.sample = Object.values(samples)[0]!;
  return input;
}
