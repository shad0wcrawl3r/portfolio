import { Pencil, Plus, Trash2, Undo2 } from 'lucide-react';
import { LINES, SHAPES, direction, nounFor, type Doc, type Target } from './edit';

type Props = {
  doc: Doc | null;
  selected: Target | null;
  /** The source has an error, so the drawing no longer matches it. */
  stale: boolean;
  canUndo: boolean;
  onAdd: () => void;
  onEdit: () => void;
  onShape: (shape: string) => void;
  onLine: (line: string) => void;
  onDirection: (dir: string) => void;
  onRemove: () => void;
  onUndo: () => void;
};

const icon = { size: 13, strokeWidth: 1.5, 'aria-hidden': true } as const;

export function EditBar({ doc, selected, stale, canUndo, onAdd, onEdit, onShape, onLine, onDirection, onRemove, onUndo }: Props) {
  const noun = doc && nounFor(doc);
  const dir = doc && direction(doc);
  const canAdd = noun && (!selected || selected.name);
  return (
    <div className="mm-bar pane-actions" role="toolbar" aria-label="Edit the diagram">
      {stale || !doc ? (
        <span className="mm-hint">{stale ? 'Fix the error in the source to edit here' : ''}</span>
      ) : (
        <>
          {canAdd && <button type="button" onClick={onAdd}><Plus {...icon} />{selected ? `Add next ${noun}` : `Add ${noun}`}</button>}
          {selected ? (
            <>
              {selected.text !== null && (
                <button type="button" onClick={onEdit}><Pencil {...icon} />{selected.edge && !selected.text ? 'Add label' : 'Edit text'}</button>
              )}
              {selected.shape !== undefined && <Pick label="Shape" value={selected.shape} options={SHAPES} onPick={onShape} />}
              {selected.line !== undefined && <Pick label="Line" value={selected.line} options={LINES} onPick={onLine} />}
              <button type="button" onClick={onRemove}><Trash2 {...icon} />Delete</button>
            </>
          ) : (
            <>
              {dir && <Pick label="Direction" value={dir} options={DIRECTIONS} onPick={onDirection} />}
              <span className="mm-hint">Click anything to edit it</span>
            </>
          )}
        </>
      )}
      <button type="button" className="mm-undo" disabled={!canUndo} onClick={onUndo}><Undo2 {...icon} />Undo</button>
    </div>
  );
}

const DIRECTIONS = {
  TB: { label: 'Top to bottom' },
  LR: { label: 'Left to right' },
  BT: { label: 'Bottom to top' },
  RL: { label: 'Right to left' },
};

function Pick({ label, value, options, onPick }: { label: string; value: string; options: Record<string, { label: string }>; onPick: (v: string) => void }) {
  return (
    <select className="select mm-pick" aria-label={label} value={value} onChange={(e) => onPick(e.target.value)}>
      {!(value in options) && <option value={value} disabled>{label}</option>}
      {Object.entries(options).map(([k, o]) => <option key={k} value={k}>{o.label}</option>)}
    </select>
  );
}
