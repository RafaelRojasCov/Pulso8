import { memo } from 'react';
import { Tooltip } from '../components/Tooltip';

interface RollNoteProps {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  /** Ancho de la parte que suena; 0 si no suena. */
  soundWidth: number;
  color: string;
  selected: boolean;
  label: string;
  /** Por qué no suena, o no del todo. */
  whyTitle?: string;
  whyText?: string;
}

/** Una nota del piano roll. La parte que no va a sonar se ve hueca. */
export const RollNote = memo(function RollNote({ id, x, y, width, height, soundWidth, color, selected, label, whyTitle, whyText }: RollNoteProps) {
  return (
    <Tooltip label={whyTitle ?? ''} hint={whyText} disabled={!whyTitle}>
      <div
        role="button"
        tabIndex={-1}
        data-note={id}
        aria-pressed={selected}
        aria-label={label}
        aria-description={whyText}
        className={`absolute cursor-move overflow-hidden rounded-control focus-visible:outline-offset-0 ${selected ? 'z-1' : ''}`}
        style={{ left: x, top: y, width, height, color }}
      >
        <span
          className={`absolute inset-0 rounded-control inset-ring inset-ring-current ${soundWidth < width ? 'bg-sunken' : ''}`}
        />
        <span className="absolute inset-y-0 left-0 rounded-control bg-current" style={{ width: soundWidth }} />
        {selected && <span className="absolute inset-0 rounded-control inset-ring-2 inset-ring-focus" />}
        <span data-edge className="absolute inset-y-0 right-0 cursor-ew-resize" style={{ width: Math.min(8, width / 3) }} />
      </div>
    </Tooltip>
  );
});
