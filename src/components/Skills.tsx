import { ShieldCheck, Server, Cpu, Code2, type LucideIcon } from 'lucide-react';
import { SectionHeader } from './SectionHeader';

import { skills } from '../data/profile';

const ICONS: Record<string, LucideIcon> = {
  Security: ShieldCheck,
  DevOps: Server,
  Systems: Cpu,
  'Tools & Langs': Code2,
};

export function Skills() {
  return (
    <section className="kit-skills">
      <SectionHeader number={2} label="Skills" id="skills" />
      <div className="skills-grid">
        {skills.map(({ label, items }) => {
          const Icon = ICONS[label] ?? Code2;
          return (
          <div className="skill-col" key={label}>
            <div className="skill-head">
              <span className="ic"><Icon size={16} strokeWidth={1.5} /></span>
              <h3 className="skill-label">{label}</h3>
            </div>
            <div className="skill-tags">
              {items.map((it) => (
                <span className="chip" key={it}>{it}</span>
              ))}
            </div>
          </div>
          );
        })}
      </div>
    </section>
  );
}
