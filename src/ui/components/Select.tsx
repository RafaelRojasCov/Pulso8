import { ChevronDown } from 'lucide-react';
import { useRef } from 'react';

interface SelectProps<T extends string> {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
  /** Ancho, con una clase de Tailwind. */
  className?: string;
}

/** Lista desplegable del sistema. */
export function Select<T extends string>({ label, value, options, onChange, className = '' }: SelectProps<T>) {
  const byPointer = useRef(false);
  return (
    <div className={`relative ${className}`}>
      <select
        aria-label={label}
        value={value}
        onPointerDown={() => (byPointer.current = true)}
        onKeyDown={() => (byPointer.current = false)}
        onChange={(event) => {
          onChange(event.target.value as T);
          // Elegida con el ratón, se devuelven el espacio y el piano al estudio.
          if (byPointer.current) event.target.blur();
        }}
        className="h-6 w-full cursor-pointer appearance-none truncate rounded-control bg-transparent pr-6 pl-1.5 font-medium transition-colors hover:bg-raised-hover"
      >
        {options.map((option) => (
          <option key={option.value} value={option.value} className="bg-raised text-ink">
            {option.label}
          </option>
        ))}
      </select>
      <ChevronDown
        size={14}
        aria-hidden
        className="pointer-events-none absolute top-1/2 right-1.5 -translate-y-1/2 text-ink-soft"
      />
    </div>
  );
}
