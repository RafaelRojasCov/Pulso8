import { Tooltip } from './Tooltip';

interface SwitchProps {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

/** Interruptor con su nombre al lado. Encendido se ve igual que lo demás: relleno y anillo. */
export function Switch({ label, hint, checked, onChange }: SwitchProps) {
  return (
    <Tooltip label={label} hint={hint}>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className="flex h-8 w-full items-center gap-3 rounded-control px-3 text-left text-ink-soft transition-colors hover:bg-raised-hover hover:text-ink"
      >
        <span
          aria-hidden
          className={`flex h-4 w-7 shrink-0 items-center rounded-full px-0.5 inset-ring transition-colors ${
            checked ? 'bg-ink inset-ring-ink' : 'bg-sunken inset-ring-edge'
          }`}
        >
          <span
            className={`size-3 rounded-full transition-transform ${
              checked ? 'translate-x-3 bg-sunken' : 'bg-ink-soft'
            }`}
          />
        </span>
        <span className="truncate">{label}</span>
      </button>
    </Tooltip>
  );
}
