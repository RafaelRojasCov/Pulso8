import { expect, type Locator } from '@playwright/test';
import { openApp, test } from './support';

/**
 * El clic derecho: el menú del navegador no aparece en la app, pero sí en los campos de texto, y las
 * acciones propias de la app (borrar una nota en el piano roll) siguen funcionando.
 */

/** Dispara un clic derecho sintético y devuelve true si la aplicación ha cancelado el menú nativo. */
const menuBlocked = (locator: Locator) =>
  locator.evaluate((el) => {
    const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 });
    el.dispatchEvent(event);
    return event.defaultPrevented;
  });

test.describe('clic derecho', () => {
  test('el menú nativo queda bloqueado en la barra superior', async ({ page }) => {
    await openApp(page);
    expect(await menuBlocked(page.getByRole('banner', { name: 'Barra superior' }))).toBe(true);
  });

  test('el menú nativo sigue en el campo del nombre de la canción', async ({ page }) => {
    await openApp(page);
    const name = page.getByRole('textbox', { name: 'Nombre de la canción' });
    expect(await menuBlocked(name)).toBe(false);
  });

  test('el clic derecho del piano roll sigue borrando una nota', async ({ page }) => {
    await openApp(page);
    await page.getByRole('button', { name: 'Añadir patrón' }).click();
    await expect(page.getByRole('tab', { name: 'Patrón 1' })).toHaveAttribute('aria-selected', 'true');
    const roll = page.getByRole('application', { name: 'Piano roll de Melodía' });
    await expect(roll.getByTestId('lanes')).toBeVisible();

    // Un clic en la zona visible del piano roll pone una nota.
    const view = (await roll.boundingBox())!;
    await page.mouse.click(view.x + 200, view.y + 100);
    const note = roll.getByRole('button', { name: /^.*, compás 1, paso \d+, dura/ });
    await expect(note).toHaveCount(1);

    // El botón derecho sobre la nota la borra, y el menú del navegador no aparece.
    await note.click({ button: 'right' });
    await expect(note).toHaveCount(0);
  });
});
