import { useEffect } from 'react';
import { playback, usePlayback } from '../audio/playback';
import { es } from '../i18n/es';
import { useStudio } from '../song/store';
import { BottomPanel } from './BottomPanel';
import { Notice } from './components/Notice';
import { PatternBar } from './pattern/PatternBar';
import { PatternView } from './pattern/PatternView';
import { PianoRoll } from './piano/PianoRoll';
import { SoundLibrary } from './SoundLibrary';
import { TopBar } from './TopBar';
import { useShortcuts } from './useShortcuts';

interface AppProps {
  /** Cmd o Ctrl + S. */
  onSave?: () => void;
}

/** Deja el motor listo con el primer clic o tecla: antes, el navegador no deja sonar. */
function useAudioOnFirstGesture() {
  useEffect(() => {
    const events = ['pointerdown', 'keydown'] as const;
    const detach = () => events.forEach((type) => window.removeEventListener(type, start, true));
    const start = () => {
      if (navigator.userActivation?.isActive === false) return;
      detach();
      playback.start();
    };
    events.forEach((type) => window.addEventListener(type, start, true));
    return detach;
  }, []);
}

function PlaybackError() {
  const { error } = usePlayback();
  return (
    <Notice
      message={error}
      action={{ label: es.notice.retry, onClick: playback.retry }}
      onDismiss={playback.dismissError}
    />
  );
}

export function App({ onSave = () => {} }: AppProps) {
  useAudioOnFirstGesture();
  useShortcuts({
    toggle: playback.toggle,
    undo: () => useStudio.getState().undo(),
    redo: () => useStudio.getState().redo(),
    save: onSave,
    selectedTrack: () => {
      const { song, selectedTrackId } = useStudio.getState();
      return song.tracks.find((t) => t.id === selectedTrackId)!;
    },
    preview: playback.preview,
    previewOff: playback.previewOff,
  });

  return (
    <div className="grid h-full min-h-[720px] min-w-[1280px] grid-cols-[var(--spacing-sidebar)_minmax(0,1fr)] grid-rows-[var(--spacing-topbar)_minmax(0,1fr)] select-none">
      <TopBar />
      <SoundLibrary />
      <div className="flex min-h-0 flex-col">
        <main aria-label={es.patterns.area} className="flex min-h-0 flex-1 flex-col">
          <PatternBar />
          <PatternView />
        </main>
        <BottomPanel>
          <PianoRoll />
        </BottomPanel>
      </div>
      <PlaybackError />
    </div>
  );
}
