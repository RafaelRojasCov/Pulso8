import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { compilePattern } from '../song/compile';
import { createNote, createSong } from '../song/factory';
import { type ExportMessage, runExport } from './exportRun';
import { renderLoop } from './renderLoop';
import { encodeWav } from './wav';
import { createEngine } from './wasm';

const wasm = readFileSync(new URL('../../public/pulso8.wasm', import.meta.url));

function request(rate = 44100) {
  const song = createSong();
  song.bpm = 240;
  song.patterns[0]!.bars = 1;
  song.patterns[0]!.notes.push(createNote({ trackId: song.tracks[0]!.id, start: 0, length: 96, pitch: 72 }));
  const { words } = compilePattern(song, song.patterns[0]!.id, { loop: true });
  return { wasm: wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength) as ArrayBuffer, words, loopTicks: 384, bpm: 240, sampleRate: rate };
}

async function run(req = request()) {
  const posted: Array<{ message: ExportMessage; transfer?: Transferable[] }> = [];
  await runExport(req, (message, transfer) => posted.push({ message, transfer }));
  return posted;
}

describe('runExport (lo que hace el Web Worker)', () => {
  test('avisa del progreso y termina con el WAV, cuyo buffer se transfiere', async () => {
    const posted = await run();
    const kinds = posted.map((p) => p.message.type);
    expect(kinds.at(-1)).toBe('done');
    expect(kinds.slice(0, -1).every((k) => k === 'progress')).toBe(true);
    const done = posted.at(-1)!;
    const message = done.message as Extract<ExportMessage, { type: 'done' }>;
    expect(done.transfer).toEqual([message.wav]);
    const header = new Uint8Array(message.wav, 0, 4);
    expect(String.fromCharCode(...header)).toBe('RIFF');
  });

  test('es el mismo archivo que renderLoop + encodeWav', async () => {
    const req = request(48000);
    const message = (await run(req)).at(-1)!.message as Extract<ExportMessage, { type: 'done' }>;
    const expected = encodeWav({
      ...renderLoop(await createEngine(48000, wasm), req.words, req.loopTicks, req.bpm, 48000),
      sampleRate: 48000,
      loop: true,
    });
    expect(new Uint8Array(message.wav)).toEqual(expected);
    // 384 ticks a 240 bpm: 1 s a 48 kHz, más 44 de cabecera y 68 de smpl.
    expect(message.wav.byteLength).toBe(48000 * 4 + 44 + 68);
  });

  test('una canción que el motor rechaza llega como error, con el motivo', async () => {
    const req = { ...request(), words: new Int32Array([1, 2, 3]) };
    const posted = await run(req);
    expect(posted).toHaveLength(1);
    expect(posted[0]!.message).toMatchObject({ type: 'error' });
    expect((posted[0]!.message as { message: string }).message).toContain('No se pudo reproducir la canción');
  });

  test('unos bytes que no son wasm llegan como error, no como excepción', async () => {
    const posted = await run({ ...request(), wasm: new Uint8Array([1, 2, 3]).buffer });
    expect(posted).toHaveLength(1);
    expect(posted[0]!.message.type).toBe('error');
  });
});
