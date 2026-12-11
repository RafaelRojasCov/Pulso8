import { type KeyboardEvent, type RefObject, useLayoutEffect, useRef } from 'react';
import { createNote } from '../../song/factory';
import { clampMove, moveNotes, nextNoteStart, removeNotes } from '../../song/notes';
import { useStudio } from '../../song/store';
import { type Note, type Pattern, TICKS_PER_STEP, type Track } from '../../song/types';
import { tapNote } from '../notePreview';
import { trackLanes } from './geometry';
import { noteLength } from './rollView';

interface RollKeysOptions {
  root: RefObject<HTMLElement | null>;
  track: Track;
  patternId: string;
  ticks: number;
  notes: readonly Note[];
  velocity: number;
  selected: ReadonlySet<string>;
  onSelect: (ids: ReadonlySet<string>) => void;
}

const OCTAVE = 12;

/** El teclado en el piano roll. Solo actúa con el foco dentro de él. */
export function useRollKeys({ root, track, patternId, ticks, notes, velocity, selected, onSelect }: RollKeysOptions) {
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

  const edit = (recipe: (pattern: Pattern) => void) =>
    useStudio.getState().edit((song) => {
      const pattern = song.patterns.find((p) => p.id === patternId);
      if (pattern) recipe(pattern);
    });
  const inOrder = () => [...notes].sort((a, b) => a.start - b.start || b.pitch - a.pitch);
  const chosen = () => inOrder().filter((n) => selected.has(n.id));
  const choose = (note: Note | undefined) => {
    if (!note) return false;
    onSelect(new Set([note.id]));
    focusNote(note.id);
    return true;
  };

  const add = () => {
    const last = chosen().at(-1);
    const start = nextNoteStart(notes, chosen(), ticks);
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
    tapNote(track.id, note.pitch, velocity);
  };

  const move = (dTicks: number, dPitch: number, focused: string | undefined) => {
    const group = chosen();
    const by = clampMove(group, dTicks, dPitch, trackLanes(track), ticks);
    if (by.ticks === 0 && by.pitch === 0) return;
    edit((pattern) => moveNotes(pattern, group, by.ticks, by.pitch));
    const heard = group.find((n) => n.id === focused) ?? group[0]!;
    if (by.pitch !== 0) tapNote(track.id, heard.pitch + by.pitch, heard.velocity);
    requestAnimationFrame(() =>
      root.current
        ?.querySelector(`[data-note="${CSS.escape(heard.id)}"]`)
        ?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }),
    );
  };

  return (event: KeyboardEvent) => {
    if (event.altKey) return;
    if (event.metaKey || event.ctrlKey) {
      if (event.key.toLowerCase() !== 'a') return;
      event.preventDefault();
      onSelect(new Set(notes.map((n) => n.id)));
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
        if (any) {
          edit((pattern) => removeNotes(pattern, selected));
          onSelect(new Set());
          root.current?.focus({ preventScroll: true });
        }
        break;
      case 'Enter':
        add();
        break;
      case 'ArrowLeft':
      case 'ArrowRight':
      case 'ArrowUp':
      case 'ArrowDown': {
        const forward = event.key === 'ArrowRight' || event.key === 'ArrowDown';
        if (!any) choose(inOrder().at(forward ? 0 : -1));
        else if (event.key === 'ArrowLeft') move(-TICKS_PER_STEP, 0, focused);
        else if (event.key === 'ArrowRight') move(TICKS_PER_STEP, 0, focused);
        else move(0, (event.key === 'ArrowUp' ? 1 : -1) * up * jump, focused);
        break;
      }
      default:
        return;
    }
    event.preventDefault();
  };
}
