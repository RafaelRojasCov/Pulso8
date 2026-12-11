import { TICKS_PER_BEAT, TICKS_PER_STEP } from '../song/types';

/** `mm:ss.mmm`, redondeado al milisegundo. Los minutos no se acotan: 3600 s es `60:00.000`. */
export function formatTime(seconds: number): string {
  const ms = Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds * 1000) : 0;
  const minutes = Math.floor(ms / 60_000);
  const rest = ms - minutes * 60_000;
  const s = Math.floor(rest / 1000);
  return `${String(minutes).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(rest - s * 1000).padStart(3, '0')}`;
}

/** Segundos que dura `ticks` al tempo `bpm` (96 ticks por negra). */
export function ticksToSeconds(ticks: number, bpm: number): number {
  return (ticks * 60) / (bpm * TICKS_PER_BEAT);
}

/** Compás, tiempo y paso (semicorchea) de un tick, los tres desde 1. */
export function musicalParts(tick: number, beatsPerBar: number): { bar: number; beat: number; step: number } {
  const whole = Math.max(0, Math.floor(Number.isFinite(tick) ? tick : 0));
  const perBar = beatsPerBar * TICKS_PER_BEAT;
  return {
    bar: Math.floor(whole / perBar) + 1,
    beat: Math.floor((whole % perBar) / TICKS_PER_BEAT) + 1,
    step: Math.floor((whole % TICKS_PER_BEAT) / TICKS_PER_STEP) + 1,
  };
}

/** `compás.tiempo.paso`, los tres desde 1 (paso = semicorchea). */
export function formatMusical(tick: number, beatsPerBar: number): string {
  const { bar, beat, step } = musicalParts(tick, beatsPerBar);
  return `${String(bar).padStart(2, '0')}.${beat}.${step}`;
}
