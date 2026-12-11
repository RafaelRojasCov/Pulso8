import { describe, expect, test, vi } from 'vitest';
import { es } from '../i18n/es';
import { safeFileName } from '../platform/files';
import type { KeyValue } from './autosave';
import { bytesToBase64 } from './base64';
import { PACK_LIMITS, parsePack, USER_PACK_ID } from './pack';
import type { Preset } from './presets';
import { createUserSounds, USER_SOUNDS_KEY, userPresetId, type UserSoundInput } from './userSounds';
import type { Instrument } from './types';

function memory(initial: Record<string, unknown> = {}) {
  const data = new Map<string, unknown>(Object.entries(initial));
  const kv = {
    get: vi.fn(async (key: string) => structuredClone(data.get(key))),
    set: vi.fn(async (key: string, value: unknown) => void data.set(key, structuredClone(value))),
    del: vi.fn(async (key: string) => void data.delete(key)),
  } satisfies KeyValue;
  return { data, kv };
}

const macro = (values: number[], loop = -1, release = -1) => ({ values, loop, release });
function pulse(name: string): UserSoundInput {
  const instrument: Instrument = {
    id: 'ignorado',
    name,
    kind: 'pulse',
    volume: macro([15, 10, 6], 2),
    arpeggio: macro([0]),
    pitch: macro([0]),
    timbre: macro([2]),
  };
  return { category: 'melodias', instrument, pitch: 60 };
}
const SAMPLE = bytesToBase64(new Uint8Array([0x55, 0xaa, 0x0f, 0xf0, 0x33]));
function dpcm(name: string, sample = SAMPLE): UserSoundInput {
  const instrument: Instrument = {
    id: 'ignorado',
    name,
    kind: 'dpcm',
    volume: macro([15]),
    arpeggio: macro([0]),
    pitch: macro([0]),
    timbre: macro([0]),
  };
  return { category: 'bateria', group: 'percusion', instrument, pitch: 12, sample };
}

function setup(initial: Record<string, unknown> = {}) {
  const mem = memory(initial);
  const published: (readonly Preset[])[] = [];
  const sounds = createUserSounds({ kv: mem.kv, publish: (p) => void published.push(p) });
  return { ...mem, published, sounds, lastPublished: () => published[published.length - 1]! };
}

