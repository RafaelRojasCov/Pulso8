import { useEffect, useRef, useState } from 'react';
import { formatMusical, formatTime } from '../audio/clock';
import { playback, usePlayback } from '../audio/playback';
import { es } from '../i18n/es';
import { useStudio } from '../song/store';
import { TICKS_PER_BEAT } from '../song/types';
import { Tooltip } from './components/Tooltip';

const t = es.time;

/** Si dejan de llegar cuadros, el reloj no se adelanta más de esto (ms). */
const MAX_EXTRAPOLATION = 100;

interface Reading {
  now: string;
  total: string;
  /** Texto para lectores de pantalla: «En pausa en 00:01.234 de 00:06.857». */
  spoken: string;
}

/**
 * Cuánto va y cuánto dura, según el modo. El motor da su posición ~60 veces por segundo; entre un
 * cuadro y otro, `anchor` permite avanzar el tick al ritmo del tempo.
 */
function read(musical: boolean, anchor: { tick: number; at: number } | null, nowMs: number): Reading & { settled: boolean; status: string } {
  const pos = playback.position();
  const { beatsPerBar } = useStudio.getState().song;
  let tick = pos.tick;
  if (pos.status === 'playing' && pos.settled && anchor && pos.durationSeconds > 0) {
    const ticksPerMs = pos.durationTicks / pos.durationSeconds / 1000;
    tick = anchor.tick + Math.min(nowMs - anchor.at, MAX_EXTRAPOLATION) * ticksPerMs;
    // Al final del patrón: con repetir da la vuelta (como el motor); sin repetir, espera ahí.
    if (tick >= pos.durationTicks) tick = playback.store.getState().loop ? tick % pos.durationTicks : pos.durationTicks;
  }
  tick = Math.min(Math.max(tick, 0), pos.durationTicks);
  const seconds = pos.durationTicks > 0 ? (tick / pos.durationTicks) * pos.durationSeconds : 0;
  const nowTime = formatTime(seconds);
  const totalTime = formatTime(pos.durationSeconds);
  return {
    now: musical ? formatMusical(tick, beatsPerBar) : nowTime,
    total: musical ? t.bars(Math.round(pos.durationTicks / (beatsPerBar * TICKS_PER_BEAT))) : totalTime,
    spoken: pos.status === 'paused' ? t.pausedAt(nowTime, totalTime) : t.stopped,
    settled: pos.settled,
    status: pos.status,
  };
}

/**
 * El reloj de la barra: tiempo actual y duración del patrón (o compás.tiempo.paso). Se escribe
 * directamente en el DOM desde `onFrame` y requestAnimationFrame: React solo se entera de cambios
 * de modo y de aviso, no de cada cuadro.
 */
export function TimeDisplay() {
  const { playing, paused, error } = usePlayback();
  const [musical, setMusical] = useState(false);
  const [spoken, setSpoken] = useState('');
  const nowEl = useRef<HTMLSpanElement>(null);
  const totalEl = useRef<HTMLSpanElement>(null);
  const anchor = useRef<{ tick: number; at: number } | null>(null);
  /** Hay que anunciar la posición en cuanto el motor confirme la pausa o la parada. */
  const announce = useRef(false);
  const status = playing ? 'playing' : paused ? 'paused' : 'stopped';

  // Pinta y, mientras suena, repinta en cada cuadro de pantalla.
  useEffect(() => {
    let raf = 0;
    const paint = () => {
      const r = read(musical, anchor.current, performance.now());
      if (nowEl.current && nowEl.current.textContent !== r.now) nowEl.current.textContent = r.now;
      if (totalEl.current && totalEl.current.textContent !== r.total) totalEl.current.textContent = r.total;
      if (announce.current && r.settled && r.status !== 'playing') {
        announce.current = false;
        setSpoken(r.spoken);
      }
    };
    const tick = () => {
      paint();
      raf = requestAnimationFrame(tick);
    };
    const offFrame = playback.onFrame((frame) => {
      const pos = playback.positionAt(frame.tick);
      anchor.current =
        frame.playing && pos.status === 'playing' && pos.settled ? { tick: frame.tick, at: performance.now() } : null;
      paint();
    });
    // Un salto del cabezal se ve en el acto; la extrapolación vuelve con el siguiente cuadro.
    const offSeek = playback.onSeek(() => {
      anchor.current = null;
      paint();
    });
    // Tempo, patrón, compases o error: cambian lo que se ve aunque no lleguen cuadros.
    const offStudio = useStudio.subscribe(paint);
    const offPlayback = playback.store.subscribe(paint);
    paint();
    if (playing) raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      offFrame();
      offSeek();
      offStudio();
      offPlayback();
    };
  }, [playing, musical, error]);

  // Anuncia el instante en que quedó, solo al dejar de sonar; mientras suena, nada.
  const before = useRef(status);
  useEffect(() => {
    if (status === 'playing') {
      announce.current = false;
      setSpoken('');
    } else if (before.current === 'playing') {
      announce.current = true;
    }
    before.current = status;
    // Si el motor no manda cuadros (p. ej. tras un error), se anuncia igualmente.
    const timer = setTimeout(() => {
      if (!announce.current) return;
      announce.current = false;
      setSpoken(read(false, null, 0).spoken);
    }, 200);
    return () => clearTimeout(timer);
  }, [status]);

  const label = musical ? t.toTime : t.toMusical;
  return (
    <div role="group" aria-label={t.label} className="relative flex items-center rounded-well bg-sunken">
      <span className="flex h-9 min-w-[9rem] items-baseline justify-center gap-1 px-2 py-1.5 whitespace-nowrap tabular-nums">
        <span ref={nowEl} aria-hidden data-testid="time-now" className="text-title font-medium text-ink" />
        <span aria-hidden className="text-label text-ink-soft">
          /
        </span>
        <span ref={totalEl} aria-hidden data-testid="time-total" className="text-label text-ink-soft" />
      </span>
      {/* El botón cubre la pantalla y no lleva texto visible: su nombre no puede desmentir lo que se ve. */}
      <Tooltip label={label} hint={musical ? t.hintMusical : t.hintTime}>
        <button
          type="button"
          aria-label={label}
          onClick={() => setMusical((m) => !m)}
          className="absolute inset-0 cursor-pointer rounded-well"
        />
      </Tooltip>
      <span role="status" aria-live="polite" className="sr-only">
        {spoken}
      </span>
    </div>
  );
}
