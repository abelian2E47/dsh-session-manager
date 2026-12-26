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
  // Active non-subagent sessions lead the list and carry a small green dot.
  assert.equal(await page.locator('.dsr-palette__row').first().getAttribute('data-active-session'), 'true');
  assert.equal(await page.locator('.dsr-palette__row').first().locator('.dsr-palette__livedot').count(), 1);
  assert.ok(await page.locator('.dsr-palette__livedot').count() >= 1);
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

  /* Focused split pane + Ctrl+F: Enter replaces that pane and keeps the board */
  await open('mode=all');
  await page.locator('[data-dsr-pane="s1"] .chrome-fake-conv').click({ position: { x: 40, y: 60 } });
  await settle(page);
  await page.keyboard.press('Control+f');
  await settle(page);
  assert.match(await page.locator('.dsr-palette__target').innerText(), /第 1 格/);
  await page.locator('.dsr-palette__row[data-session="s4"]').click();
  await settle(page);
  const replacedPane = await page.evaluate(function () {
    return { ids: window.__chromeState.split.ids.slice(), focus: window.__chromeState.split.focusId, view: window.__chromeState.split.view, open: window.__chromeState.ui.paletteOpen };
  });
  assert.deepEqual(replacedPane.ids, ['s4', 's2', 's3']);
  assert.equal(replacedPane.focus, 's4');
  assert.equal(replacedPane.view, true);
  assert.equal(replacedPane.open, false);
  assert.equal(await page.locator('[data-dsr-pane]').count(), 3);
  console.log('PASS split quick open: Ctrl+F replaces the focused pane with the selected session');

  /* @workspace New prompt + Enter creates a session there with the first prompt */
  await open('mode=palette');
  await page.locator('.dsr-palette input').fill('@dsh-dev New 先检查构建日志再修复');
  await settle(page);
  assert.equal(await page.locator('.dsr-palette__new').count(), 1);
  assert.equal(await page.locator('.dsr-palette__new').getAttribute('data-active'), 'true');
  assert.match(await page.locator('.dsr-palette__new').innerText(), /在 dsh-dev 新建会话/);
  await page.locator('.dsr-palette input').press('Enter');
  await settle(page);
  const created = await page.evaluate(function () { return window.__paletteCreated; });
  assert.equal(created.workspace, 'dsh-dev');
  assert.equal(created.prompt, '先检查构建日志再修复');
  assert.equal(await page.locator('.dsr-palette').count(), 0);
  assert.equal(await page.evaluate(function () { return window.__chromeState.currentId; }), created.id);
  console.log('PASS quick create: @workspace New prompt, Enter creates and sends the first prompt');

  /* Ctrl+F: @Act filters active sessions, @Pin filters pinned sessions */
  await open('mode=all');
  await page.keyboard.press('Control+f');
  await settle(page);
  const paletteField = page.locator('.dsr-palette input');
  await paletteField.fill('@Act');
  await settle(page);
  const activeIds = await page.evaluate(function () {
    return window.__chromeState.entries.filter(function (entry) {
      return entry.archived !== true && entry.origin !== 'subagent'
        && (entry.running === true || entry.unread === true || ['running', 'tool', 'approval', 'question'].includes(entry.status));
    }).map(function (entry) { return entry.id; });
  });
  const shownActive = await page.locator('.dsr-palette__row').evaluateAll(function (nodes) {
    return nodes.map(function (node) { return node.getAttribute('data-session'); });
  });
  assert.deepEqual(shownActive.slice().sort(), activeIds.slice().sort());
  assert.equal(shownActive.includes('s5'), false, 'an idle pinned session is not active');
  assert.match(await page.locator('.dsr-palette__footscope').innerText(), /@Act/);
  await paletteField.fill('@Pin');
  await settle(page);
  const pinnedOrder = await page.evaluate(function () { return window.__chromeState.pinnedIds.slice(); });
  const shownPinned = await page.locator('.dsr-palette__row').evaluateAll(function (nodes) {
    return nodes.map(function (node) { return node.getAttribute('data-session'); });
  });
  assert.deepEqual(shownPinned, pinnedOrder, '@Pin lists the pins in the reader pin order');
  assert.match(await page.locator('.dsr-palette__footscope').innerText(), /@Pin/);
  // A workspace literally named Act or Pin still works: the picker offers the
  // function filter and the workspace separately, and the workspace completes
  // to the quoted literal form.
  await page.evaluate(function () {
    window.__chromeState.entries = window.__chromeState.entries.map(function (entry) {
      if (entry.id === 's4') return Object.assign({}, entry, { workspace: 'Act' });
      if (entry.id === 's5') return Object.assign({}, entry, { workspace: 'Pin' });
      return entry;
    });
    window.__chromeController.refresh();
  });
  await paletteField.fill('@');
  await settle(page);
  assert.equal(await page.locator('.dsr-palette__scope[data-scope-kind="filter"]').count(), 2, '@ offers both function filters');
  const scopeNames = await page.locator('.dsr-palette__scope[data-scope-kind="workspace"]').evaluateAll(function (nodes) {
    return nodes.map(function (node) { return node.getAttribute('data-scope-key'); });
  });
  assert.ok(scopeNames.includes('workspace-Act') && scopeNames.includes('workspace-Pin'), 'trigger-named workspaces stay in the picker');
  await paletteField.fill('@act');
  await settle(page);
  await page.locator('.dsr-palette__scope[data-scope-kind="workspace"][data-scope-key="workspace-Act"]').click();
  await settle(page);
  assert.equal(await paletteField.inputValue(), '@"Act" ');
  const quotedRows = await page.locator('.dsr-palette__row').evaluateAll(function (nodes) {
    return nodes.map(function (node) { return node.getAttribute('data-session'); });
  });
  assert.deepEqual(quotedRows, ['s4'], 'quoted @"Act" searches inside the workspace named Act');
  await paletteField.fill('@Act');
  await settle(page);
  const stillActive = await page.locator('.dsr-palette__row').evaluateAll(function (nodes) {
    return nodes.map(function (node) { return node.getAttribute('data-session'); });
  });
  assert.ok(stillActive.includes('s4') && stillActive.includes('s3'), 'bare @Act stays the active-session filter across workspaces');
  console.log('PASS quick open filters: @Act active, @Pin pinned in pin order, quoted @"Act" workspace still reachable');

  /* Ctrl+F: Alt+P pins / unpins the highlighted row without closing; pinned rows drag-reorder */
  await open('mode=all');
  await page.keyboard.press('Control+f');
  await settle(page);
  const pinField = page.locator('.dsr-palette input');
  await pinField.fill('周报');
  await settle(page);
  assert.equal(await page.locator('.dsr-palette__row').first().getAttribute('data-session'), 's4');
  assert.equal(await page.locator('.dsr-palette__row').first().getAttribute('data-pinned'), 'false');
  await pinField.press('Alt+p');
  await settle(page);
  assert.equal(await page.locator('.dsr-palette__panel').count(), 1, 'Alt+P keeps the palette open');
  assert.equal(await page.evaluate(function () { return window.__chromeState.pinnedIds.includes('s4'); }), true);
  assert.equal(await page.locator('.dsr-palette__row').first().getAttribute('data-pinned'), 'true');
  assert.equal(await page.locator('.dsr-palette__row').first().locator('.dsr-palette__tag').count(), 1);
  assert.match(await page.locator('.dsr-palette__keys').innerText(), /取消固定/);
  await pinField.press('Alt+p');
  await settle(page);
  assert.equal(await page.evaluate(function () { return window.__chromeState.pinnedIds.includes('s4'); }), false);
  assert.equal(await page.locator('.dsr-palette__panel').count(), 1, 'unpinning from the palette keeps it open too');
  await pinField.fill('@Pin');
  await settle(page);
  assert.deepEqual(await page.locator('.dsr-palette__row').evaluateAll(function (nodes) {
    return nodes.map(function (node) { return node.getAttribute('data-session'); });
  }), ['s1', 's2', 's3', 's5']);
  assert.equal(await page.locator('.dsr-palette__row[data-session="s5"]').getAttribute('draggable'), 'true');
  await page.evaluate(function () {
    const node = document.querySelector('.dsr-palette__row[data-session="s5"]');
    const transfer = new DataTransfer();
    transfer.setData('text/plain', 'dsr-session:s5');
    node.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: transfer }));
  });
  await settle(page);
  await page.evaluate(function () {
    const node = document.querySelector('.dsr-palette__row[data-session="s1"]');
    const transfer = new DataTransfer();
    node.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: transfer }));
  });
  await settle(page);
  assert.equal((await page.locator('.dsr-palette__row[data-session="s1"]').getAttribute('class')).includes('is-over'), true, 'the pinned drop target highlights');
  await page.evaluate(function () {
    const node = document.querySelector('.dsr-palette__row[data-session="s1"]');
    const transfer = new DataTransfer();
    node.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }));
    node.dispatchEvent(new DragEvent('dragend', { bubbles: true, cancelable: true, dataTransfer: transfer }));
  });
  await settle(page);
  assert.deepEqual(await page.evaluate(function () { return window.__chromeState.pinnedIds.slice(); }), ['s5', 's1', 's2', 's3']);
  assert.deepEqual(await page.locator('.dsr-palette__row').evaluateAll(function (nodes) {
    return nodes.map(function (node) { return node.getAttribute('data-session'); });
  }), ['s5', 's1', 's2', 's3'], 'dragging a pinned row reorders the pin list in the palette');
  await pinField.fill('');
  await settle(page);
  assert.equal(await page.locator('.dsr-palette__row[data-session="s4"]').getAttribute('draggable'), 'false', 'an unpinned row is not draggable');
  console.log('PASS quick open pins: Alt+P toggles the highlight in place, pinned rows drag-reorder');

  /* Alt+Shift+T: the conversation tree as a shortcut popup beside the Sidebar tab */
  await open('mode=palette');
  await page.evaluate(function () { window.__chromeController.closePalette(); });
  await settle(page);
  assert.equal(await page.locator('.dsr-treepopup').count(), 0);
  await page.keyboard.press('Alt+Shift+T');
  await settle(page);
  assert.equal(await page.locator('.dsr-treepopup__panel').count(), 1);
  assert.equal(await page.locator('.dsr-treepopup__panel').getAttribute('aria-label'), '会话树');
  assert.match(await page.locator('.dsr-treepopup__sub').innerText(), /会话雷达插件开发/);
  assert.ok(await page.locator('.dsr-treepopup .dsr-pi__row').count() >= 6);
  assert.equal(await page.evaluate(function () { return document.activeElement && document.activeElement.classList.contains('dsr-pi__search'); }), true, 'opening focuses the tree search');
  const treeRowsBefore = await page.locator('.dsr-treepopup .dsr-pi__row').count();
  await page.keyboard.type('回调');
  await settle(page);
  const treeRowsAfter = await page.locator('.dsr-treepopup .dsr-pi__row').count();
  assert.ok(treeRowsAfter >= 1 && treeRowsAfter < treeRowsBefore, 'the popup tree search filters the same rows');
  await page.locator('.dsr-treepopup .dsr-pi__search').fill('');
  await page.keyboard.press('Escape');
  await settle(page);
  assert.equal(await page.locator('.dsr-treepopup').count(), 0);
  assert.equal(await page.evaluate(function () { return window.__chromeState.prefs.dockOpen; }), true, 'Esc closes only the popup, not the dock');
  await page.keyboard.press('Alt+Shift+T');
  await settle(page);
  assert.equal(await page.locator('.dsr-treepopup__panel').count(), 1, 'the shortcut toggles the popup back open');
  // Esc with focus outside the search field must still close only the popup:
  // the dock listener sees the popup flag on its latest render.
  await page.evaluate(function () { if (document.activeElement && typeof document.activeElement.blur === 'function') document.activeElement.blur(); });
  await page.keyboard.press('Escape');
  await settle(page);
  assert.equal(await page.locator('.dsr-treepopup').count(), 0);
  assert.equal(await page.evaluate(function () { return window.__chromeState.prefs.dockOpen; }), true, 'Esc with focus outside the tree still leaves the dock open');
  await page.keyboard.press('Alt+Shift+T');
  await settle(page);
  await page.locator('.dsr-treepopup__open').click();
  await settle(page);
  assert.equal(await page.locator('.dsr-treepopup').count(), 0);
  assert.equal(await page.evaluate(function () { return window.__chromeState.tree.sessionId; }), 's1');
  console.log('PASS session tree popup: Alt+Shift+T opens the real tree, search works, Esc closes, sidebar hand-off');

  /* board drag reorder lives in the dock now: the board itself has no chrome */
  await open('mode=split');
  assert.equal(await page.locator('.dsr-split__grid').count(), 1);
  assert.equal(await page.locator('[data-dsr-pane]').count(), 3);
  assert.equal(await page.locator('.dsr-split-pane [data-native-factory="conversation.content"][data-conversation-variant="embedded"]').count(), 3);
  assert.equal(await page.locator('.dsr-split-pane__feed, .dsr-split-turn').count(), 0);
  console.log('PASS split board: dividers only, every pane is the host embedded conversation');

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
