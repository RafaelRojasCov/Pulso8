import { FileAudio } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { es } from '../../i18n/es';
import { PACK_LIMITS } from '../../song/pack';
import { hasExtension } from '../../platform/files';
import { DPCM_RATE_HZ, decodeDpcm } from '../../sound/dpcm';
import { DRUM_DEFAULTS, type DrumParams } from '../../sound/drumSynth';
import { importAudio } from '../../sound/importAudio';
import { files } from '../appSession';
import { Button } from '../components/Button';
import { Knob } from '../components/Knob';
import { Segmented } from '../components/Segmented';
import { backToSynth, DRUM_MODELS, setDrum, setSampleFile, type Draft } from './creatorState';

const t = es.creator.sample;

const WAVE_WIDTH = 384;
const WAVE_HEIGHT = 56;
const DRUM_KNOBS = ['tone', 'punch', 'decay', 'noise'] as const;

const seconds = (value: number) => value.toLocaleString('es', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const reasonOf = (error: unknown) => (error instanceof Error && error.message ? error.message : String(error));

interface SamplePanelProps {
  draft: Draft;
  color: string;
  /** Cambia el borrador a partir del último (la importación tarda); `listen` lo hace sonar. */
  update: (change: (draft: Draft) => Draft, listen?: boolean) => void;
}

/** El sample: sintetizar un golpe con perillas o importar un audio, y su forma de onda. */
export function SamplePanel({ draft, color, update }: SamplePanelProps) {
  const sample = draft.sample!;
  const [mode, setMode] = useState<'synth' | 'file'>(sample.origin);
  const [note, setNote] = useState('');
  const [working, setWorking] = useState(false);
  /** Sube con cada importación: si llega tarde la respuesta de una anterior, se ignora. */
  const turn = useRef(0);

  const chooseFile = async () => {
    const mine = ++turn.current;
    setNote('');
    let file;
    try {
      file = await files.openBinary('audio');
    } catch (error) {
      setNote(t.openFailed(reasonOf(error)));
      return;
    }
    if (!file || turn.current !== mine) return;
    const { name, bytes } = file;
    // Un .dmc ya es un sample del chip: se usa tal cual.
    if (hasExtension(name, 'dmc')) {
      if (bytes.length < 1 || bytes.length > PACK_LIMITS.sampleBytes) {
        setNote(t.dmcSize(bytes.length, PACK_LIMITS.sampleBytes));
        return;
      }
      update((d) => setSampleFile(d, bytes, name), true);
      return;
    }
    setWorking(true);
    setNote(t.importing);
    const result = await importAudio(bytes.slice().buffer);
    if (turn.current !== mine) return;
    setWorking(false);
    if (!result.ok) {
      setNote(result.error);
      return;
    }
    setNote(result.truncated ? es.sampleImport.truncated(seconds(result.seconds)) : '');
    update((d) => setSampleFile(d, result.bytes, name), true);
  };

  const changeMode = (next: 'synth' | 'file') => {
    setMode(next);
    setNote('');
    turn.current++;
    setWorking(false);
    if (next === 'synth') update(backToSynth, true);
  };

  const drum = (change: Partial<DrumParams>, listen = false) =>
    update((d) => setDrum(d, { ...(d.sample?.drum ?? sample.drum), ...change }), listen);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-3">
        <span aria-hidden className="text-ink-soft">
          {t.source}
        </span>
        <Segmented
          label={t.source}
          value={mode}
          options={[
            { value: 'synth', label: t.synth },
            { value: 'file', label: t.file },
          ]}
          onChange={changeMode}
        />
      </div>

      {mode === 'synth' ? (
        <div className="flex flex-wrap items-start gap-x-6 gap-y-4">
          <section aria-labelledby="creator-drum-model" className="flex flex-col gap-2">
            <h3 id="creator-drum-model" className="text-label font-medium text-ink-soft">
              {t.model}
            </h3>
            <Segmented
              label={t.model}
              value={sample.drum.model}
              options={DRUM_MODELS.map((value) => ({ value, label: t.models[value] }))}
              onChange={(model) => update((d) => setDrum(d, DRUM_DEFAULTS[model]), true)}
            />
          </section>
          <div className="flex gap-1">
            {DRUM_KNOBS.map((key) => {
              const value = Math.round(sample.drum[key] * 100);
              return (
                <div key={key} className="flex w-20 flex-col items-center gap-1">
                  <Knob
                    label={t.knobs[key]}
                    tip={(text) => es.creator.knobTip(t.knobs[key], text)}
                    hint={`${t.knobHints[key]} ${es.creator.knobHelp}`}
                    value={value}
                    min={0}
                    max={100}
                    defaultValue={50}
                    format={t.percent}
                    color={color}
                    onBegin={() => {}}
                    onChange={(next) => drum({ [key]: next / 100 })}
                    onEnd={() => drum({}, true)}
                  />
                  <span aria-hidden className="text-label text-ink-soft">
                    {t.knobs[key]}
                  </span>
                  <span aria-hidden className="text-label tabular-nums">
                    {t.percent(value)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <Button icon={FileAudio} disabled={working} onClick={() => void chooseFile()}>
            {t.import}
          </Button>
          <p className="max-w-96 text-label text-ink-soft">{t.importHint}</p>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Wave bytes={sample.bytes} color={color} />
        <div className="flex flex-col gap-0.5 text-label">
          <span className="tabular-nums">{t.info(seconds((sample.bytes.length * 8) / DPCM_RATE_HZ), sample.bytes.length)}</span>
          <span className="text-ink-soft">
            {sample.origin === 'file' ? (sample.fileName ? t.fromFile(sample.fileName) : t.stored) : ''}
          </span>
        </div>
      </div>
      <p role="status" className="min-h-4 text-label font-medium">
        {note}
      </p>
    </div>
  );
}

/** La forma de onda: por columna, del nivel más bajo al más alto del chip. */
function Wave({ bytes, color }: { bytes: Uint8Array; color: string }) {
  const path = useMemo(() => {
    const wave = decodeDpcm(bytes);
    const columns = Math.min(WAVE_WIDTH, wave.length);
    const half = WAVE_HEIGHT / 2;
    let d = '';
    for (let x = 0; x < columns; x++) {
      const from = Math.floor((x * wave.length) / columns);
      const to = Math.max(from + 1, Math.floor(((x + 1) * wave.length) / columns));
      let low = 1;
      let high = -1;
      for (let i = from; i < to; i++) {
        low = Math.min(low, wave[i]!);
        high = Math.max(high, wave[i]!);
      }
      const px = (x * WAVE_WIDTH) / columns + 0.5;
      d += `M${px.toFixed(1)} ${(half - high * (half - 2)).toFixed(1)}V${(half - low * (half - 2) + 1).toFixed(1)}`;
    }
    return d;
  }, [bytes]);
  return (
    <svg
      role="img"
      aria-label={t.wave}
      width={WAVE_WIDTH}
      height={WAVE_HEIGHT}
      viewBox={`0 0 ${WAVE_WIDTH} ${WAVE_HEIGHT}`}
      className="shrink-0 rounded-control bg-sunken"
    >
      <path d={path} stroke={color} strokeWidth={1} fill="none" />
    </svg>
  );
}
