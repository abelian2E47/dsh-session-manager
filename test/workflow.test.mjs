import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { compileWorkflow, workflowEdge, workflowTurn } from '../src/workflow.mjs';

const turn = () => new Promise(resolve => setImmediate(resolve));
const node = (id, sessionIds = [id], extra = {}) => ({ id, role: '角色' + id, objective: '任务' + id, sessionIds, ...extra });
const edge = (from, to, kind = 'next', extra = {}) => ({ id: from + '-' + to, from, to, kind, ...extra });
const linear = () => ({
  version: 1, title: '开发与审阅', entryId: 'a',
  nodes: [node('a', ['a'], { openPrompt: '首轮基线' }), node('b'), node('c')],
  edges: [edge('a', 'b', 'next', { instruction: '请审阅' }), edge('b', 'c')],
});
const loop = (rounds = 3) => ({ ...linear(), edges: [...linear().edges, edge('b', 'a', 'loop', { rounds })] });
const match = { kind: 'contains', value: 'PASS' };
const rawEvents = (prompt, text, n = 0) => [
  { type: 'turn/start', seq: n + 1, data: { turn: n + 1 } },
  { type: 'user/message', seq: n + 2, data: { source: { kind: 'user' }, content: [{ type: 'text', text: prompt }] } },
  { type: 'assistant/message', seq: n + 3, data: { message: { content: [{ type: 'reasoning', text: 'not an answer' }, { type: 'text', text }] } } },
  { type: 'turn/end', seq: n + 4, data: {} },
];

test('compiler: exact dry run, seat and round counts; multiple loops spend independent budgets', () => {
  const spec = loop();
  spec.nodes[0].sessionIds = ['a', 'd'];
  spec.nodes.push(node('f'));
  spec.edges.push(edge('c', 'f'), edge('f', 'c', 'loop', { rounds: 2 }));
  const preview = compileWorkflow(spec);
  assert.equal(preview.ok, true);
  assert.equal(preview.seatCount, 5);
  assert.equal(preview.maxHops, 13);
  assert.equal(preview.route.map(row => row.sessionId).join(''), 'adbadbadbcfcf');
  assert.deepEqual(preview.route.map(row => row.visit), [1,1,1,2,2,2,3,3,3,1,1,2,2]);
  spec.nodes[0].sessionIds[0] = '';
  assert.equal(compileWorkflow(spec).ok, false);
  assert.equal(compileWorkflow(spec).route.length, 13);
});

test('compiler: rejects broken references, bad roles, duplicates, uncontrolled cycles, unreachable nodes and caps', () => {
  for (const mutate of [
    s => { s.version = 2; }, s => { s.title = ''; }, s => { s.entryId = 'z'; },
    s => { s.nodes[0].role = ''; }, s => { s.nodes[1].objective = ''; },
    s => { s.nodes[0].id = '__proto__'; }, s => { s.edges[1].id = 'constructor'; },
    s => { s.nodes[0].sessionIds = []; }, s => { s.nodes[0].sessionIds = ['b']; },
    s => { s.nodes[0].parallelism = 3; }, s => { s.nodes.push(node('x')); },
    s => { s.nodes.push(node('b')); }, s => { s.edges[1].to = 'z'; },
    s => { s.edges[0].to = 'a'; }, s => { s.edges[0].kind = 'loop'; },
    s => { s.edges.push(edge('b','a')); }, s => { s.edges.push(edge('a','c')); },
    s => { s.edges.push(edge('a','c','condition',{ match: { kind: 'regex', value: 'x' } })); },
    s => { s.edges.push(edge('a','c','condition',{ match: { kind: 'contains', value: '' } })); },
    s => { s.edges.push(edge('a','b','loop',{ rounds: 2, id: 'extra' })); },
    s => { s.nodes[0].sessionIds = Array.from({ length: 9 }, (_, i) => 's' + i); },
    s => { s.edges = Array.from({ length: 65 }, (_, i) => edge('a','b','condition',{ id: 'x' + i, match: { ...match, value: '' + i } })); },
  ]) {
    const spec = linear();
    mutate(spec);
    assert.equal(compileWorkflow(spec).ok, false, String(mutate));
  }
  for (const rounds of [0, 1, 2.5, 21, '2']) assert.equal(compileWorkflow(loop(rounds)).ok, false);
  const expensive = loop(20);
  expensive.nodes[0].sessionIds = 'adefghij'.split('');
  expensive.nodes[1].sessionIds = ['b','k'];
  assert.equal(compileWorkflow(expensive).ok, false, '201 sends');
  expensive.nodes.pop();
  expensive.edges.splice(1, 1);
  assert.equal(compileWorkflow(expensive).maxHops, 200);
  assert.equal(compileWorkflow(expensive).ok, true);
});

