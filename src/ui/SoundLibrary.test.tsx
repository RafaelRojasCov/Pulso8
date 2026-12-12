// @vitest-environment happy-dom
import { MotionGlobalConfig } from 'motion/react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { es } from '../i18n/es';
import { PRESET_MIME } from '../song/applyPreset';
import { createSong } from '../song/factory';
import { examplePackText } from '../song/fixtures/examplePack';
import { BUILT_IN_PRESETS, findPreset } from '../song/presets';
import { useStudio } from '../song/store';
import { useFileUi } from './fileUi';
import { packLibrary, userSounds } from './packActions';
import { attachShortcuts } from './useShortcuts';

const sound = vi.hoisted(() => ({ preview: vi.fn(), previewOff: vi.fn() }));
vi.mock('../audio/playback', () => ({ playback: sound }));

MotionGlobalConfig.skipAnimations = true;
const { SoundLibrary } = await import('./SoundLibrary');

const studio = () => useStudio.getState();
const item = (name: string) => screen.getByRole('button', { name });
const preset = (name: string) => BUILT_IN_PRESETS.find((p) => p.instrument.name === name)!;

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  studio().replaceSong(createSong());
  render(<SoundLibrary />);
});
afterEach(async () => {
  cleanup();
  vi.useRealTimers();
  for (const pack of packLibrary.store.getState().packs) await packLibrary.uninstall(pack.id);
  useFileUi.setState({ message: null });
});

test('muestra las categorías y todos los presets', () => {
  for (const name of Object.values(es.sounds.categories)) {
    expect(screen.getByRole('heading', { name })).toBeTruthy();
  }
  for (const p of BUILT_IN_PRESETS) expect(item(p.instrument.name)).toBeTruthy();
  expect(screen.getByRole('complementary', { name: es.sounds.title })).toBeTruthy();
});

test('un clic escucha unos 400 ms en la pista seleccionada y se apaga solo', () => {
  const heroe = preset('Héroe');
  fireEvent.pointerDown(item('Héroe'));
  fireEvent.pointerUp(item('Héroe'));
  expect(sound.preview).toHaveBeenCalledWith(studio().song.tracks[0]!.id, heroe.pitch, {
    instrument: heroe.instrument,
  });
  expect(sound.previewOff).not.toHaveBeenCalled();
  act(() => void vi.advanceTimersByTime(399));
  expect(sound.previewOff).not.toHaveBeenCalled();
  act(() => void vi.advanceTimersByTime(2));
  expect(sound.previewOff).toHaveBeenCalledTimes(1);
});

test('si se mantiene pulsado suena mientras tanto y se apaga al soltar', () => {
  fireEvent.pointerDown(item('Héroe'));
  act(() => void vi.advanceTimersByTime(1500));
  expect(sound.previewOff).not.toHaveBeenCalled();
  fireEvent.pointerUp(item('Héroe'));
  expect(sound.previewOff).toHaveBeenCalledTimes(1);
  act(() => void vi.advanceTimersByTime(1000));
  expect(sound.previewOff).toHaveBeenCalledTimes(1);
});

test('escucha en la pista seleccionada si el tipo cuadra, si no en la primera de su tipo', () => {
  const { tracks } = studio().song;
  act(() => studio().selectTrack(tracks[1]!.id));
  fireEvent.pointerDown(item('Flauta'));
  expect(sound.preview.mock.calls.at(-1)![0]).toBe(tracks[1]!.id);
  fireEvent.pointerDown(item('Bajo redondo'));
  expect(sound.preview.mock.calls.at(-1)![0]).toBe(tracks[2]!.id);
  fireEvent.pointerDown(item('Tom'));
  expect(sound.preview.mock.calls.at(-1)![0]).toBe(tracks[4]!.id);
  expect(sound.preview.mock.calls.at(-1)![1]).toBe(preset('Tom').pitch);
});

test('un clic sin puntero (lector de pantalla) también escucha', () => {
  fireEvent.click(item('Moneda'));
  expect(sound.preview).toHaveBeenCalledTimes(1);
});

