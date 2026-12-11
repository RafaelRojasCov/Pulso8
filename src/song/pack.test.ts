import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { es } from '../i18n/es';
import { base64ToBytes, bytesToBase64 } from './base64';
import { PACK_LIMITS, packPresets, parsePack, serializePack, slugify, USER_PACK_ID, validateSound } from './pack';
import { SAMPLES } from './samples';

const E = es.packs.errors;
const SAMPLE = bytesToBase64(new Uint8Array([0x55, 0xaa, 0x0f, 0xf0, 0x33]));

type Json = Record<string, unknown>;

/** Un paquete válido y pequeño: un pulso, un ruido y un sample. */
function good(): Json {
  return {
    format: 'pulso8pack',
    formatVersion: 1,
    id: 'prueba',
    name: 'Prueba',
    version: '1.0',
    author: 'Ana',
    description: 'Para las pruebas.',
    sounds: [
      {
        category: 'melodias',
        instrument: {
          id: 'silbido',
          name: 'Silbido',
          kind: 'pulse',
          volume: { values: [15, 12, 10], loop: 2, release: -1 },
          arpeggio: { values: [0], loop: -1, release: -1 },
          pitch: { values: [0, 4, 0, -4], loop: 0, release: -1 },
          timbre: { values: [2], loop: -1, release: -1 },
        },
        pitch: 72,
      },
      {
        category: 'bateria',
        group: 'cajas',
        instrument: { id: 'chas', name: 'Chas', kind: 'noise', volume: { values: [15, 8, 0] } },
        pitch: 6,
      },
      {
        category: 'bateria',
        group: 'Mis golpes',
        instrument: { id: 'pum', name: 'Pum', kind: 'dpcm', volume: { values: [15] }, sampleId: 'pum' },
        pitch: 15,
      },
    ],
    samples: { pum: SAMPLE },
  };
}

const parse = (pack: Json) => parsePack(JSON.stringify(pack));
const sounds = (pack: Json) => pack.sounds as Json[];
const inst = (pack: Json, n: number) => sounds(pack)[n]!.instrument as Json;

/** El mensaje de error de un paquete cambiado con `change`. */
function error(change: (pack: Json) => void): string {
  const pack = good();
  change(pack);
  const result = parse(pack);
  if (result.ok) throw new Error('se esperaba un paquete inválido');
  return result.error;
}

