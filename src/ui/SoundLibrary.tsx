import { Check } from 'lucide-react';
import { type KeyboardEvent, type PointerEvent, useEffect, useMemo, useRef, useState } from 'react';
import { playback } from '../audio/playback';
import { es } from '../i18n/es';
import { PRESET_MIME, applyPreset, presetFits } from '../song/applyPreset';
import { CATEGORIES, DRUM_GROUPS, PRESETS, type Preset, sameSound } from '../song/presets';
import { useStudio } from '../song/store';
import type { Track } from '../song/types';
import { isDrumKind } from '../song/types';
import { KindGlyph } from './components/KindGlyph';
import { Switch } from './components/Switch';
import { Tooltip } from './components/Tooltip';
import { KIND_COLOR } from './kinds';
import { setDraggedPreset } from './presetDrag';

/** Lo que dura un clic al escuchar; mantener pulsado dura lo que se mantenga. */
const AUDITION_MS = 400;

/** Los sonidos de una categoría repartidos en sus apartados: los sueltos primero, y luego cada apartado en su orden. */
function sections(presets: readonly Preset[]): Array<{ group: string | null; presets: Preset[] }> {
  const keys = [...new Set(presets.flatMap((p) => (p.group ? [p.group] : [])))];
  keys.sort((a, b) => {
    const [x, y] = [DRUM_GROUPS.indexOf(a), DRUM_GROUPS.indexOf(b)];
    return (x < 0 ? DRUM_GROUPS.length : x) - (y < 0 ? DRUM_GROUPS.length : y);
  });
  const loose = presets.filter((p) => !p.group);
  return [
    ...(loose.length > 0 ? [{ group: null, presets: loose }] : []),
    ...keys.map((group) => ({ group, presets: presets.filter((p) => p.group === group) })),
  ];
}

const list = new Intl.ListFormat('es', { style: 'long', type: 'conjunction' });

/** Pistas para las que sirve un sonido, con el nombre que se les ve. */
function tracksFor(tracks: readonly Track[], preset: Preset): Track[] {
  return tracks.filter((t) => presetFits(preset, t));
}

/** Escucha de un sonido: un clic suena unos 400 ms, y mantenerlo pulsado, mientras dure. */
function useAudition() {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const heldSince = useRef<number | null>(null);
  /** Sonido que está sonando: solo él puede soltarlo. */
  const owner = useRef<string | null>(null);

  const stop = () => {
    clearTimeout(timer.current);
    if (heldSince.current === null) return;
    heldSince.current = null;
    owner.current = null;
    playback.previewOff();
  };
  useEffect(() => stop, []);

  return {
    stop,
    /** Suena en la pista `trackId`; el preset trae su altura (nota MIDI o índice del chip). */
    start(trackId: string, preset: Preset) {
      stop();
      owner.current = preset.instrument.id;
      heldSince.current = Date.now();
      playback.preview(trackId, preset.pitch, { instrument: preset.instrument });
    },
    /** Soltado: si no pasaron 400 ms, sigue sonando hasta completarlos. */
    release(id: string) {
      if (heldSince.current === null || owner.current !== id) return;
      clearTimeout(timer.current);
      const left = AUDITION_MS - (Date.now() - heldSince.current);
      if (left <= 0) stop();
      else timer.current = setTimeout(stop, left);
    },
  };
}

