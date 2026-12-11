import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { es } from './i18n/es';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <h1>{es.app.title}</h1>
  </StrictMode>,
);
