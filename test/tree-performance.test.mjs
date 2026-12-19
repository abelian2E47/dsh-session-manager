import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

// Exercise the real controller without mounting a GUI or starting its timers.
const source = ['core.mjs', 'workflow.mjs', 'controller.mjs'].map(name => fs.readFileSync(new URL('../src/' + name, import.meta.url), 'utf8').replace(/^export\s+/gm, '')).join('\n');
const Controller = new Function(source + '\nreturn RadarController;')();
const records = Array.from({ length: 120 }, (_, index) => {
  const turn = index + 1;
  const seq = index * 4;
  return [
    { type: 'turn/start', seq: seq + 1, data: { turn } },
    { type: 'user/message', seq: seq + 2, data: { source: { kind: 'user' }, content: [{ type: 'text', text: '问题 ' + turn }] } },
    { type: 'assistant/message', seq: seq + 3, data: { message: { content: [{ type: 'text', text: '回复 ' + turn }] } } },
    { type: 'turn/end', seq: seq + 4, data: {} },
  ];
}).flat();

function fixture() {
  const controller = Object.create(Controller.prototype);
  Object.assign(controller, {
    disposed: false, rows: new Map([['root', { id: 'root', updatedAt: 100, running: false }]]),
    telemetry: new Map(), treeRounds: new Map(), treeLoading: new Map(), treeRefreshing: new Map(),
    treeHydrating: new Map(), treeAccess: new Map(), warmSessions: new Map(),
    workspaceSummaryCache: new Map(), workspaceSummaryPending: new Map(),
    lifetime: new AbortController(), ui: { tree: { sessionId: 'root' }, fork: { status: 'idle' }, rollback: { status: 'idle' } },
    publish() {}, publishSoon() {}, hydrateWorkspaceChanges: async () => {},
    sessions: { fork: async () => 'child', refresh: async () => {} },
    noteBranch() {}, openSession() {}, openTreeIn() {},
  });
  const requests = [];
  controller.remote = { session: { events: async request => {
    requests.push(request);
    const available = records.filter(record => request.beforeSeq === undefined || record.seq < request.beforeSeq);
    return { ok: true, value: { records: available.slice(-80), hasMore: available.length > 80 } };
  } } };
  return { controller, requests };
}

test('returning to an unchanged idle tree reuses the complete cached read', async () => {
  const { controller, requests } = fixture();
  await controller.ensureRounds('root');
  const cold = requests.length;
  for (let visit = 0; visit < 3; visit += 1) await controller.refreshRounds('root');
  console.log('idle tree: cold pages=' + cold + ', return requests=' + (requests.length - cold));
  assert.equal(requests.length, cold, 'returning to the same idle session must not fetch history again');
});

test('a complete cached read carries pi-style entries and refresh stays free', async () => {
  const { controller, requests } = fixture();
  const view = await controller.ensureRounds('root');
  assert.equal(view.nodes.length, 240, 'each user prompt and assistant reply is one tree entry');
  assert.deepEqual(view.nodes.slice(0, 2).map(node => node.role), ['user', 'assistant']);
  requests.length = 0;
  await controller.refreshRounds('root');
  assert.equal(requests.length, 0, 'a complete unchanged cache already carries the whole entry tree');
});

test('concurrent tail refreshes share one request', async () => {
  const { controller, requests } = fixture();
  await controller.ensureRounds('root');
  controller.rows.get('root').running = true;
  requests.length = 0;
  await Promise.all([controller.refreshRounds('root'), controller.refreshRounds('root'), controller.refreshRounds('root')]);
  assert.equal(requests.length, 1);
});

