import { useState } from 'react';
import { Terminal } from 'lucide-react';
import { trackOnce } from '../analytics';
import { CopyButton } from '../decode/ui';
import type { Need } from './check';
import { testCommand, whatToExpect } from './kubectl';

/** Something the cluster has to have, with a command to test that it does. */
export function NeedRow({ need }: { need: Need }) {
  const [open, setOpen] = useState(false);
  const { kind, name, ns, by, keys } = need;
  const command = testCommand(need);
  return (
    <li className="mf-need">
      <div>
        <b>{name}</b> <span>{kind}{ns && ` in ${ns}`}, used by {by.slice(0, 3).join(', ')}{by.length > 3 && ` and ${by.length - 3} more`}</span>
        {keys.length > 0 && <p>{keys.length === 1 ? 'Key' : 'Keys'}: {keys.join(', ')}</p>}
      </div>
      {command && (
        <button
          type="button"
          className="mf-test"
          aria-expanded={open}
          aria-label={`Test that ${kind} ${name} exists`}
          onClick={() => {
            setOpen(!open);
            trackOnce('k8s_used', { action: 'test_command' });
          }}
        >
          <Terminal size={13} strokeWidth={1.5} aria-hidden /> Test
        </button>
      )}
      {command && open && (
        <div className="mf-command">
          <div><code>{command}</code><CopyButton text={command} /></div>
          <p>{whatToExpect(need)}</p>
        </div>
      )}
    </li>
  );
}
