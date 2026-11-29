/* Visual harness for the session chrome: the browser-style tab strip, the right
   dock, the split monitor, the settings sheet, the rewind dialog, the tree, the
   Ctrl+Tab card overlay, the pinned rail and the relay editor.
   Modes: ?mode=tabs | dock | split | settings | tree | rollback | switcher | relay | pinfab | all */

const base = __STATE__;
const params = new URLSearchParams(location.search);
const mode = params.get('mode') || 'all';
if (params.get('theme') === 'dark') document.body.dataset.dsDarkTheme = '';

const state = JSON.parse(JSON.stringify(base));
state.currentId = 's1';
state.selected = null;
// Three pins are live, one (s5) is idle, so the switch sheet has both sections.
state.pinnedIds = ['s1', 's2', 's3', 's5'];
// Freshness for the switcher's two sections: a couple of sessions touched
// today, one deliberately left stale (it is pinned, so it still shows).
(function freshen() {
  const minutesAgo = { s1: 6, s2: 40, s3: 30 * 60, s4: 3 * 60, s5: 15 * 60, s6: 2 * 60, s7: 9 * 60 };
  const clock = Date.now();
  for (const entry of state.entries) {
    const minutes = minutesAgo[entry.id];
    if (minutes === undefined) continue;
    entry.updatedAt = clock - minutes * 60 * 1000;
  }
})();
// Per-round change records, so the tree's diff strip and the rewind preview
// have the shape a real host read produces.
for (const entry of state.entries) {
  const turns = entry.turns || [];
  turns.forEach(function (turn, index) {
    if (index % 2 === 0) return;
    turn.changes = [
      { path: 'src/ui.js', added: 24, removed: 6, kind: 'edit', invertible: true },
      { path: 'src/workspace-ui.js', added: 12, removed: 2, kind: 'edit', invertible: true },
      { path: 'src/styles.mjs', added: 5, removed: 0, kind: 'write', invertible: true },
      { path: 'docs/README.md', added: 1, removed: 1, kind: 'edit', invertible: false, reason: '文本已变化' },
    ];
    if (params.get('diffs')) {
      turn.changes = Array.from({ length: Math.min(1000, Number(params.get('diffs')) || 48) }, (_, i) => ({
        path: 'src/modules/file-' + String(i).padStart(3, '0') + '.js', added: i + 1, removed: 1, kind: 'edit', invertible: true,
        diff: { lines: [{ type: '+', newLine: 1, text: 'changed ' + i }], added: 1, removed: 0 },
      }));
    }
    turn.models = { 'gpt-6.1-sol': 1 };
    turn.reasoningEfforts = ['high'];
    turn.diff = { added: 42, removed: 9, files: turn.changes.length };
  });
}
state.prefs = Object.assign({}, state.prefs, {
  tabBar: true,
  dockOpen: mode === 'dock' || mode === 'relay' || (mode === 'all' && params.get('dock') !== '0'),
  dockWidth: 352,
  splitColumns: 0,
  autoArchive: true,
  archiveAfterDays: 30,
  archiveDeleteDays: 14,
  protectPinned: true,
});
// view is what the board reports while it is on screen; only the split mode shows
// panes, so every other mode keeps the board closed and the pin button visible.
state.split = { open: true, view: mode === 'split' || mode === 'all', ids: ['s1', 's2', 's3'], focusId: 's2', solo: '', columns: 0, colRatios: [], rowRatios: [], spans: {} };
const day = 24 * 60 * 60 * 1000;
const now = Date.now();
state.archive = {
  policy: { enabled: true, archiveAfterDays: 30, deleteAfterDays: 14, protectPinned: true },
  archivedAt: (function () {
    const out = {};
    for (const entry of state.archivedEntries || []) out[entry.id] = now - 21 * day;
    return out;
  })(),
  protectedIds: ['s4'],
  archiveDue: 2,
  deleteDue: 1,
  lastRun: { at: now - 42 * 60 * 1000, archived: 2, deleted: 0, reason: 'timer' },
  running: false,
};
const roundsOf = function (id) {
  const entry = (state.entries || []).find(function (item) { return item.id === id; }) || {};
  return { status: 'ready', turns: entry.turns || [], error: '', truncated: false, at: now };
};
state.branches = { s2: { parentId: 's1', atSeq: 40, turnIndex: 2, at: now - day } };
state.tree = { sessionId: 's1', open: true, busy: false, notice: null, rounds: { s1: roundsOf('s1'), s2: roundsOf('s2') } };
// Stress mode mounts the real tree against a long history and an early branch.
if (params.get('rounds')) {
  const count = Math.max(1, Math.min(5000, Number(params.get('rounds')) || 1000));
  const sample = state.entries.find(entry => entry.id === 's1').turns[0];
  state.tree.rounds.s1.turns = Array.from({ length: count }, (_, i) => ({ ...sample, index: i + 1, lastSeq: (i + 1) * 4, state: 'done', prompt: '第 ' + (i + 1) + ' 轮的完整指令 · 检查长会话与分支层级', text: '这是一段回复摘要，用于核对长会话的按需渲染。' }));
}
state.ui = Object.assign({}, state.ui, {
  rollback: {
    status: 'confirm', sessionId: 's1', turnIndex: 2, revertFiles: true, childId: '', error: '', report: null,
    summary: {
      cutIndex: 2, cutSeq: 40, opCount: 7, revertible: true,
      files: [
        { path: 'src/ui.js', added: 42, removed: 11, ops: 2, revertible: true },
        { path: 'src/workspace-ui.js', added: 18, removed: 4, ops: 1, revertible: true },
        { path: 'src/styles.mjs', added: 6, removed: 0, ops: 1, revertible: true },
        { path: 'docs/README.md', added: 0, removed: 3, ops: 1, revertible: false, reason: '文本已变化' },
      ],
      skipped: [{ path: 'dist/bundle.js', turn: 3, reason: '文件已不存在' }],
      observed: [{ path: 'public/logo.png', turn: 3 }],
      warnings: ['另有 1 个文件由命令或脚本改动，能显示差异但不能自动反解；需要你手动处理。'],
      unknown: 0,
    },
  },
});

