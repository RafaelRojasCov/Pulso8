import { afterEach, beforeEach, expect, test } from 'vitest';
import { createNote, createPattern } from './factory';
import { examplePack } from './fixtures/examplePack';
import { MAX_KIT, addHit, canAddHit, nextHitPreset, removeHit } from './kit';
import { packPresets } from './pack';
import { BUILT_IN_PRESETS, findPreset, setPackPresets } from './presets';
import { createStudioStore } from './store';

let store: ReturnType<typeof createStudioStore>;
const song = () => store.getState().song;
const noise = () => song().tracks[3]!;
const dpcm = () => song().tracks[4]!;
const names = () => noise().kit!.map((h) => h.name);

beforeEach(() => {
  store = createStudioStore();
});

test('añade el primer golpe de la biblioteca que aún no está, en un paso de deshacer', () => {
  expect(addHit(noise().id, undefined, store)).toBe(2);
  expect(names()).toEqual(['Caja de ruido', 'Hi-hat', 'Chasquido']);
  const hit = noise().kit![2]!;
  expect(hit.pitch).toBe(findPreset('preset-chasquido')!.pitch);
  expect(hit.instrument.kind).toBe('noise');
  addHit(noise().id, undefined, store);
  expect(names()[3]).toBe('Hi-hat abierto');
  store.getState().undo();
  store.getState().undo();
  expect(names()).toEqual(['Caja de ruido', 'Hi-hat']);
  expect(store.getState().canUndo).toBe(false);
});

test('el preset de la biblioteca no se comparte: es una copia', () => {
  addHit(noise().id, undefined, store);
  expect(noise().kit![2]!.instrument).not.toBe(findPreset('preset-chasquido')!.instrument);
});

test('añade el sonido soltado si es del tipo de la pista', () => {
  expect(addHit(noise().id, 'preset-explosion', store)).toBe(2);
  expect(names()[2]).toBe('Explosión');
  expect(addHit(noise().id, 'preset-bombo', store)).toBeNull();
  expect(addHit(song().tracks[0]!.id, undefined, store)).toBeNull();
  expect(addHit('no existe', undefined, store)).toBeNull();
  expect(names()).toHaveLength(3);
});

test('llega hasta ocho golpes, siempre con un sonido distinto mientras la biblioteca los tenga', () => {
  while (canAddHit(dpcm())) addHit(dpcm().id, undefined, store);
  expect(dpcm().kit).toHaveLength(MAX_KIT);
  expect(MAX_KIT).toBe(8);
  expect(dpcm().kit!.slice(0, 4).map((h) => h.name)).toEqual(['Bombo', 'Caja', 'Tom', 'Bombo profundo']);
  expect(new Set(dpcm().kit!.map((h) => h.name)).size).toBe(8);
  expect(new Set(dpcm().kit!.map((h) => h.id)).size).toBe(8);
  expect(addHit(dpcm().id, undefined, store)).toBeNull();
});

test('los golpes nuevos se añaden por su id y suenan con su sample', () => {
  expect(addHit(dpcm().id, 'preset-cencerro', store)).toBe(1);
  expect(dpcm().kit![1]).toMatchObject({ name: 'Cencerro', instrument: { kind: 'dpcm', sampleId: 'cencerro' } });
  expect(addHit(noise().id, 'preset-crash', store)).toBe(2);
  expect(noise().kit![2]).toMatchObject({ name: 'Crash', instrument: { kind: 'noise' } });
  // Cada uno va en su canal.
  expect(addHit(noise().id, 'preset-cencerro', store)).toBeNull();
  expect(addHit(dpcm().id, 'preset-crash', store)).toBeNull();
  // Un solo paso de deshacer cada uno.
  store.getState().undo();
  store.getState().undo();
  expect(names()).toEqual(['Caja de ruido', 'Hi-hat']);
  expect(dpcm().kit).toHaveLength(1);
});

test('nextHitPreset solo ofrece batería del tipo de la pista', () => {
  expect(nextHitPreset(noise())!.instrument.id).toBe('preset-chasquido');
  expect(nextHitPreset(song().tracks[0]!)).toBeUndefined();
});

test('quitar un golpe borra sus notas en todos los patrones y baja las de las filas siguientes', () => {
  const id = noise().id;
  addHit(id, undefined, store);
  store.getState().edit((s) => {
    s.patterns.push(createPattern('Otro', 1));
    s.patterns.forEach((p, i) => {
      for (const row of [0, 1, 2]) {
        p.notes.push(createNote({ trackId: id, start: row * 24 + i * 96, length: 24, pitch: row }));
      }
      p.notes.push(createNote({ trackId: dpcm().id, start: 0, length: 24, pitch: 0 }));
    });
  });
  const before = song();
  expect(removeHit(id, 1, store)).toBe(true);
  expect(names()).toEqual(['Caja de ruido', 'Chasquido']);
  const rows = song().patterns.map((p) => p.notes.map((n) => [n.trackId === id, n.start, n.pitch]));
  expect(rows).toEqual([
    [[true, 0, 0], [true, 48, 1], [false, 0, 0]],
    [[true, 96, 0], [true, 144, 1], [false, 0, 0]],
  ]);
  store.getState().undo();
  expect(song()).toBe(before);
});

test('el golpe seleccionado sigue siendo el mismo al quitar uno de más arriba', () => {
  addHit(noise().id, undefined, store);
  store.getState().selectTrack(noise().id);
  store.getState().selectHit(2);
  removeHit(noise().id, 0, store);
  expect(store.getState().selectedHit).toBe(1);
  removeHit(noise().id, 1, store);
  expect(store.getState().selectedHit).toBe(0);
});

test('el último golpe no se puede quitar', () => {
  expect(removeHit(dpcm().id, 0, store)).toBe(false);
  expect(removeHit(noise().id, 7, store)).toBe(false);
  expect(removeHit(song().tracks[0]!.id, 0, store)).toBe(false);
  expect(dpcm().kit).toHaveLength(1);
  expect(store.getState().canUndo).toBe(false);
});

test('con un paquete instalado, «Añadir golpe» ofrece antes los incorporados y luego los del paquete', () => {
  setPackPresets(packPresets(examplePack()));
  try {
    // Los incorporados van primero: lo que ofrecía antes sigue igual.
    expect(nextHitPreset(noise())!.instrument.id).toBe('preset-chasquido');
    // Con todos los de ruido incorporados en el kit, el siguiente es el del paquete.
    const builtIn = BUILT_IN_PRESETS.filter((p) => p.category === 'bateria' && p.instrument.kind === 'noise');
    const track = { ...noise(), kit: builtIn.map((p, i) => ({ id: `h${i}`, name: p.instrument.name, pitch: p.pitch, instrument: p.instrument })) };
    expect(nextHitPreset(track)!.instrument.name).toBe('Escobilla');
    // Y por su id, un golpe del paquete con sample se añade y la canción guarda el sample.
    const bongo = findPreset('pack:sonidos-extra/bongo')!;
    expect(addHit(dpcm().id, bongo.instrument.id, store)).toBe(1);
    expect(dpcm().kit![1]!.instrument.sampleId).toBe(bongo.instrument.sampleId);
    expect(song().samples).toEqual(bongo.samples);
    store.getState().undo();
    expect(song().samples).toEqual({});
  } finally {
    setPackPresets([]);
  }
});

afterEach(() => setPackPresets([]));
