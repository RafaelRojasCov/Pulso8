import AxeBuilder from '@axe-core/playwright';
import { expect, type Locator, type Page } from '@playwright/test';
import { openApp, test } from './support';

/** El selector propio: la lista nunca sale de la ventana, ni siquiera en la mínima de 1280×720. */

test.use({ viewport: { width: 1280, height: 720 } });

const root = (page: Page) => page.getByRole('combobox', { name: 'Nota principal de la escala' });

/** Saca el botón de su sitio y lo pega a una esquina de la ventana. */
async function pin(button: Locator, css: string) {
  await button.evaluate((el, style) => {
    const box = el.parentElement!;
    box.style.cssText = `position:fixed;z-index:40;width:64px;${style}`;
  }, css);
}

/** La lista abierta cabe en la ventana. */
async function expectInside(page: Page) {
  const list = page.getByRole('listbox', { name: 'Nota principal de la escala' });
  await expect(list).toBeVisible();
  const box = (await list.boundingBox())!;
  const { width, height } = page.viewportSize()!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(width);
  expect(box.y + box.height).toBeLessThanOrEqual(height);
  return { list, box };
}

test('junto al borde de abajo se abre hacia arriba, cabe en la ventana y se desplaza', async ({ page }) => {
  await openApp(page);
  await pin(root(page), 'bottom:6px;left:600px');
  await root(page).click();
  const { list, box } = await expectInside(page);
  expect(box.y + box.height).toBeLessThanOrEqual((await root(page).boundingBox())!.y);

  // Son 12 notas y no caben todas: se desplaza.
  const scroll = () => list.evaluate((el) => ({ top: el.scrollTop, more: el.scrollHeight > el.clientHeight }));
  expect((await scroll()).more).toBe(true);
  await page.keyboard.press('End');
  await expect(page.getByRole('option', { name: 'Si' })).toBeInViewport();
  expect((await scroll()).top).toBeGreaterThan(0);
  await expectInside(page);
  await list.hover();
  await page.mouse.wheel(0, -2000);
  await expect.poll(async () => (await scroll()).top).toBe(0);
  await expect(page.getByRole('option', { name: 'Do', exact: true })).toBeInViewport();

  await page.keyboard.press('Escape');
  await expect(list).toHaveCount(0);
  await expect(root(page)).toBeFocused();
});

test('en la esquina de abajo a la derecha no se corta por ningún lado', async ({ page }) => {
  await openApp(page);
  await pin(root(page), 'bottom:2px;right:2px');
  await root(page).click();
  await expectInside(page);
});

test('al abrir, la opción elegida queda a la vista y los atajos no se disparan', async ({ page }) => {
  await openApp(page);
  await root(page).focus();
  await page.keyboard.press('ArrowDown');
  await expectInside(page);
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await expect(root(page)).toHaveText('Si');
  // Con el selector abierto, el espacio no reproduce la canción.
  await page.keyboard.press('Enter');
  await page.keyboard.press('Space');
  await expect(page.getByRole('button', { name: 'Reproducir' })).toBeVisible();
  await page.keyboard.press('Escape');
  // Y con la lista elegida, vuelve a abrirse con la elegida a la vista.
  await page.keyboard.press('Enter');
  await expect(page.getByRole('option', { name: 'Si', selected: true })).toBeInViewport();
});

test('al redimensionar la ventana con la lista abierta se recoloca dentro', async ({ page }) => {
  await openApp(page);
  await pin(root(page), 'bottom:6px;left:600px');
  await root(page).click();
  await expectInside(page);
  await page.setViewportSize({ width: 1280, height: 520 });
  await expectInside(page);
});

test('axe: con la lista abierta no hay fallos graves', async ({ page }) => {
  await openApp(page);
  await root(page).click();
  await expectInside(page);
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
});

test('elegida con el ratón, el selector suelta el foco y Espacio reproduce', async ({ page }) => {
  await openApp(page);
  await root(page).click();
  const sol = page.getByRole('option', { name: 'Sol', exact: true });
  await sol.click();
  await expect(root(page)).toHaveText('Sol');
  await expect(root(page)).not.toBeFocused();
  await expect(page.getByRole('listbox')).toHaveCount(0);
  await page.keyboard.press('Space');
  await expect(page.getByRole('button', { name: 'Detener' })).toBeVisible();
  await expect(page.getByRole('listbox')).toHaveCount(0);
});
