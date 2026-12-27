import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { EditorView } from '@codemirror/view';
import { ArrowUpRight, ChevronRight, Eraser, Wrench, X } from 'lucide-react';
import { trackOnce } from '../analytics';
import { PrivacyNote, ToolTitle } from '../components/PasteTools';
import { ToolNav } from '../components/ToolNav';
import { CopyButton, Seg } from '../decode/ui';
import { Editor, patch, replaceAll } from '../mermaid/Editor';
import { toHash } from '../mermaid/share';
import { check, clutter, fixAll, toMermaid } from './check';
import { describe } from './describe';
import { EXAMPLE } from './example';
import { Explain } from './Explain';
import { apply, pathAt, spot, type Finding, type Json, type Path, type Resource } from './model';
import { Readable } from './Readable';
import { VERSION } from './schema';
import { Values } from './ValuesView';
import { NeedRow } from './NeedRow';
import { testCommand } from './kubectl';
import { hasValues } from './values';
import { yaml } from './yaml';

// Only the kind of action is counted, never what was pasted.
const used = (action: string) => trackOnce('k8s_used', { action });
const LARGE = 100_000; // characters; beyond this, checking waits for a pause in typing

/** What to lay out for reading: not what the heading says already, nor what the cluster filled in. */
function body(r: Resource): Json {
  const { apiVersion: _a, kind: _k, status: _s, metadata, ...rest } = r.obj;
  const { labels, annotations } = metadata ?? {};
  const notes = Object.fromEntries(Object.entries(annotations ?? {}).filter(([k]) => !k.startsWith('kubectl.kubernetes.io/last-applied')));
  const meta = { ...(labels && { labels }), ...(Object.keys(notes).length && { annotations: notes }) };
  if (hasValues(r)) for (const k of ['data', 'stringData', 'binaryData']) delete rest[k];
  return { ...(Object.keys(meta).length && { metadata: meta }), ...rest };
}

