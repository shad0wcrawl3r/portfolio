import { useEffect, useMemo, useState } from 'react';
import { ALGS, ago, isHmac, moments, parseToken, setClaims, sign, verify, type Token } from './jwt';
import { CopyButton, RAW, Seg, used } from './ui';

type Side = 'decode' | 'encode';
const HEADER = '{\n  "alg": "HS256",\n  "typ": "JWT"\n}';
const PAYLOAD = '{\n  "sub": "user-1"\n}';

function algOf(header: string): string {
  try {
    return String(JSON.parse(header).alg ?? '');
  } catch {
    return '';
  }
}

export function JwtMode({ sent }: { sent: { token: string; n: number } }) {
  const [side, setSide] = useState<Side>('decode');
  const [token, setToken] = useState('');
  const [header, setHeader] = useState(HEADER);
  const [payload, setPayload] = useState(PAYLOAD);
  // Kept apart: checking takes a public key, signing a private one.
  const [checkKey, setCheckKey] = useState('');
  const [signKey, setSignKey] = useState('');
  const [keyIsBase64, setKeyIsBase64] = useState(false);

  useEffect(() => {
    if (!sent.n) return;
    setToken(sent.token);
    setSide('decode');
  }, [sent]);

  const sides = <Seg label="Direction" options={[['decode', 'Decode'], ['encode', 'Encode']] as const} value={side} onChange={setSide} />;
  const keyField = (alg: string, value: string, set: (v: string) => void) => (
    <KeyField alg={alg} side={side} value={value} onChange={set} isBase64={keyIsBase64} onBase64={setKeyIsBase64} />
  );

  return side === 'decode' ? (
    <Decode
      sides={sides}
      token={token}
      setToken={setToken}
      secret={checkKey}
      isBase64={keyIsBase64}
      keyField={(alg) => keyField(alg, checkKey, setCheckKey)}
      onEdit={(t) => {
        setHeader(t.header);
        setPayload(t.payload);
        if (isHmac(t.alg) && checkKey) setSignKey(checkKey);
        setSide('encode');
      }}
    />
  ) : (
    <Encode
      sides={sides}
      header={header}
      setHeader={setHeader}
      payload={payload}
      setPayload={setPayload}
      secret={signKey}
      isBase64={keyIsBase64}
      keyField={(alg) => keyField(alg, signKey, setSignKey)}
    />
  );
}

function KeyField({ alg, side, value, onChange, isBase64, onBase64 }: { alg: string; side: Side; value: string; onChange: (v: string) => void; isBase64: boolean; onBase64: (v: boolean) => void }) {
  const hmac = isHmac(alg);
  const name = hmac ? 'Secret' : side === 'decode' ? 'Public key' : 'Private key';
  return (
    <div className="dc-block">
      <div className="dc-key">
        <b>{name}</b>
        {hmac && (
          <label className="dc-check dc-end">
            <input type="checkbox" checked={isBase64} onChange={(e) => onBase64(e.target.checked)} /> Secret is base64
          </label>
        )}
      </div>
      <textarea {...RAW} className="dc-value" aria-label={name} rows={hmac ? 1 : 5} placeholder={hmac ? 'The shared secret' : `-----BEGIN ${side === 'decode' ? 'PUBLIC' : 'PRIVATE'} KEY-----, or a JWK`} value={value} onChange={(e) => onChange(e.target.value)} />
      {hmac && !isBase64 && value.endsWith('\n') && (
        <p className="dc-note">
          The secret ends with a line break, which counts as part of it.
          <button type="button" className="pane-btn" onClick={() => onChange(value.replace(/\n+$/, ''))}>Remove it</button>
        </p>
      )}
    </div>
  );
}

type Check = { tone: 'ok' | 'bad' | ''; text: string };

function Decode({ sides, token, setToken, secret, isBase64, keyField, onEdit }: {
  sides: JSX.Element; token: string; setToken: (t: string) => void; secret: string; isBase64: boolean;
  keyField: (alg: string) => JSX.Element; onEdit: (t: Token) => void;
}) {
  const { parsed, error } = useMemo((): { parsed: Token | null; error: string } => {
    if (!token.trim()) return { parsed: null, error: '' };
    try {
      return { parsed: parseToken(token), error: '' };
    } catch (e) {
      return { parsed: null, error: (e as Error).message };
    }
  }, [token]);
  const [check, setCheck] = useState<Check>({ tone: '', text: '' });
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!parsed) return;
    if (parsed.alg.toLowerCase() === 'none') return setCheck({ tone: 'bad', text: 'Unsigned: anyone could have made this token' });
    if (!secret) return setCheck({ tone: '', text: `Signature not checked. Add the ${isHmac(parsed.alg) ? 'secret' : 'public key'} to check it.` });
    let current = true;
    verify(parsed, secret, isBase64).then(
      (ok) => {
        if (!current) return;
        setCheck(ok ? { tone: 'ok', text: 'Signature is valid' } : { tone: 'bad', text: 'Signature doesn’t match this key' });
        used('jwt', 'verify');
      },
      (e: Error) => current && setCheck({ tone: 'bad', text: e.message }),
    );
    return () => {
      current = false;
    };
  }, [parsed, secret, isBase64]);

  const times = parsed ? moments(parsed.claims, now) : [];
  return (
    <>
      <section className="terminal mm-pane" aria-label="Token">
        <div className="term-head">{sides}</div>
        <textarea
          {...RAW}
          className="dc-area dc-token"
          aria-label="Token"
          aria-invalid={!!error}
          placeholder="Paste a JWT. A “Bearer” prefix is fine."
          value={token}
          onChange={(e) => {
            setToken(e.target.value);
            used('jwt', 'decode');
          }}
        />
        {parsed && parsed.alg.toLowerCase() !== 'none' && keyField(parsed.alg)}
        <div className="mm-foot" role="status">
          {error ? <span className="mm-err">{error}</span> : <span className={check.tone === 'ok' ? 'dc-ok' : check.tone === 'bad' ? 'mm-err' : ''}>{parsed ? check.text : ''}</span>}
        </div>
      </section>

      <section className="terminal mm-pane" aria-label="Contents">
        <div className="term-head">
          <span>Contents</span>
          <button type="button" className="pane-btn dc-end" disabled={!parsed} onClick={() => parsed && onEdit(parsed)}>Edit and sign again</button>
        </div>
        <div className="dc-scroll">
          {!parsed && <div className="dc-empty"><p>{error ? 'Fix the token to see what’s inside.' : 'The header, claims and dates show up here.'}</p></div>}
          {parsed && (
            <>
              {times.length > 0 && (
                <dl className="dc-times">
                  {times.map((m) => (
                    <div key={m.claim} className={m.bad ? 'bad' : ''}>
                      <dt>{m.label}</dt>
                      <dd>
                        {ago(m.date, now)}
                        <span title={m.date.toISOString()}>{m.date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'medium' })}</span>
                      </dd>
                    </div>
                  ))}
                </dl>
              )}
              <Json title="Payload" text={parsed.payload} />
              <Json title="Header" text={parsed.header} />
            </>
          )}
        </div>
      </section>
    </>
  );
}