/** The one state a tab or a card paints. Mirrors entryRing in src/core.mjs. */
const RING_STALL_MS = 10 * 60 * 1000;
const ringOf = function (entry) {
  const toolMs = Math.max(0, Number(entry.currentTool && entry.currentTool.elapsedMs) || 0);
  const busy = entry.running === true || entry.status === 'running' || entry.status === 'tool';
  if (busy && (entry.stalled === true || toolMs >= RING_STALL_MS)) return 'stalled';
  if (busy) return 'run';
  if (entry.status === 'approval' || entry.status === 'question') return 'wait';
  if (entry.unread === true) return 'review';
  return 'idle';
};

/**
 * Live first (the ones waiting on the reader on top), then the pinned ones in
 * tab order. Mirrors switchOrder in src/core.mjs: nothing unrelated is listed.
 */
const switchOrder = function () {
  const list = (state.entries || []).filter(function (entry) { return entry.archived !== true; });
  const byId = new Map(list.map(function (entry) { return [entry.id, entry]; }));
  const isLive = function (entry) {
    return entry.running === true || entry.status === 'running' || entry.status === 'tool'
      || entry.status === 'approval' || entry.status === 'question';
  };
  const needsYou = function (entry) {
    return entry.status === 'approval' || entry.status === 'question' || entry.unread === true;
  };
  const rows = [];
  const seen = new Set();
  list.filter(function (entry) { return isLive(entry) || needsYou(entry); })
    .sort(function (left, right) {
      const rankLeft = needsYou(left) ? 0 : 1;
      const rankRight = needsYou(right) ? 0 : 1;
      if (rankLeft !== rankRight) return rankLeft - rankRight;
      return (Number(right.updatedAt) || 0) - (Number(left.updatedAt) || 0);
    })
    .forEach(function (entry) {
      if (seen.has(entry.id)) return;
      seen.add(entry.id);
      rows.push({ entry: entry, pinned: false, active: true });
    });
  for (const id of state.pinnedIds || []) {
    const entry = byId.get(id);
    if (entry === undefined || seen.has(id)) continue;
    seen.add(id);
    rows.push({ entry: entry, pinned: true, active: false });
  }
  return rows;
};

