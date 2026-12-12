import { heavySong } from '../../e2e/songs';
import { playback } from '../audio/playback';
import { useStudio } from '../song/store';

/**
 * MEDIDA, no función: solo entra en la construcción con `VITE_PULSO8_MEDIR=1`. Mide fotogramas
 * dentro de la app de verdad (también en Tauri, donde Playwright no llega): un botón «Medir» abre la
 * canción más pesada, la toca EN SILENCIO (ganancia 0 antes de los altavoces) y arrastra notas con
 * eventos de puntero sintéticos, que pasan por los mismos manejadores de React que el ratón.
 * Al acabar vuelve a poner la canción que había, para que el autoguardado no se quede con la pesada.
 */

interface Stats {
  frames: number;
  fps: number;
  p50: number;
  p95: number;
  p99: number;
  max: number;
  /** Cuadros que tardaron más de 1,5 veces el cuadro normal de la pantalla: saltos visibles. */
  late: number;
}

const SCENARIO_MS = 6000;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Todo lo que iba a los altavoces pasa antes por una ganancia 0: el motor trabaja igual, no suena nada. */
function silence(): void {
  const connect = AudioNode.prototype.connect as (this: AudioNode, ...args: unknown[]) => unknown;
  (AudioNode.prototype as unknown as { connect: unknown }).connect = function (this: AudioNode, destination: unknown, ...rest: unknown[]) {
    if (destination instanceof AudioDestinationNode) {
      const mute = this.context.createGain();
      mute.gain.value = 0;
      connect.call(this, mute);
      connect.call(mute, destination);
      return destination;
    }
    return connect.call(this, destination, ...rest);
  };
}

/** Los punteros sintéticos no existen para el navegador: capturarlos lanzaría. */
function tolerateSyntheticCapture(): void {
  const capture = Element.prototype.setPointerCapture;
  Element.prototype.setPointerCapture = function (this: Element, id: number) {
    try {
      capture.call(this, id);
    } catch {
      // Puntero sintético: no hay nada que capturar.
    }
  };
}

function frameStats(stamps: number[], frame: number): Stats {
  const deltas = stamps.slice(1).map((t, i) => t - stamps[i]!);
  const sorted = [...deltas].sort((a, b) => a - b);
  const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0;
  return {
    frames: deltas.length,
    fps: deltas.length / ((stamps.at(-1)! - stamps[0]!) / 1000),
    p50: at(0.5),
    p95: at(0.95),
    p99: at(0.99),
    max: sorted.at(-1) ?? 0,
    late: deltas.filter((d) => d > frame * 1.5).length,
  };
}

/** Cuenta cuadros durante `ms`; `onFrame` corre al principio de cada uno (para mover el puntero). */
function record(ms: number, onFrame?: (t: number) => void): Promise<number[]> {
  return new Promise((resolve) => {
    const stamps: number[] = [];
    const tick = (t: number) => {
      stamps.push(t);
      onFrame?.(t);
      if (t - stamps[0]! < ms) requestAnimationFrame(tick);
      else resolve(stamps);
    };
    requestAnimationFrame(tick);
  });
}

const pointer = (type: string, x: number, y: number, buttons: number) =>
  new PointerEvent(type, { bubbles: true, composed: true, cancelable: true, pointerId: 7, pointerType: 'mouse', isPrimary: true, button: 0, buttons, clientX: x, clientY: y });

/** Agarra una nota del piano roll y la pasea `ms` milisegundos, un movimiento por cuadro. */
async function dragNote(ms: number): Promise<number[]> {
  const roll = document.querySelector<HTMLElement>('[role="application"]');
  const lanes = roll?.querySelector<HTMLElement>('[data-testid="lanes"]');
  const note = [...(roll?.querySelectorAll<HTMLElement>('[data-note]') ?? [])].find((n) => {
    const box = n.getBoundingClientRect();
    const view = roll!.getBoundingClientRect();
    return box.left > view.left + 80 && box.right < view.right - 80 && box.top > view.top + 40 && box.bottom < view.bottom - 40;
  });
  if (!roll || !lanes || !note) throw new Error('no hay nota visible que arrastrar');
  const box = note.getBoundingClientRect();
  const x0 = box.left + Math.min(6, box.width / 3);
  const y0 = box.top + box.height / 2;
  note.dispatchEvent(pointer('pointerdown', x0, y0, 1));
  let first = 0;
  const stamps = await record(ms, (t) => {
    first ||= t;
    const s = (t - first) / 1000;
    lanes.dispatchEvent(pointer('pointermove', x0 + 70 * Math.sin(s * 2.2), y0 + 30 * Math.sin(s * 3.1), 1));
  });
  lanes.dispatchEvent(pointer('pointerup', x0, y0, 0));
  return stamps;
}

