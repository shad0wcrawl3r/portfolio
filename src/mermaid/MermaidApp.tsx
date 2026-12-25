import { useCallback, useEffect, useRef, useState } from 'react';
import { redo, undo, undoDepth } from '@codemirror/commands';
import type { EditorView } from '@codemirror/view';
import { Check, Copy, Download, Link } from 'lucide-react';
import { track, trackOnce } from '../analytics';
import { ToolNav } from '../components/ToolNav';
import { download } from '../whisper/format';
import { Canvas } from './Canvas';
import { EditBar } from './EditBar';
import { Editor, patch, replaceAll } from './Editor';
import { addNode, connect, describe, remove, setDirection, setLine, setShape, setText as setLabel } from './edit';
import { EXAMPLES } from './examples';
import { pngFile, svgFile } from './export';
import { draw, drawText, isValid, toProblem, type Drawing, type Problem, type Tone } from './render';
import { fromHash, hasShared, toHash } from './share';

type Mode = 'diagram' | 'text';
const DRAFT = 'mermaid-draft';
const TONE = 'mermaid-tone';

// Storage can be blocked or full; the editor works without it.
function load(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function save(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* not saved */
  }
}

// Retyping must not split a line in two (a `;` can), unless the edit adds a line itself.
const addsLine = (a: string, b: string) => b.trimEnd().split('\n').length > a.trimEnd().split('\n').length;

