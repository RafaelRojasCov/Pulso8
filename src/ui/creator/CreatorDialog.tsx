import { ChevronDown, ChevronRight, CircleAlert, Dices, Play, Save, Trash2 } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { usePlayback } from '../../audio/playback';
import { es } from '../../i18n/es';
import { applySound } from '../../song/applyPreset';
import { base64ToBytes } from '../../song/base64';
import { slugify } from '../../song/pack';
import { DRUM_GROUPS, findPreset, libraryPresets, sameSound, type PresetCategory } from '../../song/presets';
import { SAMPLES } from '../../song/samples';
import { useStudio, type StudioState } from '../../song/store';
import type { Instrument, Song, TrackKind } from '../../song/types';
import { templatesFor } from '../../sound/templates';
import { SOUND_TYPES, TYPE_CATEGORIES, TYPE_KIND, type SoundType } from '../../sound/types';
import { Button } from '../components/Button';
import { Knob } from '../components/Knob';
import { Segmented } from '../components/Segmented';
import { Select } from '../components/Select';
import { Tooltip } from '../components/Tooltip';
import { fileUi } from '../fileUi';
import { KIND_COLOR } from '../kinds';
import { userSounds } from '../packActions';
import { pitchName } from '../piano/geometry';
import {
  applyTemplate,
  changeType,
  defaultPitch,
  draftFromSound,
  draftInput,
  draftSound,
  editMacro,
  newDraft,
  PITCH_RANGE,
  randomize,
  setCategory,
  setGroup,
  setKnob,
  setName,
  setPitch,
  type Draft,
} from './creatorState';
import { MacroEditor } from './MacroEditor';
import { closeCreator, type CreatorSource, useCreator } from './openCreator';
import { previewSound, silentTrack, stopPreview } from './previewSound';
import { SamplePanel } from './SamplePanel';
import { ShapeKnobs } from './ShapeKnobs';

const t = es.creator;

/** Adónde va **Aplicar a la pista**: lo mismo que **Usar** en la biblioteca. */
interface Target {
  trackId: string;
  /** Fila del kit, en batería. */
  hit?: number;
  /** El sonido era el propio del patrón: se vuelve a escribir ahí. */
  onlyThisPattern: boolean;
}

/** Con qué empieza el creador, según desde dónde se abrió. */
export interface CreatorStart {
  draft: Draft;
  target: Target | null;
  /** Al guardar se actualiza este sonido de Mis sonidos; null: se añade uno nuevo. */
  editId: string | null;
  /** El id del instrumento al aplicarlo a una pista. */
  instrumentId: string;
  title: string;
}

const TYPE_OF_KIND: Record<TrackKind, SoundType> = { pulse: 'melodia', triangle: 'bajo', noise: 'ruido', dpcm: 'sample' };

/** Los bytes de un sample: los de la canción, los que trae el sonido o los de Pulso8. */
function sampleBytes(sampleId: string | undefined, ...sources: Array<Record<string, string> | undefined>): Uint8Array | null {
  if (sampleId === undefined) return null;
  for (const source of sources) {
    const data = source?.[sampleId];
    if (data !== undefined) return base64ToBytes(data);
  }
  return SAMPLES[sampleId] ?? null;
}

/** La pista elegida como destino de **Aplicar a la pista**. */
function selectedTarget(state: Pick<StudioState, 'song' | 'selectedTrackId' | 'selectedHit'>): Target | null {
  const track = state.song.tracks.find((tr) => tr.id === state.selectedTrackId);
  if (!track) return null;
  return { trackId: track.id, hit: track.kit ? state.selectedHit : undefined, onlyThisPattern: false };
}

