#!/usr/bin/env node
/**
 * UI smoke: run after build-client and build-chrome-harness. Mount the published
 * main slot on synthetic session rows. All Host I/O ends in the fixtures below.
 * Set WF_SHOTS=1 for screenshots under test/tmp.
 */
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { withFixtureBrowser, settle } from './browser-fixtures.mjs';

const root = path.resolve(import.meta.dirname, '..');
const fixture = pathToFileURL(path.join(root, 'test/chrome-harness.html')).href;
function mountWorkflow() {
  const noop = () => {};
  const registrations = new Map(), sent = [], logs = new Map(), cleanup = [];
  const observable = value => ({ getSnapshot: () => value, subscribe: () => noop });
  const rows = ['拆分验收项', '实现核心接口', '回归检查', '复查边界条件', '发布说明', '只读轨迹', '已归档'];
  const byId = Object.fromEntries(rows.map((title, i) => {
    const id = 's' + (i + 1);
    return [id, { title, id, running: false, updatedAt: Date.now(), origin: i === 5 ? 'subagent' : 'session' }];
  }));
  const list = { phase: 'ready', ids: Object.keys(byId), byId };
  const mod = window.__dshDef.factory(name => name === 'react' ? React : ReactDOM);
  mod.apply({
    slots: {
      inject: (_, attach) => attach(),
      register: (reg, slot) => { registrations.set(reg.key || reg.id, slot); return noop; },
    },
    sessions: { list: observable(list), currentMainId: () => null },
    workspaces: { list: observable({ phase: 'ready', items: [{ id: 'demo', title: '示例项目', sessionIds: list.ids }], archivedSessionIds: ['s7'] }) },
    layout: { selectPanel: noop }, uiWorkspace: { openSession: noop }, inject: noop, effect: fn => { cleanup.push(fn()); },
    remote: { session: {
      projections: async () => ({ ok: false }),
      state: async () => ({ ok: true, value: { running: false, pendingInput: [], queue: [] } }),
      events: async ({ address, beforeSeq }) => ({
        ok: true, value: { records: (logs.get(address.sessionId) || []).filter(e => beforeSeq === undefined || e.seq < beforeSeq), hasMore: false },
      }),
      prompt: async request => { sent.push({ id: request.sessionId, text: request.content[0].text }); return { ok: true }; },
    } },
  });
  const main = registrations.get('session-manager')({});
  const controller = main.props.controller;
  const mounted = ReactDOM.createRoot(document.querySelector('#center'));
  mounted.render(main);
  function finish(id, text) {
    const prompt = sent.findLast(row => row.id === id).text;
    const events = logs.get(id) || [], n = events.length;
    events.push(
      { type: 'turn/start', seq: n + 1, data: { turn: n + 1 } },
      { type: 'user/message', seq: n + 2, data: { source: { kind: 'user' }, content: [{ type: 'text', text: prompt }] } },
      { type: 'assistant/message', seq: n + 3, data: { message: { content: [{ type: 'text', text }] } } },
      { type: 'turn/end', seq: n + 4, data: {} },
    );
    logs.set(id, events);
    controller.fireRelays(id, 'done');
  }
  let dock;
  function showDock() {
    if (!dock) {
      const holder = document.createElement('div');
      document.body.appendChild(holder);
      dock = ReactDOM.createRoot(holder);
      dock.render(React.createElement(registrations.get('session-manager.sessiondock'), { controller }));
    }
    controller.setDockOpen(true);
    controller.setDockTab('relay');
  }
  window.demo = { sent, finish, controller, showDock, stop() { dock?.unmount(); mounted.unmount(); cleanup.forEach(fn => fn?.()); } };
}

