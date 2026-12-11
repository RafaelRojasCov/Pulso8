import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { chooseFile, openApp, storedAutosave, test } from './support';

/** Paquetes de sonidos: instalar el de ejemplo, usarlo en una pista, que siga al recargar y desinstalarlo. */

const PACK = readFileSync(new URL('../examples/sonidos-extra.pulso8pack', import.meta.url));
const ON = /, activado(,|$)/;
const library = (page: Page) => page.getByRole('complementary', { name: 'Sonidos' });
const step = (page: Page, row: string, bar: number, n: number) =>
  page.getByRole('group', { name: `Pasos de ${row}` }).getByRole('button', { name: new RegExp(`^${row}, compás ${bar}, paso ${n}, `) });

async function noBlockingAxe(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  const blocking = results.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
  expect(blocking.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(' | ')}`)).toEqual([]);
}

test('instalar el paquete de ejemplo, usar su sonido, recargar y desinstalarlo', async ({ page }) => {
  // «Cambios sin guardar» hace que el navegador pregunte al salir: se acepta.
  page.on('dialog', (dialog) => void dialog.accept());
  await openApp(page);
  await expect(library(page).getByRole('button', { name: 'Bongó' })).toHaveCount(0);

  // 1. Instalar con el selector de archivos.
  await chooseFile(page, () => library(page).getByRole('button', { name: 'Instalar paquete…' }).click(), {
    name: 'sonidos-extra.pulso8pack',
    mimeType: 'application/json',
    buffer: PACK,
  });
  await expect(page.getByText('Paquete «Sonidos extra» 1.0 instalado: 6 sonidos en la biblioteca.')).toBeVisible();
  await page.getByRole('button', { name: 'Entendido' }).click();

  // 2. Su sonido sale en la biblioteca, en su apartado, con la marca del paquete.
  const bongo = library(page).getByRole('list', { name: 'Palmas y percusión' }).getByRole('button', { name: 'Bongó' });
  await expect(bongo).toBeVisible();
  await expect(bongo).toHaveAttribute('aria-description', /Del paquete «Sonidos extra»/);

  // 3. Se pone en una pista como cualquier otro: un golpe nuevo en Samples y doble clic.
  await page.getByRole('group', { name: 'Pista Samples' }).getByRole('button', { name: 'Añadir golpe' }).click();
  await bongo.dblclick();
  await expect(page.getByTestId('sounds-message')).toContainText('Bongó puesto en');
  await step(page, 'Bongó', 1, 1).click();
  await expect(step(page, 'Bongó', 1, 1)).toHaveAccessibleName(ON);
  // La canción guarda el sample del bongó.
  await expect.poll(async () => JSON.parse((await storedAutosave(page)) ?? '{}').samples ?? {}, { timeout: 10_000 }).not.toEqual({});
  await noBlockingAxe(page);

  // 4. Al recargar, el paquete sigue instalado y la canción sigue con su bongó.
  await page.reload();
  await expect(library(page).getByRole('button', { name: 'Bongó' })).toBeVisible();
  await expect(step(page, 'Bongó', 1, 1)).toHaveAccessibleName(ON);

  // 5. Desinstalar desde «Paquetes de sonidos», con confirmación.
  await library(page).getByRole('button', { name: 'Paquetes de sonidos' }).click();
  const dialog = page.getByRole('dialog', { name: 'Paquetes de sonidos' });
  await expect(dialog.getByRole('listitem')).toContainText('de Pulso8 · versión 1.0 · 6 sonidos');
  await noBlockingAxe(page);
  await dialog.getByRole('button', { name: 'Desinstalar Sonidos extra' }).click();
  await expect(dialog.getByRole('button', { name: 'Sí, desinstalar' })).toBeFocused();
  await dialog.getByRole('button', { name: 'Sí, desinstalar' }).click();
  await expect(dialog.getByTestId('packs-status')).toHaveText('Paquete «Sonidos extra» desinstalado. Tus canciones no cambian.');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(library(page).getByRole('button', { name: 'Bongó' })).toHaveCount(0);
  // La canción no cambia: el golpe sigue ahí, con su sonido.
  await expect(step(page, 'Bongó', 1, 1)).toHaveAccessibleName(ON);

  // 6. Y sigue desinstalado al recargar.
  await page.reload();
  await expect(step(page, 'Bongó', 1, 1)).toHaveAccessibleName(ON);
  await expect(library(page).getByRole('button', { name: 'Bongó' })).toHaveCount(0);
});

test('un paquete inválido no se instala y el aviso dice por qué', async ({ page }) => {
  await openApp(page);
  const broken = JSON.parse(PACK.toString('utf8')) as { sounds: Array<{ pitch: number }> };
  broken.sounds[0]!.pitch = 200;
  await chooseFile(page, () => library(page).getByRole('button', { name: 'Instalar paquete…' }).click(), {
    name: 'roto.pulso8pack',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(broken)),
  });
  await expect(
    page.getByText('No se instaló «roto.pulso8pack». El sonido 1 («Campanilla»): «pitch» vale 200 y debe estar entre 0 y 127.'),
  ).toBeVisible();
  await expect(library(page).getByRole('button', { name: 'Campanilla' })).toHaveCount(0);
});
