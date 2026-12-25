// Visual edits are text edits: each function takes the parsed source and returns new
// source. Mermaid's syntax tree says where every shape, line and label was written.

type Range = { start: number; end: number };
type Label = { text: string; type?: string; range: Range };

type AstItem = {
  id: string;
  type: string;
  range: Range;
  children?: AstItem[];
  name?: string;
  nameRange?: Range;
  dataRange?: Range; // flowchart `A@{ … }`
  labelRange?: Range;
  linkRange?: Range;
  label?: Label | string;
  alias?: Label | string;
  title?: Label | string;
  text?: Label | string;
  description?: string;
  shape?: string;
  className?: string;
  from?: string;
  to?: string;
  refs?: string[];
  keyword?: string;
  direction?: string;
};
type Item = AstItem & { parent: Item | null };
type Statement = { kind: string; range: Range; children?: Statement[] };
type Sym = { name: string; kind: string; range: Range };
type FlowEdge = { ast?: string; type?: string; stroke?: string; length?: number };

export type Kind = 'flow' | 'state' | 'sequence' | 'class' | 'er' | 'other';
export type Doc = {
  code: string;
  kind: Kind;
  items: Item[];
  statements: Statement[];
  symbols: Sym[];
  edges: FlowEdge[];
  texts: Map<string, string>;
};
export type Target = {
  id: string;
  range: Range;
  edge: boolean;
  /** The label as shown, or null when there is nothing to retype. */
  text: string | null;
  name?: string;
  shape?: string;
  line?: string;
};

export const SHAPES: Record<string, { label: string; open: string; close: string; long: string }> = {
  square: { label: 'Box', open: '[', close: ']', long: 'rect' },
  round: { label: 'Rounded', open: '(', close: ')', long: 'rounded' },
  stadium: { label: 'Pill', open: '([', close: '])', long: 'stadium' },
  diamond: { label: 'Decision', open: '{', close: '}', long: 'diamond' },
  circle: { label: 'Circle', open: '((', close: '))', long: 'circle' },
  cylinder: { label: 'Database', open: '[(', close: ')]', long: 'cyl' },
  hexagon: { label: 'Hexagon', open: '{{', close: '}}', long: 'hex' },
  subroutine: { label: 'Subroutine', open: '[[', close: ']]', long: 'subproc' },
};
export const LINES: Record<string, { label: string; type: string; stroke: string }> = {
  arrow: { label: 'Arrow', type: 'arrow_point', stroke: 'normal' },
  open: { label: 'No arrowhead', type: 'arrow_open', stroke: 'normal' },
  dotted: { label: 'Dotted', type: 'arrow_point', stroke: 'dotted' },
  thick: { label: 'Thick', type: 'arrow_point', stroke: 'thick' },
};

/** How each diagram type writes a new node, a connection, a bare mention and a display name. */
const KITS: Partial<
  Record<Kind, { noun: string; prefix: string; node(id: string): string; link(a: string, b: string): string; bare(n: string): string; named?(n: string, v: string): string }>
> = {
  flow: { noun: 'step', prefix: 'n', node: (n) => `${n}[New step]`, link: (a, b) => `${a} --> ${b}`, bare: (n) => n },
  state: { noun: 'state', prefix: 'State', node: (n) => n, link: (a, b) => `${a} --> ${b}`, bare: (n) => n, named: (n, v) => `${n}: ${v}` },
  sequence: { noun: 'participant', prefix: 'P', node: (n) => `participant ${n} as New participant`, link: (a, b) => `${a}->>${b}: Message`, bare: (n) => `participant ${n}` },
  class: { noun: 'class', prefix: 'Class', node: (n) => `class ${n}`, link: (a, b) => `${a} --> ${b}`, bare: (n) => `class ${n}`, named: (n, v) => `class ${n}["${v}"]` },
  er: { noun: 'entity', prefix: 'ENTITY', node: (n) => n, link: (a, b) => `${a} ||--o{ ${b} : has`, bare: (n) => n, named: (n, v) => `${n}["${v}"]` },
};
export const nounFor = (doc: Doc) => KITS[doc.kind]?.noun ?? null;