export function startCreator(
  source: CreatorSource,
  state: Pick<StudioState, 'song' | 'selectedTrackId' | 'selectedHit' | 'selectedPatternId'> = useStudio.getState(),
): CreatorStart {
  const selected = selectedTarget(state);
  const fresh = (): CreatorStart => {
    const kind = state.song.tracks.find((tr) => tr.id === state.selectedTrackId)?.kind;
    return { draft: newDraft(kind ? TYPE_OF_KIND[kind] : 'melodia'), target: selected, editId: null, instrumentId: 'creador', title: t.title };
  };

  if (source.kind === 'edit') {
    const sound = userSounds.get(source.id);
    if (!sound) return fresh();
    const draft = draftFromSound({ ...sound, sample: sound.sample ? base64ToBytes(sound.sample) : null });
    return { draft, target: selected, editId: sound.id, instrumentId: sound.presetId, title: t.titleEdit(sound.instrument.name) };
  }

  if (source.kind === 'copy') {
    const preset = findPreset(source.presetId);
    if (!preset) return fresh();
    const draft = draftFromSound({ ...preset, sample: sampleBytes(preset.instrument.sampleId, preset.samples) });
    return { draft: { ...draft, name: userSounds.copyName(preset.instrument.name) }, target: selected, editId: null, instrumentId: 'creador', title: t.title };
  }

  if (source.kind === 'track') {
    const track = state.song.tracks.find((tr) => tr.id === source.trackId);
    if (!track) return fresh();
    let instrument: Instrument | null;
    let pitch = track.basePitch;
    let hit: number | undefined;
    let override = false;
    if (track.kit) {
      // En batería, el golpe elegido si la pista lo está; si no, el primero.
      hit = state.selectedTrackId === track.id ? Math.min(state.selectedHit, track.kit.length - 1) : 0;
      const drum = track.kit[hit]!;
      instrument = drum.instrument;
      pitch = drum.pitch;
    } else {
      const pattern = state.song.patterns.find((p) => p.id === state.selectedPatternId);
      override = pattern?.overrides[track.id] !== undefined;
      instrument = pattern?.overrides[track.id] ?? track.instrument;
    }
    if (!instrument) return fresh();
    // Si es un sonido de la biblioteca, se sabe su categoría y apartado.
    const known = libraryPresets().find((p) => sameSound(p.instrument, instrument));
    const draft = draftFromSound({
      instrument,
      category: known?.category,
      group: known?.group,
      pitch,
      sample: sampleBytes(instrument.sampleId, state.song.samples, known?.samples),
    });
    return {
      draft,
      target: { trackId: track.id, hit, onlyThisPattern: override },
      editId: null,
      instrumentId: instrument.id,
      title: t.title,
    };
  }

  return fresh();
}

/** La perilla de la altura: nota en pulso y triángulo; en ruido, de grave a agudo (el índice al revés). */
function pitchKnob(draft: Draft) {
  const kind = TYPE_KIND[draft.type];
  const { min, max } = PITCH_RANGE[kind];
  const flip = kind === 'noise';
  return {
    kind,
    min,
    max,
    value: flip ? max - draft.pitch : draft.pitch,
    from: (value: number) => (flip ? max - value : value),
    format: (value: number) => (kind === 'pulse' || kind === 'triangle' ? pitchName(value) : t.level(value)),
  };
}

/** El creador de sonidos: un diálogo que se abre con `openCreator`. */
export function CreatorDialog() {
  const source = useCreator((s) => s.source);
  const session = useCreator((s) => s.session);
  const dialog = useRef<HTMLDialogElement>(null);
  /** Lo que tenía el foco al abrir: al cerrar, vuelve ahí. */
  const opener = useRef<Element | null>(null);
  const titleId = useId();
  const open = source !== null;

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) {
      opener.current = document.activeElement;
      element.showModal();
      element.querySelector<HTMLElement>('[role="radiogroup"] [aria-checked="true"]')?.focus();
    } else if (!open && element.open) {
      element.close();
      if (opener.current instanceof HTMLElement && opener.current.isConnected) opener.current.focus();
    }
  }, [open, session]);

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        closeCreator();
      }}
      className="m-auto max-h-[92vh] w-[54rem] max-w-[94vw] overflow-y-auto rounded-well border border-edge bg-panel p-6 text-ink backdrop:bg-sunken/70"
    >
      {source && <CreatorBody key={session} source={source} titleId={titleId} />}
    </dialog>
  );
}

