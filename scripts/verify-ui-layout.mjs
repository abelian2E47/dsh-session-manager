#!/usr/bin/env node
// Run after npm run harness. Only synthetic chrome-harness sessions are mounted.
// DSR_UI_SHOTS=1 records review images under .local/ui-checks, never in the package.
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { withFixtureBrowser, settle } from './browser-fixtures.mjs';

const root = path.resolve(import.meta.dirname, '..');
const base = pathToFileURL(path.join(root, 'test/chrome-harness.html')).href;
await withFixtureBrowser(async ({ context }) => {
  const page = context.pages()[0];
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const open = async (query, width, height = 820) => {
    await page.setViewportSize({ width, height });
    await page.goto(base + '?mode=' + query);
    await page.locator('#root > *').first().waitFor();
    await settle(page);
  };
  const shot = async (name, selector) => {
    if (process.env.DSR_UI_SHOTS !== '1') return;
    const target = selector ? page.locator(selector).first() : page;
    await target.screenshot({
      path: path.join(root, '.local/ui-checks', name + '.png'),
      animations: 'disabled', scale: 'css',
    });
  };
  const fits = async selector => {
    const nodes = page.locator(selector);
    assert.ok(await nodes.count(), 'expected ' + selector);
    const clipped = await nodes.evaluateAll(items => items
      .filter(el => el.clientWidth && el.scrollWidth > el.clientWidth + 1)
      .map(el => [el.className, el.clientWidth, el.scrollWidth]));
    assert.deepEqual(clipped, [], selector + ' horizontal overflow: ' + JSON.stringify(clipped));
  };
  const focusedPane = async id => {
    assert.equal(await page.locator('.dsr-split-pane.is-focused').getAttribute('data-dsr-pane'), id);
    assert.equal(await page.locator('.dsr-split-pane:focus').getAttribute('aria-current'), 'true');
  };
  const activeRound = () => page.evaluate(() =>
    document.activeElement.closest('.dsr-cv__round')?.dataset.roundIndex);

  await open('all&dock=0&right=0&theme=dark', 1500, 760);
  await page.locator('.dsr-split-pane').first().focus();
  await page.keyboard.press('ArrowRight');
  await focusedPane('s2');
  await page.keyboard.press('End');
  await focusedPane('s3');
  await shot('split-keyboard');
  await page.keyboard.press('Enter');
  await settle(page);
  assert.equal(await page.locator('.dsr-split-pane').count(), 1);
  await page.keyboard.press('Escape');
  await settle(page);
  assert.equal(await page.locator('.dsr-split-pane').count(), 3);
  await focusedPane('s3');
  // A real composer is a descendant: the pane must not swallow its editing keys.
  await page.locator('.dsr-split-pane.is-focused .dsr-split-pane__slot').evaluate(slot => {
    const input = document.createElement('textarea');
    slot.appendChild(input);
    input.focus();
  });
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Enter');
  assert.equal(await page.locator('textarea:focus').inputValue(), '\n');
  assert.equal(await page.locator('.dsr-split-pane').count(), 3);
  const divider = page.locator('.dsr-split__divider').first();
  const percent = () => divider.getAttribute('aria-valuenow');
  const initial = await percent();
  await divider.press('ArrowRight');
  assert.ok(Number(await percent()) > Number(initial));
  await divider.press('Enter');
  assert.equal(await percent(), initial);
  const box = await divider.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 70, box.y + box.height / 2);
  await divider.dispatchEvent('pointercancel', { pointerId: 1 });
  await page.mouse.up();
  assert.equal(await percent(), initial, 'cancelled drag must not commit');
  await open('all', 1280, 800);
  const at = index => page.locator('.dsr-split-pane').nth(index).boundingBox();
  const first = await at(0), second = await at(1), last = await at(2);
  assert.equal(first.y, second.y, 'host sidebar must not reserve the dock twice');
  assert.ok(last.y > second.y && last.width >= first.width + second.width,
    'a lone last pane can occupy the remaining row');
  const handle = page.locator('.dsr-split__divider:not(.is-h)').first();
  const grip = await handle.boundingBox();
  assert.ok(grip.y + grip.height <= last.y, 'divider must not cross a merged pane');
  await handle.press('ArrowRight');
  await settle(page);
  assert.ok((await at(0)).width > first.width, 'uncovered segment remains draggable');
  assert.equal((await at(2)).width, last.width, 'merged pane stays whole when another row resizes');
  await handle.press('Enter');
  await settle(page);
  await shot('split-sidebar');
  await page.setViewportSize({ width: 900, height: 800 });
  await settle(page);
  await settle(page);
  assert.ok((await at(0)).x + (await at(0)).width <= (await page.locator('.dsr-ws-dock').boundingBox()).x,
    'dock must not obscure the composer where there is room to stack');
  await page.locator('.dsr-split-pane').first().evaluate(pane => {
    const input = () => pane.appendChild(document.createElement('textarea'));
    input();
    const editor = input();
    editor.id = 'second-editor';
    editor.focus();
  });
  await settle(page);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'second-editor', 'never steal focus inside a session');
  await open('split', 760, 720);
  await page.locator('.dsr-split-pane').first().focus();
  await page.keyboard.press('ArrowDown');
  await focusedPane('s2');
  console.log('PASS split: arrows, solo/return, composer keys, divider keyboard reset and cancelled drag');

  await open('tree&rounds=5000&theme=dark', 390, 760);
  const seek = page.locator('.dsr-cv__seek').first();
  const field = seek.locator('input');
  await shot('tree-history', '.dsr-cv');
  await field.fill('5001');
  await field.press('Enter');
  assert.equal(await field.getAttribute('aria-invalid'), 'true');
  assert.equal(await seek.locator('[role=status]').count(), 1);
  for (const number of ['157', '4291']) {
    await field.fill(number);
    await field.press('Enter');
    assert.equal(await activeRound(), number);
    assert.ok(await page.locator('.dsr-cv__round').count() <= 42, 'seek must not grow the live window');
    assert.equal(await page.evaluate(() => window.__roundJump === undefined), true);
  }
  await seek.locator('select').selectOption({ index: 1 });
  assert.equal(await activeRound(), '2');
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.locator('.dsr-cv__roundmain:focus').getAttribute('aria-expanded'), 'true');
  await page.keyboard.press('ArrowLeft');
  assert.equal(await page.locator('.dsr-cv__roundmain:focus').getAttribute('aria-expanded'), 'false');
  await page.keyboard.press('Home');
  assert.equal(await page.locator('.dsr-cv__chev:focus').count(), 1);
  await seek.getByRole('button', { name: '最新一轮' }).click();
  assert.equal(await activeRound(), '5000');
  await fits('.dsr-cv, .dsr-cv__seek');
  await open('tree', 1440);
  await shot('tree', '.dsr-cv');
  // Simulate the same snapshot transition as a cold, paged history read.
  const preview = async loading => {
    await page.evaluate(isPreview => {
      const state = window.__chromeState;
      const read = state.tree.rounds.s1;
      const turns = read.turns.map(turn => ({ ...turn, preview: isPreview }));
      state.tree = { ...state.tree, rounds: { ...state.tree.rounds,
        s1: { ...read, turns, status: isPreview ? 'loading' : 'ready' },
      } };
      window.__chromeController.setPref('treeSubagents', true);
    }, loading);
    await settle(page);
  };
  await preview(true);
  assert.match(await page.locator('.dsr-cv__rounds > [role=status]').first().innerText(), /最近轮次预览/);
  assert.equal(await page.locator('.dsr-cv__seek').count(), 0);
  for (const action of ['.dsr-cv__rewindbtn', '.dsr-cv__forkbtn:not(.dsr-cv__rewindbtn)', '.dsr-cv__jump']) {
    assert.ok(await page.locator(action).first().isDisabled(), action + ' on a temporary preview');
  }
  await shot('tree-preview', '.dsr-cv');
  await preview(false);
  assert.ok(await field.isVisible());
  assert.ok(await page.locator('.dsr-cv__jump').first().isEnabled());
  console.log('PASS tree: 5000 rounds, sparse seek, branch anchor, latest, arrows, temporary read-only preview');

  for (const width of [390, 460, 1280]) {
    await open('tabs', width, 520);
    await fits('.dsr-tabbar__tab');
    const label = page.locator('.dsr-tabbar__tab.is-active .dsr-tabbar__label');
    assert.ok(await label.evaluate(node => node.clientWidth >= 20), 'active title at ' + width);
    await label.locator('..').focus();
    await shot('tabs-' + width, '.dsr-tabbar');
  }
  await open('dock&theme=dark', 306, 670);
  await fits('.dsr-ws-dock__tabs, .dsr-ws-dock__body, .dsr-ws-dock__filter');
  await page.locator('.dsr-ws-search input').focus();
  await shot('dock-small', '.dsr-ws-dock');
  await open('dock', 1440);
  await shot('dock', '.dsr-ws-dock');
  await open('palette&theme=dark', 360, 560);
  await page.locator('.dsr-palette input').fill('@dsh-dev ');
  await settle(page);
  await fits('.dsr-palette__panel, .dsr-palette__foot');
  await shot('palette-scoped', '.dsr-palette__panel');
  await open('settings', 1440);
  await page.getByRole('tab', { name: '归档', exact: true }).click();
  await settle(page);
  await fits('.dsr-settings__tabs, .dsr-settings__body');
  await shot('settings-archive', '.dsr-settings');
  console.log('PASS compact tabs, dock search and navigation, scoped quick open, archive settings');

  // These real shell widths leave ~330, 430, 716 and 1116px for the manager.
  for (const width of [540, 640, 1280, 1680]) {
    await open('manager' + (width === 1680 ? '&theme=dark' : ''), width, 900);
    const tabs = page.locator('.dsr-page__views .dsr-tab');
    assert.equal(await tabs.count(), 6);
    await fits('.dsr-page__views .dsr-tabs, .dsr-page__views .dsr-tab, .dsr-page__head');
    for (let tab = 0; tab < 6; tab++) {
      if (tab !== 0) { await tabs.nth(tab).click(); await settle(page); }
      await fits('.dsr-page__list, .dsr-board__head, .dsr-card__statusline, .dsr-activity__metric');
      if (tab === 0 || (tab === 3 && width === 540)) await shot('manager-' + width + '-' + tab, '.dsr-page');
    }
    await tabs.first().click();
    const eye = page.locator('.dsr-card__headactions .dsr-icon-btn').first();
    await eye.click();
    await settle(page);
    const detail = page.locator('.dsr-page__detail');
    assert.ok(await detail.isVisible(), 'detail open at ' + width);
    if (width <= 1280) {
      assert.ok(await page.locator('.dsr-page__list').isHidden());
      assert.ok(await detail.evaluate(node => node.clientWidth >= node.parentElement.clientWidth - 3),
        'hidden list must not keep a phantom column');
    }
    await page.locator('.dsr-detail').evaluate(node => Promise.all(node.getAnimations().map(animation => animation.finished)));
    await fits('.dsr-detail__head, .dsr-detail__body, .dsr-detail__actions');
    assert.ok(await page.locator('.dsr-detail__actions').evaluate(el => el.getBoundingClientRect().bottom <= innerHeight + 1),
      'long histories must scroll inside the panel, not push its toolbar offscreen');
    if (width === 1680 || width === 540) await shot('manager-detail-' + width, '.dsr-page');
  }
  console.log('PASS all six manager sections and side detail at four widths, light and dark');
  assert.deepEqual(errors, []);
});