describe('un paquete válido', () => {
  test('se lee con todos sus datos', () => {
    const result = parse(good());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const { pack } = result;
    expect(pack).toMatchObject({ id: 'prueba', name: 'Prueba', version: '1.0', author: 'Ana', description: 'Para las pruebas.' });
    expect(pack.sounds).toHaveLength(3);
    // Lo que falta se completa como en un preset: secuencias de un solo 0, sin loop ni salida.
    expect(pack.sounds[1]!.instrument).toEqual({
      id: 'chas',
      name: 'Chas',
      kind: 'noise',
      volume: { values: [15, 8, 0], loop: -1, release: -1 },
      arpeggio: { values: [0], loop: -1, release: -1 },
      pitch: { values: [0], loop: -1, release: -1 },
      timbre: { values: [0], loop: -1, release: -1 },
    });
  });

  test('sus sonidos son presets con id propio, la marca del paquete y su sample', () => {
    const result = parse(good());
    if (!result.ok) throw new Error(result.error);
    const presets = packPresets(result.pack);
    expect(presets.map((p) => p.instrument.id)).toEqual(['pack:prueba/silbido', 'pack:prueba/chas', 'pack:prueba/pum']);
    for (const p of presets) expect(p.pack).toEqual({ id: 'prueba', name: 'Prueba' });
    expect(presets[0]).toMatchObject({ category: 'melodias', pitch: 72 });
    expect(presets[0]!.group).toBeUndefined();
    expect(presets[0]!.samples).toBeUndefined();
    expect(presets[1]!.group).toBe('cajas');

    const pum = presets[2]!;
    const sampleId = pum.instrument.sampleId!;
    // El sample se nombra por su contenido: otro contenido con el mismo nombre no se confunde.
    expect(sampleId).toMatch(/^pack:prueba\/pum#[0-9a-f]{14}$/);
    expect(pum.samples).toEqual({ [sampleId]: SAMPLE });
    expect(Object.hasOwn(SAMPLES, sampleId)).toBe(false);

    const other = good();
    (other.samples as Json).pum = bytesToBase64(new Uint8Array([1, 2, 3]));
    const changed = parse(other);
    if (!changed.ok) throw new Error(changed.error);
    expect(packPresets(changed.pack)[2]!.instrument.sampleId).not.toBe(sampleId);
  });

  test('se puede guardar y volver a leer igual', () => {
    const result = parse(good());
    if (!result.ok) throw new Error(result.error);
    const again = parsePack(serializePack(result.pack));
    expect(again).toEqual(result);
  });

  test('admite "$schema" y una descripción ausente', () => {
    const pack = good();
    pack.$schema = './paquete.schema.json';
    delete pack.description;
    const result = parse(pack);
    expect(result.ok && result.pack.description).toBe('');
  });

  test('sin samples si ningún sonido es dpcm', () => {
    const pack = good();
    pack.sounds = sounds(pack).slice(0, 2);
    delete pack.samples;
    expect(parse(pack).ok).toBe(true);
  });

  test('el paquete de ejemplo es válido y tiene de 4 a 6 sonidos variados, uno con sample', () => {
    const text = readFileSync(new URL('../../examples/sonidos-extra.pulso8pack', import.meta.url), 'utf8');
    const result = parsePack(text);
    if (!result.ok) throw new Error(result.error);
    const { pack } = result;
    expect(pack.sounds.length).toBeGreaterThanOrEqual(4);
    expect(pack.sounds.length).toBeLessThanOrEqual(6);
    expect(new Set(pack.sounds.map((s) => s.category)).size).toBeGreaterThanOrEqual(3);
    expect(pack.sounds.some((s) => s.instrument.kind === 'dpcm')).toBe(true);
  });
});

describe('un paquete inválido no se lee y dice por qué', () => {
  test('el archivo', () => {
    expect(parsePack('{')).toEqual({ ok: false, error: E.notJson });
    expect(parsePack('[]')).toEqual({ ok: false, error: E.notPack });
    expect(parsePack('null')).toEqual({ ok: false, error: E.notPack });
    expect(error((p) => delete p.format)).toBe(E.notPack);
    expect(error((p) => (p.format = 'pulso8'))).toBe(E.notPack);
    expect(error((p) => (p.formatVersion = 2))).toBe(E.newer(2));
    expect(error((p) => (p.formatVersion = 0))).toBe(E.inPack(E.range('formatVersion', 0, 1, 1)));
    expect(error((p) => (p.formatVersion = '1'))).toBe(E.inPack(E.notInt('formatVersion')));
    const big = 'x'.repeat(PACK_LIMITS.fileBytes + 1);
    expect(parsePack(big)).toEqual({ ok: false, error: E.tooBig(513, PACK_LIMITS.fileBytes / 1024) });
    // Con acentos pesa más de lo que mide.
    const accents = 'é'.repeat(PACK_LIMITS.fileBytes / 2 + 1);
    expect(parsePack(accents).ok).toBe(false);
  });

  test('los datos del paquete', () => {
    expect(error((p) => delete p.name)).toBe(E.inPack(E.missing('name')));
    expect(error((p) => (p.nombre = 'x'))).toBe(E.inPack(E.unknown('nombre')));
    expect(error((p) => (p.name = 3))).toBe(E.inPack(E.notText('name')));
    expect(error((p) => (p.name = '   '))).toBe(E.inPack(E.textSize('name', 1, PACK_LIMITS.packName)));
    expect(error((p) => (p.author = 'a'.repeat(61)))).toBe(E.inPack(E.textSize('author', 1, 60)));
    expect(error((p) => (p.description = 'a'.repeat(401)))).toBe(E.inPack(E.textSize('description', 0, 400)));
    for (const id of ['Mayus', 'con espacio', 'ñandú', '-guion', 'guion-', 'a--b', '', 'a'.repeat(49)]) {
      expect(error((p) => (p.id = id))).toBe(E.inPack(E.slug('id')));
    }
    expect(error((p) => (p.id = 'pulso8'))).toBe(E.reservedId('pulso8'));
    for (const version of ['', 'uno', '1.', 'v1', '1.2.3.4.5']) {
      expect(error((p) => (p.version = version))).toBe(E.inPack(E.version('version')));
    }
    expect(error((p) => (p.sounds = []))).toBe(E.inPack(E.listSize('sounds', 1, PACK_LIMITS.sounds)));
    expect(error((p) => (p.sounds = {}))).toBe(E.inPack(E.notList('sounds')));
    expect(
      error((p) => (p.sounds = Array.from({ length: PACK_LIMITS.sounds + 1 }, () => sounds(good())[0]))),
    ).toBe(E.inPack(E.listSize('sounds', 1, PACK_LIMITS.sounds)));
  });

  test('cada sonido', () => {
    const at = (n: number, name: string | null, problem: string) => E.inSound(n, name, problem);
    expect(error((p) => (sounds(p)[0] = 'x' as never))).toBe(at(1, null, E.notObject('sounds[0]')));
    expect(error((p) => (sounds(p)[0]!.category = 'jazz'))).toBe(at(1, 'Silbido', E.category('jazz')));
    expect(error((p) => delete sounds(p)[0]!.category)).toBe(at(1, 'Silbido', E.missing('category')));
    expect(error((p) => (sounds(p)[0]!.tono = 3))).toBe(at(1, 'Silbido', E.unknown('tono')));
    expect(error((p) => (sounds(p)[1]!.group = ''))).toBe(at(2, 'Chas', E.textSize('group', 1, 40)));
    expect(error((p) => (inst(p, 0).kind = 'saw'))).toBe(at(1, 'Silbido', E.kind('saw')));
    expect(error((p) => (inst(p, 0).volumen = {}))).toBe(at(1, 'Silbido', E.unknown('instrument.volumen')));
    expect(error((p) => delete inst(p, 0).volume)).toBe(at(1, 'Silbido', E.missing('instrument.volume')));
    expect(error((p) => (inst(p, 0).id = 'Silbido'))).toBe(at(1, 'Silbido', E.slug('instrument.id')));
    expect(error((p) => (inst(p, 0).name = ''))).toBe(at(1, null, E.textSize('instrument.name', 1, 40)));
    expect(error((p) => delete inst(p, 0).name)).toBe(at(1, null, E.missing('instrument.name')));
  });

  test('las secuencias, con los límites del motor', () => {
    const at = (problem: string) => E.inSound(1, 'Silbido', problem);
    const volume = (p: Json) => inst(p, 0).volume as Json;
    expect(error((p) => (volume(p).values = [16]))).toBe(at(E.range('instrument.volume.values[0]', 16, 0, 15)));
    expect(error((p) => (volume(p).values = [-1]))).toBe(at(E.range('instrument.volume.values[0]', -1, 0, 15)));
    expect(error((p) => (volume(p).values = [1.5]))).toBe(at(E.notInt('instrument.volume.values[0]')));
    expect(error((p) => (volume(p).values = []))).toBe(at(E.listSize('instrument.volume.values', 1, 32)));
    expect(error((p) => (volume(p).values = new Array(33).fill(1)))).toBe(
      at(E.listSize('instrument.volume.values', 1, 32)),
    );
    expect(error((p) => (volume(p).loop = 3))).toBe(at(E.range('instrument.volume.loop', 3, -1, 2)));
    expect(error((p) => (volume(p).release = -2))).toBe(at(E.range('instrument.volume.release', -2, -1, 2)));
    expect(error((p) => (volume(p).paso = 1))).toBe(at(E.unknown('instrument.volume.paso')));
    expect(error((p) => ((volume(p).loop = 2), (volume(p).release = 1)))).toBe(at(E.loopAfterRelease('instrument.volume')));
    expect(error((p) => ((volume(p).loop = 1), (volume(p).release = 1)))).toBe(at(E.loopAfterRelease('instrument.volume')));
    expect(error((p) => (inst(p, 0).arpeggio = { values: [97] }))).toBe(
      at(E.range('instrument.arpeggio.values[0]', 97, -96, 96)),
    );
    expect(error((p) => (inst(p, 0).pitch = { values: [2049] }))).toBe(
      at(E.range('instrument.pitch.values[0]', 2049, -2048, 2048)),
    );
    // El timbre depende del canal: 4 ciclos en el pulso, 2 modos en el ruido, ninguno en los demás.
    expect(error((p) => (inst(p, 0).timbre = { values: [4] }))).toBe(at(E.range('instrument.timbre.values[0]', 4, 0, 3)));
    expect(error((p) => (inst(p, 1).timbre = { values: [2] }))).toBe(
      E.inSound(2, 'Chas', E.range('instrument.timbre.values[0]', 2, 0, 1)),
    );
    expect(error((p) => (inst(p, 2).timbre = { values: [1] }))).toBe(
      E.inSound(3, 'Pum', E.range('instrument.timbre.values[0]', 1, 0, 0)),
    );
    expect(error((p) => (inst(p, 1).arpeggio = { values: [16] }))).toBe(
      E.inSound(2, 'Chas', E.range('instrument.arpeggio.values[0]', 16, -15, 15)),
    );
  });

  test('la altura con la que se escucha', () => {
    expect(error((p) => (sounds(p)[0]!.pitch = 128))).toBe(E.inSound(1, 'Silbido', E.range('pitch', 128, 0, 127)));
    expect(error((p) => (sounds(p)[1]!.pitch = 16))).toBe(E.inSound(2, 'Chas', E.range('pitch', 16, 0, 15)));
    expect(error((p) => delete sounds(p)[2]!.pitch)).toBe(E.inSound(3, 'Pum', E.missing('pitch')));
  });

  test('ids y nombres únicos, sin pisar los de Pulso8', () => {
    expect(error((p) => (inst(p, 1).id = 'silbido'))).toBe(E.inSound(2, 'Chas', E.duplicateId('silbido')));
    expect(error((p) => (inst(p, 1).name = 'silbido'))).toBe(E.inSound(2, 'silbido', E.duplicateName('silbido')));
    expect(error((p) => (inst(p, 1).name = 'bombo'))).toBe(E.inSound(2, 'bombo', E.builtInName('bombo')));
  });

  test('los samples', () => {
    const samples = (p: Json) => p.samples as Json;
    expect(error((p) => delete inst(p, 2).sampleId)).toBe(E.inSound(3, 'Pum', E.needsSample));
    expect(error((p) => (inst(p, 0).sampleId = 'pum'))).toBe(E.inSound(1, 'Silbido', E.noSample));
    expect(error((p) => (inst(p, 2).sampleId = 'otro'))).toBe(E.inSound(3, 'Pum', E.unknownSample('otro')));
    expect(error((p) => delete p.samples)).toBe(E.inSound(3, 'Pum', E.unknownSample('pum')));
    expect(error((p) => (samples(p).pum = 'no es base64!'))).toBe(E.inSample('pum', E.base64));
    expect(error((p) => (samples(p).pum = 3))).toBe(E.inSample('pum', E.notText('samples.pum')));
    expect(error((p) => (samples(p).pum = ''))).toBe(E.inSample('pum', E.sampleSize(0, 4081)));
    expect(error((p) => (samples(p).pum = bytesToBase64(new Uint8Array(4082))))).toBe(
      E.inSample('pum', E.sampleSize(4082, 4081)),
    );
    expect(parse({ ...good(), samples: { pum: bytesToBase64(new Uint8Array(4081)) } }).ok).toBe(true);
    expect(error((p) => (samples(p).sobra = SAMPLE))).toBe(E.inSample('sobra', E.unusedSample));
    expect(error((p) => (samples(p)['Mal Nombre'] = SAMPLE))).toBe(E.inPack(E.slug('samples.Mal Nombre')));
    expect(error((p) => (p.samples = []))).toBe(E.inPack(E.notObject('samples')));
    expect(
      error((p) => {
        for (let i = 0; i < PACK_LIMITS.samples; i++) samples(p)[`s${i}`] = SAMPLE;
      }),
    ).toBe(E.inPack(E.tooManySamples(PACK_LIMITS.samples)));
  });

  test('base64 estricto', () => {
    expect(base64ToBytes('AAEC')).toEqual(new Uint8Array([0, 1, 2]));
    expect(base64ToBytes('AAE=')).toEqual(new Uint8Array([0, 1]));
    for (const bad of ['AAE', 'A A=', 'AAE=\n', '====', 'AA=A']) expect(base64ToBytes(bad)).toBeNull();
  });
});

describe('el esquema JSON para quien hace paquetes', () => {
  const schema = JSON.parse(readFileSync(new URL('../../docs/paquetes-de-sonidos.schema.json', import.meta.url), 'utf8'));
  const sound = schema.properties.sounds.items;

  test('dice los mismos límites que la validación', () => {
    expect(schema.properties.sounds.maxItems).toBe(PACK_LIMITS.sounds);
    expect(schema.properties.samples.maxProperties).toBe(PACK_LIMITS.samples);
    expect(schema.properties.name.maxLength).toBe(PACK_LIMITS.packName);
    expect(schema.properties.author.maxLength).toBe(PACK_LIMITS.author);
    expect(schema.properties.description.maxLength).toBe(PACK_LIMITS.description);
    expect(schema.properties.id.maxLength).toBe(PACK_LIMITS.id);
    expect(sound.properties.group.maxLength).toBe(PACK_LIMITS.group);
    expect(sound.properties.instrument.properties.name.maxLength).toBe(PACK_LIMITS.soundName);
    expect(sound.properties.instrument.properties.volume.properties.values.maxItems).toBe(PACK_LIMITS.steps);
    expect(sound.properties.category.enum).toEqual(['melodias', 'bajos', 'arpegios', 'bateria', 'efectos']);
    expect(schema.properties.samples.additionalProperties.maxLength).toBe(Math.ceil(PACK_LIMITS.sampleBytes / 3) * 4);
  });

  test('el ejemplo del documento es un paquete válido', () => {
    const doc = readFileSync(new URL('../../docs/paquetes-de-sonidos.md', import.meta.url), 'utf8');
    const block = /```json\n([\s\S]*?)```/.exec(doc)![1]!;
    const result = parsePack(block);
    expect(result.ok ? result.pack.sounds.map((s) => s.instrument.name) : result.error).toEqual(['Silbido', 'Toc']);
  });

  test('el paquete de ejemplo lo usa', () => {
    const example = JSON.parse(readFileSync(new URL('../../examples/sonidos-extra.pulso8pack', import.meta.url), 'utf8'));
    expect(new URL(example.$schema, new URL('../../examples/', import.meta.url)).href).toBe(
      new URL('../../docs/paquetes-de-sonidos.schema.json', import.meta.url).href,
    );
  });
});

describe('Mis sonidos: id reservado, slugify y validateSound', () => {
  test('rejects the reserved user pack id', () => {
    const pack = good();
    pack.id = USER_PACK_ID;
    const result = parsePack(JSON.stringify(pack));
    expect(result).toEqual({ ok: false, error: E.reservedId(USER_PACK_ID) });
  });

  test('slugify', () => {
    expect(slugify('Bajo Ñandú 2')).toBe('bajo-nandu-2');
    expect(slugify('  ')).toBe('sonido');
    expect(slugify('a'.repeat(60))).toHaveLength(48);
    expect(slugify('--¡Hola!--').length).toBeGreaterThan(0);
    for (const text of ['Bajo Ñandú 2', '  ', '???', 'a'.repeat(60), `${'a'.repeat(47)} b`]) {
      expect(slugify(text)).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    }
  });

  const taken = () => ({ ids: new Set<string>(), names: new Set<string>() });
  const first = () => (good().sounds as Json[])[0]!;

  test('validateSound accepts a valid sound', () => {
    const result = validateSound(first(), {}, taken());
    expect(result.ok).toBe(true);
  });

  test('validateSound flags name clashes', () => {
    const value = structuredClone(first()) as { instrument: Json };
    value.instrument.name = 'Bombo';
    const builtIn = validateSound(value, {}, taken());
    expect(builtIn).toMatchObject({ ok: false, reason: 'name', error: expect.stringContaining('Bombo') });
    const dup = validateSound(first(), {}, { ids: new Set(), names: new Set(['silbido']) });
    expect(dup).toMatchObject({ ok: false, reason: 'name' });
    const id = validateSound(first(), {}, { ids: new Set(['silbido']), names: new Set() });
    expect(id).toMatchObject({ ok: false, reason: 'other' });
  });

  test('validateSound messages do not start with the sound number', () => {
    const value = structuredClone(first()) as { pitch: unknown };
    value.pitch = 500;
    const result = validateSound(value, {}, taken());
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).not.toMatch(/^El sonido \d/);
      expect(result.error).toContain('Silbido');
    }
  });
});
