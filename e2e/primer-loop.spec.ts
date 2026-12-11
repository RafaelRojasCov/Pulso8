import { expect, type Download, type Locator, type Page } from '@playwright/test';
import { chooseFile, download, listen, loopFrames, openApp, parseWav, playheadX, storedAutosave, test } from './support';

/**
 * Lo que una persona hace en la primera media hora: abre, oye el ejemplo, hace un loop, lo guarda,
 * lo vuelve a abrir y lo exporta. Todo con ratón y teclado, por roles y nombres visibles; sin tocar
 * el almacén. Sin selectores nativos de archivos: se ejercita el camino de descarga y de campo de archivo.
 */

/** Pico mínimo que cuenta como «suena» (lo más bajo que la sonda ve cuando suena de verdad es mucho mayor). */
const SOUND = 0.02;

/** WebKit entrega el nombre descompuesto (NFD), como lo guarda macOS: se compara ya compuesto. */
const fileName = (file: Download) => file.suggestedFilename().normalize('NFC');
const play = (page: Page) => page.getByRole('button', { name: 'Reproducir' });
const pause = (page: Page) => page.getByRole('button', { name: 'Pausar' });
const stop = (page: Page) => page.getByRole('button', { name: 'Detener' });
const menuItem = async (page: Page, name: string) => {
  await page.getByRole('button', { name: 'Archivo' }).click();
  await page.getByRole('menuitem').filter({ has: page.getByText(name, { exact: true }) }).click();
};
const step = (page: Page, row: string, bar: number, n: number): Locator =>
  page.getByRole('group', { name: `Pasos de ${row}` }).getByRole('button', { name: new RegExp(`^${row}, compás ${bar}, paso ${n}, `) });
const ON = /, activado(,|$)/;
const OFF = /, desactivado$/;

async function toggleSteps(page: Page, row: string, steps: Array<[bar: number, step: number]>) {
  for (const [bar, n] of steps) await step(page, row, bar, n).click();
}

/** Un patrón nuevo, de dos compases y a 120: un loop de exactamente 4 s. */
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