test('compiler: condition priority is first match, then loop budget, then next', () => {
  const spec = loop();
  spec.edges.push(edge('b','c','condition',{ id: 'ok', match }));
  spec.edges.push(edge('b','c','condition',{ id: 'also', match: { kind:'equals', value:'pass now' } }));
  const { graph } = compileWorkflow(spec);
  assert.equal(workflowEdge(graph, 'b', {}, 'pass now').id, 'ok');
  assert.equal(workflowEdge(graph, 'b', {}, 'retry').kind, 'loop');
  assert.equal(workflowEdge(graph, 'b', { 'b-a': 2 }, 'retry').kind, 'next');
  assert.equal(workflowEdge(graph, 'c', {}, 'any'), null);
});

test('correlation: only the exact dispatched user text with its own durable turn/end and visible reply', () => {
  const prompt = '[Relay:test]\n\nWork';
  const original = rawEvents(prompt, 'ok');
  assert.equal(workflowTurn(original, prompt, 4), null);
  assert.equal(workflowTurn(rawEvents('other', prompt), prompt, 0), null);
  assert.equal(workflowTurn(original.slice(0, 3), prompt, 0), null);
  assert.equal(workflowTurn(original.slice(1), prompt, 0), null);
  assert.equal(workflowTurn(original.map(event => ({ event })).reverse(), prompt, 0).reply, 'ok');
  const impostor = structuredClone(original);
  impostor[1].data.source.kind = 'tool';
  assert.equal(workflowTurn(impostor, prompt, 0), null);
  const aborted = structuredClone(original);
  aborted[3].data.reason = 'aborted';
  assert.equal(workflowTurn(aborted, prompt, 0).ok, false);
  assert.equal(workflowTurn(rawEvents(prompt, ''), prompt, 0).ok, false);
  assert.equal(workflowTurn([...original.slice(0, 3), ...rawEvents('other', 'not mine', 3)], prompt, 0).ok, false);
});

