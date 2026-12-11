import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { App } from './ui/App';
import { attachHost, startAutosave } from './ui/appSession';

// La canción recuperada va antes del primer dibujo: nunca se ve «Bosque» un instante.
// El almacén no puede romper el arranque: sin él, la aplicación empieza con el ejemplo.
await startAutosave().catch(() => {});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

void attachHost().catch(() => {});