await withFixtureBrowser(async ({ context }) => {
  const page = context.pages()[0];
  page.setDefaultTimeout(4500);
  const issues = [];
  page.on('pageerror', error => issues.push(error.message));
  page.on('console', message => { if (message.type() === 'error') issues.push(message.text()); });
  await page.route(/^https?:/, route => { issues.push('unexpected network call'); return route.abort(); });
  const button = label => page.getByRole('button', { name: label, exact: true });
  const field = label => page.getByLabel(label, { exact: true });
  const node = index => page.locator('[data-wf-node]').nth(index);
  const edge = index => page.locator('[data-wf-edge]').nth(index);
  const sent = () => page.evaluate(() => window.demo.sent.map(row => row.id));
  const book = () => page.evaluate(() => window.demo.controller.getSnapshot().workflows);
  const snap = async name => {
    if (!process.env.WF_SHOTS) return;
    await settle(page);
    await page.screenshot({ path: path.join(root, 'test/tmp/workflow-' + name + '.png'), animations: 'disabled', scale: 'css' });
  };
  const open = async () => {
    await page.setViewportSize({ width: 1640, height: 970 });
    await page.goto(fixture + '?mode=workflow&right=0');
    await page.evaluate(mountWorkflow);
    await page.getByRole('button', { name: /^接力/ }).click();
    await button('节点工作流').click();
    await node(0).waitFor();
    await settle(page);
  };
  try {
    await open();
    await snap('initial');
    await button('预览校验').click();
    assert.match(await page.locator('.dsr-wf-preview').innerText(), /未绑定会话/);
    assert.equal(await page.locator('.dsr-wf-trace button').count(), 7);
    assert.equal(await button('确认启动').count(), 0);
    assert.deepEqual(await sent(), []);
    await button('关闭预演').click();
    await button('单条接力').click();
    assert.equal(await page.locator('.dsr-mrelay .dsr-ws-primary').count(), 1);
    await button('节点工作流').click();
    await settle(page);
    const card = node(0), box = await card.boundingBox();
    const start = Number.parseFloat(await card.evaluate(el => el.style.top));
    await page.mouse.move(box.x + 32, box.y + 22);
    await page.mouse.down();
    await page.mouse.move(box.x + 32, box.y + 54, { steps: 5 });
    await page.mouse.up();
    assert.ok(Number.parseFloat(await card.evaluate(el => el.style.top)) > start);
    await button('撤销').click();
    assert.equal(Number.parseFloat(await card.evaluate(el => el.style.top)), start);
    await card.focus();
    await page.keyboard.press('ArrowDown');
    assert.equal(Number.parseFloat(await card.evaluate(el => el.style.top)), start + 8);
    await field('工作流名称').fill('接口开发与复核');
    await field('角色').fill('方案拆解');
    await field('职责').fill('明确输入、边界和可验证的验收条件。');
    assert.equal(await field('席位 1').locator('option[value=s6], option[value=s7]').count(), 0);
    await field('席位 1').selectOption('s1');
    await node(1).click();
    assert.equal(await field('席位 1').locator('option[value=s1]').evaluate(el => el.disabled), true);
    await field('席位 1').selectOption('s2');
    await node(2).click();
    await field('Agent 数量').selectOption('2');
    await field('执行方式').selectOption('2');
    await field('席位 1').selectOption('s3');
    await field('席位 2').selectOption('s4');
    await edge(2).click();
    await field('循环总轮数').selectOption('2');
    await field('交接提示').fill('处理上一轮复核意见。');
    await snap('loop');
    await button('保存工作流').click();
    assert.equal((await book())[0].run.status, 'idle');
    assert.equal((await book())[0].nodes[0].y, start + 8);
    assert.equal((await book())[0].nodes[2].parallelism, 2);
    assert.equal((await book())[0].edges[2].rounds, 2);
    assert.deepEqual(await sent(), []);
    await snap('saved');
    await page.evaluate(() => window.demo.stop());
    await open();
    assert.equal(await field('工作流名称').inputValue(), '接口开发与复核');
    assert.equal(await button('确认启动').count(), 0);
    await button('预览与启动').click();
    assert.equal(await page.locator('.dsr-wf-trace button').count(), 7);
    assert.deepEqual(await sent(), []);
    await snap('preview');
    await button('确认启动').click();
    await page.waitForFunction(() => window.demo.sent.length === 1);
    await button('暂停').click();
    assert.equal((await book())[0].run.status, 'paused');
    await button('继续').click();
    await page.evaluate(() => window.demo.finish('s1', '已拆分'));
    await page.waitForFunction(() => window.demo.sent.length === 2);
    await page.evaluate(() => window.demo.finish('s2', '已实现'));
    await page.waitForFunction(() => window.demo.sent.length === 4);
    assert.deepEqual(await sent(), ['s1', 's2', 's3', 's4']);
    await snap('parallel');
    await page.evaluate(() => { window.demo.finish('s4', '需要修正'); window.demo.finish('s3', '检查完成'); });
    await page.waitForFunction(() => window.demo.sent.length === 5);
    assert.equal((await book())[0].run.visit, 2);
    assert.match(await page.evaluate(() => window.demo.sent.at(-1).text), /处理上一轮复核意见/);
    await button('停止交接').click();
    assert.equal((await book())[0].run.status, 'stopped');
    await button('重置并编辑').click();
    await button('确认').click();
    assert.equal((await book())[0].run.status, 'idle');
    assert.equal((await book())[0].run.hops, 0);
    assert.equal((await sent()).length, 5);
    console.log('PASS actual main slot: preview, drag, keyboard, save, reload, start, pause/resume, parallel, loop, stop/reset');
    const countBefore = (await sent()).length;
    await button('预览与启动').click();
    await field('工作流名称').fill('条件分派');
    assert.equal(await button('确认启动').count(), 0, 'editing invalidates a prior confirmation');
    await field('新建工作流').selectOption('blank');
    await button('取消').click();
    await button('单条接力').click();
    await button('节点工作流').click();
    assert.equal(await field('工作流名称').inputValue(), '条件分派');
    await node(2).click();
    await button('添加节点').click();
    await field('角色').fill('交付');
    await field('职责').fill('汇总交付内容与复查结果。');
    await field('席位 1').selectOption('s5');
    await field('交接时机').selectOption('review');
    const endId = await node(3).getAttribute('data-wf-node');
    assert.equal(await edge(3).count(), 1, 'new node follows a terminal by default');
    await node(0).click();
    await button('新增连线').click();
    await field('终点').selectOption(endId);
    await field('匹配方式').selectOption('contains');
    await field('匹配内容').fill('PASS');
    await node(0).click();
    await button('新增连线').click();
    await field('匹配方式').selectOption('equals');
    await field('匹配内容').fill('pass now');
    await button('提前').click();
    assert.match(await edge(4).innerText(), /pass now/);
    await button('推后').click();
    assert.match(await edge(4).innerText(), /PASS/);
    await button('删除连线').click();
    assert.equal(await page.locator('[data-wf-edge]').count(), 5);
    await button('撤销').click();
    assert.equal(await page.locator('[data-wf-edge]').count(), 6);
    await button('重做').click();
    await button('保存工作流').click();
    assert.equal((await book())[0].edges.at(-1).match.value, 'PASS');
    await page.evaluate(() => { document.body.dataset.dsDarkTheme = ''; });
    await page.locator('.dsr-page__list').evaluate(el => el.scrollTop = 0);
    await snap('dark');
    const widths = [960, 620, 300];
    for (const width of widths) {
      await page.evaluate(w => {
        const list = document.querySelector('.dsr-page__list');
        list.style.width = w + 'px';
        list.scrollTop = 0;
        list.querySelector('.dsr-wf-canvas').scrollTop = 0;
      }, width);
      await settle(page);
      await snap('w' + width);
      const overflow = await page.evaluate(() => {
        return ['.dsr-page__list', '.dsr-wf', '.dsr-wf-bar', '.dsr-wf-titlebar', '.dsr-wf-inspector'].map(selector => {
          const el = document.querySelector(selector);
          return [selector, el.scrollWidth - el.clientWidth];
        }).filter(([, value]) => value > 1);
      });
      assert.deepEqual(overflow, [], 'no outer horizontal overflow at ' + width);
    }
    await page.locator('.dsr-page__list').evaluate(el => { el.style.width = ''; });
    await button('预览与启动').click();
    assert.equal((await sent()).length, countBefore, 'no dispatch during configuration');
    await button('确认启动').click();
    await page.waitForFunction(count => window.demo.sent.length === count + 1, countBefore);
    await page.evaluate(() => window.demo.finish('s1', 'pass now'));
    await page.waitForFunction(count => window.demo.sent.length === count + 2, countBefore);
    assert.deepEqual((await sent()).slice(-2), ['s1', 's5']);
    await page.evaluate(() => window.demo.finish('s5', '已汇总'));
    await button('打开席位 1 并交接').waitFor();
    assert.equal((await book())[0].run.phase, 'review');
    await button('打开席位 1 并交接').click();
    await page.waitForFunction(() => window.demo.controller.getSnapshot().workflows[0].run.status === 'done');
    assert.equal((await sent()).length, countBefore + 2);
    await button('复制为新工作流').click();
    assert.match(await field('工作流名称').inputValue(), /副本/);
    await field('新建工作流').selectOption('parallel');
    await node(1).click();
    assert.equal(await field('执行方式').inputValue(), '2');
    await field('新建工作流').selectOption('blank');
    assert.equal(await page.locator('[data-wf-node]').count(), 1);
    await field('切换工作流').selectOption((await book())[0].id);
    await button('删除工作流').click();
    await button('确认').click();
    assert.equal((await book()).length, 0);
    console.log('PASS condition routing, review, edit guards, templates, dark and narrow surfaces');
    await button('单条接力').click();
    await page.evaluate(() => window.demo.showDock());
    await page.locator('.dsr-ws-sectionhead').getByRole('button', { name: '节点工作流' }).click();
    await page.locator('.dsr-wf').waitFor();
    await page.waitForFunction(() => !window.demo.controller.getSnapshot().ui.workflowFocusAt);
    await page.evaluate(() => window.demo.controller.setDockOpen(false));
    await page.getByRole('button', { name: /^雷达/ }).first().click();
    await page.evaluate(() => window.demo.showDock());
    await page.locator('.dsr-ws-sectionhead').getByRole('button', { name: '节点工作流' }).click();
    await page.locator('.dsr-wf').waitFor();
    await page.evaluate(() => window.demo.controller.setDockOpen(false));
    console.log('PASS dock → studio shortcut from relay and radar views');
  } catch (error) {
    await snap('failure');
    console.error(issues, await page.locator('body').innerText().then(text => text.slice(0, 700)));
    throw error;
  } finally {
    await page.evaluate(() => window.demo?.stop());
  }
  assert.deepEqual(issues, []);
});
