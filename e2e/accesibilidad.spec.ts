import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, type TestInfo } from '@playwright/test';
import { chooseFile, download, listen, loopFrames, openApp, parseWav, test } from './support';

/** Accesibilidad con un navegador de verdad: teclado, axe (incluye contraste AA), foco visible y movimiento reducido. */

const IMPACTS = ['serious', 'critical'];

/** Nombre accesible aproximado de lo que tiene el foco. */
const focusedName = (page: Page) =>
  page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el || el === document.body) return '';
    const labelled = el.getAttribute('aria-labelledby');
    return (
      el.getAttribute('aria-label') ||
      (labelled ? document.getElementById(labelled)?.textContent : '') ||
      el.textContent?.trim() ||
      ''
    );
  });

/**
 * La tecla que recorre los controles. En Safari y WebKit el Tab sencillo se salta los botones
 * (salvo que el sistema tenga activado el acceso total al teclado); la forma de llegar a todos
 * es Opción + Tab. Chromium los recorre con Tab.
 */
const tabKey = (page: Page) => (page.context().browser()?.browserType().name() === 'webkit' ? 'Alt+Tab' : 'Tab');

/** Tabulador hasta llegar a lo que se busca. Solo teclado. */
async function tabTo(page: Page, wanted: RegExp | string, max = 120): Promise<void> {
  const matches = (name: string) => (typeof wanted === 'string' ? name === wanted : wanted.test(name));
  for (let i = 0; i < max; i++) {
    await page.keyboard.press(tabKey(page));
    if (matches(await focusedName(page))) return;
  }
  throw new Error(`El tabulador no llegó a «${wanted}» en ${max} pulsaciones`);
}

const stepName = (row: string, bar: number, n: number) => new RegExp(`^${row}, compás ${bar}, paso ${n}, `);
const cell = (page: Page, row: string, bar: number, n: number) =>
  page.getByRole('group', { name: `Pasos de ${row}` }).getByRole('button', { name: stepName(row, bar, n) });

/** Ratio de contraste del texto de cada elemento contra el primer fondo opaco que tiene detrás. */
function contrastOf(selectors: string[]): Array<{ selector: string; ratio: number }> {
  type Rgba = [number, number, number, number];
  const parse = (css: string): Rgba => {
    const m = css.match(/rgba?\(([^)]+)\)/);
    if (!m) return [0, 0, 0, 0];
    const [r = 0, g = 0, b = 0, a = 1] = m[1]!.split(/[ ,/]+/).filter(Boolean).map(Number);
    return [r, g, b, a];
  };
  const over = (top: Rgba, below: Rgba): Rgba => {
    const a = top[3] + below[3] * (1 - top[3]);
    if (a === 0) return [0, 0, 0, 0];
    const mix = (i: 0 | 1 | 2) => (top[i] * top[3] + below[i] * below[3] * (1 - top[3])) / a;
    return [mix(0), mix(1), mix(2), a];
  };
  const luminance = ([r, g, b]: Rgba) => {
    const lin = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  };
  return selectors.map((selector) => {
    // axe separa con « >> » los iframes y las raíces sombra: aquí no hay, es un solo selector.
    const el = document.querySelector(selector.split(' >> ').at(-1)!) as HTMLElement | null;
    if (!el) return { selector, ratio: 0 };
    let background: Rgba = [0, 0, 0, 0];
    for (let node: HTMLElement | null = el; node && background[3] < 1; node = node.parentElement) {
      background = over(background, parse(getComputedStyle(node).backgroundColor));
    }
    if (background[3] < 1) background = over(background, [255, 255, 255, 1]);
    const style = getComputedStyle(el);
    const opacity = Number(style.opacity);
    const text = over([...parse(style.color).slice(0, 3), parse(style.color)[3]! * opacity] as Rgba, background);
    const [hi, lo] = [luminance(text), luminance(background)].sort((x, y) => y - x) as [number, number];
    return { selector, ratio: (hi + 0.05) / (lo + 0.05) };
  });
}

