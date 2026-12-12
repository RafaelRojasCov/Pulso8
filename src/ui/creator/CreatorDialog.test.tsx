// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MotionGlobalConfig } from 'motion/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { es } from '../../i18n/es';
import { createSong } from '../../song/factory';
import { BUILT_IN_PRESETS, sameSound } from '../../song/presets';
import { useStudio } from '../../song/store';
import type { Instrument } from '../../song/types';

/** El motor, sin audio: apunta lo que se escucha. */
const sound = vi.hoisted(() => ({
  audition: vi.fn((_instrument: Instrument, _pitch: number, _opts?: unknown): number | null => 0),
  previewOff: vi.fn(),
  playing: false,
  store: { getState: () => ({ playing: sound.playing }) },
}));
vi.mock('../../audio/playback', () => ({
  playback: sound,
  usePlayback: () => ({ playing: sound.playing, paused: false, loop: true, error: null }),
}));
const files = vi.hoisted(() => ({ openBinary: vi.fn() }));
vi.mock('../appSession', () => ({ files }));

MotionGlobalConfig.skipAnimations = true;
const { CreatorDialog } = await import('./CreatorDialog');
const { openCreator, useCreator } = await import('./openCreator');
const { userSounds } = await import('../packActions');
const { useFileUi } = await import('../fileUi');

const t = es.creator;
const studio = () => useStudio.getState();
const dialog = () => screen.getByRole('dialog');
const nameField = () => screen.getByRole('textbox', { name: t.name }) as HTMLInputElement;
const button = (name: string) => within(dialog()).getByRole('button', { name });
const isOpen = () => useCreator.getState().source !== null;
const lastHeard = () => sound.audition.mock.calls.at(-1)?.[0];

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  sound.playing = false;
  studio().replaceSong(createSong());
  render(<CreatorDialog />);
});
afterEach(async () => {
  act(() => useCreator.setState({ source: null }));
  cleanup();
  vi.useRealTimers();
  for (const s of userSounds.store.getState().sounds) await userSounds.remove(s.id);
  useFileUi.setState({ message: null });
});

const open = (source: Parameters<typeof openCreator>[0]) => act(() => openCreator(source));
const save = () => act(async () => void fireEvent.click(button(t.save)));

describe('abrir', () => {
  test('un sonido nuevo empieza con el tipo de la pista elegida y su plantilla', () => {
    act(() => studio().selectTrack(studio().song.tracks[2]!.id));
    open({ kind: 'new' });
    expect((dialog() as HTMLDialogElement).open).toBe(true);
    expect(screen.getByRole('radio', { name: t.types.bajo }).getAttribute('aria-checked')).toBe('true');
    expect(nameField().value).toBe('Bajo suave');
    expect(button('Bajo suave').getAttribute('aria-pressed')).toBe('true');
    // El foco empieza en el tipo.
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: t.types.bajo }));
  });

  test('Editar una copia de un incorporado propone «X (copia)»', () => {
    open({ kind: 'copy', presetId: 'preset-heroe' });
    expect(nameField().value).toBe('Héroe (copia)');
    expect(screen.getByRole('radio', { name: t.types.melodia }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByText(t.custom)).toBeTruthy();
  });

  test('Escape cierra sin guardar nada', () => {
    open({ kind: 'new' });
    fireEvent(dialog(), new Event('cancel', { cancelable: true }));
    expect(isOpen()).toBe(false);
    expect(userSounds.store.getState().sounds).toEqual([]);
  });
});

