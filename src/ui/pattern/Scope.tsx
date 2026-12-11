import { useEffect, useRef } from 'react';
import { playback } from '../../audio/playback';

const WIDTH = 56;
const HEIGHT = 24;
/** Muestras que se dibujan: el resto deja buscar dónde empieza el ciclo, para que la onda no baile. */
const SHOWN = 160;

/** Primera muestra en la que la onda sube por su media, o 0. */
function cycleStart(wave: Float32Array, mean: number): number {
  for (let i = 1; i <= wave.length - SHOWN; i++) {
    if (wave[i - 1]! < mean && wave[i]! >= mean) return i;
  }
  return 0;
}

/** La onda que está sonando en una pista. Se dibuja sin pasar por React. */
export function Scope({ index, color }: { index: number; color: string }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;
    const scale = window.devicePixelRatio || 1;
    canvas.width = WIDTH * scale;
    canvas.height = HEIGHT * scale;
    context.scale(scale, scale);
    context.lineWidth = 1.5;
    context.lineJoin = 'round';
    context.strokeStyle = getComputedStyle(canvas).color;
    let flat = false;

    const draw = (wave: Float32Array | undefined) => {
      let low = Infinity;
      let high = -Infinity;
      let sum = 0;
      for (const level of wave ?? []) {
        low = Math.min(low, level);
        high = Math.max(high, level);
        sum += level;
      }
      // En reposo no todas las ondas están en 0 (el triángulo descansa en 1): se centran en su media.
      const still = !wave || !(high - low > 0.001);
      if (still && flat) return;
      flat = still;
      context.globalAlpha = still ? 0.4 : 1;
      context.clearRect(0, 0, WIDTH, HEIGHT);
      context.beginPath();
      if (still) {
        context.moveTo(0, HEIGHT / 2);
        context.lineTo(WIDTH, HEIGHT / 2);
      } else {
        const mean = sum / wave.length;
        const from = cycleStart(wave, mean);
        for (let i = 0; i < SHOWN; i++) {
          const y = HEIGHT / 2 - (wave[from + i]! - mean) * (HEIGHT - 4);
          context.lineTo((i / (SHOWN - 1)) * WIDTH, Math.min(HEIGHT - 1, Math.max(1, y)));
        }
      }
      context.stroke();
    };
    draw(undefined);
    return playback.onFrame(({ scopes }) => draw(scopes[index]));
  }, [index, color]);

  return <canvas ref={ref} aria-hidden className="shrink-0" style={{ color, width: WIDTH, height: HEIGHT }} />;
}
