import { memo } from 'react';
import { es } from '../../i18n/es';
import { isDrumKind, type Note, type Track } from '../../song/types';
import { Tooltip } from '../components/Tooltip';

const t = es.grid;
/** Con pocas alturas distintas, las notas no se hacen gigantes. */
const MIN_LANES = 8;

interface MiniRollProps {
  track: Track;
  /** Nombre de la fila. */
  name: string;
  notes: readonly Note[];
  /** Duración del patrón. */
  ticks: number;
  color: string;
  dimmed: boolean;
  onOpen: () => void;
}

/** Miniatura de las notas que no caben en pasos; al pulsarla se abre el piano roll. */
export function MiniRoll({ track, name, notes, ticks, color, dimmed, onOpen }: MiniRollProps) {
  return (
    <Tooltip label={t.openRollTitle} hint={t.openRollHint}>
      <button
        type="button"
        data-cell
        aria-label={t.openRoll(name, notes.length)}
        onClick={onOpen}
        className="block h-full w-full p-0.5 focus-visible:outline-offset-0"
      >
        <span
          className={`block h-full overflow-hidden rounded-control bg-panel transition-[background-color,opacity] hover:bg-raised-hover ${dimmed ? 'opacity-40' : ''}`}
        >
          <Notes track={track} notes={notes} ticks={ticks} color={color} />
        </span>
      </button>
    </Tooltip>
  );
}

const Notes = memo(function Notes({ track, notes, ticks, color }: Pick<MiniRollProps, 'track' | 'notes' | 'ticks' | 'color'>) {
  const drum = isDrumKind(track.kind);
  const pitches = notes.map((n) => n.pitch);
  const low = drum ? 0 : Math.min(...pitches);
  const high = drum ? track.kit!.length - 1 : Math.max(...pitches);
  const used = Number.isFinite(low) ? high - low + 1 : 1;
  const lanes = drum ? used : Math.max(MIN_LANES, used);
  const margin = (lanes - used) / 2 + 0.5;
  return (
    <svg
      aria-hidden
      width="100%"
      height="100%"
      viewBox={`0 0 ${ticks} ${lanes + 1}`}
      preserveAspectRatio="none"
      fill={color}
    >
      {notes.map((n) => (
        <rect
          key={n.id}
          x={n.start}
          y={margin + (drum ? n.pitch - low : high - n.pitch) + 0.1}
          width={Math.max(4, n.length - 3)}
          height={0.8}
        />
      ))}
    </svg>
  );
});
