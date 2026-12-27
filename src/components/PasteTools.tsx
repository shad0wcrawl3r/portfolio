import { Suspense, createContext, lazy, useContext, useEffect, useState } from 'react';
import { track } from '../analytics';

const TOOLS = [
  { href: '/k8s/', name: 'Kubernetes', title: '~/k8s — read, fix and explain Kubernetes YAML', App: lazy(() => import('../k8s/K8sApp').then((m) => ({ default: m.K8sApp }))) },
  { href: '/decode/', name: 'Decoder', title: '~/decode — base64 and JWT', App: lazy(() => import('../decode/DecodeApp').then((m) => ({ default: m.DecodeApp }))) },
] as const;
type Href = (typeof TOOLS)[number]['href'];
const current = (): Href => (location.pathname.startsWith('/decode') ? '/decode/' : '/k8s/');

const Switch = createContext<{ now: Href; go: (to: Href) => void } | null>(null);

/**
 * The tools you paste into. Nothing is stored, so moving between them can't reload the page:
 * that would lose what was pasted. Each keeps its own address and stays mounted once opened.
 */
export function PasteTools() {
  const [now, setNow] = useState<Href>(current);
  const [opened, setOpened] = useState<Href[]>([now]);

  function show(to: Href) {
    setNow(to);
    setOpened((o) => (o.includes(to) ? o : [...o, to]));
    document.title = TOOLS.find((t) => t.href === to)!.title;
  }
  useEffect(() => {
    const onBack = () => show(current());
    window.addEventListener('popstate', onBack);
    return () => window.removeEventListener('popstate', onBack);
  }, []);
  function go(to: Href) {
    if (to === now) return;
    history.pushState(null, '', to);
    show(to);
    track('$pageview');
  }

  return (
    <Switch.Provider value={{ now, go }}>
      {TOOLS.map(({ href, App }) => opened.includes(href) && <div key={href} hidden={href !== now}><Suspense><App /></Suspense></div>)}
    </Switch.Provider>
  );
}

/** The page's title, with the other tool one click away. */
export function ToolTitle({ here }: { here: Href }) {
  const tools = useContext(Switch);
  return (
    <div className="pt-title">
      {TOOLS.map(({ href, name }) =>
        href === here ? (
          <h1 key={href}>{name}</h1>
        ) : (
          <a
            key={href}
            href={href}
            onClick={(e) => {
              if (!tools || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; // new tab or window
              e.preventDefault();
              tools.go(href);
            }}
          >
            {name}
          </a>
        ),
      )}
    </div>
  );
}

export const PrivacyNote = () => <footer className="pt-privacy">Nothing you paste is saved or sent anywhere.</footer>;
