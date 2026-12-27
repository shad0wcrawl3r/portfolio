import { useEffect, useState, type ReactNode } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { isScalar } from 'yaml';
import type { Finding, Path, Resource } from './model';
import { nodeAt, pairIn, written } from './model';
import { readProse, sentences, spans, type Block } from './prose';
import { VERSION, fieldsOf, isBuiltIn, lookUp, typeName } from './schema';

type Docs = { texts: string[]; types: { n: string; d: number; f: Record<string, number> }[] };
let loading: Promise<Docs> | null = null;
/** Kubernetes' own descriptions. They're large, so they load once something needs them. */
const loadDocs = () => (loading ??= import('./docs.json').then((m) => m.default as unknown as Docs));

function Inline({ text }: { text: string }) {
  return spans(text).map((s, i) =>
    s.kind === 'link' ? <a key={i} href={s.href} target="_blank" rel="noreferrer">{s.text}</a> : s.kind === 'code' ? <code key={i}>{s.text}</code> : s.text,
  );
}
function Blocks({ blocks }: { blocks: Block[] }) {
  return blocks.map((b, i) => {
    if (b.kind === 'p') return <p key={i}><Inline text={b.text} /></p>;
    if (b.kind === 'code') return <pre key={i}>{b.text}</pre>;
    const terms = b.items.every((x) => x.term) && b.items.length > 1;
    if (terms) return <dl key={i} className="k8-terms">{b.items.map((x, j) => <div key={j}><dt><code>{x.term}</code></dt><dd><Inline text={x.text} /></dd></div>)}</dl>;
    return (
      <ul key={i} className="k8-bullets">
        {b.items.map((x, j) => <li key={j} data-mark={x.number ?? '–'} data-level={x.level}>{x.term && <><code>{x.term}</code>: </>}<Inline text={x.text} /></li>)}
      </ul>
    );
  });
}
const firstSentence = (s: string) => sentences(readProse(s).lead.replace(/\s+/g, ' '))[0] ?? '';

type Props = { r: Resource | null; path: Path; problems: Finding[]; go: (path: Path) => void; onFix: (f: Finding) => void };

export function Explain({ r, path, problems, go, onFix }: Props) {
  const [docs, setDocs] = useState<Docs | null>(null);
  const [failed, setFailed] = useState(false);
  const wanted = !!r;
  useEffect(() => {
    if (!wanted) return;
    let current = true;
    loadDocs().then((d) => current && setDocs(d), () => {
      loading = null;
      if (current) setFailed(true);
    });
    return () => {
      current = false;
    };
  }, [wanted]);

  if (!r) return <div className="dc-empty"><p>Click any line or field to see what it does.</p></div>;

  const crumbs: ReactNode[] = [];
  path.forEach((step, i) => {
    const at = path.slice(0, i + 1);
    const name = typeof step === 'number' ? nodeAt(r.node, [...at, 'name']) : null;
    crumbs.push(<button key={i} type="button" onClick={() => go(at)} aria-current={i === path.length - 1 || undefined}>{typeof step === 'number' ? (isScalar(name) ? written(name) : `item ${step + 1}`) : step}</button>);
  });
  const nav = <nav className="k8-crumbs" aria-label="Field path"><button type="button" onClick={() => go([])} aria-current={!path.length || undefined}>{r.kind || 'Resource'}</button>{crumbs}</nav>;
  const trouble = problems.map((f, i) => (
    <p key={i} className="k8-trouble">
      {f.message}
      {f.fix && <button type="button" className="pane-btn mf-fix" onClick={() => onFix(f)}>{f.fix.label}</button>}
    </p>
  ));

  const info = lookUp(r, path);
  if (!info || !docs) {
    const why = failed
      ? 'The explanations couldn’t be loaded. Check your connection and reload the page.'
      : info
        ? 'Loading explanations…'
        : !isBuiltIn(r)
          ? `${r.kind || 'This'} isn’t part of Kubernetes itself, so there’s no official description. The add-on that provides it documents its fields.`
          : path.length
            ? `Kubernetes ${VERSION} has no such field here.`
            : 'Fix the “kind” or “apiVersion” to see an explanation.';
    return <div className="k8-explain">{nav}{trouble}<p className="k8-dim">{why}</p></div>;
  }

  const nameOf = (type: number) => docs.types[type].n;
  const doc = info.field ? docs.texts[docs.types[info.owner].f[info.field]] : docs.texts[docs.types[info.owner].d];
  const prose = readProse(doc);
  const allowed = info.allowed ?? prose.options;
  // A field with its own fields: say what those are, the ones in use first.
  const inside = info.own.length ? null : fieldsOf(info.code);
  const node = nodeAt(r.node, path);
  const item = typeof path[path.length - 1] === 'number' || info.code[0] !== '[';
  const describe = (owner: number, field: string) => firstSentence(docs.texts[docs.types[owner].f[field]]);
  const used = inside?.fields.filter((f) => item && pairIn(node, f.name)) ?? [];
  const rest = inside?.fields.filter((f) => !used.includes(f) && !(f.name === 'status' && !path.length)) ?? [];
  const row = (f: { name: string; code: string; required: boolean }, set: boolean) => (
    <li key={f.name}>
      {set ? <button type="button" className="k8-name" onClick={() => go([...path, f.name])}>{f.name}</button> : <span className="k8-unset">{f.name}</span>}
      <span><Inline text={describe(inside!.owner, f.name) || typeName(f.code, nameOf)} /></span>
    </li>
  );
  return (
    <div className="k8-explain">
      {nav}
      {trouble}
      {info.own.length > 0 && <p className="k8-dim"><code>{info.own.join('.')}</code> is a name chosen by whoever wrote this. It’s inside <code>{info.field}</code>:</p>}
      {prose.deprecated !== undefined && <p className="k8-trouble">Deprecated. <Inline text={prose.deprecated} /></p>}
      <p className="k8-lead"><Inline text={prose.lead || (doc ? '' : 'Kubernetes gives no description for this.')} /></p>
      {path.length > 0 && (
        <dl className="k8-facts">
          <div><dt>Type</dt><dd>{typeName(info.code, nameOf)}</dd></div>
          {info.required && <div><dt>Required</dt><dd>yes</dd></div>}
          {allowed && <div><dt>Values</dt><dd>{allowed.map((v) => <code key={v}>{v}</code>)}</dd></div>}
          {prose.fallback && <div><dt>Default</dt><dd><Inline text={prose.fallback} /></dd></div>}
          {prose.fixed && <div><dt>Editable</dt><dd>{path.includes('template') ? 'yes, and the pods get replaced' : 'no, only set when created'}</dd></div>}
        </dl>
      )}
      <Blocks blocks={prose.blocks} />
      {prose.links.map((l) => <p key={l}><a href={l} target="_blank" rel="noreferrer">{/kubernetes\.io|k8s\.io/.test(l) ? 'Read more in the Kubernetes docs' : l.replace(/^https?:\/\//, '')} <ArrowUpRight size={13} strokeWidth={1.5} aria-hidden /></a></p>)}
      {used.length > 0 && <><h3>Set here</h3><ul className="k8-list">{used.map((f) => row(f, true))}</ul></>}
      {rest.length > 0 && (
        <details key={path.join('/')}>
          <summary>{rest.length} {used.length ? 'more ' : ''}{rest.length === 1 ? 'field' : 'fields'} you can set</summary>
          <ul className="k8-list">{rest.map((f) => row(f, false))}</ul>
        </details>
      )}
    </div>
  );
}
