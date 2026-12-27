import { test as base, expect, type Locator, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

/** The built site at its real address, because analytics only run there. Nothing reaches the network. */
export const SITE = 'https://shadowcrawler.dev';
const DIST = path.resolve('dist');
const TYPES: Record<string, string> = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.json': 'application/json',
};

type Event = { event: string; properties: Record<string, unknown> };
export class Visit {
  events: Event[] = [];
  /** Everything sent to PostHog, decoded but otherwise untouched. */
  raw = '';
  hosts = new Set<string>();
  errors: string[] = [];

  receive(data: Buffer | null) {
    if (!data?.length) return;
    let text = (data[0] === 0x1f ? zlib.gunzipSync(data) : data).toString();
    if (text.startsWith('data=')) text = Buffer.from(decodeURIComponent(text.slice(5)), 'base64').toString();
    this.raw += `${text}\n`;
    const json = JSON.parse(text);
    this.events.push(...(Array.isArray(json) ? json : (json.batch ?? [json])));
  }
  count(event: string, where: (p: Record<string, unknown>) => unknown = () => true) {
    return this.events.filter((e) => e.event === event && where(e.properties)).length;
  }
  async saw(event: string, where?: (p: Record<string, unknown>) => unknown) {
    await expect.poll(() => this.count(event, where), { message: `${event} should be sent`, timeout: 10_000 }).toBeGreaterThan(0);
  }
}

export const test = base.extend<{ visit: Visit }>({
  visit: [
    async ({ context }, use) => {
      const visit = new Visit();
      await context.exposeFunction('sent', (url: string, body: string) => {
        visit.hosts.add(new URL(url).hostname);
        visit.receive(Buffer.from(body, 'base64'));
      });
      await context.addInitScript(() => {
        if (!location.protocol.startsWith('http')) return; // the blank page a test starts on
        // PostHog ignores automated browsers. Chromium goes back to calling itself headless
        // while a page closes, so the name has to be fixed inside the page too.
        const { userAgent } = navigator;
        Object.defineProperty(Navigator.prototype, 'userAgent', { get: () => userAgent });
        Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false });
        if ('userAgentData' in Navigator.prototype) Object.defineProperty(Navigator.prototype, 'userAgentData', { get: () => undefined });
        // Beacons go out while the page is closing, when Playwright can no longer hear from it.
        // Keep them in storage and report them from the next page, before its own code runs.
        type Report = { sent: (url: string, body: string) => Promise<void> };
        const kept = (localStorage.getItem('test:beacons') ?? '').split('\n').filter(Boolean);
        localStorage.removeItem('test:beacons');
        for (const b of kept) void (window as unknown as Report).sent(...(b.split(' ') as [string, string]));
        const parts = new WeakMap<Blob, BlobPart[]>();
        window.Blob = class extends Blob {
          constructor(p: BlobPart[] = [], o?: BlobPropertyBag) {
            super(p, o);
            parts.set(this, p);
          }
        };
        Navigator.prototype.sendBeacon = (url, body) => {
          const list = body instanceof Blob ? (parts.get(body) ?? []) : [body as BlobPart];
          const bytes = list.flatMap((x) => [...(typeof x === 'string' ? new TextEncoder().encode(x) : new Uint8Array(ArrayBuffer.isView(x) ? x.buffer : (x as ArrayBuffer)))]);
          localStorage.setItem('test:beacons', `${localStorage.getItem('test:beacons') ?? ''}${url} ${btoa(bytes.map((b) => String.fromCharCode(b)).join(''))}\n`);
          return true;
        };
      });
      context.on('console', (m) => {
        if (m.type() === 'error' && !/ERR_FAILED|Failed to load|due to access control|example\.com/.test(m.text())) visit.errors.push(m.text());
      });
      context.on('weberror', (e) => visit.errors.push(String(e.error())));
      await context.route(
        // Not blob: addresses, which are files the page made itself.
        (url) => url.protocol.startsWith('http') && url.hostname !== 'localhost',
        async (route) => {
          const url = new URL(route.request().url());
          if (url.origin === SITE) {
            let file = path.join(DIST, decodeURIComponent(url.pathname));
            if (url.pathname.endsWith('/')) file += 'index.html';
            const found = file.startsWith(DIST) && fs.existsSync(file) && fs.statSync(file).isFile();
            if (!found) file = path.join(DIST, '404.html');
            return route.fulfill({ status: found ? 200 : 404, contentType: TYPES[path.extname(file)] ?? 'application/octet-stream', body: fs.readFileSync(file) });
          }
          visit.hosts.add(url.hostname);
          if (url.hostname.endsWith('posthog.com')) {
            visit.receive(route.request().postDataBuffer());
            return route.fulfill({ headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: '{"status":1}' });
          }
          if (url.hostname === 'fonts.googleapis.com') return route.fulfill({ contentType: 'text/css', body: '' });
          return route.abort();
        },
      );
      await use(visit);
      expect(visit.errors, 'the page should not report errors').toEqual([]);
    },
    { auto: true },
  ],
});
export { expect };

/** Replaces what's in the editor, in one go like a paste. */
export async function write(page: Page, text: string) {
  await page.locator('.cm-content:visible').click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.insertText(text);
}
/** Fires a real paste event, which the Kubernetes page treats differently from typing. */
export async function paste(page: Page, text: string) {
  await page.locator('.cm-content:visible').click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.evaluate((t) => {
    const data = new DataTransfer();
    data.setData('text/plain', t);
    document.querySelector('.cm-content')!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  }, text);
}
export const code = (page: Page) => page.locator('.cm-content:visible').evaluate((e) => [...e.querySelectorAll('.cm-line')].map((l) => l.textContent).join('\n'));
export const fits = (page: Page) => expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth), { message: 'nothing should stick out sideways' }).toBeLessThanOrEqual(0);
export const box = async (l: Locator) => (await l.boundingBox())!;
export const PHONE = { width: 390, height: 844 };
