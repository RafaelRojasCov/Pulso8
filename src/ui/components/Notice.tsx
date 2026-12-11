import { CircleAlert, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { es } from '../../i18n/es';
import { FAST, useTransition } from '../motion';
import { Button, IconButton } from './Button';

interface NoticeProps {
  /** null = sin aviso. */
  message: string | null;
  action: { label: string; onClick: () => void };
  onDismiss: () => void;
  /** Sube el aviso para no tapar a otro que esté abajo. */
  lift?: boolean;
}

/** Aviso discreto, abajo en el centro: no interrumpe ni tapa las barras. */
export function Notice({ message, action, onDismiss, lift = false }: NoticeProps) {
  const transition = useTransition(FAST);
  return (
    <div role="status" className={`pointer-events-none fixed inset-x-0 z-20 flex justify-center ${lift ? 'bottom-24' : 'bottom-6'}`}>
      <AnimatePresence>
        {message && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={transition}
            className="pointer-events-auto flex items-center gap-3 rounded-well border border-line bg-panel py-2 pr-2 pl-4 shadow-lg shadow-sunken/60"
          >
            <CircleAlert size={18} aria-hidden className="shrink-0 text-ink-soft" />
            <p className="max-w-[48rem]">{message}</p>
            <Button onClick={action.onClick}>{action.label}</Button>
            <IconButton icon={X} label={es.notice.dismiss} onClick={onDismiss} />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
