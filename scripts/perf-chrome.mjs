#!/usr/bin/env node
// Rough responsiveness check: how long the board and the quick-open field take to react.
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

  await page.goto(base + '?mode=all');
  await page.locator('#root > *').first().waitFor();
  await settle(page);
  // Opening and closing the quick-open field must not repaint the page behind it.
  const paletteTiming = await page.evaluate(async function () {
    const start = performance.now();
    window.__dsrHarness.controller.openPalette();
    await new Promise(function (resolve) { requestAnimationFrame(resolve); });
    const opened = performance.now();
    window.__dsrHarness.controller.closePalette();
    await new Promise(function (resolve) { requestAnimationFrame(resolve); });
    return { open: Math.round(opened - start), close: Math.round(performance.now() - opened) };
  });
  console.log('palette open/close (ms): ' + JSON.stringify(paletteTiming));

  const longTasks = await page.evaluate(async function () {
    const tasks = [];
    const observer = new PerformanceObserver(function (list) {
      for (const entry of list.getEntries()) tasks.push(Math.round(entry.duration));
    });
    try { observer.observe({ entryTypes: ['longtask'] }); } catch (error) { return 'unsupported'; }
    for (let i = 0; i < 6; i += 1) {
      window.__dsrHarness.controller.openPalette();
      await new Promise(function (resolve) { setTimeout(resolve, 60); });
      window.__dsrHarness.controller.closePalette();
      await new Promise(function (resolve) { setTimeout(resolve, 60); });
    }
    await new Promise(function (resolve) { setTimeout(resolve, 120); });
    observer.disconnect();
    return tasks;
  });
  console.log('long tasks over 6 steps (ms): ' + JSON.stringify(longTasks));
});