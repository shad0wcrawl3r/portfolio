import type { Page } from '@playwright/test';
import { box, code, expect, fits, paste, PHONE, SITE, test, write } from './site';

const contents = (p: Page) => p.locator('section[aria-label=Contents]');
const explain = (p: Page) => p.locator('section[aria-label=Explain]');
const value = (p: Page, key: string) => p.getByLabel(`Value of ${key}`, { exact: true });
const tab = (p: Page, name: 'Contents' | 'Problems') => contents(p).locator('.seg button').nth(name === 'Contents' ? 0 : 1);
const field = (p: Page, name: string) => contents(p).locator('.k8-name', { hasText: new RegExp(`^${name}$`) }).first();
const line = (p: Page, text: string | RegExp) => p.locator('.cm-line', { hasText: text }).first();

const service = (name: string, port = 'port') => `apiVersion: v1\nkind: Service\nmetadata:\n  name: ${name}\nspec:\n  type: ClusterIP\n  selector:\n    app: x\n  ports:\n    - ${port}: 80\n`;
const TOKEN = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJkZW1vIn0.c2ln';

test.beforeEach(({ page }) => page.goto(`${SITE}/k8s/`));

test.describe('the example', () => {
  test.beforeEach(({ page }) => page.getByText('Load example').click());

  test('opens on its problems, and they can all be fixed', async ({ page }) => {
    await expect(contents(page).locator('.mf-go')).toHaveCount(6);
    await page.locator('.mf-all').click();
    await expect(contents(page).locator('.mf-go')).toHaveCount(2); // guesses are left to the reader
    while (await contents(page).locator('.mf-fix').count()) {
      const before = await code(page);
      await contents(page).locator('.mf-fix').first().click();
      await expect.poll(() => code(page)).not.toBe(before);
    }
    await expect(contents(page).locator('.seg')).toContainText('No problems');
    await tab(page, 'Contents').click();
    await expect(page.getByText('Open as diagram')).toHaveAttribute('href', /^\/mermaid\/#d=/);
  });

  test('explains fields and resources', async ({ page }) => {
    await tab(page, 'Contents').click();
    await field(page, 'replicas').click();
    await expect(explain(page)).toContainText(/number of (desired )?pods/i);
    await expect(explain(page).locator('.k8-trouble')).not.toHaveCount(0);
    await contents(page).locator('h2 .pane-btn').first().click();
    await expect(explain(page)).toContainText('Set here');
    await explain(page).locator('li .k8-name', { hasText: /^spec$/ }).click();
    await expect(explain(page).locator('[aria-current]')).toHaveText(/spec/);
    await explain(page).locator('summary').click();
    await expect(explain(page).locator('.k8-unset').nth(3)).toBeVisible();
    await explain(page).locator('.k8-crumbs button').first().click();
    await expect(explain(page).locator('[aria-current]')).toHaveText(/^Deployment/);
  });

  test('keeps values in one column and lets Explain shrink', async ({ page }) => {
    await tab(page, 'Contents').click();
    await field(page, 'image').click();
    const columns = await page.locator('.k8-row > dd, .k8-row > span').evaluateAll((all) => [...new Set(all.map((e) => Math.round(e.getBoundingClientRect().x)))]);
    expect(columns).toHaveLength(1);
    const share = await explain(page).evaluate((e) => (e as HTMLElement).offsetHeight / (e.parentElement as HTMLElement).offsetHeight);
    expect(share).toBeLessThanOrEqual(0.405);
  });

  test('on a phone, Explain is a panel that opens on tap', async ({ page }) => {
    await tab(page, 'Contents').click();
    await page.setViewportSize(PHONE);
    if (await page.locator('.k8-close').isVisible()) await page.locator('.k8-close').click();
    await expect(explain(page)).toBeHidden();
    await line(page, /^\s*replicas/).click();
    await expect(explain(page)).toBeVisible();
    await expect.poll(() => explain(page).evaluate((e) => Math.abs(e.getBoundingClientRect().bottom - innerHeight))).toBeLessThan(2);
    await page.keyboard.type('x');
    await expect(explain(page)).toBeHidden();
    await line(page, /^\s*replicas/).click();
    await page.locator('.k8-close').click();
    await expect(explain(page)).toBeHidden();
    await fits(page);
  });
});

test.describe('Secrets and ConfigMaps', () => {
  test('decode, edit in place and keep comments', async ({ page }) => {
    await write(page, `apiVersion: v1\nkind: Secret\nmetadata:\n  name: s\ndata:\n  USER: YWRtaW4= # keep\n  RAW: hunter2!\n  BIN: H4sIAAAA\n  JWT: ${Buffer.from(TOKEN).toString('base64')}\n`);
    await expect(value(page, 'USER')).toHaveValue('admin');
    await value(page, 'USER').fill('root');
    await value(page, 'USER').press('End');
    await value(page, 'USER').pressSequentially('-abc');
    await expect(value(page, 'USER')).toHaveValue('root-abc');
    expect(await code(page)).toContain(`${Buffer.from('root-abc').toString('base64')} # keep`);
    await contents(page).getByText('Encode it').click();
    await expect(value(page, 'RAW')).toHaveValue('hunter2!');
    await expect(contents(page)).toContainText('gzip');
    await contents(page).getByText('Show token contents').click();
    await expect(contents(page).locator('.k8-token')).toContainText('"sub": "demo"');
  });

  test('ConfigMap text stays text; keys can be added and removed', async ({ page }) => {
    await write(page, 'apiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: c\ndata:\n  app.conf: |\n    a=1\n    b=2\nbinaryData:\n  bin: aGVsbG8=\n');
    await expect(value(page, 'app.conf')).toHaveValue('a=1\nb=2\n');
    await expect(value(page, 'bin')).toHaveValue('hello');
    await value(page, 'app.conf').fill('a=9\nc=3\n');
    expect(await code(page)).toMatch(/ {4}a=9\n {4}c=3/);
    await page.getByLabel('New key in c').fill('bad key');
    await expect(contents(page).locator('.dc-add .mm-err')).toHaveCount(1);
    await page.getByLabel('New key in c').fill('NEW');
    await contents(page).getByText('Add key').first().click();
    await value(page, 'NEW').fill('x');
    expect(await code(page)).toContain('NEW: x');
    await page.getByLabel('Remove NEW').click();
    await expect(value(page, 'NEW')).toHaveCount(0);
  });

  test('kubectl output can be cleaned up', async ({ page }) => {
    await write(page, 'apiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: c\n  uid: abc\n  managedFields: []\ndata: {}\n');
    await page.getByText('Clean up kubectl output').click();
    await expect.poll(() => code(page)).not.toMatch(/uid|managedFields/);
  });
});

test.describe('problems', () => {
  test('clicking one jumps to its line', async ({ page }) => {
    await write(page, Array.from({ length: 12 }, (_, i) => service(`s${i}`, i === 10 ? 'prot' : 'port')).join('---\n'));
    await tab(page, 'Problems').click();
    await page.locator('.cm-scroller').evaluate((e) => (e.scrollTop = 0));
    await contents(page).locator('.mf-go', { hasText: 'prot' }).locator('span').nth(1).click();
    await expect.poll(() => line(page, 'prot:').evaluate((l) => {
      const s = l.closest('.cm-scroller')!.getBoundingClientRect();
      return Math.abs((l.getBoundingClientRect().top - s.top) / s.height - 0.5);
    }).catch(() => 1), { message: 'the line should be near the middle' }).toBeLessThan(0.25);
    await expect(explain(page).locator('.k8-trouble')).not.toHaveCount(0);

    await page.setViewportSize(PHONE);
    await page.evaluate(() => scrollTo(0, 9999));
    await contents(page).locator('.mf-go').first().click();
    await expect.poll(() => page.locator('.cm-editor').evaluate((e) => e.getBoundingClientRect().top)).toBeLessThan(500);
  });

  test('a paste picks the tab, typing never does', async ({ page }) => {
    const pod = 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: a\nspec:\n  containers:\n    - name: a\n      image: b\n';
    await paste(page, `${pod}      prots: []\n`);
    await expect(contents(page).locator('.mf-go')).toHaveCount(1);
    await paste(page, pod);
    await expect(field(page, 'image')).toBeVisible();
    await line(page, 'image').click();
    await page.keyboard.press('End');
    await page.keyboard.type(' x: y');
    await expect(contents(page).locator('.mf-go')).not.toHaveCount(0);
    await expect(contents(page).locator('.seg .active')).toHaveText(/Contents/);
  });

  test('missing resources come with a command to test for them', async ({ page, browserName, context }) => {
    if (browserName === 'chromium') await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await write(page, 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: a\n  namespace: shop\nspec:\n  containers:\n    - name: a\n      image: nginx\n      env:\n        - name: P\n          valueFrom:\n            secretKeyRef:\n              name: db\n              key: password\n      envFrom:\n        - configMapRef:\n            name: conf\n');
    await tab(page, 'Problems').click();
    await expect(contents(page).locator('.mf-test')).toHaveCount(2);
    await contents(page).locator('.mf-test').first().click();
    const command = contents(page).locator('.mf-command code');
    await expect(command).toHaveText(/^kubectl get secret db -n shop -o go-template=/);
    if (browserName === 'chromium') {
      const clipboard = () => page.evaluate(() => navigator.clipboard.readText());
      await contents(page).locator('.mf-command .pane-btn').click();
      await expect.poll(clipboard).toBe(await command.innerText());
      await contents(page).getByText('Copy all tests').click();
      await expect.poll(async () => (await clipboard()).split('\n').length).toBe(2);
    }
    await page.setViewportSize(PHONE);
    await fits(page);
  });
});

test('says when something can’t be checked', async ({ page }) => {
  await write(page, 'a: {{ .Values.x }}');
  await expect(contents(page)).toContainText('Helm template');
  await write(page, 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: "x\n');
  await expect(contents(page).locator('.mf-go')).not.toHaveCount(0);
  await write(page, 'apiVersion: cilium.io/v2\nkind: CiliumNetworkPolicy\nmetadata: {name: a}\nspec:\n  endpointSelector: {}\n');
  await expect(explain(page)).toContainText('isn’t part of Kubernetes');
});

test('stays quick with a long file', async ({ page }) => {
  await write(page, Array.from({ length: 200 }, (_, i) => service(`s${i}`)).join('---\n')); // about 35 KB
  await expect(field(page, 'type')).toBeVisible();
  const start = Date.now();
  await page.locator('.cm-content').click();
  await page.keyboard.type('# typing along');
  await expect.poll(() => code(page)).toContain('# typing along');
  expect(Date.now() - start).toBeLessThan(process.env.CI ? 10_000 : 4_000);
});

test('what you paste stays on the page', async ({ page, visit }) => {
  await write(page, `apiVersion: v1\nkind: Secret\nmetadata:\n  name: s\ndata:\n  USER: ${Buffer.from('ZZSECRETZZ').toString('base64')}\n`);
  await expect(value(page, 'USER')).toHaveValue('ZZSECRETZZ');
  await value(page, 'USER').fill('ZZSECRETZZ2');
  await visit.saw('k8s_used');
  expect(visit.raw).not.toMatch(/ZZSECRET|WlpTRUNSRVRa/);
  expect([...visit.hosts].filter((h) => !/posthog\.com$|^fonts\./.test(h))).toEqual([]);
  expect(await page.evaluate(() => [document.cookie, localStorage.length, sessionStorage.length])).toEqual(['', 0, 0]);
  // The browser itself refuses to send anything elsewhere.
  expect(await page.evaluate(() => fetch('https://example.com').then(() => 'sent', () => 'blocked'))).toBe('blocked');
  expect(visit.hosts).not.toContain('example.com');
});

test('phone tab bar holds its buttons', async ({ page }) => {
  await page.getByText('Load example').click();
  await page.setViewportSize(PHONE);
  const bar = await box(contents(page).locator('.term-head'));
  for (const b of await contents(page).locator('.term-head button').all()) {
    const r = await box(b);
    expect(r.y + r.height).toBeLessThanOrEqual(bar.y + bar.height);
  }
});