test('an older tail response cannot overwrite a newer full refresh', async () => {
  const { controller } = fixture();
  await controller.ensureRounds('root');
  let finishTail;
  controller.remote.session.events = () => new Promise(resolve => { finishTail = resolve; });
  const tail = controller.refreshRounds('root', { force: true });
  controller.remote.session.events = async () => ({ ok: true, value: { records, hasMore: false } });
  const fresh = await controller.ensureRounds('root', { force: true });
  finishTail({ ok: true, value: { records: records.slice(0, 4), hasMore: false } });
  await tail;
  assert.equal(controller.treeRounds.get('root'), fresh);
});

test('a catalog update invalidates an idle cache with only a tail read', async () => {
  const { controller, requests } = fixture();
  await controller.ensureRounds('root');
  requests.length = 0;
  controller.rows.get('root').updatedAt = 101;
  await controller.refreshRounds('root');
  assert.equal(requests.length, 1);
});

test('tail refresh merges new pi entries without duplicating overlapping seqs', async () => {
  const { controller } = fixture();
  await controller.ensureRounds('root');
  const tail = [
    { type: 'turn/start', seq: 481, data: { turn: 121 } },
    { type: 'user/message', seq: 482, data: { source: { kind: 'user' }, content: [{ type: 'text', text: 'new question' }] } },
    { type: 'assistant/message', seq: 483, data: { message: { content: [{ type: 'text', text: 'new answer' }] } } },
    { type: 'turn/end', seq: 484, data: { turn: 121 } },
  ];
  controller.remote.session.events = async () => ({ ok: true, value: { records: tail, hasMore: false } });
  const next = await controller.refreshRounds('root', { force: true });
  const ids = next.nodes.map(node => node.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(next.nodes.length, 242);
  assert.ok(next.nodes.some(node => node.id === 'root:483' && node.role === 'assistant' && node.preview === 'new answer'));
});

test('generic forkFromTurn keeps the requested cut and does not touch archives', async () => {
  const { controller } = fixture();
  const calls = [];
  controller.sessions.fork = async request => { calls.push(request); return 'child'; };
  controller.noteBranch = (...args) => calls.push({ branch: args });
  await controller.forkFromTurn('root', 149, 10);
  assert.equal(calls[0].sessionId, 'root');
  assert.equal(calls[0].atSeq, 149);
  await controller.forkFromTurn('root', 151, 10);
  assert.equal(calls[2].atSeq, 151);
  assert.equal(typeof controller.previewRollback, 'undefined');
  assert.equal(typeof controller.rollbackToRound, 'undefined');
});

function rewindFixture() {
  const controller = Object.create(Controller.prototype);
  const opened = [];
  const archived = [];
  const unarchived = [];
  const forks = [];
  Object.assign(controller, {
    disposed: false,
    rows: new Map([['root', { id: 'root', running: false }], ['child', { id: 'child', running: false }]]),
    telemetry: new Map(), treeNotice: null, workspaceArchived: new Set(), branches: {}, rewindBusy: false,
    ui: { rewind: { status: 'idle', sessionId: '', parentId: '', childId: '', atSeq: 0, turnIndex: 0, error: '' } },
    archiveState: { archivedAt: {}, protected: [] }, pins: new Set(), pinOrder: [], split: { ids: [], focusId: '', solo: '', open: false, view: false }, unread: {},
    publish() {}, publishSoon() {}, syncWorkspaces() {}, persistBranches() {}, persistArchive() {}, persistPins() {}, persistUnread() {}, persistSplit() {}, stopWatch() {},
    archiveSessions: async function (ids, options = {}) {
      archived.push({ ids: ids.slice(), options });
      for (const id of ids) { this.workspaceArchived.add(id); this.archiveState.archivedAt[id] = Date.now(); }
      return true;
    },
    openSession: function (id) { opened.push(id); },
    setTreeNotice: function (kind, text) { this.treeNotice = { kind, text }; },
    sessions: {
      fork: async function (request) { forks.push(request); return 'child'; },
      refresh: async function () {},
    },
    workspaces: {
      unarchiveSession: async function (id) { unarchived.push(id); controller.workspaceArchived.delete(id); },
    },
  });
  return { controller, opened, archived, unarchived, forks };
}

test('rewind forks at the selected message, opens the child and archives the old branch', async () => {
  const user = rewindFixture();
  assert.equal(await user.controller.rewindFromNode('root', { role: 'user', seq: 151, turn: 10 }), 'child');
  assert.deepEqual(user.forks[0], { sessionId: 'root', atSeq: 150, increaseTitle: true });
  assert.deepEqual(user.archived[0], { ids: ['root'], options: { quiet: true, stopActivity: true, keepPins: true } });
  assert.equal(user.controller.branches.child.parentId, 'root');
  assert.equal(user.controller.branches.child.kind, 'rewind');
  assert.equal(user.controller.workspaceArchived.has('root'), true);
  assert.deepEqual(user.opened, ['child']);
  assert.equal(user.controller.ui.rewind.status, 'done');
  assert.equal(user.controller.ui.rewind.sessionId, 'child');

  const reply = rewindFixture();
  await reply.controller.rewindFromNode('root', { role: 'assistant', seq: 151, turn: 10 });
  assert.equal(reply.forks[0].atSeq, 151, 'rewinding to a reply keeps that reply in the new branch');
});

test('rewind stops an active branch through archive and returning refuses a running branch', async () => {
  const running = rewindFixture();
  running.controller.rows.get('root').running = true;
  assert.equal(await running.controller.rewindFromNode('root', { role: 'user', seq: 151, turn: 10 }), 'child');
  assert.equal(running.forks.length, 1);
  assert.equal(running.archived[0].options.stopActivity, true);
  assert.equal(running.controller.ui.rewind.status, 'done');

  const busy = rewindFixture();
  await busy.controller.rewindFromNode('root', { role: 'assistant', seq: 151, turn: 10 });
  busy.controller.rows.get('child').running = true;
  assert.equal(await busy.controller.returnToBranch('root', 'child'), false);
  assert.deepEqual(busy.unarchived, []);
  assert.match(busy.controller.treeNotice.text, /还在运行/);
});

test('回到旧分支 restores the old branch to the sidebar and hides the newer one', async () => {
  const f = rewindFixture();
  await f.controller.rewindFromNode('root', { role: 'assistant', seq: 151, turn: 10 });
  assert.equal(await f.controller.returnToBranch('root', 'child'), true);
  assert.deepEqual(f.unarchived, ['root']);
  assert.equal(f.controller.workspaceArchived.has('root'), false);
  assert.equal(f.controller.workspaceArchived.has('child'), true);
  assert.deepEqual(f.archived[1], { ids: ['child'], options: { quiet: true, stopActivity: true, keepPins: true } });
  assert.deepEqual(f.opened, ['child', 'root']);
  assert.equal(f.controller.treeNotice, null);
});

test('warm host references are reused and bounded to two sessions', async () => {
  const { controller } = fixture();
  const released = [];
  controller.sessions.retain = id => ({ ready: Promise.resolve(), release: () => released.push(id) });
  for (const id of ['a', 'b', 'c', 'a', 'd']) controller.warmSession(id);
  try {
    // Only the two newest generations stay warm: a third retained host session
    // cost memory without ever being reachable inside one switch.
    assert.deepEqual([...controller.warmSessions.keys()], ['a', 'd']);
    assert.deepEqual(released, ['a', 'b', 'c']);
  } finally {
    for (const warm of controller.warmSessions.values()) { clearTimeout(warm.timer); warm.reference.release(); }
  }
});

test('fork completion does not wait for a second catalog refresh', async () => {
  const { controller } = fixture();
  let finishRefresh;
  controller.refresh = () => new Promise(resolve => { finishRefresh = resolve; });
  let completed = false;
  const fork = controller.forkFromTurn('root', 40, 10).then(() => { completed = true; });
  await new Promise(resolve => setImmediate(resolve));
  try { assert.equal(completed, true, 'the host fork already catalogues its child before resolving'); }
  finally { finishRefresh?.(); await fork; }
});

test('full tree matches delayed workspace notices to the first turn, including appended pages', async () => {
  const { controller } = fixture();
  const log = [];
  const add = (type, turn) => log.push({ type, data: { turn }, seq: log.length + 1, time: 1000 + log.length });
  for (let i = 1; i <= 1000; i += 1) {
    add('turn/start', i); add('turn/end', i); add('workspace/changes', i);
  }
  controller.remote.session.events = async ({ beforeSeq, maxMessages }) => {
    const end = beforeSeq === undefined ? log.length : beforeSeq - 1;
    const start = Math.max(0, end - maxMessages);
    return { ok: true, value: { records: log.slice(start, end), hasMore: start > 0 } };
  };
  const first = await controller.ensureRounds('root');
  assert.equal(first.turns.length, 1000);
  assert.equal(first.turns[999].workspaceSeq, 3000);
  add('turn/start', 2); add('turn/end', 2); add('workspace/changes', 2);
  add('turn/start', 1012); add('workspace/changes', 1012);
  const next = await controller.refreshRounds('root', { force: true });
  assert.equal(next.turns[1].workspaceSeq, 3003, 'first turn with that number still wins');
  assert.equal(next.turns[1000].workspaceSeq, 0);
  assert.equal(next.turns[1001].workspaceSeq, 3005, 'new non-contiguous index is visible');
});

test('a retired tree page cannot replace a new load, clear its lock or request older pages', async () => {
  for (const ok of [true, false]) {
    const { controller } = fixture();
    const pages = [];
    controller.remote.session.events = () => new Promise(resolve => pages.push(resolve));
    const old = controller.ensureRounds('root');
    controller.retireTreeRead('root');
    const fresh = controller.ensureRounds('root');
    pages[0]({ ok, value: { records: records.slice(-8), hasMore: true } });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(pages.length, 2);
    assert.equal(await old, null);
    assert.equal(controller.treeLoading.get('root'), fresh);
    assert.equal(controller.treeRounds.get('root').status, 'loading');
    pages[1]({ ok: true, value: { records: records.slice(0, 4), hasMore: false } });
    assert.equal((await fresh).turns.length, 1);
  }
});

test('disposing while a tree page is in flight does not publish that page', async () => {
  const { controller } = fixture();
  let finish;
  controller.remote.session.events = () => new Promise(resolve => { finish = resolve; });
  const load = controller.ensureRounds('root');
  controller.disposed = true;
  finish({ ok: true, value: { records, hasMore: false } });
  assert.equal(await load, null);
  assert.equal(controller.treeLoading.size, 0);
  assert.equal(controller.treeRounds.get('root').status, 'loading');
});

test('roster stop and resume update open turn state even with identical event sequence', async () => {
  const { controller } = fixture();
  const row = controller.rows.get('root');
  controller.remote.session.events = async () => ({ ok: true, value: {
    records: [{ type: 'turn/start', seq: 1, time: Date.now() - 1000, data: { turn: 1 } }], hasMore: false,
  } });
  row.running = true;
  const initial = await controller.ensureRounds('root');
  assert.equal(initial.turns[0].state, 'running');
  row.running = false;
  const stopped = await controller.refreshRounds('root');
  assert.equal(stopped.turns[0].state, 'open');
  assert.equal(stopped.turns[0].durationMs, 0);
  row.running = true;
  const resumed = await controller.refreshRounds('root');
  assert.equal(resumed.turns[0].state, 'running');
  assert.ok(resumed.turns[0].durationMs >= 1000);
});

// Let the newest page arrive in reverse order, with an incomplete older
// turn at its edge. Keep the following page pending until the test decides.
async function delayedTree(controller) {
  let finish, reads = 0;
  controller.remote.session.events = ({ beforeSeq }) => {
    reads += 1;
    if (beforeSeq === undefined) return Promise.resolve({ ok: true, value: {
      records: records.slice(79).reverse().map(event => ({ type: 'event', event })), hasMore: true,
    } });
    assert.equal(beforeSeq, 80);
    return new Promise(resolve => { finish = resolve; });
  };
  const load = controller.ensureRounds('root', { force: true });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(reads, 2);
  return {
    view: controller.treeRoundsFor('root'),
    finish(ok = true) {
      finish({ ok, value: { records: records.slice(0, 79), hasMore: false }, error: { message: 'offline' } });
      return load;
    },
  };
}

test('cold tree previews only the newest anchored turns, then replaces them with complete cuts', async () => {
  const { controller } = fixture();
  const { view, finish } = await delayedTree(controller);
  assert.equal(view.status, 'loading');
  assert.deepEqual(view.turns.map(turn => turn.index), Array.from({ length: 40 }, (_, i) => 81 + i));
  assert.equal(view.turns[0].firstSeq, 321);
  assert.ok(view.turns.every(turn => turn.preview === true && turn.lastSeq === 0));
  const full = await finish();
  assert.equal(full.status, 'ready');
  assert.equal(full.turns.length, 120);
  assert.equal(full.turns[89].lastSeq, 360);
  assert.equal(full.nodes.length, 240, 'the complete read replaces the coarse preview with every entry');
  assert.ok(full.turns.every(turn => !turn.preview));
});

test('partial reads never replace a warm tree, live turns or the error on a failed next page', async () => {
  const cold = fixture().controller;
  const first = await delayedTree(cold);
  const failed = await first.finish(false);
  assert.equal(failed.status, 'error');
  assert.equal(failed.error, 'offline');
  assert.equal(failed.turns.length, 0, 'a disposable preview is not a rollback source');

  const warm = fixture().controller;
  const cached = await warm.ensureRounds('root');
  const update = await delayedTree(warm);
  assert.equal(update.view.turns, cached.turns);
  assert.equal((await update.finish(false)).turns, cached.turns);

  const live = fixture().controller;
  live.telemetry.set('root', { turns: [{ index: 120 }] });
  const pending = await delayedTree(live);
  assert.deepEqual(pending.view.turns, []);
  assert.equal((await pending.finish()).turns.length, 120);
});

test('ambiguous sequence/turn numbers and preview exceptions cannot invent a cut or block a cold read', async () => {
  const { controller } = fixture();
  const row = controller.rows.get('root');
  for (const page of [
    records.slice(1, 4), [records[0], records[0]],
    [records[0], { type: 'turn/start', seq: 5, data: {} }],
    [records[0], { type: 'turn/start', seq: 5, data: { turn: 1 } }],
  ]) assert.deepEqual(controller.previewRoundTail(row, page), []);
  controller.previewRoundTail = () => { throw new Error('preview only'); };
  const pending = await delayedTree(controller);
  assert.deepEqual(pending.view.turns, []);
  assert.equal((await pending.finish()).turns.length, 120);
});

test('replacing a tree stops stale summary workers after their current batch', async () => {
  const { controller } = fixture();
  const stale = { turns: Array.from({ length: 48 }, (_, i) => ({ index: i + 1, workspaceSeq: i + 1 })) };
  const pending = [];
  controller.treeRounds.set('root', stale);
  controller.fetchWorkspaceSummary = () => new Promise(resolve => pending.push(resolve));
  const hydration = controller.loadWorkspaceChanges('root', stale);
  assert.equal(pending.length, 4);
  const fresh = { turns: [] };
  controller.treeRounds.set('root', fresh);
  controller.fetchWorkspaceSummary = async () => { assert.fail('asked for stale summaries'); };
  for (const finish of pending) finish({ files: [] });
  await hydration;
  assert.equal(controller.treeRounds.get('root'), fresh);
  assert.equal(stale.workspaceAt, undefined);
});
