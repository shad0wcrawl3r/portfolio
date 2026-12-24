import { ArrowRight } from 'lucide-react';
import { profile } from '../data/profile';

function go(id: string) {
  const el = document.getElementById(id);
  if (el) window.scrollTo({ top: el.offsetTop - 64, behavior: 'smooth' });
}

const ATTEMPTS = [
  { time: '02:14:07', user: 'admin' },
  { time: '02:14:09', user: 'oracle' },
  { time: '02:14:11', user: 'deploy' },
];

export function Hero() {
  return (
    <section className="kit-hero" id="top">
      <div className="hero-text">
        <p className="hero-meta">
          <span className="hero-status"><span className="dot" aria-hidden />{profile.status}</span>
          <span>{profile.meta}</span>
        </p>
        <h1 className="hero-name">{profile.name}</h1>
        <p className="hero-sub">{profile.summary}</p>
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

      {/* An example, not live data. 203.0.113.0/24 is reserved for documentation. */}
      <div className="hero-terminal terminal" role="group" aria-label="Example: a custom detector catching an SSH brute-force attempt">
        <div className="term-head">
          <span className="term-dots" aria-hidden><i /><i /><i /></span>
          <span>~/detections — zsh</span>
        </div>
        <div className="term-body term-steps">
          <div><span className="p">$</span><span className="cmd">./detect --follow auth.log --rule ssh_bruteforce</span></div>
          <div className="step">
            {ATTEMPTS.map(({ time, user }) => (
              <div className="out" key={time}><span className="term-time">{time}</span> sshd: failed login <b>{user}</b> from 203.0.113.42</div>
            ))}
          </div>
          <div className="step">
            <div className="term-label">correlate by source ip, 60s window</div>
            <div className="out"><b>3</b> failures · <b>3</b> usernames · <b>1</b> source · <b>4s</b></div>
          </div>
          <div className="step">
            <div className="term-alert">ALERT high · ssh brute force from 203.0.113.42</div>
            <div className="term-label">mitre T1110 · 3 events attached</div>
          </div>
        </div>
      </div>
    </section>
  );
}
