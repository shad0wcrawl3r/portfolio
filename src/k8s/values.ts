// The key-value content of Secrets and ConfigMaps. Edits patch the source text in place,
// so comments, order and formatting survive.
import { isAlias, isMap, isScalar, type Pair, type YAMLMap } from 'yaml';
import { fromBase64, readBytes, toBase64, type Decoded } from '../decode/base64';
import { keyOf, written, type Resource } from './model';

type Field = 'data' | 'stringData' | 'binaryData';
export type Entry = {
  field: Field;
  encoded: boolean;
  key: string;
  /** The value as written in the source. */
  raw: string;
  value: Decoded | null;
  /** Why the value can't be shown or edited. */
  error?: string;
  pair: Pair;
  map: YAMLMap;
};

type Range = [number, number, number];
const rangeOf = (node: unknown) => (node as { range?: Range | null } | null)?.range ?? null;
const textOf = (node: unknown) => (isScalar(node) ? written(node) : '');

export const hasValues = (r: Resource) => (r.kind === 'Secret' || r.kind === 'ConfigMap') && (r.apiVersion === 'v1' || !r.apiVersion);

export function entriesOf(r: Resource): Entry[] {
  const fields: Field[] = r.kind === 'Secret' ? ['data', 'stringData'] : ['data', 'binaryData'];
  return fields.flatMap((field) => {
    const map = r.node.get(field, true);
    if (!isMap(map)) return [];
    const encoded = field === 'binaryData' || (field === 'data' && r.kind === 'Secret');
    return (map.items as Pair[]).map((pair) => {
      const entry = { field, encoded, key: keyOf(pair), raw: textOf(pair.value), pair, map };
      if (isAlias(pair.value)) return { ...entry, value: null, error: 'This is a YAML alias. Edit the value it points to.' };
      if (pair.value && !isScalar(pair.value)) return { ...entry, value: null, error: 'This has to be text, not a list or a map.' };
      if (!encoded) return { ...entry, value: readBytes(new TextEncoder().encode(entry.raw)) };
      try {
        return { ...entry, value: readBytes(fromBase64(entry.raw)) };
      } catch (e) {
        return { ...entry, value: null, error: `Not valid base64. ${(e as Error).message}` };
      }
    });
  });
}

// ── writing ──────────────────────────────────────────────

const splice = (s: string, from: number, to: number, text: string) => s.slice(0, from) + text + s.slice(to);
const column = (s: string, at: number) => at - (s.lastIndexOf('\n', at - 1) + 1);

