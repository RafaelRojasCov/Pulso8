import { expect, type Page } from '@playwright/test';
import { openApp, test } from './support';

/** Los golpes nuevos de la biblioteca llegan a la cuadrícula de pasos, con ratón y por nombres visibles. */

const ON = /, activado(,|$)/;
const step = (page: Page, row: string, bar: number, n: number) =>
  page.getByRole('group', { name: `Pasos de ${row}` }).getByRole('button', { name: new RegExp(`^${row}, compás ${bar}, paso ${n}, `) });

test.describe('más sonidos de paso', () => {
  test('la biblioteca agrupa la batería para encontrar un golpe rápido', async ({ page }) => {
    await openApp(page);
    const library = page.getByRole('complementary', { name: 'Sonidos' });
    for (const group of ['Bombos', 'Cajas y rimshots', 'Toms y timbales', 'Hi-hats y platillos', 'Palmas y percusión']) {
      await expect(library.getByRole('heading', { name: group })).toBeVisible();
    }
    // Un grupo trae sus golpes, de ruido y de samples.
    const toms = library.getByRole('list', { name: 'Toms y timbales' });
    await expect(toms.getByRole('button', { name: 'Tom de ruido grave' })).toBeVisible();
    await expect(toms.getByRole('button', { name: 'Timbal' })).toBeVisible();
  });

  test('un golpe nuevo se añade a la pista, se pone en un paso y queda activado', async ({ page }) => {
    await openApp(page);
    const noise = page.getByRole('group', { name: 'Pista Ruido' });
    await noise.getByRole('button', { name: 'Añadir golpe' }).click();
    // El golpe nuevo queda elegido: un doble clic en la biblioteca le pone ese sonido.
    await page.getByRole('complementary', { name: 'Sonidos' }).getByRole('button', { name: 'Crash', exact: true }).dblclick();
    await expect(page.getByTestId('sounds-message')).toContainText('Crash puesto en');
    await expect(step(page, 'Crash', 1, 1)).toBeVisible();
    await step(page, 'Crash', 1, 1).click();
    await expect(step(page, 'Crash', 1, 1)).toHaveAccessibleName(ON);
    // Cada cambio es un paso de deshacer: primero el paso, luego el sonido.
    await page.keyboard.press('Control+z');
    await expect(step(page, 'Crash', 1, 1)).toHaveAccessibleName(/, desactivado$/);
    await page.keyboard.press('Control+z');
    await expect(step(page, 'Crash', 1, 1)).toHaveCount(0);
    await expect(step(page, 'Chasquido', 1, 1)).toBeVisible();
  });
});
