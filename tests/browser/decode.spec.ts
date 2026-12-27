import type { Page } from '@playwright/test';
import nc from 'node:crypto';
import { code, expect, fits, PHONE, SITE, test, write } from './site';

const main = (p: Page) => p.locator('main:visible');
const area = (p: Page, name: string) => main(p).locator(`textarea[aria-label="${name}"]`);
const token = async (p: Page) => (await code(p)).replace(/\s/g, '');
const says = (p: Page, text: string | RegExp) => expect(main(p)).toContainText(text);
const tab = (p: Page, name: string) => main(p).locator('.seg').getByText(name, { exact: true }).click();

const DEMO = 'a-demo-secret-of-at-least-32-bytes';
const JWT_IO = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIiwiaWF0IjoxNTE2MjM5MDIyfQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c';
const signedWith = (t: string, secret: string) => {
  const [h, p, s] = t.split('.');
  return nc.createHmac('sha256', secret).update(`${h}.${p}`).digest('base64url') === s;
};
const signed = (p: Page, secret: string) => expect.poll(async () => signedWith(await token(p), secret), { message: 'should be signed with this secret' }).toBe(true);

test.beforeEach(({ page }) => page.goto(`${SITE}/decode/`));

test('editing the contents or the secret signs again', async ({ page }) => {
  await signed(page, DEMO);
  await area(page, 'Payload').fill('{"sub":"someone"}');
  await expect.poll(async () => Buffer.from((await token(page)).split('.')[1], 'base64url').toString()).toContain('someone');
  await signed(page, DEMO);
  await area(page, 'Payload').press('End');
  await area(page, 'Payload').press('ArrowLeft');
  await area(page, 'Payload').pressSequentially(',"x":1');
  await expect(area(page, 'Payload')).toHaveValue('{"sub":"someone","x":1}');
  await area(page, 'Secret').fill('other-secret');
  await signed(page, 'other-secret');
  await main(page).getByText('1 hour').click();
  await expect(main(page).locator('.dc-times')).toContainText('Expires');
  await signed(page, 'other-secret');
  const before = await token(page);
  await area(page, 'Payload').fill('{bad');
  await says(page, 'JSON');
  expect(await token(page)).toBe(before);
});

test('a pasted token is read and checked, never changed', async ({ page }) => {
  await write(page, `Bearer ${JWT_IO}`);
  await expect(area(page, 'Payload')).toHaveValue(/John Doe/);
  await expect(area(page, 'Secret')).toHaveValue('');
  await says(page, 'not checked');
  await area(page, 'Secret').fill('your-256-bit-secret\n');
  await says(page, 'doesn’t match');
  expect(await token(page)).toBe(`Bearer${JWT_IO}`);
  await main(page).getByText('Remove it').click(); // the line break after the secret
  await says(page, 'is valid');
  await area(page, 'Secret').fill('new');
  await main(page).getByText('Sign with this key').click();
  await signed(page, 'new');
});

test('garbage and empty tokens are explained', async ({ page }) => {
  await write(page, 'garbage');
  await expect(main(page).locator('.mm-err').first()).toBeVisible();
  await page.locator('.cm-content:visible').click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Backspace');
  await says(page, 'Paste a JWT');
});

test('signs and checks with a key pair', async ({ page }) => {
  const pair = () => nc.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const [a, b] = [pair(), pair()];
  const pub = (k: nc.KeyPairKeyObjectResult) => k.publicKey.export({ type: 'spki', format: 'pem' }) as string;
  await main(page).locator('select').selectOption('ES256');
  await says(page, /private key/);
  await area(page, 'Private key').fill(a.privateKey.export({ type: 'pkcs8', format: 'pem' }) as string);
  await expect.poll(async () => {
    const [h, p, s] = (await token(page)).split('.');
    return nc.verify('sha256', Buffer.from(`${h}.${p}`), { key: a.publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(s ?? '', 'base64url'));
  }).toBe(true);
  await area(page, 'Public key').fill(pub(b));
  await says(page, 'different private key');
  const t = await token(page);
  await area(page, 'Private key').fill('');
  await area(page, 'Public key').fill(pub(a));
  await write(page, t);
  await says(page, 'is valid');
});

test('base64 works both ways and leaves the JWT alone', async ({ page }) => {
  await area(page, 'Secret').fill('kept-secret');
  await expect(page.locator('section[aria-label=Token] .term-head .dc-tabs')).toHaveCount(1);
  await tab(page, 'Base64');
  await area(page, 'Plain text').fill('naïve ✓');
  await expect(area(page, 'Base64')).toHaveValue(Buffer.from('naïve ✓').toString('base64'));
  await area(page, 'Base64').fill('aGVsbG8K');
  await expect(area(page, 'Plain text')).toHaveValue('hello\n');
  await tab(page, 'JWT');
  await expect(area(page, 'Secret')).toHaveValue('kept-secret');
});

test('switching to Kubernetes and back keeps both', async ({ page }) => {
  await signed(page, DEMO);
  const t = await token(page);
  await page.evaluate(() => ((window as unknown as { same: number }).same = 1));
  const other = page.locator('.pt-title:visible a');
  await other.click();
  await expect(page).toHaveURL(`${SITE}/k8s/`);
  await write(page, 'kind: Pod # mine');
  await other.click();
  await expect(page).toHaveURL(`${SITE}/decode/`);
  expect(await token(page)).toBe(t);
  await page.goBack();
  await expect(page).toHaveURL(`${SITE}/k8s/`);
  await expect.poll(() => code(page)).toBe('kind: Pod # mine');
  await page.goForward();
  await expect.poll(() => token(page)).toBe(t);
  expect(await page.evaluate(() => (window as unknown as { same: number }).same)).toBe(1); // never reloaded
});

test('layout', async ({ page }) => {
  await signed(page, DEMO);
  const widths = await page.locator('main .mm-pane:visible').evaluateAll((all) => all.map((e) => Math.round(e.getBoundingClientRect().width)));
  expect(Math.abs(widths[0] - widths[1])).toBeLessThan(2);
  await expect(page.locator('.pt-privacy:visible')).toBeInViewport();
  await page.setViewportSize(PHONE);
  for (const name of ['Base64', 'JWT']) {
    await tab(page, name);
    await fits(page);
  }
});

test('what you paste stays on the page', async ({ page, visit }) => {
  await write(page, JWT_IO);
  await area(page, 'Secret').fill('your-256-bit-secret');
  await says(page, 'is valid');
  await visit.saw('decoder_used');
  expect(visit.raw).not.toMatch(/eyJ|John Doe|bit-secret/);
  expect([...visit.hosts].filter((h) => !/posthog\.com$|^fonts\./.test(h))).toEqual([]);
  expect(await page.evaluate(() => [document.cookie, localStorage.length, sessionStorage.length])).toEqual(['', 0, 0]);
});

test('old links to the Secret decoder still work', async ({ page }) => {
  await page.goto(`${SITE}/tools/`);
  await page.goto(`${SITE}/decode/#secret`);
  await expect(page).toHaveURL(/\/k8s\//);
});
