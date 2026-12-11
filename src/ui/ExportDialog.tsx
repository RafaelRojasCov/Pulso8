import { Download } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { type ExportPlan, loadWasmBytes, prepareExport, startExport, type ExportJob } from '../audio/exportClient';
import { es } from '../i18n/es';
import { useStudio } from '../song/store';
import { files } from './appSession';
import { Button } from './components/Button';
import { Segmented } from './components/Segmented';
import { commitEdits } from './commitEdits';
import { fileUi } from './fileUi';

type Rate = 44100 | 48000;
const RATES = ([44100, 48000] as const).map((value) => ({ value, label: es.export.rates[value] }));

/** Lo que se ve y se puede hacer en cada momento. */
type Phase =
  | { kind: 'idle' }
  | { kind: 'working'; fraction: number }
  /** Calculado, pero sin dónde guardarlo todavía: hace falta un clic para el selector. */
  | { kind: 'ready'; bytes: Uint8Array };

const t = es.export;

const isAbort = (error: unknown) => error instanceof DOMException && error.name === 'AbortError';
const isSecurity = (error: unknown) => error instanceof DOMException && error.name === 'SecurityError';
const reasonOf = (error: unknown) => (error instanceof Error && error.message ? error.message : String(error));

/** «6,9» */
function seconds(plan: ExportPlan, rate: number): string {
  const frames = Math.round(((plan.loopTicks * 60) / (plan.bpm * 96)) * rate);
  return (frames / rate).toFixed(1).replace('.', ',');
}

