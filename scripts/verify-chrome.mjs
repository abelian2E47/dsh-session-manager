#!/usr/bin/env node
/**
 * One end-to-end pass over the session chrome in a real browser: focus moves,
 * the tab strip, the dock tabs, the split board, the tree's diff strip and the
 * rewind dialog, plus the archive policy controls. Run it once against a fresh
 * build; it exits non-zero on the first broken expectation.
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

  /* split board: three panes, focus follows a click and the nav chips */
  await open('mode=split');
  assert.equal(await page.locator('.dsr-split-pane').count(), 3);
  assert.equal(await page.locator('.dsr-split-pane.is-focused').count(), 1);
  assert.match(await page.locator('.dsr-split-pane.is-focused').getAttribute('data-dsr-pane'), /^s2$/);
  await page.locator('[data-dsr-pane="s3"] .dsr-split-pane__title').click();
  await settle(page);
  assert.equal(await page.locator('.dsr-split-pane.is-focused').getAttribute('data-dsr-pane'), 's3');
  await page.locator('.dsr-split__navdot').first().click();
  await settle(page);
  assert.equal(await page.locator('.dsr-split-pane.is-focused').getAttribute('data-dsr-pane'), 's1');
  // solo, then back to the whole board
  await page.locator('[data-dsr-pane="s2"] .dsr-split-pane__acts button').first().click();
  await settle(page);
  assert.equal(await page.locator('.dsr-split-pane').count(), 1);
  await page.locator('[data-dsr-pane="s2"] .dsr-split-pane__acts button').first().click();
  await settle(page);
  assert.equal(await page.locator('.dsr-split-pane').count(), 3);
  // the add picker lists sessions that are not on the board
  await page.locator('.dsr-split__addwrap > button').click();
  assert.equal(await page.locator('.dsr-split__pickrow').count() > 0, true);
  await page.locator('.dsr-split__addwrap > button').click();
  assert.equal(await page.locator('.dsr-split__pane, .dsr-split-pane__index').first().count(), 1);
  console.log('PASS split board: three panes, click/nav focus, solo round trip, add picker');

  /* tab strip: pinned tabs, unpin, reorder survives a snapshot */
  await open('mode=tabs');
  assert.equal(await page.locator('.dsr-tabbar__tab').count(), 3);
  assert.equal(await page.locator('.dsr-tabbar__tab.is-active').count(), 1);
  await page.locator('.dsr-tabbar__tab').first().locator('.dsr-tabbar__close').click({ force: true });
  await settle(page);
  assert.equal(await page.locator('.dsr-tabbar__tab').count(), 2);
  assert.deepEqual(await page.evaluate(function () { return window.__chromeState.pinnedIds; }), ['s2', 's3']);
  await page.locator('.dsr-tabbar__add').click();
  assert.equal(await page.locator('.dsr-tabbar__pickrow').count() > 0, true);
  await page.locator('.dsr-tabbar__pickrow').first().click();
  await settle(page);
  assert.equal(await page.locator('.dsr-tabbar__tab').count(), 3);
  console.log('PASS tab strip: pinned tabs, close, picker re-pin');

  /* dock: three sections, pin row actions, archive policy */
  await open('mode=dock');
  assert.equal(await page.locator('.dsr-ws-dock').count(), 1);
  assert.equal(await page.locator('.dsr-ws-row').count(), 3);
  await page.getByRole('tab', { name: /归档/ }).click();
  await settle(page);
  assert.equal(await page.locator('.dsr-ws-policy').count(), 1);
  assert.equal(await page.locator('.dsr-ws-archive-row').count(), 1);
  const before = await page.evaluate(function () { return window.__chromeState.archive.policy.deleteAfterDays; });
  await page.locator('.dsr-ws-field input').nth(1).fill('7');
  await page.locator('.dsr-ws-field input').nth(1).blur();
  await settle(page);
  const after = await page.evaluate(function () { return window.__chromeState.archive.policy.deleteAfterDays; });
  assert.notEqual(after, before);
  assert.equal(after, 7);
  await page.locator('.dsr-ws-policy .dsr-ws-switch').first().click();
  await settle(page);
  assert.equal(await page.evaluate(function () { return window.__chromeState.archive.policy.enabled; }), false);
  console.log('PASS dock: pinned rows, archive policy edits, archive list');

  /* tree: per-round diff strip, expand a round, rewind confirmation */
  await open('mode=tree');
  assert.ok(await page.locator('.dsr-cv__round').count() >= 3);
  assert.equal(await page.locator('.dsr-diff__strip').count() >= 1, true);
  assert.match(await page.locator('.dsr-diff__strip').first().innerText(), /\+42/);
  await page.locator('.dsr-cv__roundmain').nth(1).click();
  await settle(page);
  assert.equal(await page.locator('.dsr-cv__rounddetail').count(), 1);
  assert.equal(await page.locator('.dsr-diff__file').count(), 4);
  await page.locator('.dsr-diff__filehead').first().click();
  await settle(page);
  assert.equal(await page.locator('.dsr-diff__code, .dsr-diff__empty').count() >= 1, true);
  await open('mode=rollback');
  assert.equal(await page.locator('.dsr-rollback__panel').count(), 1);
  assert.match(await page.locator('.dsr-rollback__check').innerText(), /同时把工作区文件回退/);
  assert.equal(await page.locator('.dsr-rollback__check input').isChecked(), true);
  await page.locator('.dsr-rollback__check').click();
  assert.equal(await page.locator('.dsr-rollback__check input').isChecked(), false);
  await page.getByRole('button', { name: '取消', exact: true }).click();
  await settle(page);
  assert.equal(await page.locator('.dsr-rollback__panel').count(), 0);
  console.log('PASS tree + rewind: diff strip, file diff, checkbox toggle, cancel');

  /* settings: five tabs, the split and archive sections render their controls */
  await open('mode=settings');
  assert.equal(await page.getByRole('tab').count(), 5);
  await page.getByRole('tab', { name: '分屏', exact: true }).click();
  await settle(page);
  assert.ok(await page.locator('.dsr-ws-settingrow').count() >= 4);
  await page.getByRole('tab', { name: '归档', exact: true }).click();
  await settle(page);
  assert.equal(await page.locator('.dsr-ws-policy').count(), 1);
  assert.equal(await page.locator('.dsr-ws-switch').count() >= 2, true);
  console.log('PASS settings: five tabs, split rows, archive policy');

  /* narrow viewport: nothing overflows sideways */
  await page.setViewportSize({ width: 390, height: 844 });
  for (const query of ['mode=split', 'mode=tree', 'mode=rollback']) {
    await open(query);
    assert.equal(await page.evaluate(function () { return document.documentElement.scrollWidth > window.innerWidth + 1; }), false, query + ' must not scroll sideways');
  }
  console.log('PASS narrow viewport: no horizontal overflow');

  assert.deepEqual([...new Set(errors)], []);
  console.log('no page errors');
});