const listeners = new Set();
let snapshot = state;
const notify = function () {
  snapshot = { ...state };
  listeners.forEach(function (fn) { fn(); });
};

/** The switcher's card list: title, clock, tokens and rounds, nothing else. */
const switcherCards = function () {
  const capturedAt = Date.now();
  return switchOrder().slice(0, 9).map(function (row) {
    const entry = row.entry;
    return {
      id: entry.id,
      title: entry.title || entry.id,
      workspace: entry.workspace || '',
      ring: ringOf(entry),
      pinned: row.pinned === true,
      active: row.active === true,
      section: row.active === true ? 'active' : 'pinned',
      running: entry.running === true,
      status: entry.statusLabel || '',
      turnTimeMs: Math.max(0, Number(entry.turnTimeMs) || 0),
      tokens: Math.max(0, Number(entry.tokenTotal) || 0),
      turns: Math.max(Number(entry.turn) || 0, Array.isArray(entry.turns) ? entry.turns.length : 0),
      updatedAt: Number(entry.updatedAt) || 0,
      capturedAt: capturedAt,
    };
  });
};
state.switcher = { open: false, cards: [], index: 0 };
// Tabs mirror the controller: live sessions first, then the pins, and the
// auto ones carry no close button.
state.ringStallMs = RING_STALL_MS;
state.tabIds = switchOrder().map(function (row) { return row.entry.id; });
state.autoTabIds = state.tabIds.filter(function (id) { return state.pinnedIds.indexOf(id) < 0; });
state.relays = [{
  id: 'r1', sourceId: 's1', mode: 'other', targetId: 's2', trigger: 'done',
  prompt: '把刚才的设计稿接过来，补上暗色主题的那一版。', author: 'model',
  spec: '只写目标与验收标准，不要复述上一轮的细节。', enabled: true,
  once: false, model: { provider: '', model: '', reasoningEffort: '' },
  phase: 'idle', lastError: '', firedAt: 0, createdAt: Date.now() - 3600 * 1000, runs: 2,
}];
state.relayJournal = [{
  id: 'j1', relayId: 'r1', sourceId: 's1', targetId: 's2', at: Date.now() - 40 * 60 * 1000,
  turn: 3, handoff: true, text: '补上暗色主题的那一版。', error: '',
}];
state.relayCatalog = [{
  id: 'p1', name: '服务商', models: [
    { id: 'm1', name: '模型一', efforts: ['low', 'high'], defaultEffort: 'low' },
    { id: 'm2', name: '模型二', efforts: ['medium'], defaultEffort: 'medium' },
  ],
}];
state.ui = Object.assign({}, state.ui, {
  dockTab: mode === 'relay' ? 'relay' : 'active',
  relayEditor: mode === 'relay'
    ? { open: true, seed: { id: 'r1', sourceId: 's1', mode: 'other', targetId: 's2', trigger: 'done', prompt: '把刚才的设计稿接过来，补上暗色主题的那一版。', author: 'model', enabled: true, once: false } }
    : { open: false, seed: null },
});
const posOf = function (id) {
  const ids = (state.split && state.split.ids) || [];
  const at = ids.indexOf(id);
  return at < 0 ? 0 : at;
};