function CreatorBody({ source, titleId }: { source: CreatorSource; titleId: string }) {
  const [start] = useState(() => startCreator(source));
  const [draft, setDraft] = useState(start.draft);
  const latest = useRef(draft);
  latest.current = draft;
  const [advanced, setAdvanced] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [customGroup, setCustomGroup] = useState(draft.group !== undefined && !DRUM_GROUPS.includes(draft.group));
  const nameInput = useRef<HTMLInputElement>(null);
  const nameId = useId();
  const nameErrorId = useId();
  const introId = useId();
  const tracks = useStudio((s) => s.song.tracks);
  // Con la canción sonando no se escucha: ocuparía su pista (`previewSound` da 'busy').
  const busy = usePlayback().playing;

  useEffect(() => stopPreview, []);

  const kind = TYPE_KIND[draft.type];
  const color = KIND_COLOR[kind];
  const { target } = start;
  const targetTrack = target ? tracks.find((tr) => tr.id === target.trackId) : undefined;
  const fits = targetTrack?.kind === kind;
  const fitting = tracks.filter((tr) => tr.kind === kind).map((tr) => tr.name);
  const hitName = targetTrack?.kit && target?.hit !== undefined ? targetTrack.kit[target.hit]?.name : undefined;
  const targetName = targetTrack ? (hitName ? `${targetTrack.name} · ${hitName}` : targetTrack.name) : '';
  const silent = silentTrack({ tracks } as Pick<Song, 'tracks'>, kind, target?.trackId);

  /** Hace sonar el borrador tal como está ahora. */
  const listen = () => {
    const current = latest.current;
    const { instrument, samples } = draftSound(current, start.instrumentId);
    previewSound(instrument, current.pitch, samples, start.target?.trackId);
  };

  const update = (change: (d: Draft) => Draft, sound = false) => {
    const next = change(latest.current);
    latest.current = next;
    setDraft(next);
    setFailure(null);
    if (sound) listen();
  };

  const close = () => closeCreator();

  const save = async () => {
    if (saving) return;
    if (!draft.name.trim()) {
      setNameError(t.nameRequired);
      nameInput.current?.focus();
      return;
    }
    setSaving(true);
    const input = draftInput(draft);
    const result = start.editId ? await userSounds.update(start.editId, input) : await userSounds.add(input);
    setSaving(false);
    if (result.ok) {
      close();
      fileUi.notify(result.message);
      return;
    }
    if (result.reason === 'name') {
      setNameError(result.error);
      nameInput.current?.focus();
    } else {
      setFailure(result.error);
    }
  };

  const apply = () => {
    if (!target || !fits) return;
    if (!draft.name.trim()) {
      setNameError(t.nameRequired);
      nameInput.current?.focus();
      return;
    }
    const id = start.instrumentId === 'creador' ? `creador-${slugify(draft.name)}` : start.instrumentId;
    const { instrument, samples } = draftSound(draft, id);
    stopPreview();
    if (!applySound({ instrument, pitch: draft.pitch, samples }, target)) return;
    close();
    fileUi.notify(es.sounds.applied(instrument.name, targetName));
  };

  const remove = async () => {
    if (!start.editId) return;
    const name = userSounds.get(start.editId)?.instrument.name ?? draft.name;
    await userSounds.remove(start.editId);
    close();
    fileUi.notify(t.library.removed(name));
  };

  const categories = TYPE_CATEGORIES[draft.type];
  const pitch = pitchKnob(draft);
  const templates = templatesFor(draft.type);
  const groupValue = draft.group === undefined ? (customGroup ? 'otro' : 'none') : DRUM_GROUPS.includes(draft.group) && !customGroup ? draft.group : 'otro';

  return (
    <div className="flex flex-col gap-5">
      <header>
        <h2 id={titleId} className="text-title font-medium">
          {start.title}
        </h2>
        <p id={introId} className="mt-1 text-ink-soft">
          {t.intro}
        </p>
      </header>

      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <div className="flex items-center gap-3">
          <span aria-hidden className="text-ink-soft">
            {t.type}
          </span>
          <Segmented
            label={t.type}
            value={draft.type}
            options={SOUND_TYPES.map((value) => ({ value, label: t.types[value] }))}
            onChange={(type) => {
              setCustomGroup(false);
              setNameError(null);
              update((d) => changeType(d, type), true);
            }}
          />
        </div>
      </div>

      <div className="flex flex-wrap items-start gap-x-6 gap-y-3">
        <div className="flex flex-col gap-1">
          <label htmlFor={nameId} className="text-label text-ink-soft">
            {t.name}
          </label>
          <input
            ref={nameInput}
            id={nameId}
            type="text"
            value={draft.name}
            maxLength={40}
            autoComplete="off"
            spellCheck={false}
            aria-invalid={nameError !== null || undefined}
            aria-describedby={nameError ? nameErrorId : undefined}
            onChange={(event) => {
              setNameError(null);
              update((d) => setName(d, event.target.value));
            }}
            className="h-8 w-64 rounded-control bg-sunken px-2 inset-ring inset-ring-line transition-colors hover:inset-ring-edge focus:inset-ring-edge aria-invalid:inset-ring-2 aria-invalid:inset-ring-ink"
          />
          {nameError && (
            <p id={nameErrorId} className="flex max-w-80 items-start gap-1.5 text-label font-medium">
              <CircleAlert size={14} aria-hidden className="mt-px shrink-0" />
              {nameError}
            </p>
          )}
        </div>
        {categories.length > 1 && (
          <div className="flex flex-col gap-1">
            <span aria-hidden className="text-label text-ink-soft">
              {t.category}
            </span>
            <Select
              label={t.category}
              value={draft.category}
              options={categories.map((value) => ({ value, label: es.sounds.categories[value] }))}
              onChange={(value: PresetCategory) => update((d) => setCategory(d, value))}
              className="w-36"
            />
          </div>
        )}
        {draft.category === 'bateria' && (
          <div className="flex flex-col gap-1">
            <span aria-hidden className="text-label text-ink-soft">
              {t.group}
            </span>
            <div className="flex items-center gap-2">
              <Select
                label={t.group}
                value={groupValue}
                options={[
                  { value: 'none', label: t.groupNone },
                  ...DRUM_GROUPS.map((value) => ({ value, label: es.sounds.groups[value] ?? value })),
                  { value: 'otro', label: t.groupOther },
                ]}
                onChange={(value) => {
                  setCustomGroup(value === 'otro');
                  if (value === 'otro') return;
                  update((d) => setGroup(d, value === 'none' ? undefined : value));
                }}
                className="w-48"
              />
              {groupValue === 'otro' && (
                <input
                  type="text"
                  aria-label={t.groupCustom}
                  placeholder={t.groupCustom}
                  value={draft.group ?? ''}
                  maxLength={40}
                  autoComplete="off"
                  onChange={(event) => update((d) => setGroup(d, event.target.value))}
                  className="h-8 w-44 rounded-control bg-sunken px-2 inset-ring inset-ring-line transition-colors placeholder:text-ink-soft hover:inset-ring-edge focus:inset-ring-edge"
                />
              )}
            </div>
          </div>
        )}
      </div>

      {draft.type === 'sample' ? (
        <SamplePanel draft={draft} color={color} update={update} />
      ) : (
        <>
          <div role="group" aria-label={t.templates} className="flex flex-wrap items-center gap-2">
            <span aria-hidden className="mr-1 text-ink-soft">
              {t.templates}
            </span>
            {templates.map((template) => (
              <button
                key={template.id}
                type="button"
                aria-pressed={draft.template === template.id}
                onClick={() => update((d) => applyTemplate(d, template), true)}
                className="h-7 rounded-full px-3 font-medium text-ink-soft inset-ring inset-ring-line transition-colors hover:bg-raised-hover hover:text-ink aria-pressed:bg-raised aria-pressed:text-ink aria-pressed:inset-ring-edge"
              >
                {template.name}
              </button>
            ))}
            <Tooltip label={t.random} hint={t.randomHint}>
              <button
                type="button"
                onClick={() => update((d) => randomize(d, Math.floor(Math.random() * 2 ** 31)), true)}
                className="inline-flex h-7 items-center gap-1.5 rounded-full bg-raised px-3 font-medium text-ink transition-colors hover:bg-raised-hover"
              >
                <Dices size={16} aria-hidden />
                {t.random}
              </button>
            </Tooltip>
          </div>

          {draft.custom && <p className="-mb-2 text-label text-ink-soft">{t.custom}</p>}
          <ShapeKnobs
            type={draft.type}
            shape={draft.shape}
            color={color}
            onBegin={() => {}}
            onChange={(key, value) => update((d) => setKnob(d, key, value))}
            onEnd={listen}
          />

          <div className="flex flex-col gap-3">
            <Tooltip label={t.advanced} hint={t.advancedHint}>
              <button
                type="button"
                aria-expanded={advanced}
                onClick={() => setAdvanced(!advanced)}
                className="inline-flex h-7 w-fit items-center gap-1 rounded-control pr-2 pl-1 font-medium text-ink-soft transition-colors hover:bg-raised-hover hover:text-ink"
              >
                {advanced ? <ChevronDown size={16} aria-hidden /> : <ChevronRight size={16} aria-hidden />}
                {t.advanced}
              </button>
            </Tooltip>
            {advanced && (
              <MacroEditor
                kind={kind}
                macros={draft.macros}
                color={color}
                onChange={(key, macro) => update((d) => editMacro(d, key, macro))}
                onCommit={listen}
              />
            )}
          </div>
        </>
      )}

      <div className="flex flex-wrap items-center gap-3 rounded-control bg-sunken/40 px-3 py-2">
        <div className="flex items-center gap-2">
          <Knob
            label={t.pitch[pitch.kind]}
            tip={(text) => t.knobTip(t.pitch[pitch.kind], text)}
            hint={t.pitchHints[pitch.kind]}
            value={pitch.value}
            min={pitch.min}
            max={pitch.max}
            defaultValue={pitchKnob({ ...draft, pitch: start.draft.type === draft.type ? start.draft.pitch : defaultPitch(draft.type) }).value}
            format={pitch.format}
            color={color}
            onBegin={() => {}}
            onChange={(value) => update((d) => setPitch(d, pitch.from(value)))}
            onEnd={listen}
          />
          <span aria-hidden className="text-label text-ink-soft">
            {t.pitch[pitch.kind]}
          </span>
          <span aria-hidden className="w-16 text-label whitespace-nowrap tabular-nums">
            {pitch.format(pitch.value)}
          </span>
        </div>
        <Button icon={Play} onClick={listen}>
          {t.listen}
        </Button>
        <p role="status" className="min-w-0 flex-1 text-label text-ink-soft">
          {busy ? t.busy : silent ? t.silentTrack(silent) : ''}
        </p>
      </div>

      {failure && (
        <p role="alert" className="flex items-start gap-1.5 font-medium">
          <CircleAlert size={16} aria-hidden className="mt-0.5 shrink-0" />
          {failure}
        </p>
      )}

      {target && fitting.length > 0 && (
        <p className="-mb-3 text-right text-label text-ink-soft">
          {fits ? t.applyHint(targetName) : t.applyWrong(fitting.join(', '))}
        </p>
      )}

      {confirming ? (
        <div role="group" aria-label={t.library.confirmTitle} className="flex flex-wrap items-center justify-end gap-2 rounded-control bg-sunken/40 p-3">
          <p className="flex-1">{t.library.confirmRemove(userSounds.get(start.editId ?? '')?.instrument.name ?? draft.name)}</p>
          <ConfirmButtons onYes={() => void remove()} onNo={() => setConfirming(false)} />
        </div>
      ) : (
        <footer className="flex flex-wrap items-center gap-2">
          {start.editId && (
            <Button icon={Trash2} onClick={() => setConfirming(true)}>
              {t.remove}
            </Button>
          )}
          <span className="flex-1" />
          <Button onClick={close}>{t.cancel}</Button>
          {target && fitting.length > 0 && (
            <Button disabled={!fits} onClick={apply}>
              {t.apply}
            </Button>
          )}
          <Button variant="primary" icon={Save} disabled={saving} onClick={() => void save()}>
            {start.editId ? t.saveChanges : t.save}
          </Button>
        </footer>
      )}
    </div>
  );
}

function ConfirmButtons({ onYes, onNo }: { onYes: () => void; onNo: () => void }) {
  const yes = useRef<HTMLButtonElement>(null);
  useEffect(() => yes.current?.focus(), []);
  return (
    <div className="flex gap-2">
      <Button ref={yes} onClick={onYes}>
        {t.library.confirm}
      </Button>
      <Button onClick={onNo}>{t.library.cancel}</Button>
    </div>
  );
}
