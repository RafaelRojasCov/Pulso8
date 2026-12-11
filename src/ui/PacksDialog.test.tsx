// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { es } from '../i18n/es';
import { examplePackText } from '../song/fixtures/examplePack';
import { findPreset } from '../song/presets';

const files = vi.hoisted(() => ({ open: vi.fn() }));
vi.mock('./appSession', () => ({ files }));

const { PacksDialog } = await import('./PacksDialog');
const { packLibrary } = await import('./packActions');

const t = es.packs;
const onClose = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
});
afterEach(async () => {
  cleanup();
  for (const pack of packLibrary.store.getState().packs) await packLibrary.uninstall(pack.id);
});

const show = () => render(<PacksDialog open onClose={onClose} />);
const install = (text = examplePackText()) => act(async () => void (await packLibrary.install(text, 'a.pulso8pack')));

test('sin paquetes lo dice y ofrece instalar uno', () => {
  show();
  const dialog = screen.getByRole('dialog', { name: t.title });
  expect((dialog as HTMLDialogElement).open).toBe(true);
  expect(screen.getByText(t.empty)).toBeTruthy();
  expect(document.activeElement).toBe(screen.getByRole('button', { name: t.install }));
});

test('lista los instalados con su nombre, autor, versión y número de sonidos', async () => {
  await install();
  show();
  const list = screen.getByRole('list', { name: t.list });
  const item = within(list).getByRole('listitem');
  expect(within(item).getByRole('heading', { name: 'Sonidos extra' })).toBeTruthy();
  expect(item.textContent).toContain('de Pulso8 · versión 1.0 · 6 sonidos');
});

test('desinstalar pide confirmación; cancelar no quita nada', async () => {
  await install();
  show();
  fireEvent.click(screen.getByRole('button', { name: t.uninstallLabel('Sonidos extra') }));
  expect(screen.getByText(t.confirmUninstall('Sonidos extra'))).toBeTruthy();
  expect(document.activeElement).toBe(screen.getByRole('button', { name: t.confirm }));
  fireEvent.click(screen.getByRole('button', { name: t.cancel }));
  expect(packLibrary.store.getState().packs).toHaveLength(1);
  expect(screen.queryByText(t.confirmUninstall('Sonidos extra'))).toBeNull();
});

test('confirmar desinstala, lo dice y los sonidos salen de la biblioteca', async () => {
  await install();
  show();
  fireEvent.click(screen.getByRole('button', { name: t.uninstallLabel('Sonidos extra') }));
  await act(async () => void fireEvent.click(screen.getByRole('button', { name: t.confirm })));
  expect(packLibrary.store.getState().packs).toEqual([]);
  expect(findPreset('pack:sonidos-extra/bongo')).toBeUndefined();
  expect(screen.getByTestId('packs-status').textContent).toBe(t.uninstalled('Sonidos extra'));
  expect(screen.getByText(t.empty)).toBeTruthy();
});

test('instalar desde el diálogo abre el selector de paquetes y dice el resultado', async () => {
  files.open.mockResolvedValue({ name: 'extra.pulso8pack', text: examplePackText(), handle: null });
  show();
  await act(async () => void fireEvent.click(screen.getByRole('button', { name: t.install })));
  expect(files.open).toHaveBeenCalledWith('pack');
  expect(screen.getByTestId('packs-status').textContent).toContain(t.installed('Sonidos extra', '1.0', '6 sonidos'));
  expect(screen.getByRole('heading', { name: 'Sonidos extra' })).toBeTruthy();
});

test('reinstalar otra versión la actualiza y lo dice', async () => {
  await install();
  const newer = JSON.parse(examplePackText()) as Record<string, unknown>;
  newer.version = '1.1';
  files.open.mockResolvedValue({ name: 'extra.pulso8pack', text: JSON.stringify(newer), handle: null });
  show();
  await act(async () => void fireEvent.click(screen.getByRole('button', { name: t.install })));
  expect(screen.getByTestId('packs-status').textContent).toContain(t.updated('Sonidos extra', '1.0', '1.1', '6 sonidos'));
  expect(screen.getByRole('listitem').textContent).toContain('versión 1.1');
});

test('cancelar el selector no dice nada', async () => {
  files.open.mockResolvedValue(null);
  show();
  await act(async () => void fireEvent.click(screen.getByRole('button', { name: t.install })));
  expect(screen.getByTestId('packs-status').textContent).toBe('');
});

test('Escape y Cerrar lo cierran', () => {
  show();
  fireEvent.click(screen.getByRole('button', { name: t.close }));
  expect(onClose).toHaveBeenCalledTimes(1);
  fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }));
  expect(onClose).toHaveBeenCalledTimes(2);
});
