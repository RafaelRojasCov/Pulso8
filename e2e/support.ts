import { expect, test as base, type Download, type Page } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';

/** Lo que el script de página expone: el nivel de lo que llega a la salida de audio. */
export interface AudioTap {
  reset(): void;
  /** Pico máximo desde `reset`. */
  peak(): number;
  /** Cuántas salidas de audio se han conectado al destino. */
  outputs(): number;
  /** Estado del AudioContext que toca (running, suspended…), o null si no hay. */
  state(): string | null;
  /** Ventanas de la sonda con un hueco de ceros exactos entre sonido: un posible corte del audio. */
  gaps(): number;
  /** Cuánto se ha retrasado el reloj de audio respecto al de la página desde la primera lectura, en s. */
  drift(): number;
}

/**
 * Playwright 1.55 (la que trae los navegadores ya instalados) deja en pausa los «worklets» de
 * Chromium 140 esperando a un depurador que nunca los reanuda: `audioWorklet.addModule` no
 * termina jamás y la aplicación no llegaría a sonar. Es cosa del banco de pruebas, no de la
 * aplicación (en un Chrome normal funciona). Aquí se reanudan por el protocolo del navegador.
 * WebKit no lo necesita.
 */
export const test = base.extend<{ audioWorklets: void; noErrors: void }>({
  /** Ninguna prueba termina con un error de la página o un error en la consola. */
  noErrors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
      page.on('console', (message) => {
        if (message.type() === 'error') errors.push(`console: ${message.text()} ${message.location().url}`);
      });
      await use();
      expect(errors, 'errores de la página durante la prueba').toEqual([]);
    },
    { auto: true },
  ],
  audioWorklets: [
    async ({ browser, browserName }, use) => {
      if (browserName !== 'chromium') return use();
      const session = await browser.newBrowserCDPSession();
      session.on('Target.targetCreated', ({ targetInfo }) => {
        if (targetInfo.type !== 'worklet') return;
        void (async () => {
          const { sessionId } = await session.send('Target.attachToTarget', { targetId: targetInfo.targetId, flatten: false });
          await session.send('Target.sendMessageToTarget', {
            sessionId,
            message: JSON.stringify({ id: 1, method: 'Runtime.runIfWaitingForDebugger' }),
          });
        })().catch(() => {});
      });
      await session.send('Target.setDiscoverTargets', { discover: true });
      await use();
      await session.detach().catch(() => {});
    },
    { auto: true },
  ],
});

declare global {
  interface Window {
    __audioTap: AudioTap;
  }
}

/**
 * Antes de cargar la página: sin selectores nativos de archivos (así se prueba el camino de
 * descarga y de campo de archivo, el mismo de los navegadores que no los tienen), y una
 * sonda en la salida de audio que mide lo que de verdad llega al destino.
 */
function prepare(): void {
  const w = window as unknown as Record<string, unknown>;
  delete w.showOpenFilePicker;
  delete w.showSaveFilePicker;

  let peak = 0;
  let outputs = 0;
  let gaps = 0;
  let origin: { audio: number; page: number } | null = null;
  let context: BaseAudioContext | null = null;
  const probes: AnalyserNode[] = [];
  const connect = AudioNode.prototype.connect as (this: AudioNode, ...args: unknown[]) => unknown;
  (AudioNode.prototype as unknown as { connect: unknown }).connect = function (this: AudioNode, destination: unknown, ...rest: unknown[]) {
    if (typeof AudioDestinationNode !== 'undefined' && destination instanceof AudioDestinationNode && !probes.length) {
      const probe = this.context.createAnalyser();
      probe.fftSize = 2048;
      connect.call(this, probe);
      connect.call(probe, destination);
      probes.push(probe);
      context = this.context;
      outputs += 1;
      const samples = new Float32Array(probe.fftSize);
      setInterval(() => {
        probe.getFloatTimeDomainData(samples);
        let run = 0;
        let heard = false;
        for (const sample of samples) {
          peak = Math.max(peak, Math.abs(sample));
          if (sample === 0) run += 1;
          else {
            // Un trozo largo de ceros exactos con sonido antes y después no sale de una onda: es un hueco.
            if (heard && run >= 64) gaps += 1;
            run = 0;
            heard = true;
          }
        }
        origin ??= { audio: context!.currentTime, page: performance.now() };
      }, 20);
      return destination;
    }
    return connect.call(this, destination, ...rest);
  };
  w.__audioTap = {
    reset: () => void (peak = 0),
    peak: () => peak,
    outputs: () => outputs,
    state: () => context?.state ?? null,
    gaps: () => gaps,
    drift: () => (origin && context ? (performance.now() - origin.page) / 1000 - (context.currentTime - origin.audio) : 0),
  } satisfies AudioTap;
}

/** Abre la aplicación recién arrancada, sin autoguardado de otra prueba. */
export async function openApp(page: Page): Promise<void> {
  await page.addInitScript(prepare);
  await page.goto('/');
  await expect(page.getByRole('textbox', { name: 'Nombre de la canción' })).toBeVisible();
}

/** Pico de lo que sale por la salida de audio durante `ms` milisegundos. */
export async function listen(page: Page, ms: number): Promise<number> {
  await page.evaluate(() => window.__audioTap.reset());
  await page.waitForTimeout(ms);
  return page.evaluate(() => window.__audioTap.peak());
}

