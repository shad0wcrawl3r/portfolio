import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import './whisper.css';
import { WhisperApp } from './WhisperApp';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <WhisperApp />
  </StrictMode>,
);
