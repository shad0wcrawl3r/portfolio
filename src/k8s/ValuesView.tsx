import { useState } from 'react';
import { Download, Plus, Trash2 } from 'lucide-react';
import { download } from '../whisper/format';
import { size } from '../decode/base64';
import { ago, moments, parseToken, type Token } from '../decode/jwt';
import { CopyButton, RAW } from '../decode/ui';
import type { Resource } from './model';
import { addEntry, encodeInPlace, entriesOf, removeEntry, setValue, validKey, type Entry } from './values';

export type Change = (next: string, action: string) => void;

const readToken = (text: string): Token | null => {
  if (!text.startsWith('eyJ')) return null;
  try {
    return parseToken(text.trim());
  } catch {
    return null;
  }
};

/** The decoded, editable content of a Secret or ConfigMap. */
export function Values({ r, source, change }: { r: Resource; source: string; change: Change }) {
  const [key, setKey] = useState('');
  const entries = entriesOf(r);
  const wrong = key && !validKey(key) ? 'Use only letters, digits, “-”, “_” and “.”' : entries.some((e) => e.key === key) ? 'That key already exists.' : '';
  return (
    <div className="k8-values">
      {entries.map((e, i) => <EntryView key={i} entry={e} secret={r.kind === 'Secret'} source={source} change={change} />)}
      <form
        className="dc-add"
        onSubmit={(e) => {
          e.preventDefault();
          if (!key || wrong) return;
          change(addEntry(source, r, key), 'add_key');
          setKey('');
        }}
      >
        <input {...RAW} className="dc-input" aria-label={`New key in ${r.name}`} placeholder="NEW_KEY" value={key} onChange={(e) => setKey(e.target.value)} />
        <button type="submit" className="pane-btn" disabled={!key || !!wrong}><Plus size={13} strokeWidth={1.5} aria-hidden /> Add key</button>
        {wrong && <span className="mm-err" role="status">{wrong}</span>}
      </form>
    </div>
  );
}

function EntryView({ entry, secret, source, change }: { entry: Entry; secret: boolean; source: string; change: Change }) {
  const [open, setOpen] = useState(false);
  const { value, error, key, field, encoded } = entry;
  const text = value?.text ?? null;
  const token = text === null ? null : readToken(text);
  const set = (next: string) => change(setValue(source, entry, next), 'edit_value');
  return (
    <div className="dc-entry">
      <div className="dc-key">
        <b>{key}</b>
        {(field === 'stringData' || field === 'binaryData') && <span>{field}</span>}
        <span className="pane-actions">
          {token && <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide' : 'Show'} token contents</button>}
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
          {encoded && error?.startsWith('Not valid base64') && (
            <button type="button" className="pane-btn" onClick={() => change(encodeInPlace(source, entry), 'encode_in_place')}>Encode it</button>
          )}
        </p>
      )}
      {token && open && (
        <div className="k8-token">
          {moments(token.claims, Date.now()).map((m) => <p key={m.claim} className={m.bad ? 'dc-note' : ''}>{m.label} {ago(m.date, Date.now())}</p>)}
          <pre className="dc-json">{token.payload}</pre>
        </div>
      )}
      {/* The classic mistake: echo adds a line break that ends up inside the password. */}
      {secret && text && /^[^\n]*\r?\n$/.test(text) && (
        <p className="dc-note">
          Ends with a line break, which is part of the value.
          <button type="button" className="pane-btn" onClick={() => set(text.replace(/\r?\n$/, ''))}>Remove it</button>
        </p>
      )}
    </div>
  );
}