/** Biblioteca de sonidos. */
export function SoundLibrary() {
  const tracks = useStudio((s) => s.song.tracks);
  const trackId = useStudio((s) => s.selectedTrackId);
  const hitRow = useStudio((s) => s.selectedHit);
  const overrides = useStudio((s) => s.song.patterns.find((p) => p.id === s.selectedPatternId)?.overrides);
  const [onlyPattern, setOnlyPattern] = useState(false);
  const [message, setMessage] = useState('');
  const [tabStop, setTabStop] = useState(PRESETS[0]!.instrument.id);
  const audition = useAudition();
  const listRef = useRef<HTMLDivElement>(null);

  const track = tracks.find((t) => t.id === trackId)!;
  const drum = isDrumKind(track.kind);
  const hit = drum ? track.kit?.[hitRow] : undefined;
  const current = drum ? hit?.instrument : (overrides?.[track.id] ?? track.instrument);
  const targetName = hit ? es.sounds.target(track.name, hit.name) : es.sounds.target(track.name);

  const groups = useMemo(
    () =>
      CATEGORIES.map((category) => ({
        category,
        sections: sections(PRESETS.filter((p) => p.category === category)),
      })),
    [],
  );

  const listen = (preset: Preset) => {
    // Suena en la pista elegida si el tipo cuadra; si no, en la primera de su tipo.
    const target = presetFits(preset, track) ? track : tracksFor(tracks, preset)[0];
    if (target) audition.start(target.id, preset);
  };

  const use = (preset: Preset) => {
    audition.stop();
    const applied = applyPreset(preset.instrument.id, {
      trackId,
      hit: drum ? hitRow : undefined,
      onlyThisPattern: onlyPattern && !drum,
    });
    const names = tracksFor(tracks, preset).map((t) => t.name);
    setMessage(
      applied
        ? es.sounds.applied(preset.instrument.name, drum && hit ? `${track.name} · ${hit.name}` : track.name)
        : es.sounds.wrongTrack(preset.instrument.name, list.format(names)),
    );
  };

  const move = (event: KeyboardEvent<HTMLElement>, preset: Preset) => {
    const items = [...(listRef.current?.querySelectorAll<HTMLElement>('[data-preset-item]') ?? [])];
    const at = items.indexOf(event.currentTarget);
    const next = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: items.length - 1 }[event.key];
    if (next !== undefined) {
      event.preventDefault();
      items[Math.max(0, Math.min(items.length - 1, next))]?.focus();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      use(preset);
    } else if (event.code === 'Space') {
      event.preventDefault();
      if (!event.repeat) listen(preset);
    }
  };

  return (
    <aside
      aria-label={es.sounds.title}
      data-own-space
      className="flex min-h-0 flex-col border-r border-line bg-panel"
    >
      <h2 className="flex h-bar shrink-0 items-center px-4 text-title font-medium">{es.sounds.title}</h2>
      <p className="shrink-0 truncate px-4 pb-2 text-label text-ink-soft">{targetName}</p>
      <div ref={listRef} role="group" aria-label={es.sounds.list} className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        {groups.map(({ category, sections }) => (
          <section key={category} aria-labelledby={`sounds-${category}`}>
            <h3 id={`sounds-${category}`} className="px-2 pt-3 pb-1 text-label font-medium text-ink-soft">
              {es.sounds.categories[category]}
            </h3>
            {sections.map(({ group, presets }) => (
              <div key={group ?? ''}>
                {group && (
                  <h4
                    id={`sounds-${category}-${group}`}
                    className="px-2 pt-2 pb-0.5 text-label text-ink-soft opacity-80"
                  >
                    {es.sounds.groups[group] ?? group}
                  </h4>
                )}
                <ul aria-labelledby={group ? `sounds-${category}-${group}` : undefined}>
                  {presets.map((preset) => (
                    <PresetItem
                      key={preset.instrument.id}
                      preset={preset}
                      fits={presetFits(preset, track)}
                      forTracks={tracksFor(tracks, preset).map((t) => t.name)}
                      inUse={current != null && sameSound(current, preset.instrument)}
                      tabStop={tabStop === preset.instrument.id}
                      onFocus={() => setTabStop(preset.instrument.id)}
                      onKeyDown={(event) => move(event, preset)}
                      onKeyUp={(event) => {
                        if (event.code === 'Space') {
                          event.preventDefault();
                          audition.release(preset.instrument.id);
                        }
                      }}
                      onPress={() => listen(preset)}
                      onRelease={audition.release}
                      onTap={() => {
                        listen(preset);
                        audition.release(preset.instrument.id);
                      }}
                      onDragStart={() => {
                        audition.stop();
                        setDraggedPreset({ preset, onlyThisPattern: onlyPattern });
                      }}
                      onUse={() => use(preset)}
                    />
                  ))}
                </ul>
              </div>
            ))}
          </section>
        ))}
      </div>
      <div className="shrink-0 border-t border-line p-2">
        {!drum && <Switch label={es.sounds.onlyPattern} hint={es.sounds.onlyPatternHint} checked={onlyPattern} onChange={setOnlyPattern} />}
        <p aria-live="polite" data-testid="sounds-message" className="min-h-8 px-3 pt-1 text-label text-ink-soft">
          {message}
        </p>
      </div>
    </aside>
  );
}

