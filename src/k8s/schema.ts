// Checks one resource's fields against Kubernetes' own API definition.
import { isAlias, isMap, isScalar, isSeq, type Pair, type YAMLMap } from 'yaml';
import { column, end, keyOf, pairIn, plainType, quoted, start, written, type Edit, type Fix, type Path, type Resource } from './model';
import { fromBase64, toBase64 } from '../decode/base64';
import raw from './schema.json';

type Type = { f: Record<string, string>; r?: string[]; e?: Record<string, string[]> };
const schema = raw as unknown as { version: string; kinds: Record<string, Record<string, number>>; types: Type[] };
export const VERSION = schema.version;
const typeOf = (code: string): Type | null => (/^\d+$/.test(code) ? schema.types[Number(code)] : null);

const GROUPS = new Set(['', 'extensions', ...Object.values(schema.kinds).flatMap((v) => Object.keys(v).map(groupOf))]);
const VERSIONS = new Set(Object.values(schema.kinds).flatMap((v) => Object.keys(v)));
function groupOf(apiVersion: string) {
  return apiVersion.includes('/') ? apiVersion.split('/')[0] : '';
}
/** Kinds whose old version has the same fields as the new one, so only the version has to change. */
const SAME = ['Deployment', 'StatefulSet', 'DaemonSet', 'ReplicaSet', 'CronJob', 'Role', 'RoleBinding', 'ClusterRole', 'ClusterRoleBinding', 'StorageClass', 'PriorityClass', 'Lease', 'HorizontalPodAutoscaler'];
const GONE = ['PodSecurityPolicy', 'PodPreset'];

export const isBuiltIn = (r: { kind: string; apiVersion: string }) => r.kind in schema.kinds && GROUPS.has(groupOf(r.apiVersion));

type Report = (path: Path, message: string, o?: { fix?: Fix; breaks?: boolean; at?: [number, number] }) => void;

export function checkSchema(source: string, r: Resource, report: Report): boolean {
  const { kind, apiVersion } = r;
  for (const key of ['apiVersion', 'kind']) {
    const typo = pairIn(r.node, key) ? undefined : (r.node.items as Pair[]).find((p) => closest(keyOf(p), [key]));
    if (!typo) continue;
    report([keyOf(typo)], `“${keyOf(typo)}” should be “${key}”.`, { fix: { label: `Change to ${key}`, sure: true, edits: [{ from: start(typo.key), to: end(typo.key), text: r.node.flow ? quoted(key) : key }] } });
    return false;
  }
  if (!kind) return report([], 'There’s no “kind”, so Kubernetes can’t tell what this is.'), false;
  const versions = schema.kinds[kind];
  if (!versions) {
    if (GONE.includes(kind)) return report(['kind'], `${kind} no longer exists in Kubernetes.`), false;
    const near = apiVersion && !GROUPS.has(groupOf(apiVersion)) ? null : closest(kind, Object.keys(schema.kinds));
    if (near) report(['kind'], `There’s no kind called ${kind}. Did you mean ${near}?`, { fix: replaceValue(r.node, ['kind'], near) });
    else if (VERSIONS.has(apiVersion)) report(['kind'], `There’s no kind called ${kind} in ${apiVersion}.`);
    else if (apiVersion && !/^([a-z0-9.-]+\/)?v\d+((alpha|beta)\d+)?$/.test(apiVersion)) report(['apiVersion'], `${apiVersion} isn’t an API version. They look like v1 or apps/v1.`);
    return false;
  }
  if (!apiVersion) {
    const v = best(versions);
    const at = start((r.node.items[0] as Pair).key);
    const pad = ' '.repeat(column(source, at));
    report([], 'There’s no “apiVersion”.', { fix: r.node.flow ? undefined : { label: `Add ${v}`, sure: true, edits: [{ from: at, to: at, text: `apiVersion: ${v}\n${pad}` }] } });
    return false;
  }
  if (!/^([a-z0-9.-]+\/)?v\d+((alpha|beta)\d+)?$/.test(apiVersion)) {
    const v = best(versions);
    return report(['apiVersion'], `${apiVersion} isn’t an API version. ${kind} is in ${v}.`, { fix: replaceValue(r.node, ['apiVersion'], v) }), false;
  }
  if (!GROUPS.has(groupOf(apiVersion))) return false; // someone else's resource with the same name
  if (!(apiVersion in versions)) {
    const v = best(versions);
    const old = /(alpha|beta)\d*$/.test(apiVersion);
    const canSwap = !old || (SAME.includes(kind) && !(kind === 'HorizontalPodAutoscaler' && apiVersion.endsWith('v2beta1')));
    report(['apiVersion'], old ? `${apiVersion} isn’t available in Kubernetes ${VERSION}. ${kind} is now in ${v}${canSwap ? '' : ', and some of its fields changed'}.` : `${kind} isn’t part of ${apiVersion}. It belongs to ${v}.`, {
      fix: canSwap ? replaceValue(r.node, ['apiVersion'], v) : undefined,
    });
    return false;
  }
  walk(source, r.node, String(versions[apiVersion]), [], r, String(versions[apiVersion]), report);
  return true;
}

