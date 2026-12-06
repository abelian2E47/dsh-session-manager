#!/usr/bin/env node
/**
 * Interaction pass for the keyboard paths the chrome turns on: the Ctrl+F
 * quick-open field, and the dock's per-pane configuration / drag reorder.
 * Run once against a fresh build; it exits non-zero on the first broken
 * expectation.
 */
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { withFixtureBrowser, settle } from './browser-fixtures.mjs';

const root = path.resolve(import.meta.dirname, '..');
const base = pathToFileURL(path.join(root, 'test/chrome-harness.html')).href;

await withFixtureBrowser(async function ({ context }) {
  const page = context.pages()[0];
  const errors = [];
  page.on('pageerror', function (error) { errors.push(error.message); });
  page.on('console', function (message) { if (message.type() === 'error') errors.push('console: ' + message.text()); });
  await page.setViewportSize({ width: 1440, height: 900 });
  const open = async function (query) {
    await page.goto(base + '?' + query);
    await page.locator('#root > *').first().waitFor();
    await settle(page);
  };

  /* Ctrl+F floats the field from any page, and Enter jumps to the highlighted row */
  await open('mode=all');
  assert.equal(await page.evaluate(function () { return window.__chromeState.ui.paletteOpen === true; }), false);
  await page.keyboard.press('Control+f');
  await settle(page);
  assert.equal(await page.evaluate(function () { return window.__chromeState.ui.paletteOpen; }), true);
  assert.equal(await page.locator('.dsr-palette__panel').count(), 1);
  // The caret is already in the field, so typing filters without a click.
  const probe = await page.evaluate(function () {
    const entry = window.__chromeState.entries.find(item => !item.archived);
    return String(entry.title || entry.id).slice(0, 2);
  });
  await page.keyboard.type(probe);
  await settle(page);
  assert.ok(await page.locator('.dsr-palette__row').count() >= 1, 'typing filters the list');
  const target = await page.evaluate(function () {
    const node = document.querySelector('.dsr-palette__row.is-active');
    return node === null ? '' : node.getAttribute('title').split(' · ')[0];
  });
  await page.keyboard.press('Enter');
  await settle(page);
  assert.equal(await page.locator('.dsr-palette').count(), 0, 'Enter closes the field');
  const opened = await page.evaluate(function () {
    const id = window.__chromeState.currentId;
    const entry = window.__chromeState.entries.find(item => item.id === id);
    return entry === undefined ? '' : String(entry.title || id);
  });
  assert.equal(opened, target, 'Enter opened the highlighted session');
  console.log('PASS quick open: Ctrl+F floats the field, typing filters, Enter jumps and closes');

  /* Escape leaves the reader where they were */
  await open('mode=all');
  const before = await page.evaluate(function () { return window.__chromeState.currentId; });
  await page.keyboard.press('Control+f');
  await settle(page);
  await page.keyboard.press('Escape');
  await settle(page);
  assert.equal(await page.evaluate(function () { return window.__chromeState.ui.paletteOpen; }), false);
  assert.equal(await page.evaluate(function () { return window.__chromeState.currentId; }), before);
  console.log('PASS quick open: Escape cancels without switching');

  /* board drag reorder lives in the dock now: the board itself has no chrome */
  await open('mode=split');
  assert.equal(await page.locator('.dsr-split__grid').count(), 1);
  assert.equal(await page.locator('[data-dsr-pane]').count(), 3);
  assert.equal(await page.locator('.dsr-split-pane [data-factory="conversation.content"]').count(), 3);
  console.log('PASS split board: dividers only, every pane is the real conversation');

  /* pane configuration from the dock, plus drag reorder and session drop */
  await open('mode=dock');
  await page.getByRole('tab', { name: /分屏/ }).click();
  await settle(page);
  assert.equal(await page.locator('.dsr-ws-pane-row').count(), 3);
  await page.locator('.dsr-ws-pane-row').first().locator('button[title="给这一格换一个会话"]').click();
  await settle(page);
  assert.equal(await page.locator('.dsr-ws-pane-pick__row').count() > 0, true);
  await page.locator('.dsr-ws-pane-pick__row').first().click();
  await settle(page);
  const swapped = await page.evaluate(function () { return window.__chromeState.split.ids[0]; });
  assert.notEqual(swapped, 's1', 'the first pane now holds another session');
  const reordered = await page.evaluate(function () {
    const rows = document.querySelectorAll('.dsr-ws-pane-row');
    const ids = window.__chromeState.split.ids.slice();
    const transfer = new DataTransfer();
    transfer.setData('text/plain', 'dsr-pane:' + ids[2]);
    rows[2].dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: transfer }));
    rows[0].dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: transfer }));
    rows[0].dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }));
    return { before: ids, after: window.__chromeState.split.ids.slice() };
  });
  assert.deepEqual(reordered.after[0], reordered.before[2], 'the dragged pane moved to the front');
  const replaced = await page.evaluate(function () {
    const row = document.querySelector('.dsr-ws-pane-row');
    const transfer = new DataTransfer();
    transfer.setData('text/plain', 'dsr-session:s4');
    row.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: transfer }));
    row.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }));
    return window.__chromeState.split.ids.slice();
  });
  assert.equal(replaced[0], 's4', 'the dropped session took that pane');
  console.log('PASS dock: per-pane picker, drag reorder, session drop');

  assert.deepEqual([...new Set(errors)], []);
  console.log('no page errors');
});