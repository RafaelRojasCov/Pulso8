import { useEffect, useRef, useState } from 'react';
import { es } from '../i18n/es';

const t = es.spike;
const base = import.meta.env.BASE_URL;

type Status = 'idle' | 'loading' | 'playing' | 'error';

interface Readout {
  elapsed: number;
  drift: number;
  maxDrift: number;
  sampleRate: number;
  maxProcessMs: number | null;
}

export function AudioSpike() {
  const [status, setStatus] = useState<Status>('idle');
  const [readout, setReadout] = useState<Readout | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const maxProcessRef = useRef<number | null>(null);

  useEffect(() => {
    if (status !== 'playing') return;
    const ctx = ctxRef.current!;
    // La base de deriva se toma 1 s después de que el reloj de audio empiece a avanzar;
    // antes solo se mediría la latencia de arranque.
    const settleMs = 1000;
    const startAudio = ctx.currentTime;
    let advancingSince: number | null = null;
    let base: { wall: number; audio: number } | null = null;
    let maxDrift = 0;
    const timer = window.setInterval(() => {
      const now = performance.now();
      if (!base) {
        if (advancingSince === null && ctx.currentTime > startAudio) advancingSince = now;
        if (advancingSince !== null && now - advancingSince >= settleMs) {
          base = { wall: now, audio: ctx.currentTime };
        }
        return;
      }
      const audio = ctx.currentTime - base.audio;
      const drift = ((now - base.wall) / 1000 - audio) * 1000;
      maxDrift = Math.max(maxDrift, Math.abs(drift));
      setReadout({
        elapsed: audio,
        drift,
        maxDrift,
        sampleRate: ctx.sampleRate,
        maxProcessMs: maxProcessRef.current,
      });
    }, 250);
    return () => window.clearInterval(timer);
  }, [status]);

  useEffect(() => () => void ctxRef.current?.close(), []);

  async function start() {
    setStatus('loading');
    try {
      const ctx = new AudioContext();
      ctxRef.current = ctx;
      await ctx.audioWorklet.addModule(`${base}pulso8-worklet.js`);
      const bytes = await (await fetch(`${base}pulso8.wasm`)).arrayBuffer();
      const node = new AudioWorkletNode(ctx, 'pulso8-processor', { outputChannelCount: [2] });
      await new Promise<void>((resolve, reject) => {
        node.port.onmessage = (event) => {
          if (event.data.type === 'ready') resolve();
          else if (event.data.type === 'error') reject(new Error(event.data.message));
          else if (event.data.type === 'stats') maxProcessRef.current = event.data.maxProcessMs;
        };
        node.port.postMessage({ type: 'init', bytes }, [bytes]);
      });
      node.connect(ctx.destination);
      await ctx.resume();
      setStatus('playing');
    } catch (error) {
      console.error(error);
      await ctxRef.current?.close();
      ctxRef.current = null;
      setStatus('error');
    }
  }

  async function stop() {
    await ctxRef.current?.close();
    ctxRef.current = null;
    maxProcessRef.current = null;
    setStatus('idle');
  }

  const playing = status === 'playing';
  return (
    <main className="mx-auto flex max-w-xl flex-col gap-6 p-10">
      <h1 className="text-2xl font-bold">{t.title}</h1>
      <button
        type="button"
        disabled={status === 'loading'}
        onClick={playing ? stop : start}
        className={`flex items-center justify-center gap-3 rounded-lg px-6 py-4 text-lg font-bold text-black focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:opacity-60 ${
          playing ? 'bg-rose-300 hover:bg-rose-200' : 'bg-emerald-300 hover:bg-emerald-200'
        }`}
      >
        <span aria-hidden="true">{playing ? '■' : '▶'}</span>
        {status === 'loading' ? t.loading : playing ? t.stop : t.play}
      </button>
      {status === 'error' && (
        <p role="alert" className="text-rose-300">
          {t.error}
        </p>
      )}
      {playing && readout && (
        <dl className="grid grid-cols-2 gap-x-6 gap-y-2 font-mono text-sm" aria-live="off">
          <dt>{t.elapsed}</dt>
          <dd>{readout.elapsed.toFixed(1)} s</dd>
          <dt>{t.drift}</dt>
          <dd>{readout.drift.toFixed(1)} ms</dd>
          <dt>{t.maxDrift}</dt>
          <dd>{readout.maxDrift.toFixed(1)} ms</dd>
          <dt>{t.sampleRate}</dt>
          <dd>{readout.sampleRate} Hz</dd>
          <dt>{t.maxProcess}</dt>
          <dd>{readout.maxProcessMs === null ? t.unavailable : `${readout.maxProcessMs.toFixed(2)} ms`}</dd>
        </dl>
      )}
    </main>
  );
}
