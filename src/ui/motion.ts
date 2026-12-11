import { useReducedMotion } from 'motion/react';

// Duraciones y curva para `motion`, en segundos. Las de CSS están en theme.css.
const EASE = [0.2, 0, 0, 1] as const;
/** Aparecer y desaparecer. */
export const FAST = { duration: 0.12, ease: EASE } as const;
/** Abrir, plegar y mover. */
export const NORMAL = { duration: 0.18, ease: EASE } as const;
export const NONE = { duration: 0 } as const;

/** La transición pedida, o ninguna con «reducir movimiento». */
export function useTransition(wanted: typeof FAST | typeof NORMAL) {
  return useReducedMotion() ? NONE : wanted;
}
