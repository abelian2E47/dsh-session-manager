#!/usr/bin/env node
/**
 * Interaction pass for the keyboard paths the chrome turns on: the Ctrl+Tab
 * card sheet, the board's drag reorder and the dock's per-pane configuration.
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

  /* the sheet opens on Ctrl+Tab from a page without it already being up */
  await open('mode=all');
  assert.equal(await page.evaluate(function () { return window.__chromeState.switcher.open; }), false);
  await page.keyboard.down('Control');
  await page.keyboard.press('Tab');
  await settle(page);
  assert.equal(await page.evaluate(function () { return window.__chromeState.switcher.open; }), true);
  assert.equal(await page.locator('.dsr-switcher__panel').count(), 1);
  const cards = await page.evaluate(function () { return window.__chromeState.switcher.cards; });
  assert.equal(await page.locator('.dsr-scard').count(), cards.length);
  assert.equal(await page.locator('.dsr-scard.is-active').count(), 1);
  const first = await page.evaluate(function () { return window.__chromeState.switcher.cards[window.__chromeState.switcher.index].id; });
  await page.keyboard.press('Tab');
  await settle(page);
  const second = await page.evaluate(function () { return window.__chromeState.switcher.cards[window.__chromeState.switcher.index].id; });
  assert.notEqual(first, second, 'Tab walks the selection while the modifier is held');
  const box = await page.locator('.dsr-scard.is-active').boundingBox();
  assert.ok(box && box.width > 100, 'the highlight is a real card, not a hairline');
  await page.keyboard.up('Control');
  await settle(page);
  assert.equal(await page.evaluate(function () { return window.__chromeState.switcher.open; }), false);
  assert.equal(await page.evaluate(function () { return window.__chromeState.currentId; }), second);
  console.log('PASS switcher: Ctrl+Tab opens, Tab steps, releasing Control commits');

  /* a card is pickable, and Escape leaves the reader where they were */
  await open('mode=switch');
  const lastId = await page.evaluate(function () {
    const list = window.__chromeState.switcher.cards;
    return list[list.length - 1].id;
  });
  await page.locator('.dsr-scard').last().click();
  await settle(page);
  assert.equal(await page.evaluate(function () { return window.__chromeState.switcher.open; }), false);
  assert.equal(await page.evaluate(function () { return window.__chromeState.currentId; }), lastId);
  await open('mode=switch');
  const beforeEsc = await page.evaluate(function () { return window.__chromeState.currentId; });
  await page.keyboard.press('Escape');
  await settle(page);
  assert.equal(await page.evaluate(function () { return window.__chromeState.switcher.open; }), false);
  assert.equal(await page.evaluate(function () { return window.__chromeState.currentId; }), beforeEsc);
  console.log('PASS switcher: card click switches, Escape cancels');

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
