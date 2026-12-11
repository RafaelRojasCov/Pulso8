import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { AudioSpike } from './spike/AudioSpike';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AudioSpike />
  </StrictMode>,
);
