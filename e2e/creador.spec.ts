import AxeBuilder from '@axe-core/playwright';
import { expect, type Locator, type Page } from '@playwright/test';
import { chooseFile, download, listen, openApp, storedAutosave, test } from './support';

/**
 * El creador de sonidos de punta a punta: crear y guardar uno de cada tipo, verlo en la
 * biblioteca, ponerlo en una pista, exportarlo como paquete, instalarlo con otro id y que
 * siga ahí al recargar. Todo en silencio: las pistas están calladas y al final se mide que
 * no salió nada por la salida de audio. El teclado y axe del diálogo están en accesibilidad.spec.ts.
 */

const TRACKS = ['Melodía', 'Armonía', 'Bajo', 'Ruido', 'Samples'];
const library = (page: Page) => page.getByRole('complementary', { name: 'Sonidos' });
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Creador de sonidos' });
const own = (page: Page, name: string) => library(page).getByTestId(`preset-${name}`);

async function muteAll(page: Page): Promise<void> {
  for (const track of TRACKS) await page.getByRole('button', { name: `Silenciar ${track}` }).click();
}

/** Abre el creador, elige el tipo, le pone nombre y lo guarda. Devuelve el diálogo (ya cerrado si salió bien). */
async function create(page: Page, type: string, name: string, extra?: (d: Locator) => Promise<void>): Promise<void> {
  await page.getByRole('button', { name: 'Nuevo sonido' }).click();
  const d = dialog(page);
  await expect(d).toBeVisible();
  await d.getByRole('radio', { name: type }).click();
  await d.getByRole('textbox', { name: 'Nombre' }).fill(name);
  await extra?.(d);
  await d.getByRole('button', { name: 'Guardar en Mis sonidos' }).click();
  await expect(d).toBeHidden();
}

/** Un WAV de 16 bits, mono, a 8 kHz, con un tono: lo bastante pequeño para generarlo aquí. */
function tinyWav(): Buffer {
  const rate = 8000;
  const frames = 1600;
  const data = Buffer.alloc(frames * 2);
  for (let i = 0; i < frames; i++) data.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * i) / rate) * 20000), i * 2);
  const head = Buffer.alloc(44);
  head.write('RIFF', 0);
  head.writeUInt32LE(36 + data.length, 4);
  head.write('WAVEfmt ', 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24);
  head.writeUInt32LE(rate * 2, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write('data', 36);
  head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
}

/** Los nombres de los instrumentos que tiene cada pista (y sus golpes) en el autosave. */
async function instrumentNames(page: Page): Promise<Record<string, string[]>> {
  const song = JSON.parse((await storedAutosave(page)) ?? '{}') as {
    tracks?: Array<{ name: string; instrument?: { name: string } | null; kit?: Array<{ instrument: { name: string } }> }>;
  };
  return Object.fromEntries(
    (song.tracks ?? []).map((t) => [t.name, [t.instrument?.name, ...(t.kit ?? []).map((h) => h.instrument.name)].filter((n): n is string => !!n)]),
  );
}

const SOUNDS = [
  { type: 'Melodía', name: 'Mi melodía', track: 'Melodía' },
  { type: 'Armonía', name: 'Mi armonía', track: 'Armonía' },
  { type: 'Bajo', name: 'Mi bajo', track: 'Bajo' },
  { type: 'Ruido', name: 'Mi ruido', track: 'Ruido' },
  { type: 'Sample', name: 'Mi sample', track: 'Samples' },
];

