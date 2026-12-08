import type { MouseEvent } from 'react';
import { SectionHeader } from './SectionHeader';
import { revealProject } from './Projects';

import { roles } from '../data/experience';

// In-page links: scroll to the project card and flash it so it's easy to spot.
function jumpTo(e: MouseEvent, href: string) {
  if (!href.startsWith('#')) return;
  e.preventDefault();
  revealProject(href.slice(1));
  history.replaceState(null, '', href);
}

export function Experience() {
  return (
    <section className="kit-experience">
      <SectionHeader number={3} label="Experience" hint="2019 — present" id="experience" />
      <div className="xp-list">
        {roles.map((r, idx) => (
          <div className="xp-row" key={r.title}>
            <div className="xp-left">
              <div className="xp-idx">{String(idx + 1).padStart(2, '0')}</div>
              <div className="xp-range">{r.period}</div>
              <div className="xp-company">{r.company}</div>
            </div>
            <div className="xp-body">
              <div className="xp-head">
                <h3 className="xp-title">{r.title}</h3>
                <span className="xp-org">{r.org}</span>
              </div>
              <ul className="xp-bullets">
                {r.bullets.map((b) => <li key={b}>{b}</li>)}
              </ul>
              {r.projects && (
                <div className="xp-projects">
                  <span className="xp-projects-label">Projects</span>
                  {r.projects.map((p) =>
                    p.href ? (
                      <a key={p.name} href={p.href} className="xp-project" onClick={(e) => jumpTo(e, p.href!)}>
                        {p.name}
                      </a>
                    ) : (
                      <span key={p.name} className="xp-project">{p.name}</span>
                    ),
                  )}
                </div>
              )}

            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
