import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { StreamLanguage } from '@codemirror/language';
import { CircleAlert, CircleCheck, CircleDashed } from 'lucide-react';
import type { EditorView } from '@codemirror/view';
import { Transaction } from '@codemirror/state';
import { Editor } from '../mermaid/Editor';
import { ALGS, ago, isHmac, moments, parseToken, publicFrom, setClaims, sign, unsigned, verify, type Token } from './jwt';
import { CopyButton, RAW, used } from './ui';

/** Colours the three parts of a token: header, payload, signature. */
const jwt = StreamLanguage.define<{ part: number }>({
  name: 'jwt',
  startState: () => ({ part: 0 }),
  token(s, state) {
    if (s.eat('.')) {
      state.part++;
      return 'operator';
    }
    s.eatWhile(/[^.]/);
    return ['keyword', 'string', 'typeName'][state.part] ?? null;
  },
});

const SAMPLE_KEY = 'a-demo-secret-of-at-least-32-bytes';
const SAMPLE = {
  header: '{\n  "alg": "HS256",\n  "typ": "JWT"\n}',
  payload: '{\n  "sub": "1234567890",\n  "name": "Demo User",\n  "admin": true,\n  "iat": 1766620800\n}',
};

type Status = { tone: 'ok' | 'bad' | ''; text: string; canSign?: boolean };
type Doc = { from: 'token' | 'contents'; token: string; header: string; payload: string };

function algOf(header: string): string {
  try {
    return String(JSON.parse(header).alg ?? '');
  } catch {
    return '';
  }
}

/**
 * Token and contents side by side. Whichever was edited last is the original: a pasted token is
 * only ever checked, never changed, while edited contents are signed again.
 */
