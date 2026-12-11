import { es } from '../i18n/es';

/** Biblioteca de sonidos. */
export function SoundLibrary() {
  return (
    <aside aria-label={es.sounds.title} className="flex min-h-0 flex-col border-r border-line bg-panel">
      <h2 className="flex h-bar shrink-0 items-center px-4 text-title font-medium">{es.sounds.title}</h2>
      <div className="min-h-0 flex-1 overflow-y-auto" />
    </aside>
  );
}