export function MermaidApp() {
  const [code, setCode] = useState(() => load(DRAFT) || EXAMPLES[0].code);
  const [ready, setReady] = useState(() => !hasShared(location.hash));
  const [tone, setTone] = useState<Tone>(() => (load(TONE) === 'light' ? 'light' : 'dark'));
  const [mode, setMode] = useState<Mode>('diagram');
  const [drawing, setDrawing] = useState<Drawing | null>(null);
  const [text, setText] = useState<string | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [done, setDone] = useState(''); // the action that just finished
  const [failed, setFailed] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const byHand = useRef(false); // the last change came from the diagram, so draw it at once
  const latest = useRef(code);
  const opened = useRef(code); // what the page started with, not something the visitor made
  latest.current = code;
  const editor = useRef<EditorView | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  const loadingShared = useRef(false);

  const onChange = useCallback((next: string) => {
    setCode(next);
    if (loadingShared.current) return;
    save(DRAFT, next);
    // The link describes the text it was opened with, not the edited one.
    if (hasShared(location.hash)) history.replaceState(null, '', location.pathname);
  }, []);

  // A shared diagram replaces the draft as an edit, so undo returns to the draft.
  useEffect(() => {
    let current = true;
    async function open() {
      if (!hasShared(location.hash)) return;
      try {
        const shared = await fromHash(location.hash);
        if (!current || !editor.current) return;
        loadingShared.current = true;
        replaceAll(editor.current, shared);
        loadingShared.current = false;
        opened.current = shared;
        track('mermaid_shared_link_opened');
        setFailed('');
      } catch {
        if (current) setFailed('That share link is damaged, so your last draft is open instead.');
      }
      if (current) setReady(true);
    }
    void open();
    window.addEventListener('hashchange', open);
    return () => {
      current = false;
      window.removeEventListener('hashchange', open);
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    let current = true;
    const id = setTimeout(async () => {
      try {
        const [d, txt] = await Promise.all([draw(code, tone), mode === 'text' ? drawText(code) : null]);
        if (!current) return;
        setDrawing(d);
        if (code !== opened.current) trackOnce('mermaid_diagram_drawn', { type: d.type });
        setText(txt);
        setProblem(null);
      } catch (e) {
        if (current) setProblem(toProblem(e));
      }
    }, byHand.current ? 0 : 200);
    byHand.current = false;
    return () => {
      current = false;
      clearTimeout(id);
    };
  }, [code, tone, mode, ready]);

  useEffect(() => {
    if (!done) return;
    const id = setTimeout(() => setDone(''), 1600);
    return () => clearTimeout(id);
  }, [done]);

  async function run(name: string, action: () => Promise<void>) {
    setFailed('');
    try {
      await action();
      setDone(name);
      track('mermaid_exported', { as: name, type: drawing?.type });
    } catch (e) {
      setFailed(e instanceof Error ? e.message : String(e));
    }
  }

  // ── editing on the diagram ──
  const doc = drawing?.doc ?? null;
  const selected = doc && selectedId ? describe(doc, selectedId) : null;
  // Between a keystroke and its redraw, positions in the tree are out of date.
  const live = !!doc && !problem && doc.code === code;

  // Forget a selection that the new drawing no longer has.
  useEffect(() => {
    if (!drawing) return;
    setSelectedId((id) => (id && describe(drawing.doc, id) ? id : null));
  }, [drawing]);
  useEffect(() => {
    if (!selectedId) setEditing(false);
  }, [selectedId]);

  function select(id: string | null) {
    setEditing(false);
    setSelectedId(id);
    const t = live && id ? describe(doc, id) : null;
    if (t) editor.current?.dispatch({ selection: { anchor: t.range.start, head: t.range.end }, scrollIntoView: true });
  }

  /** Apply a visual edit, but only if the result is still a valid diagram. */
  async function change(next: string | null, after: { select?: string | null; edit?: boolean; statements?: number } = {}) {
    if (!doc || !live || next === null || next === doc.code) return;
    setFailed('');
    const ok = await isValid(next, after.statements);
    if (latest.current !== doc.code || !editor.current) return; // typed in the meantime
    if (!ok) return setFailed('Mermaid can’t express that change here, so nothing was changed.');
    byHand.current = true;
    patch(editor.current, next);
    trackOnce('mermaid_edited_on_diagram', { type: drawing?.type });
    // A new part gets its text box once it has been drawn.
    if (after.select !== undefined) pending.current = { id: after.select, edit: !!after.edit };
  }
  const pending = useRef<{ id: string | null; edit: boolean } | null>(null);
  useEffect(() => {
    const p = pending.current;
    if (!p || !drawing) return;
    pending.current = null;
    setSelectedId(p.id);
    setEditing(p.edit);
  }, [drawing]);

  const add = (from?: string) => {
    const r = doc && addNode(doc, from);
    if (r) void change(r.code, { select: r.id, edit: true });
  };
  const removeSelected = () => {
    if (!doc || !selectedId || !live) return;
    const next = remove(doc, selectedId);
    if (next === null) setFailed('This part can only be removed in the source.');
    else void change(next, { select: null });
  };
  const retype = (value: string) => {
    if (!doc || !selectedId) return;
    const r = setLabel(doc, selectedId, value);
    if (r) void change(r.code, { select: r.id, statements: addsLine(doc.code, r.code) ? undefined : doc.statements.length });
    else if (value.trim() !== selected?.text) setFailed(value.trim() ? 'That name is already used in this diagram.' : 'This text can’t be empty.');
  };
  const step = (again = false) => {
    if (!editor.current) return;
    byHand.current = true;
    (again ? redo : undo)(editor.current);
  };

  const svg = () => {
    const el = stage.current?.querySelector('svg');
    if (!el || !drawing) throw new Error('There is no diagram to export yet.');
    return el;
  };
  const share = () =>
    run('link', async () => {
      const hash = await toHash(code);
      await navigator.clipboard.writeText(location.origin + location.pathname + hash);
    });
  const saveSvg = () =>
    run('svg', async () => download('diagram.svg', await svgFile(svg(), drawing!.width, drawing!.height), 'image/svg+xml'));
  const savePng = () =>
    run('png', async () => download('diagram.png', await pngFile(svg(), drawing!.width, drawing!.height, tone)));
  const copyText = () => run('text', () => navigator.clipboard.writeText(text ?? ''));

  const icon = (name: string, Icon: typeof Copy) =>
    done === name ? <Check size={13} strokeWidth={1.5} aria-hidden /> : <Icon size={13} strokeWidth={1.5} aria-hidden />;
  const cannotExport = !drawing || !!problem;

  return (
    <div className="page mm-page">
      <ToolNav backTo="/tools/" backLabel="tools" />
      <header className="mm-head">
        <h1>Mermaid editor</h1>
        <p>
          <span>Your draft is saved in this browser.</span>
          <a href="https://mermaid.js.org/intro/syntax-reference.html" target="_blank" rel="noreferrer">
            Syntax reference
          </a>
        </p>
      </header>

      <main className="mm-split">
        <section className="terminal mm-pane" aria-label="Source">
          <div className="term-head">
            <span className="term-dots" aria-hidden><i /><i /><i /></span>
            <span>diagram.mmd</span>
            <select
              className="select mm-examples"
              aria-label="Load an example"
              value=""
              onChange={(e) => {
                const ex = EXAMPLES.find((x) => x.name === e.target.value);
                if (!ex || !editor.current) return;
                opened.current = ex.code;
                replaceAll(editor.current, ex.code);
                track('mermaid_example_loaded', { example: ex.name });
              }}
            >
              <option value="" disabled>Examples</option>
              {EXAMPLES.map((x) => <option key={x.name}>{x.name}</option>)}
            </select>
          </div>
          <Editor initial={code} problem={problem} onChange={onChange} viewRef={editor} />
          <div className="mm-foot" role="status">
            {problem ? (
              <span className="mm-err">
                {problem.line && <b>Line {problem.line}: </b>}
                {problem.message}
              </span>
            ) : (
              <span>{drawing ? 'No errors' : 'Drawing…'}</span>
            )}
          </div>
        </section>

        <section className="terminal mm-pane" aria-label="Preview">
          <div className="term-head">
            <div className="seg" role="group" aria-label="Output">
              {(['diagram', 'text'] as const).map((m) => (
                <button key={m} type="button" className={mode === m ? 'active' : ''} aria-pressed={mode === m} onClick={() => setMode(m)}>
                  {m === 'diagram' ? 'Diagram' : 'Text'}
                </button>
              ))}
            </div>
            {mode === 'diagram' && (
              <div className="seg mm-tone" role="group" aria-label="Diagram colours">
                {(['dark', 'light'] as const).map((v) => (
                  <button
                    key={v}
                    type="button"
                    className={tone === v ? 'active' : ''}
                    aria-pressed={tone === v}
                    onClick={() => {
                      setTone(v);
                      save(TONE, v);
                    }}
                  >
                    {v === 'dark' ? 'Dark' : 'Light'}
                  </button>
                ))}
              </div>
            )}
          </div>

          {mode === 'diagram' ? (
            <>
              <EditBar
                doc={doc}
                selected={selected}
                stale={!!problem}
                canUndo={!!editor.current && undoDepth(editor.current.state) > 0}
                onAdd={() => add(selected?.id)}
                onEdit={() => setEditing(true)}
                onShape={(s) => doc && selectedId && void change(setShape(doc, selectedId, s))}
                onLine={(l) => doc && selectedId && void change(setLine(doc, selectedId, l))}
                onDirection={(d) => doc && void change(setDirection(doc, d))}
                onRemove={removeSelected}
                onUndo={() => step()}
              />
              <Canvas
                drawing={drawing}
                tone={tone}
                stale={!!problem}
                stageRef={stage}
                selected={selected}
                linkable={!!selected?.name && !selected.edge}
                editing={editing}
                onSelect={select}
                onEditing={setEditing}
                onText={retype}
                onLink={(to) => (to ? doc && selectedId && void change(connect(doc, selectedId, to)) : add(selectedId ?? undefined))}
                onRemove={removeSelected}
                onUndo={step}
              />
            </>
          ) : (
            <div className="mm-text" tabIndex={0} role="group" aria-label="Diagram as text">
              {text !== null ? (
                <pre className={problem ? 'stale' : ''}>{text}</pre>
              ) : (
                <p>{problem ? 'Fix the error to see the text version.' : drawing ? 'This diagram type has no text version.' : ''}</p>
              )}
            </div>
          )}

          <div className="mm-foot">
            <span className={failed ? 'mm-err' : 'mm-info'} role="status">
              {failed || (problem && drawing ? 'Showing the last version that worked' : '')}
            </span>
            <span className="pane-actions">
              <button type="button" onClick={share}>{icon('link', Link)}{done === 'link' ? 'Copied' : 'Copy link'}</button>
              {mode === 'diagram' ? (
                <>
                  <button type="button" disabled={cannotExport} onClick={saveSvg}>{icon('svg', Download)}SVG</button>
                  <button type="button" disabled={cannotExport} onClick={savePng}>{icon('png', Download)}PNG</button>
                </>
              ) : (
                <button type="button" disabled={!text || !!problem} onClick={copyText}>
                  {icon('text', Copy)}{done === 'text' ? 'Copied' : 'Copy text'}
                </button>
              )}
            </span>
          </div>
        </section>
      </main>
    </div>
  );
}
