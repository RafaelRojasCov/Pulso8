import { expect, type Page } from '@playwright/test';
import { download, listen, openApp, parseWav, test } from './support';

/**
 * El volumen de cada pista: un mando en su cabecera que se mueve con el ratón, la rueda y el
 * teclado, se oye al momento mientras suena, se deshace y llega igual al WAV exportado.
 */

const TRACKS = ['Melodía', 'Armonía', 'Bajo', 'Ruido', 'Samples'];
const SOUND = 0.02;
const knob = (page: Page, track: string) => page.getByRole('slider', { name: `Volumen de ${track}` });
const percent = (value: number) => `${value} %`;

async function exportWav(page: Page) {
  await page.getByRole('button', { name: 'Exportar' }).click();
  const dialog = page.getByRole('dialog', { name: 'Exportar el loop en WAV' });
  await expect(dialog).toBeVisible();
  const result = await download(page, async () => {
    await dialog.getByRole('button', { name: 'Exportar' }).click();
    const again = dialog.getByRole('button', { name: 'Guardar' });
    void again.waitFor({ timeout: 20_000 }).then(() => again.click()).catch(() => {});
  });
  await expect(dialog).toBeHidden();
  return parseWav(result.bytes);
}

/** Arrastra el mando `pixels` hacia abajo (negativo: hacia arriba). */
async function drag(page: Page, track: string, pixels: number) {
  const box = (await knob(page, track).boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + pixels, { steps: 12 });
  await page.mouse.up();
}

test('cada pista tiene su volumen: se mueve de todas las formas, se oye al momento, se deshace y llega al WAV', async ({ page }) => {
  await openApp(page);
  for (const track of TRACKS) await expect(knob(page, track)).toHaveAttribute('aria-valuetext', percent(100));

  // La explicación dice el valor.
  await knob(page, 'Bajo').hover();
  await expect(page.getByRole('tooltip')).toContainText(`Volumen de Bajo: ${percent(100)}`);

  const full = await exportWav(page);
  expect(full.peak).toBeGreaterThan(0.1);

  // Arrastrar: hacia abajo baja. Todo el arrastre es un paso de deshacer.
  await drag(page, 'Melodía', 90);
  await expect(knob(page, 'Melodía')).toHaveAttribute('aria-valuenow', '40');
  await drag(page, 'Melodía', 200);
  await expect(knob(page, 'Melodía')).toHaveAttribute('aria-valuetext', percent(0));
  await page.keyboard.press('ControlOrMeta+z');
  await expect(knob(page, 'Melodía')).toHaveAttribute('aria-valuenow', '40');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(knob(page, 'Melodía')).toHaveAttribute('aria-valuenow', '100');
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(knob(page, 'Melodía')).toHaveAttribute('aria-valuenow', '0');

  // Sin la melodía, el WAV suena menos: la exportación usa el mismo volumen.
  const quieter = await exportWav(page);
  expect(quieter.rms).toBeLessThan(full.rms * 0.95);
  expect(quieter.rms).toBeGreaterThan(0.005);

  // Con el ejemplo sonando, el resto a 0 % con la rueda y el teclado: silencio al momento.
  await page.getByRole('button', { name: /^Reproducir/ }).click();
  expect(await listen(page, 1500), 'suena el ejemplo').toBeGreaterThan(SOUND);
  await knob(page, 'Armonía').hover();
  await page.mouse.wheel(0, 2500);
  await expect(knob(page, 'Armonía')).toHaveAttribute('aria-valuenow', '0');
  // Se aparta el cursor: su explicación taparía el mando de la fila de abajo.
  await page.mouse.move(700, 5);
  await knob(page, 'Bajo').focus();
  await page.keyboard.press('Home');
  await knob(page, 'Ruido').focus();
  for (let i = 0; i < 10; i++) await page.keyboard.press('PageDown');
  await knob(page, 'Samples').focus();
  await page.keyboard.press('Home');
  for (const track of TRACKS) await expect(knob(page, track)).toHaveAttribute('aria-valuenow', '0');
  await page.waitForTimeout(300);
  expect(await listen(page, 1500), 'todo a 0 % no suena, aunque siga reproduciendo').toBeLessThan(0.002);

  // Doble clic: vuelve a 100 % y se oye otra vez.
  await knob(page, 'Bajo').dblclick();
  await expect(knob(page, 'Bajo')).toHaveAttribute('aria-valuetext', percent(100));
  expect(await listen(page, 3000), 'el bajo vuelve a sonar').toBeGreaterThan(SOUND);

  // Las flechas, de uno en uno.
  await knob(page, 'Bajo').focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowLeft');
  await expect(knob(page, 'Bajo')).toHaveAttribute('aria-valuenow', '98');
  await page.keyboard.press('End');
  await expect(knob(page, 'Bajo')).toHaveAttribute('aria-valuenow', '100');
});

test('el volumen se guarda en el autoguardado y vuelve al recargar', async ({ page }) => {
  await openApp(page);
  await knob(page, 'Ruido').focus();
  for (let i = 0; i < 3; i++) await page.keyboard.press('PageDown');
  await expect(knob(page, 'Ruido')).toHaveAttribute('aria-valuenow', '70');
  // El autoguardado escribe medio segundo después del cambio.
  await page.waitForTimeout(1200);
  await page.reload();
  await expect(knob(page, 'Ruido')).toHaveAttribute('aria-valuenow', '70');
  await expect(knob(page, 'Melodía')).toHaveAttribute('aria-valuenow', '100');
});
