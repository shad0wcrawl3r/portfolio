/** Project list shared by the site and the GitHub profile README generator. */

export type Status = 'live' | 'wip' | 'archived' | 'unknown';

export type Project = {
  slug: string;
  description: string;
  stack: string[];
  status: Status;
  meta?: string;
  /** Set from HIGHLIGHTED below; don't set by hand. */
  featured?: boolean;
  vcs?: string;
  license?: string;
  /** Source repository (or commit). Omit for private/internal work. */
  url?: string;
  /** Live site, docs or download page. */
  homepage?: string;
};

export const GH = 'https://github.com/shad0wcrawl3r';

/**
 * Highlighted projects: shown first, full-width, marked FEATURED, in this order.
 * Add or remove slugs here; nothing else needs to change.
 */
export const HIGHLIGHTED: string[] = ['whisper', 'relay', 'legix'];

// ─── recent / public ───────────────────────────────────────────────

const whisper: Project = {
  slug: 'whisper',
  description:
    'Record, transcribe and translate speech entirely in the browser. whisper.cpp compiled to WebAssembly, running on the GPU through ggml\'s WebGPU backend where the browser supports it and on CPU threads elsewhere. Recordings and models stay on your machine; tiny.en through large-v3, with Nepali to English translation.',
  stack: ['whisper.cpp', 'webassembly', 'webgpu', 'emscripten', 'react', 'typescript'],
  status: 'live',
  meta: 'Speech to text on your own GPU, no server',
  vcs: 'github',
  url: `${GH}/portfolio/tree/main/src/whisper`,
  homepage: 'https://shadowcrawler.dev/whisper/',
};

const relay: Project = {
  slug: 'relay',
  description:
    'A desktop workbench for building in public: plan work on a Plane kanban, write the post in a markdown editor, send it to Dev.to as a draft, and promote it through Buffer, with a terminal built in. Go + Wails v3 backend, React/TypeScript frontend, runs on macOS, Windows and Linux.',
  stack: ['go', 'wails', 'react', 'typescript', 'plane', 'dev.to'],
  status: 'live',
  meta: 'Plan → write → publish → promote, in one app',
  vcs: 'github',
  license: 'BSD-3-Clause',
  url: `${GH}/relay`,
  homepage: 'https://relay.shadowcrawler.dev',
};

const legix: Project = {
  slug: 'legix',
  description:
    'A custom Bazzite bootc image for the Lenovo Legion Go: stock Gaming Mode, with a niri + Noctalia desktop in place of GNOME. Rebuilt daily on top of upstream, cosign-signed, and verified on every update. The build refuses to publish an image without a verified lock-screen keyboard.',
  stack: ['bootc', 'bazzite', 'fedora', 'niri', 'cosign', 'github-actions'],
  status: 'live',
  meta: 'Signed, daily-rebuilt OS image for a handheld',
  vcs: 'github',
  license: 'Apache-2.0',
  url: `${GH}/legix`,
  homepage: 'https://legix.shadowcrawler.dev',
};

const noctaliaOsk: Project = {
  slug: 'noctalia-osk',
  description:
    'Fedora’s Noctalia package rebuilt with the lock-screen on-screen keyboard from an upstream PR, for Legix. A daily workflow tracks Fedora’s version, rebuilds when needed, and ships immutable releases with SHA256SUMS and GitHub build-provenance attestations.',
  stack: ['rpm', 'fedora', 'github-actions', 'supply-chain'],
  status: 'live',
  meta: 'Patched RPMs with build provenance',
  vcs: 'github',
  license: 'MIT',
  url: `${GH}/noctalia-osk`,
};

const isolate: Project = {
  slug: 'isolate',
  description:
    'A Firefox extension that opens pages in their own throwaway container: no cookies, logins or site storage shared with other tabs. Containers are wiped and deleted when their last tab closes, and Google One Tap is blocked inside them.',
  stack: ['javascript', 'firefox', 'webextensions', 'privacy'],
  status: 'live',
  meta: 'One disposable container per tab',
  vcs: 'github',
  license: 'MIT',
  url: `${GH}/isolate`,
};

const ginit: Project = {
  slug: 'ginit',
  description:
    'Interactive TUI that scaffolds new Go projects, think create-vite for Go. Templates for cli/web/tui and a searchable picker over 2600+ awesome-go packages, refreshed daily by CI.',
  stack: ['go', 'tui', 'cli'],
  status: 'live',
  meta: 'create-vite, but for Go',
  vcs: 'github',
  license: 'no license',
  url: `${GH}/ginit`,
};

const sentinel: Project = {
  slug: 'sentinel',
  description:
    'A distributed node and container monitor: a lean Go agent collects host metrics and loads collector plugins, and a TUI controller (sentinelctl) aggregates and visualizes them over gRPC.',
  stack: ['go', 'grpc', 'tui', 'docker', 'monitoring'],
  status: 'wip',
  meta: 'Agent + TUI controller, plugin collectors',
  vcs: 'github',
  license: 'no license',
  url: `${GH}/sentinel`,
};

const highvis: Project = {
  slug: 'highvis',
  description: 'My own observability layer for Kubernetes.',
  stack: ['typescript', 'kubernetes', 'observability'],
  status: 'wip',
  meta: 'Kubernetes observability',
  vcs: 'github',
  license: 'MIT',
  url: `${GH}/highvis`,
};

