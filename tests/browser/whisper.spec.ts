import { expect, fits, PHONE, test } from './site';

// Served by a real server, because recording needs the page's service worker.
test.use({
  baseURL: 'http://localhost:4179',
  launchOptions: async ({ browserName }, use) => use(browserName === 'chromium' ? { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] } : {}),
});

test('Record is on screen without scrolling', async ({ page }) => {
  await page.goto('/whisper/');
  for (const size of [{ width: 1280, height: 720 }, PHONE]) {
    await page.setViewportSize(size);
    await expect(page.getByRole('button', { name: 'Record', exact: true })).toBeInViewport({ ratio: 1 });
    await fits(page);
  }
});

test('multilingual models offer a language', async ({ page }) => {
  await page.goto('/whisper/');
  await page.getByText('large-v3-turbo').click();
  await expect(page.locator('.wh-settings select')).toHaveCount(1);
});

test('records and saves', async ({ page, browserName, context }) => {
  test.skip(browserName !== 'chromium', 'only Chromium has a fake microphone');
  await context.grantPermissions(['microphone']);
  await page.goto('/whisper/');
  await expect.poll(() => page.evaluate(() => crossOriginIsolated).catch(() => false)).toBe(true);
  // Without these it would download a model.
  await page.locator('.wh-toggle', { hasText: 'Live preview' }).click();
  await page.locator('.wh-toggle', { hasText: 'Then transcribe' }).click();
  await page.getByRole('button', { name: 'Record', exact: true }).click();
  await expect(page.locator('.wh-state')).toHaveText(/Recording 0?0:0[1-9]/);
  await page.getByRole('button', { name: 'Stop', exact: true }).click();
  await expect(page.locator('.wh-item')).toHaveCount(1);
  await expect(page.locator('.wh-tabs button')).toHaveText([/Transcript/, /Translation/]);
});
