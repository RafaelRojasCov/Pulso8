// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { attachShortcuts, pianoPitch, type ShortcutActions } from './useShortcuts';

const pulse = { id: 'melodia', kind: 'pulse' as const, basePitch: 72 };
const noise = { id: 'ruido', kind: 'noise' as const, basePitch: 0 };

let track: { id: string; kind: 'pulse' | 'noise'; basePitch: number };
let actions: { [K in keyof ShortcutActions]: ReturnType<typeof vi.fn> };
let detach: () => void;

function send(type: 'keydown' | 'keyup', code: string, init: KeyboardEventInit = {}, target: Element = document.body) {
  const event = new KeyboardEvent(type, { code, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
}
const down = (code: string, init?: KeyboardEventInit, target?: Element) => send('keydown', code, init, target);
const up = (code: string, init?: KeyboardEventInit, target?: Element) => send('keyup', code, init, target);

function mount(html: string): Element {
  document.body.innerHTML = html;
  return document.body.querySelector('[data-target]')!;
}

beforeEach(() => {
  track = pulse;
  actions = {
    toggle: vi.fn(),
    stop: vi.fn(),
    undo: vi.fn(),
    redo: vi.fn(),
    save: vi.fn(),
    saveAs: vi.fn(),
    open: vi.fn(),
    selectedTrack: vi.fn(() => track),
    preview: vi.fn(),
    previewOff: vi.fn(),
  };
  detach = attachShortcuts(window, actions as unknown as ShortcutActions);
});

afterEach(() => {
  detach();
  document.body.innerHTML = '';
});

test('en una zona con su propio espacio no reproduce ni lo bloquea', () => {
  const item = mount('<div data-own-space><button data-target></button></div>');
  expect(down('Space', {}, item).defaultPrevented).toBe(false);
  expect(up('Space', {}, item).defaultPrevented).toBe(false);
  expect(actions.toggle).not.toHaveBeenCalled();
});

test('espacio reproduce y detiene', () => {
  expect(down('Space').defaultPrevented).toBe(true);
  expect(actions.toggle).toHaveBeenCalledTimes(1);
  down('Space', { repeat: true });
  expect(actions.toggle).toHaveBeenCalledTimes(1);
  down('Space');
  expect(actions.toggle).toHaveBeenCalledTimes(2);
});

test('Mayús + espacio detiene y vuelve al principio, sin reproducir ni pausar', () => {
  expect(down('Space', { shiftKey: true }).defaultPrevented).toBe(true);
  expect(actions.stop).toHaveBeenCalledTimes(1);
  expect(actions.toggle).not.toHaveBeenCalled();
  down('Space', { shiftKey: true, repeat: true });
  expect(actions.stop).toHaveBeenCalledTimes(1);
  // Al soltar, el botón con el foco no se pulsa.
  expect(up('Space', { shiftKey: true }).defaultPrevented).toBe(true);
  // Con Ctrl, Cmd o Alt no es ninguno de los dos.
  for (const mod of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }]) {
    down('Space', { shiftKey: true, ...mod });
  }
  expect(actions.stop).toHaveBeenCalledTimes(1);
  expect(actions.toggle).not.toHaveBeenCalled();
});

test('Mayús + espacio respeta los campos de texto, las zonas con su espacio y los diálogos', () => {
  down('Space', { shiftKey: true }, mount('<input type="text" data-target />'));
  down('Space', { shiftKey: true }, mount('<div data-own-space><button data-target></button></div>'));
  down('Space', { shiftKey: true }, mount('<div role="menu"><button data-target></button></div>'));
  mount('<dialog open><button data-target>a</button></dialog>');
  down('Space', { shiftKey: true });
  expect(actions.stop).not.toHaveBeenCalled();
});

test('Cmd/Ctrl+Z deshace; con Mayús rehace; Cmd/Ctrl+S guarda', () => {
  for (const mod of [{ metaKey: true }, { ctrlKey: true }]) {
    for (const mock of Object.values(actions)) mock.mockClear();
    expect(down('KeyZ', mod).defaultPrevented).toBe(true);
    expect(actions.undo).toHaveBeenCalledTimes(1);
    expect(actions.redo).not.toHaveBeenCalled();
    expect(down('KeyZ', { ...mod, shiftKey: true }).defaultPrevented).toBe(true);
    expect(actions.redo).toHaveBeenCalledTimes(1);
    expect(actions.undo).toHaveBeenCalledTimes(1);
    expect(down('KeyS', mod).defaultPrevented).toBe(true);
    expect(actions.save).toHaveBeenCalledTimes(1);
    expect(actions.preview).not.toHaveBeenCalled();
  }
});

