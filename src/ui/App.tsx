import { useEffect, useState } from 'react';
import { playback, usePlayback } from '../audio/playback';
import { es } from '../i18n/es';
import { useStudio } from '../song/store';
import { BottomPanel } from './BottomPanel';
import { CreatorDialog } from './creator/CreatorDialog';
import { Notice } from './components/Notice';
import { fileUi, useFileUi } from './fileUi';
import { keyOff, keyOn } from './notePreview';
import { session } from './appSession';
import { PatternBar } from './pattern/PatternBar';
import { PatternView } from './pattern/PatternView';
import { PIANO_ROLL_ID, PianoRoll } from './piano/PianoRoll';
import { RollTools } from './piano/RollTools';
import { SoundLibrary } from './SoundLibrary';
import { TopBar } from './TopBar';
import { UnsavedDialog } from './UnsavedDialog';
import { useShortcuts } from './useShortcuts';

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

function FileNotice() {
  const message = useFileUi((s) => s.message);
  return (
    <Notice
      lift
      message={message}
      action={{ label: es.notice.understood, onClick: fileUi.dismiss }}
      onDismiss={fileUi.dismiss}
    />
  );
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

export function App() {
  const [panelOpen, setPanelOpen] = useState(true);
  useAudioOnFirstGesture();
  useShortcuts({
    toggle: playback.toggle,
    stop: playback.stop,
    undo: () => useStudio.getState().undo(),
    redo: () => useStudio.getState().redo(),
    save: () => void session.save(),
    saveAs: () => void session.saveAs(),
    open: () => void session.open(),
    selectedTrack: () => {
      const { song, selectedTrackId } = useStudio.getState();
      return song.tracks.find((t) => t.id === selectedTrackId)!;
    },
    preview: keyOn,
    previewOff: keyOff,
  });

  const openRoll = () => {
    setPanelOpen(true);
    // Plegado no admite el foco: se espera a que se despliegue.
    requestAnimationFrame(() => document.getElementById(PIANO_ROLL_ID)?.focus({ preventScroll: true }));
  };

  return (
    <div className="grid h-full min-h-[720px] min-w-[1280px] grid-cols-[var(--spacing-sidebar)_minmax(0,1fr)] grid-rows-[var(--spacing-topbar)_minmax(0,1fr)] select-none">
      <TopBar />
      <SoundLibrary />
      <div className="flex min-h-0 flex-col">
        <main aria-label={es.patterns.area} className="flex min-h-0 flex-1 flex-col">
          <PatternBar />
          <PatternView onOpenRoll={openRoll} />
        </main>
        <BottomPanel open={panelOpen} onOpenChange={setPanelOpen} tools={<RollTools />}>
          <PianoRoll />
        </BottomPanel>
      </div>
      <PlaybackError />
      <FileNotice />
      <UnsavedDialog />
      <CreatorDialog />
    </div>
  );
}
