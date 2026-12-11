import { ChevronDown, ChevronUp } from 'lucide-react';
import { motion } from 'motion/react';
import { type ReactNode, useState, useSyncExternalStore } from 'react';
import { es } from '../i18n/es';
import { useStudio } from '../song/store';
import { IconButton } from './components/Button';
import { KindGlyph } from './components/KindGlyph';
import { ResizeHandle } from './components/ResizeHandle';
import { trackColor } from './kinds';
import { NONE, NORMAL, useTransition } from './motion';

const HEADER = 48;
const MIN_HEIGHT = 160;
const DEFAULT_HEIGHT = 296;
/** Lo que ocupa el resto de la ventana: la barra superior y un mínimo para el patrón. */
const RESERVED = 64 + 240;
const MIN_WINDOW = 720;

function useWindowHeight(): number {
  return useSyncExternalStore(
    (onChange) => {
      window.addEventListener('resize', onChange);
      return () => window.removeEventListener('resize', onChange);
    },
    () => Math.max(MIN_WINDOW, window.innerHeight),
  );
}

/** Panel de la pista seleccionada: se pliega y cambia de altura. */
export function BottomPanel({ children }: { children: ReactNode }) {
  const tracks = useStudio((s) => s.song.tracks);
  const trackId = useStudio((s) => s.selectedTrackId);
  const [open, setOpen] = useState(true);
  const [wanted, setWanted] = useState(DEFAULT_HEIGHT);
  const [dragging, setDragging] = useState(false);
  const transition = useTransition(NORMAL);
  const max = useWindowHeight() - RESERVED;
  const clamp = (height: number) => Math.min(max, Math.max(MIN_HEIGHT, Math.round(height)));
  const height = clamp(wanted);
  const track = tracks.find((t) => t.id === trackId)!;

  return (
    <motion.section
      aria-label={es.panel.label}
      initial={false}
      animate={{ height: open ? height : HEADER }}
      transition={dragging ? NONE : transition}
      className="relative flex shrink-0 flex-col bg-panel"
    >
      {open ? (
        <ResizeHandle
          label={es.panel.resize}
          value={height}
          min={MIN_HEIGHT}
          max={max}
          onResize={(next) => setWanted(clamp(next))}
          onReset={() => setWanted(DEFAULT_HEIGHT)}
          onDragChange={setDragging}
        />
      ) : (
        <div className="absolute inset-x-0 top-0 h-px bg-line" />
      )}
      <div className="flex h-bar shrink-0 items-center gap-3 pr-2 pl-4">
        <KindGlyph kind={track.kind} color={trackColor(tracks, track.id)} />
        <h2 className="flex-1 truncate text-title font-medium">{track.name}</h2>
        <IconButton
          icon={open ? ChevronDown : ChevronUp}
          label={open ? es.panel.hide : es.panel.show}
          onClick={() => setOpen(!open)}
        />
      </div>
      <div inert={!open} className="min-h-0 flex-1 overflow-hidden">
        {children}
      </div>
    </motion.section>
  );
}
