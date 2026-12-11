import { type Page } from '@playwright/test';
import { compilePattern } from '../../src/song/compile';
import { chooseFile, openApp, test } from '../support';
import { heavySong, heavySongFile } from '../songs';

/**
 * MEDIDA, no prueba: no afirma nada, imprime números. Fotogramas al arrastrar notas en el piano roll
 * mientras suena un patrón de 16 compases con los dos kits de batería llenos, y cortes de audio que
 * se puedan detectar. Se lanza con `pnpm e2e:medir` (construye y mide la versión de producción).
 */

const DRAG_SECONDS = 8;

interface Stats {
  frames: number;
  fps: number;
  p50: number;
  p95: number;
  p99: number;
  max: number;
  over20: number;
  over33: number;
  longTasks: number;
  longestTask: number;
}

const recorder = () => {
  const w = window as unknown as { __rec: { stamps: number[]; long: number[]; stop: boolean } };
  w.__rec = { stamps: [], long: [], stop: false };
  const tick = (t: number) => {
    w.__rec.stamps.push(t);
    if (!w.__rec.stop) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  try {
    new PerformanceObserver((list) => list.getEntries().forEach((e) => w.__rec.long.push(e.duration))).observe({ entryTypes: ['longtask'] });
  } catch {
    // WebKit no tiene longtask.
  }
};

const collect = (): Stats => {
  const { stamps, long } = (window as unknown as { __rec: { stamps: number[]; long: number[]; stop: boolean } }).__rec;
  (window as unknown as { __rec: { stop: boolean } }).__rec.stop = true;
  const deltas = stamps.slice(1).map((t, i) => t - stamps[i]!).sort((a, b) => a - b);
  const at = (q: number) => deltas[Math.min(deltas.length - 1, Math.floor(q * deltas.length))] ?? 0;
  return {
    frames: deltas.length,
    fps: deltas.length / ((stamps.at(-1)! - stamps[0]!) / 1000),
    p50: at(0.5),
    p95: at(0.95),
    p99: at(0.99),
    max: deltas.at(-1) ?? 0,
    over20: deltas.filter((d) => d > 20).length,
    over33: deltas.filter((d) => d > 33.4).length,
    longTasks: long.length,
    longestTask: Math.max(0, ...long),
  };
};

async function drag(page: Page, roll: string, seconds: number) {
  const view = page.getByRole('application', { name: roll });
  const note = view.getByRole('button', { name: /compás \d+, paso \d+, dura/ }).first();
  await note.scrollIntoViewIfNeeded();
  const box = (await note.boundingBox())!;
  const x0 = box.x + Math.min(8, box.width / 2);
  const y0 = box.y + box.height / 2;
  await page.mouse.move(x0, y0);
  await page.mouse.down();
  const t0 = Date.now();
  let moves = 0;
  while ((Date.now() - t0) / 1000 < seconds) {
    const t = (Date.now() - t0) / 1000;
    await page.mouse.move(x0 + 70 * Math.sin(t * 2.2), y0 + 30 * Math.sin(t * 3.1));
    moves += 1;
  }
  await page.mouse.up();
  return moves;
}

test('arrastrar notas en el piano roll mientras suena (16 compases, kits llenos)', async ({ page, browserName }, info) => {
  test.setTimeout(120_000);
  await openApp(page);
  await chooseFile(page, async () => {
    await page.getByRole('button', { name: 'Archivo' }).click();
    await page.getByRole('menuitem').filter({ has: page.getByText('Abrir…', { exact: true }) }).click();
  }, { name: 'pesada.pulso8', mimeType: 'application/json', buffer: heavySongFile() });
  await page.getByRole('textbox', { name: 'Nombre de la canción' }).waitFor();

  const song = heavySong();
  const t0 = performance.now();
  const compiled = compilePattern(song, song.patterns[0]!.id, { loop: true });
  const compileMs = performance.now() - t0;

  const report: Record<string, unknown> = { browser: browserName, notes: compiled.noteCount, words: compiled.words.length, compileMsNode: Number(compileMs.toFixed(2)) };
  await page.getByRole('button', { name: 'Reproducir' }).click();
  await page.waitForTimeout(1500);

  const scenario = async (name: string, action: () => Promise<number | void>) => {
    await page.evaluate(() => window.__audioTap.reset());
    const gaps0 = await page.evaluate(() => window.__audioTap.gaps());
    await page.evaluate(recorder);
    const moves = await action();
    const stats = await page.evaluate(collect);
    const [gaps, drift, peak] = await page.evaluate(() => [window.__audioTap.gaps(), window.__audioTap.drift(), window.__audioTap.peak()]);
    report[name] = { ...Object.fromEntries(Object.entries(stats).map(([k, v]) => [k, Number((v as number).toFixed(2))])), mouseMoves: moves ?? 0, audioGaps: gaps! - gaps0!, audioDriftSeconds: Number(drift!.toFixed(4)), peak: Number(peak!.toFixed(2)) };
  };

  await scenario('sonando, sin tocar nada', () => page.waitForTimeout(DRAG_SECONDS * 1000));
  await scenario('arrastrando una nota de la melodía', () => drag(page, 'Piano roll de Melodía', DRAG_SECONDS));
  await page.getByRole('button', { name: 'Elegir Samples' }).click();
  await page.waitForTimeout(500);
  await scenario('arrastrando una nota del kit de samples (8 golpes)', () => drag(page, 'Piano roll de Samples', DRAG_SECONDS));
  await page.getByRole('button', { name: 'Detener' }).click();

  console.log(`MEDIDA ${JSON.stringify(report, null, 2)}`);
  await info.attach('medida.json', { body: JSON.stringify(report, null, 2), contentType: 'application/json' });
});
