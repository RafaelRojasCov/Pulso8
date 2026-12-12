// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { es } from '../i18n/es';
import { parsePack } from '../song/pack';
import type { Instrument } from '../song/types';

const files = vi.hoisted(() => ({ open: vi.fn(), save: vi.fn() }));
vi.mock('./appSession', () => ({ files }));

const { ExportPackForm } = await import('./ExportPackForm');
const { userSounds, exportUserPack } = await import('./packActions');

const t = es.exportPack;
const onSaved = vi.fn();
const onCancel = vi.fn();

const macro = (values: number[]) => ({ values, loop: -1, release: -1 });
const pulse = (name: string) => {
  const instrument: Instrument = {
    id: 'x',
    name,
    kind: 'pulse',
    volume: macro([15]),
    arpeggio: macro([0]),
    pitch: macro([0]),
    timbre: macro([2]),
  };
  return { category: 'melodias' as const, instrument, pitch: 60 };
};

beforeEach(async () => {
  vi.clearAllMocks();
  await userSounds.add(pulse('Chispa'));
  await userSounds.add(pulse('Zumbido'));
});
afterEach(async () => {
  cleanup();
  for (const sound of [...userSounds.store.getState().sounds]) await userSounds.remove(sound.id);
});

const show = () => render(<ExportPackForm sounds={userSounds.store.getState().sounds} onSaved={onSaved} onCancel={onCancel} />);
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const fill = () => {
  type(t.name, 'Mi paquete');
  type(t.author, 'Ana');
};
const save = () => act(async () => void fireEvent.click(screen.getByRole('button', { name: t.save })));

test('todos los sonidos vienen marcados y la versión es 1.0', () => {
  show();
  expect((screen.getByRole('checkbox', { name: 'Chispa' }) as HTMLInputElement).checked).toBe(true);
  expect((screen.getByRole('checkbox', { name: 'Zumbido' }) as HTMLInputElement).checked).toBe(true);
  expect((screen.getByLabelText(t.version) as HTMLInputElement).value).toBe('1.0');
});

test('el id se sugiere con el nombre mientras no se edite a mano', () => {
  show();
  type(t.name, 'Mis Sonidos Ñoños');
  expect((screen.getByLabelText(t.id) as HTMLInputElement).value).toBe('mis-sonidos-nonos');
  type(t.id, 'mio');
  type(t.name, 'Otro nombre');
  expect((screen.getByLabelText(t.id) as HTMLInputElement).value).toBe('mio');
});

test('al guardar exporta los sonidos marcados y llama a files.save con el nombre del archivo', async () => {
  files.save.mockResolvedValue({});
  show();
  fill();
  fireEvent.click(screen.getByRole('checkbox', { name: 'Zumbido' }));
  await save();
  expect(files.save).toHaveBeenCalledTimes(1);
  const [text, name] = files.save.mock.calls[0] as [string, string];
  expect(name).toBe('Mi paquete.pulso8pack');
  const parsed = parsePack(text);
  expect(parsed.ok && parsed.pack.sounds.map((s) => s.instrument.name)).toEqual(['Chispa']);
  expect(onSaved).toHaveBeenCalledWith(t.saved('Mi paquete.pulso8pack', 1));
});

test('un error de exportPack se muestra junto al formulario y no guarda nada', async () => {
  show();
  type(t.name, 'Mi paquete'); // sin autor
  await save();
  expect(screen.getByRole('alert').textContent).toMatch(/[a-záéíóú]/i);
  expect(files.save).not.toHaveBeenCalled();
  expect(onSaved).not.toHaveBeenCalled();
});

test('sin ningún sonido marcado dice que elijas uno', async () => {
  show();
  fill();
  fireEvent.click(screen.getByRole('checkbox', { name: 'Chispa' }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Zumbido' }));
  await save();
  expect(screen.getByRole('alert').textContent).toBe(es.userSounds.exportNothing);
});

test('si falla el guardado se muestra el motivo', async () => {
  files.save.mockRejectedValue(new Error('disco lleno'));
  show();
  fill();
  await save();
  expect(screen.getByRole('alert').textContent).toBe(t.saveFailed('disco lleno'));
  expect(onSaved).not.toHaveBeenCalled();
});

test('si se cancela el selector, no pasa nada', async () => {
  files.save.mockResolvedValue(null);
  show();
  fill();
  await save();
  expect(screen.getByRole('alert').textContent).toBe('');
  expect(onSaved).not.toHaveBeenCalled();
});

test('exportUserPack devuelve null si se cancela', async () => {
  files.save.mockResolvedValue(null);
  const meta = { id: 'p', name: 'P', version: '1.0', author: 'A', description: '' };
  expect(await exportUserPack(['chispa'], meta)).toBeNull();
  files.save.mockResolvedValue({});
  expect(await exportUserPack(['chispa'], meta)).toBe(t.saved('P.pulso8pack', 1));
});

test('Cancelar vuelve atrás', () => {
  show();
  fireEvent.click(screen.getByRole('button', { name: t.cancel }));
  expect(onCancel).toHaveBeenCalled();
});