const fakeConversation = function (entry) {
  const lines = [
    { who: 'user', text: entry.turns && entry.turns[entry.turns.length - 1] && entry.turns[entry.turns.length - 1].prompt || '把这一块的交互再收紧一点。' },
    { who: 'agent', text: '先读一下当前实现，再把工具栏收到一枚图标里。' },
    { who: 'tool', text: 'pwsh · 读取 src/workspace-ui.js' },
    { who: 'agent', text: '工具栏已经合并，剩下的间距也调过了。' },
  ];
  return React.createElement('div', { className: 'chrome-fake-conv' },
    lines.map(function (line, index) {
      if (line.who === 'tool') {
        return React.createElement('div', { className: 'chrome-fake-conv__tool', key: 'l' + index },
          React.createElement('span', { className: 'chrome-fake-conv__tooldot' }), line.text);
      }
      return React.createElement('div', { className: 'chrome-fake-conv__line is-' + line.who, key: 'l' + index }, line.text);
    }),
    React.createElement('div', { className: 'chrome-fake-conv__diff' },
      React.createElement('span', { className: 'chrome-fake-conv__plus' }, '+42'),
      React.createElement('span', { className: 'chrome-fake-conv__minus' }, '−9'),
      React.createElement('span', { className: 'chrome-fake-conv__files' }, 'src/workspace-ui.js')),
    // The host marks its composer seat; the board hides it per pane.
    React.createElement('div', { 'data-composer-seat': '' },
      React.createElement('div', { className: 'chrome-fake-conv__composer' }, '继续输入，或按 Enter 发送')));
};

