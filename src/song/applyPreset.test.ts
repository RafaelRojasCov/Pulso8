import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { PRESET_MIME, applyPreset, presetFits } from './applyPreset';
import { createPattern } from './factory';
import { examplePack } from './fixtures/examplePack';
import { packPresets } from './pack';
import { BUILT_IN_PRESETS, sameSound, setPackPresets } from './presets';
import { createStudioStore } from './store';

const preset = (name: string) => BUILT_IN_PRESETS.find((p) => p.instrument.name === name)!;
let store: ReturnType<typeof createStudioStore>;
const song = () => store.getState().song;
const ids = () => song().tracks.map((t) => t.id);

beforeEach(() => {
  store = createStudioStore();
});

describe('applyPreset', () => {
  test('el tipo MIME de arrastre', () => {
    expect(PRESET_MIME).toBe('application/x-pulso8-preset');
  });

  test('presetFits: el tipo del sonido es el de la pista', () => {
    const [lead, , bass, noise, dpcm] = song().tracks;
    expect(presetFits(preset('Héroe'), lead!)).toBe(true);
    expect(presetFits(preset('Héroe'), bass!)).toBe(false);
    expect(presetFits(preset('Bajo redondo'), bass!)).toBe(true);
    expect(presetFits(preset('Hi-hat'), noise!)).toBe(true);
    expect(presetFits(preset('Hi-hat'), dpcm!)).toBe(false);
    expect(presetFits(preset('Bombo'), dpcm!)).toBe(true);
  });

  test('en pistas melódicas reemplaza el instrumento, en un paso de deshacer', () => {
    const heroe = preset('Héroe');
    expect(applyPreset(heroe.instrument.id, { trackId: ids()[1]! }, store)).toBe(true);
    expect(sameSound(song().tracks[1]!.instrument!, heroe.instrument)).toBe(true);
    expect(song().tracks[1]!.instrument).not.toBe(heroe.instrument);
    store.getState().undo();
    expect(song().tracks[1]!.instrument!.name).not.toBe('Héroe');
    expect(store.getState().canUndo).toBe(false);
  });

  test('aplicar a toda la pista quita el override de este patrón', () => {
    const [lead] = ids();
    const other = createPattern('Otro', 1);
    store.getState().edit((s) => {
      s.patterns[0]!.overrides[lead!] = structuredClone(preset('Flauta').instrument);
      other.overrides[lead!] = structuredClone(preset('Flauta').instrument);
      s.patterns.push(other);
    });
    expect(applyPreset(preset('Héroe').instrument.id, { trackId: lead! }, store)).toBe(true);
    expect(song().patterns[0]!.overrides[lead!]).toBeUndefined();
    expect(song().patterns[1]!.overrides[lead!]).toBeDefined();
  });

  test('solo en este patrón crea un override del patrón seleccionado', () => {
    const [lead] = ids();
    const before = song().tracks[0]!.instrument;
    expect(applyPreset(preset('Flauta').instrument.id, { trackId: lead!, onlyThisPattern: true }, store)).toBe(true);
    expect(song().tracks[0]!.instrument).toEqual(before);
    expect(song().patterns[0]!.overrides[lead!]!.name).toBe('Flauta');
  });

  test('en batería reemplaza nombre, altura e instrumento del golpe', () => {
    const noise = ids()[3]!;
    const chasquido = preset('Chasquido');
    expect(applyPreset(chasquido.instrument.id, { trackId: noise, hit: 1, onlyThisPattern: true }, store)).toBe(true);
    const hit = song().tracks[3]!.kit![1]!;
    expect([hit.name, hit.pitch]).toEqual(['Chasquido', chasquido.pitch]);
    expect(sameSound(hit.instrument, chasquido.instrument)).toBe(true);
    expect(song().patterns[0]!.overrides[noise]).toBeUndefined();
    expect(song().tracks[3]!.kit![0]!.name).toBe('Caja de ruido');
  });

  test('sin hit usa el golpe seleccionado si la pista es la seleccionada, y si no el primero', () => {
    const noise = ids()[3]!;
    store.getState().selectTrack(noise);
    store.getState().selectHit(1);
    applyPreset(preset('Platillo').instrument.id, { trackId: noise }, store);
    expect(song().tracks[3]!.kit!.map((h) => h.name)).toEqual(['Caja de ruido', 'Platillo']);
    applyPreset(preset('Chasquido').instrument.id, { trackId: ids()[4]! }, store);
    expect(song().tracks[4]!.kit![0]!.name).toBe('Bombo');
  });

  test('no aplica si no cuadra: tipo distinto, ids o golpe inexistentes', () => {
    const history = () => store.getState().canUndo;
    expect(applyPreset(preset('Héroe').instrument.id, { trackId: ids()[2]! }, store)).toBe(false);
    expect(applyPreset(preset('Hi-hat').instrument.id, { trackId: ids()[4]! }, store)).toBe(false);
    expect(applyPreset('no existe', { trackId: ids()[0]! }, store)).toBe(false);
    expect(applyPreset(preset('Héroe').instrument.id, { trackId: 'no' }, store)).toBe(false);
    expect(applyPreset(preset('Hi-hat').instrument.id, { trackId: ids()[3]!, hit: 9 }, store)).toBe(false);
    expect(history()).toBe(false);
  });

  test('sobre una pista de batería aplica el golpe por tipo de sample', () => {
    const dpcm = ids()[4]!;
    applyPreset(preset('Tom').instrument.id, { trackId: dpcm }, store);
    expect(song().tracks[4]!.kit![0]!.instrument.sampleId).toBe('tom');
  });
});

describe('sonidos de paquetes', () => {
  const pack = () => packPresets(examplePack());
  beforeEach(() => setPackPresets(pack()));
  afterEach(() => setPackPresets([]));

  test('se ponen por su id y la canción se queda con una copia de su sample, en un solo paso', () => {
    const bongo = pack().find((p) => p.instrument.name === 'Bongó')!;
    const sampleId = bongo.instrument.sampleId!;
    const dpcm = ids()[4]!;
    expect(applyPreset(bongo.instrument.id, { trackId: dpcm }, store)).toBe(true);
    const hit = song().tracks[4]!.kit![0]!;
    expect(hit).toMatchObject({ name: 'Bongó', pitch: bongo.pitch });
    expect(hit.instrument.sampleId).toBe(sampleId);
    expect(song().samples).toEqual(bongo.samples);
    store.getState().undo();
    expect(song().tracks[4]!.kit![0]!.name).toBe('Bombo');
    expect(song().samples).toEqual({});
  });

  test('un sonido sin sample no añade nada a la canción', () => {
    const campanilla = pack().find((p) => p.instrument.name === 'Campanilla')!;
    expect(applyPreset(campanilla.instrument.id, { trackId: ids()[0]!, onlyThisPattern: true }, store)).toBe(true);
    expect(sameSound(song().patterns[0]!.overrides[ids()[0]!]!, campanilla.instrument)).toBe(true);
    expect(song().samples).toEqual({});
  });
});