test('Espacio escucha mientras se mantiene y no reproduce la canción', () => {
  const toggle = vi.fn();
  const detach = attachShortcuts(window, {
    toggle,
    stop: vi.fn(),
    undo: vi.fn(),
    redo: vi.fn(),
    save: vi.fn(),
    saveAs: vi.fn(),
    open: vi.fn(),
    selectedTrack: () => studio().song.tracks[0]!,
    preview: vi.fn(),
    previewOff: vi.fn(),
  });
  const button = item('Héroe');
  button.focus();
  expect(fireEvent.keyDown(button, { code: 'Space', key: ' ' })).toBe(false);
  expect(sound.preview).toHaveBeenCalledTimes(1);
  fireEvent.keyDown(button, { code: 'Space', key: ' ', repeat: true });
  expect(sound.preview).toHaveBeenCalledTimes(1);
  act(() => void vi.advanceTimersByTime(1000));
  expect(sound.previewOff).not.toHaveBeenCalled();
  fireEvent.keyUp(button, { code: 'Space', key: ' ' });
  expect(sound.previewOff).toHaveBeenCalledTimes(1);
  expect(toggle).not.toHaveBeenCalled();
  detach();
});

test('doble clic, Enter y «Usar» aplican el sonido a la pista', () => {
  const name = () => studio().song.tracks[0]!.instrument!.name;
  fireEvent.doubleClick(item('Flauta'));
  expect(name()).toBe('Flauta');
  fireEvent.keyDown(item('Campana'), { key: 'Enter' });
  expect(name()).toBe('Campana');
  fireEvent.click(within(screen.getByTestId('preset-Trompeta')).getByRole('button', { name: /^Usar/ }));
  expect(name()).toBe('Trompeta');
});

test('un sonido de otro tipo no se aplica, avisa y sigue sonando al escucharlo', () => {
  fireEvent.doubleClick(item('Bajo redondo'));
  expect(studio().song.tracks[0]!.instrument!.name).toBe('Héroe');
  expect(screen.getByTestId('sounds-message').textContent).toContain('Bajo redondo');
  expect(studio().canUndo).toBe(false);
});

test('los que no sirven para la pista se atenúan y dicen para cuál son', () => {
  expect(item('Bajo redondo').getAttribute('data-fits')).toBe('false');
  expect(item('Flauta').getAttribute('data-fits')).toBe('true');
  expect(item('Bajo redondo').getAttribute('aria-description') ?? '').toContain('Bajo');
  expect(item('Hi-hat').getAttribute('aria-description') ?? '').toContain('Ruido');
  expect(item('Moneda').getAttribute('aria-description') ?? '').toBe('');
  act(() => studio().selectTrack(studio().song.tracks[2]!.id));
  expect(item('Bajo redondo').getAttribute('data-fits')).toBe('true');
  expect(item('Flauta').getAttribute('data-fits')).toBe('false');
});

test('marca el sonido en uso en la pista y en el golpe seleccionados', async () => {
  expect(item('Héroe').getAttribute('aria-current')).toBe('true');
  expect(item('Flauta').getAttribute('aria-current')).toBeNull();
  act(() => {
    studio().selectTrack(studio().song.tracks[3]!.id);
    studio().selectHit(1);
  });
  expect(item('Hi-hat').getAttribute('aria-current')).toBe('true');
  expect(item('Caja de ruido').getAttribute('aria-current')).toBeNull();
  expect(item('Héroe').getAttribute('aria-current')).toBeNull();
});

test('«Solo en este patrón» solo en pistas melódicas y crea un override', () => {
  const toggle = screen.getByRole('switch', { name: es.sounds.onlyPattern });
  expect(toggle.getAttribute('aria-checked')).toBe('false');
  fireEvent.click(toggle);
  expect(toggle.getAttribute('aria-checked')).toBe('true');
  fireEvent.doubleClick(item('Flauta'));
  const lead = studio().song.tracks[0]!;
  expect(lead.instrument!.name).toBe('Héroe');
  expect(studio().song.patterns[0]!.overrides[lead.id]!.name).toBe('Flauta');
  expect(item('Flauta').getAttribute('aria-current')).toBe('true');
  expect(item('Héroe').getAttribute('aria-current')).toBeNull();
  act(() => studio().selectTrack(studio().song.tracks[3]!.id));
  expect(screen.queryByRole('switch')).toBeNull();
});

test('en batería aplica al golpe seleccionado', () => {
  act(() => {
    studio().selectTrack(studio().song.tracks[3]!.id);
    studio().selectHit(1);
  });
  fireEvent.doubleClick(item('Platillo'));
  expect(studio().song.tracks[3]!.kit!.map((h) => h.name)).toEqual(['Caja de ruido', 'Platillo']);
});

