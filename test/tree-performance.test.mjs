import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

// Exercise the real controller without mounting a GUI or starting its timers.
const source = ['core.mjs', 'controller.mjs'].map(name => fs.readFileSync(new URL('../src/' + name, import.meta.url), 'utf8').replace(/^export\s+/gm, '')).join('\n');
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

test('rewind preview and conversation-only confirmation avoid full history rereads', async () => {
  const { controller, requests } = fixture();
  await controller.ensureRounds('root');
  requests.length = 0;
  await controller.previewRollback('root', 10);
  await controller.rollbackToRound('root', 10, { revertFiles: false });
  console.log('cached rewind preview + confirm: requests=' + requests.length);
  assert.equal(requests.length, 0, 'a complete unchanged cache already has the exact inclusive cut');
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

test('rewind preview recovers read baselines outside the refreshed tail', async () => {
  const { controller } = fixture();
  const log = [
    { type: 'turn/start', seq: 1, data: { turn: 1 } },
    { type: 'tool/call', seq: 2, data: { callId: 'read-a', name: 'read', arguments: { file_path: 'a.txt' } } },
    { type: 'tool/result', seq: 3, data: { callId: 'read-a', message: { content: [{ type: 'text', text: '<content>\n1: old\n(End of file - total 1 lines)\n</content>' }] } } },
    ...Array.from({ length: 295 }, (_, i) => ({ type: 'step/end', seq: i + 4, data: {} })),
    { type: 'turn/end', seq: 299, data: {} },
  ];
  controller.remote.session.events = async request => {
    const available = log.filter(record => request.beforeSeq === undefined || record.seq < request.beforeSeq);
    return { ok: true, value: { records: available.slice(-80), hasMore: available.length > 80 } };
  };
  await controller.ensureRounds('root');
  log.push(
    { type: 'turn/start', seq: 300, data: { turn: 2 } },
    { type: 'tool/call', seq: 301, data: { callId: 'write-a', name: 'write', arguments: { file_path: 'a.txt', content: 'new\n' } } },
    { type: 'tool/result', seq: 302, data: { callId: 'write-a', message: { content: [{ type: 'text', text: 'ok' }] } } },
    { type: 'turn/end', seq: 303, data: {} },
  );
  controller.rows.get('root').updatedAt = 200;
  const summary = await controller.previewRollback('root', 1);
  assert.equal(summary.opCount, 1, 'full read restores the write inverse before the checkbox is disabled');
});

test('file rollback refuses a failed fresh history read', async () => {
  const { controller } = fixture();
  await controller.ensureRounds('root');
  let forks = 0;
  controller.sessions.fork = async () => { forks += 1; return 'child'; };
  controller.remote.session.events = async () => ({ ok: false, error: { message: 'offline' } });
  await controller.rollbackToRound('root', 10, { revertFiles: true });
  assert.equal(forks, 0);
  assert.equal(controller.ui.rollback.status, 'error');
  assert.equal(controller.treeRounds.get('root').turns.length, 120, 'failed refresh retains visible history');
});

test('cancelling a pending rewind preview cannot reopen the dialog', async () => {
  const { controller } = fixture();
  let finishRead;
  controller.remote.session.events = () => new Promise(resolve => { finishRead = resolve; });
  const preview = controller.previewRollback('root', 1);
  assert.equal(controller.ui.rollback.status, 'loading');
  controller.clearRollback();
  finishRead({ ok: true, value: { records: records.slice(0, 4), hasMore: false } });
  await preview;
  assert.equal(controller.ui.rollback.status, 'idle');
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
