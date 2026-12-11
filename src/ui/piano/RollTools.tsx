import { ZoomIn, ZoomOut } from 'lucide-react';
import { es } from '../../i18n/es';
import { IconButton } from '../components/Button';
import { Tooltip } from '../components/Tooltip';
import { SHORTCUTS } from '../keys';
import { canZoom, useRollView, zoomRoll } from './rollView';

const t = es.roll;

/** Ayuda y zoom del piano roll, para la cabecera del panel. */
export function RollTools() {
  const view = useRollView();
  return (
    <div className="flex shrink-0 items-center gap-1">
      <Tooltip label={t.hintTitle} hint={t.hintMore}>
        <span className="mr-3 text-label text-ink-soft">{t.hint}</span>
      </Tooltip>
      <IconButton icon={ZoomOut} label={t.zoomOut} shortcut={SHORTCUTS.zoom} disabled={!canZoom(view, -1)} onClick={() => zoomRoll(-1)} />
      <IconButton icon={ZoomIn} label={t.zoomIn} shortcut={SHORTCUTS.zoom} disabled={!canZoom(view, 1)} onClick={() => zoomRoll(1)} />
    </div>
  );
}
