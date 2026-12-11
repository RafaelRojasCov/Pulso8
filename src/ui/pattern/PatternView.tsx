import { useStudio } from '../../song/store';

export const PATTERN_VIEW_ID = 'patron';

/** Cuadrícula de pasos del patrón seleccionado. */
export function PatternView() {
  const name = useStudio((s) => s.song.patterns.find((p) => p.id === s.selectedPatternId)?.name);
  return <div id={PATTERN_VIEW_ID} role="tabpanel" aria-label={name} className="min-h-0 flex-1 overflow-auto" />;
}
