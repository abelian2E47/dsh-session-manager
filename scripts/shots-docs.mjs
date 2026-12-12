#!/usr/bin/env node
// Regenerate the README screenshots for the session chrome from the harness.
import path from 'node:path';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { withFixtureBrowser, settle } from './browser-fixtures.mjs';

const root = path.resolve(import.meta.dirname, '..');
const out = path.join(root, 'docs/screenshots');
fs.mkdirSync(out, { recursive: true });
const base = pathToFileURL(path.join(root, 'test/chrome-harness.html')).href;

const shots = [
  { name: 'split-monitor', query: 'mode=all&dock=0&right=0', width: 1440, height: 900 },
  { name: 'session-palette', query: 'mode=palette', width: 1440, height: 900, element: '.dsr-palette__panel', maxHeight: 620, fill: '@' },
  { name: 'session-palette-scoped', query: 'mode=palette', width: 1440, height: 900, element: '.dsr-palette__panel', maxHeight: 420, fill: '@dsh-dev' },
  { name: 'session-chrome', query: 'mode=all&dock=0&right=0', width: 1440, height: 900, clip: { x: 0, y: 0, width: 1440, height: 100 } },
  { name: 'session-dock', query: 'mode=dock', width: 1440, height: 900, element: '.dsr-ws-dock', maxHeight: 760 },
  { name: 'session-tree', query: 'mode=tree', width: 1440, height: 900, element: '.dsr-cv', maxHeight: 820 },
  { name: 'settings-archive', query: 'mode=settings', width: 1440, height: 900, element: '.dsr-settings', maxHeight: 700, tab: '归档' },
  { name: 'session-manager', query: 'mode=manager', width: 1440, height: 900, element: '.dsr-page', maxHeight: 820, click: '.dsr-tab:nth-child(6)' },
];

await withFixtureBrowser(async function ({ context }) {
  const page = context.pages()[0];
  const errors = [];
  page.on('pageerror', function (error) { errors.push(error.message); });
  for (const shot of shots) {
    await page.setViewportSize({ width: shot.width, height: shot.height });
    await page.goto(base + '?' + shot.query);
    await page.locator('#root > *').first().waitFor();
    await settle(page);
    if (shot.tab) {
      await page.getByRole('tab', { name: shot.tab, exact: true }).click();
      await settle(page);
    }
    if (shot.click) {
      await page.locator(shot.click).first().click();
      await settle(page);
    }
    // A shot may pre-fill the quick-open field so the picture shows the state
    // that matters (an `@` scope, a query) instead of an empty box.
    if (shot.fill) {
      await page.locator('.dsr-palette input').first().fill(shot.fill);
      await settle(page);
    }
    let clip = shot.clip;
    if (shot.element) {
      const box = await page.locator(shot.element).first().boundingBox();
      clip = {
        x: Math.floor(box.x),
        y: Math.floor(box.y),
        width: Math.ceil(box.width),
        height: Math.min(Math.ceil(box.height), shot.maxHeight || Math.ceil(box.height)),
      };
    }
    await page.screenshot({
      path: path.join(out, shot.name + '.png'),
      animations: 'disabled',
      ...(clip ? { clip: clip } : {}),
    });
    console.log('docs ' + shot.name);
  }
  if (errors.length > 0) {
    console.log('PAGE ERRORS:\n' + [...new Set(errors)].join('\n'));
    process.exitCode = 1;
  }
});