test('las flechas, Inicio y Fin mueven el foco; solo uno está en el orden de tabulación', () => {
  const buttons = BUILT_IN_PRESETS.map((p) => item(p.instrument.name));
  expect(buttons.filter((b) => b.tabIndex === 0)).toHaveLength(1);
  buttons[0]!.focus();
  fireEvent.keyDown(buttons[0]!, { key: 'ArrowDown' });
  expect(document.activeElement).toBe(buttons[1]);
  fireEvent.keyDown(buttons[1]!, { key: 'ArrowUp' });
  expect(document.activeElement).toBe(buttons[0]);
  fireEvent.keyDown(buttons[0]!, { key: 'End' });
  expect(document.activeElement).toBe(buttons.at(-1));
  fireEvent.keyDown(buttons.at(-1)!, { key: 'ArrowDown' });
  expect(document.activeElement).toBe(buttons.at(-1));
  fireEvent.keyDown(buttons.at(-1)!, { key: 'Home' });
  expect(document.activeElement).toBe(buttons[0]);
});

test('se arrastra con el tipo de preset y deja de sonar', () => {
  const button = item('Flauta');
  expect(button.getAttribute('draggable')).toBe('true');
  const data = new Map<string, string>();
  fireEvent.pointerDown(button);
  fireEvent.dragStart(button, {
    dataTransfer: { setData: (k: string, v: string) => data.set(k, v), effectAllowed: '' },
  });
  expect(findPreset(data.get(PRESET_MIME)!)!.instrument.name).toBe('Flauta');
  expect(sound.previewOff).toHaveBeenCalled();
});

test('al pulsar otro sonido, el foco que sale del anterior no corta el que suena', () => {
  const a = item('Flauta');
  const b = item('Héroe');
  a.focus();
  fireEvent.pointerDown(b);
  b.focus();
  act(() => void vi.advanceTimersByTime(1500));
  expect(sound.previewOff).not.toHaveBeenCalled();
  fireEvent.pointerUp(b);
  expect(sound.previewOff).toHaveBeenCalledTimes(1);
});

test('si el dueño pierde el foco mientras suena, se apaga', () => {
  const a = item('Flauta');
  a.focus();
  fireEvent.keyDown(a, { code: 'Space', key: ' ' });
  item('Héroe').focus();
  act(() => void vi.advanceTimersByTime(401));
  expect(sound.previewOff).toHaveBeenCalledTimes(1);
});

test('la batería se reparte en apartados con título, y cada sonido está en su apartado', () => {
  for (const [key, title] of Object.entries(es.sounds.groups)) {
    const list = screen.getByRole('list', { name: title });
    const expected = BUILT_IN_PRESETS.filter((p) => p.group === key).map((p) => p.instrument.name);
    expect(expected.length, key).toBeGreaterThan(0);
    expect(within(list).getAllByRole('button', { name: (n) => expected.includes(n) }).length, key).toBe(expected.length);
  }
  expect(within(screen.getByRole('list', { name: es.sounds.groups.toms! })).getByRole('button', { name: 'Timbal' })).toBeTruthy();
});

test('un golpe nuevo de ruido se pone en el golpe elegido de la pista de ruido', () => {
  const noise = studio().song.tracks[3]!;
  act(() => studio().selectTrack(noise.id));
  fireEvent.doubleClick(item('Crash'));
  expect(studio().song.tracks[3]!.kit![0]!).toMatchObject({ name: 'Crash', pitch: preset('Crash').pitch });
  expect(studio().song.tracks[3]!.kit![0]!.instrument.volume).toEqual(preset('Crash').instrument.volume);
  // Los de samples no caben en el ruido.
  fireEvent.doubleClick(item('Cencerro'));
  expect(studio().song.tracks[3]!.kit![0]!.name).toBe('Crash');
});

test('un golpe nuevo de samples se escucha en la pista de samples', () => {
  fireEvent.pointerDown(item('Cencerro'));
  expect(sound.preview.mock.calls.at(-1)![0]).toBe(studio().song.tracks[4]!.id);
  expect(sound.preview.mock.calls.at(-1)![1]).toBe(preset('Cencerro').pitch);
});

