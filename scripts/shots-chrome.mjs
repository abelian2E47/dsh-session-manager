#!/usr/bin/env node
// Screenshot the chrome harness in an isolated browser (development aid).
import path from 'node:path';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { withFixtureBrowser, settle } from './browser-fixtures.mjs';

const root = path.resolve(import.meta.dirname, '..');
const out = path.join(root, '.local/shots');
fs.mkdirSync(out, { recursive: true });

const modes = process.argv.slice(2);
const shots = modes.length > 0 ? modes : ['all', 'tabs', 'dock', 'split', 'switcher', 'relay', 'pinfab', 'settings', 'tree', 'rollback'];
const base = pathToFileURL(path.join(root, 'test/chrome-harness.html')).href;

await withFixtureBrowser(async function ({ context }) {
  const page = context.pages()[0];
  const errors = [];
  page.on('pageerror', function (error) { errors.push(error.message); });
  page.on('console', function (message) { if (message.type() === 'error') errors.push('console: ' + message.text()); });
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const mode of shots) {
    for (const theme of ['', '&theme=dark']) {
      await page.goto(base + '?mode=' + mode + theme);
      await page.locator('#root > *').first().waitFor();
      await settle(page);
      const file = path.join(out, mode + (theme ? '-dark' : '') + '.png');
      await page.screenshot({ path: file, animations: 'disabled' });
      console.log('shot ' + path.relative(root, file));
    }
  }
  if (errors.length > 0) {
    console.log('PAGE ERRORS:\n' + [...new Set(errors)].join('\n'));
    process.exitCode = 1;
  } else {
    console.log('no page errors');
  }
});