export function toDoc(code: string, diagramType: string, parse: unknown): Doc {
  const p = parse as {
    ast: AstItem;
    statements: Statement[];
    symbols: Sym[];
    model: { edges?: FlowEdge[]; vertices?: { ast?: string; text?: string }[] };
  };
  const items: Item[] = [];
  const walk = (list: AstItem[] | undefined, parent: Item | null) => {
    for (const n of list ?? []) {
      const item: Item = { ...n, parent };
      items.push(item);
      walk(n.children, item);
    }
  };
  walk(p.ast.children, null);
  const kind = (['flow', 'state', 'sequence', 'class', 'er'] as const).find((k) => diagramType.startsWith(k)) ?? 'other';
  const flow = kind === 'flow';
  return {
    code,
    kind,
    items,
    statements: p.statements,
    symbols: p.symbols,
    edges: (flow && p.model.edges) || [],
    texts: new Map(((flow && p.model.vertices) || []).map((v) => [v.ast ?? '', v.text ?? ''])),
  };
}

// ── reading ──────────────────────────────────────────────

const base = (id: string) => id.replace(/@\d+$/, ''); // n:A@2 is the second mention of n:A
const src = (doc: Doc, r: Range) => doc.code.slice(r.start, r.end);
const mentions = (doc: Doc, id: string) => doc.items.filter((i) => base(i.id) === id);
const ENTITIES: Record<string, string> = { quot: '"', amp: '&', lt: '<', gt: '>' };
const plain = (s: string) => s.replace(/[&#](quot|amp|lt|gt);/g, (_, e: string) => ENTITIES[e]).trim();

function isEdge(i: Item) {
  return i.linkRange !== undefined || ['Edge', 'Transition', 'Relation', 'Relationship', 'Message'].includes(i.type);
}

/** The first label an item carries, with where it is written. */
function labelOf(doc: Doc, i: Item): { text: string; range: Range } | null {
  for (const key of ['label', 'alias', 'title', 'text', 'description'] as const) {
    const v = i[key];
    if (!v) continue;
    const text = (typeof v === 'string' ? v : v.text).trim();
    if (!text) continue;
    const within = typeof v === 'string' ? (key === 'label' && i.labelRange) || i.range : v.range;
    // Labels end most statements; a Gantt task starts with its name instead.
    const s = src(doc, within);
    const at = i.type === 'Task' ? s.indexOf(text) : s.lastIndexOf(text);
    if (at >= 0) return { text, range: { start: within.start + at, end: within.start + at + text.length } };
  }
  return null;
}

function lineOf(e: FlowEdge | undefined) {
  return Object.keys(LINES).find((k) => LINES[k].type === e?.type && LINES[k].stroke === e.stroke) ?? '';
}

export function describe(doc: Doc, id: string): Target | null {
  const all = mentions(doc, id);
  if (!all.length) return null;
  const edge = isEdge(all[0]);
  if (doc.kind === 'flow' && all[0].type === 'Node') {
    const def = all.find((i) => i.label || i.dataRange) ?? all[0];
    const long = def.dataRange && /shape\s*:\s*"?([\w-]+)/.exec(src(doc, def.dataRange))?.[1];
    const shape = long ? Object.keys(SHAPES).find((k) => SHAPES[k].long === long) ?? '' : def.shape ?? 'square';
    return { id, range: def.range, edge, text: plain(doc.texts.get(id) ?? ''), name: def.name, shape: shape in SHAPES ? shape : '' };
  }
  const def = all.find((i) => labelOf(doc, i)) ?? all[0];
  const label = labelOf(doc, def);
  const name = edge || !KITS[doc.kind] ? undefined : def.name;
  const text = label ? plain(label.text) : edge ? '' : def.name && def.name !== '[*]' ? def.name : null;
  return { id, range: def.range, edge, text, name, line: def.linkRange ? lineOf(doc.edges.find((e) => e.ast === id)) : undefined };
}

export function direction(doc: Doc) {
  const h = doc.items.find((i) => i.type === 'Header');
  return doc.kind === 'flow' && h?.keyword ? (h.direction ?? 'TB').replace('TD', 'TB') : null;
}

// ── writing ──────────────────────────────────────────────

type Change = Range & { text: string };

function apply(doc: Doc, changes: Change[]) {
  let out = doc.code;
  for (const c of [...changes].sort((a, b) => b.start - a.start)) out = out.slice(0, c.start) + c.text + out.slice(c.end);
  return out;
}
const append = (code: string, line: string) => `${code.trimEnd()}\n  ${line}\n`;

function indentAt(code: string, at: number) {
  return /^[ \t]*/.exec(code.slice(code.lastIndexOf('\n', at - 1) + 1))![0];
}

/** Swap a statement for some lines; with none, its own line goes too. */
function swap(doc: Doc, r: Range, lines: string[]): Change {
  if (lines.length) return { ...r, text: lines.join('\n' + indentAt(doc.code, r.start)) };
  let { start, end } = r;
  while (/[ \t;]/.test(doc.code[end] ?? '')) end++;
  const lineStart = doc.code.lastIndexOf('\n', start - 1) + 1;
  if (!doc.code.slice(lineStart, start).trim() && (end >= doc.code.length || doc.code[end] === '\n')) {
    start = lineStart;
    end = Math.min(end + 1, doc.code.length);
  }
  return { start, end, text: '' };
}

function quote(v: string, markdown = false) {
  if (markdown) return `"\`${v.replace(/["`]/g, "'")}\`"`;
  return /^[\p{L}\p{N}][\p{L}\p{N} _,.?!'-]*$/u.test(v) && !/\bend\b/i.test(v) ? v : `"${v.replace(/"/g, '#quot;')}"`;
}

