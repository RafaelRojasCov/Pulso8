import { ChevronDown, ChevronRight, Headphones, Plus, VolumeX, X } from 'lucide-react';
import { memo, type MouseEvent, type ReactNode, useCallback, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { es } from '../../i18n/es';
import { applyPreset } from '../../song/applyPreset';
import { addHit, canAddHit, removeHit } from '../../song/kit';
import { isGridCompatible, rowNotes, stepMarks } from '../../song/steps';
import { useStudio } from '../../song/store';
import { type DrumHit, isDrumKind, type Note, type Track } from '../../song/types';
import { IconButton, ON } from '../components/Button';
import { KindGlyph } from '../components/KindGlyph';
import { PopupMenu } from '../components/PopupMenu';
import { Tooltip } from '../components/Tooltip';
import { openCreator } from '../creator/openCreator';
import { previewEdit } from '../notePreview';
import { DRUM_HEIGHT, HEAD_WIDTH, TRACK_HEIGHT } from './layout';
import { MiniRoll } from './MiniRoll';
import { Scope } from './Scope';
import { StepGrid } from './StepGrid';
import { usePresetDrop } from './usePresetDrop';
import { VolumeKnob } from './VolumeKnob';

const t = es.grid;

/** Lo que tienen en común todas las filas de la cuadrícula. */
export interface GridLayout {
  patternId: string;
  ticks: number;
  steps: number;
  stepsPerBar: number;
  stepWidth: number;
}

interface TrackRowProps {
  track: Track;
  /** Su canal en el chip. */
  index: number;
  color: string;
  /** Silenciada, o callada por el solo de otra. */
  silent: boolean;
  layout: GridLayout;
  onOpenRoll: () => void;
}

function select(trackId: string, hit?: number) {
  const { selectTrack, selectHit } = useStudio.getState();
  selectTrack(trackId);
  if (hit !== undefined) selectHit(hit);
}

/** Aplica un sonido soltado y lo deja elegido, sonando. */
function drop(presetId: string, onlyThisPattern: boolean, track: Track, hit?: number) {
  if (!applyPreset(presetId, { trackId: track.id, hit, onlyThisPattern })) return;
  select(track.id, hit);
  previewEdit(track.id, track.kit ? (hit ?? useStudio.getState().selectedHit) : track.basePitch);
}

/** Una pista: su nombre y controles y, al lado, sus pasos. Las de batería llevan una fila por golpe. */
export const TrackRow = memo(function TrackRow({ track, index, color, silent, layout, onOpenRoll }: TrackRowProps) {
  const notes = useStudio(
    useShallow((s) => s.song.patterns.find((p) => p.id === layout.patternId)?.notes.filter((n) => n.trackId === track.id) ?? []),
  );
  const selected = useStudio((s) => s.selectedTrackId === track.id);
  const edit = useStudio((s) => s.edit);
  const [open, setOpen] = useState(true);
  const target = usePresetDrop(track, (id, only) => drop(id, only, track));
  const drum = isDrumKind(track.kind);
  const root = useRef<HTMLDivElement>(null);
  /** El menú de la pista (clic derecho o tecla de menú en su cabecera), y el golpe en el que se abrió. */
  const [menu, setMenu] = useState<{ at: { x: number; y: number }; hit?: number } | null>(null);
  const menuRef = useRef(menu);
  menuRef.current = menu;
  const openMenu = (event: MouseEvent<HTMLElement>, hit?: number) => {
    event.preventDefault();
    const box = event.currentTarget.getBoundingClientRect();
    // Con la tecla de menú no hay puntero: se abre bajo la cabecera.
    const at = event.clientX === 0 && event.clientY === 0 ? { x: box.left + 24, y: box.bottom } : { x: event.clientX, y: event.clientY };
    setMenu({ at, hit });
  };
  const closeMenu = useCallback((refocus: boolean) => {
    const open = menuRef.current;
    setMenu(null);
    if (!open || !refocus) return;
    // En el acto: si lo elegido abre un diálogo, al cerrarlo el foco vuelve aquí.
    const names = root.current?.querySelectorAll<HTMLElement>('[data-row-name]');
    names?.[open.hit === undefined ? 0 : open.hit + 1]?.focus();
  }, []);

  const flip = (key: 'muted' | 'solo') =>
    edit((song) => {
      const found = song.tracks.find((other) => other.id === track.id)!;
      found[key] = !found[key];
    });
  const openRoll = (hit?: number) => {
    select(track.id, hit);
    onOpenRoll();
  };

  return (
    <div ref={root} role="group" aria-label={t.track(track.name)} className="border-b border-line">
      <PopupMenu
        label={es.creator.track.menu(track.name)}
        items={[
          {
            label: es.creator.track.editSoundTitle,
            onSelect: () => {
              if (menuRef.current?.hit !== undefined) select(track.id, menuRef.current.hit);
              openCreator({ kind: 'track', trackId: track.id });
            },
          },
        ]}
        at={menu?.at ?? null}
        onClose={closeMenu}
      />
      <Row
        height={drum ? DRUM_HEIGHT : TRACK_HEIGHT}
        target={target}
        layout={layout}
        onContextMenu={(event) => openMenu(event)}
        head={
          <>
            {drum ? (
              <IconButton
                size="sm"
                icon={open ? ChevronDown : ChevronRight}
                label={open ? t.collapse(track.name) : t.expand(track.name)}
                onClick={() => setOpen(!open)}
              />
            ) : (
              <span className="w-6 shrink-0" />
            )}
            <Name name={track.name} selected={selected} onSelect={() => select(track.id)}>
              <KindGlyph kind={track.kind} color={color} />
            </Name>
            <IconButton size="sm" icon={VolumeX} label={t.mute(track.name)} hint={t.muteHint} pressed={track.muted} onClick={() => flip('muted')} />
            <IconButton size="sm" icon={Headphones} label={t.solo(track.name)} hint={t.soloHint} pressed={track.solo} onClick={() => flip('solo')} />
            <VolumeKnob track={track} color={color} />
            <span className="ml-1">
              <Scope index={index} color={color} />
            </span>
          </>
        }
      >
        {!drum && (
          <Steps track={track} notes={notes} name={track.name} color={color} dimmed={silent} layout={layout} onOpenRoll={() => openRoll()} />
        )}
        {drum && open && <AddHit track={track} />}
        {drum && !open && (
          <MiniRoll track={track} name={track.name} notes={notes} ticks={layout.ticks} color={color} dimmed={silent} onOpen={() => openRoll()} />
        )}
      </Row>
      {drum &&
        open &&
        track.kit!.map((hit, row) => (
          <HitRow key={hit.id} track={track} hit={hit} row={row} notes={notes} color={color} dimmed={silent} layout={layout} onOpenRoll={() => openRoll(row)} onMenu={(event) => openMenu(event, row)} />
        ))}
    </div>
  );
});

interface HitRowProps {
  track: Track;
  hit: DrumHit;
  row: number;
  /** Las notas de toda la pista. */
  notes: readonly Note[];
  color: string;
  dimmed: boolean;
  layout: GridLayout;
  onOpenRoll: () => void;
  onMenu: (event: MouseEvent<HTMLElement>) => void;
}

/** Un golpe del kit. */
function HitRow({ track, hit, row, notes, color, dimmed, layout, onOpenRoll, onMenu }: HitRowProps) {
  const selected = useStudio((s) => s.selectedTrackId === track.id && s.selectedHit === row);
  const target = usePresetDrop(track, (id, only) => drop(id, only, track, row));
  const last = track.kit!.length === 1;
  return (
    <Row
      height={DRUM_HEIGHT}
      target={target}
      layout={layout}
      onContextMenu={onMenu}
      head={
        <>
          <span className="w-6 shrink-0" />
          <Name
            name={hit.name}
            selected={selected}
            onSelect={() => {
              select(track.id, row);
              previewEdit(track.id, row);
            }}
          >
            <span className="w-5 shrink-0" />
          </Name>
          <span className="opacity-0 transition-opacity group-hover/row:opacity-100 focus-within:opacity-100">
            <IconButton size="sm" icon={X} label={t.removeHit(hit.name)} hint={last ? t.removeLastHit : t.removeHitHint} disabled={last} onClick={() => removeHit(track.id, row)} />
          </span>
        </>
      }
    >
      <Steps track={track} hit={row} notes={notes} name={hit.name} color={color} dimmed={dimmed} layout={layout} onOpenRoll={onOpenRoll} />
    </Row>
  );
}

interface RowProps {
  height: number;
  target: ReturnType<typeof usePresetDrop>;
  layout: GridLayout;
  head: ReactNode;
  children: ReactNode;
  /** Clic derecho o tecla de menú en la cabecera. */
  onContextMenu?: (event: MouseEvent<HTMLElement>) => void;
}

/** Cabecera fija a la izquierda y contenido que se desplaza; admite sonidos arrastrados. */
function Row({ height, target, layout, head, children, onContextMenu }: RowProps) {
  const { over, refused, handlers } = target;
  const barWidth = layout.stepsPerBar * layout.stepWidth;
  return (
    <div className="group/row flex w-fit min-w-full" style={{ height }} {...handlers}>
      <div
        onContextMenu={onContextMenu}
        className={`sticky left-0 z-10 flex shrink-0 items-center gap-0.5 pr-2 pl-1.5 transition-colors ${over && !refused ? 'bg-raised-hover' : 'bg-ground'}`}
        style={{ width: HEAD_WIDTH }}
      >
        {over && refused ? (
          <span className="truncate pl-6 text-ink-soft">{t.wrongSound}</span>
        ) : (
          <div className={`flex min-w-0 flex-1 items-center gap-0.5 transition-opacity ${refused ? 'opacity-40' : ''}`}>{head}</div>
        )}
      </div>
      <div
        data-grid-row
        className={`relative shrink-0 bg-sunken transition-opacity ${refused ? 'opacity-40' : ''}`}
        style={{
          width: layout.steps * layout.stepWidth,
          backgroundImage: 'linear-gradient(to right, var(--color-edge) 1px, transparent 1px)',
          backgroundSize: `${barWidth}px 100%`,
        }}
      >
        {children}
      </div>
    </div>
  );
}

/** El nombre de una fila; al pulsarlo se elige. */
function Name({ name, selected, onSelect, children }: { name: string; selected: boolean; onSelect: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      data-row-name
      aria-label={t.select(name)}
      aria-pressed={selected}
      onClick={onSelect}
      className={`flex h-7 min-w-0 flex-1 items-center gap-2 rounded-control px-2 text-left transition-colors ${
        selected ? ON : 'text-ink-soft hover:bg-raised-hover hover:text-ink'
      }`}
    >
      {children}
      <span className="truncate">{name}</span>
    </button>
  );
}

interface StepsProps {
  track: Track;
  hit?: number;
  /** Las notas de toda la pista. */
  notes: readonly Note[];
  name: string;
  color: string;
  dimmed: boolean;
  layout: GridLayout;
  onOpenRoll: () => void;
}

/** Los pasos de una fila o, si sus notas no caben en pasos, su miniatura. */
function Steps({ track, hit, notes, name, color, dimmed, layout, onOpenRoll }: StepsProps) {
  const { patternId, ticks, steps, stepsPerBar, stepWidth } = layout;
  if (!isGridCompatible({ notes }, track, hit)) {
    return (
      <MiniRoll track={track} name={name} notes={rowNotes(notes, track, hit)} ticks={ticks} color={color} dimmed={dimmed} onOpen={onOpenRoll} />
    );
  }
  return (
    <StepGrid
      // Otro patrón: un trazo a medias no puede seguir en él.
      key={patternId}
      track={track}
      patternId={patternId}
      hit={hit}
      name={name}
      marks={stepMarks(notes, track, steps, ticks, hit)}
      stepsPerBar={stepsPerBar}
      stepWidth={stepWidth}
      color={color}
      dimmed={dimmed}
      onTouch={() => select(track.id, hit)}
    />
  );
}

/** Añade un golpe al kit: un clic, o soltando un sonido encima. */
function AddHit({ track }: { track: Track }) {
  const add = (presetId?: string) => {
    const row = addHit(track.id, presetId);
    if (row === null) return;
    select(track.id, row);
    previewEdit(track.id, row);
  };
  const full = !canAddHit(track);
  const { over, refused, handlers } = usePresetDrop(track, (presetId) => add(presetId));
  return (
    <div className="sticky flex h-full w-fit items-center bg-ground px-1" style={{ left: HEAD_WIDTH }} {...handlers}>
      <Tooltip label={t.addHit} hint={full ? t.addHitFull : t.addHitHint}>
        <button
          type="button"
          data-cell
          aria-disabled={full || undefined}
          onClick={full ? undefined : () => add()}
          className={`flex h-6 items-center gap-1.5 rounded-control px-2 text-ink-soft transition-colors not-aria-disabled:hover:bg-raised-hover not-aria-disabled:hover:text-ink aria-disabled:opacity-40 focus-visible:outline-offset-0 ${
            over && !refused ? ON : ''
          }`}
        >
          <Plus size={14} aria-hidden />
          {t.addHit}
        </button>
      </Tooltip>
    </div>
  );
}
