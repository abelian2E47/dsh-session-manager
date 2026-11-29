#!/usr/bin/env node
// Rough responsiveness check: how long the switcher and the board take to react.
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { withFixtureBrowser, settle } from './browser-fixtures.mjs';

const root = path.resolve(import.meta.dirname, '..');
const base = pathToFileURL(path.join(root, 'test/chrome-harness.html')).href;

await withFixtureBrowser(async function ({ context }) {
  const page = context.pages()[0];
  await page.setViewportSize({ width: 1440, height: 900 });

  await page.goto(base + '?mode=split');
  await page.locator('#root > *').first().waitFor();
  await settle(page);
  // Stepping focus must not repaint the conversations: measure long tasks and
  // the time the DOM takes to settle after a focus change.
  const focusTiming = await page.evaluate(async function () {
    const panes = [...document.querySelectorAll('[data-dsr-pane]')];
    const marks = [];
    for (const pane of panes) {
      const start = performance.now();
      pane.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      await new Promise(function (resolve) { requestAnimationFrame(function () { resolve(); }); });
      marks.push(Math.round(performance.now() - start));
    }
    return marks;
  });
  console.log('focus switch frame cost (ms): ' + focusTiming.join(', '));

  await page.goto(base + '?mode=switch');
  await page.locator('#root > *').first().waitFor();
  await settle(page);
  const switchTiming = await page.evaluate(async function () {
    const start = performance.now();
    window.__chromeController.cancelSwitcher();
    await new Promise(function (resolve) { requestAnimationFrame(resolve); });
    const closed = performance.now();
    window.__chromeController.stepSwitcher(1);
    await new Promise(function (resolve) { requestAnimationFrame(resolve); });
    return { close: Math.round(closed - start), open: Math.round(performance.now() - closed) };
  });
  console.log('switcher close/open (ms): ' + JSON.stringify(switchTiming));

  const longTasks = await page.evaluate(async function () {
    const tasks = [];
    const observer = new PerformanceObserver(function (list) {
      for (const entry of list.getEntries()) tasks.push(Math.round(entry.duration));
    });
    try { observer.observe({ entryTypes: ['longtask'] }); } catch (error) { return 'unsupported'; }
    for (let i = 0; i < 6; i += 1) {
      window.__chromeController.stepSwitcher(1);
      await new Promise(function (resolve) { setTimeout(resolve, 60); });
    }
    await new Promise(function (resolve) { setTimeout(resolve, 120); });
    observer.disconnect();
    return tasks;
  });
  console.log('long tasks over 6 steps (ms): ' + JSON.stringify(longTasks));
});