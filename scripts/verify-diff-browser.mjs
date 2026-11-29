import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { withFixtureBrowser, settle } from './browser-fixtures.mjs';
const root = path.resolve(import.meta.dirname, '..');
const base = pathToFileURL(path.join(root, 'test/chrome-harness.html')).href;
const out = path.join(root, '.local/diff-checks');
fs.mkdirSync(out, { recursive: true });
await withFixtureBrowser(async ({ context }) => {
  const page = context.pages()[0];
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  for (const [width, theme] of [[1440, 'light'], [390, 'dark']]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(base + '?mode=tree&diffs=48&theme=' + theme);
    assert.equal(await page.locator('.dsr-cv__request').count() >= 3, true);
    assert.equal(await page.locator('.dsr-cv__say.is-agent').count(), 0);
    assert.equal(await page.locator('.dsr-diff__chip, .dsr-diff__file').count(), 0, 'files remain behind one disclosure button');
    const round = page.locator('.dsr-cv__round').nth(1);
    assert.match(await round.locator('.dsr-cv__metrics').innerText(), /tok/);
    assert.match(await round.locator('.dsr-cv__request').innerText(), /把右侧雷达/);
    assert.match(await round.locator('.dsr-cv__execution').innerText(), /gpt-6.1-sol/);
    assert.match(await round.locator('.dsr-cv__execution').innerText(), /思考：高/);
    assert.match(await round.locator('.dsr-cv__metrics').innerText(), /48 个文件/);
    await round.getByRole('button', { name: '跳转到第 2 轮对话', exact: true }).click();
    assert.equal(await page.evaluate(() => window.__roundJump.turn), 2);
    await round.locator('.dsr-cv__changesbutton').click();
    const list = page.locator('.dsr-cv__rounddetail .dsr-diff__files');
    assert.equal(await list.locator('.dsr-diff__file').count(), 6);
    assert.equal(await list.locator('.dsr-diff__code').count(), 0);
    await list.getByRole('button', { name: /再显示/ }).click();
    assert.equal(await list.locator('.dsr-diff__file').count(), 12);
    assert.equal(await list.locator('.dsr-diff__filehead').nth(6).evaluate(el => el === document.activeElement), true);
    await list.getByRole('button', { name: '收起更多改动', exact: true }).click();
    assert.equal(await list.locator('.dsr-diff__file').count(), 6);
    const search = list.getByRole('searchbox');
    await search.fill('FILE-047');
    assert.equal(await list.locator('.dsr-diff__file').count(), 1);
    assert.match(await list.locator('.dsr-diff__file').innerText(), /file-047/);
    await list.locator('.dsr-diff__filehead').click();
    assert.equal(await list.locator('.dsr-diff__code').count(), 1);
    await list.getByRole('button', { name: '收起列表', exact: true }).click();
    assert.equal(await list.locator('.dsr-diff__file').count(), 0);
    await list.getByRole('button', { name: '展开列表', exact: true }).click();
    assert.equal(await list.locator('.dsr-diff__code').count(), 0, 'folding unmounts line diffs');
    await search.fill('not-found');
    assert.match(await list.innerText(), /没有匹配/);
    await search.fill('');
    assert.equal(await list.locator('.dsr-diff__file').count(), 6);
    await settle(page);
    assert.equal(await page.locator('.dsr-cv').evaluate(el => el.scrollWidth > el.clientWidth + 1), false);
    await list.screenshot({ path: path.join(out, 'diff-' + width + '-' + theme + '.png') });
  }
  // Exercise the real controller's prefix loading and DOM landing, not only the button stub.
  const navigation = await page.evaluate(async () => {
    const main = document.createElement('div');
    main.dataset.slot = 'main.conversation';
    const marker = document.createElement('button');
    marker.dataset.dsrSessionHeader = 's1';
    marker.textContent = '会话标记';
    const node = document.createElement('div');
    node.dataset.chatTurn = '7';
    node.textContent = '轮次定位测试';
    const other = document.createElement('div');
    other.dataset.chatTurn = '7';
    other.textContent = '另一个侧栏会话';
    document.body.prepend(other);
    main.append(marker, node);
    document.body.appendChild(main);
    const Controller = window.__dshDef.factory(name => {
      if (name === 'react') return React;
      if (name === 'react-dom') return ReactDOM;
      throw new Error(name);
    }).__components.RadarController;
    const controller = Object.create(Controller.prototype);
    let loaded = 0;
    let releases = 0;
    Object.assign(controller, {
      disposed: false, openSession() {}, currentMainId: () => 's1',
      setTreeNotice(kind, text) { this.notice = { kind, text }; },
      sessions: { retain: () => ({ ready: Promise.resolve({ session: { loadThrough: async seq => { loaded = seq; } } }), release: () => { releases += 1; } }) },
    });
    const ok = await controller.jumpToRound('s1', 7, 28);
    const focused = document.activeElement === node;
    main.remove();
    other.remove();
    return { ok, loaded, releases, focused };
  });
  assert.deepEqual(navigation, { ok: true, loaded: 28, releases: 1, focused: true });
  assert.deepEqual(errors, []);
  console.log('PASS 48 diffs: initial 6, load 6, fold, case-insensitive path search, no match, lazy line diff, desktop/narrow, no errors');
});
