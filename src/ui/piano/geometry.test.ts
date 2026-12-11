import { describe, expect, test } from 'vitest';
import { createSong } from '../../song/factory';
import {
  type RollGeometry,
  laneCount,
  pitchName,
  pitchToY,
  snap,
  snapDown,
  tickToX,
  trackLanes,
  xToTick,
  yToPitch,
} from './geometry';

const [pulse, , triangle, noise] = createSong().tracks;
const geometry = (track = pulse!): RollGeometry => ({
  pixelsPerTick: 0.75,
  laneHeight: 14,
  lanes: trackLanes(track),
});

describe('tiempo', () => {
  test('ida y vuelta', () => {
    for (const tick of [0, 6, 24, 101, 6143]) expect(xToTick(tickToX(tick, geometry()), geometry())).toBeCloseTo(tick);
    expect(tickToX(96, geometry())).toBe(72);
  });

  test('snap va a la división más cercana; snapDown, a la que contiene el tick', () => {
    expect([0, 11, 12, 35, 36, -13].map((t) => snap(t, 24))).toEqual([0, 0, 24, 24, 48, -24]);
    expect([0, 11, 23, 24, 47].map((t) => snapDown(t, 24))).toEqual([0, 0, 0, 24, 24]);
    expect(snap(20, 6)).toBe(18);
  });
});

describe('altura', () => {
  test.each([['pulso', pulse!, 33], ['triángulo', triangle!, 21]] as const)('%s: ida y vuelta en todo el rango', (_, track, min) => {
    const g = geometry(track);
    for (let pitch = min; pitch <= 108; pitch++) {
      expect(yToPitch(pitchToY(pitch, g), g)).toBe(pitch);
      expect(yToPitch(pitchToY(pitch, g) + g.laneHeight - 0.01, g)).toBe(pitch);
    }
    expect(laneCount(g.lanes)).toBe(108 - min + 1);
  });

  test('la más aguda va arriba y fuera del teclado se queda en el borde', () => {
    const g = geometry();
    expect(pitchToY(108, g)).toBe(0);
    expect(yToPitch(-500, g)).toBe(108);
    expect(yToPitch(99999, g)).toBe(33);
    expect(yToPitch(99999, geometry(triangle))).toBe(21);
  });

  test('en batería, el primer golpe del kit va arriba', () => {
    const g = geometry(noise);
    expect(laneCount(g.lanes)).toBe(2);
    expect(pitchToY(0, g)).toBe(0);
    expect(pitchToY(1, g)).toBe(14);
    expect(yToPitch(20, g)).toBe(1);
    expect(yToPitch(-5, g)).toBe(0);
    expect(yToPitch(500, g)).toBe(1);
  });
});

test('las notas se llaman como en España: el La de 440 Hz es La4', () => {
  expect([69, 60, 61, 33, 108].map(pitchName)).toEqual(['La4', 'Do4', 'Do♯4', 'La1', 'Do8']);
});