/** Pulsa Exportar, elige 44,1 kHz y devuelve el WAV descargado. */
async function exportWav(page: Page, rate: '44,1 kHz' | '48 kHz' = '44,1 kHz') {
  await page.getByRole('button', { name: 'Exportar' }).click();
  const dialog = page.getByRole('dialog', { name: 'Exportar el loop en WAV' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('radio', { name: rate }).click();
  const result = await download(page, async () => {
    await dialog.getByRole('button', { name: 'Exportar' }).click();
    // Si el cálculo tarda más que la activación del clic, el navegador pide otro: «Guardar».
    const again = dialog.getByRole('button', { name: 'Guardar' });
    void again.waitFor({ timeout: 20_000 }).then(() => again.click()).catch(() => {});
  });
  await expect(dialog).toBeHidden();
  return result;
}

test.describe('el recorrido del primer loop', () => {
  test('abrir, oír el ejemplo, hacer un loop, deshacer, guardar, reabrir y exportar', async ({ page, browserName }, info) => {
    await openApp(page);

    // 1. Suena el ejemplo: no basta con que el cabezal se mueva, tiene que haber señal a la salida.
    await play(page).click();
    await expect(pause(page)).toBeVisible();
    await expect.poll(() => playheadX(page), { message: 'el cabezal aparece' }).not.toBeNull();
    const first = (await playheadX(page))!;
    await expect
      .poll(async () => ((await playheadX(page)) ?? first) - first, { message: 'el cabezal avanza' })
      .toBeGreaterThan(20);
    const outputs = await page.evaluate(() => window.__audioTap.outputs());
    expect(outputs, 'el motor conectó su salida al destino de audio').toBe(1);
    expect(await listen(page, 1500), 'la salida del ejemplo no está muda').toBeGreaterThan(SOUND);
    await stop(page).click();
    await expect(play(page)).toBeVisible();
    expect(await playheadX(page), 'al parar, el cabezal se oculta').toBeNull();

    // 2. Un patrón nuevo, corto, con melodía, bajo y bombo.
    await newShortPattern(page);
    await toggleSteps(page, 'Melodía', [[1, 1], [1, 5], [1, 9], [1, 13], [2, 1], [2, 9]]);
    await toggleSteps(page, 'Bajo', [[1, 1], [1, 9], [2, 1], [2, 9]]);
    await toggleSteps(page, 'Bombo', [[1, 1], [1, 5], [1, 9], [1, 13], [2, 1], [2, 9]]);
    await expect(step(page, 'Melodía', 1, 1)).toHaveAccessibleName(ON);
    await expect(step(page, 'Bajo', 2, 9)).toHaveAccessibleName(ON);
    await expect(step(page, 'Bombo', 2, 9)).toHaveAccessibleName(ON);
    await expect(page.getByRole('img', { name: 'Cambios sin guardar' })).toBeVisible();

    // 3. Deshacer y rehacer: el último trazo (el último golpe del bombo) va y vuelve.
    await page.keyboard.press('Control+z');
    await expect(step(page, 'Bombo', 2, 9)).toHaveAccessibleName(OFF);
    await expect(step(page, 'Bombo', 2, 1)).toHaveAccessibleName(ON);
    await expect(step(page, 'Melodía', 1, 1)).toHaveAccessibleName(ON);
    await page.getByRole('button', { name: 'Rehacer' }).click();
    await expect(step(page, 'Bombo', 2, 9)).toHaveAccessibleName(ON);

    // 4. El patrón nuevo suena, con su tempo.
    await play(page).click();
    expect(await listen(page, 1500), 'el loop nuevo suena').toBeGreaterThan(SOUND);
    await stop(page).click();

    // 5. Guardar: el navegador baja un archivo con el nombre de la canción.
    const title = page.getByRole('textbox', { name: 'Nombre de la canción' });
    await title.fill('Prueba loop');
    await title.press('Enter');
    const saved = await download(page, () => menuItem(page, 'Guardar'));
    expect(fileName(saved.file)).toBe('Prueba loop.pulso8');
    const savedSong = JSON.parse(saved.bytes.toString('utf8'));
    expect(savedSong.title).toBe('Prueba loop');
    expect(savedSong.bpm).toBe(120);
    await expect(page.getByRole('img', { name: 'Cambios sin guardar' })).toBeHidden();

    // 6. Reabrir: se empieza otra canción y se abre el archivo guardado.
    await menuItem(page, 'Nueva');
    await expect(title).toHaveValue('Sin título');
    await expect(page.getByRole('spinbutton', { name: 'Compases' })).toHaveValue('1');
    await expect(step(page, 'Melodía', 1, 1)).toHaveAccessibleName(OFF);
    await chooseFile(page, () => menuItem(page, 'Abrir…'), {
      name: fileName(saved.file),
      mimeType: 'application/json',
      buffer: saved.bytes,
    });
    await expect(title).toHaveValue('Prueba loop');
    await expect(page.getByRole('tab', { name: 'Bosque' })).toBeVisible();
    await page.getByRole('tab', { name: 'Patrón 1' }).click();
    await expect(page.getByRole('spinbutton', { name: 'Compases' })).toHaveValue('2');
    await expect(page.getByRole('spinbutton', { name: 'Tempo' })).toHaveValue('120');
    await expect(step(page, 'Melodía', 2, 9)).toHaveAccessibleName(ON);
    await expect(step(page, 'Bombo', 2, 9)).toHaveAccessibleName(ON);
    await expect(page.getByRole('img', { name: 'Cambios sin guardar' })).toBeHidden();

    // 7. Exportar: dos compases a 120 son 4 s exactos.
    await page.getByRole('button', { name: 'Exportar' }).click();
    await expect(page.getByRole('dialog', { name: 'Exportar el loop en WAV' })).toContainText('«Patrón 1» · 2 compases · 4,0 s');
    await page.getByRole('button', { name: 'Cancelar' }).click();
    const wav = await exportWav(page);
    expect(fileName(wav.file)).toBe('Prueba loop - Patrón 1.wav');
    const info44 = parseWav(wav.bytes);
    expect(info44.channels).toBe(2);
    expect(info44.sampleRate).toBe(44_100);
    expect(info44.frames).toBe(loopFrames(2, 4, 120, 44_100));
    expect(info44.frames).toBe(176_400);
    expect(info44.loop).toEqual({ count: 1, start: 0, end: info44.frames - 1, playCount: 0 });
    expect(info44.peak, 'el WAV no está mudo').toBeGreaterThan(0.1);
    expect(info44.peak, 'ni recorta').toBeLessThanOrEqual(1);
    expect(info44.rms).toBeGreaterThan(0.01);
    expect(info44.seamStep, 'el final enlaza con el principio').toBeLessThanOrEqual(info44.maxStep);
    await expect(page.getByText('Se guardó «Prueba loop - Patrón 1.wav».')).toBeVisible();
    info.annotations.push({ type: 'audio', description: `${browserName}: pico ${info44.peak.toFixed(2)}, rms ${info44.rms.toFixed(3)}` });
  });

  test('exportar a 48 kHz da la misma duración en otra frecuencia', async ({ page }) => {
    await openApp(page);
    // «Bosque»: cuatro compases a 140 = 6,857… s, que a 48 kHz no es un número entero de muestras.
    const wav = await exportWav(page, '48 kHz');
    expect(fileName(wav.file)).toBe('Bosque - Bosque.wav');
    const info = parseWav(wav.bytes);
    expect(info.sampleRate).toBe(48_000);
    expect(info.frames).toBe(loopFrames(4, 4, 140, 48_000));
    expect(info.loop).toEqual({ count: 1, start: 0, end: info.frames - 1, playCount: 0 });
    expect(info.peak).toBeGreaterThan(0.1);
    expect(info.peak).toBeLessThanOrEqual(1);
  });

  test('una edición hecha mientras suena se conserva, y llega al motor', async ({ page }) => {
    await openApp(page);
    await page.getByRole('button', { name: 'Añadir patrón' }).click();
    await expect(page.getByRole('tab', { name: 'Patrón 1' })).toHaveAttribute('aria-selected', 'true');

    await play(page).click();
    await expect(stop(page)).toBeVisible();
    // Un patrón vacío no suena: la sonda lo prueba.
    expect(await listen(page, 1000), 'el patrón vacío está en silencio').toBeLessThan(0.001);

    await toggleSteps(page, 'Melodía', [[1, 1], [1, 5], [1, 9], [1, 13]]);
    await expect(step(page, 'Melodía', 1, 9)).toHaveAccessibleName(ON);
    // Las notas están en el primer compás: se escucha una vuelta entera (6,9 s) para que el cabezal pase por él.
    expect(await listen(page, 7500), 'la nota puesta con el patrón sonando se oye').toBeGreaterThan(SOUND);
    await expect(stop(page), 'seguía sonando').toBeVisible();

    await stop(page).click();
    await expect(step(page, 'Melodía', 1, 9)).toHaveAccessibleName(ON);
    await page.getByRole('tab', { name: 'Bosque' }).click();
    await page.getByRole('tab', { name: 'Patrón 1' }).click();
    await expect(step(page, 'Melodía', 1, 13)).toHaveAccessibleName(ON);
  });

  test('deshacer y rehacer tras arrastrar una nota en el piano roll', async ({ page }) => {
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
    const before = await note.getAttribute('aria-label');
    const at = (await note.boundingBox())!;

    // Se arrastra a otro paso y otra altura.
    const grab = { x: at.x + at.width / 3, y: at.y + at.height / 2 };
    await page.mouse.move(grab.x, grab.y);
    await page.mouse.down();
    await page.mouse.move(grab.x + 60, grab.y - 40, { steps: 12 });
    await page.mouse.up();
    const moved = await note.getAttribute('aria-label');
    expect(moved, 'la nota cambió de sitio').not.toBe(before);
    await expect(note).toHaveCount(1);

    // Todo el arrastre es un solo paso de deshacer.
    await page.keyboard.press('Control+z');
    await expect(note).toHaveAttribute('aria-label', before!);
    await page.keyboard.press('Control+Shift+z');
    await expect(note).toHaveAttribute('aria-label', moved!);
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Control+z');
    await expect(note, 'otro deshacer quita la nota puesta').toHaveCount(0);
  });

  test('un archivo dañado muestra el aviso y no cambia nada', async ({ page }) => {
    await openApp(page);
    const title = page.getByRole('textbox', { name: 'Nombre de la canción' });
    await step(page, 'Caja de ruido', 1, 1).click();
    await expect(step(page, 'Caja de ruido', 1, 1)).toHaveAccessibleName(ON);

    await chooseFile(page, () => menuItem(page, 'Abrir…'), {
      name: 'roto.pulso8',
      mimeType: 'application/json',
      buffer: Buffer.from('{"title":"Roto","bpm":'),
    });
    await expect(page.getByRole('status').getByText('«roto.pulso8» está dañado y no se pudo abrir. Tu canción sigue como estaba.')).toBeVisible();
    await expect(title).toHaveValue('Bosque');
    await expect(step(page, 'Caja de ruido', 1, 1)).toHaveAccessibleName(ON);
    await expect(page.getByRole('img', { name: 'Cambios sin guardar' })).toBeVisible();
    // Ni siquiera preguntó por los cambios: no hay nada que reemplazar.
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await page.getByRole('button', { name: 'Entendido' }).click();
    await expect(page.getByText('está dañado')).toBeHidden();
  });

  test('recargar la página recupera la canción autoguardada', async ({ page }) => {
    // «Cambios sin guardar» hace que el navegador pregunte al salir: se acepta.
    page.on('dialog', (dialog) => void dialog.accept());
    await openApp(page);
    const title = page.getByRole('textbox', { name: 'Nombre de la canción' });
    await title.fill('Sobrevive');
    await title.press('Enter');
    await step(page, 'Caja de ruido', 1, 1).click();
    // El autoguardado escribe medio segundo después del cambio: se espera a que el valor esté guardado.
    await expect.poll(() => storedAutosave(page), { timeout: 10_000 }).toContain('Sobrevive');
    await page.reload();
    await expect(title).toHaveValue('Sobrevive');
    await expect(step(page, 'Caja de ruido', 1, 1)).toHaveAccessibleName(ON);
    // Seguía con cambios sin guardar en un archivo.
    await expect(page.getByRole('img', { name: 'Cambios sin guardar' })).toBeVisible();
  });

  test('recargar nada más editar (antes del autoguardado) no pierde el cambio', async ({ page }) => {
    page.on('dialog', (dialog) => void dialog.accept());
    await openApp(page);
    const title = page.getByRole('textbox', { name: 'Nombre de la canción' });
    await title.fill('Recién editada');
    await title.press('Enter');
    await expect(page.getByRole('img', { name: 'Cambios sin guardar' })).toBeVisible();
    await page.reload();
    await expect(title).toHaveValue('Recién editada');
  });

  test('recargar con el título a medio escribir (sin Intro ni salir del campo) no lo pierde', async ({ page }) => {
    page.on('dialog', (dialog) => void dialog.accept());
    await openApp(page);
    const title = page.getByRole('textbox', { name: 'Nombre de la canción' });
    await title.click();
    await title.fill('A medias');
    await expect(title).toBeFocused();
    await page.reload();
    await expect(title).toHaveValue('A medias');
  });
});
