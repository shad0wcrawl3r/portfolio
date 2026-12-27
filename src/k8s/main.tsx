import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import '../components/paste-tools.css';
import { PasteTools } from '../components/PasteTools';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <PasteTools />
  </StrictMode>,
);