describe('escuchar', () => {
  test('cambiar de tipo, elegir plantilla y mover una perilla suenan, en el canal del tipo', () => {
    open({ kind: 'new' });
    fireEvent.click(screen.getByRole('radio', { name: t.types.ruido }));
    expect(lastHeard()?.kind).toBe('noise');
    fireEvent.click(button('Tarola'));
    expect(lastHeard()?.kind).toBe('noise');
    const calls = sound.audition.mock.calls.length;
    const before = lastHeard()!.volume.values;
    const attack = screen.getByRole('slider', { name: t.knobLabels.decay });
    fireEvent.keyDown(attack, { key: 'ArrowUp' });
    // Mientras dura el gesto no suena; al acabar, una vez, ya con el cambio.
    expect(sound.audition.mock.calls.length).toBe(calls);
    fireEvent.keyUp(attack, { key: 'ArrowUp' });
    expect(sound.audition.mock.calls.length).toBe(calls + 1);
    expect(lastHeard()!.volume.values).not.toEqual(before);
  });

  test('con la canción sonando no suena y lo dice', () => {
    sound.playing = true;
    open({ kind: 'new' });
    fireEvent.click(button(t.listen));
    expect(sound.audition).not.toHaveBeenCalled();
    expect(within(dialog()).getAllByRole('status').map((s) => s.textContent).join(' ')).toContain(t.busy);
  });

  test('si la pista que lo tocaría está callada, lo avisa', () => {
    act(() => studio().edit((song) => void (song.tracks[0]!.muted = true)));
    open({ kind: 'new' });
    expect(dialog().textContent).toContain(t.silentTrack(studio().song.tracks[0]!.name));
  });
});

describe('guardar', () => {
  test('con un nombre repetido marca el campo de nombre y no cierra', async () => {
    open({ kind: 'new' });
    fireEvent.change(nameField(), { target: { value: 'Bombo' } });
    await save();
    expect(isOpen()).toBe(true);
    expect(nameField().getAttribute('aria-invalid')).toBe('true');
    const error = document.getElementById(nameField().getAttribute('aria-describedby')!);
    expect(error?.textContent).toMatch(/Bombo/);
    expect(document.activeElement).toBe(nameField());
    expect(userSounds.store.getState().sounds).toEqual([]);
    // Al escribir otro, el aviso se va.
    fireEvent.change(nameField(), { target: { value: 'Bombo mío' } });
    expect(nameField().getAttribute('aria-invalid')).toBeNull();
  });

  test('sin nombre no guarda y lo dice en el campo', async () => {
    open({ kind: 'new' });
    fireEvent.change(nameField(), { target: { value: '   ' } });
    await save();
    expect(isOpen()).toBe(true);
    expect(dialog().textContent).toContain(t.nameRequired);
  });

  test('guarda en Mis sonidos, cierra y lo dice', async () => {
    open({ kind: 'new' });
    fireEvent.click(screen.getByRole('radio', { name: t.types.armonia }));
    fireEvent.change(nameField(), { target: { value: 'Mi acorde' } });
    await save();
    expect(isOpen()).toBe(false);
    const [saved] = userSounds.store.getState().sounds;
    expect(saved).toMatchObject({ id: 'mi-acorde', category: 'arpegios' });
    expect(saved!.instrument.kind).toBe('pulse');
    expect(useFileUi.getState().message).toContain(es.userSounds.added('Mi acorde'));
  });

  test('editar uno de Mis sonidos guarda en el mismo y conserva su id', async () => {
    const added = await userSounds.add({
      category: 'bajos',
      instrument: { ...BUILT_IN_PRESETS.find((p) => p.category === 'bajos')!.instrument, name: 'Mi bajo' },
      pitch: 36,
    });
    if (!added.ok) throw new Error(added.error);
    open({ kind: 'edit', id: added.sound.id });
    expect(screen.getByRole('heading', { name: t.titleEdit('Mi bajo') })).toBeTruthy();
    fireEvent.click(button('Bajo corto'));
    fireEvent.change(nameField(), { target: { value: 'Mi bajo corto' } });
    await act(async () => void fireEvent.click(button(t.saveChanges)));
    expect(isOpen()).toBe(false);
    const sounds = userSounds.store.getState().sounds;
    expect(sounds).toHaveLength(1);
    expect(sounds[0]).toMatchObject({ id: added.sound.id });
    expect(sounds[0]!.instrument.name).toBe('Mi bajo corto');
  });

  test('borrar desde el creador pide confirmación', async () => {
    const added = await userSounds.add({ category: 'bajos', instrument: { ...BUILT_IN_PRESETS[0]!.instrument, kind: 'triangle', name: 'Para borrar', timbre: { values: [0], loop: -1, release: -1 } }, pitch: 36 });
    if (!added.ok) throw new Error(added.error);
    open({ kind: 'edit', id: added.sound.id });
    fireEvent.click(button(t.remove));
    expect(dialog().textContent).toContain(t.library.confirmRemove('Para borrar'));
    await act(async () => void fireEvent.click(button(t.library.confirm)));
    expect(isOpen()).toBe(false);
    expect(userSounds.store.getState().sounds).toEqual([]);
  });
});

