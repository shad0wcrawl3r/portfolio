import { useEffect, useState } from 'react';
import { ArrowUpRight, Menu, X } from 'lucide-react';

type NavItem = { id: string; label: string };

const items: NavItem[] = [
  { id: 'about', label: 'About' },
  { id: 'skills', label: 'Skills' },
  { id: 'experience', label: 'Experience' },
  { id: 'projects', label: 'Projects' },
  { id: 'writing', label: 'Writing' },
  { id: 'contact', label: 'Contact' },
];

type Props = {
  active: string;
  onNav: (id: string) => void;
};

const ktmTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kathmandu',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

function useKathmanduTime() {
  const [now, setNow] = useState(() => ktmTime.format(new Date()));
  useEffect(() => {
    const id = setInterval(() => setNow(ktmTime.format(new Date())), 15_000);
    return () => clearInterval(id);
  }, []);
  return now;
}

export function Nav({ active, onNav }: Props) {
  const time = useKathmanduTime();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <nav className="kit-nav">
      <a
        className="brand"
        href="#top"
        onClick={(e) => {
          e.preventDefault();
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
      >
        <span className="mark" aria-hidden>~</span>
        <span className="name">ashwin.belbase</span>
      </a>
      <div className={`links${open ? ' open' : ''}`} id="nav-links">
        {items.map((i) => (
          <a
            key={i.id}
            href={`#${i.id}`}
            className={active === i.id ? 'active' : ''}
            aria-current={active === i.id ? 'location' : undefined}
            onClick={(e) => {
              e.preventDefault();
              setOpen(false);
              onNav(i.id);
            }}
          >
            {i.label}
          </a>
        ))}
        <span className="sep" aria-hidden />
        <a href="/whisper/" className="tool" title="Record, transcribe and translate in your browser">
          Whisper
          <ArrowUpRight size={13} strokeWidth={1.5} aria-hidden />
        </a>
      </div>
      <div className="status">
        <span className="dot" aria-hidden />
        <span title="Local time in Kathmandu">
          {time} Kathmandu<span className="tz"> · UTC+5:45</span>
        </span>
      </div>
      <button
        type="button"
        className="menu-btn"
        aria-label={open ? 'Close menu' : 'Open menu'}
        aria-expanded={open}
        aria-controls="nav-links"
        onClick={() => setOpen((o) => !o)}
      >
        {open ? <X size={16} strokeWidth={1.5} /> : <Menu size={16} strokeWidth={1.5} />}
      </button>
    </nav>
  );
}
