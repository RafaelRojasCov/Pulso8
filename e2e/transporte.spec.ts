import { expect, type Page } from '@playwright/test';
import { download, listen, openApp, playheadX, test } from './support';

/**
 * Reproducir, pausar, reanudar y parar con el navegador de verdad: el cabezal y la salida de audio
 * (la sonda mide lo que llega al destino) dicen si hace lo que promete el botón.
 */

const SOUND = 0.02;
const play = (page: Page) => page.getByRole('button', { name: 'Reproducir' });
const pause = (page: Page) => page.getByRole('button', { name: 'Pausar' });
const resume = (page: Page) => page.getByRole('button', { name: 'Reanudar' });
const stop = (page: Page) => page.getByRole('button', { name: 'Detener' });

/** Espera a que el cabezal haya recorrido al menos `px` y devuelve dónde está. */
async function afterMoving(page: Page, px = 30): Promise<number> {
  await expect.poll(() => playheadX(page), { message: 'el cabezal aparece' }).not.toBeNull();
  const from = (await playheadX(page))!;
  await expect.poll(async () => ((await playheadX(page)) ?? from) - from, { message: 'el cabezal avanza' }).toBeGreaterThan(px);
  return (await playheadX(page))!;
}

/** Espera a que el cabezal deje de moverse (dos lecturas separadas coinciden) y devuelve dónde se paró. */
async function settled(page: Page): Promise<number> {
  let last = -1;
  await expect
    .poll(
      async () => {
        const x = await playheadX(page);
        const same = x !== null && x === last;
        last = x ?? -1;
        return same;
      },
      { message: 'el cabezal se queda quieto', intervals: [120] },
    )
    .toBe(true);
  return last;
}

