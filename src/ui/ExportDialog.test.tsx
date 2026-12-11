// @vitest-environment happy-dom
import { MotionGlobalConfig } from 'motion/react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { es } from '../i18n/es';
import { demoSong } from '../song/demo';
import { createSong } from '../song/factory';
import { useStudio } from '../song/store';
import { useFileUi } from './fileUi';

interface Job {
  request: { sampleRate: number; words: Int32Array };
  onProgress: (fraction: number) => void;
  finish: (bytes: Uint8Array) => void;
  fail: (error: Error) => void;
  cancel: ReturnType<typeof vi.fn>;
}

const exporter = vi.hoisted(() => ({ jobs: [] as unknown[], saveBinary: vi.fn(), needsGesture: true }));
const jobs = () => exporter.jobs as Job[];

vi.mock('../audio/exportClient', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../audio/exportClient')>()),
  loadWasmBytes: async () => new ArrayBuffer(4),
  startExport: (request: Job['request'], onProgress: Job['onProgress']) => {
    let finish!: Job['finish'];
    let fail!: Job['fail'];
    const result = new Promise<Uint8Array>((resolve, reject) => ((finish = resolve), (fail = reject)));
    const cancel = vi.fn(() => fail(new DOMException('cancelado', 'AbortError')));
    exporter.jobs.push({ request, onProgress, finish, fail, cancel });
    return { result, cancel };
  },
}));
vi.mock('./appSession', () => ({
  files: {
    saveBinary: exporter.saveBinary,
    get binaryNeedsGesture() {
      return exporter.needsGesture;
    },
  },
}));

MotionGlobalConfig.skipAnimations = true;
const { ExportDialog } = await import('./ExportDialog');

const WAV = new Uint8Array([82, 73, 70, 70]);
const studio = () => useStudio.getState();
const dialog = () => document.querySelector('dialog')!;
const button = (name: string) => screen.getByRole('button', { name });
const flush = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));

function setActivation(isActive: boolean | undefined) {
  Object.defineProperty(navigator, 'userActivation', {
    value: isActive === undefined ? undefined : { isActive },
    configurable: true,
  });
}

async function openAndRun() {
  fireEvent.click(button('Exportar'));
  fireEvent.click(within(dialog()).getByRole('button', { name: 'Exportar' }));
  await flush();
}

beforeEach(() => {
  exporter.jobs.length = 0;
  exporter.saveBinary.mockReset().mockResolvedValue(true);
  exporter.needsGesture = true;
  setActivation(undefined);
  studio().replaceSong(demoSong());
  useFileUi.setState({ message: null });
  render(<ExportDialog />);
});
afterEach(cleanup);

describe('abrir', () => {
  test('el botón Exportar abre un diálogo nativo modal con el patrón y su duración', () => {
    expect(dialog().open).toBe(false);
    fireEvent.click(button('Exportar'));
    expect(dialog().open).toBe(true);
    expect(within(dialog()).getByRole('heading').textContent).toBe(es.export.title);
    // Bosque: 4 compases a 140 bpm = 6,857 s.
    expect(dialog().textContent).toContain('«Bosque» · 4 compases · 6,9 s');
  });

  test('antes de abrir confirma el campo de texto que se está editando', () => {
    const field = document.createElement('input');
    field.type = 'text';
    document.body.append(field);
    field.focus();
    const blurred = vi.fn();
    field.addEventListener('blur', blurred);
    fireEvent.click(button('Exportar'));
    expect(blurred).toHaveBeenCalled();
    field.remove();
  });

  test('lo escrito en el título entra en el nombre del archivo', async () => {
    studio().edit((song) => void (song.title = 'Otro'));
    await openAndRun();
    jobs()[0]!.finish(WAV);
    await flush();
    expect(exporter.saveBinary).toHaveBeenCalledWith(WAV, 'Otro - Bosque.wav');
  });

  test('el foco empieza en Exportar; ofrece 44,1 kHz (por defecto) y 48 kHz', () => {
    fireEvent.click(button('Exportar'));
    const rates = within(dialog()).getAllByRole('radio');
    expect(rates.map((r) => [r.textContent, r.getAttribute('aria-checked')])).toEqual([
      ['44,1 kHz', 'true'],
      ['48 kHz', 'false'],
    ]);
    expect(document.activeElement?.textContent).toBe('Exportar');
  });
});

