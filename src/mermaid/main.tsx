import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import './mermaid.css';
import { MermaidApp } from './MermaidApp';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <MermaidApp />
  </StrictMode>,
);