const controller = {
  getSnapshot: function () { return snapshot; },
  subscribe: function (fn) { listeners.add(fn); return function () { listeners.delete(fn); }; },
  ctx: { sessions: null },
  refresh: notify,
  setPref: function (key, value) { state.prefs = Object.assign({}, state.prefs, { [key]: value }); notify(); },
  setArchivePolicy: function (patch) { state.archive = Object.assign({}, state.archive, { policy: Object.assign({}, state.archive.policy, patch) }); notify(); },
  toggleProtected: function (id) {
    const list = state.archive.protectedIds.slice();
    const at = list.indexOf(id);
    if (at < 0) list.push(id); else list.splice(at, 1);
    state.archive = Object.assign({}, state.archive, { protectedIds: list });
    notify();
  },
  runAutoArchive: function () { return Promise.resolve({ archived: 0, deleted: 0 }); },
  unarchiveSessions: function () { return Promise.resolve(true); },
  deleteArchivedSessions: function () { return Promise.resolve(true); },
  markRead: function () {},
  select: function (id) { state.selected = id; notify(); },
  openSession: function (id) { state.currentId = id; notify(); },
  openOverview: function () {},
  openDetail: function (id) { state.selected = id; notify(); },
  openFullDetail: function (id) { state.selected = id; notify(); },
  showSplit: function () { state.split = Object.assign({}, state.split, { view: true, open: true }); notify(); },
  hideSplit: function () { state.split = Object.assign({}, state.split, { view: false }); notify(); },
  closeSplit: function () { state.split = Object.assign({}, state.split, { view: false, open: false, ids: [] }); notify(); },
  setSplitColumns: function (value) { state.prefs = Object.assign({}, state.prefs, { splitColumns: value }); notify(); },
  setSplitRatios: function (axis, ratios) { state.split = Object.assign({}, state.split, axis === 'cols' ? { colRatios: ratios.slice() } : { rowRatios: ratios.slice() }); notify(); },
  resetSplitLayout: function () { state.split = Object.assign({}, state.split, { colRatios: [], rowRatios: [], spans: {} }); notify(); },
  setPaneSpan: function (id, axis) {
    const spans = Object.assign({}, state.split.spans || {});
    const span = Object.assign({ c: 1, r: 1 }, spans[id] || {});
    const key = axis === 'r' ? 'r' : 'c';
    span[key] = span[key] > 1 ? 1 : 2;
    if (span.c === 1 && span.r === 1) delete spans[id]; else spans[id] = span;
    state.split = Object.assign({}, state.split, { spans: spans });
    notify();
    return spans[id] || { c: 1, r: 1 };
  },
  toggleSolo: function (id) { state.split = Object.assign({}, state.split, { solo: state.split.solo === id ? '' : id, focusId: id }); notify(); },
  focusPane: function (id) { state.split = Object.assign({}, state.split, { focusId: id }); notify(); },
  addToSplit: function (id) { state.split = Object.assign({}, state.split, { ids: state.split.ids.concat([id]) }); notify(); },
  removeFromSplit: function (id) { state.split = Object.assign({}, state.split, { ids: state.split.ids.filter(function (item) { return item !== id; }) }); notify(); },
  openTreeIn: function (id) { state.tree = Object.assign({}, state.tree, { sessionId: id, open: true }); notify(); },
  toggleTreeSidebar: function (id) { state.tree = Object.assign({}, state.tree, { sessionId: id, open: state.tree.open !== true }); notify(); },
  treePanelOpen: function () { return state.tree.open === true; },
  treeSidebar: function () { return { isExpanded: function () { return state.tree.open === true; } }; },
  ensureRounds: function () { return null; },
  refreshRounds: function () { return null; },
  clearTreeNotice: function () { state.tree = Object.assign({}, state.tree, { notice: null }); notify(); },
  clearRollback: function () { state.ui = Object.assign({}, state.ui, { rollback: { status: 'idle' } }); notify(); },
  previewRollback: function () { return null; },
  rollbackToRound: function () {},
  readWorkspaceDiff: function () { return Promise.resolve(null); },
  previewFile: function () {},
  jumpToRound: function (sessionId, turn, seq) { window.__roundJump = { sessionId, turn, seq }; },
  togglePin: function (id) {
    const list = state.pinnedIds.slice();
    const at = list.indexOf(id);
    if (at < 0) list.push(id); else list.splice(at, 1);
    state.pinnedIds = list;
    notify();
  },
  reorderPin: function (id, to) {
    const list = state.pinnedIds.filter(function (item) { return item !== id; });
    list.splice(Math.max(0, Math.min(list.length, to)), 0, id);
    state.pinnedIds = list;
    notify();
  },
  setDockOpen: function (open) { state.prefs = Object.assign({}, state.prefs, { dockOpen: open }); notify(); },
  toggleDock: function () { controller.setDockOpen(state.prefs.dockOpen !== true); },
  setDockWidth: function (width) { state.prefs = Object.assign({}, state.prefs, { dockWidth: width }); notify(); },
  setDockTab: function (tab) {
    if (['active', 'pinned', 'split', 'relay', 'archive'].indexOf(tab) < 0) return false;
    if (state.ui.dockTab === tab) return false;
    state.ui = Object.assign({}, state.ui, { dockTab: tab });
    notify();
    return true;
  },
  openRelayEditor: function (seed) {
    state.ui = Object.assign({}, state.ui, { relayEditor: { open: true, seed: seed || { sourceId: state.currentId } } });
    notify();
    return true;
  },
  closeRelayEditor: function () {
    state.ui = Object.assign({}, state.ui, { relayEditor: { open: false, seed: null } });
    notify();
  },
  upsertRelay: function (patch) {
    const next = Object.assign({}, patch);
    const at = state.relays.findIndex(function (relay) { return relay.id === next.id; });
    if (at < 0) next.id = next.id || 'r' + (state.relays.length + 1);
    if (at < 0) state.relays = state.relays.concat([next]); else state.relays = state.relays.map(function (relay, index) { return index === at ? Object.assign({}, relay, next) : relay; });
    notify();
    return next.id;
  },
  removeRelay: function (id) { state.relays = state.relays.filter(function (relay) { return relay.id !== id; }); notify(); },
  toggleRelay: function (id, enabled) {
    state.relays = state.relays.map(function (relay) { return relay.id === id ? Object.assign({}, relay, { enabled: enabled !== false }) : relay; });
    notify();
  },
  runRelayNow: function (id) {
    window.__relayRun = id;
    return Promise.resolve(true);
  },
  loadRelayCatalog: function () { return Promise.resolve(state.relayCatalog); },
  deleteBranch: function () { return Promise.resolve(true); },
  forkFromTurn: function () { return Promise.resolve(null); },
  canFork: function () { return true; },
  stepSwitcher: function (direction) {
    const delta = Number(direction) < 0 ? -1 : 1;
    if (state.switcher.open === true) {
      const count = state.switcher.cards.length;
      state.switcher = Object.assign({}, state.switcher, { index: (state.switcher.index + delta + count) % count });
      notify();
      return true;
    }
    const cards = switcherCards();
    if (cards.length === 0) return false;
    const at = cards.findIndex(function (card) { return card.id === state.currentId; });
    const index = at < 0 ? (delta > 0 ? 0 : cards.length - 1) : (at + delta + cards.length) % cards.length;
    state.switcher = { open: true, cards: cards, index: index };
    notify();
    return true;
  },
  advanceSwitcher: function (direction) { return controller.stepSwitcher(direction); },
  selectSwitcher: function (id) {
    if (state.switcher.open !== true) return false;
    const at = state.switcher.cards.findIndex(function (card) { return card.id === id; });
    if (at < 0 || at === state.switcher.index) return false;
    state.switcher = Object.assign({}, state.switcher, { index: at });
    notify();
    return true;
  },
  commitSwitcher: function () {
    if (state.switcher.open !== true) return false;
    const card = state.switcher.cards[state.switcher.index];
    state.switcher = { open: false, cards: [], index: 0 };
    if (card === undefined) { notify(); return false; }
    state.currentId = card.id;
    notify();
    return true;
  },
  cancelSwitcher: function () {
    if (state.switcher.open !== true) return false;
    state.switcher = { open: false, cards: [], index: 0 };
    notify();
    return true;
  },
  setPaneSession: function (paneId, sessionId) {
    const ids = state.split.ids.slice();
    const at = ids.indexOf(paneId);
    if (at < 0) return false;
    const existing = ids.indexOf(sessionId);
    if (existing >= 0) { ids[existing] = paneId; ids[at] = sessionId; } else { ids[at] = sessionId; }
    if (state.split.focusId === paneId) state.split.focusId = sessionId;
    state.split = Object.assign({}, state.split, { ids: ids });
    notify();
    return true;
  },
  reorderPane: function (fromId, toId) {
    const ids = state.split.ids.slice();
    const from = ids.indexOf(fromId);
    const to = ids.indexOf(toId);
    if (from < 0 || to < 0 || from === to) return false;
    ids.splice(from, 1);
    ids.splice(to, 0, fromId);
    state.split = Object.assign({}, state.split, { ids: ids });
    notify();
    return true;
  },
};
window.__chromeState = state;
window.__chromeController = controller;

