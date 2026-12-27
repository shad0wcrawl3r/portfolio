import zlib from 'node:zlib';
import { expect, SITE, test, write } from './site';

test.afterEach(async ({ page, visit }) => {
  expect(visit.events.length).toBeGreaterThan(0);
  expect(visit.events.every((e) => e.properties.$cookieless_mode === true)).toBe(true);
  expect(visit.raw).not.toMatch(/SECRET|#d=/); // no diagram text, and no address with a diagram in it
  expect(await page.evaluate(() => [document.cookie, ...Object.keys({ ...localStorage, ...sessionStorage })].filter((k) => k && !/mermaid/i.test(k)))).toEqual([]);
});

test('visits, sections, links and leaving', async ({ page, visit }) => {
  await page.goto(`${SITE}/`);
  await visit.saw('$pageview');
  await expect(page.locator('footer, .kit-footer').first()).toContainText('Cloudflare RUM and PostHog');
  await page.locator('#projects').evaluate((e) => e.scrollIntoView());
  await visit.saw('section_viewed', (p) => p.section === 'projects');
  await page.evaluate(() => {
    const a = document.querySelector<HTMLAnchorElement>('a[href*="github.com"]')!;
    a.addEventListener('click', (e) => e.preventDefault());
    a.click();
  });
  await visit.saw('link_clicked', (p) => p.external);
  await page.locator('a.tool').first().click();
  await expect(page).toHaveURL(`${SITE}/tools/`);
  await visit.saw('$pageview', (p) => p.$pathname === '/tools/');
  await visit.saw('link_clicked', (p) => String(p.href).endsWith('/tools/'));
  await visit.saw('$pageleave');
  for (const tool of ['k8s', 'decode', 'mermaid', 'whisper']) await expect(page.locator(`a[href="/${tool}/"]`)).toHaveCount(1);
});

test('what people do in Mermaid, not what they draw', async ({ page, visit }) => {
  await page.goto(`${SITE}/mermaid/`);
  await expect(page.locator('.mm-stage svg')).toBeVisible();
  await visit.saw('$pageview');
  expect(visit.count('mermaid_diagram_drawn')).toBe(0); // the starting diagram isn't theirs
  await page.locator('.mm-examples').selectOption({ index: 2 });
  await visit.saw('mermaid_example_loaded');
  await write(page, 'flowchart TD\n  A[SECRETLABEL] --> B[Two]');
  await visit.saw('mermaid_diagram_drawn');
  await Promise.all([page.waitForEvent('download'), page.locator('.pane-actions').getByText('SVG').click()]);
  await visit.saw('mermaid_exported', (p) => p.as === 'svg');
  await page.locator('.mm-stage .node').first().click();
  await page.keyboard.press('Delete');
  await visit.saw('mermaid_edited_on_diagram');
});

test('shared links are counted without their contents', async ({ page, visit }) => {
  await page.goto(`${SITE}/mermaid/#d=${zlib.deflateRawSync('flowchart TD\n X[SECRETSHARED]').toString('base64url')}`);
  await expect(page.locator('.mm-stage svg')).toContainText('SECRETSHARED');
  await visit.saw('mermaid_shared_link_opened');
});

test('missing pages', async ({ page, visit }) => {
  await page.goto(`${SITE}/nope/x`);
  await visit.saw('page_not_found', (p) => p.$pathname === '/nope/x');
});
