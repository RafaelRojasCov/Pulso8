import type { LucideIcon } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type { ReactNode, Ref } from 'react';
import { FAST, useTransition } from '../motion';
import { Tooltip } from './Tooltip';

const BASE = 'inline-flex shrink-0 items-center justify-center transition-colors aria-disabled:opacity-40';
const VARIANTS = {
  primary: 'bg-accent text-on-color not-aria-disabled:hover:bg-accent-hover',
  plain: 'text-ink-soft not-aria-disabled:hover:bg-raised-hover not-aria-disabled:hover:text-ink',
};
/** Cómo se ve lo encendido o elegido, igual en botones, opciones y pestañas. */
export const ON = 'bg-raised text-ink inset-ring inset-ring-edge';

interface ButtonProps {
  children: ReactNode;
  /** `primary` solo para reproducir y exportar. */
  variant?: 'primary' | 'plain';
  icon?: LucideIcon;
  disabled?: boolean;
  onClick: () => void;
  /** Para devolverle el foco desde fuera. */
  ref?: Ref<HTMLButtonElement>;
}

/** Botón con texto. */
export function Button({ children, variant = 'plain', icon: Icon, disabled, onClick, ref }: ButtonProps) {
  return (
    <button
      ref={ref}
      type="button"
      aria-disabled={disabled || undefined}
      onClick={disabled ? undefined : onClick}
      className={`${BASE} h-9 gap-2 rounded-control px-3 font-medium ${
        variant === 'primary' ? VARIANTS.primary : 'bg-raised text-ink not-aria-disabled:hover:bg-raised-hover'
      }`}
    >
      {Icon && <Icon size={16} aria-hidden />}
      {children}
    </button>
  );
}

const SIZES = {
  sm: { box: 'size-6 rounded-control', icon: 14 },
  md: { box: 'size-8 rounded-control', icon: 18 },
  lg: { box: 'size-11 rounded-full', icon: 22 },
};

interface IconButtonProps {
  icon: LucideIcon;
  /** Nombre accesible y título de la explicación. */
  label: string;
  /** Si el nombre accesible debe ser otro (por ejemplo, con el atajo dentro). */
  accessibleName?: string;
  /** El atajo para lectores de pantalla, en el formato de `aria-keyshortcuts` (por ejemplo «Shift+Space»). */
  keyShortcuts?: string;
  /** Si cambia, el icono se funde con el nuevo (reproducir y pausa); con «reducir movimiento», de golpe. */
  iconKey?: string;
  hint?: string;
  shortcut?: string;
  variant?: 'primary' | 'plain';
  size?: keyof typeof SIZES;
  /** Para botones que se quedan encendidos. */
  pressed?: boolean;
  /** Sigue recibiendo el foco, para que se pueda leer por qué no actúa. */
  disabled?: boolean;
  /** Rellena el icono (reproducir, detener). */
  solid?: boolean;
  onClick: () => void;
}

/** Botón de solo icono, con su nombre y su explicación. */
export function IconButton({
  icon: Icon,
  label,
  accessibleName,
  keyShortcuts,
  iconKey,
  hint,
  shortcut,
  variant = 'plain',
  size = 'md',
  pressed,
  disabled,
  solid,
  onClick,
}: IconButtonProps) {
  const { box, icon } = SIZES[size];
  return (
    <Tooltip label={label} hint={hint} shortcut={shortcut}>
      <button
        type="button"
        aria-label={accessibleName ?? label}
        aria-keyshortcuts={keyShortcuts}
        aria-pressed={pressed}
        aria-disabled={disabled || undefined}
        onClick={disabled ? undefined : onClick}
        className={`${BASE} ${box} ${pressed ? `${ON} hover:bg-raised-hover` : VARIANTS[variant]}`}
      >
        {iconKey ? (
          <SwapIcon iconKey={iconKey}>
            <Icon size={icon} aria-hidden fill={solid ? 'currentColor' : 'none'} />
          </SwapIcon>
        ) : (
          <Icon size={icon} aria-hidden fill={solid ? 'currentColor' : 'none'} />
        )}
      </button>
    </Tooltip>
  );
}

/** Un icono que se funde con el siguiente en el mismo sitio (los dos ocupan la misma celda). */
function SwapIcon({ iconKey, children }: { iconKey: string; children: ReactNode }) {
  const transition = useTransition(FAST);
  return (
    <span className="grid place-items-center *:col-start-1 *:row-start-1">
      <AnimatePresence initial={false}>
        <motion.span
          key={iconKey}
          data-icon={iconKey}
          className="inline-flex"
          initial={{ opacity: 0, scale: 0.6 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.6 }}
          transition={transition}
        >
          {children}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}