/** La posición del cabezal en el patrón, en px, o null si está oculto. */
export function playheadX(page: Page): Promise<number | null> {
  return page
    .getByRole('main')
    .locator('[data-playhead]')
    .evaluate((line) => {
      const el = line as HTMLElement;
      if (el.style.visibility !== 'visible') return null;
      return Number(/translateX\((-?[\d.]+)px\)/.exec(el.style.transform)?.[1] ?? 'NaN');
    });
}

export async function download(page: Page, action: () => Promise<void>): Promise<{ file: Download; bytes: Buffer }> {
  const [file] = await Promise.all([page.waitForEvent('download'), action()]);
  const path = await file.path();
  return { file, bytes: await readFile(path) };
}

/** Elige un archivo en el selector que abre «Abrir…». */
export async function chooseFile(
  page: Page,
  action: () => Promise<void>,
  file: { name: string; mimeType: string; buffer: Buffer },
): Promise<void> {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), action()]);
  await chooser.setFiles(file);
}

export async function saveTo(file: Download, path: string): Promise<void> {
  await writeFile(path, await readFile(await file.path()));
}

export interface WavInfo {
  channels: number;
  sampleRate: number;
  bits: number;
  frames: number;
  loop: { start: number; end: number; playCount: number; count: number } | null;
  peak: number;
  rms: number;
  /** Mayor salto entre dos muestras seguidas de un canal; sirve para comparar la costura. */
  seamStep: number;
  maxStep: number;
}

/** Lee un WAV de 16 bits y comprueba que su estructura cuadra por dentro. */
export function parseWav(bytes: Uint8Array): WavInfo {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (at: number) => String.fromCharCode(...bytes.subarray(at, at + 4));
  expect(tag(0)).toBe('RIFF');
  expect(tag(8)).toBe('WAVE');
  expect(view.getUint32(4, true)).toBe(bytes.length - 8);

  let fmt: { channels: number; sampleRate: number; bits: number } | null = null;
  let data: { at: number; size: number } | null = null;
  let loop: WavInfo['loop'] = null;
  let at = 12;
  while (at + 8 <= bytes.length) {
    const id = tag(at);
    const size = view.getUint32(at + 4, true);
    const body = at + 8;
    expect(body + size, `el trozo «${id}» no cabe en el archivo`).toBeLessThanOrEqual(bytes.length);
    if (id === 'fmt ') {
      expect(view.getUint16(body, true), 'formato PCM').toBe(1);
      fmt = { channels: view.getUint16(body + 2, true), sampleRate: view.getUint32(body + 4, true), bits: view.getUint16(body + 14, true) };
      expect(view.getUint32(body + 8, true), 'bytes por segundo').toBe(fmt.sampleRate * fmt.channels * (fmt.bits / 8));
      expect(view.getUint16(body + 12, true), 'bytes por muestra').toBe(fmt.channels * (fmt.bits / 8));
    } else if (id === 'data') {
      data = { at: body, size };
    } else if (id === 'smpl') {
      const count = view.getUint32(body + 28, true);
      loop = {
        count,
        playCount: view.getUint32(body + 36 + 16, true),
        start: view.getUint32(body + 36 + 8, true),
        end: view.getUint32(body + 36 + 12, true),
      };
    }
    at = body + size + (size % 2);
  }
  expect(fmt, 'falta el trozo fmt').not.toBeNull();
  expect(data, 'falta el trozo data').not.toBeNull();
  const { channels, sampleRate, bits } = fmt!;
  expect(bits).toBe(16);
  const frames = data!.size / (channels * 2);
  expect(Number.isInteger(frames)).toBe(true);

  let peak = 0;
  let sum = 0;
  let maxStep = 0;
  let previous = 0;
  for (let i = 0; i < frames; i++) {
    const sample = view.getInt16(data!.at + i * channels * 2, true) / 32768;
    peak = Math.max(peak, Math.abs(sample));
    sum += sample * sample;
    if (i > 0) maxStep = Math.max(maxStep, Math.abs(sample - previous));
    previous = sample;
  }
  const first = view.getInt16(data!.at, true) / 32768;
  return {
    channels,
    sampleRate,
    bits,
    frames,
    loop,
    peak,
    rms: Math.sqrt(sum / frames),
    seamStep: Math.abs(first - previous),
    maxStep,
  };
}

/** Las muestras que dura un loop. */
export const loopFrames = (bars: number, beatsPerBar: number, bpm: number, sampleRate: number) =>
  Math.round(((bars * beatsPerBar * 96 * 60) / (bpm * 96)) * sampleRate);

/** Lo que hay guardado como autoguardado (el texto de la canción), o null. Lee el almacén tal cual. */
export function storedAutosave(page: Page): Promise<string | null> {
  return page.evaluate(
    () =>
      new Promise<string | null>((resolve, reject) => {
        const open = indexedDB.open('keyval-store');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          if (!db.objectStoreNames.contains('keyval')) return resolve(null);
          const get = db.transaction('keyval').objectStore('keyval').get('pulso8:autosave');
          get.onsuccess = () => resolve((get.result as { text?: string } | undefined)?.text ?? null);
          get.onerror = () => reject(get.error);
        };
      }),
  );
}
