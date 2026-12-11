import { type PointerEvent, type RefObject, useRef, useState } from 'react';
import { createNote } from '../../song/factory';
import { clampMove, moveNotes, removeNotes, resizeNotes } from '../../song/notes';
import { useStudio } from '../../song/store';
import { type Note, type Pattern, TICKS_PER_STEP } from '../../song/types';
import { useEditGesture } from '../editGesture';
import { isMac, isSecondaryClick } from '../keys';
import { previewEdit } from '../notePreview';
import { pitchToY, type RollGeometry, snap, snapDown, tickToX, xToTick, yToPitch } from './geometry';
import { KEYS_WIDTH, RULER_HEIGHT } from './layout';
import { noteLength } from './rollView';

/** Rejilla con Alt. */
const FINE = 6;
/** Lo que hay que mover el ratón para que cuente como arrastre, en px. */
const SLOP = 4;
/** Desplazamiento al arrastrar más allá del borde: px por cuadro, como mucho. */
const SCROLL_SPEED = 12;

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

type Gesture =
  | { kind: 'move'; grabbed: Note; originals: Note[]; pitch: number }
  | { kind: 'resize'; grabbed: Note; originals: Note[] }
  | { kind: 'add'; note: Note }
  | { kind: 'select'; base: ReadonlySet<string> };

type Drag = Gesture & {
  pointerId: number;
  /** Dónde empezó, en px del contenido. */
  x: number;
  y: number;
  movedX: boolean;
  /** Último aviso del ratón, para repetirlo al desplazarse la vista. */
  last: { clientX: number; clientY: number; altKey: boolean };
};

interface RollPointerOptions {
  /** Lo que se desplaza y, dentro, la zona de las notas. */
  scroller: RefObject<HTMLElement | null>;
  lanes: RefObject<HTMLElement | null>;
  geometry: RollGeometry;
  trackId: string;
  patternId: string;
  /** Final del patrón. */
  ticks: number;
  /** Alto de la franja que tapa la parte de abajo. */
  bottom: number;
  velocity: number;
  selected: ReadonlySet<string>;
  onSelect: (ids: ReadonlySet<string>) => void;
}