// Boot the actual published ModuleLoader/apply path in an isolated JS realm.
// Neither a network client, real Web Storage nor a DSH profile is available.
const bundle = new vm.Script(fs.readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8'));
const noop = () => {};
function fixture(t, opts = {}) {
  const store = opts.store || new Map(), sent = [], logs = new Map(), registrations = new Map();
  const cleanups = [];
  let spec, now = Date.now();
  const localStorage = {
    setItem: (key, value) => store.set(key, value),
    getItem: key => store.get(key) ?? null,
    removeItem: key => store.delete(key),
  };
  const context = {
    window: { __ModuleLoader__: { load: value => { spec = value; } }, localStorage, addEventListener: noop, removeEventListener: noop },
    navigator: { locks: opts.locks }, console, AbortController, localStorage,
    setTimeout: noop, clearTimeout: noop, setInterval: noop, clearInterval: noop,
    Date: class extends Date { static now() { return now; } },
  };
  bundle.runInNewContext(context);
  const react = { createElement: (type, props) => ({ type, props }), Component: class {}, createContext: noop, memo: fn => fn };
  const mod = spec.factory(name => name === 'react' ? react : {});
  const list = { phase: 'ready', ids: 'abcdef'.split(''), byId: {} };
  for (const id of list.ids) list.byId[id] = { id, title: id, running: false, updatedAt: now, origin: 'session' };
  const observable = data => ({ getSnapshot: () => data, subscribe: () => noop });
  const remote = {
    projections: async () => ({ ok: false }),
    state: async () => ({ ok: true, value: { running: false, pendingInput: [], queue: [] } }),
    events: async ({ address, beforeSeq }) => {
      const records = (logs.get(address.sessionId) || []).filter(row => beforeSeq === undefined || row.seq < beforeSeq);
      const max = opts.pageSize || 160;
      return { ok: true, value: { records: records.slice(-max), hasMore: records.length > max } };
    },
    prompt: async request => {
      sent.push({ id: request.sessionId, text: request.content[0].text });
      assert.equal(request.mode, 'queue');
      return opts.ack ? opts.ack(request) : { ok: true };
    },
  };
  mod.apply({
    slots: {
      inject: (_key, mount) => mount(),
      register: (registration, component) => { registrations.set(registration.key || registration.id, component); return noop; },
    },
    sessions: { list: observable(list), currentMainId: () => null },
    workspaces: { list: observable({ phase: 'ready', items: [], archivedSessionIds: [] }) },
    inject: noop, effect: effect => { cleanups.push(effect()); }, uiWorkspace: { openSession: noop },
    remote: { session: remote },
  });
  const c = registrations.get('session-manager')({}).props.controller;
  t.after(() => { for (const fn of cleanups) fn?.(); });
  function save(spec = linear()) {
    const result = c.upsertWorkflow(spec);
    assert.equal(result.ok, true, result.error);
    return result.id;
  }
  const run = () => c.getSnapshot().workflows[0].run;
  async function finish(index, reply = 'result ' + index) {
    const { id, text } = sent[index];
    const existing = logs.get(id) || [];
    logs.set(id, existing.concat(rawEvents(text, reply, existing.length)));
    now += 2000;
    c.fireRelays(id, 'done');
    await turn();
  }
  return { c, save, run, finish, sent, logs, remote, store, localStorage, elapse: ms => { now += ms; } };
}

test('apply: preview/save are inert; a three-round graph sends exactly seven prompts and retains no replies in storage', async t => {
  const { c, save, run, finish, sent, store } = fixture(t, { pageSize: 2 });
  const graph = loop();
  const preview = c.previewWorkflow(graph);
  assert.equal(preview.ok, true);
  const id = save(graph);
  graph.nodes[0].objective = 'tampered';
  c.fireRelays('a', 'done');
  c.markRead('a');
  c.poll();
  await turn();
  assert.equal(run().status, 'idle');
  assert.equal(sent.length, 0);
  assert.equal(c.startWorkflow(id).ok, true);
  assert.equal(c.startWorkflow(id).ok, false);
  assert.equal(c.resetWorkflow(id).ok, false);
  assert.equal(c.upsertWorkflow({ id, ...linear() }).ok, false);
  assert.equal(c.removeWorkflow(id).ok, false);
  await turn();
  for (let i = 0; i < 7; i++) {
    assert.equal(sent.length, i + 1, run().error);
    assert.equal(sent[i].id, preview.route[i].sessionId);
    await finish(i, 'private-response-' + i);
    c.fireRelays(sent[i].id, 'done');
  }
  assert.equal(run().status, 'done');
  assert.equal(run().hops, 7);
  assert.equal(run().loopCounts['b-a'], 2);
  assert.match(sent[0].text, /首轮基线/);
  assert.doesNotMatch(sent[0].text, /tampered/);
  assert.match(sent[1].text, /请审阅/);
  assert.match(sent[1].text, /private-response-0/);
  assert.doesNotMatch(sent[1].text, /not an answer/);
  assert.doesNotMatch(sent[2].text, /首轮基线/);
  assert.doesNotMatch(store.get('dsh.sessionRadar.v1.workflows'), /private-response-|\[Relay:/);
  assert.equal(c.startWorkflow(id).ok, false);
  assert.equal(c.resetWorkflow(id).ok, true);
  assert.equal(run().hops, 0);
  assert.equal(c.removeWorkflow(id).ok, true);
  assert.equal(c.getSnapshot().workflows.length, 0);
});

test('apply: concurrency is capped at two, final-seat condition selected only after join, replies in seat order', async t => {
  const { c, save, run, sent, finish } = fixture(t);
  const graph = loop();
  graph.nodes[1] = node('b', ['b','d','e'], { parallelism: 2 });
  graph.edges.push(edge('b','c','condition',{ id: 'accept', match }));
  const id = save(graph);
  c.startWorkflow(id);
  await turn();
  await finish(0);
  assert.equal(sent.map(s => s.id).join(''), 'abd');
  await finish(2, 'second');
  assert.equal(sent.map(s => s.id).join(''), 'abde');
  await finish(3, 'pass');
  assert.equal(sent.length, 4, 'first seat has not finished');
  assert.equal(run().completedSeats, 2);
  await finish(1, 'first');
  assert.equal(sent.map(s => s.id).join(''), 'abdec');
  assert.match(sent[4].text, /first.*second.*pass/);
  assert.doesNotMatch(sent[3].text, /second/);
  await finish(4);
  assert.equal(run().status, 'done');
});

test('apply: serial next seat sees prior output; require review after—not before—durable completion', async t => {
  const { c, save, run, sent, finish } = fixture(t);
  const graph = linear();
  graph.nodes[0] = node('a', ['a','d'], { trigger: 'review' });
  c.startWorkflow(save(graph));
  await turn();
  c.markRead('a');
  await finish(0, 'from seat one');
  assert.equal(run().phase, 'review');
  assert.equal(sent.length, 1);
  c.markRead('b');
  assert.equal(sent.length, 1);
  c.markRead('a');
  c.markRead('a');
  await turn();
  assert.equal(sent[1].id, 'd');
  assert.match(sent[1].text, /from seat one/);
  await finish(1);
  assert.equal(sent.length, 2);
  c.markRead('d');
  await turn();
  assert.equal(sent[2].id, 'b');
});

test('apply: duplicate done/read, stale assistant text and another session do not advance; polling recovers missed done', async t => {
  const { c, save, run, sent, logs, elapse } = fixture(t);
  c.startWorkflow(save());
  await turn();
  logs.set('a', rawEvents('other', sent[0].text));
  c.telemetry.get('a').lastText = 'unrelated stale response';
  c.fireRelays('a', 'done');
  c.fireRelays('a', 'done');
  c.fireRelays('b', 'done');
  c.markRead('a');
  await turn();
  assert.equal(sent.length, 1);
  logs.set('a', [...logs.get('a'), ...rawEvents(sent[0].text, 'actual', 4)]);
  elapse(3000);
  c.poll();
  c.poll();
  await turn();
  assert.equal(run().hops, 2);
  assert.match(sent[1].text, /actual/);
  assert.doesNotMatch(sent[1].text, /unrelated/);
});

test('apply: pause holds handoff, resume advances once, stop discards late completion; cold reload never claims a run', async t => {
  const { c, save, run, sent, finish, store } = fixture(t);
  const id = save();
  c.startWorkflow(id);
  await turn();
  c.pauseWorkflow(id);
  await finish(0);
  assert.equal(run().status, 'paused');
  assert.equal(sent.length, 1);
  const reload = fixture(t, { store: new Map(store) });
  assert.equal(reload.run().status, 'stopped');
  reload.c.poll();
  assert.equal(reload.c.resumeWorkflow(id).ok, false);
  assert.equal(reload.c.startWorkflow(id).ok, false);
  assert.equal(reload.sent.length, 0);
  assert.equal(c.resumeWorkflow(id).ok, true);
  assert.equal(c.resumeWorkflow(id).ok, false);
  await turn();
  assert.equal(sent.length, 2);
  c.stopWorkflow(id);
  await finish(1);
  assert.equal(sent.length, 2);
  assert.equal(run().status, 'stopped');
});

test('apply: conflicting legacy relay and concurrently running workflow cannot take over a bound session', async t => {
  const { c, save, sent } = fixture(t);
  const id = save();
  const other = save({ ...linear(), title: 'second' });
  const relay = c.upsertRelay({ sourceId: 'd', mode: 'other', targetId: 'a', enabled: true, prompt: 'legacy' });
  assert.equal(c.startWorkflow(id).ok, false);
  c.toggleRelay(relay.id, false);
  assert.equal(c.startWorkflow(id).ok, true);
  assert.equal(c.startWorkflow(other).ok, false);
  assert.equal(c.toggleRelay(relay.id, true), false);
  assert.equal(c.runRelayNow(relay.id), false);
  assert.equal(c.upsertRelay({ sourceId: 'a', enabled: true, prompt: 'legacy' }), null);
  await turn();
  assert.equal(sent.length, 1);
});

test('apply: missing, archived, child, busy, and queued sessions never receive an automatic dispatch', async t => {
  const { c, save, run, sent, remote } = fixture(t);
  const spec = linear();
  spec.nodes[0].sessionIds = ['missing'];
  assert.equal(c.upsertWorkflow(spec).ok, false);
  const id = save();
  c.workspaceArchived.add('c');
  assert.equal(c.startWorkflow(id).ok, false);
  c.workspaceArchived.clear();
  c.rows.get('a').origin = 'subagent';
  assert.equal(c.startWorkflow(id).ok, false);
  c.rows.get('a').origin = 'session';
  c.rows.get('b').running = true;
  assert.equal(c.startWorkflow(id).ok, false);
  c.rows.get('b').running = false;
  remote.state = async () => ({ ok: true, value: { running: false, queue: ['other'] } });
  c.startWorkflow(id);
  await turn();
  assert.equal(sent.length, 0);
  assert.equal(run().status, 'error');
});

test('apply: failed or uncertain submission never retried; late ACK after Stop may not unblock a new run', async t => {
  for (const ack of [() => ({}), () => { throw new Error('network'); }, () => ({ ok: false })]) {
    const { c, save, sent, run } = fixture(t, { ack });
    c.startWorkflow(save());
    await turn();
    assert.equal(run().status, 'error');
    c.poll();
    c.fireRelays('a', 'done');
    await turn();
    assert.equal(sent.length, 1);
  }
  let resolve;
  const { c, save, sent, run, finish } = fixture(t, { ack: () => new Promise(ok => { resolve = ok; }) });
  const id = save();
  c.startWorkflow(id);
  await turn();
  c.stopWorkflow(id);
  c.resetWorkflow(id);
  resolve({ ok: true });
  await finish(0);
  assert.equal(run().status, 'idle');
  assert.equal(sent.length, 1);
});

test('apply: no automatic send on failed persistence, stale revision, competing Web Lock or stopped preflight', async t => {
  const { c, save, sent, store, localStorage } = fixture(t);
  const id = save();
  const stale = fixture(t, { store });
  const locked = fixture(t, { store, locks: { request: async (_key, _opts, callback) => callback(null) } });
  locked.c.startWorkflow(id);
  await turn();
  assert.equal(locked.run().status, 'error');
  assert.equal(locked.sent.length, 0);
  c.startWorkflow(id);
  c.stopWorkflow(id);
  await turn();
  assert.equal(sent.length, 0);
  assert.equal(stale.c.startWorkflow(id).ok, false);
  assert.equal(stale.sent.length, 0);
  localStorage.setItem = () => { throw new Error('quota'); };
  assert.equal(c.resetWorkflow(id).ok, false);
  assert.equal(c.getSnapshot().workflows[0].run.status, 'stopped');
});

test('apply: the real roster running → idle signal completes a captured turn; unrelated session changes do nothing', async t => {
  const { c, save, sent, remote, logs } = fixture(t);
  remote.observeEvent = async function* (_request, signal) {
    yield { type: 'ready' };
    await new Promise(resolve => signal.addEventListener('abort', resolve, { once: true }));
  };
  c.startWorkflow(save());
  await turn();
  const { byId } = c.sessions.list.getSnapshot();
  byId.a.running = true;
  byId.d.running = true;
  c.syncRoster();
  await turn();
  byId.d.running = false;
  c.syncRoster();
  await turn();
  assert.equal(sent.length, 1);
  logs.set('a', rawEvents(sent[0].text, 'roster result'));
  byId.a.running = false;
  c.syncRoster();
  await turn();
  assert.equal(sent.length, 2);
  assert.match(sent[1].text, /roster result/);
});

test('apply: after a suspended tab wakes, verify durable completion before expiry, otherwise fail closed', async t => {
  for (const confirmed of [false, true]) {
    const { c, save, run, sent, logs, elapse } = fixture(t);
    c.startWorkflow(save());
    await turn();
    logs.set('a', rawEvents(confirmed ? sent[0].text : 'someone else', 'answer'));
    elapse(130000);
    c.poll();
    await turn();
    assert.equal(run().status, confirmed ? 'running' : 'error');
    assert.equal(sent.length, confirmed ? 2 : 1);
  }
});

test('apply: a pending send is reserved after Stop; reload/late acknowledgments cannot relay an old answer', async t => {
  let confirm;
  const { c, save, sent, finish, run } = fixture(t, { ack: () => new Promise(resolve => { confirm = resolve; }) });
  const id = save();
  c.startWorkflow(id);
  await turn();
  c.stopWorkflow(id);
  c.resetWorkflow(id);
  assert.equal(c.startWorkflow(id).ok, false);
  assert.equal(c.upsertRelay({ sourceId: 'a', prompt: 'old', enabled: true }), null);
  confirm({ ok: true });
  await turn();
  assert.equal(c.startWorkflow(id).ok, true);
  await turn();
  confirm({ ok: true });
  await turn();
  await finish(0, 'late reply');
  assert.equal(sent.length, 2);
  assert.notEqual(sent[0].text, sent[1].text);
  assert.equal(run().hops, 1);
  await finish(1, 'new reply');
  assert.equal(sent.length, 3);
  assert.doesNotMatch(sent[2].text, /late reply/);
});

test('apply: storage never contains echoed transport bodies, interrupted runtime markers or reasoning', async t => {
  const { c, save, run, store } = fixture(t, { ack: request => ({ ok: false, error: { message: request.content[0].text } }) });
  c.startWorkflow(save());
  await turn();
  assert.equal(run().status, 'error');
  assert.doesNotMatch(store.get('dsh.sessionRadar.v1.workflows'), /\[Relay:|not an answer/);
});

test('apply: a second page cannot acquire the run lock; disposing the original releases it', async t => {
  let held = false;
  const locks = { request: async (_key, _options, callback) => {
    if (held) return callback(null);
    held = true;
    try { return await callback({ name: 'workflow' }); } finally { held = false; }
  } };
  const a = fixture(t, { locks });
  const id = a.save();
  const b = fixture(t, { store: a.store, locks });
  a.c.startWorkflow(id);
  await turn();
  b.c.startWorkflow(id);
  await turn();
  assert.equal(held, true);
  assert.equal(a.sent.length, 1);
  assert.equal(b.sent.length, 0);
  assert.equal(b.run().status, 'error');
  a.c.dispose();
  await turn();
  assert.equal(held, false);
  await a.finish(0);
  assert.equal(a.sent.length, 1);
});

test('apply: aborting one parallel seat stops all later dispatches even after its peer finishes', async t => {
  const { c, save, sent, logs, run, finish } = fixture(t);
  const spec = linear();
  spec.nodes[0] = node('a', ['a', 'e', 'f'], { parallelism: 2 });
  const id = save(spec);
  c.startWorkflow(id);
  await turn();
  const interrupted = rawEvents(sent[0].text, 'partial output');
  interrupted.at(-1).data.status = 'cancelled';
  logs.set('a', interrupted);
  c.fireRelays('a', 'done');
  await turn();
  assert.equal(run().status, 'error');
  await finish(1);
  assert.equal(sent.length, 2);
});

test('apply: delayed parallel preflight cannot bypass a pause or send twice after resume', async t => {
  const { c, save, sent, remote } = fixture(t);
  await turn();
  const spec = linear();
  spec.nodes[0] = node('a', ['a','d'], { parallelism: 2 });
  const id = save(spec);
  const original = remote.state;
  let release;
  remote.state = async req => req.sessionId === 'd' ? new Promise(resolve => { release = resolve; }) : original(req);
  c.startWorkflow(id);
  await turn();
  assert.equal(sent.length, 1);
  c.pauseWorkflow(id);
  release({ ok: true, value: { running: false } });
  await turn();
  assert.equal(sent.length, 1);
  remote.state = original;
  c.resumeWorkflow(id);
  await turn();
  assert.equal(sent.map(s => s.id).join(''), 'ad');
});

test('apply: the dock workflow shortcut opens the manager once without dispatching or consuming a newer intent', t => {
  const { c, sent } = fixture(t);
  let selected;
  c.ctx.layout = { selectPanel: id => { selected = id; } };
  c.ui.prefsOpen = true;
  c.openWorkflowStudio();
  assert.equal(selected, 'session-manager');
  assert.equal(c.getSnapshot().ui.prefsOpen, false);
  const first = c.getSnapshot().ui.workflowFocusAt;
  assert.ok(first > 0);
  c.openWorkflowStudio();
  const second = c.getSnapshot().ui.workflowFocusAt;
  assert.ok(second > first);
  c.consumeWorkflowFocus(first);
  assert.equal(c.ui.workflowFocusAt, second);
  c.consumeWorkflowFocus(second);
  c.publish();
  assert.equal(c.getSnapshot().ui.workflowFocusAt, 0);
  assert.equal(sent.length, 0);
});
