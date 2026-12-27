import { LineCounter, isAlias, isMap, isNode, isScalar, isSeq, parseAllDocuments, visit, type Document, type Pair, type Scalar, type YAMLMap } from 'yaml';
import { scalar } from './values';

export type Edit = { from: number; to: number; text: string };
export type Path = (string | number)[];
/** `sure` fixes have one possible meaning, so "Fix all" may apply them. */
export type Fix = { label: string; edits: Edit[]; sure?: boolean };
export type Finding = { breaks: boolean; message: string; from: number; to: number; line: number; fix?: Fix };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Json = any;
export type Resource = { kind: string; apiVersion: string; name: string; ns: string; node: YAMLMap; obj: Json; line: number };

export type Model = { source: string; resources: Resource[]; findings: Finding[]; lineOf: (offset: number) => number; template: boolean };

export const start = (node: unknown) => (node as { range?: [number, number, number] | null } | null)?.range?.[0] ?? 0;

/** Where a node's own text stops, without the comments or blank lines that may follow it. */
export function end(node: unknown): number {
  const range = (node as { range?: [number, number, number] | null } | null)?.range;
  if (!range) return 0;
  if ((isMap(node) || isSeq(node)) && !node.flow && node.items.length) {
    const last = node.items[node.items.length - 1];
    if (isNode(last)) return end(last);
    const pair = last as Pair;
    return end(pair.value) || start(pair.value) || end(pair.key) + 1;
  }
  return range[1];
}

export const column = (s: string, at: number) => at - (s.lastIndexOf('\n', at - 1) + 1);
export const keyOf = (p: Pair) => (isScalar(p.key) ? String(p.key.source ?? p.key.value) : '');
export const pairIn = (map: unknown, key: string) => (isMap(map) ? (map.items as Pair[]).find((p) => keyOf(p) === key) : undefined);

export function nodeAt(node: unknown, path: Path): unknown {
  let at: unknown = node;
  for (const step of path) {
    if (typeof step === 'number') at = isSeq(at) ? at.items[step] : undefined;
    else at = pairIn(at, step)?.value;
  }
  return at;
}

/** The part of the source to point at: the key and value at a path, or the nearest thing above it. */
export function spot(root: YAMLMap, path: Path): [number, number] {
  for (let n = path.length; n > 0; n--) {
    const parent = nodeAt(root, path.slice(0, n - 1));
    const step = path[n - 1];
    if (typeof step === 'string') {
      const pair = pairIn(parent, step);
      if (pair) return [start(pair.key), isScalar(pair.value) && end(pair.value) ? end(pair.value) : end(pair.key)];
    } else if (isSeq(parent) && isNode(parent.items[step])) {
      const item = parent.items[step];
      const first = isMap(item) ? (item.items[0] as Pair | undefined) : null;
      return first ? [start(first.key), end(first.value) || end(first.key)] : [start(item), end(item)];
    }
  }
  const first = root.items[0] as Pair | undefined;
  return first ? [start(first.key), end(first.key)] : [start(root), start(root)];
}

export type Plain = 'string' | 'integer' | 'number' | 'boolean' | 'null';
/** What Kubernetes takes a value to be. It reads YAML 1.1, where a bare yes, no, on or off is a boolean. */
export function plainType(node: Scalar): Plain {
  if (node.type && node.type !== 'PLAIN') return 'string';
  const s = node.source ?? String(node.value ?? '');
  if (/^(~|null|Null|NULL)?$/.test(s)) return 'null';
  if (/^(true|True|TRUE|false|False|FALSE|yes|Yes|YES|no|No|NO|on|On|ON|off|Off|OFF)$/.test(s)) return 'boolean';
  if (/^[-+]?(0b[01_]+|0o?[0-7_]*|0x[\da-fA-F_]+|[1-9][\d_]*)$/.test(s)) return 'integer';
  if (/^[-+]?(\.\d+|\d[\d_]*(\.\d*)?)([eE][-+]?\d+)?$/.test(s) || /^([-+]?\.(inf|Inf|INF)|\.(nan|NaN|NAN))$/.test(s)) return 'number';
  return 'string';
}
export const written = (node: Scalar) => (node.type === 'PLAIN' ? node.source ?? '' : String(node.value ?? ''));

