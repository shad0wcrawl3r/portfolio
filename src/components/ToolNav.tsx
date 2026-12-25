import { ArrowLeft } from 'lucide-react';

/** Top bar for the standalone pages: brand on the left, one way back on the right. */
export function ToolNav({ backTo, backLabel }: { backTo: string; backLabel: string }) {
  return (
    <nav className="kit-nav">
      <a className="brand" href="/">
        <span className="mark" aria-hidden>~</span>
        <span className="name">ashwin.belbase</span>
      </a>
      <div className="status">
        <a className="nav-back" href={backTo}>
          <ArrowLeft size={14} strokeWidth={1.5} aria-hidden />
          {backLabel}
        </a>
      </div>
    </nav>
  );
}
