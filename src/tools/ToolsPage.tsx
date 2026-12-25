import { ArrowRight } from 'lucide-react';
import { ToolNav } from '../components/ToolNav';
import { tools } from '../data/tools';

export function ToolsPage() {
  return (
    <div className="page">
      <ToolNav backTo="/" backLabel="portfolio" />
      <header className="tool-head">
        <p className="hero-meta">~/tools</p>
        <h1 className="tool-title">Tools I wanted to have around</h1>
        <p className="hero-sub">Each one runs in your browser. What you type or record stays on your machine.</p>
      </header>
      <main className="terminal">
        <div className="term-head">
          <span className="term-dots" aria-hidden><i /><i /><i /></span>
          <span>~/tools — zsh</span>
        </div>
        <div className="term-body tl-cmd" aria-hidden>
          <span className="p">$</span><span className="cmd">ls</span>
        </div>
        <ul className="tl-list">
          {tools.map((t) => (
            <li key={t.slug}>
              <a className="tl-row" href={t.href}>
                <span className="tl-name">{t.slug}/</span>
                <span className="tl-desc">{t.description}</span>
                <span className="tl-tech">{t.tech}</span>
                <ArrowRight className="tl-go" size={16} strokeWidth={1.5} aria-hidden />
              </a>
            </li>
          ))}
        </ul>
      </main>
    </div>
  );
}