export const quoted = (text: string) => JSON.stringify(text);
export const write = (value: string, flow = false) => {
  const s = scalar(value, 0, flow || value.includes('\n'));
  return s;
};

export function apply(source: string, edits: Edit[]) {
  return [...edits].sort((a, b) => b.from - a.from || b.to - a.to).reduce((s, e) => s.slice(0, e.from) + e.text + s.slice(e.to), source);
}

/** Take a key and its value out of a map. */
export function removePair(source: string, map: YAMLMap, pair: Pair): Edit {
  const items = map.items as Pair[];
  const i = items.indexOf(pair);
  const from = start(pair.key);
  const to = end(pair.value) || end(pair.key) + 1;
  const next = items[i + 1];
  if (map.flow) {
    if (next) return { from, to: start(next.key), text: '' };
    const prev = items[i - 1];
    return { from: prev ? end(prev.value) || end(prev.key) : from, to, text: '' };
  }
  const lineStart = source.lastIndexOf('\n', from - 1) + 1;
  // The first key of a list item shares its line with the dash.
  if (source.slice(lineStart, from).trim()) return next ? { from, to: start(next.key), text: '' } : { from, to, text: '{}' };
  if (source[to - 1] === '\n') return { from: lineStart, to, text: '' };
  const eol = source.indexOf('\n', to);
  return { from: lineStart, to: eol < 0 ? source.length : eol + 1, text: '' };
}

/** Add keys to a block map, or null when it is written JSON-style. */
export function addKeys(source: string, map: unknown, lines: string[]): Edit | null {
  if (!isMap(map) || map.flow || !map.items.length) return null;
  const at = start((map.items[0] as Pair).key);
  const pad = ' '.repeat(column(source, at));
  return { from: at, to: at, text: lines.map((l) => `${l}\n${pad}`).join('') };
}

const friendly: [RegExp, string][] = [
  [/must start at the same column|Map keys must be|unexpected indent|Unexpected scalar|less-indented/i, 'The indentation here doesn’t match the lines around it.'],
  [/keys must be unique/i, 'This key appears twice in the same place. Only one of them would count.'],
  [/Missing closing .*quote/i, 'A quote is opened here but never closed.'],
  [/Implicit (map )?keys? need/i, 'This line isn’t a “key: value” pair. Check for a missing colon, or a missing space after it.'],
  [/Nested mappings are not allowed/i, 'There are two “: ” on this line. Put quotes around the value.'],
  [/Unresolved alias/i, 'This refers to a YAML anchor that doesn’t exist.'],
  [/Plain value cannot start with/i, 'A value can’t start with this character unless it’s in quotes.'],
];

function syntaxFinding(source: string, e: { message: string; pos: [number, number] }, lineOf: (o: number) => number): Finding {
  const raw = e.message.split('\n')[0];
  const unique = /keys must be unique/i.test(raw);
  let from = Math.min(e.pos[0], source.length);
  let message = unique ? friendly[1][1] : (friendly.find(([re]) => re.test(raw))?.[1] ?? raw);
  let fix: Fix | undefined;
  if (!unique) {
    // The parser often notices a mistake a line late, so look at this line and the one before.
    const here = source.lastIndexOf('\n', from - 1) + 1;
    const before = here ? source.lastIndexOf('\n', here - 2) + 1 : 0;
    for (const at of new Set([here, before])) {
      const line = source.slice(at, (source.indexOf('\n', at) + 1 || source.length + 1) - 1);
      const tab = /^ *\t[ \t]*/.exec(line);
      const colon = /^\s*(?:- +)*([A-Za-z][\w./-]*):(?=[^\s:/])/.exec(line);
      if (tab) {
        from = at;
        message = 'This line is indented with a tab. YAML only allows spaces.';
        const tabs = [...source.matchAll(/^[ ]*\t[ \t]*/gm)];
        fix = { label: 'Use spaces', edits: tabs.map((m) => ({ from: m.index!, to: m.index! + m[0].length, text: m[0].replace(/\t/g, '  ') })), sure: true };
        break;
      }
      if (colon) {
        const p = at + colon[0].length;
        from = at + colon[0].length - colon[1].length - 1;
        message = `There’s no space after “${colon[1]}:”.`;
        fix = { label: 'Add the space', edits: [{ from: p, to: p, text: ' ' }], sure: true };
        break;
      }
    }
  }
  const eol = source.indexOf('\n', from);
  return { breaks: true, message, from, to: eol < 0 ? source.length : Math.max(eol, from), line: lineOf(from), fix };
}

