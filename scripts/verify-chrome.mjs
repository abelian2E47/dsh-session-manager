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

  /* split board: native embedded conversations in every pane, only dividers added */
  await open('mode=split');
  assert.equal(await page.locator('.dsr-split-pane').count(), 3);
  assert.equal(await page.locator('.dsr-split-pane.is-focused').count(), 1);
  assert.equal(await page.locator('.dsr-split__divider').count(), 2);
  // No board chrome was invented: no title bar, tool strip, footer or picker.
  for (const gone of ['.dsr-split__head', '.dsr-split__foot', '.dsr-split__tools', '.dsr-split__navdot', '.dsr-split__picker', '.dsr-split-pane__top', '.dsr-split-pane__acts', '.dsr-split-pane__status', '.dsr-split-pane__metrics']) {
    assert.equal(await page.locator(gone).count(), 0, gone + ' must not exist');
  }
  // The old custom feed is gone for good. Every pane mounts the host's embedded
  // conversation factory, with its own retained reference and conversation facet.
  assert.equal(await page.locator('[data-native-factory="conversation.content"][data-conversation-variant="embedded"]').count(), 3);
  assert.equal(await page.locator('.dsr-split-pane__feed, .dsr-split-turn, .dsr-split-pane__empty').count(), 0, 'no custom transcript or collapsed-message cards');
  assert.equal(await page.locator('.dsr-split-pane__notice').count(), 0, 'native panes mounted without a fallback notice');
  assert.equal(await page.locator('.dsr-split-pane .chrome-fake-conv__line').count(), 9, 'native message rows are present');
  assert.equal(await page.locator('.dsr-split-pane .chrome-fake-conv__tool').count(), 3, 'native tool rows are present');
  assert.equal(await page.locator('.dsr-split-pane [data-composer-seat]').count(), 3, 'each pane keeps the native composer');
  const nativeCalls = await page.evaluate(function () { return window.__nativeFactoryCalls; });
  assert.deepEqual(nativeCalls.map(function (call) { return call.session; }).sort(), ['s1', 's2', 's3']);
  assert.equal(nativeCalls.every(function (call) { return call.name === 'conversation.content' && call.variant === 'embedded' && call.phase === 'active'; }), true);
  const retained = await page.evaluate(function () { return window.__chromeState.retainCalls; });
  for (const id of ['s1', 's2', 's3']) {
    const call = retained.find(function (item) { return item.id === id; });
    assert.ok(call, id + ' must be retained by its pane');
    assert.deepEqual(call.options, { source: 'sessionSplit', facets: { conversation: true } });
  }
  // The pane paints the native base surface instead of plugin-specific cards.
  const surface = await page.locator('[data-dsr-pane="s1"]').evaluate(function (node) {
    return { bg: getComputedStyle(node).backgroundColor, img: getComputedStyle(node).backgroundImage };
  });
  assert.notEqual(surface.bg, 'rgba(0, 0, 0, 0)', 'the pane carries the native theme surface');
  assert.equal(surface.img, 'none');
  // Dragging a native split divider stores new track ratios; double-click evens them out.
  const trackCols = function () {
    return page.locator('.dsr-split__grid').evaluate(function (node) {
      return getComputedStyle(node).getPropertyValue('--dsr-track-cols').trim();
    });
  };
  const even = await trackCols();
  const dividerBox = await page.locator('.dsr-split__divider').first().boundingBox();
  await page.mouse.move(dividerBox.x + dividerBox.width / 2, dividerBox.y + dividerBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(dividerBox.x + dividerBox.width / 2 + 90, dividerBox.y + dividerBox.height / 2, { steps: 8 });
  await page.mouse.up();
  await settle(page);
  assert.notEqual(await trackCols(), even, 'dragging a divider must resize the tracks');
  assert.equal(await page.evaluate(function () { return window.__chromeState.split.colRatios.length; }), 3);
  await page.locator('.dsr-split__divider').first().dblclick();
  await settle(page);
  assert.equal(await trackCols(), even);
  console.log('PASS split layout: native panes, per-session conversation facet, divider drag and reset');
  // Clicking anywhere inside a native pane focuses that pane without replacing its conversation.
  assert.match(await page.locator('.dsr-split-pane.is-focused').getAttribute('data-dsr-pane'), /^s2$/);
  await page.locator('[data-dsr-pane="s3"] .chrome-fake-conv').click({ position: { x: 40, y: 60 } });
  await settle(page);
  assert.equal(await page.locator('.dsr-split-pane.is-focused').getAttribute('data-dsr-pane'), 's3');
  assert.equal(await page.locator('[data-dsr-pane="s3"] [data-native-factory="conversation.content"]').count(), 1);
  console.log('PASS split board: three native conversations, click focuses the one you clicked');

  /* tab strip: one bar, switched between the pin list and the active list */
  await open('mode=tabs');
  assert.equal(await page.locator('.dsr-tabbar__mode').getAttribute('data-tab-mode'), 'pinned');
  let plan = await page.evaluate(function () {
    return { ids: window.__chromeState.tabIds.slice(), auto: window.__chromeState.autoTabIds.slice() };
  });
  assert.equal(await page.locator('.dsr-tabbar__tab').count(), plan.ids.length);
  assert.equal(await page.locator('.dsr-tabbar__tab.is-active').count(), 1);
  // Switch with the manual button; active sessions (pinned or not, never
  // subagents) fill the same single row.
  await page.locator('.dsr-tabbar__mode').click();
  await settle(page);
  assert.equal(await page.locator('.dsr-tabbar__mode').getAttribute('data-tab-mode'), 'active');
  plan = await page.evaluate(function () {
    return { ids: window.__chromeState.tabIds.slice(), auto: window.__chromeState.autoTabIds.slice() };
  });
  assert.equal(await page.locator('.dsr-tabbar__tab').count(), plan.ids.length);
  assert.ok(plan.ids.length > 0);
  // A live session is on the strip without being pinned, and it cannot be closed.
  assert.equal(plan.auto.length > 0, true);
  assert.equal(await page.locator('.dsr-tabbar__tab.is-auto').count(), plan.auto.length);
  assert.equal(await page.locator('.dsr-tabbar__tab.is-auto .dsr-tabbar__close').count(), 0);
  // Green light while it works, red once a tool call runs long, amber ring for a
  // round nobody has reviewed yet.
  assert.equal(await page.locator('.dsr-tabbar__tab[data-ring="run"] .dsr-tabbar__live').count() > 0, true);
  assert.equal(await page.locator('.dsr-tabbar__tab[data-ring="stalled"]').count(), 1);
  assert.equal(await page.locator('.dsr-tabbar__tab[data-ring="review"] .dsr-tabbar__badge').count(), 1);
  const pinnedBefore = await page.evaluate(function () { return window.__chromeState.pinnedIds.slice(); });
  const closable = page.locator('.dsr-tabbar__tab:not(.is-auto)').first();
  const closingId = await closable.locator('.dsr-tabbar__label').innerText();
  await closable.locator('.dsr-tabbar__close').click({ force: true });
  await settle(page);
  const pinnedAfter = await page.evaluate(function () { return window.__chromeState.pinnedIds.slice(); });
  assert.equal(pinnedAfter.length, pinnedBefore.length - 1, 'closing a tab unpins ' + closingId);
  assert.equal(await page.locator('.dsr-tabbar__tab').count(), plan.ids.length, 'a live session keeps its tab');
  await page.locator('.dsr-tabbar__add').click();
  assert.equal(await page.locator('.dsr-tabbar__pickrow').count() > 0, true);
  await page.locator('.dsr-tabbar__pickrow').first().click();
  await settle(page);
  assert.equal((await page.evaluate(function () { return window.__chromeState.pinnedIds; })).length, pinnedBefore.length);
  assert.equal(await page.evaluate(function () { return window.__chromeState.tabMode; }), 'pinned', 'picking a pin shows the pin list');
  console.log('PASS tab strip: one row switches pinned/active, close unpins, picker shows the new pin');

  /* dock: one switchable session list shares the tab bar's pinned/active mode */
  await open('mode=dock');
  assert.equal(await page.locator('.dsr-ws-dock').count(), 1);
  assert.equal(await page.getByRole('tab').count(), 4);
  assert.equal(await page.getByRole('tab', { name: /会话/ }).getAttribute('aria-selected'), 'true');
  assert.equal(await page.locator('.dsr-ws-modebtn').getAttribute('data-tab-mode'), 'pinned');
  assert.equal(await page.locator('.dsr-ws-grouphead').count(), 1);
  assert.match(await page.locator('.dsr-ws-grouphead').innerText(), /置顶会话/);
  assert.equal(await page.locator('.dsr-ws-row[draggable="true"]').count(), await page.locator('.dsr-ws-row').count());
  // Manual switch to the active list: one row, no duplicates, no drag handles.
  await page.locator('.dsr-ws-modebtn').click();
  await settle(page);
  assert.equal(await page.locator('.dsr-ws-modebtn').getAttribute('data-tab-mode'), 'active');
  assert.match(await page.locator('.dsr-ws-grouphead').innerText(), /活跃会话/);
  assert.equal(await page.locator('.dsr-ws-row[draggable="true"]').count(), 0);
  const dockIds = await page.evaluate(function () {
    return window.__chromeState.entries
      .filter(e => !e.archived && e.origin !== 'subagent' && (e.running === true || ['tool', 'approval', 'question'].includes(e.status) || e.unread === true))
      .map(e => e.id);
  });
  assert.equal(await page.locator('.dsr-ws-row').count(), dockIds.length);
  const pinBefore = await page.evaluate(() => window.__chromeState.pinnedIds.slice());
  const unpinnedId = dockIds.find(id => !pinBefore.includes(id));
  assert.ok(unpinnedId, 'fixture includes an unpinned active session');
  const unpinnedTitle = await page.evaluate(id => window.__chromeState.entries.find(e => e.id === id).title, unpinnedId);
  const liveRow = page.locator('.dsr-ws-row').filter({ hasText: unpinnedTitle }).first();
  await liveRow.locator('.dsr-ws-row__main').click();
  await settle(page);
  assert.equal(await page.evaluate(() => window.__chromeState.currentId), unpinnedId);
  assert.deepEqual(await page.evaluate(() => window.__chromeState.pinnedIds), pinBefore);
  await liveRow.getByRole('button', { name: /^固定会话 / }).click();
  await settle(page);
  assert.equal(await page.evaluate(id => window.__chromeState.pinnedIds.includes(id), unpinnedId), true);
  assert.equal(await page.locator('.dsr-ws-row').count(), dockIds.length, 'pinning never duplicates a row');
  await liveRow.getByRole('button', { name: /^取消固定 / }).click();
  await settle(page);
  assert.deepEqual(await page.evaluate(() => window.__chromeState.pinnedIds), pinBefore);
  // Filter and chips narrow the same active list; tab counts stay whole.
  const search = page.locator('.dsr-ws-search input');
  await search.fill('zzz-no-such-session');
  await settle(page);
  assert.equal(await page.locator('.dsr-ws-row').count(), 0);
  assert.match(await page.locator('.dsr-ws-empty').innerText(), /没有匹配的会话/);
  await page.locator('.dsr-ws-search__clear').click();
  await settle(page);
  assert.equal(await page.locator('.dsr-ws-row').count(), dockIds.length);
  await page.getByRole('button', { name: '在跑', exact: true }).click();
  await settle(page);
  assert.ok(await page.locator('.dsr-ws-row').count() <= dockIds.length);
  await page.getByRole('button', { name: '全部', exact: true }).click();
  await settle(page);
  // The header folds the list away; Alt+T switches the same list back to pins.
  await page.locator('.dsr-ws-grouphead__btn').first().click();
  await settle(page);
  assert.equal(await page.locator('.dsr-ws-row').count(), 0);
  await page.locator('.dsr-ws-grouphead__btn').first().click();
  await page.keyboard.press('Alt+t');
  await settle(page);
  assert.equal(await page.locator('.dsr-ws-modebtn').getAttribute('data-tab-mode'), 'pinned');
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
  console.log('PASS dock: one sessions page, pinned/active switched by button and Alt+T, filter, chips, fold, archive policy');

  /* tree: prompt/final-reply rows, active leaf, filter, fold, bookmark and rewind */
  await open('mode=tree');
  assert.ok(await page.locator('.dsr-pi__row').count() >= 6);
  assert.equal(await page.locator('.dsr-pi__row.is-leaf').count(), 1);
  assert.equal(await page.locator('.dsr-pi__row.is-user').count() >= 3, true);
  assert.match(await page.locator('.dsr-pi__tree').innerText(), /线上问题/);
  assert.equal(await page.locator('.dsr-pi__row.is-tool').count(), 0, 'tool calls are never tree rows');
  const beforeFold = await page.locator('.dsr-pi__row').count();
  await page.locator('.dsr-pi__fold').first().click();
  await settle(page);
  assert.ok(await page.locator('.dsr-pi__row').count() < beforeFold, 'fold hides descendants');
  await page.locator('.dsr-pi__fold').first().click();
  await settle(page);
  await page.locator('.dsr-pi__filter').selectOption('user-only');
  await settle(page);
  assert.equal(await page.locator('.dsr-pi__row.is-user').count(), await page.locator('.dsr-pi__row').count());
  await page.locator('.dsr-pi__filter').selectOption('default');
  await page.locator('.dsr-pi__search').fill('回调');
  await settle(page);
  assert.ok(await page.locator('.dsr-pi__row').count() >= 1);
  await page.locator('.dsr-pi__search').fill('');
  await settle(page);
  await page.locator('.dsr-pi__act[aria-label^="编辑书签"]').first().click();
  await page.locator('.dsr-pi__editor input').fill('检查点 A');
  await page.locator('.dsr-pi__editor input').press('Enter');
  await settle(page);
  assert.match(await page.locator('.dsr-pi__tree').innerText(), /\[检查点 A\]/);
  await page.locator('.dsr-pi__act.is-rewind').first().click();
  await page.waitForFunction(function () { return window.__rewindFromNode !== undefined; });
  assert.match(await page.locator('.dsr-pi__legend').innerText(), /书签仅保存在本机/);
  assert.match(await page.locator('.dsr-pi__legend').innerText(), /只显示提问与每轮最终回复/);

  /* git tree: commits, expand diff, guarded restore confirmation, opt-out and opt-in */
  await open('mode=git');
  assert.equal(await page.locator('.dsr-git__node').count(), 3);
  assert.match(await page.locator('.dsr-git__bar').innerText(), /main/);
  assert.match(await page.locator('.dsr-git__isolated').innerText(), /工作区 \.git 保持独立/);
  await page.locator('.dsr-git__summary').first().click();
  await settle(page);
  assert.equal(await page.locator('.dsr-git__file').count(), 2);
  assert.match(await page.locator('.dsr-git__diff').innerText(), /PiTreeView/);
  await page.locator('.dsr-git__restore .dsr-ws-primary').click();
  await settle(page);
  assert.match(await page.locator('.dsr-git__confirm').innerText(), /自动备份/);
  assert.equal(await page.evaluate(function () { return window.__gitRestore !== undefined; }), false, 'restore waits for confirmation');
  await page.locator('.dsr-git__confirm .dsr-ws-primary').click();
  await page.waitForFunction(function () { return window.__gitRestore !== undefined; });
  assert.equal(await page.evaluate(function () { return window.__gitRestore.commit; }), '9f3c2d1a4b5c6d7e8f901234567890abcdef1234');
  await page.locator('.dsr-git__toggle').click();
  await settle(page);
  assert.match(await page.locator('.dsr-git__intro').innerText(), /启用后会在 DSH 数据目录新建/);
  await page.locator('.dsr-git__intro .dsr-ws-primary').click();
  await settle(page);
  assert.equal(await page.evaluate(function () { return window.__chromeState.git.workspaces['ws:s1'].enabled; }), true);
  console.log('PASS conversation tree + git tree: filters, fold, bookmarks, rewind, restore confirmation, workspace opt-in');

  /* tree: sub-agent traces get their own section with a show/hide checkbox */
  await open('mode=tree');
  const traces = page.locator('[data-dsr-subagents]');
  assert.equal(await traces.count(), 1);
  assert.match(await traces.innerText(), /子代理工作轨迹/);
  assert.equal(await traces.locator('.dsr-cv__traceshow input').isChecked(), true);
  await traces.locator('.dsr-cv__traceshow').click();
  await settle(page);
  assert.equal(await page.evaluate(function () { return window.__chromeState.prefs.treeSubagents; }), false);
  assert.match(await page.locator('[data-dsr-subagents]').innerText(), /子代理轨迹已隐藏/);
  console.log('PASS sub-agent traces: own section, checkbox hides them');

  /* settings: four tabs, the split and archive sections render their controls */
  await open('mode=settings');
  assert.equal(await page.getByRole('tab').count(), 4);
  await page.getByRole('tab', { name: '分屏', exact: true }).click();
  await settle(page);
  assert.ok(await page.locator('.dsr-ws-settingrow').count() >= 6);
  // The board never folds the workspace column any more, so the old auto-fold
  // switch is gone and the layout row says so.
  assert.equal(await page.locator('.dsr-ws-settingrow').filter({ hasText: '收起会话栏' }).count(), 0);
  assert.match(await page.locator('.dsr-ws-settingrow').filter({ hasText: '自定义布局' }).innerText(), /分隔条/);
  assert.match(await page.locator('.dsr-ws-settingrow').filter({ hasText: '固定当前会话按钮' }).innerText(), /右下角/);
  assert.equal(await page.locator('.dsr-ws-settingrow').filter({ hasText: '默认窗格数' }).count(), 1);
  assert.equal(await page.locator('.dsr-ws-settingrow').filter({ hasText: '默认布局' }).locator('select').count(), 1);
  assert.match(await page.locator('.dsr-ws-settingrow').filter({ hasText: '默认布局' }).locator('select').innerText(), /三栏并排/);
  await page.getByRole('tab', { name: '归档', exact: true }).click();
  await settle(page);
  assert.equal(await page.locator('.dsr-ws-policy').count(), 1);
  assert.equal(await page.locator('.dsr-ws-switch').count() >= 2, true);
  console.log('PASS settings: four tabs, split rows, archive policy');

  /* pin button: one click keeps or drops the session you are in */
  await open('mode=pinfab');
  const fab = page.locator('.dsr-pinfab');
  assert.equal(await fab.count(), 1);
  const current = await page.evaluate(function () { return window.__chromeState.currentId; });
  const pinTotal = await page.evaluate(function () { return window.__chromeState.pinnedIds.length; });
  const startedPinned = await page.evaluate(function (id) { return window.__chromeState.pinnedIds.includes(id); }, current);
  assert.equal((await page.locator('.dsr-pinfab__badge').innerText()).trim(), String(pinTotal));
  assert.equal(await fab.getAttribute('data-pinned'), startedPinned ? 'true' : 'false');
  assert.match(await fab.getAttribute('title'), startedPinned ? /取消固定/ : /固定当前会话/);
  // One click flips it, and the strip's pin list follows in the same beat.
  await fab.click();
  await settle(page);
  const afterPin = !startedPinned;
  assert.equal(await page.locator('.dsr-pinfab').getAttribute('data-pinned'), afterPin ? 'true' : 'false');
  assert.equal(await page.evaluate(function (id) { return window.__chromeState.pinnedIds.includes(id); }, current), afterPin);
  assert.equal(await page.locator('.dsr-pinfab__badge').innerText(), String(afterPin ? pinTotal + 1 : pinTotal - 1));
  await page.locator('.dsr-pinfab').click();
  await settle(page);
  assert.equal(await page.locator('.dsr-pinfab').getAttribute('data-pinned'), startedPinned ? 'true' : 'false');
  assert.equal(await page.evaluate(function (id) { return window.__chromeState.pinnedIds.includes(id); }, current), startedPinned);
  console.log('PASS pin button: one click pins the current session, one click drops it');

  /* quick open: one field over the page, ranked, keyboard-first */
  await open('mode=palette');
  assert.equal(await page.locator('.dsr-palette__panel').count(), 1);
  // Every non-archived session is a candidate; the archived one is not.
  const palettePlan = await page.evaluate(function () {
    return {
      live: window.__chromeState.entries.filter(e => !e.archived).map(e => e.title || e.id),
      archived: window.__chromeState.entries.filter(e => e.archived).map(e => e.title || e.id),
    };
  });
  assert.equal(await page.locator('.dsr-palette__row').count(), palettePlan.live.length);
  const paletteBox = await page.locator('.dsr-palette__list').innerText();
  for (const title of palettePlan.archived) assert.equal(paletteBox.includes(title), false, 'archived sessions stay out: ' + title);
  // The first row is already highlighted, so Enter alone jumps somewhere.
  assert.equal(await page.locator('.dsr-palette__row.is-active').count(), 1);
  const first = await page.locator('.dsr-palette__row').first().innerText();
  // A query taken from the fixture itself, so the check does not depend on
  // which sessions that file happens to carry.
  const probe = await page.evaluate(function () {
    const entry = window.__chromeState.entries.find(item => !item.archived);
    return String(entry.title || entry.id).slice(0, 2);
  });
  await page.locator('.dsr-palette input').fill(probe);
  await settle(page);
  const matches = await page.locator('.dsr-palette__row').count();
  assert.ok(matches >= 1, 'querying ' + probe + ' finds at least one row');
  assert.match(await page.locator('.dsr-palette__foot').innerText(), new RegExp(matches + ' 个匹配'));
  // Arrow keys walk the list, Enter opens the highlighted row and closes the field.
  await page.locator('.dsr-palette input').fill('');
  await settle(page);
  await page.locator('.dsr-palette input').press('ArrowDown');
  await settle(page);
  assert.equal(await page.locator('.dsr-palette__row').nth(1).getAttribute('data-active'), 'true');
  await page.locator('.dsr-palette input').press('Enter');
  await settle(page);
  assert.equal(await page.locator('.dsr-palette').count(), 0, 'opening a session closes the palette');
  const opened = await page.evaluate(function () { return window.__chromeState.currentId; });
  assert.ok(typeof opened === 'string' && opened !== '');
  console.log('PASS quick open: ranked rows without archives, arrows walk, Enter jumps and closes (' + first.trim().slice(0, 12) + '…)');

  /* quick open: @ narrows to one workspace, and Tab completes the picker */
  await open('mode=palette');
  const fixtureWorkspaces = await page.evaluate(function () {
    const seen = [];
    for (const entry of window.__chromeState.entries) {
      if (entry.archived === true) continue;
      const name = entry.workspace || '';
      if (name !== '' && name !== '未分组' && !seen.includes(name)) seen.push(name);
    }
    return seen;
  });
  assert.ok(fixtureWorkspaces.length > 0, 'the fixture carries at least one workspace');
  const field = page.locator('.dsr-palette input');
  await field.fill('@');
  await settle(page);
  assert.equal(await page.locator('.dsr-palette__scope').count() > 0, true, 'typing @ offers the workspaces');
  await field.fill('@' + fixtureWorkspaces[0].slice(0, 2));
  await settle(page);
  assert.equal(await page.locator('.dsr-palette__scope').count() > 0, true, 'a typed prefix narrows the picker');
  await field.press('Tab');
  await settle(page);
  const completed = await field.inputValue();
  assert.match(completed, /^@\S+ +$/, 'Tab completes the scope and leaves a space: ' + completed);
  const scopedWorkspace = completed.trim().slice(1);
  const scopedOk = await page.evaluate(function (name) {
    const byId = new Map(window.__chromeState.entries.map(function (entry) { return [entry.id, entry]; }));
    return [...document.querySelectorAll('.dsr-palette__row')].every(function (node) {
      const entry = byId.get(node.getAttribute('data-session'));
      return entry !== undefined && entry.workspace === name;
    });
  }, scopedWorkspace);
  assert.equal(scopedOk, true, 'every row belongs to @' + scopedWorkspace);
  assert.equal((await page.locator('.dsr-palette__footscope').innerText()).trim(), '@' + scopedWorkspace);
  // A word after the scope searches inside it, so a nonsense word empties it.
  await field.fill(completed + 'zzzz-no-such-word');
  await settle(page);
  assert.equal(await page.locator('.dsr-palette__row').count(), 0);
  assert.match(await page.locator('.dsr-palette__empty').innerText(), /没有匹配/);
  console.log('PASS quick open: @ picks a workspace, Tab completes it, rows and footer stay inside it');

  /* session manager: radar is one section, relay is another */
  await open('mode=manager');
  assert.equal((await page.locator('.dsr-page__title').innerText()).trim(), '会话管理器');
  const sectionNames = await page.locator('.dsr-tab').evaluateAll(function (nodes) {
    return nodes.map(function (node) { return node.textContent.trim().replace(/\d+$/, ''); });
  });
  assert.deepEqual(sectionNames, ['雷达', '工作区', '用量', '统计信息', '搜索', '接力']);
  await page.getByRole('button', { name: /^接力/ }).click();
  await settle(page);
  assert.equal(await page.locator('.dsr-mrelay').count(), 1);
  assert.equal(await page.locator('.dsr-mrelay .dsr-relayrow').count(), 1);
  assert.equal(await page.locator('.dsr-mrelay__logrow').count() > 0, true);
  await page.locator('.dsr-mrelay .dsr-ws-primary').click();
  await settle(page);
  assert.equal(await page.locator('.dsr-relay').count(), 1, 'new relay opens its editor from the manager');
  await page.keyboard.press('Escape');
  await settle(page);
  console.log('PASS manager: one page, radar and relay as sections');

  /* relay: the dock page lists the hand-offs, the editor edits one */
  await open('mode=relay');
  assert.equal(await page.getByRole('tab', { name: /接力/ }).getAttribute('aria-selected'), 'true');
  assert.equal(await page.locator('.dsr-relayrow').count(), 1);
  assert.match(await page.locator('.dsr-relayrow__path').innerText(), /会话雷达插件开发/);
  assert.match(await page.locator('.dsr-ws-relaylog__row').first().innerText(), /第 3 轮 → 模型代写后投递/);
  assert.equal(await page.locator('.dsr-relay').count(), 1);
  assert.match(await page.locator('.dsr-relay__title').innerText(), /编辑会话接力/);
  await page.locator('.dsr-relay__textarea').fill('把色板接到暗色模式上，完成后给我看两张对比图。');
  await page.locator('.dsr-relay__textarea').blur();
  await settle(page);
  await page.getByRole('button', { name: /保存/ }).click();
  await settle(page);
  const saved = await page.evaluate(function () { return window.__chromeState.relays[0].prompt; });
  assert.match(saved, /暗色模式/);
  assert.equal(await page.locator('.dsr-relay').count(), 0);
  console.log('PASS relay: dock page lists hand-offs, editor saves a new prompt');

  /* cards enter the session; the eye opens the side detail */
  await open('mode=manager');
  await page.waitForTimeout(120);
  const entryCard = page.locator('.dsr-card').first();
  const cardId = await entryCard.getAttribute('data-session-id');
  await entryCard.locator('.dsr-card__main').click();
  await page.waitForTimeout(120);
  const afterCard = await page.evaluate(function () { return window.__dsrHarness.snapshot(); });
  assert.equal(afterCard.currentId, cardId, 'clicking a card enters that session');
  assert.equal(await page.locator('.dsr-page__detail').count(), 0, 'a card click does not open the side detail');
  await entryCard.locator('[aria-label="打开侧边详情"]').click();
  await page.waitForTimeout(150);
  const panel = await page.evaluate(function () { return document.querySelector('.dsr-page__detail') !== null; });
  assert.equal(panel, true, 'the eye button still opens the detail panel');
  console.log('PASS cards: the card enters, the eye button opens detail');

  /* narrow viewport: nothing overflows sideways */
  await page.setViewportSize({ width: 390, height: 844 });
  for (const query of ['mode=split', 'mode=tree', 'mode=git', 'mode=palette', 'mode=relay', 'mode=pinfab']) {
    await open(query);
    assert.equal(await page.evaluate(function () { return document.documentElement.scrollWidth > window.innerWidth + 1; }), false, query + ' must not scroll sideways');
  }
  console.log('PASS narrow viewport: no horizontal overflow');

  assert.deepEqual([...new Set(errors)], []);
  console.log('no page errors');
});
