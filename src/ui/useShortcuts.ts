import { useEffect, useRef } from 'react';
import { isDrumKind, type Track } from '../song/types';

type PianoTrack = Pick<Track, 'id' | 'kind' | 'basePitch'>;

export interface ShortcutActions {
  /** Espacio: reproducir, pausar o reanudar. */
  toggle(): void;
  /** Mayús + Espacio: parar y volver al principio. */
  stop(): void;
  undo(): void;
  redo(): void;
  save(): void;
  saveAs(): void;
  open(): void;
  selectedTrack(): PianoTrack;
  preview(trackId: string, pitch: number): void;
  previewOff(): void;
}

// Semitono de cada tecla desde el Do de la pista, con las dos filas de FL Studio.
const PIANO_KEYS = new Map(
  (
    'KeyZ KeyS KeyX KeyD KeyC KeyV KeyG KeyB KeyH KeyN KeyJ KeyM ' +
    'KeyQ Digit2 KeyW Digit3 KeyE KeyR Digit5 KeyT Digit6 KeyY Digit7 KeyU ' +
    'KeyI Digit9 KeyO Digit0 KeyP'
  )
    .split(' ')
    .map((code, semitone) => [code, semitone]),
);
const DRUM_KEYS = new Map(
  'KeyZ KeyX KeyC KeyV KeyB KeyN KeyM Comma'.split(' ').map((code, row) => [code, row]),
);

/** Altura (o fila del kit, en batería) que toca una tecla física; null si no es del piano. */
export function pianoPitch(code: string, track: Pick<Track, 'kind' | 'basePitch'>): number | null {
  if (isDrumKind(track.kind)) return DRUM_KEYS.get(code) ?? null;
  const semitone = PIANO_KEYS.get(code);
  return semitone === undefined ? null : Math.floor(track.basePitch / 12) * 12 + semitone;
}

const NOT_TEXT = ['button', 'checkbox', 'color', 'file', 'image', 'radio', 'range', 'reset', 'submit'];
export const TEXT_FIELD = `input${NOT_TEXT.map((type) => `:not([type="${type}"])`).join('')}, textarea, [contenteditable]:not([contenteditable="false"])`;
/** Controles que usan el espacio y las letras para lo suyo. */
const OWN_KEYS = 'select, [role="menu"], [role="listbox"], [role="combobox"], dialog, [role="dialog"], [role="alertdialog"]';

/** Zonas donde el espacio hace otra cosa (escuchar un sonido) y no reproduce la canción. */
const OWN_SPACE = '[data-own-space]';

function within(target: EventTarget | null, selector: string): boolean {
  return target instanceof Element && target.closest(selector) !== null;
}

/** Escucha los atajos del estudio; devuelve cómo dejar de hacerlo. */
export function attachShortcuts(target: Window, actions: ShortcutActions): () => void {
  let held: string | null = null;

  const release = () => {
    if (held === null) return;
    held = null;
    actions.previewOff();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const { code } = event;
    const command = event.metaKey || event.ctrlKey;
    // En macOS, con Cmd pulsado no llega el keyup de las demás teclas.
    if (command || event.altKey) release();
    if (event.defaultPrevented || event.isComposing) return;

    // Un diálogo modal tiene la atención: detrás de él no actúa ningún atajo.
    if (target.document.querySelector('dialog[open]')) {
      if (command && !event.altKey && (code === 'KeyS' || code === 'KeyO')) event.preventDefault();
      return;
    }

    if (command && !event.altKey) {
      if (code === 'KeyS') {
        event.preventDefault();
        if (!event.repeat) (event.shiftKey ? actions.saveAs : actions.save)();
      } else if (code === 'KeyO' && !event.shiftKey) {
        event.preventDefault();
        if (!event.repeat) actions.open();
      } else if (code === 'KeyZ' && !within(event.target, `${TEXT_FIELD}, ${OWN_KEYS}`)) {
        event.preventDefault();
        if (event.shiftKey) actions.redo();
        else actions.undo();
      }
      return;
    }
    if (command || event.altKey || within(event.target, `${TEXT_FIELD}, ${OWN_KEYS}`)) return;

    if (code === 'Space') {
      if (within(event.target, OWN_SPACE)) return;
      event.preventDefault();
      if (!event.repeat) (event.shiftKey ? actions.stop : actions.toggle)();
      return;
    }
    const track = actions.selectedTrack();
    const pitch = pianoPitch(code, track);
    if (pitch === null) return;
    event.preventDefault();
    if (event.repeat) return;
    held = code;
    actions.preview(track.id, pitch);
  };

  const onKeyUp = (event: KeyboardEvent) => {
    if (event.code === held) release();
    // Los botones se pulsan al soltar el espacio: aquí ya sirvió para reproducir.
    if (event.code === 'Space' && !within(event.target, `${TEXT_FIELD}, ${OWN_KEYS}, ${OWN_SPACE}`)) {
      event.preventDefault();
    }
  };

  target.addEventListener('keydown', onKeyDown);
  // En captura: ningún componente puede quedarse con el aviso y dejar la nota pegada.
  target.addEventListener('keyup', onKeyUp, true);
  target.addEventListener('blur', release);
  return () => {
    target.removeEventListener('keydown', onKeyDown);
    target.removeEventListener('keyup', onKeyUp, true);
    target.removeEventListener('blur', release);
    release();
  };
}

export function useShortcuts(actions: ShortcutActions): void {
  const latest = useRef(actions);
  useEffect(() => {
    latest.current = actions;
  });
  useEffect(
    () =>
      attachShortcuts(window, {
        toggle: () => latest.current.toggle(),
        stop: () => latest.current.stop(),
        undo: () => latest.current.undo(),
        redo: () => latest.current.redo(),
        save: () => latest.current.save(),
        saveAs: () => latest.current.saveAs(),
        open: () => latest.current.open(),
        selectedTrack: () => latest.current.selectedTrack(),
        preview: (trackId, pitch) => latest.current.preview(trackId, pitch),
        previewOff: () => latest.current.previewOff(),
      }),
    [],
  );
}