describe('Mis sonidos', () => {
  test('starts empty and loads empty', async () => {
    const { sounds } = setup();
    expect(sounds.store.getState().sounds).toEqual([]);
    expect(await sounds.load()).toBe('none');
    expect(sounds.store.getState().sounds).toEqual([]);
  });

  test('unavailable storage blocks writes', async () => {
    const mem = memory();
    mem.kv.get.mockRejectedValue(new Error('no'));
    const sounds = createUserSounds({ kv: mem.kv, publish: () => {}, readTimeout: 20 });
    expect(await sounds.load()).toBe('unavailable');
    const result = await sounds.add(pulse('Chispa'));
    expect(result.ok).toBe(true);
    expect(mem.kv.set).not.toHaveBeenCalled();
  });

  test('add derives a unique id', async () => {
    const { sounds } = setup();
    const a = await sounds.add(pulse('Chispa'));
    expect(a).toMatchObject({ ok: true, sound: { id: 'chispa', presetId: userPresetId('chispa') } });
    const again = await sounds.add(pulse('Chispa'));
    expect(again).toMatchObject({ ok: false, reason: 'name' });
    const b = await sounds.add(pulse('CHISPA'));
    expect(b).toMatchObject({ ok: false, reason: 'name' });
    const c = await sounds.add(pulse('Chispa!'));
    expect(c).toMatchObject({ ok: true, sound: { id: 'chispa-2' } });
    expect(sounds.copyName('Chispa')).toBe('Chispa (copia)');
    await sounds.add(pulse('Chispa (copia)'));
    expect(sounds.copyName('Chispa')).toBe('Chispa (copia 2)');
    expect(sounds.copyName('x'.repeat(40)).length).toBeLessThanOrEqual(40);
    expect(sounds.copyName('Bombo')).toBe('Bombo (copia)');
  });

  test('a name used by a built-in sound is rejected in the name field', async () => {
    const { sounds } = setup();
    expect(await sounds.add(pulse('Bombo'))).toMatchObject({ ok: false, reason: 'name' });
  });

  test('add publishes presets marked own', async () => {
    const { sounds, lastPublished, data } = setup();
    const result = await sounds.add(pulse('Chispa'));
    expect(result.ok).toBe(true);
    const [preset] = lastPublished();
    expect(preset).toMatchObject({ own: true, pack: { id: USER_PACK_ID, name: es.userSounds.name } });
    expect(preset!.instrument.id).toBe(userPresetId('chispa'));
    expect(preset!.instrument.id).toBe(`pack:mis-sonidos/chispa`);
    expect(data.has(USER_SOUNDS_KEY)).toBe(true);
    expect(sounds.get('chispa')?.instrument.name).toBe('Chispa');
  });

  test('update keeps the id', async () => {
    const { sounds } = setup();
    await sounds.add(pulse('Chispa'));
    const input = pulse('Rayo');
    input.instrument.id = 'otro';
    const result = await sounds.update('chispa', input);
    expect(result).toMatchObject({ ok: true, sound: { id: 'chispa' } });
    expect(sounds.get('chispa')?.instrument.name).toBe('Rayo');
    expect(sounds.get('chispa')?.instrument.id).toBe('chispa');
    expect(sounds.store.getState().sounds).toHaveLength(1);
    // Se puede guardar con su propio nombre.
    expect(await sounds.update('chispa', pulse('Rayo'))).toMatchObject({ ok: true });
    expect(await sounds.update('nada', pulse('X'))).toMatchObject({ ok: false, reason: 'other' });
    await sounds.add(pulse('Otro'));
    expect(await sounds.update('chispa', pulse('otro'))).toMatchObject({ ok: false, reason: 'name' });
  });

  test('remove drops unused samples from storage', async () => {
    const { sounds, data } = setup();
    await sounds.add(dpcm('Golpe'));
    await sounds.add(pulse('Chispa'));
    const stored = () => data.get(USER_SOUNDS_KEY) as { sounds: unknown[]; samples: Record<string, string> };
    expect(Object.keys(stored().samples)).toEqual(['golpe']);
    expect(await sounds.remove('golpe')).toBe(true);
    expect(stored().samples).toEqual({});
    expect(stored().sounds).toHaveLength(1);
    expect(await sounds.remove('golpe')).toBe(false);
  });

  test('dpcm without sample fails', async () => {
    const { sounds } = setup();
    const input = dpcm('Golpe');
    delete input.sample;
    expect(await sounds.add(input)).toMatchObject({ ok: false, reason: 'other' });
    expect(await sounds.add({ ...dpcm('Golpe'), sample: '***' })).toMatchObject({ ok: false, reason: 'other' });
    expect(await sounds.add({ ...dpcm('Golpe'), sample: bytesToBase64(new Uint8Array(PACK_LIMITS.sampleBytes + 1)) })).toMatchObject({
      ok: false,
    });
    expect(sounds.store.getState().sounds).toEqual([]);
  });

  test('invalid sounds are not saved', async () => {
    const { sounds, kv } = setup();
    const input = pulse('Roto');
    input.instrument.volume = macro([99]);
    const result = await sounds.add(input);
    expect(result).toMatchObject({ ok: false, reason: 'other' });
    expect(kv.set).not.toHaveBeenCalled();
  });

  test('full at 64 sounds', async () => {
    const { sounds } = setup();
    for (let i = 0; i < PACK_LIMITS.sounds; i++) {
      const r = await sounds.add(pulse(`Sonido ${i}`));
      expect(r.ok).toBe(true);
    }
    expect(await sounds.add(pulse('Uno más'))).toMatchObject({ ok: false, reason: 'full' });
  });

  test('full at 16 samples', async () => {
    const { sounds } = setup();
    for (let i = 0; i < PACK_LIMITS.samples; i++) expect((await sounds.add(dpcm(`Golpe ${i}`))).ok).toBe(true);
    expect(await sounds.add(dpcm('Golpe extra'))).toMatchObject({ ok: false, reason: 'full' });
    expect((await sounds.add(pulse('Pulso'))).ok).toBe(true);
  });

  test('loads what was saved', async () => {
    const a = setup();
    await a.sounds.add(dpcm('Golpe'));
    await a.sounds.add(pulse('Chispa'));
    const b = setup({ [USER_SOUNDS_KEY]: a.data.get(USER_SOUNDS_KEY) });
    expect(await b.sounds.load()).toBe('loaded');
    expect(b.sounds.store.getState().sounds.map((s) => s.id)).toEqual(['golpe', 'chispa']);
    expect(b.sounds.get('golpe')?.sample).toBe(SAMPLE);
    expect(b.lastPublished()).toHaveLength(2);
    expect(b.lastPublished()[0]!.samples).toBeDefined();
  });

  test('keeps unreadable sounds on load', async () => {
    const a = setup();
    await a.sounds.add(pulse('Chispa'));
    const saved = structuredClone(a.data.get(USER_SOUNDS_KEY)) as { sounds: unknown[]; samples: Record<string, string> };
    const broken = { category: 'tubos', instrument: { id: 'raro', name: 'Raro', kind: 'flauta' }, pitch: 1 };
    saved.sounds.push(broken);
    const b = setup({ [USER_SOUNDS_KEY]: saved });
    expect(await b.sounds.load()).toBe('loaded');
    expect(b.sounds.store.getState().sounds).toHaveLength(1);
    expect((await b.sounds.add(pulse('Nuevo'))).ok).toBe(true);
    const after = b.data.get(USER_SOUNDS_KEY) as { sounds: unknown[] };
    expect(after.sounds).toContainEqual(broken);
    expect(after.sounds).toHaveLength(3);
  });

  test('a newer or unknown saved format is not overwritten', async () => {
    const b = setup({ [USER_SOUNDS_KEY]: { version: 2, sounds: [], samples: {} } });
    expect(await b.sounds.load()).toBe('unavailable');
    await b.sounds.add(pulse('Chispa'));
    expect(b.kv.set).not.toHaveBeenCalled();
  });

  const META = { id: 'mi-paquete', name: 'Mi paquete', version: '1.0', author: 'Ana', description: 'Prueba' };

  test('export round-trips through parsePack', async () => {
    const { sounds } = setup();
    await sounds.add(pulse('Chispa'));
    await sounds.add(dpcm('Golpe'));
    await sounds.add(dpcm('Otro golpe', bytesToBase64(new Uint8Array([1, 2, 3]))));
    const result = sounds.exportPack(['chispa', 'golpe'], META);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.fileName).toBe(safeFileName(META.name, 'pulso8pack'));
    const parsed = parsePack(result.text);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.pack.sounds.map((s) => s.instrument.name)).toEqual(['Chispa', 'Golpe']);
    expect(Object.keys(parsed.pack.samples)).toEqual(['golpe']);
    expect(parsed.pack.samples.golpe).toBe(SAMPLE);
    expect(parsed.pack.id).toBe('mi-paquete');
  });

  test('export refuses empty selection or bad meta', async () => {
    const { sounds } = setup();
    await sounds.add(pulse('Chispa'));
    for (const result of [
      sounds.exportPack([], META),
      sounds.exportPack(['nada'], META),
      sounds.exportPack(['chispa'], { ...META, author: '' }),
      sounds.exportPack(['chispa'], { ...META, id: USER_PACK_ID }),
      sounds.exportPack(['chispa'], { ...META, version: 'uno' }),
    ]) {
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toMatch(/[a-záéíóú]/i);
    }
  });
});
