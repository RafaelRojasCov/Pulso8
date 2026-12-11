import { useRef } from 'react';
import { useStudio } from '../../song/store';
import { RollEditor } from './RollEditor';

export { PIANO_ROLL_ID } from './RollEditor';

/** Piano roll de la pista seleccionada. */
export function PianoRoll() {
  const track = useStudio((s) => s.song.tracks.find((t) => t.id === s.selectedTrackId)!);
  const patternId = useStudio((s) => s.selectedPatternId);
  // Vive aquí para que cambiar de pista no olvide que el usuario ha movido la vista.
  const following = useRef(true);
  // Con otra pista u otro patrón se empieza de cero: ni selección ni gestos del anterior.
  return <RollEditor key={`${track.id} ${patternId}`} track={track} patternId={patternId} following={following} />;
}
