import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { withFixtureBrowser, settle } from './browser-fixtures.mjs';

const root = path.resolve(import.meta.dirname, '..');
const base = pathToFileURL(path.join(root, 'test/chrome-harness.html')).href;
const out = path.join(root, '.local/tree-checks');
fs.mkdirSync(out, { recursive: true });
await withFixtureBrowser(async ({ context }) => {
  const page = context.pages()[0];
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  for (const [width, theme] of [[1440, 'light'], [1440, 'dark'], [390, 'light']]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(base + '?mode=tree&theme=' + theme);
    await page.locator('.dsr-cv').waitFor({ state: 'visible' });
    await settle(page);
    assert.equal(await page.locator('.dsr-cv').evaluate(el => el.scrollWidth > el.clientWidth + 1), false);
    await page.locator('.dsr-cv').screenshot({ path: path.join(out, 'tree-' + width + '-' + theme + '.png') });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  const start = Date.now();
  await page.goto(base + '?mode=tree&rounds=1000');
  await page.locator('.dsr-cv').waitFor();
  await settle(page);
  const count = await page.locator('.dsr-cv__round').count();
  assert.ok(count <= 45, '1000 rounds must mount only recent rows plus branch anchors: ' + count);
  assert.equal(await page.locator('.dsr-cv__branchcount').count() > 0, true, 'early branch anchor remains reachable');
  const firstCount = await page.locator('.dsr-cv__round').count();
  await page.locator('.dsr-cv__earlier').first().click();
  await settle(page);
  const firstAdded = await page.locator('.dsr-cv__round').count() - firstCount;
  assert.ok(firstAdded > 0 && firstAdded <= 40, 'a gap before an early branch must not mount all intervening history');
  const earlier = page.locator('.dsr-cv__earlier').last();
  const before = await page.locator('.dsr-cv__round').count();
  await earlier.click();
  await settle(page);
  const after = await page.locator('.dsr-cv__round').count();
  assert.ok(after > before && after <= before + 40, 'earlier rounds mount one page at a time');
  const bounds = await page.locator('.dsr-cv').evaluate(el => ({ nodes: el.querySelectorAll('*').length, scroll: el.scrollHeight, width: el.clientWidth }));
  console.log(JSON.stringify({ historyRounds: 1000, initiallyMounted: count, afterLoadEarlier: after, navigationAndCheckMs: Date.now() - start, ...bounds }));
  assert.deepEqual(errors, []);
  console.log('PASS tree: light/dark/narrow, 1000 rounds, early branch anchor, earlier page, no page errors');
});