async function axe(page: Page, info: TestInfo, where: string) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
    .analyze();
  const blocking = results.violations.filter((v) => IMPACTS.includes(v.impact ?? ''));
  const others = results.violations.filter((v) => !IMPACTS.includes(v.impact ?? ''));
  // Lo no bloqueante y lo que axe no pudo decidir (contraste sobre fondos que no calcula) queda a la vista.
  for (const v of others) {
    info.annotations.push({ type: 'axe', description: `${where}: ${v.impact} ${v.id} (${v.nodes.length}) ${v.help}` });
  }
  // Lo que axe no puede decidir (texto tapado a medias por el desplazamiento o por la tecla de al lado)
  // se calcula aquí con los colores que el navegador ha resuelto de verdad.
  const undecided = results.incomplete.find((v) => v.id === 'color-contrast');
  if (undecided) {
    const selectors = undecided.nodes.map((n) => n.target.join(' >> '));
    const ratios = await page.evaluate(contrastOf, selectors);
    info.annotations.push({
      type: 'axe',
      description: `${where}: ${selectors.length} textos sin decidir por axe, calculados a mano (peor ratio ${Math.min(...ratios.map((r) => r.ratio)).toFixed(2)})`,
    });
    expect(
      ratios.filter((r) => r.ratio < 4.5),
      `contraste AA, calculado a mano, de lo que axe no decide en ${where}`,
    ).toEqual([]);
  }
  expect(
    blocking.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.map((n) => n.target.join(' ')) })),
    `axe en ${where}`,
  ).toEqual([]);
  // El contraste AA se exige entero, sin importar la gravedad que le dé axe.
  expect(
    results.violations.filter((v) => v.id === 'color-contrast').map((v) => v.nodes.map((n) => n.html)),
    `contraste AA en ${where}`,
  ).toEqual([]);
}