export function K8sApp() {
  const [source, setSource] = useState('');
  const [offset, setOffset] = useState(0);
  const [note, setNote] = useState(''); // what the last bulk change did
  const [tab, setTab] = useState<'contents' | 'problems'>('contents');
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const later = useDeferredValue(source);
  const shown = source.length > LARGE ? later : source;
  const editor = useRef<EditorView | null>(null);

  const report = useMemo(() => check(shown), [shown]);
  const { model, findings, needs, unchecked } = report;
  const { resources } = model;
  const extra = useMemo(() => clutter(model), [model]);
  const fresh = shown === source; // positions belong to the text that was checked

  const fails = findings.filter((f) => f.breaks);
  const maybes = findings.filter((f) => !f.breaks);
  const sure = findings.filter((f) => f.fix?.sure).length;
  const empty = !source.trim();

  // The resource and field under the cursor.
  const at = useMemo(() => {
    const r = resources.filter((x) => (x.node.range?.[0] ?? 0) <= model.source.indexOf('\n', offset) + 1 || (x.node.range?.[0] ?? 0) <= offset).pop() ?? resources[0] ?? null;
    return { r, path: r ? pathAt(model.source, r.node, offset) : [] };
  }, [resources, model, offset]);
  // Something new to look at: start with what's wrong with it, or with what it says.
  // Only then, so the tab never changes by itself while typing.
  const arrived = useRef(false);
  useEffect(() => {
    if (!arrived.current || !fresh) return;
    arrived.current = false;
    setTab(report.findings.some((f) => f.breaks) ? 'problems' : 'contents');
  }, [report, fresh]);

  // On small screens the explanation is a panel over the bottom of the page, opened by picking a field.
  const [sheet, setSheet] = useState(false);
  const side = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv || !sheet) return;
    // An on-screen keyboard covers the bottom of the page, so sit on top of it.
    const lift = () => side.current?.style.setProperty('--keyboard', `${Math.max(0, window.innerHeight - vv.height - vv.offsetTop)}px`);
    lift();
    vv.addEventListener('resize', lift);
    vv.addEventListener('scroll', lift);
    return () => {
      vv.removeEventListener('resize', lift);
      vv.removeEventListener('scroll', lift);
    };
  }, [sheet]);
  const cursorLine = model.lineOf(Math.min(offset, model.source.length));

  function change(next: string, action: string, done = '') {
    if (!editor.current || !fresh || next === source) return;
    patch(editor.current, next);
    setNote(done);
    used(action);
  }
  const fix = (f: Finding) => f.fix && change(apply(source, f.fix.edits), 'fix');
  function select(from: number, to: number, y: 'nearest' | 'center' = 'nearest') {
    const view = editor.current;
    if (!view || !fresh) return;
    const max = view.state.doc.length;
    view.dispatch({ selection: { anchor: Math.min(from, max), head: Math.min(to, max) }, effects: EditorView.scrollIntoView(Math.min(from, max), { y, yMargin: 40 }) });
    setOffset(from);
  }
  /** Puts a problem's line in the middle of the editor, and the editor on screen. */
  function jump(f: Finding) {
    select(f.from, f.to, 'center');
    editor.current?.dom.closest('section')?.scrollIntoView({ block: 'nearest' });
  }
  function go(r: Resource, path: Path) {
    if (path.length) return select(...spot(r.node, path));
    const from = r.node.range?.[0] ?? 0;
    select(from, from);
    setRoot({ r, from });
    setSheet(true);
  }
  // The top of a resource has no line of its own, so remember when it was asked for.
  const [root, setRoot] = useState<{ r: Resource; from: number } | null>(null);
  const wholeOf = !!root && root.r === at.r && root.from === offset;

  const [picture, setPicture] = useState('');
  useEffect(() => {
    let current = true;
    setPicture('');
    if (report.links.length && report.links.length < 150) void toHash(toMermaid(report)).then((h) => current && setPicture(`/mermaid/${h}`));
    return () => {
      current = false;
    };
  }, [report]);

  const group = (title: string, items: Finding[]) =>
    items.length > 0 && (
      <section className="mf-group">
        <h2>{title}</h2>
        <ul>
          {items.map((f, i) => (
            <li key={i}>
              <button type="button" className="mf-go" title={`Go to line ${f.line}`} aria-current={f.line === cursorLine || undefined} onClick={() => jump(f)}>
                <span className="mf-line">{f.line}</span>
                <span>{f.message}</span>
              </button>
              {f.fix && <button type="button" className="pane-btn mf-fix" onClick={() => fix(f)}>{f.fix.label}</button>}
            </li>
          ))}
        </ul>
      </section>
    );

  const hint = empty ? (
    <div className="dc-empty">
      <p>Paste any Kubernetes YAML or JSON into the editor, or copy it from your cluster:</p>
      <p><code>kubectl get deploy,svc,ing,secret -o yaml | pbcopy</code></p>
      <p>Paste resources that belong together, so the links between them can be checked too.</p>
    </div>
  ) : model.template ? (
    <div className="dc-empty">
      <p>This is a Helm template, so its values aren’t filled in yet. Render it first, then paste the result:</p>
      <p><code>helm template my-release ./chart | pbcopy</code></p>
    </div>
  ) : !resources.length && !findings.length ? (
    <div className="dc-empty"><p>There’s no Kubernetes resource here. Each one starts with <code>apiVersion</code> and <code>kind</code>.</p></div>
  ) : null;

  const kinds = [...new Set(unchecked.map((r) => r.kind))];
  return (
    <div className="page mm-page">
      <ToolNav backTo="/tools/" backLabel="tools" />
      <header className="mm-head">
        <ToolTitle here="/k8s/" />
        <p>Checked against version {VERSION}</p>
      </header>
      <main className="mm-split dc-even">
        {/* A tap where the cursor already is moves nothing, but still asks for the explanation. */}
        <section className="terminal mm-pane" aria-label="Manifest" onClick={(e) => (e.target as Element).closest('.cm-content') && setSheet(true)}>
          <div className="term-head">
            <span>manifest.yaml</span>
            <button type="button" className="pane-btn dc-end" onClick={() => {
              arrived.current = true;
              if (editor.current) replaceAll(editor.current, EXAMPLE);
            }}>Load example</button>
          </div>
          <Editor
            initial=""
            language={yaml}
            label="Kubernetes manifest, as YAML or JSON"
            problem={fresh ? fails : null}
            viewRef={editor}
            onCursor={(at, typed) => {
              setOffset(at);
              setSheet(!typed);
            }}
            onChange={(code, pasted) => {
              if (pasted) arrived.current = true;
              setSource(code);
              setNote('');
              if (code) used('check');
            }}
          />
          <div className="mm-foot">
            <span role="status">{note}</span>
            <span className="pane-actions">
              {extra.length > 0 && (
                <button type="button" title="Remove status, uid, managedFields and other fields the cluster filled in" onClick={() => change(apply(source, extra), 'clean', 'Removed what the cluster filled in')}>
                  <Eraser size={13} strokeWidth={1.5} aria-hidden /> Clean up kubectl output
                </button>
              )}
              <CopyButton text={source} label="Copy YAML" disabled={empty} />
            </span>
          </div>
        </section>

        <div className="k8-side" ref={side}>
          <section className="terminal mm-pane" aria-label="Contents">
            <div className="term-head">
              {hint ? <span>Contents</span> : (
                <Seg
                  label="Show"
                  options={[['contents', 'Contents'], ['problems', findings.length ? <>Problems <span className="k8-count">{findings.length}</span></> : 'No problems']] as const}
                  value={tab}
                  onChange={setTab}
                />
              )}
              {sure > 0 && (
                <button type="button" className="pane-btn dc-end mf-all" onClick={() => change(fixAll(source), 'fix_all', 'Fixed the clear mistakes')}>
                  <Wrench size={13} strokeWidth={1.5} aria-hidden /> Fix {sure} clear {sure === 1 ? 'mistake' : 'mistakes'}
                </button>
              )}
            </div>
            <div className="dc-scroll">
              {hint}
              {!hint && tab === 'problems' && (
                <>
                  {!findings.length && <div className="dc-empty"><p>Nothing looks wrong. This can’t see your cluster, so it only checks what you pasted.</p></div>}
                  {group('Won’t work', fails)}
                  {group('Worth checking', maybes)}
                  {needs.length > 0 && (
                    <section className="mf-group">
                      <h2>
                        Has to exist in your cluster
                        {needs.filter(testCommand).length > 1 && <CopyButton label="Copy all tests" text={needs.map(testCommand).filter(Boolean).join('\n')} />}
                      </h2>
                      <ul>
                        {needs.map((n) => (
                          <NeedRow key={`${n.kind}/${n.ns}/${n.name}`} need={n} />
                        ))}
                      </ul>
                    </section>
                  )}
                  {kinds.length > 0 && (
                    <p className="mf-note">{kinds.join(', ')} {kinds.length === 1 ? 'isn’t' : 'aren’t'} part of Kubernetes itself, so {kinds.length === 1 ? 'its' : 'their'} fields weren’t checked.</p>
                  )}
                </>
              )}
              {!hint && tab === 'contents' && (
                <>
                  {!resources.length && group('Can’t be read until this is fixed', fails)}
                  {picture && resources.length > 1 && <a className="pane-btn k8-picture" href={picture} target="_blank" rel="noreferrer">Open as diagram <ArrowUpRight size={13} strokeWidth={1.5} aria-hidden /></a>}
                  {resources.map((r, i) => {
                    const id = `${r.kind}/${r.ns}/${r.name}/${i}`;
                    const open = toggled[id] ?? (resources.length <= 6 || r === at.r);
                    const rest = open ? body(r) : null;
                    const here = r === at.r && !wholeOf ? at.path.join('/') : '';
                    return (
                      <section key={id} className="k8-resource">
                        <h2>
                          <button type="button" className="k8-toggle" aria-expanded={open} onClick={() => setToggled({ ...toggled, [id]: !open })}>
                            <ChevronRight size={14} strokeWidth={1.5} aria-hidden />
                            <b>{r.name || 'No name'}</b> <span>{r.kind || 'No kind'}{r.ns && ` in ${r.ns}`}</span>
                          </button>
                          <button type="button" className="pane-btn" onClick={() => go(r, [])}>line {r.line}</button>
                        </h2>
                        {!hasValues(r) && describe(r, report).map((line, j) => <p key={j}>{line}</p>)}
                        {open && hasValues(r) && <Values r={r} source={source} change={change} />}
                        {open && Object.keys(rest).length > 0 && <Readable value={rest} path={[]} go={(path) => go(r, path)} here={here} />}
                      </section>
                    );
                  })}
                </>
              )}
            </div>
          </section>

          <section className={`terminal mm-pane k8-sheet${sheet && !hint ? ' open' : ''}`} aria-label="Explain">
            <div className="term-head">
              <span>Explain</span>
              <button type="button" className="pane-btn dc-end k8-close" onClick={() => setSheet(false)}><X size={14} strokeWidth={1.5} aria-hidden /> Close</button>
            </div>
            <div className="dc-scroll">
              <Explain
                r={hint ? null : at.r}
                path={wholeOf ? [] : at.path}
                problems={wholeOf ? [] : findings.filter((f) => f.line === cursorLine)}
                go={(path) => at.r && go(at.r, path)}
                onFix={fix}
              />
            </div>
          </section>
        </div>
      </main>
      <PrivacyNote />
    </div>
  );
}
