import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { createEngine } from '../audio/wasm';
import { compilePattern } from './compile';
import { createNote, createSong } from './factory';
import { BUILT_IN_PRESETS, DRUM_GROUPS, findPreset, libraryPresets, sameSound, setPackPresets, setUserPresets } from './presets';

const PRESETS = BUILT_IN_PRESETS;
import { parseSong, serializeSong } from './file';
import { SAMPLES } from './samples';
import { isDrumKind, type Macro } from './types';

const wasm = readFileSync(new URL('../../public/pulso8.wasm', import.meta.url));
const CATEGORIES = ['melodias', 'bajos', 'arpegios', 'bateria', 'efectos'] as const;

describe('presets', () => {
  test('hay al menos 24 y 3 por categoría', () => {
    expect(PRESETS.length).toBeGreaterThanOrEqual(24);
    for (const category of CATEGORIES) {
      expect(PRESETS.filter((p) => p.category === category).length).toBeGreaterThanOrEqual(3);
    }
  });

  test('nombres e ids únicos, y se encuentran por id', () => {
    const names = PRESETS.map((p) => p.instrument.name);
    expect(new Set(names).size).toBe(names.length);
    const ids = PRESETS.map((p) => p.instrument.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const p of PRESETS) expect(findPreset(p.instrument.id)).toBe(p);
    expect(findPreset('no existe')).toBeUndefined();
  });

  test('secuencias válidas para el motor', () => {
    const check = (macro: Macro, min: number, max: number) => {
      expect(macro.values.length).toBeGreaterThan(0);
      expect(macro.values.length).toBeLessThanOrEqual(32);
      expect(macro.values.every((v) => Number.isInteger(v) && v >= min && v <= max)).toBe(true);
      for (const index of [macro.loop, macro.release]) {
        expect(index).toBeGreaterThanOrEqual(-1);
        expect(index).toBeLessThan(macro.values.length);
      }
    };
    for (const { instrument: i, category, pitch } of PRESETS) {
      check(i.volume, 0, 15);
      check(i.arpeggio, -48, 48);
      check(i.pitch, -1024, 1024);
      check(i.timbre, 0, i.kind === 'pulse' ? 3 : i.kind === 'noise' ? 1 : 0);
      if (isDrumKind(i.kind)) expect(pitch).toBeGreaterThanOrEqual(0), expect(pitch).toBeLessThanOrEqual(15);
      else expect(pitch).toBeGreaterThanOrEqual(24), expect(pitch).toBeLessThanOrEqual(108);
      if (category !== 'efectos') expect(category === 'bateria').toBe(isDrumKind(i.kind));
      if (i.kind === 'dpcm') expect(SAMPLES[i.sampleId!]).toBeDefined();
      else expect(i.sampleId).toBeUndefined();
    }
  });

  test('sin paquetes, la biblioteca son los incorporados', () => {
    expect(libraryPresets()).toBe(BUILT_IN_PRESETS);
  });

  test('hay 20 golpes nuevos, después de los de siempre y con nombres en español', () => {
    const classic = ['Bombo', 'Caja', 'Tom', 'Caja de ruido', 'Chasquido', 'Hi-hat', 'Hi-hat abierto', 'Platillo'];
    const added = [
      ...['Caja corta', 'Caja larga', 'Caja con cola', 'Rimshot', 'Palmas', 'Shaker', 'Hi-hat pedal', 'Crash'],
      ...['Tom de ruido agudo', 'Tom de ruido medio', 'Tom de ruido grave'],
      ...['Bombo profundo', 'Bombo seco', 'Tom grave', 'Tom medio', 'Tom agudo', 'Timbal'],
      ...['Cencerro', 'Palmas de estudio', 'Impacto'],
    ];
    expect(added).toHaveLength(20);
    const names = PRESETS.map((p) => p.instrument.name);
    for (const name of added) expect(names, name).toContain(name);
    // Los de siempre siguen donde estaban, delante de los nuevos: lo que ofrece «Añadir golpe» no cambia.
    const drumNames = PRESETS.filter((p) => p.category === 'bateria').map((p) => p.instrument.name);
    expect(drumNames.slice(0, classic.length).sort()).toEqual([...classic].sort());
    expect(PRESETS.find((p) => p.instrument.name === 'Impacto')!.category).toBe('efectos');
  });

  test('toda la batería está en un apartado conocido y los apartados tienen nombre', async () => {
    const { es } = await import('../i18n/es');
    for (const p of PRESETS.filter((x) => x.category === 'bateria')) {
      expect(DRUM_GROUPS, p.instrument.name).toContain(p.group);
      expect(es.sounds.groups[p.group!], p.instrument.name).toBeTruthy();
    }
    for (const group of DRUM_GROUPS) expect(PRESETS.some((p) => p.group === group)).toBe(true);
  });

  test('un golpe nuevo cabe en el formato: se guarda en un kit y se vuelve a abrir igual', () => {
    const song = createSong();
    const noise = song.tracks.find((t) => t.kind === 'noise')!;
    const dpcm = song.tracks.find((t) => t.kind === 'dpcm')!;
    const added = PRESETS.filter((p) => p.category === 'bateria');
    for (const [track, kind] of [[noise, 'noise'], [dpcm, 'dpcm']] as const) {
      track.kit = added
        .filter((p) => p.instrument.kind === kind)
        .slice(-8)
        .map((p, i) => ({ id: `h${kind}${i}`, name: p.instrument.name, pitch: p.pitch, instrument: structuredClone(p.instrument) }));
    }
    const parsed = parseSong(serializeSong(song));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.song.tracks.find((t) => t.kind === 'noise')!.kit).toEqual(noise.kit);
      expect(parsed.song.tracks.find((t) => t.kind === 'dpcm')!.kit).toEqual(dpcm.kit);
    }
  });

  test('los sonidos sostenidos tienen salida de volumen', () => {
    for (const { category, instrument } of PRESETS) {
      if (category === 'melodias' || category === 'bajos' || category === 'arpegios') {
        expect(instrument.volume.release, instrument.name).toBeGreaterThanOrEqual(0);
      }
    }
  });

  test('hay triángulos, ruido y DPCM, y los de batería son de ruido o DPCM', () => {
    const kinds = new Set(PRESETS.map((p) => p.instrument.kind));
    expect([...kinds].sort()).toEqual(['dpcm', 'noise', 'pulse', 'triangle']);
  });

  test('sameSound ignora el id pero no el sonido', () => {
    const [a, b] = [PRESETS[0]!.instrument, PRESETS[1]!.instrument];
    expect(sameSound(a, { ...structuredClone(a), id: 'otro' })).toBe(true);
    expect(sameSound(a, b)).toBe(false);
  });

  test.each(PRESETS.map((p) => [p.instrument.name, p] as const))('%s suena', async (_name, preset) => {
    const song = createSong();
    const track = song.tracks.find((t) => t.kind === preset.instrument.kind)!;
    if (track.kit) {
      track.kit[0] = { ...track.kit[0]!, pitch: preset.pitch, instrument: preset.instrument };
    } else {
      track.instrument = preset.instrument;
    }
    song.patterns[0]!.notes.push(
      createNote({ trackId: track.id, start: 0, length: 96, pitch: track.kit ? 0 : preset.pitch }),
    );
    const engine = await createEngine(48000, wasm);
    engine.load(compilePattern(song, song.patterns[0]!.id).words);
    engine.play();
    const { left } = engine.render(24000);
    expect(left.reduce((peak, s) => Math.max(peak, Math.abs(s)), 0)).toBeGreaterThan(0.01);
  });
});

describe('orden de la biblioteca', () => {
  test('user presets go between built-in and packs', () => {
    const mk = (id: string, extra: object = {}) => ({ ...structuredClone(BUILT_IN_PRESETS[0]!), instrument: { ...structuredClone(BUILT_IN_PRESETS[0]!.instrument), id }, ...extra });
    setPackPresets([mk('pack:x/a')]);
    setUserPresets([mk('pack:mis-sonidos/b', { own: true })]);
    const ids = libraryPresets().map((p) => p.instrument.id);
    expect(ids.slice(-2)).toEqual(['pack:mis-sonidos/b', 'pack:x/a']);
    expect(ids).toHaveLength(BUILT_IN_PRESETS.length + 2);
    expect(findPreset('pack:mis-sonidos/b')).toBeDefined();
    setUserPresets([]);
    expect(libraryPresets().map((p) => p.instrument.id).slice(-1)).toEqual(['pack:x/a']);
    setPackPresets([]);
    expect(libraryPresets()).toBe(BUILT_IN_PRESETS);
  });
});