test.describe('accesibilidad', () => {
  test('el recorrido del loop, solo con el teclado', async ({ page }) => {
    await openApp(page);
    // Ni un clic: el primer Tab también deja el audio listo.
    await tabTo(page, 'Añadir patrón');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('tab', { name: 'Patrón 1' })).toHaveAttribute('aria-selected', 'true');

    // Un compás de melodía y de bombo, con flechas e Intro.
    await tabTo(page, stepName('Melodía', 1, 1));
    for (const step of [1, 5, 9, 13]) {
      while (!(await focusedName(page)).startsWith(`Melodía, compás 1, paso ${step},`)) await page.keyboard.press('ArrowRight');
      await page.keyboard.press('Enter');
    }
    await expect(cell(page, 'Melodía', 1, 9)).toHaveAccessibleName(/, activado(,|$)/);
    await tabTo(page, stepName('Bombo', 1, 1));
    await page.keyboard.press('Enter');
    await expect(cell(page, 'Bombo', 1, 1)).toHaveAccessibleName(/, activado(,|$)/);
    // Un patrón de 4 compases se queda con un solo compás de notas: no importa, es un loop corto.

    // Espacio reproduce y pausa, y Mayús + Espacio para; también con el foco en un paso.
    await page.keyboard.press('Space');
    await expect(page.getByRole('button', { name: 'Pausar' })).toBeVisible();
    expect(await listen(page, 1500), 'suena').toBeGreaterThan(0.02);
    await page.keyboard.press('Space');
    await expect(page.getByRole('button', { name: 'Reanudar' })).toBeVisible();
    await page.keyboard.press('Shift+Space');
    await expect(page.getByRole('button', { name: 'Reproducir' })).toBeVisible();

    // Deshacer con el teclado.
    await page.keyboard.press('Control+z');
    await expect(cell(page, 'Bombo', 1, 1)).toHaveAccessibleName(/, desactivado$/);
    await page.keyboard.press('Control+Shift+z');
    await expect(cell(page, 'Bombo', 1, 1)).toHaveAccessibleName(/, activado(,|$)/);

    // Guardar con Ctrl+S.
    const saved = await download(page, () => page.keyboard.press('Control+s'));
    expect(saved.file.suggestedFilename()).toBe('Bosque.pulso8');

    // El menú Archivo, por teclado: se abre, se recorre y Escape devuelve el foco al botón.
    await tabTo(page, 'Archivo');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menu', { name: 'Archivo' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: /^Nueva/ })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('menuitem', { name: /^Abrir/ })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Archivo' })).toBeFocused();

    // Exportar: Tab hasta el botón, Intro abre, Intro exporta.
    await tabTo(page, 'Exportar');
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Exportar el loop en WAV' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Exportar' })).toBeFocused();
    const wav = await download(page, async () => {
      await page.keyboard.press('Enter');
      const again = dialog.getByRole('button', { name: 'Guardar' });
      void again.waitFor({ timeout: 20_000 }).then(() => page.keyboard.press('Enter')).catch(() => {});
    });
    await expect(dialog).toBeHidden();
    // Al cerrar, el foco vuelve a donde estaba.
    await expect(page.getByRole('button', { name: 'Exportar' })).toBeFocused();
    const info = parseWav(wav.bytes);
    expect(info.frames).toBe(loopFrames(4, 4, 140, 44_100));
    expect(info.peak).toBeGreaterThan(0.1);
  });

  test('abrir un archivo por teclado y Escape cierra el diálogo de exportar', async ({ page }) => {
    await openApp(page);
    await tabTo(page, 'Archivo');
    await page.keyboard.press('Enter');
    await page.keyboard.press('ArrowDown');
    await chooseFile(page, () => page.keyboard.press('Enter'), {
      name: 'x.pulso8',
      mimeType: 'application/json',
      buffer: Buffer.from('no es una canción'),
    });
    await expect(page.getByText('«x.pulso8» está dañado')).toBeVisible();

    await tabTo(page, 'Exportar');
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Exportar el loop en WAV' });
    await expect(dialog).toBeVisible();
    // Mientras está abierto, el foco nunca llega a lo de detrás (al salir del diálogo, un modal nativo
    // lo pasa al navegador y el documento queda sin elemento activo).
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press(tabKey(page));
      expect(await page.evaluate(() => document.activeElement === document.body || !!document.activeElement?.closest('dialog'))).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('button', { name: 'Exportar' })).toBeFocused();
  });

  test('axe: ventana principal, menú abierto y cada diálogo, sin fallos graves ni de contraste', async ({ page }, info) => {
    await openApp(page);
    await axe(page, info, 'la ventana principal');

    // Con una pista de batería plegada y el piano roll con una nota elegida.
    await page.getByRole('button', { name: 'Plegar Ruido' }).click();
    await page.getByRole('button', { name: 'Elegir Bajo' }).click();
    await axe(page, info, 'el piano roll del bajo');
    await page.getByRole('button', { name: 'Elegir Samples' }).click();
    await axe(page, info, 'el piano roll de batería');

    await page.getByRole('button', { name: 'Archivo' }).click();
    await expect(page.getByRole('menu')).toBeVisible();
    await axe(page, info, 'el menú Archivo abierto');
    await page.keyboard.press('Escape');

    // Aviso de archivo dañado.
    await chooseFile(page, async () => {
      await page.getByRole('button', { name: 'Archivo' }).click();
      await page.getByRole('menuitem').filter({ has: page.getByText('Abrir…', { exact: true }) }).click();
    }, { name: 'roto.pulso8', mimeType: 'application/json', buffer: Buffer.from('{') });
    await expect(page.getByText('está dañado')).toBeVisible();
    await axe(page, info, 'el aviso de archivo dañado');
    await page.getByRole('button', { name: 'Entendido' }).click();

    // Diálogo de exportar: antes de empezar.
    await page.getByRole('button', { name: 'Exportar' }).click();
    const dialog = page.getByRole('dialog', { name: 'Exportar el loop en WAV' });
    await expect(dialog).toBeVisible();
    await axe(page, info, 'el diálogo de exportar');
    await page.keyboard.press('Escape');

    // Exportar sin nada que exportar.
    await page.getByRole('button', { name: 'Elegir Melodía' }).click();
    await page.getByRole('button', { name: 'Silenciar Melodía' }).click();
    for (const track of ['Armonía', 'Bajo', 'Ruido', 'Samples']) await page.getByRole('button', { name: `Silenciar ${track}` }).click();
    await page.getByRole('button', { name: 'Exportar' }).click();
    await expect(page.getByText('No hay nada que exportar').first()).toBeVisible();
    await axe(page, info, 'el diálogo de exportar sin nada que exportar');
    await page.keyboard.press('Escape');

    // «¿Guardar los cambios?»: hay cambios y se pide una canción nueva.
    await page.getByRole('button', { name: 'Archivo' }).click();
    await page.getByRole('menuitem').filter({ has: page.getByText('Nueva', { exact: true }) }).click();
    const unsaved = page.getByRole('dialog', { name: /Guardar los cambios/ });
    await expect(unsaved).toBeVisible();
    await axe(page, info, 'el diálogo de cambios sin guardar');
  });

  test('el foco se ve en cada parada del tabulador de la ventana principal', async ({ page }, info) => {
    await openApp(page);
    const seen = new Set<string>();
    const offenders: string[] = [];
    // Cabeceras y controles, hasta dar la vuelta; la cuadrícula tiene una sola parada por fila.
    for (let i = 0; i < 90; i++) {
      await page.keyboard.press(tabKey(page));
      const stop = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        if (!el || el === document.body) return null;
        const style = getComputedStyle(el);
        const outline = style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) >= 2 && style.outlineColor !== 'rgba(0, 0, 0, 0)';
        // El piano roll no dibuja su anillo en sí mismo, sino en una capa hermana que se muestra con el foco.
        const ring = el.nextElementSibling instanceof HTMLElement && el.nextElementSibling.getAttribute('aria-hidden') === 'true'
          ? getComputedStyle(el.nextElementSibling).display !== 'none'
          : false;
        const name = el.getAttribute('aria-label') ?? el.textContent?.trim().slice(0, 40) ?? el.tagName;
        const box = el.getBoundingClientRect();
        return { key: `${el.tagName}|${name}`, name, visibleRing: outline || ring, w: box.width, h: box.height, outline: `${style.outlineStyle} ${style.outlineWidth} ${style.outlineColor}` };
      });
      if (!stop) break;
      if (seen.has(stop.key)) break;
      seen.add(stop.key);
      if (!stop.visibleRing) offenders.push(`${stop.name} (${stop.outline})`);
    }
    info.annotations.push({ type: 'foco', description: `${seen.size} paradas recorridas` });
    expect(seen.size, 'se recorrió la ventana').toBeGreaterThan(25);
    expect(offenders, 'paradas sin anillo de foco visible').toEqual([]);
  });

  test('con «reducir movimiento» no hay animaciones ni transiciones', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openApp(page);
    expect(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(true);

    const panel = page.getByRole('region', { name: 'Panel inferior' });
    const height = () => panel.evaluate((el) => el.getBoundingClientRect().height);
    const open = await height();
    const running = () =>
      page.evaluate(() =>
        document
          .getAnimations()
          .filter((a) => Number(a.effect?.getComputedTiming().duration ?? 0) > 0)
          .map((a) => a.id || ((a.effect as KeyframeEffect | null)?.target as HTMLElement | null)?.tagName || 'animation'),
      );

    // Plegar el panel: el alto cambia de golpe (motion) y ningún efecto queda en curso.
    await page.getByRole('button', { name: 'Ocultar el panel' }).click();
    await expect.poll(height, { timeout: 250 }).toBe(48);
    expect(open).toBeGreaterThan(48);
    expect(await running()).toEqual([]);

    // Un botón no hace transición de color; el aviso tampoco se desvanece.
    const transition = await page.getByRole('button', { name: 'Reproducir' }).evaluate((el) => getComputedStyle(el).transitionDuration);
    expect(transition.split(',').every((d) => parseFloat(d) === 0)).toBe(true);
    await page.getByRole('button', { name: 'Mostrar el panel' }).click();
    await expect.poll(height, { timeout: 250 }).toBe(open);
    expect(await running()).toEqual([]);
  });

  test('sin «reducir movimiento» el panel sí se anima (la prueba anterior no es vacía)', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await openApp(page);
    const panel = page.getByRole('region', { name: 'Panel inferior' });
    await page.getByRole('button', { name: 'Ocultar el panel' }).click();
    // Entre el alto de abierto y el de plegado hay valores intermedios durante unos 180 ms.
    const heights = await panel.evaluate(
      (el) =>
        new Promise<number[]>((resolve) => {
          const seen: number[] = [];
          const t0 = performance.now();
          const tick = () => {
            seen.push(Math.round(el.getBoundingClientRect().height));
            if (performance.now() - t0 < 400) requestAnimationFrame(tick);
            else resolve(seen);
          };
          tick();
        }),
    );
    expect(heights.some((h) => h > 48 && h < Math.max(...heights))).toBe(true);
    expect(heights.at(-1)).toBe(48);
  });
});

