import { useMemo, useRef, useState, type ReactNode } from 'react';
import { Download, Upload } from 'lucide-react';
import { download } from '../whisper/format';
import { fromBase64, readBytes, size, toBase64, type Decoded } from './base64';
import { CopyButton, RAW, used } from './ui';

const LIMIT = 5 * 1024 * 1024;
type Input = { from: 'plain'; text: string } | { from: 'encoded'; text: string } | { from: 'file'; name: string; bytes: Uint8Array };

export function Base64Mode({ tabs }: { tabs: ReactNode }) {
  // The side edited last is the input; the other side follows it.
  const [input, setInput] = useState<Input>({ from: 'plain', text: '' });
  const [urlSafe, setUrlSafe] = useState(false);
  const [failed, setFailed] = useState('');
  const file = useRef<HTMLInputElement>(null);

  const { encoded, decoded, error } = useMemo((): { encoded: string; decoded: Decoded | null; error: string } => {
    if (input.from === 'plain') return { encoded: toBase64(input.text, urlSafe), decoded: { ...readBytes(new Uint8Array()), text: input.text }, error: '' };
    if (input.from === 'file') return { encoded: toBase64(input.bytes, urlSafe), decoded: readBytes(input.bytes), error: '' };
    try {
      return { encoded: input.text, decoded: readBytes(fromBase64(input.text)), error: '' };
    } catch (e) {
      return { encoded: input.text, decoded: null, error: (e as Error).message };
    }
  }, [input, urlSafe]);

  function type(from: 'plain' | 'encoded', text: string) {
    setFailed('');
    setInput({ from, text });
    used('base64', from === 'plain' ? 'encode' : 'decode');
  }
  async function openFile(f: File) {
    if (f.size > LIMIT) return setFailed(`${f.name} is ${size(f.size)}. The limit is ${size(LIMIT)}.`);
    setFailed('');
    setInput({ from: 'file', name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
    used('base64', 'encode_file');
  }
  function changeAlphabet(safe: boolean) {
    // Rewrite a pasted value too, as long as it can be read.
    if (input.from === 'encoded' && decoded) setInput({ from: 'encoded', text: toBase64(decoded.bytes, safe) });
    setUrlSafe(safe);
  }

  const binary = decoded && decoded.text === null;
  const endsWithBreak = decoded?.text?.endsWith('\n');
  const note = failed || (input.from === 'file' ? `From ${input.name}` : endsWithBreak ? 'Ends with a line break, which is part of the value' : '');

  return (
    <>
      <section className="terminal mm-pane" aria-label="Plain text">
        <div className="term-head">
          {tabs}
          <span className="dc-side">Plain text</span>
          <button type="button" className="pane-btn dc-end" onClick={() => file.current?.click()}>
            <Upload size={13} strokeWidth={1.5} aria-hidden /> Open file
          </button>
          <input
            ref={file}
            type="file"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void openFile(f);
              e.target.value = '';
            }}
          />
        </div>
        {binary ? (
          <div className="dc-empty">
            <p>This can’t be shown as text. Format: {decoded.kind}, {size(decoded.bytes.length)}.</p>
            <button type="button" className="pane-btn" onClick={() => download(input.from === 'file' ? input.name : 'decoded.bin', new Blob([decoded.bytes as BlobPart]))}>
              <Download size={13} strokeWidth={1.5} aria-hidden /> Download
            </button>
            <button type="button" className="pane-btn" onClick={() => setInput({ from: 'plain', text: '' })}>Clear</button>
          </div>
        ) : (
          <textarea {...RAW} className="dc-area" aria-label="Plain text" placeholder="Type or paste text to encode" value={decoded?.text ?? ''} onChange={(e) => type('plain', e.target.value)} />
        )}
        <div className="mm-foot">
          <span className={failed ? 'mm-err' : ''} role="status">{note}</span>
          <span className="pane-actions"><CopyButton text={decoded?.text ?? ''} disabled={!decoded?.text} /></span>
        </div>
      </section>

      <section className="terminal mm-pane" aria-label="Base64">
        <div className="term-head">
          <span>Base64</span>
          <label className="dc-check dc-end">
            <input type="checkbox" checked={urlSafe} onChange={(e) => changeAlphabet(e.target.checked)} /> URL-safe
          </label>
        </div>
        <textarea {...RAW} className="dc-area" aria-label="Base64" aria-invalid={!!error} placeholder="Or paste base64 to decode" value={encoded} onChange={(e) => type('encoded', e.target.value)} />
        <div className="mm-foot">
          <span className={error ? 'mm-err' : ''} role="status">{error}</span>
          <span className="pane-actions"><CopyButton text={encoded} disabled={!encoded} /></span>
        </div>
      </section>
    </>
  );
}
