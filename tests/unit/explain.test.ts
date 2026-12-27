import { describe, expect, test } from 'bun:test';
import { check } from '../../src/k8s/check';
import docs from '../../src/k8s/docs.json';
import { EXAMPLE } from '../../src/k8s/example';
import { testCommand } from '../../src/k8s/kubectl';
import { pathAt, spot, type Path } from '../../src/k8s/model';
import { readProse } from '../../src/k8s/prose';
import { lookUp } from '../../src/k8s/schema';
import schema from '../../src/k8s/schema.json';

test('names and descriptions were generated together', () => expect(docs.types).toHaveLength(schema.types.length));

test('every field in the example leads to itself', () => {
  const { model } = check(EXAMPLE);
  const walk = (o: unknown, path: Path, visit: (p: Path) => void) => {
    if (o === null || typeof o !== 'object') return;
    for (const k of Object.keys(o)) {
      const next = [...path, Array.isArray(o) ? Number(k) : k];
      if (!Array.isArray(o)) visit(next);
      walk((o as Record<string, unknown>)[k], next, visit);
    }
  };
  for (const r of model.resources) {
    walk(r.obj, [], (p) => {
      expect(pathAt(EXAMPLE, r.node, spot(r.node, p)[0])).toEqual(p);
      if (!p.includes('contanerPort')) expect(lookUp(r, p)).not.toBeNull();
    });
  }
});

test('formatting a description never loses words', () => {
  const words = (s: string) => s.match(/[A-Za-z0-9]+/g) ?? [];
  // Phrases that become a heading, such as "Defaults to", are allowed to go.
  const HEADING = /^(more|info|information|ref|see|also|https?|defaults?|to|is|the|value|values|valid|allowed|supported|possible|options|are|include|one|of|must|be|can|and|or|cannot|updated|deprecated)$/i;
  const lost: string[] = [];
  for (const text of docs.texts) {
    const p = readProse(text);
    const shown = [p.lead, ...p.links, p.fallback ?? '', ...(p.options ?? []), p.deprecated ?? ''];
    for (const b of p.blocks) shown.push(...(b.kind === 'list' ? b.items.flatMap((i) => [i.term ?? '', i.text, i.number ?? '']) : [b.text]));
    const left = new Map<string, number>();
    for (const w of words(shown.join(' '))) left.set(w, (left.get(w) ?? 0) + 1);
    for (const w of words(text)) {
      const n = left.get(w) ?? 0;
      if (n) left.set(w, n - 1);
      else if (!HEADING.test(w)) lost.push(`${w} in ${text.slice(0, 60)}`);
    }
  }
  expect(lost).toEqual([]);
});

describe('kubectl commands', () => {
  const need = { kind: 'Secret', name: 'db', ns: 'shop', by: [], keys: [] as string[] };
  test('list key names, never values', () => {
    expect(testCommand(need)).toBe('kubectl get secret db -n shop');
    expect(testCommand({ ...need, keys: ['password'] })).toBe("kubectl get secret db -n shop -o go-template='{{range $k, $v := .data}}{{println $k}}{{end}}'");
    expect(testCommand({ ...need, kind: 'ClusterRole' })).toBe('kubectl get clusterrole db');
  });
  test('names that could do something in a shell get no command', () => {
    for (const name of ['x; rm -rf ~', '--all', '$(id)', '`id`', "a'b", 'a b', 'a\nb', '']) expect(testCommand({ ...need, name })).toBeNull();
    expect(testCommand({ ...need, ns: 'a;b' })).toBeNull();
  });
});