test.describe('creador de sonidos', () => {
  test('se maneja con el teclado, pasa axe y guarda en Mis sonidos, en silencio', async ({ page }, info) => {
    await openApp(page);
    // En silencio: con las pistas calladas, la escucha de cada cambio no se oye.
    for (const track of ['Melodía', 'Armonía', 'Bajo', 'Ruido', 'Samples']) {
      await page.getByRole('button', { name: `Silenciar ${track}` }).click();
    }

    await tabTo(page, 'Nuevo sonido');
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Creador de sonidos' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('radio', { name: 'Melodía' })).toBeFocused();
    await expect(dialog.getByText('La pista Melodía está callada')).toBeVisible();
    await axe(page, info, 'el creador de sonidos');

    // Otro tipo con las flechas; el nombre sigue a la plantilla.
    await page.keyboard.press('ArrowRight');
    await expect(dialog.getByRole('radio', { name: 'Armonía' })).toBeFocused();
    await expect(dialog.getByRole('textbox', { name: 'Nombre' })).toHaveValue('Alegre');

    // Una perilla con las flechas.
    await tabTo(page, 'Caída');
    const decay = dialog.getByRole('slider', { name: 'Caída' });
    const before = await decay.getAttribute('aria-valuenow');
    await page.keyboard.press('ArrowUp');
    await expect(decay).not.toHaveAttribute('aria-valuenow', before!);

    // Avanzado, también por teclado, y axe con las secuencias a la vista.
    await tabTo(page, 'Avanzado');
    await page.keyboard.press('Enter');
    await expect(dialog.getByRole('group', { name: 'Volumen' }).getByRole('slider').first()).toBeVisible();
    await axe(page, info, 'el creador con Avanzado abierto');

    // El sample, con su forma de onda.
    await dialog.getByRole('radio', { name: 'Sample' }).click();
    await expect(dialog.getByRole('img', { name: 'Forma de onda del sample' })).toBeVisible();
    await axe(page, info, 'el creador con un sample');
    await dialog.getByRole('radio', { name: 'Armonía' }).click();

    // Un nombre propio y Guardar, con el teclado.
    const name = dialog.getByRole('textbox', { name: 'Nombre' });
    await name.fill('Mi acorde');
    await tabTo(page, 'Guardar en Mis sonidos');
    await page.keyboard.press('Enter');
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('button', { name: 'Nuevo sonido' })).toBeFocused();
    await expect(page.getByTestId('preset-Mi acorde')).toBeVisible();
    expect(await listen(page, 300), 'nada sonó').toBeLessThan(1e-3);
  });
});