describe('paquetes de sonidos', () => {
  const install = () => act(async () => void (await packLibrary.install(examplePackText(), 'sonidos-extra.pulso8pack')));

  test('sus sonidos salen en su categoría y apartado, con la marca del paquete', async () => {
    vi.useRealTimers();
    expect(screen.queryByRole('button', { name: 'Bongó' })).toBeNull();
    await install();
    const bongo = item('Bongó');
    expect(bongo.getAttribute('aria-description')).toContain(es.sounds.fromPack('Sonidos extra'));
    expect(bongo.querySelector('[data-pack="sonidos-extra"]')).not.toBeNull();
    // Los incorporados no llevan marca.
    expect(item('Bombo').querySelector('[data-pack]')).toBeNull();
    expect(item('Héroe').getAttribute('aria-description')).toBeNull();
    // Uno del paquete que cabe en la pista elegida solo lleva la marca.
    expect(item('Campanilla').getAttribute('aria-description')).toBe(es.sounds.fromPack('Sonidos extra'));
    const percussion = screen.getByRole('list', { name: es.sounds.groups.percusion! });
    expect(within(percussion).getByRole('button', { name: 'Bongó' })).toBeTruthy();
    const effects = screen.getByRole('region', { name: es.sounds.categories.efectos });
    expect(within(effects).getByRole('button', { name: 'Vida extra' })).toBeTruthy();
    // Detrás de los incorporados: el último de los efectos es el del paquete.
    expect(within(effects).getAllByRole('button', { name: (n) => !n.startsWith('Usar') && !n.startsWith('Más acciones') }).at(-1)!.textContent).toBe('Vida extra');
  });

  test('se escuchan con su sample, se ponen con doble clic y se arrastran igual que los incorporados', async () => {
    vi.useRealTimers();
    await install();
    const bongo = findPreset('pack:sonidos-extra/bongo')!;
    fireEvent.pointerDown(item('Bongó'));
    expect(sound.preview).toHaveBeenLastCalledWith(studio().song.tracks[4]!.id, 15, {
      instrument: bongo.instrument,
      samples: bongo.samples,
    });
    fireEvent.pointerUp(item('Bongó'));

    act(() => studio().selectTrack(studio().song.tracks[4]!.id));
    fireEvent.doubleClick(item('Bongó'));
    expect(studio().song.tracks[4]!.kit![0]!.name).toBe('Bongó');
    expect(studio().song.samples).toEqual(bongo.samples);
    expect(item('Bongó').getAttribute('aria-current')).toBe('true');

    const data = new Map<string, string>();
    fireEvent.dragStart(item('Campanilla'), {
      dataTransfer: { setData: (k: string, v: string) => data.set(k, v), effectAllowed: '' },
    });
    expect(data.get(PRESET_MIME)).toBe('pack:sonidos-extra/campanilla');
  });

  test('al desinstalar, sus sonidos salen de la biblioteca y la canción no cambia', async () => {
    vi.useRealTimers();
    await install();
    act(() => studio().selectTrack(studio().song.tracks[4]!.id));
    fireEvent.doubleClick(item('Bongó'));
    const song = studio().song;
    await act(async () => void (await packLibrary.uninstall('sonidos-extra')));
    expect(screen.queryByRole('button', { name: 'Bongó' })).toBeNull();
    expect(studio().song).toBe(song);
  });

  test('arrastrar un .pulso8pack sobre la biblioteca lo instala', async () => {
    vi.useRealTimers();
    const library = screen.getByRole('complementary', { name: es.sounds.title });
    const file = new File([examplePackText()], 'sonidos-extra.pulso8pack', { type: 'application/json' });
    const dataTransfer = { types: ['Files'], files: [file], dropEffect: 'none' };
    fireEvent.dragOver(library, { dataTransfer });
    expect(screen.getByText(es.packs.dropHere)).toBeTruthy();
    await act(async () => {
      fireEvent.drop(library, { dataTransfer });
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(screen.queryByText(es.packs.dropHere)).toBeNull();
    expect(item('Bongó')).toBeTruthy();
    expect(useFileUi.getState().message).toContain(es.packs.installed('Sonidos extra', '1.0', '6 sonidos'));
  });

  test('soltar otro archivo, aunque sea fuera de la biblioteca, no instala nada y dice por qué', async () => {
    vi.useRealTimers();
    const file = new File(['{}'], 'foto.png');
    await act(async () => {
      fireEvent.drop(document.body, { dataTransfer: { types: ['Files'], files: [file] } });
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(useFileUi.getState().message).toBe(es.packs.notAPackFile('foto.png'));
    expect(packLibrary.store.getState().packs).toEqual([]);
  });

  test('un paquete inválido soltado no se instala y el aviso dice por qué', async () => {
    vi.useRealTimers();
    const library = screen.getByRole('complementary', { name: es.sounds.title });
    const file = new File(['{"format":"pulso8pack","formatVersion":1}'], 'malo.pulso8pack');
    await act(async () => {
      fireEvent.drop(library, { dataTransfer: { types: ['Files'], files: [file] } });
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(useFileUi.getState().message).toBe(
      es.packs.invalid('malo.pulso8pack', es.packs.errors.inPack(es.packs.errors.missing('id'))),
    );
  });

  test('la biblioteca tiene el botón para instalar y el de los paquetes', () => {
    expect(screen.getByRole('button', { name: es.packs.install })).toBeTruthy();
    expect(screen.getByRole('button', { name: es.packs.manage })).toBeTruthy();
  });
});

describe('Mis sonidos y el creador', () => {
  const lib = es.creator.library;
  const menuItems = () => screen.getAllByRole('menuitem').map((m) => m.textContent);

  afterEach(async () => {
    const { useCreator } = await import('./creator/openCreator');
    useCreator.setState({ source: null });
    for (const s of userSounds.store.getState().sounds) await userSounds.remove(s.id);
  });

  test('«Nuevo sonido» abre el creador', async () => {
    const { useCreator } = await import('./creator/openCreator');
    fireEvent.click(screen.getByRole('button', { name: lib.newSound }));
    expect(useCreator.getState().source).toEqual({ kind: 'new' });
  });

  test('un sonido de Pulso8 solo ofrece editar una copia, también con el clic derecho', async () => {
    const { useCreator } = await import('./creator/openCreator');
    fireEvent.click(screen.getByRole('button', { name: lib.more('Héroe') }));
    expect(screen.getByRole('menu', { name: lib.more('Héroe') })).toBeTruthy();
    expect(menuItems()).toEqual([lib.editCopy]);
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(item('Héroe'));

    fireEvent.contextMenu(item('Héroe'), { clientX: 30, clientY: 40 });
    fireEvent.click(screen.getByRole('menuitem', { name: lib.editCopy }));
    expect(useCreator.getState().source).toEqual({ kind: 'copy', presetId: 'preset-heroe' });
  });

  test('los de Mis sonidos llevan su marca y se editan o se borran, con confirmación', async () => {
    vi.useRealTimers();
    const { useCreator } = await import('./creator/openCreator');
    const base = preset('Bajo redondo');
    await act(async () => {
      const added = await userSounds.add({ category: 'bajos', instrument: { ...base.instrument, name: 'Mi bajo' }, pitch: 36 });
      expect(added.ok).toBe(true);
    });
    const mine = item('Mi bajo');
    expect(mine.getAttribute('aria-description')).toContain(lib.fromOwn);
    expect(mine.querySelector('[data-own]')).not.toBeNull();
    expect(mine.querySelector('[data-pack]')).toBeNull();

    fireEvent.contextMenu(mine, { clientX: 30, clientY: 40 });
    expect(menuItems()).toEqual([lib.edit, lib.editCopy, lib.remove]);
    fireEvent.click(screen.getByRole('menuitem', { name: lib.edit }));
    expect(useCreator.getState().source).toEqual({ kind: 'edit', id: 'mi-bajo' });

    fireEvent.contextMenu(item('Mi bajo'), { clientX: 30, clientY: 40 });
    fireEvent.click(screen.getByRole('menuitem', { name: lib.remove }));
    const confirm = screen.getByRole('alertdialog', { name: lib.confirmTitle });
    expect(confirm.textContent).toContain(lib.confirmRemove('Mi bajo'));
    // Cancelar no borra nada.
    fireEvent.click(within(confirm).getByRole('button', { name: lib.cancel }));
    expect(userSounds.store.getState().sounds).toHaveLength(1);

    fireEvent.contextMenu(item('Mi bajo'), { clientX: 30, clientY: 40 });
    fireEvent.click(screen.getByRole('menuitem', { name: lib.remove }));
    await act(async () => void fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: lib.confirm })));
    expect(userSounds.store.getState().sounds).toEqual([]);
    expect(screen.queryByRole('button', { name: 'Mi bajo' })).toBeNull();
    expect(useFileUi.getState().message).toBe(lib.removed('Mi bajo'));
  });
});