/** A YAML scalar that every parser reads back as this exact string. */
export function scalar(value: string, indent: number, flow: boolean) {
  if (!flow) {
    const plain = /^[A-Za-z][\w+/.-]*={0,2}$/.test(value) && !/^(true|false|yes|no|on|off|y|n|null)$/i.test(value);
    if (plain) return value;
    // Multi-line text such as a PEM file reads best as a block, when a block can hold it exactly.
    // eslint-disable-next-line no-control-regex
    if (/^[^\s][^]*\n/.test(value) && !/\n\n$|[\x00-\x08\x0b-\x1f\x7f-\x9f\u2028\u2029\ufeff]|[ \t](\n|$)/.test(value)) {
      const pad = ' '.repeat(indent);
      const body = value.replace(/\n$/, '');
      return `|${value.endsWith('\n') ? '' : '-'}\n${body.replace(/^(?=.)/gm, pad)}`;
    }
  }
  // JSON strings are valid YAML; escape the few characters that YAML treats differently.
  return JSON.stringify(value).replace(/[\x7f-\x9f\u2028\u2029\ufeff]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
}

/** Replace a value. `value` is what goes into the file, so already base64 for `data`. */
function setRaw(source: string, e: Entry, value: string) {
  const key = rangeOf(e.pair.key)!;
  const text = scalar(value, column(source, key[0]) + 2, !!e.map.flow);
  const at = rangeOf(e.pair.value);
  if (!at || at[0] === at[1]) {
    const colon = source.indexOf(':', key[1]);
    return splice(source, colon + 1, colon + 1, ' ' + text);
  }
  // A block scalar's range runs through its last line break; keep that break.
  const tail = source.slice(at[0], at[1]).endsWith('\n') ? '\n' : '';
  return splice(source, at[0], at[1], text + tail);
}

export const setValue = (source: string, e: Entry, value: string) =>
  setRaw(source, e, e.encoded ? toBase64(value) : value);

/** For plain text sitting under `data` by mistake. */
export const encodeInPlace = (source: string, e: Entry) => setRaw(source, e, toBase64(e.raw));

/** JSON-style maps are written out again as a whole, which avoids juggling commas. */
function rewriteFlow(source: string, map: YAMLMap, pairs: [string, string][]) {
  const [from, to] = rangeOf(map)!;
  const line = source.slice(source.lastIndexOf('\n', from - 1) + 1, from);
  const pad = /^\s*/.exec(line)![0];
  // Written by hand: an object would move keys like "123" to the front.
  const rows = pairs.map(([k, v]) => `${pad}  ${JSON.stringify(k)}: ${JSON.stringify(v)}`);
  const body = rows.length ? `{\n${rows.join(',\n')}\n${pad}}` : '{}';
  return splice(source, from, to, body);
}
const pairsOf = (map: YAMLMap) => map.items.map((p) => [textOf(p.key), textOf(p.value)] as [string, string]);

export function removeEntry(source: string, e: Entry) {
  if (e.map.flow) return rewriteFlow(source, e.map, pairsOf(e.map).filter(([k]) => k !== e.key));
  const from = source.lastIndexOf('\n', rangeOf(e.pair.key)![0] - 1) + 1;
  const end = rangeOf(e.pair.value)?.[1] ?? rangeOf(e.pair.key)![1];
  const next = source[end - 1] === '\n' && end > from ? end : source.indexOf('\n', end) + 1 || source.length;
  return splice(source, from, next, '');
}

export const validKey = (key: string) => /^[-._a-zA-Z0-9]{1,253}$/.test(key);

export function addEntry(source: string, r: Resource, key: string) {
  const entries = entriesOf(r);
  const field: Field = entries.length && entries.every((e) => e.field === 'stringData') ? 'stringData' : 'data';
  const node = r.node.get(field, true);
  if (isMap(node) && node.flow) return rewriteFlow(source, node, [...pairsOf(node), [key, '']]);
  if (r.node.flow) {
    // A JSON Secret without this section yet: add the section after the opening brace.
    const at = rangeOf(r.node)![0] + 1;
    return splice(source, at, at, `\n  "${field}": {"${key}": ""}${r.node.items.length ? ',' : ''}`);
  }
  const name = scalar(key, 0, false);
  const last = isMap(node) ? node.items[node.items.length - 1] : null;
  let at: number;
  let line: string;
  if (last) {
    line = `${' '.repeat(column(source, rangeOf(last.key)![0]))}${name}: ""`;
    at = rangeOf(last.value)?.[1] || rangeOf(last.key)![1] + 1;
  } else {
    const pad = ' '.repeat(column(source, rangeOf(r.node.items[0].key)![0]));
    const own = r.node.items.find((p) => textOf(p.key) === field);
    line = `${own ? '' : `${pad}${field}:\n`}${pad}  ${name}: ""`;
    const after = own ?? r.node.items[r.node.items.length - 1];
    at = own ? source.indexOf(':', rangeOf(own.key)![1]) + 1 : (rangeOf(after.value)?.[1] ?? rangeOf(after.key)![1] + 1);
  }
  // Go to the end of that line, past any comment.
  if (source[at - 1] !== '\n') {
    const eol = source.indexOf('\n', at);
    if (eol < 0) return `${source}\n${line}\n`;
    at = eol + 1;
  }
  return splice(source, at, at, line + '\n');
}
