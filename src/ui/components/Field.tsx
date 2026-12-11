import type { ReactNode } from 'react';
import { Tooltip } from './Tooltip';

interface FieldProps {
  label: string;
  hint: string;
  children: ReactNode;
}

/** Etiqueta, explicación y uno o varios controles debajo. */
export function Field({ label, hint, children }: FieldProps) {
  return (
    <Tooltip label={label} hint={hint}>
      <div role="group" aria-label={label} className="flex flex-col items-start gap-0.5">
        <span aria-hidden className="px-1.5 text-label text-ink-soft">
          {label}
        </span>
        <div className="flex items-center">{children}</div>
      </div>
    </Tooltip>
  );
}