const fmt = (s: Stats) =>
  `${s.fps.toFixed(1).padStart(6)} fps  p50 ${s.p50.toFixed(1).padStart(5)}  p95 ${s.p95.toFixed(1).padStart(5)}  p99 ${s.p99.toFixed(1).padStart(5)}  máx ${s.max.toFixed(1).padStart(6)} ms  saltos ${String(s.late).padStart(3)}/${s.frames}`;

async function run(out: HTMLElement): Promise<void> {
  const studio = useStudio.getState();
  const before = { song: studio.song, dirty: studio.dirty, track: studio.selectedTrackId };
  const lines: string[] = [];
  const show = (line: string) => {
    lines.push(line);
    out.textContent = lines.join('\n');
  };
  try {
    show(`${navigator.userAgent.match(/AppleWebKit\/[\d.]+|Chrome\/[\d.]+/)?.[0] ?? '?'}  ${innerWidth}×${innerHeight} @${devicePixelRatio}x`);
    // Cuadro natural de la pantalla: un segundo sin hacer nada.
    const natural = frameStats(await record(1000), 1000 / 60).p50;
    show(`cuadro natural ${natural.toFixed(2)} ms ≈ ${(1000 / natural).toFixed(0)} Hz`);

    const song = heavySong();
    useStudio.getState().replaceSong(song);
    useStudio.getState().selectTrack(song.tracks[0]!.id);
    await wait(800);
    const results: Record<string, Stats> = {};
    const scenario = async (name: string, stamps: Promise<number[]>) => {
      results[name] = frameStats(await stamps, natural);
      show(`${name.padEnd(22)} ${fmt(results[name]!)}`);
    };

    await scenario('parada', record(SCENARIO_MS));
    playback.toggle();
    await wait(1500);
    await scenario('sonando', record(SCENARIO_MS));
    await scenario('sonando + arrastre mel.', dragNote(SCENARIO_MS));
    useStudio.getState().selectTrack(song.tracks[4]!.id);
    await wait(800);
    await scenario('sonando + arrastre kit', dragNote(SCENARIO_MS));
    playback.stop();
    console.log('MEDIDA', JSON.stringify({ natural, results }, null, 2));
    show('listo');
  } catch (error) {
    show(`error: ${(error as Error).message}`);
    playback.stop();
  } finally {
    useStudio.getState().replaceSong(before.song, { dirty: before.dirty });
    useStudio.getState().selectTrack(before.track);
  }
}

export function mount(): void {
  silence();
  tolerateSyntheticCapture();
  const panel = document.createElement('div');
  panel.setAttribute('aria-hidden', 'true');
  panel.style.cssText =
    'position:fixed;right:8px;bottom:8px;z-index:9999;background:#000d;color:#fff;font:12px/1.4 ui-monospace,monospace;padding:8px;border-radius:6px;white-space:pre;max-width:96vw';
  const live = document.createElement('div');
  const button = document.createElement('button');
  button.textContent = 'Medir';
  button.style.cssText = 'background:#fff;color:#000;padding:2px 10px;border-radius:4px;margin:4px 0';
  const out = document.createElement('div');
  panel.append(live, button, out);
  document.body.append(panel);

  // Contador en vivo: fps del último segundo.
  const recent: number[] = [];
  const tick = (t: number) => {
    recent.push(t);
    while (recent.length && t - recent[0]! > 1000) recent.shift();
    live.textContent = `${recent.length} fps`;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);

  button.addEventListener('click', () => {
    button.disabled = true;
    void run(out).finally(() => (button.disabled = false));
  });
}
