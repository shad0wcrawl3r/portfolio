import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import '../mermaid/mermaid.css'; // the editor and split-pane layout
import './decode.css';
import { DecodeApp } from './DecodeApp';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <DecodeApp />
  </StrictMode>,
);
