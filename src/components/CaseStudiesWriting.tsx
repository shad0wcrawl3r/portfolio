import { ArrowUpRight } from 'lucide-react';
import { posts, source, fetchedAt, profileUrl } from 'virtual:devto-posts';
import { SectionHeader } from './SectionHeader';

type Study = {
  num: string;
  title: string;
  meta: string;
  url: string;
};

const studies: Study[] = [
  // { num: '01', title: 'SIEM pipeline design and scaling', meta: 'Kafka · ClickHouse · ~200k EPS' },
  // { num: '02', title: 'Kubernetes-based security architecture', meta: 'Wazuh · Helm · multi-tenant' },
  // { num: '03', title: 'SOAR automation workflows', meta: 'soar-bun-v3 · playbook runtime' },
];

/** The section stays hidden until there is at least one study. */
export const hasCaseStudies = studies.length > 0;

export function CaseStudies() {
  if (!hasCaseStudies) return null;
  return (
    <section className="kit-cases">
      <SectionHeader number={5} label="Case studies" id="case-studies" />

      <ul className="case-list">
        {studies.map((s) => (
          <li key={s.num}>
            <a href={s.url} className="case-row">
              <span className="case-num">{s.num}</span>
              <span className="case-title">{s.title}</span>
              <span className="case-meta">{s.meta}</span>
            </a>
          </li>
        ))}

        {/* Placeholder */}
        {studies.length === 0 && (
          <li>
            <div className="case-row case-empty">
              <span className="case-num">--</span>
              <span className="case-title">
                Case studies coming soon
                <br />
                (narrator: still gathering material…)
              </span>
              <span className="case-meta">in progress</span>
              <span className="case-arr">→</span>
            </div>
          </li>
        )}
      </ul>
    </section>
  );
}

// export function CaseStudies() {
//   return (
//     <section className="kit-cases">
//       <SectionHeader number={5} label="Case studies" id="case-studies" />
//       <ul className="case-list">
//         {studies.map((s) => (
//           <li key={s.num}>
//             <a href={s.url} className="case-row">
//               <span className="case-num">{s.num}</span>
//               <span className="case-title">{s.title}</span>
//               <span className="case-meta">{s.meta}</span>
//               <span className="case-arr">→</span>
//             </a>
//           </li>
//         ))}
//       </ul>
//     </section>
//   );
// }

/** Shown first and marked "Pinned"; the rest stay newest first. Matched by URL. */
const PINNED = 'https://dev.to/shad0wcrawl3r/setting-up-a-homelab-part-1-proxmox-and-letsencrypt-3jn8';
const orderedPosts = [...posts].sort((a, b) => Number(b.url === PINNED) - Number(a.url === PINNED));

const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });

const dateFmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: '2-digit', year: 'numeric' });

export function Writing() {
  return (
    <section className="kit-writing">
      <SectionHeader number={hasCaseStudies ? 6 : 5} label="Writing" hint={`dev.to · ${posts.length} post${posts.length === 1 ? '' : 's'}`} id="writing" />

      <ul className="write-list">
        {orderedPosts.map((p) => (
          <li key={p.url}>
            <a href={p.url} className="write-row" target="_blank" rel="noopener noreferrer">
              <span className="write-date">{p.publishedAt ? dateFmt.format(new Date(p.publishedAt)) : '—'}</span>
              <span className="write-main">
                <span className="write-title">{p.title}</span>
                {p.description && <span className="write-desc">{p.description}</span>}
                <span className="write-stats">
                  {p.readingMinutes > 0 && <span>{p.readingMinutes} min read</span>}
                  {p.views != null && p.views > 0 && <span title={`${p.views.toLocaleString()} views`}>{compact.format(p.views)} views</span>}
                  {p.reactions > 0 && <span>{p.reactions} reaction{p.reactions === 1 ? '' : 's'}</span>}
                  {p.comments > 0 && <span>{p.comments} comment{p.comments === 1 ? '' : 's'}</span>}
                </span>
              </span>
              <span className="write-tag">{p.url === PINNED ? 'Pinned' : p.tags[0] ? `#${p.tags[0]}` : ''}</span>
            </a>
          </li>
        ))}

        {posts.length === 0 && (
          <li>
            <div className="write-row case-empty">
              <span className="write-date">--</span>
              <span className="write-title">Nothing published yet. Procrastination: 1, me: 0.</span>
            </div>
          </li>
        )}
      </ul>

      <div className="write-footer">
        <a href={profileUrl} target="_blank" rel="noopener noreferrer" className="write-all">
          All posts on dev.to <ArrowUpRight size={14} strokeWidth={1.5} />
        </a>
        <span className="write-sync" title={fetchedAt}>
          {source === 'fallback' ? 'Cached copy, dev.to was unreachable at build' : `Synced ${dateFmt.format(new Date(fetchedAt))}`}
        </span>
      </div>
    </section>
  );
}
