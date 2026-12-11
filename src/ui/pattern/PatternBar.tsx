import { Copy, Minus, Pencil, Plus, Trash2 } from 'lucide-react';
import { type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { es } from '../../i18n/es';
import { createPattern } from '../../song/factory';
import { MAX_PATTERNS } from '../../song/file';
import { copyPattern, MAX_BARS, MIN_BARS, neighbourPattern, newPatternName } from '../../song/patterns';
import { useStudio } from '../../song/store';
import type { Pattern } from '../../song/types';
import { IconButton, ON } from '../components/Button';
import { NumberField } from '../components/NumberField';
import { TextField } from '../components/TextField';
import { Tooltip } from '../components/Tooltip';
import { PATTERN_VIEW_ID } from './PatternView';

const t = es.patterns;

/** Elegir, crear y organizar los patrones, y su duración. */
export function PatternBar() {
  const patterns = useStudio((s) => s.song.patterns);
  const selectedId = useStudio((s) => s.selectedPatternId);
  const { edit, selectPattern } = useStudio.getState();
  const [renaming, setRenaming] = useState<string | null>(null);
  const tabs = useRef<HTMLDivElement>(null);
  const selected = patterns.find((p) => p.id === selectedId)!;
  const full = patterns.length >= MAX_PATTERNS;
  const last = patterns.length === 1;

  useEffect(() => {
    tabs.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [selectedId]);

  const insert = (pattern: Pattern, at: number) => {
    edit((song) => void song.patterns.splice(at, 0, pattern));
    selectPattern(pattern.id);
  };
  const remove = () => {
    const next = neighbourPattern(patterns, selectedId);
    if (!next) return;
    // Se elige antes de borrar: la canción nunca queda apuntando a un patrón que no está.
    selectPattern(next.id);
    edit((song) => {
      song.patterns = song.patterns.filter((p) => p.id !== selectedId);
    });
  };
  const rename = (id: string, name: string) =>
    edit((song) => {
      const pattern = song.patterns.find((p) => p.id === id);
      if (pattern) pattern.name = name;
    });
  const focusSelected = () => tabs.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus();

  const onKeyDown = (event: KeyboardEvent) => {
    const index = patterns.findIndex((p) => p.id === selectedId);
    const next = {
      ArrowLeft: patterns[index - 1],
      ArrowRight: patterns[index + 1],
      Home: patterns[0],
      End: patterns.at(-1),
    }[event.key];
    if (!next || renaming) return;
    event.preventDefault();
    selectPattern(next.id);
    tabs.current?.querySelector<HTMLElement>(`[data-pattern="${next.id}"]`)?.focus();
  };

  return (
    <div className="flex h-bar shrink-0 items-center gap-4 border-b border-line px-4">
      <div className="flex min-w-0 flex-1 items-center gap-1">
        <div
          ref={tabs}
          role="tablist"
          aria-label={t.list}
          onKeyDown={onKeyDown}
          className="-my-1 flex min-w-0 items-center gap-1 overflow-x-auto px-1 py-1 [scrollbar-color:var(--color-line)_transparent] [scrollbar-width:thin]"
        >
          {patterns.map((pattern) =>
            pattern.id === renaming ? (
              <TextField
                key={pattern.id}
                label={t.name}
                value={pattern.name}
                autoFocus
                onCommit={(name) => rename(pattern.id, name)}
                onDone={(byKey) => {
                  setRenaming(null);
                  if (byKey) requestAnimationFrame(focusSelected);
                }}
                className="h-8 w-40 shrink-0 px-3"
              />
            ) : (
              <Tooltip key={pattern.id} label={pattern.name} hint={t.chooseHint}>
                <button
                  type="button"
                  role="tab"
                  data-pattern={pattern.id}
                  aria-selected={pattern.id === selectedId}
                  aria-controls={PATTERN_VIEW_ID}
                  tabIndex={pattern.id === selectedId ? 0 : -1}
                  onClick={() => selectPattern(pattern.id)}
                  onDoubleClick={() => setRenaming(pattern.id)}
                  className={`h-8 max-w-40 shrink-0 truncate rounded-control px-3 font-medium transition-colors ${
                    pattern.id === selectedId ? ON : 'text-ink-soft hover:bg-raised-hover hover:text-ink'
                  }`}
                >
                  {pattern.name}
                </button>
              </Tooltip>
            ),
          )}
        </div>
        <IconButton
          icon={Plus}
          label={t.add}
          hint={full ? t.full : t.addHint}
          disabled={full}
          onClick={() => insert(createPattern(newPatternName(patterns), selected.bars), patterns.length)}
        />
      </div>

      <div className="flex shrink-0 items-center gap-1">
        <IconButton icon={Pencil} label={t.rename} onClick={() => setRenaming(selectedId)} />
        <IconButton
          icon={Copy}
          label={t.duplicate}
          hint={full ? t.full : t.duplicateHint}
          disabled={full}
          onClick={() => insert(copyPattern(selected, patterns), patterns.indexOf(selected) + 1)}
        />
        <IconButton
          icon={Trash2}
          label={t.remove}
          hint={last ? t.removeLast : t.removeHint}
          disabled={last}
          onClick={remove}
        />
      </div>

      <Bars pattern={selected} />
    </div>
  );
}

function Bars({ pattern }: { pattern: Pattern }) {
  const { edit, beginGesture, endGesture } = useStudio.getState();
  const set = (bars: number) =>
    edit((song) => {
      const target = song.patterns.find((p) => p.id === pattern.id);
      if (target) target.bars = bars;
    });
  return (
    <div role="group" aria-label={t.bars} className="flex shrink-0 items-center">
      <Tooltip label={t.bars} hint={t.barsHint}>
        <span className="mr-2 text-ink-soft">{t.bars}</span>
      </Tooltip>
      <IconButton
        size="sm"
        icon={Minus}
        label={t.fewerBars}
        disabled={pattern.bars <= MIN_BARS}
        onClick={() => set(pattern.bars - 1)}
      />
      <Tooltip label={t.bars} hint={t.barsHint}>
        <NumberField
          label={t.bars}
          value={pattern.bars}
          min={MIN_BARS}
          max={MAX_BARS}
          pixelsPerUnit={8}
          onChange={set}
          onGestureStart={beginGesture}
          onGestureEnd={endGesture}
          className="w-9 text-center"
        />
      </Tooltip>
      <IconButton
        size="sm"
        icon={Plus}
        label={t.moreBars}
        disabled={pattern.bars >= MAX_BARS}
        onClick={() => set(pattern.bars + 1)}
      />
    </div>
  );
}
