import { describe, expect, test } from 'bun:test';
import { parseAllDocuments } from 'yaml';
import { readModel } from '../../src/k8s/model';
import { addEntry, encodeInPlace, entriesOf, removeEntry, setValue } from '../../src/k8s/values';

const secretOf = (source: string) => {
  const m = readModel(source);
  expect(m.findings).toEqual([]);
  return m.resources.find((r) => r.kind === 'Secret')!;
};
const entries = (source: string) => entriesOf(secretOf(source));
const entry = (source: string, key: string) => entries(source).find((e) => e.key === key)!;
const keys = (source: string) => entries(source).map((e) => e.key);

/** What another, stricter YAML reader finds in the first Secret. */
function strictly(source: string, key: string): string {
  const all = parseAllDocuments(source).flatMap((d) => {
    if (d.errors.length) throw d.errors[0];
    const o = d.toJS();
    return o?.items ?? [o];
  });
  const s = all.find((o) => o?.kind === 'Secret');
  const raw = (s.data ?? s.stringData)[key];
  expect(raw).toBeString();
  return s.data ? Buffer.from(raw, 'base64').toString() : raw;
}

// Values that YAML is known to mangle when written carelessly.
const VALUES = ['x','','hunter2\n','12345678','true','null',' lead','trail ','a: b # c','"q"',"it's",'line1\nline2\n','line1\nline2','a\n\nb\n','a\n\n','\n','\r\n','tab\there','a\n  indented\n','trail \nx\n','é😀\u2028x','{"a":1}','- x','~','1e10','0x1f','=','yes','a\u0085b','\ufeffx','-----BEGIN X-----\nabc\n-----END X-----\n','%x','@x','`','|','>\n','#c','a\n#c\n','---\na\n','...\n'];
const LAYOUTS: Record<string, string> = {
 block:'# top\napiVersion: v1\nkind: Secret\nmetadata:\n  name: db   # the name\ndata:\n  user: YWRtaW4=  # keep\n  pass: aHVudGVyMg==\ntype: Opaque\n',
 sdata:'apiVersion: v1\nkind: Secret\nmetadata: {name: db}\nstringData:\n  user: admin\n  pass: |\n    multi\n    line\ntype: Opaque\n',
 sdatalast:'kind: Secret\nstringData:\n  user: admin\n  pass: |-\n    multi\n    line',
 nonl:'kind: Secret\ndata:\n  user: YWRtaW4=\n  pass: "aHVudGVyMg=="',
 json:JSON.stringify({apiVersion:'v1',kind:'Secret',metadata:{name:'db'},data:{user:'YWRtaW4=',pass:'aHVudGVyMg=='}},null,4),
 mini:JSON.stringify({kind:'Secret',data:{user:'YWRtaW4=',pass:'aHVudGVyMg=='}}),
 flow:'kind: Secret\ndata: {user: YWRtaW4=, pass: aHVudGVyMg==}\ntype: Opaque\n',
 list:'apiVersion: v1\nkind: List\nitems:\n- kind: Secret\n  metadata:\n    name: a\n  data:\n    user: YWRtaW4=\n    pass: aHVudGVyMg==\n- kind: ConfigMap\n  data:\n    x: y\n',
 multi:'kind: ConfigMap\ndata: {a: b}\n---\nkind: Secret\ndata:\n  user: YWRtaW4=\n  pass: aHVudGVyMg==\n---\nkind: Secret\nstringData:\n  z: q\n',
 empty:'kind: Secret\ndata:\n  user: YWRtaW4=\n  pass:\ntype: Opaque\n', crlf:'kind: Secret\r\ndata:\r\n  user: YWRtaW4=\r\n  pass: aHVudGVyMg==\r\ntype: Opaque\r\n'};

for (const [name, source] of Object.entries(LAYOUTS)) {
  describe(name, () => {
    test('reads', () => expect(entry(source, 'user').value?.text).toBe('admin'));
    test('writes any value, twice', () => {
      for (const v of VALUES) {
        const out = setValue(source, entry(source, 'pass'), v);
        expect(entry(out, 'pass').value?.text).toBe(v);
        expect(entry(out, 'user').value?.text).toBe('admin');
        expect(strictly(out, 'pass')).toBe(v);
        expect(entry(setValue(out, entry(out, 'pass'), 'zz'), 'pass').value?.text).toBe('zz');
      }
    });
    test('adds and removes keys', () => {
      for (const k of ['new.key', '123', 'true']) expect(keys(addEntry(source, secretOf(source), k))).toEqual(['user', 'pass', k]);
      const one = removeEntry(source, entry(source, 'pass'));
      expect(keys(one)).toEqual(['user']);
      const none = removeEntry(one, entry(one, 'user'));
      expect(keys(none)).toEqual([]);
      expect(keys(addEntry(none, secretOf(none), 'n1'))).toEqual(['n1']);
    });
  });
}

test('an edit touches only its own line', () => {
  const s = LAYOUTS.block;
  expect(setValue(s, entry(s, 'user'), 'root')).toBe(s.replace('YWRtaW4=', 'cm9vdA=='));
});
test('adds the first key to a Secret without data', () => {
  for (const s of ['kind: Secret\nmetadata:\n  name: x\n', '{"kind":"Secret","metadata":{"name":"x"}}', 'kind: Secret\ntype: Opaque # c', 'kind: Secret\ntype: |\n  Opaque\n'])
    expect(keys(addEntry(s, secretOf(s), 'k'))).toEqual(['k']);
});
test('plain text under data is flagged and can be encoded', () => {
  const s = 'kind: Secret\ndata:\n  p: hunter2!\n';
  expect(entry(s, 'p').error).toBeTruthy();
  expect(encodeInPlace(s, entry(s, 'p'))).toContain(Buffer.from('hunter2!').toString('base64'));
});
test('ConfigMap text is not base64, but binaryData is', () => {
  const r = readModel('kind: ConfigMap\ndata:\n  a: YQ==\nbinaryData:\n  b: YQ==\n').resources[0];
  expect(entriesOf(r).map((e) => e.value?.text)).toEqual(['YQ==', 'a']);
});
test('aliases are pointed out, not edited', () => {
  expect(entry('kind: Secret\ndata:\n  a: &x YQ==\n  b: *x\n', 'b').error).toBeTruthy();
});
test('duplicate keys and open quotes give a line', () => {
  expect(readModel('kind: Secret\ndata:\n  a: YQ==\n  a: YQ==\n').findings[0].line).toBe(4);
  expect(readModel('kind: Secret\ndata:\n  a: "x\n  b: y\n').findings[0].line).toBeGreaterThan(0);
});
