// Kubernetes' field descriptions are plain text with everything run together: defaults, allowed
// values, lists and links. This finds that structure so it can be shown as such. No words are lost:
// whatever isn't recognised stays in the text.

export type Item = { term?: string; text: string; level: number; number?: string };
export type Block = { kind: 'p'; text: string } | { kind: 'list'; items: Item[] } | { kind: 'code'; text: string };
export type Prose = {
  lead: string;
  blocks: Block[];
  fallback?: string; // the default value
  options?: string[];
  fixed: boolean; // can't be changed once created
  deprecated?: string;
  links: string[];
};

const URL_ = String.raw`https?:\/\/[^\s)]+[^\s).,]`;
/** Splits into sentences, leaving abbreviations such as "e.g." whole. */
export const sentences = (s: string) =>
  s.split(/(?<=[.!?]["')]?)(?<!\b(?:e\.g|i\.e|etc|vs|cf|ie|eg)\.)\s+(?=[A-Z"'`(*\d])/).filter((x) => x.trim());

const VALUE = String.raw`["'\`]?[A-Za-z][\w./-]*["'\`]?`;
const OPTIONS = new RegExp(String.raw`^(?:Must be one of|Must be|One of|Can be|(?:Valid|Allowed|Supported|Possible) (?:values|options)(?: are|:| include:?)):? *(${VALUE}(?:(?:, *(?:and |or )?| and | or )${VALUE})+)\.$`);
const bare = (s: string) => s.replace(/^["'`]|["'`]$/g, '');
/** A line or sentence that starts by naming a value: `"Local" …`, `Exact: …`, `'object' - …`. */
const TERM = /^(?:["'`]([\w./*-]+)["'`](?::| -|(?= ))|([\w./]+):(?=\s))\s*/;

function item(text: string, level = 0, number?: string): Item {
  const m = TERM.exec(text);
  return m && text.length > m[0].length ? { term: m[1] ?? m[2], text: text.slice(m[0].length), level, number } : { text, level, number };
}

export function readProse(source: string): Prose {
  const out: Prose = { lead: '', blocks: [], fixed: false, links: [] };
  const text = source.replace(new RegExp(String.raw`\s*\b(?:More info|More information|Ref|ref|See also):? *(${URL_})\.?`, 'g'), (_, url: string) => {
    if (!out.links.includes(url)) out.links.push(url);
    return '';
  });

  /** Moves facts out of running text. */
  const facts = (list: string[]) =>
    list.filter((s) => {
      const options = OPTIONS.exec(s);
      if (options && !out.options) return (out.options = options[1].split(/, *(?:and |or )?| and | or /).map(bare)), false;
      const fallback = /^(?:Defaults? to|Defaults? is|The default is|The default value is|Default value is) (.{1,90})\.$/.exec(s);
      if (fallback && !out.fallback) return (out.fallback = fallback[1]), false;
      if (/^Cannot be updated\.$/.test(s)) return (out.fixed = true), false;
      const old = /^Deprecated(?:: (.+))?\.?$/s.exec(s);
      if (old && out.deprecated === undefined) return (out.deprecated = old[1] ?? ''), false;
      return true;
    });

  function paragraph(raw: string) {
    // Lists written on one line: "must be unset: - spec.hostPID - spec.hostIPC".
    const dashes = raw.split(/(?:^|\s)-\s?(?=[\w.[\]*"'`]+(?:\s-|\s*$))/);
    if (dashes.length > 3 || /: -[\w.]+$/.test(raw)) {
      const [intro, ...rest] = dashes.length > 3 ? dashes : raw.split(/ -(?=[\w.]+$)/);
      if (intro.trim()) out.blocks.push({ kind: 'p', text: intro.trim() });
      out.blocks.push({ kind: 'list', items: rest.map((t) => ({ text: t.trim(), level: 0 })) });
      return;
    }
    const all = facts(sentences(raw));
    // Two or more sentences that each open with a quoted value describe those values.
    const starts = all.filter((s) => /^["'`][\w./*-]+["'`]( -)? /.test(s)).length;
    if (starts > 1) {
      const first = all.findIndex((s) => /^["'`][\w./*-]+["'`]( -)? /.test(s));
      const items: Item[] = [];
      for (const s of all.slice(first)) {
        if (/^["'`][\w./*-]+["'`]( -)? /.test(s)) items.push(item(s));
        else items[items.length - 1].text += ` ${s}`;
      }
      flow(all.slice(0, first));
      out.blocks.push({ kind: 'list', items });
      return;
    }
    flow(all);
  }
  /** Long paragraphs get a break every few sentences. */
  function flow(list: string[]) {
    if (!out.lead && !out.blocks.length && list.length) out.lead = list.shift()!;
    let now = '';
    for (const s of list) {
      if (now && now.length + s.length > 260) {
        out.blocks.push({ kind: 'p', text: now });
        now = '';
      }
      now += (now ? ' ' : '') + s;
    }
    if (now) out.blocks.push({ kind: 'p', text: now });
  }

  let para: string[] = [];
  let code: string[] = [];
  let open = false; // the last block is a list that this line may continue
  const last = () => out.blocks[out.blocks.length - 1];
  const flush = () => {
    if (para.length) paragraph(para.join(' '));
    para = [];
    if (code.length) out.blocks.push({ kind: 'code', text: code.join('\n').replace(/\s+$/, '') });
    code = [];
  };
  for (const line of text.split('\n')) {
    if (!line.trim()) {
      if (code.length) code.push('');
      else flush();
      open = open && last()?.kind === 'list';
      continue;
    }
    const mark = /^(\s*)(?:[-*]|(\d+\.|\(\d+\)|[a-z]\)))\s+(.*)$/.exec(line);
    const indent = line.length - line.trimStart().length;
    if (mark && !code.length) {
      flush();
      const next = item(mark[3], indent > 2 ? 1 : 0, mark[2]);
      const l = last();
      if (open && l?.kind === 'list') l.items.push(next);
      else out.blocks.push({ kind: 'list', items: [next] });
      open = true;
    } else if (open && indent > 0 && !line.startsWith('\t')) {
      const l = last();
      if (l?.kind === 'list') l.items[l.items.length - 1].text += ` ${line.trim()}`;
    } else if (/^(\t| {4})/.test(line) || (code.length && !!code[code.length - 1])) {
      if (!code.length) flush();
      code.push(line.replace(/^\t/, ''));
      open = false;
    } else {
      if (code.length) flush();
      // "Never: the webhook will…" on a line of its own is an entry in a list of values.
      if (!para.length && /^[A-Z]\w+: \S/.test(line) && !/^(Note|NOTE|Example|Examples|Warning|WARNING|Deprecated|Requires|Default|Important):/.test(line)) {
        const l = last();
        if (l?.kind === 'list' && l.items[0].term) l.items.push(item(line.trim()));
        else out.blocks.push({ kind: 'list', items: [item(line.trim())] });
      } else para.push(line.trim());
      open = false;
    }
  }
  flush();
  return out;
}

export type Span = { kind: 'text' | 'code' | 'link'; text: string; href?: string };
/** Inline formatting: links, `code`, quoted values and field names. */
export function spans(text: string): Span[] {
  const out: Span[] = [];
  const re = new RegExp(String.raw`\[([^\]]+)\]\((${URL_})\)|(${URL_})|\x60([^\x60]+)\x60|"([\w./*:=-]+)"|(?<![\w/.-])((?:[a-z]+[A-Z]\w*|[a-z]\w*(?:\[[\w*]*\])?\.(?!g\.|e\.)[a-z]\w*)(?:\[[\w*]*\])?(?:\.\w+(?:\[[\w*]*\])?)*)(?![\w/-])`, 'g');
  let at = 0;
  for (const m of text.matchAll(re)) {
    if (m.index > at) out.push({ kind: 'text', text: text.slice(at, m.index) });
    if (m[2] || m[3]) out.push({ kind: 'link', text: m[1] ?? m[3].replace(/^https?:\/\/(www\.)?/, ''), href: m[2] ?? m[3] });
    else out.push({ kind: 'code', text: m[4] ?? m[5] ?? m[6] });
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push({ kind: 'text', text: text.slice(at) });
  return out;
}