const best = (versions: Record<string, number>) => Object.keys(versions).sort((a, b) => rank(a) - rank(b))[0];
const rank = (v: string) => (/alpha/.test(v) ? 2 : /beta/.test(v) ? 1 : 0);

function replaceValue(root: YAMLMap, path: string[], value: string): Fix | undefined {
  const node = pairIn(root, path[0])?.value;
  if (!isScalar(node)) return undefined;
  return { label: `Change to ${value}`, sure: true, edits: [{ from: start(node), to: end(node), text: node.type === 'PLAIN' ? value : quoted(value) }] };
}

const NAMES: Record<string, string> = { string: 'text', integer: 'a whole number', number: 'a number', boolean: 'true or false', null: 'nothing' };
const here = (path: Path) => path.filter((p) => typeof p === 'string').join('.') || 'the top level';

function walk(source: string, node: unknown, code: string, path: Path, r: Resource, root: string, report: Report): void {
  if (node == null || code === '*' || isAlias(node)) return;
  const field = String([...path].reverse().find((p) => typeof p === 'string') ?? '');
  if (isScalar(node) && plainType(node) === 'null') return; // same as leaving it out

  if (code[0] === '[') {
    if (!isSeq(node)) {
      const inline = isScalar(node) && node.type === 'PLAIN' && !/[\s,[\]{}#:]/.test(written(node));
      return report(path, `“${field}” has to be a list.`, {
        fix: inline ? { label: 'Make it a list', sure: true, edits: [{ from: start(node), to: end(node), text: `[${code === '[s' ? quoted(written(node)) : written(node)}]` }] } : isMap(node) && !node.flow ? asItem(source, node) : undefined,
      });
    }
    return node.items.forEach((item, i) => walk(source, item, code.slice(1), [...path, i], r, root, report));
  }
  if (code[0] === '{') {
    if (!isMap(node)) return report(path, `“${field}” has to be a set of “key: value” pairs.`);
    return (node.items as Pair[]).forEach((p) => keyOf(p) !== '<<' && walk(source, p.value, code.slice(1), [...path, keyOf(p)], r, root, report));
  }
  const type = typeOf(code);
  if (type) {
    if (!isMap(node)) return report(path, isSeq(node) ? `“${field}” shouldn’t be a list. Remove the dash.` : `“${field}” needs fields under it, not a plain value.`);
    const pairs = node.items as Pair[];
    const merged = pairs.some((p) => keyOf(p) === '<<');
    for (const p of pairs) {
      const key = keyOf(p);
      if (key === '<<') continue;
      if (key in type.f) {
        walk(source, p.value, type.f[key], [...path, key], r, root, report);
        const allowed = type.e?.[key];
        if (allowed && isScalar(p.value) && plainType(p.value) !== 'null') {
          const v = written(p.value);
          if (!allowed.includes(v)) {
            const to = allowed.find((a) => a.toLowerCase() === v.toLowerCase()) ?? closest(v, allowed);
            report([...path, key], `“${key}” can’t be ${v || 'empty'}. Use ${orList(allowed)}.`, {
              fix: to ? { label: `Change to ${to}`, sure: true, edits: [{ from: start(p.value), to: end(p.value), text: quoteIf(p.value.type !== 'PLAIN', to) }] } : undefined,
            });
          }
        }
      } else unknown(source, node, type, p, path, root, report);
    }
    const has = (k: string) => {
      const p = pairIn(node, k);
      return !!p && !(isScalar(p.value) && plainType(p.value) === 'null') && !!p.value;
    };
    const must = 'imagePullPolicy' in type.f && 'command' in type.f && !path.includes('status') ? [...(type.r ?? []), 'image'] : (type.r ?? []);
    const missing = merged || path[0] === 'status' ? [] : must.filter((k) => !has(k));
    // A misspelled or misplaced field is already reported, so don't also call it missing.
    const strange = pairs.map(keyOf).filter((k) => !(k in type.f));
    for (const k of missing) if (!strange.some((s) => closest(s, [k]))) report(pairIn(node, k) ? [...path, k] : path, pairIn(node, k) ? `“${k}” is empty, but it’s required.` : `${path.length ? `“${field}”` : r.kind} needs “${k}”.`);
    return;
  }

  // plain values
  if (!isScalar(node)) return report(path, `“${field}” has to be ${{ s: 'text', y: 'base64 text', i: 'a whole number', n: 'a number', b: 'true or false', q: 'an amount, such as 500m or 1Gi', p: 'a number or a name' }[code]}, not a ${isSeq(node) ? 'list' : 'group of fields'}.`);
  const is = plainType(node);
  const text = written(node);
  const swap = (label: string, value: string): Fix => ({ label, sure: true, edits: [{ from: start(node), to: end(node), text: value }] });
  if ((code === 's' || code === 'y') && is !== 'string') {
    // Digits that are valid base64 are still read as a number, so they need quotes too.
    report(path, `“${field}” has to be text, but ${text} is read as ${NAMES[is]}.`, { fix: swap('Add quotes', quoted(text)) });
  } else if ((code === 'i' || code === 'n') && is !== 'integer' && !(code === 'n' && is === 'number')) {
    const ok = /^-?\d+$/.test(text);
    report(path, `“${field}” has to be a number${ok ? ', so it can’t have quotes' : ''}.`, { fix: ok ? swap('Remove the quotes', text) : undefined });
  } else if (code === 'i' && (/^(container|host|node|target)?[pP]ort$/.test(field) || field === 'number') && (Number(text) < (field === 'hostPort' || field === 'nodePort' ? 0 : 1) || Number(text) > 65535)) {
    report(path, `Port ${text} doesn’t exist. Ports go from 1 to 65535.`);
  } else if (code === 'i' && Number(text) < 0 && COUNTS.test(field)) {
    report(path, `“${field}” can’t be negative.`);
  } else if (code === 'y') {
    try {
      fromBase64(text);
    } catch {
      const secret = r.kind === 'Secret';
      report(path, `${field} isn’t valid base64${secret ? ', which “data” needs' : ''}.`, {
        fix: secret ? { label: 'Encode it', edits: [{ from: start(node), to: end(node), text: quoted(toBase64(text)) + (source.slice(start(node), end(node)).endsWith('\n') ? '\n' : '') }] } : undefined,
      });
    }
  } else if (code === 'b' && is !== 'boolean') {
    const ok = /^(true|false)$/i.test(text);
    report(path, `“${field}” has to be true or false${ok ? ', without quotes' : ''}.`, { fix: ok ? swap('Remove the quotes', text.toLowerCase()) : undefined });
  } else if (code === 'q') {
    if (!/^[-+]?(\d+\.?\d*|\.\d+)(m|u|n|[kMGTPE]|[KMGTPE]i|[eE][-+]?\d+)?$/.test(text)) {
      const g = /^(\d+(?:\.\d+)?)\s*([kmgtp])i?b?$/i.exec(text);
      const to = g && `${g[1]}${g[2].toUpperCase()}i`;
      report(path, `${text || 'An empty value'} isn’t an amount Kubernetes understands. Use one like 500m, 512Mi or 1Gi.`, { fix: to ? { ...swap(`Change to ${to}`, to), sure: false } : undefined });
    } else if ((field === 'memory' || field === 'ephemeral-storage' || field === 'storage') && text.endsWith('m')) {
      const to = text.slice(0, -1) + 'Mi';
      report(path, `${text} means thousandths of a byte here. You probably want ${to}.`, { fix: swap(`Change to ${to}`, to) });
    }
  } else if (code === 'p' && is !== 'integer' && is !== 'string') {
    report(path, `“${field}” has to be a number or a name.`);
  }
}

const COUNTS = /^(replicas|minReplicas|maxReplicas|completions|parallelism|backoffLimit|minReadySeconds|revisionHistoryLimit|progressDeadlineSeconds|terminationGracePeriodSeconds|initialDelaySeconds|periodSeconds|timeoutSeconds|successThreshold|failureThreshold|activeDeadlineSeconds|ttlSecondsAfterFinished|successfulJobsHistoryLimit|failedJobsHistoryLimit)$/;
const quoteIf = (yes: boolean, v: string) => (yes ? quoted(v) : v);
const orList = (v: string[]) => (v.length > 1 ? `${v.slice(0, -1).join(', ')} or ${v[v.length - 1]}` : v[0]);

/** Turn a block of fields into the first item of a list. */
function asItem(source: string, map: YAMLMap): Fix {
  const from = start((map.items[0] as Pair).key);
  return { label: 'Make it a list', edits: [...indent(source, from, end(map), 2), { from, to: from, text: '- ' }] };
}
/** Push the lines after the first one to the right. */
function indent(source: string, from: number, to: number, by: number): Edit[] {
  const edits: Edit[] = [];
  for (let at = source.indexOf('\n', from) + 1; at > 0 && at < to; at = source.indexOf('\n', at) + 1) {
    if (source[at] !== '\n') edits.push({ from: at, to: at, text: ' '.repeat(by) });
  }
  return edits;
}

function unknown(source: string, map: YAMLMap, type: Type, pair: Pair, path: Path, root: string, report: Report) {
  const key = keyOf(pair);
  const at = [...path, key];
  const items = map.items as Pair[];
  const free = Object.keys(type.f).filter((k) => !pairIn(map, k));
  const near = closest(key, free);
  const rename = near && fits(pair.value, type.f[near]) ? near : null;
  const own = `“${key}” isn’t a field of ${here(path)}.`;
  if (rename) {
    return report(at, `${own} Did you mean “${rename}”?`, {
      fix: { label: `Change to ${rename}`, sure: true, edits: [{ from: start(pair.key), to: end(pair.key), text: quoteIf(isScalar(pair.key) && pair.key.type !== 'PLAIN', rename) }] },
    });
  }
  // Not indented enough: it fits inside the field just above.
  const prev = items[items.indexOf(pair) - 1];
  if (prev && !map.flow) {
    const inner = typeOf(type.f[keyOf(prev)] ?? '');
    const empty = !prev.value || (isScalar(prev.value) && plainType(prev.value) === 'null');
    const under = isMap(prev.value) && !prev.value.flow ? prev.value : null;
    if (inner && key in inner.f && fits(pair.value, inner.f[key]) && (empty || (under && !pairIn(under, key)))) {
      const from = start(pair.key);
      const by = (under ? column(source, start((under.items[0] as Pair).key)) : column(source, from) + 2) - column(source, from);
      if (by > 0) {
        return report(at, `${own} It belongs inside “${keyOf(prev)}”, so it needs more indentation.`, {
          fix: { label: `Move into ${keyOf(prev)}`, sure: true, edits: [{ from, to: from, text: ' '.repeat(by) }, ...indent(source, from, end(pair.value) || from, by)] },
        });
      }
    }
  }
  const home = findHome(root, key, path, pair.value);
  report(at, own + (home ? ` It belongs in ${home}.` : ''));
}

/** Does this value have the right shape for that type? */
function fits(node: unknown, code: string) {
  if (!node || (isScalar(node) && plainType(node) === 'null') || code === '*') return true;
  if (code[0] === '[') return isSeq(node);
  if (code[0] === '{' || typeOf(code)) return isMap(node);
  return isScalar(node);
}

/** The nearest place in this resource that has such a field, if there is a clear one. */
function findHome(root: string, key: string, from: Path, value: unknown): string | null {
  const names = from.filter((p): p is string => typeof p === 'string');
  const found: { path: string[]; away: number }[] = [];
  const look = (code: string, path: string[]) => {
    const type = typeOf(code.replace(/^\[/, ''));
    if (!type || path.length > 6 || path[0] === 'status') return;
    if (key in type.f && fits(value, type.f[key])) {
      let same = 0;
      while (same < path.length && path[same] === names[same]) same++;
      found.push({ path, away: names.length - same + (path.length - same) });
    }
    for (const [k, c] of Object.entries(type.f)) if ((k === 'spec' || !path.includes(k)) && !/^(init|ephemeral)Containers$/.test(k)) look(c, [...path, k]);
  };
  look(root, []);
  found.sort((a, b) => a.away - b.away);
  if (!found.length || found[0].away > 2 || found[1]?.away === found[0].away) return null;
  return found[0].path.length ? `“${found[0].path.join('.')}”` : 'the top level';
}

export function closest(word: string, options: string[]): string | null {
  const w = word.toLowerCase();
  const max = w.length < 3 ? 0 : w.length < 7 ? 1 : 2;
  const scored = options.map((o) => [distance(w, o.toLowerCase()), o] as const).filter(([d]) => d <= max).sort((a, b) => a[0] - b[0]);
  return scored.length && scored[0][0] !== scored[1]?.[0] ? scored[0][1] : null;
}
/** Edits between two words, counting swapped neighbours as one. */
function distance(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 2) return 9;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 0; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  return d[a.length][b.length];
}

// ── looking fields up, for the explain pane ──────────────

export type FieldInfo = {
  /** Type that owns the field, and the field's name in it. For the resource itself, `field` is empty. */
  owner: number;
  field: string;
  code: string;
  required: boolean;
  allowed?: string[];
  /** Steps left over below the last known field, such as a label's name. */
  own: string[];
};
export function lookUp(r: Resource, path: Path): FieldInfo | null {
  const root = isBuiltIn(r) ? schema.kinds[r.kind][r.apiVersion] : undefined;
  if (root === undefined) return null;
  let info: FieldInfo = { owner: root, field: '', code: String(root), required: false, own: [] };
  let code = String(root);
  for (const [i, step] of path.entries()) {
    if (typeof step === 'number') {
      if (code[0] !== '[') return info;
      code = code.slice(1);
      info = { ...info, code };
      continue;
    }
    const type = typeOf(code);
    if (type) {
      if (!(step in type.f)) return null;
      info = { owner: Number(code), field: step, code: type.f[step], required: !!type.r?.includes(step), allowed: type.e?.[step], own: [] };
      code = type.f[step];
    } else if (code[0] === '{') {
      code = code.slice(1);
      info = { ...info, own: [...info.own, step] };
      if (typeOf(code)) info = { ...info, code };
    } else return { ...info, own: path.slice(i).map(String) };
  }
  return info;
}
/** The fields a value of this type can have. */
export function fieldsOf(code: string): { owner: number; fields: { name: string; code: string; required: boolean }[] } | null {
  const bare = code.replace(/^[[{]+/, '');
  const type = typeOf(bare);
  return type && { owner: Number(bare), fields: Object.entries(type.f).map(([name, c]) => ({ name, code: c, required: !!type.r?.includes(name) })) };
}
export function typeName(code: string, nameOf: (type: number) => string): string {
  if (code[0] === '[') return `list of ${typeName(code.slice(1), nameOf)}`;
  if (code[0] === '{') return `names and values (${typeName(code.slice(1), nameOf)})`;
  return ({ s: 'text', i: 'whole number', n: 'number', b: 'true or false', q: 'amount', p: 'number or name', y: 'base64', '*': 'anything' } as Record<string, string>)[code] ?? nameOf(Number(code));
}
