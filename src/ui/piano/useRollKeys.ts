import { type KeyboardEvent, type RefObject, useEffect, useLayoutEffect, useRef } from 'react';
import { createNote } from '../../song/factory';
import { clampMove, moveNotes, nextNoteStart, removeNotes } from '../../song/notes';
import { useStudio } from '../../song/store';
import { type Note, type Pattern, TICKS_PER_STEP, type Track } from '../../song/types';
import { gestureView, useEditGesture } from '../editGesture';
import { previewEdit } from '../notePreview';
import { trackLanes } from './geometry';
import { noteLength } from './rollView';

interface RollKeysOptions {
  root: RefObject<HTMLElement | null>;
  track: Track;
  patternId: string;
  ticks: number;
  velocity: number;
  selected: ReadonlySet<string>;
  onSelect: (ids: ReadonlySet<string>) => void;
}

const OCTAVE = 12;

/** Una flecha pulsada: las notas como estaban y cuánto se han movido desde entonces. */
interface Held {
  key: string;
  group: Note[];
  ticks: number;
  pitch: number;
}

/** El teclado en el piano roll. Solo actúa con el foco dentro de él. */
export function useRollKeys({ root, track, patternId, ticks, velocity, selected, onSelect }: RollKeysOptions) {
  /** Nota que debe recibir el foco en cuanto se dibuje. */
  const wanted = useRef<string | null>(null);

  const focusNote = (id: string) =>
    root.current?.querySelector<HTMLElement>(`[data-note="${CSS.escape(id)}"]`)?.focus();
  useLayoutEffect(() => {
    if (wanted.current === null) return;
    const id = wanted.current;
    wanted.current = null;
    focusNote(id);
  });

  const trackNotes = () =>
    useStudio.getState().song.patterns.find((p) => p.id === patternId)?.notes.filter((n) => n.trackId === track.id) ?? [];
  const edit = (recipe: (pattern: Pattern) => void) =>
    useStudio.getState().edit((song) => {
      const pattern = song.patterns.find((p) => p.id === patternId);
      if (pattern) recipe(pattern);
    });
  // Directas del almacén: al encadenar teclas, lo dibujado puede ir un paso por detrás.
  const inOrder = () => [...trackNotes()].sort((a, b) => a.start - b.start || b.pitch - a.pitch);
  const chosen = () => inOrder().filter((n) => selected.has(n.id));
  const choose = (note: Note | undefined) => {
    if (!note) return false;
    onSelect(new Set([note.id]));
    focusNote(note.id);
    return true;
  };

  const add = () => {
    const last = chosen().at(-1);
    const start = nextNoteStart(trackNotes(), chosen(), ticks);
    if (start === null) return;
    const base = track.kit ? useStudio.getState().selectedHit : track.basePitch;
    const note = createNote({
      trackId: track.id,
      start,
      length: Math.min(noteLength.get(), ticks - start),
      pitch: last?.pitch ?? base,
      velocity,
    });
    edit((pattern) => void pattern.notes.push(note));
    onSelect(new Set([note.id]));
    wanted.current = note.id;
    previewEdit(track.id, note.pitch, velocity);
  };

  const held = useRef<Held | null>(null);
  const gesture = useEditGesture('roll', () => void (held.current = null));
  /** Suelta la flecha pulsada: ahí acaba su paso de deshacer. */
  const release = () => {
    if (held.current === null) return;
    held.current = null;
    gesture.end();
  };
  useEffect(() => {
    const onKeyUp = (event: globalThis.KeyboardEvent) => {
      if (event.key === held.current?.key) release();
    };
    window.addEventListener('keyup', onKeyUp, true);
    return () => window.removeEventListener('keyup', onKeyUp, true);
  }, []);

  const move = (key: string, dTicks: number, dPitch: number, focused: string | undefined) => {
    if (held.current === null) {
      gesture.begin();
      held.current = { key, group: chosen(), ticks: 0, pitch: 0 };
    }
    const current = held.current;
    const { group } = current;
    const by = clampMove(group, current.ticks + dTicks, current.pitch + dPitch, trackLanes(track), ticks);
    if (by.ticks === current.ticks && by.pitch === current.pitch) return;
    const heard = group.find((n) => n.id === focused) ?? group[0]!;
    if (by.pitch !== current.pitch) previewEdit(track.id, heard.pitch + by.pitch, heard.velocity);
    Object.assign(current, by);
    gesture.edit((song) => {
      const pattern = song.patterns.find((p) => p.id === patternId);
      if (pattern) moveNotes(pattern, group, by.ticks, by.pitch);
    });
    requestAnimationFrame(() =>
      root.current
        ?.querySelector(`[data-note="${CSS.escape(heard.id)}"]`)
        ?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }),
    );
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const arrow = event.key.startsWith('Arrow');
    // Con Cmd pulsado, macOS no avisa al soltar las demás teclas.
    if (!event.repeat || event.metaKey || event.ctrlKey) release();
    // Otro gesto ha empezado y ha terminado el de la flecha.
    if (!gesture.active()) held.current = null;
    if (event.altKey) return;
    // Mientras se arrastra con el ratón, el teclado espera: partiría el paso de deshacer.
    if (gestureView() !== null && held.current === null) {
      if (arrow) event.preventDefault();
      return;
    }
    if (event.metaKey || event.ctrlKey) {
      if (event.key.toLowerCase() !== 'a') return;
      event.preventDefault();
      onSelect(new Set(trackNotes().map((n) => n.id)));
      return;
    }
    const focused = (event.target as Element).closest<HTMLElement>('[data-note]')?.dataset.note;
    const any = chosen().length > 0;
    const up = track.kit ? -1 : 1;
    const jump = event.shiftKey && !track.kit ? OCTAVE : 1;

    switch (event.key) {
      case 'Tab': {
        if (focused === undefined) return;
        const all = inOrder();
        const at = all.findIndex((n) => n.id === focused);
        // En los extremos, el tabulador sale del piano roll como siempre.
        if (!choose(all[at + (event.shiftKey ? -1 : 1)])) return;
        break;
      }
      case 'Escape':
        onSelect(new Set());
        root.current?.focus({ preventScroll: true });
        break;
      case 'Delete':
      case 'Backspace':
        if (any && !event.repeat) {
          edit((pattern) => removeNotes(pattern, selected));
          onSelect(new Set());
          root.current?.focus({ preventScroll: true });
        }
        break;
      case 'Enter':
        if (!event.repeat) add();
        break;
      case 'ArrowLeft':
      case 'ArrowRight':
      case 'ArrowUp':
      case 'ArrowDown': {
        // Repetida sin empezar aquí: eligió una nota al pulsarla, o su gesto ya acabó.
        if (event.repeat && held.current?.key !== event.key) break;
        const forward = event.key === 'ArrowRight' || event.key === 'ArrowDown';
        if (!any) choose(inOrder().at(forward ? 0 : -1));
        else if (event.key === 'ArrowLeft') move(event.key, -TICKS_PER_STEP, 0, focused);
        else if (event.key === 'ArrowRight') move(event.key, TICKS_PER_STEP, 0, focused);
        else move(event.key, 0, (event.key === 'ArrowUp' ? 1 : -1) * up * jump, focused);
        break;
      }
      default:
        return;
    }
    event.preventDefault();
  };

  return { onKeyDown, release };
}
