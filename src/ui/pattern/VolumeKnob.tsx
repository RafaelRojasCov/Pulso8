import { es } from '../../i18n/es';
import { DEFAULT_VOLUME, MAX_VOLUME, type Track } from '../../song/types';
import { Knob } from '../components/Knob';
import { useEditGesture } from '../editGesture';

const t = es.grid;

/** El volumen de una pista en el mezclador, de 0 a 100 %. Cada cambio es un solo paso de deshacer. */
export function VolumeKnob({ track, color }: { track: Track; color: string }) {
  const gesture = useEditGesture('pattern', () => {});
  return (
    <Knob
      label={t.volume(track.name)}
      tip={(text) => t.volumeTip(track.name, text)}
      hint={t.volumeHint}
      value={track.volume}
      min={0}
      max={MAX_VOLUME}
      defaultValue={DEFAULT_VOLUME}
      format={t.percent}
      color={color}
      onBegin={() => gesture.begin()}
      onChange={(volume) => {
        // Otro gesto (o perder el foco de la ventana) pudo cerrar este a medias.
        if (!gesture.active()) gesture.begin();
        gesture.edit((song) => {
          const found = song.tracks.find((other) => other.id === track.id);
          if (found) found.volume = volume;
        });
      }}
      onEnd={() => gesture.end()}
    />
  );
}
