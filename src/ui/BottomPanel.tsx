import { ChevronDown, ChevronUp, SlidersHorizontal } from 'lucide-react';
import { motion } from 'motion/react';
import { type ReactNode, useState, useSyncExternalStore } from 'react';
import { es } from '../i18n/es';
import { useStudio } from '../song/store';
import { IconButton } from './components/Button';
import { KindGlyph } from './components/KindGlyph';
import { ResizeHandle } from './components/ResizeHandle';
import { openCreator } from './creator/openCreator';
import { trackColor } from './kinds';
import { NONE, NORMAL, useTransition } from './motion';

const HEADER = 48;
const MIN_HEIGHT = 160;
const DEFAULT_HEIGHT = 296;
/** Lo que necesita el resto para que se vean todas las pistas; si sobra, es para el panel. */
const COMFORTABLE = 440;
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

interface BottomPanelProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Lo que va en la cabecera, junto al nombre de la pista. */
  tools?: ReactNode;
  children: ReactNode;
}

/** Panel de la pista seleccionada: se pliega y cambia de altura. */
export function BottomPanel({ open, onOpenChange, tools, children }: BottomPanelProps) {
  const tracks = useStudio((s) => s.song.tracks);
  const trackId = useStudio((s) => s.selectedTrackId);
  /** Alto elegido; sin elegir, el que deja ver todas las pistas. */
  const [wanted, setWanted] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const transition = useTransition(NORMAL);
  const windowHeight = useWindowHeight();
  const max = windowHeight - RESERVED;
  const clamp = (height: number) => Math.min(max, Math.max(MIN_HEIGHT, Math.round(height)));
  const height = clamp(wanted ?? Math.max(DEFAULT_HEIGHT, windowHeight - COMFORTABLE));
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
          onReset={() => setWanted(null)}
          onDragChange={setDragging}
        />
      ) : (
        <div className="absolute inset-x-0 top-0 h-px bg-line" />
      )}
      <div className="flex h-bar shrink-0 items-center gap-3 pr-2 pl-4">
        <KindGlyph kind={track.kind} color={trackColor(tracks, track.id)} />
        <h2 className="truncate text-title font-medium">{track.name}</h2>
        <IconButton
          icon={SlidersHorizontal}
          label={es.creator.track.editSound(track.name)}
          hint={es.creator.track.editSoundHint}
          onClick={() => openCreator({ kind: 'track', trackId: track.id })}
        />
        <span className="flex-1" />
        {open && tools}
        <IconButton
          icon={open ? ChevronDown : ChevronUp}
          label={open ? es.panel.hide : es.panel.show}
          onClick={() => onOpenChange(!open)}
        />
      </div>
      <div inert={!open} className="min-h-0 flex-1 overflow-hidden">
        {children}
      </div>
    </motion.section>
  );
}