const mod = window.__dshDef.factory(function (name) {
  if (name === 'react') return React;
  if (name === 'react-dom') return { createPortal: function (element, node) { return ReactDOM.createPortal(element, node); } };
  throw new Error('unknown module ' + name);
});
const parts = mod.__components;
const createElement = React.createElement;

/* ---- page shell ---------------------------------------------------------- */

const root = document.getElementById('root');
const view = document.createElement('div');
view.className = 'chrome'
  + (params.get('theme') === 'dark' ? ' is-dark' : '')
  + (params.get('right') === '0' ? ' chrome--noRight' : '');
view.innerHTML = [
  '<aside class="chrome__sidebar sidebarCol"><div class="chrome__brand">DeepSeek Harness</div>',
  '<div class="chrome__nav"><span class="is-active">会话</span><span>工作区</span><span>插件</span></div>',
  '<div class="chrome__ghost"></div><div class="chrome__ghost"></div><div class="chrome__ghost is-short"></div></aside>',
  '<main class="chrome__center centerCol"><div class="chrome__body" id="center"></div></main>',
  '<aside class="chrome__right rightbarCol"><div class="chrome__righthead">右栏</div><div class="chrome__rightbody" id="right"></div></aside>',
].join('');
root.appendChild(view);

const mount = function (node, element) {
  ReactDOM.createRoot(node).render(element);
};

const UseRadar = function (props) {
  const value = React.useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  return props.children(value);
};