test('Mayús + Cmd/Ctrl + S guarda como, y Cmd/Ctrl + O abre; ambos sin los diálogos del navegador', () => {
  for (const mod of [{ metaKey: true }, { ctrlKey: true }]) {
    expect(down('KeyS', { ...mod, shiftKey: true }).defaultPrevented).toBe(true);
    expect(down('KeyO', mod).defaultPrevented).toBe(true);
  }
  expect(actions.saveAs).toHaveBeenCalledTimes(2);
  expect(actions.open).toHaveBeenCalledTimes(2);
  expect(actions.save).not.toHaveBeenCalled();
  expect(actions.preview).not.toHaveBeenCalled();
});

test('guardar como y abrir funcionan también escribiendo en un campo y no se repiten al mantener', () => {
  const field = mount('<input data-target />');
  down('KeyO', { metaKey: true }, field);
  down('KeyO', { metaKey: true, repeat: true }, field);
  down('KeyS', { metaKey: true, shiftKey: true }, field);
  down('KeyS', { metaKey: true, shiftKey: true, repeat: true }, field);
  expect(actions.open).toHaveBeenCalledTimes(1);
  expect(actions.saveAs).toHaveBeenCalledTimes(1);
});

test('Alt + Cmd + O no es el atajo de abrir', () => {
  down('KeyO', { metaKey: true, altKey: true });
  expect(actions.open).not.toHaveBeenCalled();
});

test('mantener Cmd+Z deshace varias veces; Cmd+S solo guarda una', () => {
  down('KeyZ', { metaKey: true });
  down('KeyZ', { metaKey: true, repeat: true });
  expect(actions.undo).toHaveBeenCalledTimes(2);
  down('KeyS', { metaKey: true });
  expect(down('KeyS', { metaKey: true, repeat: true }).defaultPrevented).toBe(true);
  expect(actions.save).toHaveBeenCalledTimes(1);
});

describe('las filas Z–M y Q–P tocan la pista seleccionada', () => {
  test('dos octavas y media desde el Do de la pista', () => {
    const row = (codes: string) => codes.split(' ').map((code) => pianoPitch(code, pulse));
    expect(row('KeyZ KeyS KeyX KeyD KeyC KeyV KeyG KeyB KeyH KeyN KeyJ KeyM')).toEqual([
      72, 73, 74, 75, 76, 77, 78, 79, 80, 81, 82, 83,
    ]);
    expect(
      row('KeyQ Digit2 KeyW Digit3 KeyE KeyR Digit5 KeyT Digit6 KeyY Digit7 KeyU KeyI Digit9 KeyO Digit0 KeyP'),
    ).toEqual([84, 85, 86, 87, 88, 89, 90, 91, 92, 93, 94, 95, 96, 97, 98, 99, 100]);
  });

  test('empieza en el Do igual o inferior a la altura base', () => {
    expect(pianoPitch('KeyZ', { ...pulse, basePitch: 64 })).toBe(60);
    expect(pianoPitch('KeyZ', { ...pulse, basePitch: 36 })).toBe(36);
  });

  test('en batería, las teclas blancas tocan los golpes del kit y las demás nada', () => {
    const codes = 'KeyZ KeyX KeyC KeyV KeyB KeyN KeyM Comma'.split(' ');
    expect(codes.map((code) => pianoPitch(code, noise))).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(pianoPitch('KeyS', noise)).toBeNull();
    expect(pianoPitch('KeyQ', noise)).toBeNull();
    expect(pianoPitch('Comma', pulse)).toBeNull();
  });

  test('suena al pulsar, se sostiene y se suelta al levantar la tecla', () => {
    down('KeyC');
    down('KeyC', { repeat: true });
    expect(actions.preview).toHaveBeenCalledExactlyOnceWith('melodia', 76);
    expect(actions.previewOff).not.toHaveBeenCalled();
    up('KeyC');
    expect(actions.previewOff).toHaveBeenCalledTimes(1);
  });

  test('usa la pista seleccionada en ese momento', () => {
    track = noise;
    down('KeyX');
    expect(actions.preview).toHaveBeenCalledExactlyOnceWith('ruido', 1);
  });

  test('al encadenar dos teclas, soltar la primera no corta la segunda', () => {
    down('KeyZ');
    down('KeyX');
    up('KeyZ');
    expect(actions.previewOff).not.toHaveBeenCalled();
    up('KeyX');
    expect(actions.previewOff).toHaveBeenCalledTimes(1);
  });

  test('con Cmd, Ctrl o Alt no toca', () => {
    down('KeyC', { metaKey: true });
    down('KeyC', { ctrlKey: true });
    down('KeyC', { altKey: true });
    expect(actions.preview).not.toHaveBeenCalled();
  });

  test('suelta la nota si la ventana pierde el foco o llega un Cmd (macOS no avisa de la tecla)', () => {
    down('KeyC');
    window.dispatchEvent(new Event('blur'));
    expect(actions.previewOff).toHaveBeenCalledTimes(1);
    up('KeyC');
    expect(actions.previewOff).toHaveBeenCalledTimes(1);
    down('KeyC');
    down('MetaLeft', { metaKey: true });
    expect(actions.previewOff).toHaveBeenCalledTimes(2);
  });

  test('suelta la nota aunque un componente se quede con el aviso de la tecla', () => {
    const target = mount('<div data-target></div>');
    target.addEventListener('keyup', (event) => event.stopPropagation());
    down('KeyC');
    up('KeyC', {}, target);
    expect(actions.previewOff).toHaveBeenCalledTimes(1);
  });

  test('suelta la nota aunque el foco haya pasado a un campo', () => {
    const input = mount('<input data-target />');
    down('KeyC');
    up('KeyC', {}, input);
    expect(actions.previewOff).toHaveBeenCalledTimes(1);
  });
});