describe('aplicar a la pista', () => {
  test('pone el sonido en la pista desde la que se abrió y se deshace con un solo deshacer', () => {
    const lead = studio().song.tracks[0]!;
    const before = studio().song;
    open({ kind: 'track', trackId: lead.id });
    fireEvent.click(button('Brillante'));
    fireEvent.keyDown(screen.getByRole('slider', { name: t.knobLabels.sustain }), { key: 'ArrowDown' });
    fireEvent.keyUp(screen.getByRole('slider', { name: t.knobLabels.sustain }), { key: 'ArrowDown' });
    fireEvent.click(button(t.apply));
    expect(isOpen()).toBe(false);
    const applied = studio().song.tracks[0]!.instrument!;
    expect(sameSound(applied, lead.instrument!)).toBe(false);
    // Conserva su nombre y su id: es el mismo sonido, cambiado.
    expect(applied.id).toBe(lead.instrument!.id);
    expect(applied.name).toBe(lead.instrument!.name);
    expect(useFileUi.getState().message).toBe(es.sounds.applied(lead.instrument!.name, lead.name));
    act(() => studio().undo());
    expect(studio().song).toBe(before);
  });

  test('en batería, vuelve al golpe elegido con su altura y su sample', () => {
    const drums = studio().song.tracks[4]!;
    act(() => {
      studio().selectTrack(drums.id);
      studio().selectHit(0);
    });
    open({ kind: 'track', trackId: drums.id });
    expect(screen.getByRole('radio', { name: t.types.sample }).getAttribute('aria-checked')).toBe('true');
    // Otro golpe sintetizado y otra velocidad.
    fireEvent.click(screen.getByRole('radio', { name: t.sample.synth }));
    fireEvent.click(screen.getByRole('radio', { name: t.sample.models.caja }));
    const speed = screen.getByRole('slider', { name: t.pitch.dpcm });
    fireEvent.keyDown(speed, { key: 'ArrowDown' });
    fireEvent.keyUp(speed, { key: 'ArrowDown' });
    fireEvent.click(button(t.apply));
    const hit = studio().song.tracks[4]!.kit![0]!;
    expect(hit.pitch).toBe(14);
    expect(hit.instrument.sampleId).toMatch(/^creador:/);
    expect(studio().song.samples[hit.instrument.sampleId!]).toBeTruthy();
  });

  test('un sonido de otro tipo que la pista elegida no se aplica y dice para cuál es', () => {
    open({ kind: 'new' });
    fireEvent.click(screen.getByRole('radio', { name: t.types.bajo }));
    const apply = button(t.apply);
    expect(apply.getAttribute('aria-disabled')).toBe('true');
    expect(dialog().textContent).toContain(t.applyWrong(studio().song.tracks[2]!.name));
    const before = studio().song;
    fireEvent.click(apply);
    expect(studio().song).toBe(before);
  });
});

