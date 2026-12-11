import { expect, type Locator, type Page } from '@playwright/test';
import { listen, openApp, playheadX, test } from './support';

/**
 * Mover a mano el cabezal de reproducción, con el navegador de verdad: arrastrar el asa o hacer clic
 * en la regla, parado, en pausa y sonando; el temporizador, Reanudar y Detener; y que la línea que
 * cruza las pistas no estorba al poner notas.
 */

const SOUND = 0.02;
const NAME = 'Posición de reproducción';
const play = (page: Page) => page.getByRole('button', { name: 'Reproducir' });
const resume = (page: Page) => page.getByRole('button', { name: 'Reanudar' });
const pause = (page: Page) => page.getByRole('button', { name: 'Pausar' });
const stop = (page: Page) => page.getByRole('button', { name: 'Detener' });
const timer = (page: Page) => page.getByTestId('time-now');
/** El asa de la cuadrícula de pasos y la del piano roll. */
const handle = (page: Page) => page.locator('#patron').getByRole('slider', { name: NAME });
const rollHandle = (page: Page) => page.locator('#piano-roll').getByRole('slider', { name: NAME });
/** La zona de la regla desde la que se arrastra, en la cuadrícula. */
const ruler = (page: Page) => page.locator('#patron [data-playhead-ruler]');
const step = (page: Page, row: string, bar: number, n: number): Locator =>
  page.getByRole('group', { name: `Pasos de ${row}` }).getByRole('button', { name: new RegExp(`^${row}, compás ${bar}, paso ${n}, `) });

/** Un patrón nuevo, de dos compases y a 120: cada compás dura exactamente 2 s. */
async function newShortPattern(page: Page) {
  await page.getByRole('button', { name: 'Añadir patrón' }).click();
  await expect(page.getByRole('tab', { name: 'Patrón 1' })).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('button', { name: 'Un compás menos' }).click();
  await page.getByRole('button', { name: 'Un compás menos' }).click();
  await expect(page.getByRole('spinbutton', { name: 'Compases' })).toHaveValue('2');
  const tempo = page.getByRole('spinbutton', { name: 'Tempo' });
  await tempo.click();
  await tempo.fill('120');
  await tempo.press('Enter');
  await expect(tempo).toHaveValue('120');
}

/** Dónde empieza el compás `bar` (desde 1) en la regla de la cuadrícula, en px de la ventana. */
async function barX(page: Page, bar: number): Promise<number> {
  const label = ruler(page).locator('xpath=..').locator('> span').nth(bar);
  return (await label.boundingBox())!.x;
}

/** Arrastra con el ratón de `from` a `to`, en la altura de la regla. */
async function drag(page: Page, from: number, to: number, y: number) {
  await page.mouse.move(from, y);
  await page.mouse.down();
  await page.mouse.move((from + to) / 2, y, { steps: 4 });
  await page.mouse.move(to, y, { steps: 4 });
  await page.mouse.up();
}

