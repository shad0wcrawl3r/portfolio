import { useEffect, useState } from 'react';
import { ToolNav } from '../components/ToolNav';
import { Base64Mode } from './Base64Mode';
import { JwtMode } from './JwtMode';
import { SecretMode } from './SecretMode';
import { Seg, type Mode } from './ui';

const MODES = [['secret', 'K8s Secret'], ['base64', 'Base64'], ['jwt', 'JWT']] as const;
const fromHash = (): Mode => MODES.find(([m]) => m === location.hash.slice(1))?.[0] ?? 'secret';

export function DecodeApp() {
  const [mode, setMode] = useState<Mode>(fromHash);
  const [sent, setSent] = useState({ token: '', n: 0 }); // a token opened from a Secret

  useEffect(() => {
    const onHash = () => setMode(fromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  function open(next: Mode) {
    setMode(next);
    history.replaceState(null, '', `#${next}`);
  }

  // Every mode stays mounted, so switching never loses what was typed.
  return (
    <div className="page mm-page">
      <ToolNav backTo="/tools/" backLabel="tools" />
      <header className="mm-head dc-head">
        <h1>Decoder</h1>
        <Seg label="What to decode" options={MODES} value={mode} onChange={open} />
        <p>Nothing you paste is saved or sent anywhere.</p>
      </header>
      <main className="mm-split" hidden={mode !== 'secret'}>
        <SecretMode
          onToken={(token) => {
            setSent({ token, n: sent.n + 1 });
            open('jwt');
          }}
        />
      </main>
      <main className="mm-split dc-even" hidden={mode !== 'base64'}><Base64Mode /></main>
      <main className="mm-split dc-even" hidden={mode !== 'jwt'}><JwtMode sent={sent} /></main>
    </div>
  );
}
