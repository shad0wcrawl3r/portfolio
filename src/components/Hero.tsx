import { ArrowRight } from 'lucide-react';

const TAGLINES = [
  'secure, observable, scalable systems',
  'detection pipelines that don’t lie',
  'infrastructure you can sleep through',
  'tools for engineers who read logs',
];

function go(id: string) {
  const el = document.getElementById(id);
  if (el) window.scrollTo({ top: el.offsetTop - 64, behavior: 'smooth' });
}

export function Hero() {
  return (
    <section className="kit-hero" id="top">
      <div className="hero-text">
        <p className="hero-meta">Kathmandu, Nepal · remote · 5+ years</p>
        <h1 className="hero-name">Ashwin Belbase</h1>
        <p className="hero-sub">
          Cybersecurity engineer and R&amp;D lead, working across SIEM engineering, DevOps and
          logging pipelines
        </p>
        <div className="hero-actions">
          <a
            href="#projects"
            className="btn-primary"
            onClick={(e) => {
              e.preventDefault();
              go('projects');
            }}
          >
            See projects
            <ArrowRight size={16} strokeWidth={1.5} />
          </a>
          <a
            href="#contact"
            className="btn-text"
            onClick={(e) => {
              e.preventDefault();
              go('contact');
            }}
          >
            Get in touch
          </a>
        </div>
      </div>

      <div className="hero-terminal terminal" aria-label="Terminal: whoami">
        <div className="term-head">
          <span className="term-dots" aria-hidden><i /><i /><i /></span>
          <span>~/ashwin — zsh</span>
        </div>
        <div className="term-body">
          <div><span className="p">$</span><span className="cmd">whoami</span></div>
          <div className="out">ashwin.belbase — cybersecurity engineer · SIEM · DevOps · R&amp;D lead</div>
          <div className="gap" />
          <div><span className="p">$</span><span className="cmd">glow tagline.md</span></div>
          <div className="md-h">I build</div>
          {TAGLINES.map((t) => (
            <div className="md-li" key={t}>{t}</div>
          ))}
          <div className="gap" />
          <div><span className="p">$</span><span className="cur" aria-hidden /></div>
        </div>
      </div>
    </section>
  );
}
