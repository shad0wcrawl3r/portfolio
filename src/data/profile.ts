/** Profile content shared by the site and the GitHub profile README generator. */

export const profile = {
  name: 'Ashwin Belbase',
  handle: 'ashwin.belbase',
  site: 'https://shadowcrawler.dev',
  location: 'Kathmandu, Nepal',
  meta: 'Kathmandu, Nepal · remote · 5+ years',
  summary: 'Cybersecurity engineer and R&D lead, working across SIEM engineering, DevOps and logging pipelines',
  whoami: 'cybersecurity engineer · SIEM · DevOps · R&D lead',
  taglines: [
    'secure, observable, scalable systems',
    'detection pipelines that don’t lie',
    'infrastructure you can sleep through',
    'tools for engineers who read logs',
  ],
  about: [
    'Cybersecurity graduate with 5+ years of experience in SIEM engineering, DevOps, and R&D leadership. Focused on building secure, resilient infrastructure with strong observability.',
    'Hands-on with distributed systems, logging pipelines, CI/CD, and infrastructure-as-code—and I build weird stuff for fun.',
  ],
  facts: [
    { k: 'Homebase', v: 'Kathmandu, Nepal' },
    { k: 'Status', v: 'Open to opportunities' },
    { k: 'Focus', v: 'Infra · R&D' },
    { k: 'PGP', v: 'TBD — trust me, I’ll overengineer it' },
  ],
  contacts: [
    { k: 'github', label: 'github.com/shad0wcrawl3r', href: 'https://github.com/shad0wcrawl3r' },
    { k: 'linkedin', label: 'linkedin.com/in/ashwinbelbase', href: 'https://linkedin.com/in/ashwinbelbase' },
    { k: 'email', label: 'ashwin@shadowcrawler.dev', href: 'mailto:ashwin@shadowcrawler.dev' },
  ],
  devto: 'https://dev.to/shad0wcrawl3r',
};

export type SkillGroup = { label: string; items: string[] };

export const skills: SkillGroup[] = [
  { label: 'Security', items: ['SIEM', 'SOAR', 'Wazuh', 'Suricata', 'Detection Engineering'] },
  { label: 'DevOps', items: ['Kubernetes', 'Terraform', 'Kafka', 'CI/CD', 'NGINX'] },
  { label: 'Systems', items: ['Linux', 'Networking', 'QEMU', 'Firecracker'] },
  { label: 'Tools & Langs', items: ['Go', 'Bash', 'Python'] },
];
