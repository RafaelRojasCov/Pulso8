import { useEffect, useRef, useState } from 'react';

interface TextFieldProps {
  label: string;
  value: string;
  /** Al pulsar Intro o salir, si el texto cambió y no está vacío. */
  onCommit: (value: string) => void;
  /** Al terminar de editar; `byKey` si fue con Intro o Escape. */
  onDone?: (byKey: boolean) => void;
  autoFocus?: boolean;
  maxLength?: number;
  className?: string;
}

/** Texto que se edita en el sitio. Escape descarta el cambio. */
export function TextField({
  label,
  value,
  onCommit,
  onDone,
  autoFocus = false,
  maxLength = 60,
  className = '',
}: TextFieldProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const ending = useRef<'commit' | 'discard' | null>(null);

  useEffect(() => {
    if (!autoFocus) return;
    input.current?.focus();
    input.current?.select();
  }, [autoFocus]);

  return (
    <input
      ref={input}
      type="text"
      aria-label={label}
      value={draft ?? value}
      maxLength={maxLength}
      autoComplete="off"
      spellCheck={false}
      onChange={(event) => setDraft(event.target.value)}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'Enter') ending.current = 'commit';
        else if (event.key === 'Escape') ending.current = 'discard';
        else return;
        event.currentTarget.blur();
      }}
      onBlur={() => {
        const text = draft?.trim();
        if (text && text !== value && ending.current !== 'discard') onCommit(text);
        const byKey = ending.current !== null;
        ending.current = null;
        setDraft(null);
        onDone?.(byKey);
      }}
      className={`truncate rounded-control bg-transparent transition-colors hover:bg-raised-hover focus:bg-sunken focus:text-clip ${className}`}
    />
  );
}
