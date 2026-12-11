// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { blockNativeContextMenu, keepsNativeContextMenu } from './contextMenu';

describe('keepsNativeContextMenu', () => {
  test('los campos de texto conservan el menú nativo (copiar, pegar, ortografía)', () => {
    expect(keepsNativeContextMenu({ tagName: 'INPUT', type: 'text', editable: false })).toBe(true);
    expect(keepsNativeContextMenu({ tagName: 'INPUT', type: '', editable: false })).toBe(true);
    expect(keepsNativeContextMenu({ tagName: 'INPUT', type: 'search', editable: false })).toBe(true);
    expect(keepsNativeContextMenu({ tagName: 'INPUT', type: 'password', editable: false })).toBe(true);
    expect(keepsNativeContextMenu({ tagName: 'TEXTAREA', editable: false })).toBe(true);
    expect(keepsNativeContextMenu({ tagName: 'DIV', editable: true })).toBe(true);
  });

  test('el resto de elementos pierde el menú nativo', () => {
    expect(keepsNativeContextMenu({ tagName: 'BUTTON', editable: false })).toBe(false);
    expect(keepsNativeContextMenu({ tagName: 'DIV', editable: false })).toBe(false);
    expect(keepsNativeContextMenu({ tagName: 'CANVAS', editable: false })).toBe(false);
    expect(keepsNativeContextMenu({ tagName: 'INPUT', type: 'checkbox', editable: false })).toBe(false);
    expect(keepsNativeContextMenu({ tagName: 'INPUT', type: 'range', editable: false })).toBe(false);
    expect(keepsNativeContextMenu({ tagName: 'INPUT', type: 'number', editable: false })).toBe(false);
  });
});

describe('blockNativeContextMenu', () => {
  let detach: () => void;

  beforeEach(() => {
    document.body.innerHTML = `
      <header id="bar"><button id="boton">Reproducir</button></header>
      <input id="nombre" type="text" />
      <input id="casilla" type="checkbox" />
      <textarea id="notas"></textarea>
      <div id="editable" contenteditable="true"><span id="dentro">texto</span></div>
      <div id="fijo" contenteditable="false"><span id="fijo-dentro">no</span></div>
      <div id="lienzo"></div>`;
    detach = blockNativeContextMenu(document);
  });

  afterEach(() => {
    detach();
    document.body.innerHTML = '';
  });

  /** Devuelve true si el evento se deja con el menú nativo (no se ha cancelado). */
  const rightClick = (id: string) => {
    const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 });
    document.getElementById(id)!.dispatchEvent(event);
    return !event.defaultPrevented;
  };

  test('bloquea el menú en la barra superior y en el lienzo', () => {
    expect(rightClick('bar')).toBe(false);
    expect(rightClick('boton')).toBe(false);
    expect(rightClick('lienzo')).toBe(false);
  });

  test('deja el menú nativo en los campos de texto', () => {
    expect(rightClick('nombre')).toBe(true);
    expect(rightClick('notas')).toBe(true);
    expect(rightClick('editable')).toBe(true);
    expect(rightClick('dentro')).toBe(true);
  });

  test('un contenteditable desactivado no cuenta como campo de texto', () => {
    expect(rightClick('fijo')).toBe(false);
    expect(rightClick('fijo-dentro')).toBe(false);
  });

  test('una casilla pierde el menú nativo', () => {
    expect(rightClick('casilla')).toBe(false);
  });

  test('al quitarlo, el menú vuelve a aparecer', () => {
    detach();
    expect(rightClick('bar')).toBe(true);
    detach = blockNativeContextMenu(document);
  });
});
