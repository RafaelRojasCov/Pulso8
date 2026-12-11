import { expect, test } from 'vitest';
import { compilePattern } from './compile';
import { createNote, createSong } from './factory';
import { noteFates } from './sounding';

const song = createSong();
const [lead, , , noise] = song.tracks;
const note = (trackId: string, start: number, length: number, pitch: number) =>
  createNote({ trackId, start, length, pitch });

test('una nota sola suena entera', () => {
  const a = note(lead!.id, 0, 48, 60);
  expect(noteFates(lead!, [a], 384).get(a.id)).toEqual({ kind: 'sounds', until: 48 });
});

test('si empiezan a la vez, gana la más aguda', () => {
  const low = note(lead!.id, 0, 48, 60);
  const high = note(lead!.id, 0, 24, 64);
  const fates = noteFates(lead!, [low, high], 384);
  expect(fates.get(low.id)).toEqual({ kind: 'covered', by: high });
  expect(fates.get(high.id)).toEqual({ kind: 'sounds', until: 24 });
});

test('en batería gana el golpe que está más arriba en el kit', () => {
  const snare = note(noise!.id, 0, 24, 0);
  const hat = note(noise!.id, 0, 24, 1);
  const fates = noteFates(noise!, [hat, snare], 384);
  expect(fates.get(hat.id)).toEqual({ kind: 'covered', by: snare });
  expect(fates.get(snare.id)!.kind).toBe('sounds');
});

test('una nota dura hasta que empieza la siguiente', () => {
  const a = note(lead!.id, 0, 96, 60);
  const b = note(lead!.id, 36, 24, 62);
  expect(noteFates(lead!, [b, a], 384).get(a.id)).toEqual({ kind: 'sounds', until: 36 });
});

test('la que empieza fuera del patrón no suena y la que se sale se corta al final', () => {
  const out = note(lead!.id, 384, 24, 60);
  const over = note(lead!.id, 360, 96, 60);
  const fates = noteFates(lead!, [out, over], 384);
  expect(fates.get(out.id)).toEqual({ kind: 'outside' });
  expect(fates.get(over.id)).toEqual({ kind: 'sounds', until: 384 });
});

test('dice lo mismo que lo que se envía al motor', () => {
  const s = createSong();
  const t = s.tracks[0]!;
  s.patterns[0]!.notes = [
    [0, 100, 60],
    [0, 24, 67],
    [50, 10, 60],
    [50, 300, 59],
    [55, 5, 60],
    [400, 24, 60],
    [370, 90, 62],
  ].map(([start, length, pitch]) => note(t.id, start!, length!, pitch!));
  const { words } = compilePattern(s, s.patterns[0]!.id);
  const count = words[7]!;
  const from = 16 + 4 * s.tracks.length + words[6]! * ((3 + 32) * 4 + 4);
  const sent = Array.from({ length: count }, (_, i) => {
    const at = from + i * 6;
    return `${words[at + 1]}-${words[at + 1]! + words[at + 2]!}@${words[at + 3]}`;
  });
  const fates = noteFates(t, s.patterns[0]!.notes, 384);
  const said = s.patterns[0]!.notes.flatMap((n) => {
    const fate = fates.get(n.id)!;
    return fate.kind === 'sounds' ? [`${n.start}-${fate.until}@${n.pitch}`] : [];
  });
  expect(said.sort()).toEqual(sent.sort());
});
