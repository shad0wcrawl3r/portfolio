// Visitor statistics: PostHog (visits and events) and Cloudflare Web Analytics (page speed).
// Cookieless: nothing is stored in the browser. Events are sent by hand, never by automatic
// click capture, so diagrams, recordings and transcripts can't end up in one.
import type { PostHog } from 'posthog-js';

// Both are public by design: they can only send events, not read them.
const POSTHOG_TOKEN = 'phc_nGws9okW3wbnVv3M589PjiiVYbHy2F6mWorohcBVRDh9';
const POSTHOG_HOST = 'https://eu.i.posthog.com';
// Not a secret: Cloudflare puts this ID in the page source of every site it measures.
const CLOUDFLARE_SITE_ID = 'c63e62b9b262408d84f944be0223f53a';

type Props = Record<string, string | number | boolean | undefined>;

const enabled = location.hostname === 'shadowcrawler.dev';
let posthog: PostHog | null = null;
let queue: [string, Props?][] = []; // events from before PostHog has loaded
const sent = new Set<string>();

export function track(event: string, props?: Props) {
  if (!enabled) return;
  if (posthog) posthog.capture(event, props);
  else queue.push([event, props]);
}

/** Like track, but repeats of the same event and details on this page count once. */
export function trackOnce(event: string, props?: Props) {
  const key = event + JSON.stringify(props);
  if (sent.has(key)) return;
  sent.add(key);
  track(event, props);
}

/** Mermaid share links hold the whole diagram after the #, so no fragment may leave the page. */
function dropFragments<T>(value: T): T {
  if (typeof value === 'string') return (/^(https?:\/\/|\/)/.test(value) ? value.split('#')[0] : value) as T;
  if (Array.isArray(value)) return value.map(dropFragments) as T;
  if (value && Object.getPrototypeOf(value) === Object.prototype)
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, dropFragments(v)])) as T;
  return value;
}

function addBeacon() {
  const beacon = document.createElement('script');
  beacon.type = 'module'; // fetched with CORS, which the isolated Whisper page needs
  beacon.src = 'https://static.cloudflareinsights.com/beacon.min.js';
  beacon.dataset.cfBeacon = JSON.stringify({ token: CLOUDFLARE_SITE_ID, spa: false });
  document.head.append(beacon);
}

async function start() {
  // These pages handle secrets, so they run no third-party script. See their policy in vite.config.ts.
  if (!/^\/(decode|k8s)\//.test(location.pathname)) addBeacon();
  const { default: client } = await import('posthog-js/dist/module.slim.no-external');
  client.init(POSTHOG_TOKEN, {
    api_host: POSTHOG_HOST,
    cookieless_mode: 'always',
    person_profiles: 'never',
    autocapture: false,
    capture_pageview: true,
    capture_pageleave: true,
    disable_session_recording: true,
    advanced_disable_flags: true,
    before_send: (e) => e && { ...e, properties: dropFragments(e.properties) },
  });
  posthog = client as unknown as PostHog;
  for (const [event, props] of queue) client.capture(event, props);
  queue = [];
}

function onLink(e: MouseEvent) {
  const a = e.target instanceof Element ? e.target.closest('a') : null;
  // Skip in-page anchors (section views cover them) and generated downloads.
  if (!a || !/^(https?|mailto|tel):/.test(a.href) || a.getAttribute('href')?.startsWith('#')) return;
  track('link_clicked', {
    href: a.href.split('#')[0],
    external: a.origin !== location.origin,
    section: a.closest('section')?.querySelector('[id]')?.id || undefined,
  });
}

if (enabled) {
  document.addEventListener('click', onLink, true);
  document.addEventListener('auxclick', (e) => e.button === 1 && onLink(e), true);
  // On a first visit Whisper's service worker reloads the page once; don't count it twice.
  const mayReload = location.pathname.startsWith('/whisper') && !window.crossOriginIsolated;
  // Blocked or offline: the site works the same without it.
  setTimeout(() => void start().catch(() => {}), mayReload ? 3000 : 0);
}
