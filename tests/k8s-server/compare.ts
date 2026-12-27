// Sends the official examples, and thousands of deliberately broken copies, to the API server
// and checks that /k8s agrees with it. A dry run, so nothing is stored.
import { Glob } from 'bun';
import { readFileSync } from 'node:fs';
import { check } from '../../src/k8s/check';

const { K8S_URL: SERVER = '', K8S_TOKEN, EXAMPLES_DIR: ROOT = '' } = process.env;
const COPIES = Number(process.env.COPIES ?? 8);
// Small numbers, but not zero: a few rules can't be known from the file alone.
const MAX_MISSED = 0.03;
const MAX_FALSE = 0.005;

let seed = Number(process.env.SEED ?? 1);
console.log(`seed ${seed}, ${COPIES} broken copies of each file`);
const random = (n: number) => {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff;
  return (seed >> 8) % n;
};
const headers = { Authorization: `Bearer ${K8S_TOKEN}` };
const get = async (path: string) => (await fetch(SERVER + path, { headers })).json();

type Kind = { base: string; plural: string; namespaced: boolean };
const kinds = new Map<string, Kind>();
const groups = ['/api/v1', ...(await get('/apis')).groups.flatMap((g: { versions: { groupVersion: string }[] }) => g.versions.map((v) => `/apis/${v.groupVersion}`))];
for (const base of groups) {
  for (const r of (await get(base)).resources ?? []) {
    if (!r.name.includes('/') && r.verbs.includes('create')) kinds.set(`${base.replace(/^\/apis?\//, '')} ${r.kind}`, { base, plural: r.name, namespaced: r.namespaced });
  }
}
const top = (s: string, key: string) => new RegExp(`^${key}:\\s*["']?([^\\s"'#]+)`, 'm').exec(s)?.[1] ?? '';
function address(s: string) {
  const k = kinds.get(`${top(s, 'apiVersion')} ${top(s, 'kind')}`);
  if (!k) return null;
  const ns = /^metadata:[^]*?^ {2}namespace:\s*["']?([\w-]+)/m.exec(s)?.[1] ?? 'default';
  return `${SERVER}${k.base}${k.namespaced ? `/namespaces/${ns}` : ''}/${k.plural}?dryRun=All&fieldValidation=Strict`;
}
async function ask(s: string, url: string): Promise<{ code: number; message: string }> {
  for (let attempt = 0; ; attempt++) {
    try {
      const r = await fetch(url, { method: 'POST', headers: { ...headers, 'content-type': 'application/yaml' }, body: s });
      return { code: r.status, message: String((await r.json()).message ?? '').replace(/\s+/g, ' ') };
    } catch (e) {
      // Some broken files crash the request inside the server itself, which is no verdict.
      if (attempt === 2) return { code: 0, message: String(e) };
    }
  }
}

const docs: { file: string; text: string }[] = [];
for (const file of [...new Glob('**/*.yaml').scanSync(ROOT)].sort()) {
  readFileSync(`${ROOT}/${file}`, 'utf8').split(/^---.*$/m).forEach((d, i) => {
    if (/^kind:/m.test(d) && d.length < 60_000) docs.push({ file: `${file}#${i}`, text: d.replace(/^\n+/, '') });
  });
}

const pick = (options: string[]) => options[random(options.length)];
const DAMAGE: [string, (line: string) => string | null][] = [
  ['line deleted', () => null],
  ['indented', (l) => `  ${l}`],
  ['outdented', (l) => l.replace(/^ {2}/, '')],
  ['other number', (l) => l.replace(/(:\s+)\S.*$/, `$1${pick(['0', '-1', '99999', '1.5', '"80"'])}`)],
  ['other word', (l) => l.replace(/(:\s+)\S.*$/, `$1${pick(['foo', 'Foo_Bar', 'true', '""', 'a b', 'null', '[]', '{}'])}`)],
  ['typo', (l) => l.replace(/([A-Za-z])([A-Za-z])(?=[A-Za-z]*:)/, '$2$1')],
  ['repeated', (l) => `${l}\n${l}`],
  ['value deleted', (l) => l.replace(/:.*$/, ':')],
  ['dash deleted', (l) => l.replace('- ', '  ')],
];
function damage(text: string): [string, string] {
  const lines = text.split('\n');
  const real = lines.flatMap((l, i) => (/^\s*[^#\s]/.test(l) ? [i] : []));
  const at = real[random(real.length)];
  const [how, change] = DAMAGE[random(DAMAGE.length)];
  const line = change(lines[at]);
  lines.splice(at, 1, ...(line === null ? [] : [line]));
  return [how, lines.join('\n')];
}

type Job = { file: string; how: string; text: string };
const jobs: Job[] = docs.map((d) => ({ file: d.file, how: 'original', text: d.text }));
for (const d of docs) {
  for (let i = 0; i < COPIES && address(d.text); i++) {
    const [how, text] = damage(d.text);
    if (text !== d.text) jobs.push({ file: d.file, how, text });
  }
}

// Refusals that say something about this empty server, not about the file.
const NOT_THE_FILE = /not configured on this cluster|failed to lookup namespace|reserved for static|feature gate|not match the namespace|cannot be set on create/;
let agreed = 0;
let skipped = 0;
const missed: string[] = [];
const wrong: string[] = [];
const wrongOriginals: string[] = [];
const crashes: string[] = [];
let next = 0;
await Promise.all(Array.from({ length: 16 }, async () => {
  while (next < jobs.length) {
    const j = jobs[next++];
    const url = address(j.text);
    if (!url) { skipped++; continue; }
    const answer = await ask(j.text, url);
    if (NOT_THE_FILE.test(answer.message) || answer.code === 0 || answer.code === 404 || answer.code === 409 || answer.code >= 500) { skipped++; continue; }
    let problems;
    try {
      problems = check(j.text).findings.filter((f) => f.breaks);
    } catch (e) {
      crashes.push(`${j.file} (${j.how}): ${e}`);
      continue;
    }
    const refused = answer.code >= 400;
    if (refused === problems.length > 0) agreed++;
    else if (refused) missed.push(`${j.file} (${j.how}): ${answer.message.slice(0, 200)}`);
    else {
      const line = `${j.file} (${j.how}): ${problems.map((f) => `${f.line}: ${f.message}`).join(' | ').slice(0, 200)}`;
      (j.how === 'original' ? wrongOriginals : wrong).push(line);
    }
  }
}));

const compared = agreed + missed.length + wrong.length + wrongOriginals.length;
const show = (title: string, list: string[]) => list.length && console.log(`\n${title} (${list.length})\n  ${list.slice(0, 40).join('\n  ')}`);
show('Crashed on', crashes);
show('Official examples flagged by mistake', wrongOriginals);
show('Flagged, but the server accepts it', wrong);
show('The server refuses it, and we said nothing', missed);
console.log(`\n${compared} compared, ${agreed} agreed, ${missed.length} missed, ${wrong.length + wrongOriginals.length} flagged by mistake, ${skipped} skipped`);
const bad = crashes.length > 0 || wrongOriginals.length > 0 || compared < 1000 || missed.length > compared * MAX_MISSED || wrong.length > compared * MAX_FALSE;
if (bad) console.log(`Too many disagreements (allowed: ${MAX_MISSED * 100}% missed, ${MAX_FALSE * 100}% by mistake, none on the official examples).`);
process.exit(bad ? 1 : 0);