test.describe('creador de sonidos', () => {
  test('crea uno de cada tipo, lo ve en la biblioteca con su marca y lo pone en su pista, en silencio', async ({ page }) => {
    page.on('dialog', (d) => void d.accept());
    await openApp(page);
    await muteAll(page);

    for (const { type, name } of SOUNDS) {
      await create(page, type, name, type === 'Sample' ? (d) => d.getByRole('radio', { name: 'Sintetizar' }).click() : undefined);
    }

    for (const { name } of SOUNDS) {
      const item = own(page, name);
      await expect(item).toBeVisible();
      // La marca de Mis sonidos: la estrella y la nota que lee el lector de pantalla.
      await expect(item.locator('[data-own]')).toHaveCount(1);
      await expect(item.getByRole('button', { name, exact: true })).toHaveAttribute('aria-description', /De Mis sonidos\./);
    }
    // Un sonido de fábrica no lleva la marca.
    await expect(own(page, 'Alegre').locator('[data-own]')).toHaveCount(0);

    for (const { name, track } of SOUNDS) {
      await page.getByRole('button', { name: `Elegir ${track}` }).click();
      if (track === 'Ruido' || track === 'Samples') {
        await page.getByRole('group', { name: `Pista ${track}` }).getByRole('button', { name: 'Añadir golpe' }).click();
      }
      const item = own(page, name);
      await item.hover();
      await item.getByRole('button', { name: `Usar ${name}` }).click();
      await expect(page.getByTestId('sounds-message')).toContainText(`${name} puesto en`);
    }

    // Cada pista tiene su sonido: está en la canción que se guarda sola.
    await expect
      .poll(async () => {
        const names = await instrumentNames(page);
        return SOUNDS.every(({ name, track }) => names[track]?.includes(name));
      }, { timeout: 10_000 })
      .toBe(true);

    expect(await listen(page, 400), 'nada sonó').toBeLessThan(1e-3);
  });

  test('importa un WAV pequeño como sample y lo guarda', async ({ page }) => {
    await openApp(page);
    await muteAll(page);
    await page.getByRole('button', { name: 'Nuevo sonido' }).click();
    const d = dialog(page);
    await d.getByRole('radio', { name: 'Sample' }).click();
    await d.getByRole('radio', { name: 'Importar audio' }).click();
    await chooseFile(page, () => d.getByRole('button', { name: 'Elegir audio…' }).click(), {
      name: 'tono.wav',
      mimeType: 'audio/wav',
      buffer: tinyWav(),
    });
    await expect(d.getByText('De «tono.wav»')).toBeVisible();
    await d.getByRole('textbox', { name: 'Nombre' }).fill('Mi tono');
    await d.getByRole('button', { name: 'Guardar en Mis sonidos' }).click();
    await expect(d).toBeHidden();
    await expect(own(page, 'Mi tono').locator('[data-own]')).toHaveCount(1);
    expect(await listen(page, 300), 'nada sonó').toBeLessThan(1e-3);
  });

  test('un nombre repetido marca el campo y no cierra el diálogo', async ({ page }) => {
    await openApp(page);
    await muteAll(page);
    await create(page, 'Melodía', 'Repetido');

    await page.getByRole('button', { name: 'Nuevo sonido' }).click();
    const d = dialog(page);
    const name = d.getByRole('textbox', { name: 'Nombre' });
    await name.fill('Repetido');
    await d.getByRole('button', { name: 'Guardar en Mis sonidos' }).click();
    await expect(d).toBeVisible();
    await expect(name).toHaveAttribute('aria-invalid', 'true');
    await expect(name).toHaveAccessibleDescription(/Repetido/);
    // Con otro nombre, guarda.
    await name.fill('No repetido');
    await expect(name).not.toHaveAttribute('aria-invalid', 'true');
    await d.getByRole('button', { name: 'Guardar en Mis sonidos' }).click();
    await expect(d).toBeHidden();
    await expect(own(page, 'No repetido')).toBeVisible();
  });

  test('exporta dos sonidos como paquete, instala el archivo con otro id y siguen al recargar', async ({ page }) => {
    page.on('dialog', (d) => void d.accept());
    await openApp(page);
    await muteAll(page);
    await create(page, 'Melodía', 'Uno de dos');
    await create(page, 'Bajo', 'Dos de dos');
    await create(page, 'Armonía', 'Se queda fuera');

    await library(page).getByRole('button', { name: 'Paquetes de sonidos' }).click();
    const packs = page.getByRole('dialog', { name: 'Paquetes de sonidos' });
    await packs.getByRole('button', { name: 'Exportar paquete…' }).click();
    // El formulario es el mismo diálogo y tiene que seguir teniendo nombre (con axe lo comprueba).
    await expect(page.getByRole('dialog', { name: 'Exportar paquete' })).toBeVisible();
    const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
    expect(axe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious').map((v) => v.id)).toEqual([]);
    const form = page.getByRole('dialog', { name: 'Exportar paquete' });
    await form.getByRole('checkbox', { name: 'Se queda fuera' }).uncheck();
    await form.getByRole('textbox', { name: 'Nombre del paquete' }).fill('Dúo e2e');
    await form.getByRole('textbox', { name: 'Id' }).fill('duo-e2e');
    await form.getByRole('textbox', { name: 'Autor' }).fill('Prueba e2e');
    const { file, bytes } = await download(page, () => form.getByRole('button', { name: 'Guardar paquete…' }).click());
    expect(file.suggestedFilename()).toMatch(/\.pulso8pack$/);
    const pack = JSON.parse(bytes.toString('utf8')) as { id: string; sounds: Array<{ name?: string; instrument?: { name: string } }> };
    expect(pack.id).toBe('duo-e2e');
    expect(pack.sounds).toHaveLength(2);
    await expect(page.getByText(/guardado con 2 sonidos/)).toBeVisible();
    await page.keyboard.press('Escape');

    // El archivo exportado, instalado con otro id (y sin Mis sonidos de por medio, como en otro Pulso8).
    const other = JSON.parse(bytes.toString('utf8')) as { id: string; name: string };
    other.id = 'duo-e2e-otro';
    other.name = 'Dúo instalado';
    await chooseFile(page, () => library(page).getByRole('button', { name: 'Instalar paquete…' }).click(), {
      name: 'duo-e2e-otro.pulso8pack',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(other)),
    });
    await expect(page.getByText(/Paquete «Dúo instalado» 1\.0 instalado: 2 sonidos/)).toBeVisible();
    await page.getByRole('button', { name: 'Entendido' }).click();

    // Los dos aparecen otra vez, ahora del paquete instalado y con su marca.
    for (const name of ['Uno de dos', 'Dos de dos']) {
      const items = library(page).getByRole('button', { name, exact: true });
      await expect(items).toHaveCount(2);
      await expect(library(page).locator(`[data-testid="preset-${name}"] [data-pack="duo-e2e-otro"]`)).toHaveCount(1);
    }
    await expect(library(page).getByRole('button', { name: 'Se queda fuera', exact: true })).toHaveCount(1);
    expect(await listen(page, 300), 'nada sonó').toBeLessThan(1e-3);
  });

  test('Mis sonidos sigue ahí al recargar la página', async ({ page }) => {
    page.on('dialog', (d) => void d.accept());
    await openApp(page);
    await muteAll(page);
    await create(page, 'Ruido', 'Persistente');
    await expect(own(page, 'Persistente').locator('[data-own]')).toHaveCount(1);
    await page.reload();
    await expect(own(page, 'Persistente').locator('[data-own]')).toHaveCount(1);
    await expect(own(page, 'Persistente').getByRole('button', { name: 'Persistente', exact: true })).toHaveAttribute(
      'aria-description',
      /De Mis sonidos\./,
    );
  });
});
