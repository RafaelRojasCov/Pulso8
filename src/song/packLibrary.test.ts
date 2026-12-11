import { afterEach, describe, expect, test, vi } from 'vitest';
import { es } from '../i18n/es';
import { applyPreset } from './applyPreset';
import type { KeyValue } from './autosave';
import { compilePattern } from './compile';
import { createSong } from './factory';
import { parseSong, serializeSong } from './file';
import { examplePackText } from './fixtures/examplePack';
import { createPackLibrary, PACKS_KEY } from './packLibrary';
import { BUILT_IN_PRESETS, findPreset, libraryPresets, setPackPresets } from './presets';
import { createStudioStore } from './store';

/** IndexedDB falso: un Map, con los mismos métodos que usa la aplicación. */
function memory(initial: Record<string, unknown> = {}) {
  const data = new Map<string, unknown>(Object.entries(initial));
  const kv = {
    get: vi.fn(async (key: string) => structuredClone(data.get(key))),
    set: vi.fn(async (key: string, value: unknown) => void data.set(key, structuredClone(value))),
    del: vi.fn(async (key: string) => void data.delete(key)),
  } satisfies KeyValue;
  return { data, kv };
}

/** El paquete de ejemplo cambiado por `change`, como texto. */
function variant(change: (pack: Record<string, unknown>) => void): string {
  const pack = JSON.parse(examplePackText()) as Record<string, unknown>;
  change(pack);
  return JSON.stringify(pack);
}

const t = es.packs;
const ids = () => libraryPresets().map((p) => p.instrument.id);

afterEach(() => setPackPresets([]));

describe('instalar', () => {
  test('un paquete válido llega a la biblioteca, detrás de los incorporados, y se guarda', async () => {
    const mem = memory();
    const library = createPackLibrary({ kv: mem.kv });
    const result = await library.install(examplePackText(), 'sonidos-extra.pulso8pack');
    expect(result).toMatchObject({ ok: true, kind: 'installed', message: t.installed('Sonidos extra', '1.0', '6 sonidos') });
    expect(library.store.getState().packs.map((p) => p.id)).toEqual(['sonidos-extra']);
    expect(libraryPresets().slice(0, BUILT_IN_PRESETS.length)).toEqual(BUILT_IN_PRESETS);
    expect(ids().slice(BUILT_IN_PRESETS.length)).toEqual([
      'pack:sonidos-extra/campanilla',
      'pack:sonidos-extra/bajo-sintetico',
      'pack:sonidos-extra/acorde-suspendido',
      'pack:sonidos-extra/bongo',
      'pack:sonidos-extra/escobilla',
      'pack:sonidos-extra/vida-extra',
    ]);
    expect(findPreset('pack:sonidos-extra/bongo')!.pack).toEqual({ id: 'sonidos-extra', name: 'Sonidos extra' });
    const stored = mem.data.get(PACKS_KEY) as { packs: string[] };
    expect(stored.packs).toHaveLength(1);
  });

  test('un paquete inválido no se instala y dice por qué', async () => {
    const mem = memory();
    const library = createPackLibrary({ kv: mem.kv });
    const result = await library.install(variant((p) => (p.version = 'uno')), 'malo.pulso8pack');
    expect(result).toEqual({
      ok: false,
      message: t.invalid('malo.pulso8pack', t.errors.inPack(t.errors.version('version'))),
    });
    expect(library.store.getState().packs).toEqual([]);
    expect(libraryPresets()).toBe(BUILT_IN_PRESETS);
    expect(mem.kv.set).not.toHaveBeenCalled();
  });

  test('el mismo id con otra versión lo actualiza en su sitio, y lo dice', async () => {
    const library = createPackLibrary({ kv: memory().kv });
    await library.install(examplePackText(), 'a.pulso8pack');
    await library.install(variant((p) => ((p.id = 'otro'), (p.name = 'Otro'))), 'otro.pulso8pack');
    const newer = variant((p) => {
      p.version = '1.1';
      // La versión nueva quita un sonido y cambia otro.
      const sounds = p.sounds as Array<{ instrument: { id: string; name: string } }>;
      p.sounds = sounds.filter((s) => s.instrument.id !== 'vida-extra');
      sounds[0]!.instrument.name = 'Campanilla clara';
    });
    const result = await library.install(newer, 'b.pulso8pack');
    expect(result).toMatchObject({ ok: true, kind: 'updated', message: t.updated('Sonidos extra', '1.0', '1.1', '5 sonidos') });
    expect(library.store.getState().packs.map((p) => [p.id, p.version])).toEqual([
      ['sonidos-extra', '1.1'],
      ['otro', '1.0'],
    ]);
    expect(findPreset('pack:sonidos-extra/vida-extra')).toBeUndefined();
    expect(findPreset('pack:sonidos-extra/campanilla')!.instrument.name).toBe('Campanilla clara');
    expect(findPreset('pack:otro/vida-extra')).toBeDefined();
  });

  test('la misma versión otra vez se reinstala sin duplicarse', async () => {
    const library = createPackLibrary({ kv: memory().kv });
    await library.install(examplePackText(), 'a.pulso8pack');
    const result = await library.install(examplePackText(), 'a.pulso8pack');
    expect(result).toMatchObject({ ok: true, kind: 'reinstalled', message: t.reinstalled('Sonidos extra', '1.0') });
    expect(library.store.getState().packs).toHaveLength(1);
    expect(new Set(ids()).size).toBe(ids().length);
  });

  test('si no se puede guardar en el equipo, se instala hasta cerrar y lo avisa', async () => {
    const mem = memory();
    mem.kv.set.mockRejectedValue(new Error('lleno'));
    const library = createPackLibrary({ kv: mem.kv });
    const result = await library.install(examplePackText(), 'a.pulso8pack');
    expect(result.ok).toBe(true);
    expect(result.message).toBe(`${t.installed('Sonidos extra', '1.0', '6 sonidos')} ${t.notStored}`);
    expect(findPreset('pack:sonidos-extra/bongo')).toBeDefined();
  });
});