test.describe('mover el cabezal a mano', () => {
  test('parado: arrastrar el asa al compás 2 lo deja en pausa ahí; Reanudar sigue desde ahí y Detener vuelve al inicio', async ({ page }) => {
    await openApp(page);
    await newShortPattern(page);
    await expect(timer(page)).toHaveText('00:00.000');
    await expect(handle(page)).toHaveAttribute('aria-valuetext', '00:00.000, compás 1, tiempo 1, paso 1');

    const box = (await handle(page).boundingBox())!;
    const y = box.y + box.height / 2;
    const bar2 = await barX(page, 2);
    await drag(page, box.x + box.width / 2, bar2, y);

    // Quedó en pausa en el compás 2, con el temporizador en 2 s exactos y el cabezal a la vista.
    await expect(timer(page)).toHaveText('00:02.000');
    await expect(handle(page)).toHaveAttribute('aria-valuetext', '00:02.000, compás 2, tiempo 1, paso 1');
    await expect(rollHandle(page), 'las dos vistas coinciden').toHaveAttribute('aria-valuetext', '00:02.000, compás 2, tiempo 1, paso 1');
    await expect(resume(page)).toBeVisible();
    await expect(stop(page)).not.toHaveAttribute('aria-disabled');
    const paused = (await playheadX(page))!;
    expect(paused).not.toBeNull();
    const head = (await page.locator('#patron [data-playhead]').boundingBox())!;
    expect(Math.abs(head.x - bar2), 'la línea está en el compás 2').toBeLessThan(4);
    // Quieto: no se mueve por sí solo.
    await page.waitForTimeout(500);
    expect(await playheadX(page)).toBe(paused);
    await expect(timer(page)).toHaveText('00:02.000');

    // Reanudar sigue desde ahí, no desde el principio.
    await resume(page).click();
    await expect(pause(page)).toBeVisible();
    await expect.poll(async () => ((await playheadX(page)) ?? 0) > paused, { message: 'avanza desde el compás 2' }).toBe(true);
    const first = (await playheadX(page))!;
    expect(first - paused, 'empezó en el compás 2').toBeLessThan(200);
    expect(Number((await timer(page).textContent())!.slice(3, 5)), 'pasan de 2 s').toBeGreaterThanOrEqual(2);

    // Detener vuelve al principio.
    await stop(page).click();
    await expect(play(page)).toBeVisible();
    await expect(timer(page)).toHaveText('00:00.000');
    await expect(handle(page)).toHaveAttribute('aria-valuetext', '00:00.000, compás 1, tiempo 1, paso 1');
    expect(await playheadX(page)).toBeNull();
  });

  test('en pausa: un clic en la regla cambia el punto de pausa y reanudar sigue desde él', async ({ page }) => {
    await openApp(page);
    await newShortPattern(page);
    await play(page).click();
    await expect(pause(page)).toBeVisible();
    await expect.poll(async () => (await playheadX(page)) ?? 0).toBeGreaterThan(20);
    await pause(page).click();
    await expect(resume(page)).toBeVisible();

    const area = (await ruler(page).boundingBox())!;
    const bar2 = await barX(page, 2);
    await page.mouse.click(bar2, area.y + area.height / 2);
    await expect(timer(page)).toHaveText('00:02.000');
    await expect(resume(page)).toBeVisible();
    await resume(page).click();
    await expect.poll(async () => ((await playheadX(page)) ?? 0) > 0).toBe(true);
    const x = (await playheadX(page))!;
    const start = bar2 - (await page.locator('#patron [data-playhead]').evaluate((el) => el.getBoundingClientRect().x - Number(/translateX\((-?[\d.]+)px\)/.exec((el as HTMLElement).style.transform)?.[1])));
    expect(x - start, 'sigue desde el compás 2').toBeGreaterThanOrEqual(-2);
    await stop(page).click();
  });

  test('sonando: un clic en la regla salta al punto y sigue sonando desde ahí', async ({ page }) => {
    await openApp(page);
    await play(page).click();
    await expect(pause(page)).toBeVisible();
    await expect.poll(async () => (await playheadX(page)) ?? 0).toBeGreaterThan(30);
    expect(await listen(page, 600), 'suena').toBeGreaterThan(SOUND);

    const area = (await ruler(page).boundingBox())!;
    const line = page.locator('#patron [data-playhead]');
    const originX = await line.evaluate((el) => el.getBoundingClientRect().x - Number(/translateX\((-?[\d.]+)px\)/.exec((el as HTMLElement).style.transform)?.[1]));
    // Un punto a la vista lejos de donde va: al final de lo que se ve, o al principio si ya va por allí.
    const visibleRight = Math.min(area.x + area.width, 1380);
    const here = (await playheadX(page))!;
    const wanted = here < (visibleRight - area.x) / 2 ? visibleRight - 40 : area.x + 80;
    await page.mouse.click(wanted, area.y + area.height / 2);

    const target = wanted - originX;
    await expect
      .poll(async () => Math.abs(((await playheadX(page)) ?? -9999) - target), { message: 'la posición saltó al punto', timeout: 3000 })
      .toBeLessThan(160);
    await expect(pause(page), 'sigue sonando, no se pausa').toBeVisible();
    await page.waitForTimeout(250);
    expect(await listen(page, 1200), 'sigue sonando').toBeGreaterThan(SOUND);
    await stop(page).click();
    await expect(play(page)).toBeVisible();
    await page.waitForTimeout(150);
    expect(await listen(page, 500), 'parado, en silencio').toBeLessThan(1e-3);
  });

  test('la línea que cruza las pistas no impide poner una nota justo debajo', async ({ page }) => {
    await openApp(page);
    await newShortPattern(page);
    const area = (await ruler(page).boundingBox())!;
    const bar2 = await barX(page, 2);
    await page.mouse.click(bar2, area.y + area.height / 2);
    await expect(timer(page)).toHaveText('00:02.000');

    const line = (await page.locator('#patron [data-playhead]').boundingBox())!;
    const cell = step(page, 'Melodía', 2, 1);
    await expect(cell).toHaveAttribute('aria-label', /desactivado$/);
    const cellBox = (await cell.boundingBox())!;
    // Se hace clic justo donde está la línea, dentro de la casilla.
    await page.mouse.click(line.x + line.width / 2, cellBox.y + cellBox.height / 2);
    await expect(cell).toHaveAttribute('aria-label', /, activado(,|$)/);
    // Y se quita igual.
    await page.mouse.click(line.x + line.width / 2, cellBox.y + cellBox.height / 2);
    await expect(cell).toHaveAttribute('aria-label', /desactivado$/);
    // El cabezal no se movió por ello.
    await expect(timer(page)).toHaveText('00:02.000');
  });

  test('con el teclado: flechas, Mayús, Inicio y Fin solo con el asa enfocada', async ({ page }) => {
    await openApp(page);
    await newShortPattern(page);
    const slider = handle(page);
    await slider.focus();
    await slider.press('ArrowRight');
    await slider.press('ArrowRight');
    await expect(slider).toHaveAttribute('aria-valuetext', '00:00.250, compás 1, tiempo 1, paso 3');
    await expect(timer(page)).toHaveText('00:00.250');
    await slider.press('Shift+ArrowRight');
    await expect(slider).toHaveAttribute('aria-valuetext', '00:02.000, compás 2, tiempo 1, paso 1');
    await slider.press('ArrowLeft');
    await expect(slider).toHaveAttribute('aria-valuetext', '00:01.875, compás 1, tiempo 4, paso 4');
    await slider.press('End');
    await expect(slider).toHaveAttribute('aria-valuetext', '00:04.000, compás 3, tiempo 1, paso 1');
    await slider.press('Home');
    await expect(slider).toHaveAttribute('aria-valuetext', '00:00.000, compás 1, tiempo 1, paso 1');
    // Con el foco en el piano roll, las flechas no mueven el cabezal.
    await page.locator('#piano-roll').focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('End');
    await expect(slider).toHaveAttribute('aria-valuetext', '00:00.000, compás 1, tiempo 1, paso 1');
  });
});