test.describe('reproducir, pausar, reanudar y parar', () => {
  test('el recorrido: el cabezal se queda donde estaba, sigue desde ahí y para volviendo al principio', async ({ page }) => {
    await openApp(page);
    await expect(stop(page)).toHaveAttribute('aria-disabled', 'true');

    // Reproducir.
    await play(page).click();
    await expect(pause(page)).toBeVisible();
    await expect(stop(page)).not.toHaveAttribute('aria-disabled');
    await afterMoving(page);
    expect(await listen(page, 800), 'suena').toBeGreaterThan(SOUND);

    // Pausar: el cabezal queda quieto, visible, y no suena nada.
    await pause(page).click();
    await expect(resume(page)).toBeVisible();
    const paused = await settled(page);
    expect(paused).toBeGreaterThan(30);
    await page.waitForTimeout(600);
    expect(await playheadX(page), 'el cabezal no se mueve en pausa').toBe(paused);
    expect(await listen(page, 600), 'en pausa no queda ninguna nota sonando').toBeLessThan(1e-3);
    await expect(stop(page)).not.toHaveAttribute('aria-disabled');

    // Reanudar: sigue desde ese punto (no desde 0) y suena.
    await resume(page).click();
    await expect(pause(page)).toBeVisible();
    await expect.poll(async () => ((await playheadX(page)) ?? -1) > paused, { message: 'avanza desde donde estaba' }).toBe(true);
    const first = (await playheadX(page))!;
    expect(first, 'no vuelve al principio').toBeGreaterThanOrEqual(paused);
    expect(first - paused, 'sigue desde ese punto, no desde otro').toBeLessThan(120);
    expect(await listen(page, 800), 'suena otra vez').toBeGreaterThan(SOUND);

    // Detener: se oculta el cabezal, vuelve el botón de reproducir y Detener se deshabilita.
    await stop(page).click();
    await expect(play(page)).toBeVisible();
    await expect(stop(page)).toHaveAttribute('aria-disabled', 'true');
    expect(await playheadX(page), 'al parar, el cabezal se oculta').toBeNull();
    // La sonda guarda unos 43 ms de lo último que sonó: se deja pasar antes de medir.
    await page.waitForTimeout(150);
    expect(await listen(page, 500), 'parado, en silencio').toBeLessThan(1e-3);

    // Y reproducir otra vez empieza por el principio.
    await play(page).click();
    await expect.poll(() => playheadX(page)).not.toBeNull();
    expect((await playheadX(page))!, 'empieza de cero').toBeLessThan(paused);
    await stop(page).click();
  });

  test('Detener también funciona desde la pausa', async ({ page }) => {
    await openApp(page);
    await play(page).click();
    await afterMoving(page);
    await pause(page).click();
    await settled(page);
    await stop(page).click();
    await expect(play(page)).toBeVisible();
    expect(await playheadX(page)).toBeNull();
    await expect(stop(page)).toHaveAttribute('aria-disabled', 'true');
    await play(page).click();
    await expect.poll(() => playheadX(page)).not.toBeNull();
    expect((await playheadX(page))!).toBeLessThan(60);
    await stop(page).click();
  });

  test('atajos: Espacio reproduce, pausa y reanuda; Mayús + Espacio para', async ({ page }) => {
    await openApp(page);
    await page.keyboard.press('Space');
    await expect(pause(page)).toBeVisible();
    await afterMoving(page);
    await page.keyboard.press('Space');
    await expect(resume(page)).toBeVisible();
    const paused = await settled(page);
    await page.keyboard.press('Space');
    await expect(pause(page)).toBeVisible();
    await expect.poll(async () => ((await playheadX(page)) ?? -1) > paused).toBe(true);
    await page.keyboard.press('Shift+Space');
    await expect(play(page)).toBeVisible();
    expect(await playheadX(page)).toBeNull();
    // Parado y al principio, Mayús + Espacio no hace nada.
    await page.keyboard.press('Shift+Space');
    await expect(play(page)).toBeVisible();
  });

  test('el nombre de Detener lleva su atajo y los botones se alcanzan con el teclado', async ({ page }) => {
    await openApp(page);
    await expect(page.getByRole('button', { name: /^Detener \((Mayús \+ Espacio|⇧ Espacio)\)$/ })).toBeVisible();
    await expect(stop(page)).toHaveAttribute('aria-keyshortcuts', 'Shift+Space');
    await expect(play(page)).toHaveAttribute('aria-keyshortcuts', 'Space');
    // Deshabilitado sigue recibiendo el foco, para poder leer por qué no actúa.
    await stop(page).focus();
    await expect(stop(page)).toBeFocused();
  });

  test('cambiar de patrón en pausa vuelve al principio del patrón nuevo', async ({ page }) => {
    await openApp(page);
    await play(page).click();
    await afterMoving(page);
    await pause(page).click();
    await settled(page);
    await page.getByRole('button', { name: 'Añadir patrón' }).click();
    await expect(page.getByRole('tab', { name: 'Patrón 1' })).toHaveAttribute('aria-selected', 'true');
    await expect(play(page)).toBeVisible();
    expect(await playheadX(page)).toBeNull();
    await expect(stop(page)).toHaveAttribute('aria-disabled', 'true');
  });

  test('lo editado en pausa suena al reanudar, y el botón de repetir se puede cambiar', async ({ page }) => {
    await openApp(page);
    await page.getByRole('button', { name: 'Añadir patrón' }).click();
    await play(page).click();
    await afterMoving(page, 5);
    await pause(page).click();
    const paused = await settled(page);
    // Una nota de melodía nueva, en pausa: no mueve el cabezal ni reanuda.
    await page.getByRole('group', { name: 'Pasos de Melodía' }).getByRole('button', { name: /^Melodía, compás 1, paso 16, / }).click();
    await page.getByRole('button', { name: 'Repetir' }).click();
    await expect(page.getByRole('button', { name: 'Repetir' })).toHaveAttribute('aria-pressed', 'false');
    await expect(resume(page)).toBeVisible();
    expect(await playheadX(page)).toBe(paused);
    await page.getByRole('button', { name: 'Repetir' }).click();
    await resume(page).click();
    await expect.poll(async () => ((await playheadX(page)) ?? -1) > paused).toBe(true);
    await stop(page).click();
  });

  test('exportar en pausa no cambia ni la pausa ni la posición', async ({ page }) => {
    await openApp(page);
    await play(page).click();
    await afterMoving(page);
    await pause(page).click();
    const paused = await settled(page);
    await page.getByRole('button', { name: 'Exportar' }).click();
    const dialog = page.getByRole('dialog', { name: 'Exportar el loop en WAV' });
    await expect(dialog).toBeVisible();
    const result = await download(page, async () => {
      await dialog.getByRole('button', { name: 'Exportar' }).click();
      const again = dialog.getByRole('button', { name: 'Guardar' });
      void again.waitFor({ timeout: 20_000 }).then(() => again.click()).catch(() => {});
    });
    expect(result.bytes.length).toBeGreaterThan(1000);
    await expect(dialog).toBeHidden();
    await expect(resume(page)).toBeVisible();
    expect(await playheadX(page)).toBe(paused);
    await resume(page).click();
    await expect.poll(async () => ((await playheadX(page)) ?? -1) > paused).toBe(true);
    await stop(page).click();
  });

  test('abrir otra canción o crear una nueva, en pausa, lo para todo', async ({ page }) => {
    await openApp(page);
    await play(page).click();
    await afterMoving(page);
    await pause(page).click();
    await settled(page);
    await page.getByRole('button', { name: 'Archivo' }).click();
    await page.getByRole('menuitem').filter({ has: page.getByText('Nueva', { exact: true }) }).click();
    await expect(page.getByRole('textbox', { name: 'Nombre de la canción' })).toHaveValue('Sin título');
    await expect(play(page)).toBeVisible();
    expect(await playheadX(page)).toBeNull();
    await expect(stop(page)).toHaveAttribute('aria-disabled', 'true');
  });

  test('con «reducir movimiento», los iconos cambian sin animación', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openApp(page);
    const running = () =>
      page.evaluate(() =>
        document
          .getAnimations()
          .filter((a) => Number(a.effect?.getComputedTiming().duration ?? 0) > 0)
          .map((a) => a.id || 'animation'),
      );
    await play(page).click();
    await expect(pause(page)).toBeVisible();
    expect(await running()).toEqual([]);
    await pause(page).click();
    await expect(resume(page)).toBeVisible();
    expect(await running()).toEqual([]);
    await stop(page).click();
  });
});

