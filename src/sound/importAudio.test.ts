import { describe, expect, test } from 'vitest';
import { es } from '../i18n/es';
import { DPCM_MAX_BYTES, DPCM_RATE_HZ, decodeDpcm } from './dpcm';
import { type DecodedAudio, importAudio } from './importAudio';

const RATE = 44_100;

/** Un `decode` falso que devuelve estos canales, sin mirar los bytes. */
function fakeDecode(channels: Float32Array[], sampleRate = RATE) {
  return async (): Promise<DecodedAudio> => ({
    sampleRate,
    numberOfChannels: channels.length,
    getChannelData: (channel: number) => channels[channel]!,
  });
}

/** `silence` s de silencio, `seconds` s de un seno de `hz` con ese volumen y otros `silence` s de silencio. */
function tone(seconds: number, volume: number, { hz = 220, silence = 0, rate = RATE } = {}): Float32Array {
  const lead = Math.round(silence * rate);
  const body = Math.round(seconds * rate);
  const pcm = new Float32Array(lead + body + lead);
  for (let i = 0; i < body; i++) pcm[lead + i] = volume * Math.sin((2 * Math.PI * hz * i) / rate);
  return pcm;
}

const levelsOf = (bytes: Uint8Array) => Array.from(decodeDpcm(bytes), (x) => (x + 1) * 63);
const empty = new ArrayBuffer(8);

describe('importAudio', () => {
  test('importAudio mixes stereo, trims and normalizes', async () => {
    // Izquierda y derecha opuestas y de distinto volumen: la mezcla no se anula del todo.
    const left = tone(0.3, 0.2, { silence: 0.2 });
    const right = left.map((x) => -0.5 * x);
    const result = await importAudio(empty, fakeDecode([left, right]));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.bytes.length).toBeGreaterThan(0);
    expect(result.truncated).toBe(false);
    // Sin los 0,2 s de silencio de cada lado: queda lo que suena.
    expect(result.seconds).toBeGreaterThan(0.28);
    expect(result.seconds).toBeLessThan(0.32);
    expect(result.bytes.length).toBe(Math.ceil((result.seconds * DPCM_RATE_HZ) / 8));
    // Normalizado: aunque la mezcla era muy floja, recorre buena parte de la escala del chip.
    const levels = levelsOf(result.bytes).slice(64, -1500);
    expect(Math.max(...levels) - Math.min(...levels)).toBeGreaterThan(80);
    expect(Math.max(...levels)).toBeLessThanOrEqual(126);
  });

  test('empieza donde empieza el sonido, no en el silencio', async () => {
    const pcm = tone(0.2, 0.5, { silence: 0.3 });
    const result = await importAudio(empty, fakeDecode([pcm]));
    expect(result.ok && result.seconds).toBeLessThan(0.22);
    // Sube enseguida al centro y ya se mueve: no hay un tramo plano al principio.
    const levels = levelsOf(result.ok ? result.bytes : new Uint8Array());
    const start = levels.slice(32, 400);
    expect(Math.max(...start) - Math.min(...start)).toBeGreaterThan(40);
  });

  test('canales en contrafase que se anulan: usa el más fuerte', async () => {
    const left = tone(0.2, 0.5);
    const right = left.map((x) => -x);
    const result = await importAudio(empty, fakeDecode([left, right]));
    expect(result.ok).toBe(true);
  });

  test('un audio largo se corta a 4081 bytes y lo dice', async () => {
    const result = await importAudio(empty, fakeDecode([tone(3, 0.5)]));
    expect(result).toMatchObject({ ok: true, truncated: true });
    if (!result.ok) return;
    expect(result.bytes).toHaveLength(DPCM_MAX_BYTES);
    expect(levelsOf(result.bytes).at(-1)!).toBeLessThanOrEqual(2);
  });

  test('importAudio rejects silence', async () => {
    expect(await importAudio(empty, fakeDecode([new Float32Array(RATE)]))).toEqual({
      ok: false,
      error: es.sampleImport.silent,
    });
    // Por debajo de -48 dBFS también es silencio.
    expect(await importAudio(empty, fakeDecode([tone(0.5, 0.003)]))).toEqual({ ok: false, error: es.sampleImport.silent });
    // Un audio sin muestras, también.
    expect(await importAudio(empty, fakeDecode([new Float32Array(0)]))).toEqual({ ok: false, error: es.sampleImport.silent });
  });

  test('importAudio rejects undecodable data', async () => {
    const result = await importAudio(empty, async () => {
      throw new DOMException('Unable to decode audio data', 'EncodingError');
    });
    expect(result).toEqual({ ok: false, error: es.sampleImport.unreadable });
    expect(es.sampleImport.unreadable).toMatch(/audio/);
  });

  test('sin canales o con una velocidad imposible no se puede leer', async () => {
    expect(await importAudio(empty, fakeDecode([]))).toEqual({ ok: false, error: es.sampleImport.unreadable });
    expect(await importAudio(empty, fakeDecode([tone(0.2, 0.5)], 0))).toEqual({
      ok: false,
      error: es.sampleImport.unreadable,
    });
  });

  test('sin decode y sin audio en el entorno, avisa en vez de lanzar', async () => {
    // Vitest corre en Node, sin OfflineAudioContext.
    expect(await importAudio(empty)).toEqual({ ok: false, error: es.sampleImport.unreadable });
  });

  test('es determinista', async () => {
    const pcm = tone(0.4, 0.7, { silence: 0.1, rate: 48_000 });
    const a = await importAudio(empty, fakeDecode([pcm], 48_000));
    const b = await importAudio(empty, fakeDecode([pcm], 48_000));
    expect(a).toEqual(b);
  });
});