describe('desinstalar', () => {
  test('quita sus sonidos de la biblioteca y del equipo', async () => {
    const mem = memory();
    const library = createPackLibrary({ kv: mem.kv });
    await library.install(examplePackText(), 'a.pulso8pack');
    expect(await library.uninstall('sonidos-extra')).toBe(t.uninstalled('Sonidos extra'));
    expect(library.store.getState().packs).toEqual([]);
    expect(libraryPresets()).toBe(BUILT_IN_PRESETS);
    expect(mem.data.get(PACKS_KEY)).toEqual({ packs: [] });
    expect(await library.uninstall('no-existe')).toBeNull();
  });

  test('una canción que usa un sonido del paquete suena igual sin él, también al reabrirla', async () => {
    const library = createPackLibrary({ kv: memory().kv });
    await library.install(examplePackText(), 'a.pulso8pack');
    const studio = createStudioStore(createSong());
    const dpcm = studio.getState().song.tracks[4]!.id;
    expect(applyPreset('pack:sonidos-extra/bongo', { trackId: dpcm }, studio)).toBe(true);
    expect(applyPreset('pack:sonidos-extra/campanilla', { trackId: studio.getState().song.tracks[0]!.id }, studio)).toBe(true);
    const song = studio.getState().song;
    const patternId = song.patterns[0]!.id;
    const before = compilePattern(song, patternId).words;
    const file = serializeSong(song);

    await library.uninstall('sonidos-extra');
    expect(compilePattern(song, patternId).words).toEqual(before);
    // En otro equipo, sin el paquete: el archivo trae el sample.
    const reopened = parseSong(file);
    if (!reopened.ok) throw new Error(reopened.reason);
    expect(compilePattern(reopened.song, patternId).words).toEqual(before);
    expect(reopened.song.tracks[4]!.kit![0]!.name).toBe('Bongó');
  });
});

describe('guardar en el equipo', () => {
  test('los instalados siguen ahí al volver a abrir la aplicación', async () => {
    const mem = memory();
    const first = createPackLibrary({ kv: mem.kv });
    await first.install(examplePackText(), 'a.pulso8pack');
    await first.install(variant((p) => ((p.id = 'otro'), (p.name = 'Otro'))), 'otro.pulso8pack');
    setPackPresets([]);

    const second = createPackLibrary({ kv: mem.kv });
    expect(await second.load()).toBe('loaded');
    expect(second.store.getState().packs.map((p) => p.id)).toEqual(['sonidos-extra', 'otro']);
    expect(findPreset('pack:otro/bongo')).toBeDefined();
  });

  test('sin nada guardado no hay paquetes', async () => {
    const library = createPackLibrary({ kv: memory().kv });
    expect(await library.load()).toBe('none');
    expect(libraryPresets()).toBe(BUILT_IN_PRESETS);
  });

  test('lo guardado que no se entiende se salta y se conserva', async () => {
    const newer = variant((p) => (p.formatVersion = 2));
    const mem = memory({ [PACKS_KEY]: { packs: [newer, examplePackText()] } });
    const library = createPackLibrary({ kv: mem.kv });
    expect(await library.load()).toBe('loaded');
    expect(library.store.getState().packs.map((p) => p.id)).toEqual(['sonidos-extra']);
    await library.uninstall('sonidos-extra');
    expect(mem.data.get(PACKS_KEY)).toEqual({ packs: [newer] });
  });

  test('si el almacén no responde, no se escribe encima de lo que no se pudo leer', async () => {
    vi.useFakeTimers();
    try {
      const mem = memory({ [PACKS_KEY]: { packs: [examplePackText()] } });
      mem.kv.get.mockImplementation(() => new Promise(() => {}));
      const library = createPackLibrary({ kv: mem.kv, readTimeout: 100 });
      const loading = library.load();
      await vi.advanceTimersByTimeAsync(100);
      expect(await loading).toBe('unavailable');
      const result = await library.install(variant((p) => ((p.id = 'otro'), (p.name = 'Otro'))), 'otro.pulso8pack');
      expect(result.ok && result.message.endsWith(t.notStored)).toBe(true);
      expect(mem.kv.set).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});