/** Helm's {{ }} left in place either breaks the YAML or reads as a map inside a map. In quotes or text it's fine. */
function isTemplate(source: string, doc: Document) {
  const [from, , to] = doc.range ?? [0, 0, source.length];
  if (!source.slice(from, to).includes('{{')) return false;
  if (doc.errors.length) return /^[^#\n"'|]*\{\{/m.test(source.slice(from, to));
  let found = false;
  visit(doc, {
    Map(_, node) {
      if (node.flow && source.startsWith('{{', start(node))) return (found = true), visit.BREAK;
    },
  });
  return found;
}

export function readModel(source: string): Model {
  const lines = new LineCounter();
  const parsed = parseAllDocuments(source, { lineCounter: lines, prettyErrors: false, merge: true });
  const docs: Document[] = Array.isArray(parsed) ? (parsed as Document[]) : [];
  const lineOf = (offset: number) => Math.max(lines.linePos(offset).line, 1);
  const model: Model = { source, resources: [], findings: [], lineOf, template: docs.some((d) => isTemplate(source, d)) };
  if (model.template) return model;

  for (const doc of docs) {
    // Kubernetes' own YAML reader allows \' inside double quotes; the standard doesn't.
    const error = doc.errors.find((e) => !(e.code === 'BAD_DQ_ESCAPE' && e.message.includes("\\'")));
    if (error) {
      model.findings.push(syntaxFinding(source, error, lineOf));
      continue;
    }
    const collect = (node: unknown, obj: Json) => {
      if (isAlias(node)) node = node.resolve(doc);
      if (!isMap(node) || !obj) return;
      const items = nodeAt(node, ['items']);
      if (/List$/.test(String(obj.kind ?? '')) && isSeq(items)) {
        items.items.forEach((item, i) => collect(item, obj.items?.[i]));
        return;
      }
      model.resources.push({
        kind: String(obj.kind ?? ''),
        apiVersion: String(obj.apiVersion ?? ''),
        name: String(obj.metadata?.name ?? obj.metadata?.generateName ?? ''),
        ns: String(obj.metadata?.namespace ?? ''),
        node, obj,
        line: lineOf(start((node.items[0] as Pair | undefined)?.key ?? node)),
      });
    };
    let obj: Json;
    try {
      obj = doc.toJS({ maxAliasCount: 100 });
    } catch (e) {
      model.findings.push(syntaxFinding(source, { message: (e as Error).message, pos: [start(doc.contents), 0] }, lineOf));
      continue;
    }
    collect(doc.contents, obj);
  }
  return model;
}

/** The field a position in the source belongs to. A whole line counts as part of its field. */
export function pathAt(source: string, root: YAMLMap, offset: number): Path {
  const lineStart = (at: number) => source.lastIndexOf('\n', at - 1) + 1;
  const path: Path = [];
  let node: unknown = root;
  for (;;) {
    if (isMap(node)) {
      const flow = node.flow;
      const pair = (node.items as Pair[]).filter((p) => (flow ? start(p.key) : Math.min(start(p.key), Math.max(lineStart(start(p.key)), start(node)))) <= offset).pop();
      if (!pair) return path;
      path.push(keyOf(pair));
      // On the key's own line, stop at this field unless its value starts there too.
      const eol = source.indexOf('\n', start(pair.key));
      if (!flow && offset <= (eol < 0 ? source.length : eol) && start(pair.value) > (eol < 0 ? source.length : eol)) return path;
      node = pair.value;
    } else if (isSeq(node)) {
      const flow = node.flow;
      let at = -1;
      node.items.forEach((item, i) => {
        if ((flow ? start(item) : lineStart(start(item))) <= offset) at = i;
      });
      if (at < 0) return path;
      path.push(at);
      node = node.items[at];
    } else return path;
  }
}
