/**
 * Generates the GitHub profile README (shad0wcrawl3r/shad0wcrawl3r) from the
 * same data the site renders, so the two never drift apart.
 *
 *   bun run readme                  # print to stdout
 *   bun run readme -- out/README.md # write to a file
 *
 * Reads DEVTO_API_KEY from the environment if set; without it, the public
 * dev.to feed is used. If dev.to can't be reached the Writing section is
 * left out rather than failing the run.
 *
 * The output carries no timestamp, so a rerun with unchanged data produces an
 * identical file and the sync workflow has nothing to commit.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { fetchPosts, type DevtoPost } from '../plugins/devto';
import { profile, skills } from '../src/data/profile';
import { roles } from '../src/data/experience';
import { sortedProjects, STATUS_LABEL, type Project } from '../src/data/projects';

const DEVTO_USER = 'shad0wcrawl3r';
const POST_LIMIT = 5;

const dateFmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: '2-digit', year: 'numeric', timeZone: 'UTC' });

/** Escape characters that would break a GFM table cell. */
const cell = (s: string) => s.replace(/\|/g, '\\|').replace(/\n/g, ' ');
const link = (text: string, href?: string) => (href ? `[${text}](${href})` : text);
const code = (items: string[]) => items.map((i) => `\`${i}\``).join(' ');
const siteAnchor = (hash: string) => `${profile.site}/${hash}`;

function header(): string {
  return [
    `# ${profile.name}`,
    '',
    profile.summary,
    '',
    `${profile.meta} · ${link(profile.site.replace(/^https?:\/\//, ''), profile.site)}`,
    '',
    '```console',
    '$ whoami',
    `${profile.handle} — ${profile.whoami}`,
    '$ glow tagline.md',
    'I build',
    ...profile.taglines.map((t) => `- ${t}`),
    '```',
  ].join('\n');
}

function about(): string {
  const status = profile.facts.find((f) => f.k === 'Status')?.v;
  return ['## About', '', ...profile.about.flatMap((p) => [p, '']), status ? `**${status}**` : '']
    .join('\n')
    .trimEnd();
}

function skillsSection(): string {
  return [
    '## Skills',
    '',
    '| Area | Tools |',
    '| --- | --- |',
    ...skills.map((g) => `| ${cell(g.label)} | ${cell(g.items.join(' · '))} |`),
  ].join('\n');
}

function experience(): string {
  const out = ['## Experience'];
  for (const r of roles) {
    out.push('', `### ${r.title}`, '', `${r.company} · ${r.period}`, '');
    out.push(...r.bullets.map((b) => `- ${b}`));
    if (r.projects?.length) {
      const names = r.projects.map((p) => link(p.name, p.href ? siteAnchor(p.href) : undefined));
      out.push('', `Projects: ${names.join(', ')}`);
    }
  }
  return out.join('\n');
}

function projectLinks(p: Project): string {
  const parts: string[] = [];
  if (p.homepage) parts.push(link('Site', p.homepage));
  if (p.url) parts.push(link('Source', p.url));
  if (!p.url) parts.push('Private');
  return parts.join(' · ');
}

function projectsSection(): string {
  const featured = sortedProjects.filter((p) => p.featured);
  const rest = sortedProjects.filter((p) => !p.featured);
  const out = ['## Projects'];

  for (const p of featured) {
    out.push(
      '',
      `### ${link(p.slug, p.homepage ?? p.url)}`,
      '',
      p.meta ? `*${p.meta}*`.replace(/^\*(.*)\*$/, '$1') : '',
      '',
      p.description,
      '',
      code(p.stack),
      '',
      `${STATUS_LABEL[p.status]} · ${p.license ?? 'Internal'} · ${projectLinks(p)}`,
    );
  }

  out.push(
    '',
    '### More',
    '',
    '| Project | What it is | Status |',
    '| --- | --- | --- |',
    ...rest.map((p) => `| ${link(p.slug, p.homepage ?? p.url)} | ${cell(p.meta ?? p.description)} | ${STATUS_LABEL[p.status]} |`),
  );
  return out.join('\n').replace(/\n{3,}/g, '\n\n');
}

function writing(posts: DevtoPost[]): string | null {
  if (posts.length === 0) return null;
  const rows = posts.slice(0, POST_LIMIT).map((p) => {
    const bits = [p.publishedAt ? dateFmt.format(new Date(p.publishedAt)) : null, p.readingMinutes > 0 ? `${p.readingMinutes} min read` : null]
      .filter(Boolean)
      .join(' · ');
    return `- ${link(p.title, p.url)}${bits ? ` · ${bits}` : ''}`;
  });
  return ['## Writing', '', ...rows, '', link('All posts on dev.to', profile.devto)].join('\n');
}

function contact(): string {
  const label: Record<string, string> = { github: 'GitHub', linkedin: 'LinkedIn', email: 'Email' };
  return ['## Contact', '', ...profile.contacts.map((c) => `- ${label[c.k] ?? c.k}: ${link(c.label, c.href)}`)].join('\n');
}

async function loadPosts(): Promise<DevtoPost[]> {
  const key = process.env.DEVTO_API_KEY?.trim() || undefined;
  try {
    return await fetchPosts(DEVTO_USER, key, 30);
  } catch (err) {
    if (key) {
      try {
        return await fetchPosts(DEVTO_USER, undefined, 30);
      } catch {
        /* fall through */
      }
    }
    console.warn(`[readme] dev.to unreachable (${(err as Error).message}); leaving out Writing`);
    return [];
  }
}

const posts = await loadPosts();
const sections = [header(), about(), skillsSection(), experience(), projectsSection(), writing(posts), contact()].filter(
  (s): s is string => Boolean(s),
);
const readme =
  sections.join('\n\n') +
  `\n\n---\n\n<sub>Generated from [shad0wcrawl3r/portfolio](https://github.com/shad0wcrawl3r/portfolio). Full version at ${link(
    profile.site.replace(/^https?:\/\//, ''),
    profile.site,
  )}</sub>\n`;

const out = process.argv[2];
if (out) {
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, readme);
  console.warn(`[readme] wrote ${out}`);
} else {
  process.stdout.write(readme);
}
