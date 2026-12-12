import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { App } from './ui/App';
import { attachHost, startAutosave } from './ui/appSession';
import { blockNativeContextMenu } from './ui/contextMenu';
import { packLibrary, userSounds } from './ui/packActions';

// Antes del primer dibujo: el menú del navegador («Recargar»…) no aparece en ningún sitio de la app.
blockNativeContextMenu();

// La canción recuperada va antes del primer dibujo: nunca se ve «Bosque» un instante. Los paquetes
// de sonidos, también: la biblioteca sale ya completa.
// El almacén no puede romper el arranque: sin él, la aplicación empieza con el ejemplo y sin paquetes.
await Promise.all([
  startAutosave().catch(() => {}),
  packLibrary.load().catch(() => {}),
  userSounds.load().catch(() => {}),
]);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

void attachHost().catch(() => {});

// Solo en una construcción para medir (`VITE_PULSO8_MEDIR=1`): la normal no lleva ni el código.
if (import.meta.env.VITE_PULSO8_MEDIR === '1') void import('./dev/medidor').then((m) => m.mount());