// ─── earlier work ──────────────────────────────────────────────────

const intuition: Project = {
  slug: 'intuition',
  description:
    'A custom Linux distribution tailored for network monitoring, built on a Debian-based or LFS foundation. It integrates LibreNMS for monitoring and features a custom frontend for asset management and data visualization.',
  stack: ['linux', 'debian', 'lfs', 'librenms', 'frontend'],
  status: 'archived',
  meta: 'Custom network monitoring OS with integrated dashboard',
  vcs: 'github',
  license: 'MIT',
  url: `${GH}/Intuition`,
};

const healthAlert: Project = {
  slug: 'health-alert',
  description:
    'A Python-based monitoring script for Linux systems that logs CPU, memory, and storage metrics across remote hosts. Its modular design evolved into a lightweight monitoring system for managing infrastructure health.',
  stack: ['python', 'linux', 'monitoring'],
  status: 'archived',
  meta: 'Lightweight monitoring and logging tool, replaced by rusty-health-alert',
};

const pyvas: Project = {
  slug: 'pyvas',
  description:
    'An orchestration library for automating OpenVAS workflows, including inventory refresh, vulnerability scans, and report generation, with seamless integration into the ELK stack.',
  stack: ['python', 'openvas', 'elk', 'automation'],
  status: 'archived',
  meta: 'OpenVAS automation and ELK integration',
};

const fetcher: Project = {
  slug: 'fetcher',
  description:
    'A lightweight ingestion module for importing metrics from PRTG Network Monitoring into the Elastic Stack, enabling centralized observability.',
  stack: ['python', 'prtg', 'elk', 'monitoring'],
  status: 'live',
  meta: 'PRTG to ELK data ingestion tool',
};

const rustyHealthAlert: Project = {
  slug: 'rusty-health-alert',
  description:
    'A Rust-based rewrite of Health Alert focused on performance and reliability, delivering faster execution and improved stability in production environments.',
  stack: ['rust', 'linux', 'monitoring'],
  status: 'live',
  meta: 'High-performance Rust rewrite of monitoring tool',
};

const artifactKeeper: Project = {
  slug: 'artifact-keeper',
  description:
    'A custom artifact management service built on Python’s HTTP server, supporting uploads, deletions, authentication, and automated cleanup for CI/CD pipelines.',
  stack: ['python', 'http', 'ci-cd'],
  status: 'live',
  meta: 'CI/CD artifact storage and management service',
};

const supervisorNotifier: Project = {
  slug: 'supervisor-notifier',
  description:
    'A Python-based notifier that integrates with Supervisor event listeners to send alerts on application events such as frequent restarts.',
  stack: ['python', 'supervisor', 'monitoring'],
  status: 'live',
  meta: 'Supervisor event alerting tool',
};

const dailyChallenger: Project = {
  slug: 'daily-challenger',
  description:
    'A Rust daemon that posts daily challenges to Discord via webhooks, featuring a CLI for managing entries and a JSON-based configuration system.',
  stack: ['rust', 'discord', 'cli'],
  status: 'unknown',
  meta: 'Automated daily challenge poster',
};

const configurator: Project = {
  slug: 'configurator',
  description:
    'A Go-based service manager for K0s Kubernetes clusters that automates deployment, health monitoring, and maintenance tasks like cleanup and log rotation.',
  stack: ['go', 'kubernetes', 'k0s', 'devops'],
  status: 'wip',
  meta: 'K0s cluster service orchestration tool',
};

const nixosHardware: Project = {
  slug: 'nixos-hardware',
  description: 'Not really a project, just my very first contribution to open source.',
  stack: ['nixos', 'hardware'],
  status: 'live',
  meta: 'NixOS hardware configuration',
  vcs: 'git',
  license: 'CC0-1.0',
  url: 'https://github.com/NixOS/nixos-hardware/commit/27cca741bf6c532ea9ba394be806b04cbcbaefa1',
};

export const projects: Project[] = [
  whisper, relay, legix, noctaliaOsk, isolate, ginit, sentinel, highvis, configurator,
  nixosHardware, intuition, rustyHealthAlert, healthAlert, pyvas, fetcher,
  artifactKeeper, supervisorNotifier, dailyChallenger,
];

export const STATUS_ORDER: Record<Status, number> = { live: 0, wip: 1, unknown: 2, archived: 3 };

const rank = (p: Project) => {
  const i = HIGHLIGHTED.indexOf(p.slug);
  return i === -1 ? Infinity : i;
};

// Highlighted first (in list order), then live → wip → unknown → archived; stable within each group.
export const sortedProjects = projects
  .map((p) => ({ ...p, featured: HIGHLIGHTED.includes(p.slug) }))
  .sort((a, b) => {
    const ra = rank(a), rb = rank(b);
    if (ra !== rb) return ra === Infinity ? 1 : rb === Infinity ? -1 : ra - rb;
    return STATUS_ORDER[a.status] - STATUS_ORDER[b.status];
  });

export const STATUS_LABEL: Record<Status, string> = {
  live: 'Live',
  wip: 'In progress',
  archived: 'Archived',
  unknown: 'Unknown',
};
