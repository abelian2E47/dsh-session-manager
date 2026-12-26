#!/usr/bin/env node
/**
 * Node-only split performance probe. It exercises the real RadarController from
 * the built bundle: snapshot rebuild cost, metadata requests during catalog
 * ticks, and the retained-reference cost of focusing a mounted pane. Browser
 * paint/FPS still belongs to scripts/perf-chrome.mjs; this probe isolates the
 * JavaScript work that runs on every telemetry publish.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = fs.readFileSync(path.join(root, 'lib/client.js'), 'utf8');
const noop = function () {};
let factory = null;
const store = new Map();
const storage = {
  getItem: key => (store.has(key) ? store.get(key) : null),
  setItem: (key, value) => store.set(key, String(value)),
  removeItem: key => store.delete(key),
};
const element = () => ({ setAttribute: noop, appendChild: noop, style: {}, dataset: {}, classList: { add: noop, remove: noop }, sheet: { insertRule: noop } });
globalThis.window = {
  __ModuleLoader__: { load: spec => { factory = spec.factory; } },
  localStorage: storage, addEventListener: noop, removeEventListener: noop,
  matchMedia: () => ({ matches: false, addEventListener: noop, removeEventListener: noop }),
};
globalThis.localStorage = storage;
globalThis.document = {
  head: { appendChild: noop },
  body: { appendChild: noop, classList: { add: noop, remove: noop, toggle: noop }, dataset: {} },
  documentElement: { dataset: {} }, createElement: element, getElementById: () => null,
  querySelector: () => null, querySelectorAll: () => [], addEventListener: noop, removeEventListener: noop,
};
globalThis.__DSR_TEST__ = true;
new Function(source)();
const React = {
  createElement: (type, props) => ({ type, props: Object.assign({}, props) }), Fragment: 'Fragment',
  useState: value => [value, noop], useEffect: noop, useLayoutEffect: noop, useMemo: fn => fn(),
  useCallback: fn => fn, useRef: value => ({ current: value }), useSyncExternalStore: (subscribe, get) => get(),
  createContext: value => ({ value }), useContext: context => context && context.value,
  Component: class { constructor(props) { this.props = props; this.state = {}; } },
  memo: fn => fn, Children: { map: children => children, toArray: children => [children] },
};
const mod = factory(name => {
  if (name === 'react') return React;
  if (name === 'react-dom') return { createPortal: element => element };
  throw new Error('unexpected module ' + name);
});
const Controller = mod.__components.RadarController;

function makeRemote(counts) {
  return { session: {
    projections: () => { counts.projections += 1; return Promise.resolve({ ok: false }); },
    state: () => { counts.state += 1; return Promise.resolve({ ok: false }); },
    events: () => { counts.events += 1; return Promise.resolve({ ok: false }); },
    observeEvent: async function* () {},
  } };
}

function makeController(count, turnsPer) {
  const ids = [];
  const byId = {};
  for (let index = 0; index < count; index += 1) {
    const id = 's' + index;
    ids.push(id);
    byId[id] = { id, title: 'Session ' + index, cwd: 'E:/work/repo' + (index % 20), updatedAt: 1000 + index, running: false };
  }
  const counts = { projections: 0, state: 0, events: 0 };
  const ctx = {
    sessions: { list: { getSnapshot: () => ({ phase: 'ready', ids, byId }), subscribe: noop }, refresh: async () => {}, retain: () => ({ ready: Promise.resolve(), release: noop }) },
    workspaces: { list: { getSnapshot: () => ({ items: [], archivedSessionIds: [] }), subscribe: noop } },
    remote: makeRemote(counts), effect: fn => fn(), get: () => undefined, on: noop, logger: { warn: noop, info: noop, error: noop },
  };
  const controller = new Controller(ctx);
  for (const id of ids) {
    const telemetry = controller.telemetry.get(id);
    if (!telemetry) continue;
    telemetry.turns = [];
    for (let turn = 1; turn <= turnsPer; turn += 1) {
      telemetry.turns.push({
        index: turn, startedAt: 100000 + turn * 1000, endedAt: 100500 + turn * 1000,
        tokens: 100 + turn, calls: 1, models: { model: 1 }, modelTokens: { model: 100 + turn },
        reasoningEfforts: [], model: 'model', prompt: 'question ' + turn, text: 'answer ' + turn, reasoning: '',
        firstSeq: turn * 4 + 1, lastSeq: turn * 4 + 4, steps: 1, tools: 1, errors: 0, chain: [], changes: [],
      });
    }
  }
  return { controller, counts, ids, byId };
}

function snapshotBench(count, turnsPer) {
  const { controller, ids } = makeController(count, turnsPer);
  try {
    for (let warm = 0; warm < 5; warm += 1) controller.buildSnapshot();
    const rounds = 30;
    const started = performance.now();
    for (let round = 0; round < rounds; round += 1) {
      controller.rows.get(ids[round % ids.length]).updatedAt += 1;
      controller.buildSnapshot();
    }
    return (performance.now() - started) / rounds;
  } finally { controller.dispose(); }
}

async function metadataBench() {
  const ids = ['a', 'b', 'c'];
  const byId = {};
  for (const id of ids) byId[id] = { id, running: false, title: id, updatedAt: 1 };
  const counts = { projections: 0, state: 0, events: 0 };
  const retained = [];
  const ctx = {
    sessions: {
      list: { getSnapshot: () => ({ phase: 'ready', ids, byId }), subscribe: noop }, refresh: async () => {},
      retain: (id, options) => { retained.push({ id, options }); return { ready: Promise.resolve(), release: noop }; },
    },
    workspaces: { list: { getSnapshot: () => ({ items: [], archivedSessionIds: [] }), subscribe: noop } },
    remote: makeRemote(counts), effect: fn => fn(), get: () => undefined, on: noop, logger: { warn: noop, info: noop, error: noop },
  };
  const controller = new Controller(ctx);
  try {
    await new Promise(resolve => setTimeout(resolve, 80));
    controller.openSplit(ids);
    await new Promise(resolve => setTimeout(resolve, 80));
    const before = { ...counts };
    const retainedBefore = retained.length;
    for (let tick = 0; tick < 8; tick += 1) controller.syncRoster();
    controller.split.view = true;
    controller.activatePane('a');
    await new Promise(resolve => setTimeout(resolve, 80));
    return {
      extraMetadataRequests: (counts.projections - before.projections) + (counts.state - before.state) + (counts.events - before.events),
      extraRetainsOnFocus: retained.length - retainedBefore,
    };
  } finally { controller.dispose(); }
}

const small = snapshotBench(300, 40);
const large = snapshotBench(1000, 60);
const io = await metadataBench();
console.log('split performance probe (Node, built lib/client.js)');
console.log('  snapshot build, 300 sessions x 40 turns : ' + small.toFixed(3) + ' ms');
console.log('  snapshot build, 1000 sessions x 60 turns: ' + large.toFixed(3) + ' ms');
console.log('  extra metadata requests over 8 catalog ticks: ' + io.extraMetadataRequests);
console.log('  extra retained references on pane focus      : ' + io.extraRetainsOnFocus);
if (io.extraMetadataRequests !== 0 || io.extraRetainsOnFocus !== 0) process.exitCode = 1;