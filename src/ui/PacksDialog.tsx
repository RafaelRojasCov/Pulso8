import { PackagePlus, Upload } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { es } from '../i18n/es';
import type { SoundPack } from '../song/pack';
import { Button } from './components/Button';
import { ExportPackForm } from './ExportPackForm';
import { packLibrary, pickAndInstallPack, useUserSounds, usePacks } from './packActions';

const t = es.packs;
const x = es.exportPack;

interface PacksDialogProps {
  open: boolean;
  onClose: () => void;
}

/** «Paquetes de sonidos»: los instalados, con su autor, versión y sonidos; instalar y desinstalar. */
export function PacksDialog({ open, onClose }: PacksDialogProps) {
  const packs = usePacks();
  const mine = useUserSounds();
  const [exporting, setExporting] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  /** El botón que abrió el diálogo: al cerrar, el foco vuelve a él. */
  const opener = useRef<Element | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const titleId = useId();
  const introId = useId();
  const emptyId = useId();
  const mineId = useId();

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) {
      opener.current = document.activeElement;
      setStatus('');
      setConfirming(null);
      setExporting(false);
      element.showModal();
      element.querySelector<HTMLButtonElement>('[data-autofocus]')?.focus();
    } else if (!open && element.open) {
      element.close();
      if (opener.current instanceof HTMLElement) opener.current.focus();
    }
  }, [open]);

  const install = async () => {
    const message = await pickAndInstallPack();
    if (message) setStatus(message);
  };

  /** Al cancelar la pregunta, el foco vuelve a su «Desinstalar». */
  const cancelConfirm = (id: string) => {
    setConfirming(null);
    requestAnimationFrame(() => dialog.current?.querySelector<HTMLButtonElement>(`[data-uninstall="${id}"]`)?.focus());
  };

  /** Vuelve de «Exportar paquete» a la lista, con el foco en el botón que lo abrió. */
  const closeExport = () => {
    setExporting(false);
    requestAnimationFrame(() => dialog.current?.querySelector<HTMLButtonElement>('[data-export]')?.focus());
  };

  const uninstall = async (pack: SoundPack) => {
    setConfirming(null);
    const message = await packLibrary.uninstall(pack.id);
    if (message) setStatus(message);
    // El botón que tenía el foco ya no está: se lleva al de instalar.
    dialog.current?.querySelector<HTMLButtonElement>('[data-autofocus]')?.focus();
  };

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      aria-describedby={introId}
      onCancel={(event) => {
        event.preventDefault();
        if (exporting) closeExport();
        else if (confirming) cancelConfirm(confirming);
        else onClose();
      }}
      className="m-auto w-[34rem] max-w-[90vw] rounded-well border border-edge bg-panel p-6 text-ink backdrop:bg-sunken/70"
    >
      {open && exporting && (
        <ExportPackForm
          sounds={mine}
          titleId={titleId}
          onSaved={(message) => {
            setStatus(message);
            closeExport();
          }}
          onCancel={closeExport}
        />
      )}
      {open && !exporting && (
        <>
          <h2 id={titleId} className="text-title font-medium">
            {t.title}
          </h2>
          <p id={introId} className="mt-2 text-ink-soft">
            {t.intro}
          </p>
          <section aria-labelledby={mineId} className="mt-4 rounded-control border border-line px-4 py-3">
            <div className="flex items-start gap-3">
              <div className="min-w-0 flex-1">
                <h3 id={mineId} className="truncate font-medium">
                  {x.mine}
                </h3>
                {mine.length === 0 ? (
                  <p id={emptyId} className="text-label text-ink-soft">
                    {x.empty}
                  </p>
                ) : (
                  <p className="text-label text-ink-soft">{t.sounds(mine.length)}</p>
                )}
              </div>
              <button
                type="button"
                data-export
                aria-disabled={mine.length === 0 || undefined}
                aria-describedby={mine.length === 0 ? emptyId : undefined}
                onClick={mine.length === 0 ? undefined : () => setExporting(true)}
                className="inline-flex h-9 shrink-0 items-center gap-2 rounded-control bg-raised px-3 font-medium text-ink transition-colors aria-disabled:opacity-40 not-aria-disabled:hover:bg-raised-hover"
              >
                <Upload size={16} aria-hidden />
                {x.button}
              </button>
            </div>
          </section>
          {packs.length === 0 ? (
            <p className="mt-4 rounded-control bg-sunken/40 px-4 py-3 text-ink-soft">{t.empty}</p>
          ) : (
            <ul aria-label={t.list} className="mt-4 flex max-h-[50vh] flex-col gap-2 overflow-y-auto">
              {packs.map((pack) => (
                <li key={pack.id} data-testid={`pack-${pack.id}`} className="rounded-control border border-line px-4 py-3">
                  <div className="flex items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <h3 className="truncate font-medium">{pack.name}</h3>
                      <p className="text-label text-ink-soft">
                        {[t.by(pack.author), t.version(pack.version), t.sounds(pack.sounds.length)].join(' · ')}
                      </p>
                      {pack.description && <p className="mt-1 text-label text-ink-soft">{pack.description}</p>}
                    </div>
                    {confirming !== pack.id && (
                      <button
                        type="button"
                        aria-label={t.uninstallLabel(pack.name)}
                        data-uninstall={pack.id}
                        onClick={() => setConfirming(pack.id)}
                        className="h-8 shrink-0 rounded-control px-3 font-medium text-ink-soft transition-colors hover:bg-raised-hover hover:text-ink"
                      >
                        {t.uninstall}
                      </button>
                    )}
                  </div>
                  {confirming === pack.id && <Confirm pack={pack} onYes={() => void uninstall(pack)} onNo={() => cancelConfirm(pack.id)} />}
                </li>
              ))}
            </ul>
          )}
          <p aria-live="polite" data-testid="packs-status" className="mt-3 min-h-6 text-label text-ink-soft">
            {status}
          </p>
          <div className="mt-3 flex justify-end gap-2">
            <InstallButton onClick={() => void install()} />
            <Button onClick={onClose}>{t.close}</Button>
          </div>
        </>
      )}
    </dialog>
  );
}

function InstallButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      data-autofocus
      onClick={onClick}
      className="inline-flex h-9 shrink-0 items-center gap-2 rounded-control bg-raised px-3 font-medium text-ink transition-colors hover:bg-raised-hover"
    >
      <PackagePlus size={16} aria-hidden />
      {t.install}
    </button>
  );
}

/** Pregunta antes de desinstalar; el foco va a la respuesta. */
function Confirm({ pack, onYes, onNo }: { pack: SoundPack; onYes: () => void; onNo: () => void }) {
  const yes = useRef<HTMLButtonElement>(null);
  const textId = useId();
  useEffect(() => yes.current?.focus(), []);
  return (
    <div role="group" aria-labelledby={textId} className="mt-3 rounded-control bg-sunken/40 p-3">
      <p id={textId}>{t.confirmUninstall(pack.name)}</p>
      <div className="mt-2 flex justify-end gap-2">
        <Button ref={yes} onClick={onYes}>
          {t.confirm}
        </Button>
        <Button onClick={onNo}>{t.cancel}</Button>
      </div>
    </div>
  );
}