/** El botón Exportar de la barra superior y su diálogo. */
export function ExportDialog() {
  const [open, setOpen] = useState(false);
  const [plan, setPlan] = useState<ExportPlan | null>(null);
  const [rate, setRate] = useState<Rate>(44100);
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
  const [failure, setFailure] = useState<string | null>(null);

  const opener = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const primary = useRef<HTMLButtonElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const job = useRef<ExportJob | null>(null);
  /** Sube con cada exportación y cada cierre: lo que llega de una anterior se ignora. */
  const turn = useRef(0);
  const titleId = useId();
  const progressId = useId();

  const stopJob = () => {
    turn.current += 1;
    job.current?.cancel();
    job.current = null;
  };
  useEffect(() => stopJob, []);

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) {
      element.showModal();
      (primary.current ?? cancel.current)?.focus();
    } else if (!open && element.open) {
      element.close();
      // Safari no da el foco al botón con el clic, así que el navegador no sabe devolvérselo.
      // Tiene que ser ya cerrado el diálogo: con él abierto, lo de fuera no admite el foco.
      opener.current?.focus();
    }
  }, [open]);

  const nothing = plan === null;
  const working = phase.kind === 'working';

  function openDialog() {
    // El texto que se está escribiendo solo entra en la canción al salir del campo.
    commitEdits();
    const { song, selectedPatternId } = useStudio.getState();
    const next = prepareExport(song, selectedPatternId);
    setPlan('error' in next ? null : next);
    setRate(44100);
    setPhase({ kind: 'idle' });
    setFailure(null);
    setOpen(true);
  }

  function closeDialog() {
    stopJob();
    setOpen(false);
  }

  function changeRate(next: Rate) {
    setRate(next);
    // Lo calculado era a otra frecuencia.
    if (phase.kind === 'ready') setPhase({ kind: 'idle' });
  }

  /**
   * Pide dónde guardar. Los navegadores solo abren el selector poco después de un clic: si el
   * cálculo tardó más (`clicked` false), se pasa a «Listo» y se espera a otro clic. El diálogo
   * nativo del escritorio no lo necesita y se abre en el acto.
   */
  async function save(bytes: Uint8Array, mine: number, clicked: boolean): Promise<void> {
    if (!plan) return;
    const needsGesture = files.binaryNeedsGesture ?? true;
    if (!clicked && needsGesture && globalThis.navigator?.userActivation?.isActive === false) {
      setPhase({ kind: 'ready', bytes });
      requestAnimationFrame(() => primary.current?.focus());
      return;
    }
    try {
      const saved = await files.saveBinary(bytes, plan.fileName);
      if (turn.current !== mine) return;
      if (saved) {
        closeDialog();
        fileUi.notify(t.saved(plan.fileName));
      } else {
        // Se canceló el selector: lo calculado se conserva.
        setPhase({ kind: 'ready', bytes });
        requestAnimationFrame(() => primary.current?.focus());
      }
    } catch (error) {
      if (turn.current !== mine) return;
      if (isSecurity(error)) {
        setPhase({ kind: 'ready', bytes });
        requestAnimationFrame(() => primary.current?.focus());
      } else {
        setFailure(t.failed(reasonOf(error)));
        setPhase(phase.kind === 'ready' ? { kind: 'ready', bytes } : { kind: 'idle' });
      }
    }
  }

  async function run() {
    if (!plan || working) return;
    stopJob();
    const mine = turn.current;
    setFailure(null);
    setPhase({ kind: 'working', fraction: 0 });
    try {
      const wasm = await loadWasmBytes();
      if (turn.current !== mine) return;
      const started = startExport(
        { wasm, words: plan.words, loopTicks: plan.loopTicks, bpm: plan.bpm, sampleRate: rate },
        (fraction) => turn.current === mine && setPhase({ kind: 'working', fraction }),
      );
      job.current = started;
      const bytes = await started.result;
      if (turn.current !== mine) return;
      job.current = null;
      await save(bytes, mine, false);
    } catch (error) {
      if (turn.current !== mine || isAbort(error)) return;
      job.current = null;
      setFailure(t.failed(reasonOf(error)));
      setPhase({ kind: 'idle' });
    }
  }

  const percent = phase.kind === 'working' ? Math.round(phase.fraction * 100) : phase.kind === 'ready' ? 100 : 0;
  const status =
    phase.kind === 'working' ? t.working : phase.kind === 'ready' ? `${t.ready}. ${t.readyHint}` : null;

  return (
    <>
      <Button ref={opener} variant="primary" icon={Download} onClick={openDialog}>
        {t.button}
      </Button>
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        onCancel={(event) => {
          // Escape: se cancela por nuestra cuenta, para terminar también el cálculo.
          event.preventDefault();
          closeDialog();
        }}
        className="m-auto w-[30rem] max-w-[90vw] rounded-well border border-edge bg-panel p-6 text-ink backdrop:bg-sunken/70"
      >
        {open && (
          <>
            <h2 id={titleId} className="text-title font-medium">
              {t.title}
            </h2>
            {plan ? (
              <>
                <p className="mt-2 font-medium">{t.summary(plan.patternName, plan.bars, seconds(plan, rate))}</p>
                <p className="mt-2 text-ink-soft">{t.intro}</p>
                <div className="mt-4 flex items-center gap-3">
                  <span className="text-ink-soft">{t.rate}</span>
                  <Segmented label={t.rate} value={rate} options={RATES} onChange={changeRate} />
                </div>
                <div
                  role="progressbar"
                  id={progressId}
                  aria-label={t.progress}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={percent}
                  aria-valuetext={`${percent} %`}
                  className="mt-4 h-2 overflow-hidden rounded-control bg-sunken"
                >
                  <div className="h-full bg-accent transition-[width]" style={{ width: `${percent}%` }} />
                </div>
                <p role="status" className="mt-2 min-h-5 text-ink-soft">
                  {status}
                </p>
                {failure && (
                  <p role="alert" className="mt-1 font-medium">
                    {failure}
                  </p>
                )}
              </>
            ) : (
              <>
                <p className="mt-2 font-medium">{t.nothingTitle}</p>
                <p className="mt-1 text-ink-soft">{t.nothing}</p>
              </>
            )}
            <div className="mt-6 flex justify-end gap-2">
              <Button ref={cancel} onClick={closeDialog}>
                {t.cancel}
              </Button>
              {phase.kind === 'ready' ? (
                <Button ref={primary} variant="primary" onClick={() => void save(phase.bytes, turn.current, true)}>
                  {t.save}
                </Button>
              ) : (
                <Button ref={primary} variant="primary" disabled={nothing || working} onClick={() => void run()}>
                  {t.run}
                </Button>
              )}
            </div>
          </>
        )}
      </dialog>
    </>
  );
}