interface PresetItemProps {
  preset: Preset;
  fits: boolean;
  forTracks: string[];
  inUse: boolean;
  tabStop: boolean;
  onFocus: () => void;
  onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => void;
  onKeyUp: (event: KeyboardEvent<HTMLButtonElement>) => void;
  onPress: () => void;
  onRelease: (id: string) => void;
  /** Activación sin puntero ni teclado (un lector de pantalla). */
  onTap: () => void;
  onDragStart: () => void;
  onUse: () => void;
}

function PresetItem({
  preset,
  fits,
  forTracks,
  inUse,
  tabStop,
  onFocus,
  onKeyDown,
  onKeyUp,
  onPress,
  onRelease,
  onTap,
  onDragStart,
  onUse,
}: PresetItemProps) {
  const { instrument } = preset;
  const hint = fits ? undefined : es.sounds.forTracks(forTracks, list.format(forTracks));
  const press = (event: PointerEvent) => {
    if (event.button === 0) onPress();
  };
  const row = (
    <button
      type="button"
      data-preset-item
      data-fits={fits}
      draggable
      tabIndex={tabStop ? 0 : -1}
      aria-current={inUse || undefined}
      aria-description={hint}
      onFocus={onFocus}
      onKeyDown={onKeyDown}
      onKeyUp={onKeyUp}
      onBlur={() => onRelease(instrument.id)}
      onPointerDown={press}
      onPointerUp={() => onRelease(instrument.id)}
      onPointerLeave={() => onRelease(instrument.id)}
      onPointerCancel={() => onRelease(instrument.id)}
      onClick={(event) => {
        if (event.detail === 0) onTap();
      }}
      onDoubleClick={onUse}
      onDragStart={(event) => {
        event.dataTransfer.setData(PRESET_MIME, instrument.id);
        event.dataTransfer.effectAllowed = 'copy';
        onDragStart();
      }}
      onDragEnd={() => setDraggedPreset(null)}
      className={`flex h-9 w-full items-center gap-3 rounded-control px-3 text-left transition-colors ${
        inUse ? 'bg-raised inset-ring inset-ring-edge' : 'hover:bg-raised-hover'
      } ${fits ? 'text-ink' : 'text-ink-soft'}`}
    >
      <span className={fits ? '' : 'opacity-50'}>
        <KindGlyph kind={instrument.kind} color={KIND_COLOR[instrument.kind]} />
      </span>
      <span className="min-w-0 flex-1 truncate">{instrument.name}</span>
      {inUse && <Check size={16} aria-hidden className="shrink-0 group-focus-within:invisible group-hover:invisible" />}
    </button>
  );
  return (
    <li data-testid={`preset-${instrument.name}`} className="group relative">
      {hint ? <Tooltip label={instrument.name} hint={hint}>{row}</Tooltip> : row}
      <button
        type="button"
        tabIndex={tabStop ? 0 : -1}
        aria-label={es.sounds.useHint(instrument.name)}
        onClick={onUse}
        className="absolute top-1 right-1 hidden h-7 items-center rounded-control bg-raised-hover px-2 font-medium text-ink inset-ring inset-ring-edge group-focus-within:flex group-hover:flex hover:bg-edge hover:text-on-color"
      >
        {es.sounds.use}
      </button>
    </li>
  );
}
