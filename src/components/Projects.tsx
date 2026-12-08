import { useEffect, useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { SectionHeader } from './SectionHeader';

import { GH, HIGHLIGHTED, projects, sortedProjects, STATUS_LABEL, type Project, type Status } from '../data/projects';

if (import.meta.env.DEV) {
  for (const slug of HIGHLIGHTED) {
    if (!projects.some((p) => p.slug === slug)) console.warn(`[projects] HIGHLIGHTED has unknown slug "${slug}"`);
  }
}

export const projectAnchor = (slug: string) => `proj-${slug}`;

const REVEAL_EVENT = 'projects:reveal';

/** Scroll to a project card (clearing any filter that hides it) and flash it. */
export function revealProject(anchorId: string) {
  window.dispatchEvent(new CustomEvent(REVEAL_EVENT));
  // Let the filter reset render before looking the card up.
  requestAnimationFrame(() => {
    const el = document.getElementById(anchorId);
    if (!el) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
    el.classList.remove('flash');
    void el.offsetWidth; // restart the animation
    el.classList.add('flash');
  });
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

type Filter = 'all' | Status;
const FILTERS: Filter[] = ['all', 'live', 'wip', 'archived'];

export function Projects() {
  const [filter, setFilter] = useState<Filter>('all');
  useEffect(() => {
    const reset = () => setFilter('all');
    window.addEventListener(REVEAL_EVENT, reset);
    return () => window.removeEventListener(REVEAL_EVENT, reset);
  }, []);
  const count = (f: Filter) => (f === 'all' ? projects.length : projects.filter((p) => p.status === f).length);
  const visible = filter === 'all' ? sortedProjects : sortedProjects.filter((p) => p.status === filter);

  return (
    <section className="kit-projects">
      <SectionHeader number={4} label="Projects" id="projects" />
      <div className="proj-filters" role="toolbar" aria-label="Filter projects by status">
        <span className="proj-filters-prompt">$ ls ~/projects --status=</span>
        {FILTERS.map((f) => (
          <button
            key={f}
            type="button"
            className={`proj-filter${filter === f ? ' active' : ''}`}
            aria-pressed={filter === f}
            onClick={() => setFilter(f)}
          >
            {f}<span className="n">{count(f)}</span>
          </button>
        ))}
        <a href={GH} target="_blank" rel="noopener noreferrer" className="proj-filters-gh">
          All repos on GitHub <ArrowUpRight size={14} strokeWidth={1.5} />
        </a>
      </div>
      <div className="proj-grid">
        {visible.map((p) => (
          <ProjectCard key={p.slug} {...p} />
        ))}
      </div>
    </section>
  );
}