/** El ratón en el piano roll: poner, mover, alargar, borrar y elegir notas. */
export function useRollPointer({ scroller, lanes, geometry, trackId, patternId, ticks, bottom, velocity, selected, onSelect }: RollPointerOptions) {
  const drag = useRef<Drag | null>(null);
  const scrolling = useRef(0);
  const [marquee, setMarquee] = useState<Box | null>(null);

  const reset = () => {
    drag.current = null;
    cancelAnimationFrame(scrolling.current);
    setMarquee(null);
  };
  const gesture = useEditGesture('roll', reset);

  const trackNotes = () =>
    useStudio.getState().song.patterns.find((p) => p.id === patternId)?.notes.filter((n) => n.trackId === trackId) ?? [];
  const edit = (recipe: (pattern: Pattern) => void) =>
    gesture.edit((song) => {
      const pattern = song.patterns.find((p) => p.id === patternId);
      if (pattern) recipe(pattern);
    });
  const position = (point: { clientX: number; clientY: number }) => {
    const rect = lanes.current!.getBoundingClientRect();
    return { x: point.clientX - rect.left, y: point.clientY - rect.top };
  };

  /** Lleva el arrastre hasta donde está el ratón. */
  const track = () => {
    const current = drag.current;
    if (!current) return;
    const { x, y } = position(current.last);
    const grid = current.last.altKey ? FINE : TICKS_PER_STEP;
    if (Math.abs(x - current.x) >= SLOP) current.movedX = true;
    const dx = current.movedX ? xToTick(x - current.x, geometry) : 0;

    switch (current.kind) {
      case 'move': {
        const { grabbed, originals } = current;
        const wanted = dx === 0 ? 0 : snap(grabbed.start + dx, grid) - grabbed.start;
        const steps = yToPitch(y, geometry) - yToPitch(current.y, geometry);
        const by = clampMove(originals, wanted, steps, geometry.lanes, ticks, grid);
        const pitch = grabbed.pitch + by.pitch;
        edit((pattern) => moveNotes(pattern, originals, by.ticks, by.pitch));
        if (pitch !== current.pitch) previewEdit(trackId, pitch, grabbed.velocity);
        current.pitch = pitch;
        break;
      }
      case 'resize': {
        if (!current.movedX) break;
        const { grabbed, originals } = current;
        const end = grabbed.start + grabbed.length;
        const wanted = Math.max(snap(end + dx, grid), snapDown(grabbed.start, grid) + grid);
        edit((pattern) => resizeNotes(pattern, originals, wanted - end, ticks));
        break;
      }
      case 'add': {
        if (!current.movedX) break;
        const { note } = current;
        // Hasta la casilla en la que está el ratón, entera.
        const end = Math.max(snapDown(xToTick(x, geometry), grid) + grid, note.start + grid);
        edit((pattern) => resizeNotes(pattern, [note], end - note.start - note.length, ticks));
        break;
      }
      case 'select': {
        const box = { x: Math.min(x, current.x), y: Math.min(y, current.y), width: Math.abs(x - current.x), height: Math.abs(y - current.y) };
        setMarquee(box);
        const inside = trackNotes().filter((n) => {
          const left = tickToX(n.start, geometry);
          const top = pitchToY(n.pitch, geometry);
          return (
            left < box.x + box.width &&
            left + tickToX(n.length, geometry) > box.x &&
            top < box.y + box.height &&
            top + geometry.laneHeight > box.y
          );
        });
        onSelect(new Set([...current.base, ...inside.map((n) => n.id)]));
        break;
      }
    }
  };

  /** Con el ratón fuera de la vista, la vista lo sigue. */
  const follow = () => {
    const current = drag.current;
    const view = scroller.current;
    if (!current || !view) return;
    const rect = view.getBoundingClientRect();
    const past = (value: number, low: number, high: number) =>
      Math.max(-SCROLL_SPEED, Math.min(SCROLL_SPEED, value < low ? (value - low) / 2 : value > high ? (value - high) / 2 : 0));
    const vertical = current.kind === 'move' || current.kind === 'select';
    const { clientX, clientY } = current.last;
    const left = past(clientX, rect.left + KEYS_WIDTH, rect.left + view.clientWidth);
    const top = vertical ? past(clientY, rect.top + RULER_HEIGHT, rect.top + view.clientHeight - bottom) : 0;
    if (left !== 0 || top !== 0) {
      const before = [view.scrollLeft, view.scrollTop].join();
      view.scrollLeft += left;
      view.scrollTop += top;
      if ([view.scrollLeft, view.scrollTop].join() !== before) track();
    }
    scrolling.current = requestAnimationFrame(follow);
  };

  const start = (event: PointerEvent, what: Gesture) => {
    const { clientX, clientY, altKey, pointerId } = event;
    lanes.current?.setPointerCapture?.(pointerId);
    drag.current = { ...what, ...position(event), pointerId, movedX: false, last: { clientX, clientY, altKey } };
    // También al elegir: así acaba si la ventana pierde el foco. Sin ediciones no deja rastro.
    gesture.begin();
    scrolling.current = requestAnimationFrame(follow);
  };

  const finish = () => {
    const current = drag.current;
    if (!current) return;
    gesture.end();
    reset();
    // La próxima nota durará lo mismo que la que se acaba de poner o alargar.
    const id = current.kind === 'add' ? current.note.id : current.kind === 'resize' ? current.grabbed.id : null;
    const used = current.movedX ? trackNotes().find((n) => n.id === id) : undefined;
    if (used) noteLength.set(used.length);
  };

  const add = (event: PointerEvent) => {
    const { x, y } = position(event);
    const at = snapDown(Math.max(0, xToTick(x, geometry)), event.altKey ? FINE : TICKS_PER_STEP);
    onSelect(new Set());
    if (at >= ticks) return;
    const note = createNote({
      trackId,
      start: at,
      length: Math.min(noteLength.get(), ticks - at),
      pitch: yToPitch(y, geometry),
      velocity,
    });
    start(event, { kind: 'add', note });
    edit((pattern) => {
      pattern.notes.push({ ...note });
    });
    onSelect(new Set([note.id]));
    previewEdit(trackId, note.pitch, note.velocity);
  };

  const onPointerDown = (event: PointerEvent) => {
    if (drag.current) return;
    const target = event.target as Element;
    const id = target.closest<HTMLElement>('[data-note]')?.dataset.note;
    const note = trackNotes().find((n) => n.id === id);

    if (isSecondaryClick(event)) {
      if (!note) return;
      useStudio.getState().edit((song) => {
        const pattern = song.patterns.find((p) => p.id === patternId);
        if (pattern) removeNotes(pattern, new Set([note.id]));
      });
      return;
    }
    if (event.button !== 0) return;

    // Fuera de macOS, Ctrl + clic también elige varias; en macOS es el clic derecho.
    if (event.shiftKey || (!isMac() && event.ctrlKey)) {
      if (!note) {
        start(event, { kind: 'select', base: selected });
        return;
      }
      const next = new Set(selected);
      if (!next.delete(note.id)) next.add(note.id);
      onSelect(next);
      return;
    }
    if (!note) {
      add(event);
      return;
    }
    const ids = selected.has(note.id) ? selected : new Set([note.id]);
    if (ids !== selected) onSelect(ids);
    const originals = trackNotes().filter((n) => ids.has(n.id));
    if (target.closest('[data-edge]')) start(event, { kind: 'resize', grabbed: note, originals });
    else start(event, { kind: 'move', grabbed: note, originals, pitch: note.pitch });
  };

  return {
    marquee,
    handlers: {
      onPointerDown,
      onPointerMove: (event: PointerEvent) => {
        const current = drag.current;
        if (!current || event.pointerId !== current.pointerId) return;
        current.last = { clientX: event.clientX, clientY: event.clientY, altKey: event.altKey };
        track();
      },
      onPointerUp: finish,
      onPointerCancel: finish,
      onLostPointerCapture: finish,
    },
    /** La vista se ha desplazado: lo que se arrastra sigue bajo el ratón. */
    onScroll: track,
  };
}