test.describe('el reloj de la barra superior', () => {
  const now = (page: Page) => page.getByTestId('time-now');
  const total = (page: Page) => page.getByTestId('time-total');
  const ms = (text: string | null) => Number(text!.slice(0, 2)) * 60_000 + Number(text!.slice(3, 5)) * 1000 + Number(text!.slice(6));

  test('parado 00:00.000, avanza al sonar, queda quieto en pausa y vuelve a 00:00.000 al detener', async ({ page }) => {
    await openApp(page);
    const group = page.getByRole('group', { name: 'Tiempo de reproducción' });
    await expect(group).toBeVisible();
    await expect(now(page)).toHaveText('00:00.000');
    await expect(total(page)).toHaveText(/^\d\d:\d\d\.\d{3}$/);
    const duration = ms(await total(page).textContent());
    expect(duration).toBeGreaterThan(0);

    await play(page).click();
    await expect.poll(async () => ms(await now(page).textContent()), { message: 'el tiempo avanza' }).toBeGreaterThan(300);

    await pause(page).click();
    await expect(resume(page)).toBeVisible();
    const quiet = await (async () => {
      let last = '';
      await expect
        .poll(async () => {
          const text = (await now(page).textContent()) ?? '';
          const same = text === last;
          last = text;
          return same;
        }, { intervals: [120] })
        .toBe(true);
      return last;
    })();
    expect(ms(quiet), 'quedó después del principio').toBeGreaterThan(0);
    expect(ms(quiet), 'y dentro del patrón').toBeLessThanOrEqual(duration);
    await page.waitForTimeout(500);
    await expect(now(page), 'en pausa no se mueve').toHaveText(quiet);
    await expect(page.getByRole('status').filter({ hasText: 'En pausa en' })).toContainText(quiet);

    await stop(page).click();
    await expect(now(page)).toHaveText('00:00.000');
    await expect(total(page), 'la duración no cambia').toHaveText(/^\d\d:\d\d\.\d{3}$/);
  });

  test('un clic alterna entre el tiempo y compás.tiempo.paso', async ({ page }) => {
    await openApp(page);
    await page.getByRole('button', { name: /Mostrar la posición musical/ }).click();
    await expect(now(page)).toHaveText('01.1.1');
    await page.getByRole('button', { name: /Mostrar el tiempo/ }).click();
    await expect(now(page)).toHaveText('00:00.000');
  });
});

test.describe('la barra superior a 1280 × 720', () => {
  test('el nombre de la canción se lee entero (≥ 120 px) y nada se sale por la derecha', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await openApp(page);
    const title = await page.getByRole('textbox', { name: 'Nombre de la canción' }).boundingBox();
    expect(title!.width, 'ancho del campo del nombre').toBeGreaterThanOrEqual(120);
    const overflow = await page.getByRole('banner').evaluate((bar) => {
      const edge = document.documentElement.clientWidth;
      const out: string[] = [];
      for (const el of bar.querySelectorAll<HTMLElement>('*')) {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.right > edge + 0.5) out.push(`${el.tagName} ${el.getAttribute('aria-label') ?? el.textContent?.slice(0, 20)} ${r.right}`);
      }
      return { out, scroll: bar.scrollWidth - bar.clientWidth };
    });
    expect(overflow.out).toEqual([]);
    expect(overflow.scroll, 'la barra no desborda').toBeLessThanOrEqual(0);
  });
});
