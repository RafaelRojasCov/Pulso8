import { beforeEach, expect, test } from 'vitest';
import { createStudioStore } from '../song/store';
import { createEditGesture, gestureView } from './editGesture';

let store: ReturnType<typeof createStudioStore>;
let frames: (() => void)[];
let gesture: ReturnType<typeof createEditGesture>;
let edits: number;
const s = () => store.getState();
const bpm = (value: number) => (song: { bpm: number }) => void (song.bpm = value);
const frame = () => frames.splice(0).forEach((run) => run());

beforeEach(() => {
  store = createStudioStore();
  frames = [];
  edits = 0;
  store.subscribe((next, previous) => {
    if (next.song !== previous.song) edits++;
  });
  gesture = createEditGesture(store, {
    request: (run) => {
      frames.push(run);
      return frames.length;
    },
    cancel: () => void (frames = []),
  }, 'pattern');
});

test('como mucho una edición por cuadro: la primera en el acto y la última al llegar el cuadro', () => {
  gesture.begin();
  gesture.edit(bpm(100));
  expect(s().song.bpm).toBe(100);
  gesture.edit(bpm(101));
  gesture.edit(bpm(102));
  expect(s().song.bpm).toBe(100);
  frame();
  expect(s().song.bpm).toBe(102);
  expect(edits).toBe(2);
  gesture.edit(bpm(103));
  expect(s().song.bpm).toBe(102);
  frame();
  expect(s().song.bpm).toBe(103);
  frame();
  gesture.edit(bpm(104));
  expect(s().song.bpm).toBe(104);
});

test('todo el gesto es un paso de deshacer, y al acabar no se pierde lo pendiente', () => {
  gesture.begin();
  gesture.edit(bpm(100));
  gesture.edit(bpm(140));
  gesture.end();
  expect(s().song.bpm).toBe(140);
  expect(gesture.active()).toBe(false);
  s().undo();
  expect(s().song.bpm).toBe(120);
  expect(s().canUndo).toBe(false);
});

test('fuera de un gesto no edita, y un cuadro atrasado no hace nada', () => {
  gesture.edit(bpm(100));
  expect(s().song.bpm).toBe(120);
  gesture.begin();
  gesture.edit(bpm(100));
  gesture.end();
  frame();
  expect(edits).toBe(1);
});

test('solo hay un gesto a la vez: empezar otro acaba el anterior', () => {
  const other = createEditGesture(store, { request: () => 1, cancel: () => {} }, 'roll');
  gesture.begin();
  gesture.edit(bpm(100));
  expect(gestureView()).toBe('pattern');
  other.begin();
  expect(gestureView()).toBe('roll');
  expect(gesture.active()).toBe(false);
  other.edit(bpm(110));
  gesture.end();
  expect(other.active()).toBe(true);
  other.end();
  expect(gestureView()).toBeNull();
  s().undo();
  expect(s().song.bpm).toBe(100);
});

test('empezar otro sin acabar el anterior los deja en dos pasos', () => {
  gesture.begin();
  gesture.edit(bpm(100));
  gesture.begin();
  gesture.edit(bpm(110));
  gesture.end();
  s().undo();
  expect(s().song.bpm).toBe(100);
});

test('un gesto sin cambios no deja rastro', () => {
  gesture.begin();
  gesture.end();
  gesture.end();
  expect(s().canUndo).toBe(false);
  s().edit(bpm(90));
  s().undo();
  expect(s().song.bpm).toBe(120);
});
