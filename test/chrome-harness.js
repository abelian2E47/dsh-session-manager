/* Visual harness for the session chrome: the browser-style tab strip, the right
   dock, the split monitor, the settings sheet, the rewind dialog and the tree.
   Modes: ?mode=tabs | dock | split | settings | tree | rollback | all */

const base = __STATE__;
const params = new URLSearchParams(location.search);
const mode = params.get('mode') || 'all';
if (params.get('theme') === 'dark') document.body.dataset.dsDarkTheme = '';

const state = JSON.parse(JSON.stringify(base));
state.currentId = 's1';
state.selected = null;
state.pinnedIds = ['s1', 's2', 's3'];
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
    turn.diff = { added: 42, removed: 9, files: 4 };
  });
}
state.prefs = Object.assign({}, state.prefs, {
  tabBar: true,
  dockOpen: mode === 'dock' || (mode === 'all' && params.get('dock') !== '0'),
  dockWidth: 352,
  splitColumns: 0,
  autoArchive: true,
  archiveAfterDays: 30,
  archiveDeleteDays: 14,
  protectPinned: true,
});
state.split = { open: true, view: true, ids: ['s1', 's2', 's3'], focusId: 's2', solo: '', columns: 0 };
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

const listeners = new Set();
let snapshot = state;
const notify = function () {
  snapshot = { ...state };
  listeners.forEach(function (fn) { fn(); });
};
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
    React.createElement('div', { className: 'chrome-fake-conv__composer' }, '继续输入，或按 Enter 发送'));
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
  deleteBranch: function () { return Promise.resolve(true); },
  forkFromTurn: function () { return Promise.resolve(null); },
  canFork: function () { return true; },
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
  '<aside class="chrome__sidebar"><div class="chrome__brand">DeepSeek Harness</div>',
  '<div class="chrome__nav"><span class="is-active">会话</span><span>工作区</span><span>插件</span></div>',
  '<div class="chrome__ghost"></div><div class="chrome__ghost"></div><div class="chrome__ghost is-short"></div></aside>',
  '<main class="chrome__center"><div class="chrome__body" id="center"></div></main>',
  '<aside class="chrome__right"><div class="chrome__righthead">右栏</div><div class="chrome__rightbody" id="right"></div></aside>',
].join('');
root.appendChild(view);

const mount = function (node, element) {
  ReactDOM.createRoot(node).render(element);
};

const UseRadar = function (props) {
  const value = React.useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  return props.children(value);
};

const live = {
  renderSlot: function () { return createElement('div', { className: 'chrome-fake-slot' }); },
  SessionProvider: function (props) {
    const entry = (state.entries || []).find(function (item) { return item.id === props.session; }) || {};
    return createElement('div', { className: 'chrome-fake-session' }, fakeConversation(entry));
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
if (mode === 'fab') {
  const holder = document.createElement('div');
  document.body.appendChild(holder);
  mount(holder, createElement(parts.TreeFab, { controller: controller }));
}