describe('nada que exportar', () => {
  test('explica por qué y qué hacer, y no deja exportar', () => {
    studio().replaceSong(createSong());
    fireEvent.click(button('Exportar'));
    expect(dialog().textContent).toContain(es.export.nothing);
    const run = within(dialog()).getByRole('button', { name: 'Exportar' });
    expect(run.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(run);
    expect(jobs()).toHaveLength(0);
    expect(within(dialog()).queryByRole('progressbar')).toBeNull();
  });

  test('con todas las pistas silenciadas también', () => {
    studio().edit((song) => song.tracks.forEach((t) => (t.muted = true)));
    fireEvent.click(button('Exportar'));
    expect(dialog().textContent).toContain(es.export.nothing);
    expect(exporter.saveBinary).not.toHaveBeenCalled();
  });
});

describe('exportar', () => {
  test('44,1 kHz por defecto; con 48 kHz lo pide a ese ritmo', async () => {
    await openAndRun();
    expect(jobs()[0]!.request.sampleRate).toBe(44100);
    fireEvent.click(button('Cancelar'));

    fireEvent.click(button('Exportar'));
    fireEvent.click(within(dialog()).getByRole('radio', { name: '48 kHz' }));
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Exportar' }));
    await flush();
    expect(jobs()[1]!.request.sampleRate).toBe(48000);
  });

  test('la barra de progreso tiene nombre y valor, y sube', async () => {
    await openAndRun();
    const bar = within(dialog()).getByRole('progressbar', { name: es.export.progress });
    expect(bar.getAttribute('aria-valuenow')).toBe('0');
    act(() => jobs()[0]!.onProgress(0.42));
    expect(bar.getAttribute('aria-valuenow')).toBe('42');
    expect(bar.getAttribute('aria-valuemin')).toBe('0');
    expect(bar.getAttribute('aria-valuemax')).toBe('100');
    expect(dialog().textContent).toContain(es.export.working);
    // No se puede exportar dos veces a la vez.
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Exportar' }));
    expect(jobs()).toHaveLength(1);
  });

  test('al terminar guarda con el nombre «título - patrón.wav», cierra, avisa y devuelve el foco', async () => {
    await openAndRun();
    jobs()[0]!.finish(WAV);
    await flush();
    expect(exporter.saveBinary).toHaveBeenCalledWith(WAV, 'Bosque - Bosque.wav');
    expect(dialog().open).toBe(false);
    expect(useFileUi.getState().message).toBe(es.export.saved('Bosque - Bosque.wav'));
    expect(document.activeElement).toBe(button('Exportar'));
  });
});

describe('cancelar', () => {
  test('Cancelar durante el cálculo termina el trabajo y cierra; lo que llegue después no guarda', async () => {
    await openAndRun();
    fireEvent.click(button('Cancelar'));
    expect(jobs()[0]!.cancel).toHaveBeenCalled();
    expect(dialog().open).toBe(false);
    jobs()[0]!.finish(WAV);
    await flush();
    expect(exporter.saveBinary).not.toHaveBeenCalled();
    expect(useFileUi.getState().message).toBeNull();
    expect(document.activeElement).toBe(button('Exportar'));
  });

  test('Escape hace lo mismo', async () => {
    await openAndRun();
    const event = new Event('cancel', { cancelable: true });
    act(() => void dialog().dispatchEvent(event));
    expect(event.defaultPrevented).toBe(true);
    expect(jobs()[0]!.cancel).toHaveBeenCalled();
    expect(dialog().open).toBe(false);
  });

  test('un fallo que llega tras cancelar no se muestra al abrir de nuevo', async () => {
    await openAndRun();
    fireEvent.click(button('Cancelar'));
    jobs()[0]!.fail(new Error('tarde'));
    await flush();
    fireEvent.click(button('Exportar'));
    expect(dialog().textContent).not.toContain('tarde');
  });
});

describe('guardar tras esperar', () => {
  test('sin activación del usuario muestra «Listo» y un botón Guardar, y no abre el selector', async () => {
    await openAndRun();
    setActivation(false);
    jobs()[0]!.finish(WAV);
    await flush();
    expect(exporter.saveBinary).not.toHaveBeenCalled();
    expect(dialog().open).toBe(true);
    expect(dialog().textContent).toContain(es.export.ready);
    expect(document.activeElement?.textContent).toBe('Guardar');
    expect(within(dialog()).getByRole('progressbar').getAttribute('aria-valuenow')).toBe('100');
    fireEvent.click(button('Guardar'));
    await flush();
    expect(exporter.saveBinary).toHaveBeenCalledWith(WAV, 'Bosque - Bosque.wav');
    expect(dialog().open).toBe(false);
    expect(useFileUi.getState().message).toContain('Bosque - Bosque.wav');
  });

  test('en el escritorio el selector no necesita un clic: guarda sin pasar por «Listo»', async () => {
    exporter.needsGesture = false;
    await openAndRun();
    setActivation(false);
    jobs()[0]!.finish(WAV);
    await flush();
    expect(exporter.saveBinary).toHaveBeenCalledWith(WAV, 'Bosque - Bosque.wav');
    expect(dialog().open).toBe(false);
    expect(useFileUi.getState().message).toContain('Bosque - Bosque.wav');
  });

  test('un SecurityError del selector lleva al mismo «Listo», sin fallar', async () => {
    exporter.saveBinary.mockRejectedValueOnce(new DOMException('hace falta un clic', 'SecurityError'));
    await openAndRun();
    jobs()[0]!.finish(WAV);
    await flush();
    expect(dialog().open).toBe(true);
    expect(dialog().textContent).toContain(es.export.ready);
    expect(dialog().textContent).not.toContain('No se pudo exportar');
    fireEvent.click(button('Guardar'));
    await flush();
    expect(exporter.saveBinary).toHaveBeenCalledTimes(2);
    expect(dialog().open).toBe(false);
  });

  test('cancelar el selector vuelve al diálogo sin calcular de nuevo', async () => {
    exporter.saveBinary.mockResolvedValueOnce(false);
    await openAndRun();
    jobs()[0]!.finish(WAV);
    await flush();
    expect(dialog().open).toBe(true);
    expect(useFileUi.getState().message).toBeNull();
    expect(dialog().textContent).toContain(es.export.ready);
    fireEvent.click(button('Guardar'));
    await flush();
    expect(jobs()).toHaveLength(1);
    expect(exporter.saveBinary).toHaveBeenLastCalledWith(WAV, 'Bosque - Bosque.wav');
    expect(dialog().open).toBe(false);
  });

  test('cambiar la frecuencia descarta lo calculado y vuelve a ofrecer Exportar', async () => {
    exporter.saveBinary.mockResolvedValueOnce(false);
    await openAndRun();
    jobs()[0]!.finish(WAV);
    await flush();
    fireEvent.click(within(dialog()).getByRole('radio', { name: '48 kHz' }));
    expect(within(dialog()).queryByRole('button', { name: 'Guardar' })).toBeNull();
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Exportar' }));
    await flush();
    expect(jobs()).toHaveLength(2);
    expect(jobs()[1]!.request.sampleRate).toBe(48000);
  });
});

describe('fallos', () => {
  test('si falla el cálculo muestra el motivo, deja el diálogo abierto y se puede reintentar', async () => {
    await openAndRun();
    jobs()[0]!.fail(new Error('No se pudo reproducir la canción (valor fuera de rango)'));
    await flush();
    expect(dialog().open).toBe(true);
    expect(within(dialog()).getByRole('alert').textContent).toBe(
      es.export.failed('No se pudo reproducir la canción (valor fuera de rango)'),
    );
    expect(exporter.saveBinary).not.toHaveBeenCalled();
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Exportar' }));
    await flush();
    expect(jobs()).toHaveLength(2);
    expect(within(dialog()).queryByRole('alert')).toBeNull();
  });

  test('si falla al guardar muestra el motivo y deja el diálogo abierto', async () => {
    exporter.saveBinary.mockRejectedValueOnce(new Error('disco lleno'));
    await openAndRun();
    jobs()[0]!.finish(WAV);
    await flush();
    expect(dialog().open).toBe(true);
    expect(within(dialog()).getByRole('alert').textContent).toBe(es.export.failed('disco lleno'));
    expect(useFileUi.getState().message).toBeNull();
  });
});

test('al desmontar con un cálculo en marcha lo termina', async () => {
  await openAndRun();
  cleanup();
  expect(jobs()[0]!.cancel).toHaveBeenCalled();
});