describe('foco', () => {
  test.each([
    '<input data-target />',
    '<input type="number" data-target />',
    '<textarea data-target></textarea>',
    '<div contenteditable="true"><b data-target>x</b></div>',
  ])('con el foco en un campo de texto, ninguna de ellas actúa, salvo guardar: %s', (html) => {
    const field = mount(html);
    expect(down('Space', {}, field).defaultPrevented).toBe(false);
    expect(up('Space', {}, field).defaultPrevented).toBe(false);
    expect(down('KeyC', {}, field).defaultPrevented).toBe(false);
    expect(down('KeyZ', { metaKey: true }, field).defaultPrevented).toBe(false);
    down('KeyZ', { metaKey: true, shiftKey: true }, field);
    for (const name of ['toggle', 'preview', 'undo', 'redo'] as const) {
      expect(actions[name]).not.toHaveBeenCalled();
    }
    expect(down('KeyS', { metaKey: true }, field).defaultPrevented).toBe(true);
    expect(actions.save).toHaveBeenCalledTimes(1);
  });

  test.each([
    '<select data-target><option>a</option></select>',
    '<div role="menu"><button role="menuitem" data-target>a</button></div>',
    '<ul role="listbox"><li role="option" tabindex="0" data-target>a</li></ul>',
    '<button role="combobox" aria-haspopup="listbox" aria-expanded="true" data-target>a</button>',
    '<div role="dialog" aria-modal="true"><button data-target>a</button></div>',
  ])('listas, menús y diálogos conservan el espacio y las letras: %s', (html) => {
    const target = mount(html);
    expect(down('Space', {}, target).defaultPrevented).toBe(false);
    expect(up('Space', {}, target).defaultPrevented).toBe(false);
    down('KeyC', {}, target);
    expect(actions.toggle).not.toHaveBeenCalled();
    expect(actions.preview).not.toHaveBeenCalled();
  });

  test('sobre un botón, el espacio reproduce y no lo pulsa', () => {
    const button = mount('<button data-target>a</button>');
    expect(down('Space', {}, button).defaultPrevented).toBe(true);
    expect(up('Space', {}, button).defaultPrevented).toBe(true);
    expect(actions.toggle).toHaveBeenCalledTimes(1);
  });

  test('una casilla o un deslizador no son campos de texto', () => {
    down('Space', {}, mount('<input type="range" data-target />'));
    down('Space', {}, mount('<input type="checkbox" data-target />'));
    expect(actions.toggle).toHaveBeenCalledTimes(2);
  });

  test('si un control ya usó la tecla, no actúa', () => {
    const button = mount('<button data-target>a</button>');
    button.addEventListener('keydown', (event) => event.preventDefault());
    down('Space', {}, button);
    expect(actions.toggle).not.toHaveBeenCalled();
  });
});

describe('con un diálogo modal abierto', () => {
  const open = () => mount('<dialog open><button data-target>a</button></dialog><div id="detras"></div>');

  test('ningún atajo actúa detrás, ni con el foco fuera del diálogo', () => {
    open();
    for (const init of [{}, { metaKey: true }, { metaKey: true, shiftKey: true }]) {
      for (const code of ['Space', 'KeyC', 'KeyS', 'KeyO', 'KeyZ']) {
        down(code, init, document.querySelector('#detras')!);
        down(code, init);
      }
    }
    for (const name of ['toggle', 'preview', 'undo', 'redo', 'save', 'saveAs', 'open'] as const) {
      expect(actions[name]).not.toHaveBeenCalled();
    }
  });

  test('Cmd+S y Cmd+O no abren el guardado ni la apertura del navegador', () => {
    open();
    expect(down('KeyS', { metaKey: true }).defaultPrevented).toBe(true);
    expect(down('KeyO', { ctrlKey: true }).defaultPrevented).toBe(true);
  });

  test('cerrado el diálogo, los atajos vuelven', () => {
    open();
    document.querySelector('dialog')!.removeAttribute('open');
    down('KeyS', { metaKey: true });
    expect(actions.save).toHaveBeenCalledTimes(1);
  });
});

test('al desmontar deja de escuchar y suelta la nota', () => {
  down('KeyC');
  detach();
  expect(actions.previewOff).toHaveBeenCalledTimes(1);
  down('Space');
  expect(actions.toggle).not.toHaveBeenCalled();
});
