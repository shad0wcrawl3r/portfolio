import { useEffect, useState, type ReactNode } from 'react';
import { Check, Copy } from 'lucide-react';
import { trackOnce } from '../analytics';

export type Mode = 'base64' | 'jwt';

/** Only ever the mode and the kind of action, never what was pasted. */
export const used = (mode: Mode, action: string) => trackOnce('decoder_used', { mode, action });

export function CopyButton({ text, label = 'Copy', disabled }: { text: string; label?: string; disabled?: boolean }) {
  const [state, setState] = useState<'' | 'Copied' | 'Couldn’t copy'>('');
  useEffect(() => {
    if (!state) return;
    const id = setTimeout(() => setState(''), 1600);
    return () => clearTimeout(id);
  }, [state]);
  return (
    <button
      type="button"
      className="pane-btn"
      disabled={disabled}
      onClick={() => navigator.clipboard.writeText(text).then(() => setState('Copied'), () => setState('Couldn’t copy'))}
    >
      {state === 'Copied' ? <Check size={13} strokeWidth={1.5} aria-hidden /> : <Copy size={13} strokeWidth={1.5} aria-hidden />}
      <span aria-live="polite">{state || label}</span>
    </button>
  );
}

/** Plain text entry: no spellcheck, autofill or corrections, which could change or share a secret. */
export const RAW = { spellCheck: false, autoComplete: 'off', autoCorrect: 'off', autoCapitalize: 'off', 'data-gramm': 'false' } as const;

export function Seg<T extends string>({ label, options, value, onChange }: { label: string; options: readonly (readonly [T, ReactNode])[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map(([v, text]) => (
        <button key={v} type="button" className={v === value ? 'active' : ''} aria-pressed={v === value} onClick={() => onChange(v)}>
          {text}
        </button>
      ))}
    </div>
  );
}