describe('Avanzado', () => {
  test('retocar a mano marca el sonido como personalizado; una perilla lo vuelve a hacer', () => {
    open({ kind: 'new' });
    fireEvent.click(button(t.advanced));
    const step = screen.getByRole('slider', { name: t.step(t.sequences.volume, 1) });
    const before = Number(step.getAttribute('aria-valuenow'));
    fireEvent.keyDown(step, { key: 'ArrowDown' });
    fireEvent.keyUp(step, { key: 'ArrowDown' });
    expect(screen.getByRole('slider', { name: t.step(t.sequences.volume, 1) }).getAttribute('aria-valuenow')).toBe(String(before - 1));
    expect(screen.getByText(t.custom)).toBeTruthy();
    expect(button('Suave').getAttribute('aria-pressed')).toBe('false');
    fireEvent.keyDown(screen.getByRole('slider', { name: t.knobLabels.attack }), { key: 'ArrowUp' });
    expect(screen.queryByText(t.custom)).toBeNull();
  });

  test('las flechas recorren los pasos y los pasos se añaden y se quitan', () => {
    open({ kind: 'new' });
    fireEvent.click(button(t.advanced));
    const group = screen.getByRole('group', { name: t.sequences.arpeggio });
    expect(within(group).getAllByRole('slider')).toHaveLength(1);
    fireEvent.click(within(group).getByRole('button', { name: t.addStep(t.sequences.arpeggio) }));
    const steps = within(group).getAllByRole('slider');
    expect(steps).toHaveLength(2);
    steps[0]!.focus();
    fireEvent.keyDown(steps[0]!, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(within(group).getAllByRole('slider')[1]);
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' });
    expect(within(group).getAllByRole('slider')[1]!.getAttribute('aria-valuenow')).toBe('1');
    fireEvent.click(within(group).getByRole('button', { name: t.removeStep(t.sequences.arpeggio) }));
    expect(within(group).getAllByRole('slider')).toHaveLength(1);
  });
});

describe('sample', () => {
  test('importa un .dmc tal cual, y uno demasiado grande lo rechaza', async () => {
    open({ kind: 'new' });
    fireEvent.click(screen.getByRole('radio', { name: t.types.sample }));
    fireEvent.click(screen.getByRole('radio', { name: t.sample.file }));
    files.openBinary.mockResolvedValueOnce({ name: 'grito.dmc', bytes: new Uint8Array(4082) });
    await act(async () => void fireEvent.click(button(t.sample.import)));
    expect(dialog().textContent).toContain(t.sample.dmcSize(4082, 4081));
    files.openBinary.mockResolvedValueOnce({ name: 'grito.dmc', bytes: new Uint8Array(100).fill(0xaa) });
    await act(async () => void fireEvent.click(button(t.sample.import)));
    expect(files.openBinary).toHaveBeenCalledWith('audio');
    expect(nameField().value).toBe('grito');
    expect(dialog().textContent).toContain(t.sample.fromFile('grito.dmc'));
    expect(dialog().textContent).toContain('100 bytes');
    expect(lastHeard()?.kind).toBe('dpcm');
  });

  test('un audio que no se puede leer lo dice', async () => {
    open({ kind: 'new' });
    fireEvent.click(screen.getByRole('radio', { name: t.types.sample }));
    fireEvent.click(screen.getByRole('radio', { name: t.sample.file }));
    files.openBinary.mockResolvedValueOnce({ name: 'ruido.wav', bytes: new Uint8Array([1, 2, 3]) });
    await act(async () => void fireEvent.click(button(t.sample.import)));
    expect(dialog().textContent).toContain(es.sampleImport.unreadable);
  });
});

test('todo se maneja con teclado: cada control tiene nombre y se alcanza con el tabulador', () => {
  open({ kind: 'new' });
  fireEvent.click(button(t.advanced));
  const controls = ['button', 'slider', 'radio', 'textbox', 'combobox'].flatMap((role) => within(dialog()).queryAllByRole(role));
  expect(controls.length).toBeGreaterThan(30);
  for (const control of controls) {
    const name = control.getAttribute('aria-label') ?? control.textContent ?? '';
    const labelled = [...document.querySelectorAll('label')].find((l) => control.id && l.htmlFor === control.id);
    expect(name.trim() || labelled?.textContent, control.outerHTML.slice(0, 80)).toBeTruthy();
  }
  // Los grupos con flechas (tipo, timbre, pasos) dejan una sola parada del tabulador cada uno.
  for (const group of within(dialog()).getAllByRole('radiogroup')) {
    expect(within(group).getAllByRole('radio').filter((r) => r.tabIndex === 0)).toHaveLength(1);
  }
  const volume = screen.getByRole('group', { name: t.sequences.volume });
  expect(within(volume).getAllByRole('slider').filter((s) => s.tabIndex === 0)).toHaveLength(1);
});