export function JwtMode({ tabs }: { tabs: ReactNode }) {
  const [doc, setDoc] = useState<Doc>({ from: 'contents', token: '', ...SAMPLE });
  const [secret, setSecret] = useState(SAMPLE_KEY);
  const [isBase64, setIsBase64] = useState(false);
  const [publicKey, setPublicKey] = useState('');
  const [privateKey, setPrivateKey] = useState('');
  const [status, setStatus] = useState<Status>({ tone: '', text: '' });
  const [now, setNow] = useState(Date.now);
  const editor = useRef<EditorView | null>(null);
  const ours = useRef(false); // the editor is being filled in, not typed into

  const { from, token, header, payload } = doc;
  const { parsed, error } = useMemo((): { parsed: Token | null; error: string } => {
    if (!token.trim()) return { parsed: null, error: '' };
    try {
      return { parsed: parseToken(token), error: '' };
    } catch (e) {
      return { parsed: null, error: (e as Error).message };
    }
  }, [token]);
  const alg = from === 'token' ? parsed?.alg ?? algOf(header) : algOf(header);
  const hmac = isHmac(alg);
  const none = alg.toLowerCase() === 'none';
  const signKey = hmac ? secret : privateKey;

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  // Contents edited: build and sign the token.
  useEffect(() => {
    if (from !== 'contents') return;
    let current = true;
    const show = (next: string, s: Status) => {
      if (!current) return;
      setStatus(s);
      setDoc((d) => ({ ...d, token: next }));
      const view = editor.current;
      if (!view || view.state.doc.toString() === next) return;
      ours.current = true;
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: next }, annotations: Transaction.addToHistory.of(false) });
      ours.current = false;
    };
    (async () => {
      try {
        const made = await sign(header, payload, signKey, isBase64);
        if (none) return show(made, { tone: 'bad', text: 'Unsigned: only useful for testing' });
        if (!hmac && publicKey.trim() && !(await verify(parseToken(made), publicKey, false))) return show(made, { tone: 'bad', text: 'Signed, but the public key belongs to a different private key' });
        const min = Number(alg.slice(2)) / 8;
        const short = hmac && !isBase64 && new TextEncoder().encode(secret).length < min;
        show(made, { tone: 'ok', text: short ? `Signed. For real use, ${alg} needs a secret of at least ${min} bytes.` : 'Signed' });
      } catch (e) {
        let bare = '';
        try {
          bare = unsigned(header, payload);
        } catch {
          // Half-typed JSON: keep the last token and say what's wrong.
          if (current) setStatus({ tone: 'bad', text: (e as Error).message });
          return;
        }
        show(bare, { tone: signKey ? 'bad' : '', text: signKey ? (e as Error).message : `Not signed yet. Add the ${hmac ? 'secret' : 'private key'} to sign it.` });
      }
    })();
    return () => {
      current = false;
    };
  }, [from, header, payload, signKey, isBase64, publicKey, hmac, none, alg, secret]);

  // Token edited or pasted: check it, and leave it alone.
  useEffect(() => {
    if (from !== 'token') return;
    if (!parsed) return setStatus({ tone: 'bad', text: error });
    if (none) return setStatus({ tone: 'bad', text: 'Unsigned: anyone could have made this token' });
    const key = hmac ? secret : publicKey.trim() || privateKey.trim();
    if (!parsed.signature.length) return setStatus({ tone: 'bad', text: 'The signature is missing', canSign: !!signKey });
    if (!key) return setStatus({ tone: '', text: `Signature not checked. Add the ${hmac ? 'secret' : 'public key'} to check it.` });
    let current = true;
    (async () => {
      try {
        const good = await verify(parsed, hmac || publicKey.trim() ? key : await publicFrom(alg, privateKey), hmac && isBase64);
        if (!current) return;
        setStatus(good ? { tone: 'ok', text: 'Signature is valid' } : { tone: 'bad', text: `Signature doesn’t match this ${hmac ? 'secret' : 'key'}`, canSign: !!signKey });
        used('jwt', 'verify');
      } catch (e) {
        if (current) setStatus({ tone: 'bad', text: (e as Error).message });
      }
    })();
    return () => {
      current = false;
    };
  }, [from, parsed, error, secret, publicKey, privateKey, isBase64, hmac, none, alg, signKey]);

  function onToken(next: string) {
    if (ours.current) return;
    if (secret === SAMPLE_KEY) setSecret(''); // the sample's secret says nothing about your token
    used('jwt', 'decode');
    let read: Token | null = null;
    try {
      read = parseToken(next);
    } catch {
      /* shown under the token */
    }
    setDoc((d) => ({ from: 'token', token: next, header: read?.header ?? d.header, payload: read?.payload ?? d.payload }));
  }
  function edit(part: Partial<Doc>) {
    setDoc((d) => ({ ...d, ...part, from: 'contents' }));
    used('jwt', 'sign');
  }
  function pick(next: string) {
    try {
      edit({ header: JSON.stringify({ ...JSON.parse(header), alg: next }, null, 2) });
    } catch {
      edit({ header: JSON.stringify({ alg: next, typ: 'JWT' }, null, 2) });
    }
  }
  const lasting = (seconds: number) => {
    const iat = Math.floor(Date.now() / 1000);
    return setClaims(payload, { iat, exp: iat + seconds });
  };
  const canSet = lasting(0) !== null;
  const expiry = (label: string, seconds: number) => (
    <button type="button" disabled={!canSet} onClick={() => edit({ payload: lasting(seconds) ?? payload })}>{label}</button>
  );

  const claims = useMemo(() => {
    try {
      return JSON.parse(payload) as Record<string, unknown>;
    } catch {
      return {};
    }
  }, [payload]);
  const times = claims && typeof claims === 'object' ? moments(claims, now) : [];
  const stale = from === 'token' && !!error;
  // What the key says about the token, shown beside the key. Trouble reading the token is shown under the token.
  const result = stale || !token.trim() ? '' : status.text;
  const { tone } = status;
  const Icon = tone === 'ok' ? CircleCheck : tone === 'bad' ? CircleAlert : CircleDashed;
  const rows = (text: string, min: number, max: number) => Math.min(Math.max(text.split('\n').length, min), max);

  return (
    <>
      <section className="terminal mm-pane dc-jwt" aria-label="Token">
        <div className="term-head">
          {tabs}
          <span className="dc-side">Token</span>
          <button type="button" className="pane-btn dc-end" onClick={() => editor.current?.dispatch({ changes: { from: 0, to: editor.current.state.doc.length } })}>Clear</button>
        </div>
        <Editor initial="" language={jwt} label="Token" problem={null} viewRef={editor} onChange={onToken} />
        <div className="mm-foot">
          <span role="status" className={stale ? 'mm-err' : ''}>
            {!token.trim() && from === 'token' ? 'Paste a JWT. A “Bearer” prefix is fine.' : stale ? error : ''}
          </span>
          <span className="pane-actions">
            <CopyButton text={token} disabled={!token} />
          </span>
        </div>
      </section>

      <section className="terminal mm-pane" aria-label="Contents">
        <div className="term-head">
          <span>Contents</span>
          <select className="select mm-examples" aria-label="Algorithm" value={(ALGS as readonly string[]).includes(alg) ? alg : ''} onChange={(e) => pick(e.target.value)}>
            <option value="" disabled>{alg || 'Algorithm'}</option>
            {ALGS.map((a) => <option key={a}>{a}</option>)}
          </select>
        </div>
        <div className={`dc-scroll${stale ? ' stale' : ''}`}>
          <div className="dc-block dc-part-header">
            <div className="dc-key"><b>Header</b></div>
            <textarea {...RAW} className="dc-value" aria-label="Header" rows={rows(header, 3, 10)} value={header} onChange={(e) => edit({ header: e.target.value })} />
          </div>
          <div className="dc-block dc-part-payload">
            <div className="dc-key">
              <b>Payload</b>
              <span className="pane-actions"><span className="dc-label">Expires in</span>{expiry('1 hour', 3600)}{expiry('1 day', 86400)}</span>
            </div>
            <textarea {...RAW} className="dc-value" aria-label="Payload" rows={rows(payload, 4, 20)} value={payload} onChange={(e) => edit({ payload: e.target.value })} />
            {times.length > 0 && (
              <dl className="dc-times">
                {times.map((m) => (
                  <div key={m.claim} className={m.bad ? 'bad' : ''}>
                    <dt>{m.label}</dt>
                    <dd>{ago(m.date, now)}<span title={m.date.toISOString()}>{m.date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'medium' })}</span></dd>
                  </div>
                ))}
              </dl>
            )}
          </div>
          {!none && (
            <div className="dc-block dc-part-signature">
              {hmac ? (
                <>
                  <div className="dc-key">
                    <b>Secret</b>
                    <label className="dc-check dc-end"><input type="checkbox" checked={isBase64} onChange={(e) => setIsBase64(e.target.checked)} /> Secret is base64</label>
                  </div>
                  <textarea {...RAW} className="dc-value" aria-label="Secret" rows={1} placeholder="The shared secret" value={secret} onChange={(e) => setSecret(e.target.value)} />
                  {!isBase64 && secret.endsWith('\n') && (
                    <p className="dc-note">
                      The secret ends with a line break, which counts as part of it.
                      <button type="button" className="pane-btn" onClick={() => setSecret(secret.replace(/\n+$/, ''))}>Remove it</button>
                    </p>
                  )}
                </>
              ) : (
                <>
                  <div className="dc-key"><b>Public key</b><span>checks the signature</span></div>
                  <textarea {...RAW} className="dc-value" aria-label="Public key" rows={4} placeholder="-----BEGIN PUBLIC KEY-----, or a JWK" value={publicKey} onChange={(e) => setPublicKey(e.target.value)} />
                  <div className="dc-key"><b>Private key</b><span>signs, only needed when you edit</span></div>
                  <textarea {...RAW} className="dc-value" aria-label="Private key" rows={4} placeholder="-----BEGIN PRIVATE KEY-----, or a JWK" value={privateKey} onChange={(e) => setPrivateKey(e.target.value)} />
                </>
              )}
            </div>
          )}
        </div>
        <div className="mm-foot dc-result">
          <span role="status" className={tone === 'ok' ? 'dc-ok' : tone === 'bad' ? 'mm-err' : ''}>
            {result && <Icon size={16} strokeWidth={1.5} aria-hidden />}
            {result}
          </span>
          {result && status.canSign && <span className="pane-actions"><button type="button" onClick={() => edit({})}>Sign with this key</button></span>}
        </div>
      </section>
    </>
  );
}