function linkText(e: FlowEdge, label: string, id = '') {
  const type = e.type ?? 'arrow_point';
  const n = Math.max(1, e.length ?? 1);
  if (e.stroke === 'invisible') return id + '~'.repeat(n + 2);
  const head = type.endsWith('point') ? '>' : type.endsWith('circle') ? 'o' : type.endsWith('cross') ? 'x' : '';
  const tail = type.startsWith('double') ? (head === '>' ? '<' : head) : '';
  const bar = e.stroke === 'thick' ? '=' : '-';
  const body = e.stroke === 'dotted' ? `-${'.'.repeat(n)}-${head}` : bar.repeat(n + 1) + (head || bar);
  return `${id}${tail}${body}${label && `|${quote(label)}|`}`;
}

/**
 * Write a chain (`A --> B --> C & D`) as one line per connection, without the dropped
 * parts. `placed` collects names already written, so a node left alone still shows once.
 */
function rewriteChain(doc: Doc, chain: Item, o: { drop?: (e: Item) => boolean; node?: string; links?: Map<string, string>; placed: Set<string> }) {
  const parts = doc.items.filter((i) => i.parent === chain);
  const nodes = parts.filter((i) => i.type === 'Node' && i.name !== o.node);
  const written = new Set<string>();
  const write = (n: Item) => {
    const full = !written.has(n.name!) || n.label || n.dataRange;
    written.add(n.name!);
    o.placed.add(n.name!);
    return full ? src(doc, n.range) : n.name!;
  };
  const lines: string[] = [];
  for (const e of parts.filter((i) => i.linkRange)) {
    if (o.drop?.(e)) continue;
    const a = nodes.find((n) => n.range.start === e.range.start);
    const b = nodes.find((n) => n.range.end === e.range.end);
    if (a && b) lines.push(`${write(a)} ${o.links?.get(e.id) ?? src(doc, e.linkRange!).trim()} ${write(b)}`);
  }
  for (const n of nodes) {
    if (written.has(n.name!)) continue;
    // Inside a group a bare mention matters: it is what puts the node there.
    if (src(doc, n.range) !== n.name || chain.parent || !o.placed.has(n.name!)) lines.push(write(n));
  }
  return swap(doc, chain.range, lines);
}

function removeFromFlow(doc: Doc, id: string) {
  const target = doc.items.find((i) => base(i.id) === id)!;
  const node = target.type === 'Node' ? target.name : undefined;
  if (!node && !target.linkRange) return null;
  const drop = (e: Item) => (node ? e.from === node || e.to === node : e.id === id);
  const chains = doc.items.filter((c) => c.type === 'Chain');
  const hit = chains.filter((c) => doc.items.some((i) => i.parent === c && (i.linkRange ? drop(i) : i.name === node)));
  const placed = new Set(doc.items.filter((i) => i.type === 'Node' && i.parent && !hit.includes(i.parent)).map((i) => i.name!));
  const changes = hit.map((c) => rewriteChain(doc, c, { drop, node, placed }));

  // linkStyle counts connections from the top, so the ones after a gap move up.
  const gone = new Set(doc.items.filter((i) => i.linkRange && drop(i)).map((i) => doc.edges.findIndex((e) => e.ast === i.id)));
  for (const s of doc.items) {
    const m = /^(\w+\s+)([^\s,]+(?:\s*,\s*[^\s,]+)*)([\s\S]*)$/.exec(src(doc, s.range));
    if (!m) continue;
    let kept: string[];
    const names = m[2].split(/\s*,\s*/);
    if (s.type === 'LinkStyle') {
      kept = names
        .filter((n) => !gone.has(Number(n)))
        .map((n) => (/^\d+$/.test(n) ? String(Number(n) - [...gone].filter((g) => g < Number(n)).length) : n));
    } else if (node && s.refs?.includes(node) && ['Style', 'Class', 'Click'].includes(s.type)) {
      kept = names.filter((n) => n !== node);
    } else continue;
    if (kept.join() !== names.join()) changes.push(swap(doc, s.range, kept.length ? [m[1] + kept.join(',') + m[3]] : []));
  }
  return apply(doc, changes);
}

