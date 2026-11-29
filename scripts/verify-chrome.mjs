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

  /* split board: the session area with dividers, nothing else */
  await open('mode=split');
  assert.equal(await page.locator('.dsr-split-pane').count(), 3);
  assert.equal(await page.locator('.dsr-split-pane.is-focused').count(), 1);
  assert.equal(await page.locator('.dsr-split__divider').count(), 2);
  // No board chrome was invented: no title bar, no tool strip, no footer, no
  // per-pane header and no picker floating over the conversation.
  for (const gone of ['.dsr-split__head', '.dsr-split__foot', '.dsr-split__tools', '.dsr-split__navdot', '.dsr-split__picker', '.dsr-split-pane__top', '.dsr-split-pane__acts', '.dsr-split-pane__status', '.dsr-split-pane__metrics']) {
    assert.equal(await page.locator(gone).count(), 0, gone + ' must not exist');
  }
  // Wallpaper: the board paints nothing, so the host's own background runs
  // unbroken behind every pane instead of restarting inside each one.
  for (const sel of ['.dsr-split', '.dsr-split__grid', '[data-dsr-pane="s1"]', '[data-dsr-pane="s1"] .dsr-split-pane__slot']) {
    const paint = await page.locator(sel).first().evaluate(function (node) {
      const style = getComputedStyle(node);
      return { bg: style.backgroundColor, img: style.backgroundImage };
    });
    assert.equal(paint.bg, 'rgba(0, 0, 0, 0)', sel + ' must stay transparent');
    assert.equal(paint.img, 'none', sel + ' must not paint its own wallpaper');
  }
  // Custom layout: dragging a divider stores new track ratios, double-clicking it
  // puts the even tracks back.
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
  console.log('PASS split layout: transparent board, divider drag stores ratios, double-click evens them out');
  // Every pane renders the host's reusable conversation factory, not a copy, and
  // a click anywhere in a pane focuses it.
  assert.equal(await page.locator('.dsr-split-pane [data-factory="conversation.content"]').count(), 3);
  assert.match(await page.locator('.dsr-split-pane.is-focused').getAttribute('data-dsr-pane'), /^s2$/);
  await page.locator('[data-dsr-pane="s3"] .dsr-split-pane__slot').click({ position: { x: 40, y: 60 } });
  await settle(page);
  assert.equal(await page.locator('.dsr-split-pane.is-focused').getAttribute('data-dsr-pane'), 's3');
  console.log('PASS split board: three live panes, click focuses the one you clicked');

  /* tab strip: live sessions ride along, pins stay pinnable, rings report state */
  await open('mode=tabs');
  const plan = await page.evaluate(function () {
    return { ids: window.__chromeState.tabIds.slice(), auto: window.__chromeState.autoTabIds.slice() };
  });
  assert.equal(await page.locator('.dsr-tabbar__tab').count(), plan.ids.length);
  assert.equal(await page.locator('.dsr-tabbar__tab.is-active').count(), 1);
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
  console.log('PASS tab strip: live sessions ride along, close unpins, picker re-pins');

  /* dock: active sessions do not require pinning; pinned and archive stay available */
  await open('mode=dock');
  assert.equal(await page.locator('.dsr-ws-dock').count(), 1);
  assert.equal(await page.getByRole('tab', { name: /活跃/ }).getAttribute('aria-selected'), 'true');
  const activeIds = await page.evaluate(function () {
    return window.__chromeState.entries.filter(e => !e.archived && (e.running === true || ['tool', 'approval', 'question'].includes(e.status))).map(e => e.id);
  });
  assert.equal(await page.locator('.dsr-ws-row').count(), activeIds.length);
  const pinBefore = await page.evaluate(() => window.__chromeState.pinnedIds.slice());
  const unpinnedId = activeIds.find(id => !pinBefore.includes(id));
  assert.ok(unpinnedId, 'fixture includes an unpinned active session');
  const activeRow = page.locator('.dsr-ws-row').nth(activeIds.indexOf(unpinnedId));
  assert.equal(await activeRow.getAttribute('draggable'), 'false');
  await activeRow.locator('.dsr-ws-row__main').click();
  await settle(page);
  assert.equal(await page.evaluate(() => window.__chromeState.currentId), unpinnedId);
  assert.deepEqual(await page.evaluate(() => window.__chromeState.pinnedIds), pinBefore);
  await activeRow.getByRole('button', { name: /^固定会话 / }).click();
  await settle(page);
  assert.equal(await page.evaluate(id => window.__chromeState.pinnedIds.includes(id), unpinnedId), true);
  await activeRow.getByRole('button', { name: /^取消固定 / }).click();
  await settle(page);
  assert.equal(await page.locator('.dsr-ws-row').count(), activeIds.length, 'unpinning does not remove active sessions');
  await page.getByRole('tab', { name: /^固定/ }).click();
  await settle(page);
  const pinCount = await page.evaluate(function () { return window.__chromeState.pinnedIds.length; });
  assert.equal(await page.locator('.dsr-ws-row').count(), pinCount);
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
  assert.equal(await page.locator('.dsr-cv__changesbutton').count() >= 1, true);
  assert.match(await page.locator('.dsr-cv__changesbutton').first().innerText(), /\+42/);
  assert.equal(await page.locator('.dsr-diff__file').count(), 0);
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
  await page.getByRole('tab', { name: '归档', exact: true }).click();
  await settle(page);
  assert.equal(await page.locator('.dsr-ws-policy').count(), 1);
  assert.equal(await page.locator('.dsr-ws-switch').count() >= 2, true);
  console.log('PASS settings: four tabs, split rows, archive policy');

  /* switcher: a blurred sheet of cards, live first, then pinned */
  await open('mode=switcher');
  const cards = await page.evaluate(function () { return window.__chromeState.switcher.cards; });
  assert.equal(await page.locator('.dsr-switcher__veil').count(), 1, 'the backdrop is its own layer so the page behind it blurs');
  assert.equal(await page.locator('.dsr-scard').count(), cards.length);
  // Left to right, top to bottom: every live card before the first pinned one.
  const sections = await page.evaluate(function () {
    return [...document.querySelectorAll('.dsr-scard')].map(function (node) { return node.dataset.pinned; });
  });
  assert.equal(sections.indexOf('true') < 0 || sections.lastIndexOf('false') < sections.indexOf('true'), true);
  assert.equal(await page.locator('.dsr-scard__section').count(), 2, 'the grid is headed "active" then "pinned"');
  // One highlight, and it follows the keyboard.
  assert.equal(await page.locator('.dsr-scard.is-active').count(), 1);
  const firstKey = await page.evaluate(function () { return window.__chromeState.switcher.cards[window.__chromeState.switcher.index].id; });
  await page.keyboard.press('ArrowRight');
  await settle(page);
  const secondKey = await page.evaluate(function () { return window.__chromeState.switcher.cards[window.__chromeState.switcher.index].id; });
  assert.notEqual(secondKey, firstKey, 'the arrow keys walk the cards');
  assert.equal(await page.locator('.dsr-scard.is-active .dsr-scard__name').count(), 1);
  // Only the title, the round's clock, the tokens and the rounds - plus the lamp.
  const card = page.locator('.dsr-scard').first();
  assert.equal(await card.locator('.dsr-scard__fact').count(), 3);
  assert.equal(await card.locator('.dsr-scard__lamp').count(), 1);
  assert.equal(await page.locator('.dsr-scard[data-ring="run"] .dsr-scard__lamp').count() > 0, true);
  assert.equal(await page.locator('.dsr-scard[data-ring="stalled"]').count(), 1);
  assert.equal(await page.locator('.dsr-scard[data-ring="review"]').count(), 1);
  // A digit is a direct hit: the sheet closes and that session becomes current.
  const third = cards[2].id;
  await page.keyboard.press('3');
  await settle(page);
  assert.equal(await page.locator('.dsr-scard').count(), 0, 'picking a card closes the sheet');
  assert.equal(await page.evaluate(function () { return window.__chromeState.currentId; }), third);
  console.log('PASS switcher: blurred sheet, live-first order, one highlight, title/clock/tokens/rounds');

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
  for (const query of ['mode=split', 'mode=tree', 'mode=rollback', 'mode=switcher', 'mode=relay', 'mode=pinfab']) {
    await open(query);
    assert.equal(await page.evaluate(function () { return document.documentElement.scrollWidth > window.innerWidth + 1; }), false, query + ' must not scroll sideways');
  }
  console.log('PASS narrow viewport: no horizontal overflow');

  assert.deepEqual([...new Set(errors)], []);
  console.log('no page errors');
});