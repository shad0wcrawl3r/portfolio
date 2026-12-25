import { useMemo, useRef, useState } from 'react';
import { StreamLanguage } from '@codemirror/language';
import type { EditorView } from '@codemirror/view';
import { Download, Plus, Trash2 } from 'lucide-react';
import { Editor, patch, replaceAll } from '../mermaid/Editor';
import { download } from '../whisper/format';
import { size } from './base64';
import { parseToken } from './jwt';
import { addEntry, encodeInPlace, parseSecrets, removeEntry, setValue, validKey, type Entry, type Secret } from './secret';
import { CopyButton, RAW, used } from './ui';

const yaml = StreamLanguage.define({
  name: 'yaml',
  token(s) {
    if (s.eatSpace()) return null;
    if (s.match(/^#.*/)) return 'comment';
    if (s.match(/^(---|\.\.\.)$/)) return 'operator';
    if (s.match(/^("[^"]*"|[\w./-]+)(?=\s*:(\s|$))/)) return 'keyword';
    if (s.match(/^("(?:[^"\\]|\\.)*"?|'[^']*'?)/)) return 'string';
    if (s.match(/^[-:{}[\],|>]/)) return 'operator';
    s.match(/^[^\s{}[\],]+/) || s.next();
    return null;
  },
});

const EXAMPLE = `apiVersion: v1
kind: Secret
metadata:
  name: demo-api
  namespace: staging
type: Opaque
data:
  DB_USER: YXBwX3JlYWRlcg==
  DB_PASSWORD: Y29ycmVjdC1ob3JzZQo=  # made with echo, not echo -n
  API_TOKEN: ZXlKaGJHY2lPaUpJVXpJMU5pSXNJblI1Y0NJNklrcFhWQ0o5LmV5SnpkV0lpT2lKa1pXMXZJaXdpYm1GdFpTSTZJa1JsYlc4aUxDSnBZWFFpT2pFM05qY3lNalUyTURBc0ltVjRjQ0k2TVRjNU9EYzJNVFl3TUgwLnB4ZVA3VTE1cTR4T3hrQVN4a3MtbmQ1eEVHTXk4UGdDZ2ZyUkloUkotNm8=
`;

const isToken = (text: string) => {
  if (!text.startsWith('eyJ')) return false;
  try {
    return !!parseToken(text);
  } catch {
    return false;
  }
};

export function SecretMode({ onToken }: { onToken: (token: string) => void }) {
  const [source, setSource] = useState('');
  const editor = useRef<EditorView | null>(null);
  const parsed = useMemo(() => parseSecrets(source), [source]);
  const { secrets, others, problem } = parsed;
  const change = (next: string, action: string) => {
    if (editor.current) patch(editor.current, next);
    used('secret', action);
  };

  return (
    <>
      <section className="terminal mm-pane" aria-label="Manifest">
        <div className="term-head">
          <span>secret.yaml</span>
          <button type="button" className="pane-btn dc-end" onClick={() => editor.current && replaceAll(editor.current, EXAMPLE)}>Load example</button>
        </div>
        <Editor
          initial=""
          language={yaml}
          label="Secret manifest, as YAML or JSON"
          problem={problem}
          viewRef={editor}
          onChange={(code) => {
            setSource(code);
            if (code) used('secret', 'decode');
          }}
        />
        <div className="mm-foot">
          <span className={problem ? 'mm-err' : ''} role="status">
            {problem ? <>{problem.line && <b>Line {problem.line}: </b>}{problem.message}</> : ''}
          </span>
          <span className="pane-actions"><CopyButton text={source} label="Copy YAML" disabled={!source || !!problem} /></span>
        </div>
      </section>

      <section className="terminal mm-pane" aria-label="Decoded values">
        <div className="term-head"><span>Decoded values</span></div>
        <div className="dc-scroll">
          {!secrets.length && (
            <div className="dc-empty">
              {problem ? (
                <p>Fix the error in the manifest to see its values.</p>
              ) : others.length ? (
                <p>There’s no Secret here, only {[...new Set(others)].join(', ')}.</p>
              ) : source.trim() ? (
                <p>This doesn’t look like a Secret. It needs <code>kind: Secret</code> or a <code>data</code> section.</p>
              ) : (
                <>
                  <p>Paste a Secret into the editor, as YAML or JSON. Lists and several documents work too.</p>
                  <p><code>kubectl get secret my-secret -o yaml | pbcopy</code></p>
                </>
              )}
            </div>
          )}
          {secrets.map((s, i) => (
            <SecretView key={i} secret={s} source={source} change={change} onToken={onToken} />
          ))}
        </div>
      </section>
    </>
  );
}

type Change = (next: string, action: string) => void;

function SecretView({ secret, source, change, onToken }: { secret: Secret; source: string; change: Change; onToken: (t: string) => void }) {
  const [key, setKey] = useState('');
  const taken = secret.entries.some((e) => e.key === key);
  const wrong = key && !validKey(key) ? 'Use only letters, digits, “-”, “_” and “.”' : taken ? 'That key already exists.' : '';
  return (
    <section className="dc-secret">
      <h2>
        {secret.name || 'Unnamed Secret'}
        <span>{[secret.namespace, secret.type].filter(Boolean).join(' · ')}</span>
      </h2>
      {secret.entries.map((e, i) => (
        <EntryView key={i} entry={e} source={source} change={change} onToken={onToken} />
      ))}
      <form
        className="dc-add"
        onSubmit={(e) => {
          e.preventDefault();
          if (!key || wrong) return;
          change(addEntry(source, secret, key), 'add_key');
          setKey('');
        }}
      >
        <input {...RAW} className="dc-input" aria-label="New key" placeholder="NEW_KEY" value={key} onChange={(e) => setKey(e.target.value)} />
        <button type="submit" className="pane-btn" disabled={!key || !!wrong}><Plus size={13} strokeWidth={1.5} aria-hidden /> Add key</button>
        {wrong && <span className="mm-err" role="status">{wrong}</span>}
      </form>
    </section>
  );
}

function EntryView({ entry, source, change, onToken }: { entry: Entry; source: string; change: Change; onToken: (t: string) => void }) {
  const { value, error, key, field } = entry;
  const text = value?.text ?? null;
  const set = (next: string) => change(setValue(source, entry, next), 'edit_value');
  return (
    <div className="dc-entry">
      <div className="dc-key">
        <b>{key}</b>
        {field === 'stringData' && <span>stringData</span>}
        <span className="pane-actions">
          {text !== null && isToken(text) && <button type="button" onClick={() => onToken(text)}>Open as JWT</button>}
          {value && text === null && (
            <button type="button" onClick={() => download(key, new Blob([value.bytes as BlobPart]))}><Download size={13} strokeWidth={1.5} aria-hidden /> Download</button>
          )}
          {text !== null && <CopyButton text={text} disabled={!text} />}
          <button type="button" aria-label={`Remove ${key}`} title="Remove" onClick={() => change(removeEntry(source, entry), 'remove_key')}>
            <Trash2 size={13} strokeWidth={1.5} aria-hidden />
          </button>
        </span>
      </div>
      {text !== null ? (
        <textarea {...RAW} className="dc-value" aria-label={`Value of ${key}`} rows={Math.min(text.split('\n').length, 14)} value={text} onChange={(e) => set(e.target.value)} />
      ) : (
        <p className={error ? 'mm-err' : ''}>
          {error ?? `This can’t be shown as text. Format: ${value!.kind}, ${size(value!.bytes.length)}.`}
          {error?.startsWith('Not valid base64') && (
            <button type="button" className="pane-btn" onClick={() => change(encodeInPlace(source, entry), 'encode_in_place')}>Encode it</button>
          )}
        </p>
      )}
      {/* The classic mistake: echo adds a line break that ends up inside the password. */}
      {text && /^[^\n]*\r?\n$/.test(text) && (
        <p className="dc-note">
          Ends with a line break, which is part of the value.
          <button type="button" className="pane-btn" onClick={() => set(text.replace(/\r?\n$/, ''))}>Remove it</button>
        </p>
      )}
    </div>
  );
}
