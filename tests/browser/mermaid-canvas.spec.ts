import type { Page } from '@playwright/test';
import fs from 'node:fs';
import { box, code, expect, SITE, test, write } from './site';

test.use({ hasTouch: true });

/** Waits until the diagram has stopped redrawing, so positions can be trusted. */
const settled = (p: Page) => p.locator('.mm-stage').evaluate((stage) => new Promise<void>((done) => {
  let timer = setTimeout(finish, 600);
  const watch = new MutationObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(finish, 600);
  });
  watch.observe(stage, { childList: true, subtree: true, attributes: true });
  function finish() {
    watch.disconnect();
    done();
  }
}));
const draw = async (p: Page, text: string) => {
  await write(p, text);
  await settled(p);
};
const middle = async (p: Page, id: string) => {
  const r = await box(p.locator(`.mm-stage [data-ast="${id}"]`).first());
  return [r.x + r.width / 2, r.y + r.height / 2] as const;
};
const pick = async (p: Page, id: string) => {
  await settled(p);
  await p.mouse.click(...(await middle(p, id)));
  await expect(p.locator('.mm-outline')).toHaveCount(1);
};
const input = (p: Page) => p.locator('.mm-input');
const retype = async (p: Page, text: string) => {
  await expect(input(p)).toHaveCount(1);
  await expect(input(p)).toBeFocused();
  await p.keyboard.type(text);
  await p.keyboard.press('Enter');
  await expect(input(p)).toHaveCount(0);
};
const becomes = (p: Page, want: RegExp) => expect.poll(() => code(p)).toMatch(want);
const dragDot = async (p: Page, to: readonly [number, number]) => {
  await settled(p);
  const d = await box(p.locator('.mm-dot').nth(2));
  await p.mouse.move(d.x + d.width / 2, d.y + d.height / 2);
  await p.mouse.down();
  await p.mouse.move(to[0] - 20, to[1] - 9, { steps: 6 });
  await p.mouse.move(...to, { steps: 3 });
  await p.mouse.up();
};

const FLOW = 'flowchart TD\n  A[Start] --> B{Check}\n  B -->|yes| C[Done]\n  B --> D[Retry]\n  D --> A';

test.beforeEach(async ({ page }) => {
  await page.goto(`${SITE}/mermaid/`);
  await expect(page.locator('.mm-stage svg')).toBeVisible();
});

test('retype, undo and redo', async ({ page }) => {
  await draw(page, FLOW);
  await pick(page, 'n:A');
  await expect(page.locator('.mm-dot')).toHaveCount(4);
  await page.mouse.dblclick(...(await middle(page, 'n:A')));
  await retype(page, 'Begin (now)');
  await becomes(page, /A\["Begin \(now\)"\]/);
  await settled(page);
  await page.keyboard.press('ControlOrMeta+z');
  await becomes(page, /A\[Start\]/);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await becomes(page, /Begin/);
});

test('change shape, add, connect and delete', async ({ page }) => {
  await draw(page, FLOW);
  await pick(page, 'n:B');
  await page.getByLabel('Shape', { exact: true }).selectOption('hexagon');
  await becomes(page, /B\{\{Check\}\}/);
  await settled(page);
  await page.getByText('Add next step').click();
  await retype(page, 'Escalate');
  await becomes(page, /B --> n1\[Escalate\]/);

  await pick(page, 'n:n1');
  await dragDot(page, await middle(page, 'n:C'));
  await becomes(page, /n1 --> C/);
  await pick(page, 'n:C');
  const v = await box(page.locator('.mm-viewport'));
  await dragDot(page, [v.x + 60, v.y + v.height - 60]); // onto nothing
  await becomes(page, /C --> n2\[New step\]/);
  await expect(input(page)).toHaveCount(1);
  await page.keyboard.press('Escape');

  await pick(page, 'n:D');
  await page.locator('.mm-viewport').press('Delete');
  await expect.poll(() => code(page)).not.toMatch(/\bD\b/);
  await page.locator('.mm-undo').click();
  await becomes(page, /D\[Retry\]/);
});

test('style and label a line', async ({ page }) => {
  await draw(page, FLOW);
  const near = await page.evaluate(() => {
    const g = document.querySelector('.mm-stage [data-ast="e:D>A"]')!;
    const line = (g.matches('path') ? g : g.querySelector('path')) as SVGPathElement;
    const at = line.getPointAtLength(line.getTotalLength() * 0.4).matrixTransform(line.getScreenCTM()!);
    return [at.x + 4, at.y + 3] as const;
  });
  await page.mouse.click(...near);
  await expect(page.locator('.mm-sel-path')).not.toHaveCount(0);
  await page.getByLabel('Line', { exact: true }).selectOption('dotted');
  await becomes(page, /D -\.-> A/);
  await settled(page);
  await page.getByText('Add label').click();
  await retype(page, 'again');
  await becomes(page, /D -\.->\|again\| A/);
  await settled(page);
  const label = await box(page.locator('.mm-stage text', { hasText: /^yes$/ }));
  await page.mouse.dblclick(label.x + label.width / 2, label.y + label.height / 2);
  await expect(input(page)).toBeFocused();
  await page.keyboard.type('ok!');
  await page.locator('h1').first().click(); // clicking away saves
  await becomes(page, /\|ok!\| C/);
});

test('direction, deselecting and double tap', async ({ page }) => {
  await draw(page, FLOW);
  await pick(page, 'n:A');
  const v = await box(page.locator('.mm-viewport'));
  await page.mouse.click(v.x + 20, v.y + 20);
  await expect(page.locator('.mm-outline')).toHaveCount(0);
  await page.getByLabel('Direction', { exact: true }).selectOption('LR');
  await becomes(page, /^flowchart LR/);
  await settled(page);
  const at = await middle(page, 'n:A');
  await page.touchscreen.tap(...at);
  await page.touchscreen.tap(...at);
  await expect(input(page)).toHaveCount(1);
});

const OTHERS: [string, string, RegExp][] = [
  ['Sequence', 'p:B', /B as Zed/], ['State', 'n:New', /--> Zed/], ['Class', 'n:Rule', /class Zed/],
  ['Entity relationship', 'a:USER.email', /string Zed/], ['Gantt', 't:a1', /Zed/], ['Pie', 'slice:Cloud', /"Zed"/], ['Mindmap', 'n:DNS', /Zed/],
];
for (const [name, id, want] of OTHERS) {
  test(`${name}: retype on the diagram`, async ({ page }) => {
    await page.locator('.mm-examples').selectOption(name);
    await settled(page);
    const shape = page.locator(`.mm-stage [data-ast="${id}"]`).first();
    const text = shape.locator('text').first();
    const r = await box((await text.count()) ? text : shape);
    await page.mouse.dblclick(r.x + r.width / 2, r.y + r.height / 2);
    await retype(page, 'Zed');
    await becomes(page, want);
    await settled(page);
    const add = page.locator('.mm-bar').getByText(/^Add next/);
    if (await add.count()) {
      await add.click();
      await expect(input(page)).toHaveCount(1);
    }
  });
}

test('broken source pauses editing; exports leave out the selection', async ({ page }) => {
  await draw(page, 'flowchart LR\n  A[Start] --> B[Go]');
  await pick(page, 'n:B');
  const [file] = await Promise.all([page.waitForEvent('download'), page.locator('.pane-actions').getByText('SVG').click()]);
  expect(fs.readFileSync(await file.path(), 'utf8')).not.toContain('92, 201, 141');
  await write(page, 'flowchart LR\n A --> --> B');
  await expect(page.locator('.mm-bar')).toContainText('Fix the error');
});
