import type { Page } from '@playwright/test';
import fs from 'node:fs';
import { EXAMPLES } from '../../src/mermaid/examples';
import { box, code, expect, fits, PHONE, SITE, test, write } from './site';

const stage = (p: Page) => p.locator('.mm-stage');
const drawn = (p: Page, text: string) => expect(stage(p).locator('svg')).toContainText(text);

test.beforeEach(async ({ page }) => {
  await page.goto(`${SITE}/mermaid/`);
  await expect(stage(page).locator('svg')).toBeVisible();
});

test('every example draws', async ({ page }) => {
  for (const { name, code: source } of EXAMPLES) {
    await page.locator('.mm-examples').selectOption(name);
    await expect.poll(async () => (await code(page)).trimEnd()).toBe(source.trimEnd());
    await expect(page.locator('.mm-foot .mm-err')).toHaveCount(0);
    await expect(stage(page).locator('svg')).toBeVisible();
  }
});

test('mistakes are marked and the last good diagram stays', async ({ page }) => {
  await write(page, 'flowchart LR\n  A[Stays] --> B');
  await drawn(page, 'Stays');
  await write(page, 'flowchart LR\n  A[One] --> --> B');
  await expect(page.locator('.mm-err').first()).toContainText('Line 2');
  await expect(page.locator('.mm-bad')).toHaveCount(1);
  await drawn(page, 'Stays');
});

test('a diagram can’t run scripts', async ({ page }) => {
  await write(page, 'flowchart LR\n A["<img src=x onerror=window.pwn=1>"] --> B[Safe]\n click B href "javascript:window.pwn=1"');
  await drawn(page, 'Safe');
  expect(await stage(page).innerHTML()).not.toMatch(/javascript:|<[^>]+\sonerror=/);
  expect(await page.evaluate(() => 'pwn' in window)).toBe(false);
});

test('zooms and pans', async ({ page }) => {
  const zoom = page.locator('.mm-zoom span');
  const before = await zoom.innerText();
  await page.getByLabel('Zoom in').click();
  await expect(zoom).not.toHaveText(before);
  const at = () => stage(page).evaluate((e) => (e as HTMLElement).style.transform);
  const start = await at();
  const v = await box(page.locator('.mm-viewport'));
  await page.mouse.move(v.x + 60, v.y + 60);
  await page.mouse.down();
  await page.mouse.move(v.x + 120, v.y + 90, { steps: 4 });
  await page.mouse.up();
  await expect.poll(at).not.toBe(start);
});

test('exports SVG, PNG and text', async ({ page }) => {
  await write(page, 'flowchart TD\n  A[Größe] --> C[(Store)]');
  await drawn(page, 'Store');
  for (const tone of ['Dark', 'Light']) {
    await page.locator('.mm-tone').getByText(tone).click();
    for (const type of ['SVG', 'PNG']) {
      const [file] = await Promise.all([page.waitForEvent('download'), page.locator('.pane-actions').getByText(type).click()]);
      const data = fs.readFileSync(await file.path());
      expect(data.length).toBeGreaterThan(5000);
      if (type === 'SVG') expect(data.toString()).toContain('font/woff2');
      else expect(data.subarray(1, 4).toString()).toBe('PNG');
    }
  }
  await page.locator('.seg').getByText('Text', { exact: true }).click();
  await expect(page.locator('.mm-text')).toContainText('Store');
});

test('drafts survive a reload', async ({ page }) => {
  await write(page, 'flowchart TD\n  A[Mine]');
  await drawn(page, 'Mine');
  await page.reload();
  await expect.poll(() => code(page)).toContain('Mine');
});

test('a shared link opens without losing your draft', async ({ page, browserName, context }) => {
  test.skip(browserName !== 'chromium', 'only Chromium lets a test read the clipboard');
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await write(page, 'flowchart TD\n  A[Größe]');
  await drawn(page, 'Größe');
  await page.getByText('Copy link').click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain('#d=');
  const link = await page.evaluate(() => navigator.clipboard.readText());
  await write(page, 'pie\n "mine" : 3');
  await drawn(page, 'mine');
  await page.goto(`${SITE}/tools/`);
  await page.goto(link);
  await expect.poll(() => code(page)).toContain('Größe');
  await page.locator('.cm-content').click();
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => code(page)).toContain('mine');
  expect(page.url()).not.toContain('#');
  await page.goto(`${SITE}/tools/`);
  await page.goto(`${SITE}/mermaid/#d=zzz`);
  await expect(page.locator('body')).toContainText('damaged');
});

test('fits a phone, clear of the zoom buttons', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await page.reload();
  await expect(stage(page).locator('svg')).toBeVisible();
  await fits(page);
  const zoom = await box(page.locator('.mm-zoom'));
  await expect.poll(() => stage(page).locator('.node').evaluateAll((all, z) => all.filter((e) => {
    const r = e.getBoundingClientRect();
    return r.right > z.x && r.left < z.x + z.width && r.bottom > z.y && r.top < z.y + z.height;
  }).length, zoom)).toBe(0);
});