export function remove(doc: Doc, id: string): string | null {
  const all = mentions(doc, id);
  if (!all.length) return null;
  if (doc.kind === 'flow') return removeFromFlow(doc, id);
  const inside = (r: Range, s: Range) => r.start >= s.start && r.end <= s.end;
  const innermost = (list: Statement[], r: Range): Range | null => {
    const s = list.find((x) => inside(r, x.range));
    return s ? innermost(s.children ?? [], r) ?? s.range : null;
  };
  const name = isEdge(all[0]) ? undefined : all[0].name;
  const kindOf = name && doc.symbols.find((s) => all.some((i) => i.name === s.name && inside(s.range, i.range)))?.kind;
  // Members of a class or entity are not statements of their own.
  const member = ['Member', 'Attribute'].includes(all[0].type);
  const spots = kindOf ? doc.symbols.filter((s) => s.name === name && s.kind === kindOf).map((s) => s.range) : all.map((i) => i.range);
  const found = member ? [all[0].range] : spots.map((r) => innermost(doc.statements, r)).filter((r) => r !== null);
  if (!found.length) return null;
  const gone = found.filter((r, i) => !found.some((o, j) => (j < i && o.start === r.start && o.end === r.end) || (o !== r && inside(r, o) && !inside(o, r))));

  // Whatever was only mentioned on a removed line stays in the diagram by itself.
  const kit = KITS[doc.kind];
  const placed = new Set(doc.symbols.filter((s) => !gone.some((g) => inside(s.range, g))).map((s) => s.name));
  return apply(
    doc,
    gone.map((g) => {
      const keep: string[] = [];
      for (const s of doc.symbols) {
        if (!kit || member || !inside(s.range, g) || s.name === name || placed.has(s.name)) continue;
        if (!doc.items.some((i) => i.name === s.name && /^(State|Composite|Participant|Class|Entity)/.test(i.type))) continue;
        placed.add(s.name);
        keep.push(kit.bare(s.name));
      }
      return swap(doc, g, keep);
    }),
  );
}

