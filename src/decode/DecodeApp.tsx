import { useEffect, useState } from 'react';
import { PrivacyNote, ToolTitle } from '../components/PasteTools';
import { ToolNav } from '../components/ToolNav';
import { Base64Mode } from './Base64Mode';
import { JwtMode } from './JwtMode';
import { Seg, type Mode } from './ui';

const MODES = [['jwt', 'JWT'], ['base64', 'Base64']] as const;
const fromHash = (): Mode => MODES.find(([m]) => m === location.hash.slice(1))?.[0] ?? 'jwt';

export function DecodeApp() {
  const [mode, setMode] = useState<Mode>(fromHash);

  useEffect(() => {
    const onHash = () => {
      if (!location.pathname.startsWith('/decode')) return; // the other tool is showing
      // Secrets used to be a tab here.
      if (location.hash === '#secret') location.replace('/k8s/');
      else setMode(fromHash());
    };
    onHash();
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  function open(next: Mode) {
    setMode(next);
    history.replaceState(null, '', `#${next}`);
    // The tabs sit inside the pane that just got hidden, so keep the keyboard on the new pane's.
    setTimeout(() => document.querySelector<HTMLElement>(`main:not([hidden]) .dc-tabs .active`)?.focus());
  }

  const tabs = <div className="dc-tabs"><Seg label="What to decode" options={MODES} value={mode} onChange={open} /></div>;
  // Both stay mounted, so switching never loses what was typed.
  return (
    <div className="page mm-page">
      <ToolNav backTo="/tools/" backLabel="tools" />
      <header className="mm-head"><ToolTitle here="/decode/" /></header>
      <main className="mm-split dc-even" hidden={mode !== 'jwt'}><JwtMode tabs={tabs} /></main>
      <main className="mm-split dc-even" hidden={mode !== 'base64'}><Base64Mode tabs={tabs} /></main>
      <PrivacyNote />
    </div>
  );
}
