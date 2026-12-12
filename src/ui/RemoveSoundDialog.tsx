import { useEffect, useId, useRef } from 'react';
import { es } from '../i18n/es';
import type { Preset } from '../song/presets';
import { Button } from './components/Button';
import { fileUi } from './fileUi';
import { userSounds } from './packActions';

const t = es.creator.library;

/** El id en Mis sonidos de un preset propio (`pack:mis-sonidos/<id>`). */
export const ownId = (preset: Preset) => preset.instrument.id.slice(preset.instrument.id.lastIndexOf('/') + 1);

/** Pregunta antes de borrar un sonido de Mis sonidos. */
export function RemoveSoundDialog({ preset, onClose }: { preset: Preset | null; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<Element | null>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const textId = useId();
  const open = preset !== null;

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) {
      opener.current = document.activeElement;
      element.showModal();
      // Lo que no se puede deshacer no lleva el foco de partida.
      cancel.current?.focus();
    } else if (!open && element.open) {
      element.close();
      if (opener.current instanceof HTMLElement && opener.current.isConnected) opener.current.focus();
    }
  }, [open]);

  const remove = async () => {
    if (!preset) return;
    const name = preset.instrument.name;
    onClose();
    if (await userSounds.remove(ownId(preset))) fileUi.notify(t.removed(name));
  };

  return (
    <dialog
      ref={dialog}
      role="alertdialog"
      aria-labelledby={titleId}
      aria-describedby={textId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      className="m-auto w-[28rem] max-w-[90vw] rounded-well border border-edge bg-panel p-6 text-ink backdrop:bg-sunken/70"
    >
      {preset && (
        <>
          <h2 id={titleId} className="text-title font-medium">
            {t.confirmTitle}
          </h2>
          <p id={textId} className="mt-2 text-ink-soft">
            {t.confirmRemove(preset.instrument.name)}
          </p>
          <div className="mt-6 flex justify-end gap-2">
            <Button ref={cancel} onClick={onClose}>
              {t.cancel}
            </Button>
            <Button onClick={() => void remove()}>{t.confirm}</Button>
          </div>
        </>
      )}
    </dialog>
  );
}