function Json({ title, text }: { title: string; text: string }) {
  return (
    <div className="dc-block">
      <div className="dc-key"><b>{title}</b><span className="pane-actions"><CopyButton text={text} /></span></div>
      <pre className="dc-json" tabIndex={0} aria-label={title}>{text}</pre>
    </div>
  );
}

function Encode({ sides, header, setHeader, payload, setPayload, secret, isBase64, keyField }: {
  sides: JSX.Element; header: string; setHeader: (v: string) => void; payload: string; setPayload: (v: string) => void;
  secret: string; isBase64: boolean; keyField: (alg: string) => JSX.Element;
}) {
  const alg = algOf(header);
  const [result, setResult] = useState({ token: '', error: '' });

  useEffect(() => {
    let current = true;
    sign(header, payload, secret, isBase64).then(
      (token) => {
        if (!current) return;
        setResult({ token, error: '' });
        used('jwt', 'sign');
      },
      (e: Error) => current && setResult({ token: '', error: e.message }),
    );
    return () => {
      current = false;
    };
  }, [header, payload, secret, isBase64]);

  function pick(next: string) {
    try {
      setHeader(JSON.stringify({ ...JSON.parse(header), alg: next }, null, 2));
    } catch {
      setHeader(JSON.stringify({ alg: next, typ: 'JWT' }, null, 2));
    }
  }
  const lasting = (seconds: number) => {
    const iat = Math.floor(Date.now() / 1000);
    return setClaims(payload, { iat, exp: iat + seconds });
  };
  const canSet = lasting(0) !== null;
  const expiry = (label: string, seconds: number) => (
    <button type="button" disabled={!canSet} onClick={() => setPayload(lasting(seconds) ?? payload)}>{label}</button>
  );
  const short = isHmac(alg) && !isBase64 && secret && new TextEncoder().encode(secret).length < Number(alg.slice(2)) / 8;

  return (
    <>
      <section className="terminal mm-pane" aria-label="Contents to sign">
        <div className="term-head">
          {sides}
          <select className="select mm-examples" aria-label="Algorithm" value={(ALGS as readonly string[]).includes(alg) ? alg : ''} onChange={(e) => pick(e.target.value)}>
            <option value="" disabled>Algorithm</option>
            {ALGS.map((a) => <option key={a}>{a}</option>)}
          </select>
        </div>
        <div className="dc-scroll">
          <div className="dc-block">
            <div className="dc-key">
              <b>Payload</b>
              <span className="pane-actions"><span className="dc-label">Expires in</span>{expiry('1 hour', 3600)}{expiry('1 day', 86400)}</span>
            </div>
            <textarea {...RAW} className="dc-value" aria-label="Payload" rows={Math.min(Math.max(payload.split('\n').length, 5), 18)} value={payload} onChange={(e) => setPayload(e.target.value)} />
          </div>
          <div className="dc-block">
            <div className="dc-key"><b>Header</b></div>
            <textarea {...RAW} className="dc-value" aria-label="Header" rows={Math.min(Math.max(header.split('\n').length, 4), 10)} value={header} onChange={(e) => setHeader(e.target.value)} />
          </div>
          {alg !== 'none' && keyField(alg)}
        </div>
      </section>

      <section className="terminal mm-pane" aria-label="Signed token">
        <div className="term-head"><span>Token</span></div>
        <textarea {...RAW} className="dc-area dc-token" aria-label="Signed token" readOnly placeholder="The signed token shows up here." value={result.token} />
        <div className="mm-foot">
          <span className={result.error && secret ? 'mm-err' : ''} role="status">
            {result.error || (alg === 'none' ? 'Unsigned: only useful for testing' : short ? `Fine for testing. ${alg} should have a secret of at least ${Number(alg.slice(2)) / 8} bytes.` : '')}
          </span>
          <span className="pane-actions"><CopyButton text={result.token} disabled={!result.token} /></span>
        </div>
      </section>
    </>
  );
}
