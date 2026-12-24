import { ArrowUpRight } from 'lucide-react';
import { SectionHeader } from './SectionHeader';

import { CARDS, GH, HIGHLIGHTED, projects, sortedProjects, STATUS_LABEL, type Project } from '../data/projects';

if (import.meta.env.DEV) {
  for (const slug of [...HIGHLIGHTED, ...CARDS]) {
    if (!projects.some((p) => p.slug === slug)) console.warn(`[projects] HIGHLIGHTED or CARDS has unknown slug "${slug}"`);
  }
}

export const projectAnchor = (slug: string) => `proj-${slug}`;

/** Scroll to a project card or row and flash it. */
export function revealProject(anchorId: string) {
  const el = document.getElementById(anchorId);
  if (!el) return;
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
  el.classList.remove('flash');
  void el.offsetWidth; // restart the animation
  el.classList.add('flash');
}

function ProjectCard({
  slug,
  description,
  stack,
  status,
  featured,
  meta,
  url,
  homepage,
  vcs = 'git',
  license = 'Internal',
}: Project) {
  const primary = homepage ?? url;

  return (
    <article id={projectAnchor(slug)} className={`proj-card${featured ? ' featured' : ''}${primary ? ' linked' : ''}`}>
      <div className="proj-head">
        <h3 className="proj-slug">
          {primary ? (
            <a href={primary} target="_blank" rel="noopener noreferrer" className="proj-stretch">
              {slug}
            </a>
          ) : (
            slug
          )}
        </h3>
        <span className="proj-links">
          {featured && <span className="proj-feat">Featured</span>}
          {homepage && (
            <a href={homepage} target="_blank" rel="noopener noreferrer" className="proj-link-inline">
              Site <ArrowUpRight size={14} strokeWidth={1.5} />
            </a>
          )}
          {url && (
            <a href={url} target="_blank" rel="noopener noreferrer" className="proj-link-inline">
              Source <ArrowUpRight size={14} strokeWidth={1.5} />
            </a>
          )}
          {!url && <span className="proj-private">Private</span>}
        </span>
      </div>
      {meta && <p className="proj-tagline">{meta}</p>}
      <p className="proj-desc">{description}</p>
      <div className="proj-tags">
        {stack.map((s) => <span className="chip" key={s}>{s}</span>)}
      </div>
      <div className="proj-meta">
        <span className={`proj-status ${status}`}>
          <span className="sd" aria-hidden />
          {STATUS_LABEL[status]}
        </span>
        <span className="proj-git">
          {vcs} · {license}
        </span>
      </div>
    </article>
  );
}

export function Github() {
  return (
    <section className="kit-github">
      <SectionHeader number={5} label="GitHub" id="github" />

      <div className="gh-card">
        <p className="gh-text">
          Explore more projects, commits, and experiments on my GitHub.
        </p>

        <a href={GH} target="_blank" rel="noopener noreferrer" className="gh-link">
          → github.com/shad0wcrawl3r
        </a>
      </div>
    </section>
  );
}

function ProjectRow({ slug, description, meta, stack, url, homepage }: Project) {
  const primary = homepage ?? url;
  const content = (
    <>
      <span className="proj-row-name">{slug}</span>
      <span className="proj-row-desc">{meta ?? description}</span>
      <span className="proj-row-tech">{stack[0]}</span>
      <span className="proj-row-link">
        {primary ? <>{homepage ? 'Site' : 'Source'} <ArrowUpRight size={14} strokeWidth={1.5} aria-hidden /></> : 'Private'}
      </span>
    </>
  );

  return (
    <li id={projectAnchor(slug)}>
      {primary ? (
        <a href={primary} target="_blank" rel="noopener noreferrer" className="proj-row">{content}</a>
      ) : (
        <div className="proj-row">{content}</div>
      )}
    </li>
  );
}

const cards = [
  ...sortedProjects.filter((p) => p.featured),
  ...CARDS.flatMap((slug) => sortedProjects.filter((p) => p.slug === slug && !p.featured)),
];
const rows = sortedProjects.filter((p) => !cards.includes(p));

export function Projects() {
  return (
    <section className="kit-projects">
      <SectionHeader number={2} label="Projects" id="projects" />
      <div className="proj-grid">
        {cards.map((p) => (
          <ProjectCard key={p.slug} {...p} />
        ))}
      </div>
      <div className="proj-more">
        <h3 className="proj-more-title">More projects</h3>
        <a href={GH} target="_blank" rel="noopener noreferrer" className="proj-more-gh">
          All repos on GitHub <ArrowUpRight size={14} strokeWidth={1.5} aria-hidden />
        </a>
      </div>
      <ul className="proj-rows">
        {rows.map((p) => (
          <ProjectRow key={p.slug} {...p} />
        ))}
      </ul>
    </section>
  );
}