// Each pane renders the host's own conversation factory behind a session
// provider; the factory owns the composer, so a pane adds nothing else.
const live = {
  renderFactory: function (name, ownerProps) {
    return createElement('div', { className: 'chrome-fake-slot', 'data-factory': name }, fakeConversation(ownerProps || {}));
  },
  SessionProvider: function (props) {
    const entry = (state.entries || []).find(function (item) { return item.id === props.session; }) || {};
    return createElement('div', { className: 'chrome-fake-session' }, props.children || fakeConversation(entry));
  },
};
// The panes retain a real session reference in production; this stub keeps the
// harness free of a live host.
if (!controller.ctx) controller.ctx = {};
controller.ctx.sessions = {
  retain: function (id) { return { ready: Promise.resolve(), release: function () {}, id: id }; },
};

if (mode === 'tabs' || mode === 'all') {
  const holder = document.createElement('div');
  document.body.appendChild(holder);
  mount(holder, createElement(parts.WorkspaceTabs, { controller: controller }));
}
if (mode === 'dock' || mode === 'all') {
  const holder = document.createElement('div');
  document.body.appendChild(holder);
  mount(holder, createElement(parts.SessionDock, { controller: controller }));
}
if (mode === 'settings') {
  mount(document.getElementById('right'), createElement(UseRadar, null, function (value) {
    return createElement(parts.PrefsSidebar, { controller: controller, prefs: value.prefs, state: value, variant: 'sidebar' });
  }));
}
if (mode === 'tree') {
  state.prefs = Object.assign({}, state.prefs, { dockOpen: false });
  mount(document.getElementById('right'), createElement(UseRadar, null, function (value) {
    return createElement(parts.TreePanel, { controller: controller, sessionId: value.currentId });
  }));
}
if (mode === 'split' || mode === 'all') {
  mount(document.getElementById('center'), createElement(UseRadar, null, function () {
    return createElement(parts.SplitWorkspace, { controller: controller, live: live });
  }));
}
if (mode === 'rollback') {
  const holder = document.createElement('div');
  document.body.appendChild(holder);
  mount(holder, createElement(parts.RollbackDialog, { controller: controller }));
}
if (mode === 'relay') {
  // The dock on its relay page, with the editor open over it.
  const holder = document.createElement('div');
  document.body.appendChild(holder);
  mount(holder, createElement(parts.SessionDock, { controller: controller }));
  const editor = document.createElement('div');
  document.body.appendChild(editor);
  mount(editor, createElement(parts.RelayDialog, { controller: controller }));
}
if (mode === 'manager') {
  // The full session-manager page in the center column, on its relay section.
  mount(document.getElementById('center'), createElement(UseRadar, null, function () {
    return createElement(parts.RadarPage, { controller: controller });
  }));
  // The relay editor is an overlay seat in the host, not part of the page.
  const editor = document.createElement('div');
  document.body.appendChild(editor);
  mount(editor, createElement(parts.RelayDialog, { controller: controller }));
}
window.__dsrHarness = { controller: controller, snapshot: function () { return controller.getSnapshot(); } };
if (mode === 'pinfab') {
  const holder = document.createElement('div');
  document.body.appendChild(holder);
  mount(holder, createElement(parts.PinCurrentButton, { controller: controller }));
}
if (mode === 'switcher' || mode === 'switch') {
  const holder = document.createElement('div');
  document.body.appendChild(holder);
  mount(holder, createElement(parts.SessionSwitcher, { controller: controller }));
  controller.stepSwitcher(1);
}
if (mode === 'tabs' || mode === 'all' || mode === 'split' || mode === 'switcher' || mode === 'switch') {
  // The switcher is an overlay occupant in the real host; keep it mounted so the
  // Ctrl+Tab gesture can be exercised here too.
  if (mode !== 'switcher' && mode !== 'switch') {
    const holder = document.createElement('div');
    document.body.appendChild(holder);
    mount(holder, createElement(parts.SessionSwitcher, { controller: controller }));
  }
}