/** Give one connection a new line style or label, leaving any that share its arrow alone. */
function setLink(doc: Doc, id: string, change: (e: FlowEdge, label: string) => [FlowEdge, string]) {
  const item = doc.items.find((i) => i.id === id);
  const edge = doc.edges.find((e) => e.ast === id);
  if (!item?.linkRange || !edge) return null;
  const old = src(doc, item.linkRange);
  const [next, label] = change(edge, typeof item.label === 'object' ? plain(item.label.text) : '');
  const text = linkText(next, label, /^\s*([^\s@|"]+@)/.exec(old)?.[1]);
  const shared = doc.items.some((i) => i !== item && i.linkRange?.start === item.linkRange!.start);
  if (!shared) {
    let { start, end } = item.linkRange;
    while (doc.code[start - 1] === ' ') start--;
    while (doc.code[end] === ' ') end++;
    return apply(doc, [{ start, end, text: ` ${text} ` }]);
  }
  return apply(doc, [rewriteChain(doc, item.parent!, { links: new Map([[id, text]]), placed: new Set() })]);
}

function setFlowNode(doc: Doc, id: string, text: string, shape: string) {
  const all = mentions(doc, id);
  const def = all.find((i) => i.label || i.dataRange) ?? all[0];
  const after = def.nameRange!.end;
  if (def.dataRange) {
    const data = src(doc, def.dataRange);
    const put = (s: string, key: string, v: string) => {
      const re = new RegExp(`(\\b${key}\\s*:\\s*)("[^"]*"|[^,}\\n]+)`);
      return re.test(s) ? s.replace(re, (_, k: string) => k + v) : s.replace(/\s*\}$/, () => `, ${key}: ${v} }`);
    };
    let next = data;
    if (text !== plain(doc.texts.get(id) ?? '')) next = put(next, 'label', `"${text.replace(/"/g, '#quot;')}"`);
    if (SHAPES[shape]) next = put(next, 'shape', SHAPES[shape].long);
    return apply(doc, [{ ...def.dataRange, text: next }]);
  }
  const label = typeof def.label === 'object' ? def.label : null;
  const same = label && plain(label.text) === text;
  const body = same ? src(doc, label.range) : quote(text, label?.type === 'markdown');
  // An unlisted shape keeps its brackets as they are; only the words change.
  if (label && !SHAPES[shape]) return apply(doc, [{ ...label.range, text: body }]);
  const rest = def.className ? src(doc, def.range).slice(src(doc, def.range).lastIndexOf(':::')) : '';
  const s = SHAPES[shape] ?? SHAPES.square;
  return apply(doc, [{ start: after, end: def.range.end, text: s.open + body + s.close + rest }]);
}

export const setShape = (doc: Doc, id: string, shape: string) => setFlowNode(doc, id, describe(doc, id)?.text ?? '', shape);
export const setLine = (doc: Doc, id: string, line: string) =>
  setLink(doc, id, (e, label) => [{ ...e, type: LINES[line].type, stroke: LINES[line].stroke }, label]);

export function setDirection(doc: Doc, dir: string) {
  const h = doc.items.find((i) => i.type === 'Header')!;
  return apply(doc, [{ ...h.range, text: `${h.keyword} ${dir}` }]);
}

export function setText(doc: Doc, id: string, value: string): { code: string; id: string } | null {
  const v = value.replace(/\s+/g, ' ').trim();
  const t = describe(doc, id);
  if (!t || t.text === null || v === t.text || (!v && !t.edge)) return null;
  const same = (code: string | null) => (code === null ? null : { code, id });
  if (doc.kind === 'flow') {
    if (t.edge) return same(setLink(doc, id, (e) => [e, v]));
    if (t.shape !== undefined) return same(setFlowNode(doc, id, v, t.shape));
  }
  const def = mentions(doc, id).find((i) => labelOf(doc, i));
  if (def) {
    const { range } = labelOf(doc, def)!;
    if (v) {
      const quoted = doc.code[range.start - 1] === '"' && doc.code[range.end] === '"';
      const text = doc.kind === 'flow' && !quoted ? quote(v) : quoted ? v.replace(/"/g, '#quot;') : v;
      return same(apply(doc, [{ ...range, text }]));
    }
    const lead = /\s*:\s*"?$/.exec(doc.code.slice(def.range.start, range.start));
    return lead ? same(apply(doc, [{ start: range.start - lead[0].length, end: def.range.end, text: '' }])) : null;
  }
  if (t.edge) return same(apply(doc, [{ start: t.range.end, end: t.range.end, text: ` : ${v}` }]));

  // Only a name so far. Rename it everywhere, or keep it and add a display name.
  const kit = KITS[doc.kind];
  if (kit?.named && !/^[\p{L}_][\p{L}\p{N}_]*$/u.test(v)) return same(append(doc.code, kit.named(t.name!, v.replace(/"/g, "'"))));
  const only = mentions(doc, id)[0];
  if (only.type === 'Attribute' && only.nameRange) {
    return { code: apply(doc, [{ ...only.nameRange, text: v }]), id: id.slice(0, id.lastIndexOf('.') + 1) + v };
  }
  const uses = doc.symbols.filter((s) => s.name === t.name);
  if (!uses.length || doc.symbols.some((s) => s.name === v)) return null;
  return { code: apply(doc, uses.map((s) => ({ ...s.range, text: v }))), id: id.slice(0, id.indexOf(':') + 1) + v };
}

export function connect(doc: Doc, from: string, to: string) {
  const kit = KITS[doc.kind];
  const a = describe(doc, from)?.name;
  const b = describe(doc, to)?.name;
  return kit && a && b ? append(doc.code, kit.link(a, b)) : null;
}

/** A new node, connected from `from` when given. */
export function addNode(doc: Doc, from?: string): { code: string; id: string } | null {
  const kit = KITS[doc.kind];
  if (!kit) return null;
  const taken = new Set([...doc.symbols, ...doc.items].map((s) => s.name));
  let n = 1;
  while (taken.has(kit.prefix + n)) n++;
  const name = kit.prefix + n;
  const a = from && describe(doc, from)?.name;
  let code: string;
  if (a && doc.kind === 'flow') code = append(doc.code, kit.link(a, kit.node(name)));
  else {
    code = append(doc.code, kit.node(name));
    if (a) code = append(code, kit.link(a, name));
  }
  return { code, id: `${doc.kind === 'sequence' ? 'p' : 'n'}:${name}` };
}
