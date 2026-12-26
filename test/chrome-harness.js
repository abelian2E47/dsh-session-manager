/* Visual harness for the session chrome: the browser-style tab strip, the right
   dock, the split monitor, the settings sheet, the pi-style tree, the Git tree, the
   Ctrl+Tab card overlay, the pinned rail and the relay editor.
   Modes: ?mode=tabs | dock | split | settings | tree | git | palette | relay | pinfab | all */

const base = __STATE__;
const params = new URLSearchParams(location.search);
const mode = params.get('mode') || 'all';
if (params.get('theme') === 'dark') document.body.dataset.dsDarkTheme = '';

const state = JSON.parse(JSON.stringify(base));
state.currentId = 's1';
state.selected = null;
// Three pins are live, one (s5) is idle, so the switch sheet has both sections.
state.pinnedIds = ['s1', 's2', 's3', 's5'];
// Keep the projected pin flag in step with the pin order, the way the real
// controller does in buildSnapshot(): the palette filter and rows read entry.pinned.
for (const entry of state.entries) {
  entry.pinned = state.pinnedIds.includes(entry.id) && entry.archived !== true && entry.origin !== 'subagent';
}
// Freshness for the tab order: a couple of sessions touched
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
state.split = {
  open: true, view: mode === 'split' || mode === 'all', ids: ['s1', 's2', 's3'], focusId: 's2', solo: '',
  columns: 0, colRatios: [], rowRatios: [], spans: {},
  presetId: 'builtin-grid',
  presets: [
    { id: 'builtin-grid', name: '等分平铺', columns: 2, tracks: [], rows: [], spans: [], builtin: true },
    { id: 'builtin-three', name: '三栏并排', columns: 3, tracks: [], rows: [], spans: [], builtin: true },
    { id: 'builtin-main', name: '主次分明', columns: 3, tracks: [0.56, 0.22, 0.22], rows: [], spans: [{ index: 0, c: 2, r: 1 }, { index: 1, c: 1, r: 2 }], builtin: true },
    { id: 'builtin-focus', name: '单栏大图', columns: 1, tracks: [], rows: [], spans: [], builtin: true },
    { id: 'builtin-stack', name: '上下两行', columns: 2, tracks: [], rows: [0.5, 0.5], spans: [], builtin: true },
    { id: 'mine-review', name: '评审布局', columns: 2, tracks: [0.7, 0.3], rows: [], spans: [], builtin: false },
  ],
};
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
/** Fake raw-log entries, shaped like collectConversationNodes() in the real controller. */
const nodesOf = function (id, turns) {
  const nodes = [];
  turns.forEach(function (turn) {
    const base = Number(turn.firstSeq) || ((Number(turn.index) || 1) * 10 - 9);
    if (turn.prompt) nodes.push({ id: id + ':' + base, sessionId: id, seq: base, turn: turn.index, time: Number(turn.startedAt) || now, role: 'user', text: turn.prompt, preview: turn.prompt.replace(/\s+/g, ' ').slice(0, 200) });
    let next = base + 1;
    if (turn.text) nodes.push({ id: id + ':' + next, sessionId: id, seq: next++, turn: turn.index, time: Number(turn.startedAt) || now, role: 'assistant', text: turn.text, preview: turn.text.replace(/\s+/g, ' ').slice(0, 200) });
  });
  return nodes;
};
const roundsOf = function (id) {
  const entry = (state.entries || []).find(function (item) { return item.id === id; }) || {};
  return { status: 'ready', turns: entry.turns || [], nodes: nodesOf(id, entry.turns || []), error: '', truncated: false, at: now };
};
state.branches = { s2: { parentId: 's1', atSeq: 5, turnIndex: 1, at: now - day } };
state.tree = { sessionId: 's1', mode: params.get('mode') === 'git' ? 'git' : 'chat', open: true, busy: false, notice: null, labels: { 's1:1': '线上问题' }, rounds: { s1: roundsOf('s1'), s2: roundsOf('s2') } };
// Stress mode mounts the real tree against a long history and an early branch.
if (params.get('rounds')) {
  const count = Math.max(1, Math.min(5000, Number(params.get('rounds')) || 1000));
  const sample = state.entries.find(entry => entry.id === 's1').turns[0];
  state.tree.rounds.s1.turns = Array.from({ length: count }, (_, i) => ({ ...sample, index: i + 1, firstSeq: i * 4 + 1, lastSeq: (i + 1) * 4, state: 'done', prompt: '第 ' + (i + 1) + ' 轮的完整指令 · 检查长会话与分支层级', text: '这是一段回复摘要，用于核对长会话的按需渲染。', chain: [] }));
  state.tree.rounds.s1.nodes = nodesOf('s1', state.tree.rounds.s1.turns);
}
// Private git snapshot fixture for the Sidebar Git view (no real git in the harness).
const gitCommits = [
  { hash: '9f3c2d1a4b5c6d7e8f901234567890abcdef1234', short: '9f3c2d1', parents: ['8c2b1a09f3c2d1a4b5c6d7e8f901234567890abcd'], kind: 'turn', sessionId: 's1', turn: 3, title: '', subject: 'snapshot: turn 3', committedAt: now - 6 * 60 * 1000, authoredAt: now - 6 * 60 * 1000 },
  { hash: '8c2b1a09f3c2d1a4b5c6d7e8f901234567890abcd', short: '8c2b1a0', parents: ['1aa2bb3cc4dd5ee6ff7788990011223344556677'], kind: 'turn', sessionId: 's1', turn: 2, title: '', subject: 'snapshot: turn 2', committedAt: now - 42 * 60 * 1000, authoredAt: now - 42 * 60 * 1000 },
  { hash: '1aa2bb3cc4dd5ee6ff7788990011223344556677', short: '1aa2bb3', parents: [], kind: 'baseline', sessionId: '', turn: 0, title: 'workspace baseline', subject: 'snapshot: baseline', committedAt: now - day, authoredAt: now - day },
];
const gitDiff = ['diff --git a/src/ui.js b/src/ui.js', '--- a/src/ui.js', '+++ b/src/ui.js', '@@ -1182,6 +1182,8 @@', ' function SessionTree(props) {', '+  return h(PiTreeView, props);', '+}', ' }'].join('\n');
state.git = {
  workspaces: {
    'ws:s1': { status: 'ready', enabled: true, hasHistory: true, workspacePath: state.entries[0].cwd || 'E:\\Code\\session-manager', branch: 'main', head: gitCommits[0].hash, commitCount: 3, baseline: gitCommits[2].hash, repoDir: 'C:\\Users\\demo\\.dsh\\session-manager\\git\\repos\\demo' },
  },
  history: { 'ws:s1': { status: 'ready', enabled: true, branch: 'main', head: gitCommits[0].hash, total: 3, commits: gitCommits } },
  details: { ['ws:s1:' + gitCommits[0].hash]: { status: 'ready', commit: gitCommits[0], files: [{ path: 'src/ui.js', status: 'modified', added: 2, removed: 0 }, { path: 'docs/session-tree.png', status: 'added', added: null, removed: null, binary: true }], totalFiles: 2, diff: gitDiff, truncated: false } },
  notice: null, restoring: null,
};
state.ui = Object.assign({}, state.ui, { palettePaneId: '', paletteCreate: { status: 'idle', workspace: '', error: '' }, treePopup: { open: false, sessionId: '' }, tree: { sessionId: 's1', mode: params.get('mode') === 'git' ? 'git' : 'chat' } });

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
  const list = (state.entries || []).filter(function (entry) { return entry.archived !== true && entry.origin !== 'subagent'; });
  const byId = new Map(list.map(function (entry) { return [entry.id, entry]; }));
  const pins = new Set(state.pinnedIds || []);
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
      rows.push({ entry: entry, pinned: pins.has(entry.id), active: true });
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
const refreshTabs = function () {
  const rows = switchOrder();
  const pinnedIds = state.pinnedIds || [];
  const eligiblePins = pinnedIds.filter(function (id) {
    const entry = (state.entries || []).find(function (item) { return item.id === id; });
    return entry !== undefined && entry.archived !== true && entry.origin !== 'subagent';
  });
  state.activeTabIds = rows.filter(function (row) { return row.active; }).map(function (row) { return row.entry.id; });
  state.pinnedTabIds = eligiblePins;
  state.tabMode = (state.prefs && state.prefs.tabMode) === 'active' ? 'active' : 'pinned';
  state.tabIds = state.tabMode === 'pinned' ? state.pinnedTabIds : state.activeTabIds;
  state.autoTabIds = state.tabMode === 'active' ? state.tabIds.filter(function (id) { return pinnedIds.indexOf(id) < 0; }) : [];
};
const notify = function () {
  refreshTabs();
  snapshot = { ...state };
  listeners.forEach(function (fn) { fn(); });
};

// One bar, switched between the active list and the pin list.
state.ringStallMs = RING_STALL_MS;
refreshTabs();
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
  dockTab: mode === 'relay' ? 'relay' : (params.get('docktab') || 'sessions'),
  relayEditor: mode === 'relay'
    ? { open: true, seed: { id: 'r1', sourceId: 's1', mode: 'other', targetId: 's2', trigger: 'done', prompt: '把刚才的设计稿接过来，补上暗色主题的那一版。', author: 'model', enabled: true, once: false } }
    : { open: false, seed: null },
});
// Publish the relay fixtures and the initial dock tab too: the snapshot is a
// shallow copy, so it has to be taken after every top-level fixture field.
notify();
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
  openSession: function (id) {
    // The real controller drops every floating surface on a switch.
    state.currentId = id;
    state.ui = Object.assign({}, state.ui, { paletteOpen: false, palettePaneId: '', paletteCreate: { status: 'idle', workspace: '', error: '' }, treePopup: { open: false, sessionId: '' } });
    notify();
  },
  openPalette: function (paneId) {
    const target = typeof paneId === 'string' && state.split.ids.includes(paneId) ? paneId
      : state.split.view === true && state.split.open === true && state.split.ids.includes(state.split.focusId) ? state.split.focusId : '';
    state.ui = Object.assign({}, state.ui, { paletteOpen: true, palettePaneId: target, paletteCreate: { status: 'idle', workspace: '', error: '' }, treePopup: { open: false, sessionId: '' } });
    notify();
    return true;
  },
  closePalette: function () {
    if (state.ui.paletteOpen !== true) return false;
    state.ui = Object.assign({}, state.ui, { paletteOpen: false, palettePaneId: '', paletteCreate: { status: 'idle', workspace: '', error: '' } });
    notify();
    return true;
  },
  openTreePopup: function (sessionId) {
    const target = typeof sessionId === 'string' && sessionId !== ''
      ? sessionId
      : (state.split.view === true && state.split.open === true && state.split.ids.includes(state.split.focusId) ? state.split.focusId : (state.currentId || ''));
    if (target === '') return false;
    state.ui = Object.assign({}, state.ui, {
      paletteOpen: false, palettePaneId: '', paletteCreate: { status: 'idle', workspace: '', error: '' },
      treePopup: { open: true, sessionId: target },
    });
    notify();
    return true;
  },
  closeTreePopup: function () {
    if (!state.ui.treePopup || state.ui.treePopup.open !== true) return false;
    state.ui = Object.assign({}, state.ui, { treePopup: { open: false, sessionId: '' } });
    notify();
    return true;
  },
  toggleTreePopup: function (sessionId) {
    if (state.ui.treePopup && state.ui.treePopup.open === true) {
      controller.closeTreePopup();
      return false;
    }
    return controller.openTreePopup(sessionId);
  },
  pickPaletteSession: function (id) {
    const paneId = state.ui.palettePaneId || '';
    const replace = paneId !== '' && state.split.view === true && state.split.open === true && state.split.ids.includes(paneId);
    state.ui = Object.assign({}, state.ui, { paletteOpen: false, palettePaneId: '', paletteCreate: { status: 'idle', workspace: '', error: '' } });
    if (replace) {
      if (id === paneId) { notify(); return true; }
      return controller.setPaneSession(paneId, id);
    }
    controller.openSession(id);
    return true;
  },
  createPaletteSession: function (scope, prompt) {
    const needle = String(scope || '').toLowerCase();
    const target = (state.workspaces || []).find(function (item) {
      return String(item.title || '').toLowerCase() === needle || String(item.id || '').toLowerCase() === needle || String(item.title || '').toLowerCase().indexOf(needle) >= 0;
    });
    if (!target) {
      state.ui = Object.assign({}, state.ui, { paletteCreate: { status: 'error', workspace: scope, error: '找不到这个工作区' } });
      notify();
      return Promise.resolve(null);
    }
    const id = 'created-session-' + (state.entries.length + 1);
    const entry = { id: id, title: String(prompt || '').slice(0, 40), workspace: target.title, running: true, status: 'running', updatedAt: Date.now(), turn: 1 };
    state.entries = state.entries.concat([entry]);
    state.currentId = id;
    state.ui = Object.assign({}, state.ui, { paletteOpen: false, palettePaneId: '', paletteCreate: { status: 'done', workspace: target.title, error: '' } });
    state.split = Object.assign({}, state.split, { view: false });
    window.__paletteCreated = { id: id, workspace: target.title || target.id, workspaceId: target.id, prompt: prompt };
    notify();
    return Promise.resolve(id);
  },
  openOverview: function () {},
  openDetail: function (id) { state.selected = id; notify(); },
  openFullDetail: function (id) { state.selected = id; notify(); },
  showSplit: function () { state.split = Object.assign({}, state.split, { view: true, open: true }); notify(); },
  hideSplit: function () { state.split = Object.assign({}, state.split, { view: false }); notify(); },
  setTabMode: function (value) {
    const next = value === 'active' ? 'active' : 'pinned';
    if (state.prefs.tabMode === next) return false;
    state.prefs = Object.assign({}, state.prefs, { tabMode: next });
    notify();
    return true;
  },
  toggleTabMode: function () {
    const next = state.prefs.tabMode === 'active' ? 'pinned' : 'active';
    controller.setTabMode(next);
    return next;
  },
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
  fillSplit: function (ids) {
    const list = (state.split.ids || []).slice();
    let added = 0;
    for (const id of ids || []) {
      if (list.length >= 3) break;
      if (list.indexOf(id) >= 0) continue;
      list.push(id);
      added += 1;
    }
    if (added === 0) return 0;
    state.split = Object.assign({}, state.split, { ids: list, open: true });
    notify();
    return added;
  },
  removeFromSplit: function (id) { state.split = Object.assign({}, state.split, { ids: state.split.ids.filter(function (item) { return item !== id; }) }); notify(); },
  openTreeIn: function (id) { state.tree = Object.assign({}, state.tree, { sessionId: id, open: true }); notify(); },
  ensureRounds: function () { return null; },
  refreshRounds: function () { return null; },
  clearTreeNotice: function () { state.tree = Object.assign({}, state.tree, { notice: null }); notify(); },
  setTreeMode: function (mode) { state.tree = Object.assign({}, state.tree, { mode: mode === 'git' ? 'git' : 'chat' }); notify(); },
  openGitIn: function (id) { state.tree = Object.assign({}, state.tree, { sessionId: id, mode: 'git', open: true }); notify(); },
  setTreeLabel: function (id, label) { state.tree.labels = Object.assign({}, state.tree.labels, { [id]: label }); notify(); },
  rewindFromNode: function (sessionId, node) { window.__rewindFromNode = { sessionId: sessionId, node: node }; return Promise.resolve('child'); },
  returnToBranch: function (target, hide) { window.__returnToBranch = { target: target, hide: hide }; return Promise.resolve(true); },
  clearRewindNotice: function () { state.rewind = { status: 'idle' }; notify(); },
  gitTarget: function (sessionId) { return { key: 'ws:' + sessionId, workspaceId: sessionId, sessionId: sessionId }; },
  loadGitStatus: function () { return Promise.resolve(state.git.workspaces['ws:s1']); },
  loadGitTree: function () { return Promise.resolve(state.git.history['ws:s1']); },
  loadGitDetails: function () { return Promise.resolve(state.git.details['ws:s1:' + gitCommits[0].hash]); },
  clearGitNotice: function () { state.git.notice = null; notify(); },
  setGitEnabled: function (sessionId, enabled) {
    const key = 'ws:' + sessionId;
    const current = state.git.workspaces[key] || {};
    state.git.workspaces[key] = Object.assign({}, current, { enabled: enabled === true, status: 'ready', hasHistory: enabled === true || current.hasHistory === true, commitCount: enabled === true ? 1 : current.commitCount || 0 });
    state.git.notice = { key: key, kind: 'done', text: enabled === true ? '已启用：基线已记录，之后每轮有文件改动会提交一次' : '已停用：不会再有新的自动快照，历史仍保留在私有仓库中' };
    notify();
    return Promise.resolve(state.git.workspaces[key]);
  },
  restoreGitCommit: function (sessionId, commit) {
    window.__gitRestore = { sessionId: sessionId, commit: commit };
    state.git.notice = { key: 'ws:' + sessionId, kind: 'done', text: '工作区文件已恢复，当前状态已先备份' };
    notify();
    return Promise.resolve({ ok: true, changed: true });
  },
  readWorkspaceDiff: function () { return Promise.resolve(null); },
  previewFile: function () {},
  jumpToRound: function (sessionId, turn, seq) { window.__roundJump = { sessionId, turn, seq }; },
  togglePin: function (id) {
    const entry = state.entries.find(function (item) { return item.id === id; });
    if (!entry || entry.origin === 'subagent' || entry.archived === true) return false;
    const list = state.pinnedIds.slice();
    const at = list.indexOf(id);
    if (at < 0) list.push(id); else list.splice(at, 1);
    state.pinnedIds = list;
    entry.pinned = list.includes(id);
    notify();
    return entry.pinned;
  },
  reorderPin: function (id, to) {
    const list = state.pinnedIds.filter(function (item) { return item !== id; });
    list.splice(Math.max(0, Math.min(list.length, to)), 0, id);
    state.pinnedIds = list;
    notify();
  },
  reorderPinOnto: function (id, targetId) {
    if (id === targetId || !state.pinnedIds.includes(id) || !state.pinnedIds.includes(targetId)) return false;
    const list = state.pinnedIds.filter(function (item) { return item !== id; });
    const to = list.indexOf(targetId);
    if (to < 0) return false;
    list.splice(to, 0, id);
    state.pinnedIds = list;
    notify();
    return true;
  },
  setDockOpen: function (open) { state.prefs = Object.assign({}, state.prefs, { dockOpen: open }); notify(); },
  toggleDock: function () { controller.setDockOpen(state.prefs.dockOpen !== true); },
  setDockWidth: function (width) { state.prefs = Object.assign({}, state.prefs, { dockWidth: width }); notify(); },
  setDockTab: function (tab) {
    const next = tab === 'active' || tab === 'pinned' ? 'sessions' : tab;
    if (['sessions', 'split', 'relay', 'archive'].indexOf(next) < 0) return false;
    if (state.ui.dockTab === next) return false;
    state.ui = Object.assign({}, state.ui, { dockTab: next });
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

// Mirror the host's session-scoped slot contract. The plugin seat receives a
// bound renderSlot and SessionProvider; each pane wraps a retained reference in
// that provider, and the private child renders the host's embedded
// conversation.content factory. The fake factory below stands in for the real
// native conversation DOM (message stream, tool row and composer all remain).
const NativeSessionContext = React.createContext(null);
const nativeFactoryCalls = [];
window.__nativeFactoryCalls = nativeFactoryCalls;
function HarnessNativeConversation() {
  const reference = React.useContext(NativeSessionContext);
  const id = reference && reference.id;
  const entry = (state.entries || []).find(function (item) { return item.id === id; }) || {};
  const session = { blank: false, awaitingFirstTurn: false, running: entry.running === true, openState: 'open', promptAttempted: true };
  const conversation = { activeTargets: new Set([id]) };
  const sessions = { byId: {} };
  sessions.byId[id] = { blank: false };
  return createElement(parts.SplitConversationSurface, {
    sessionId: id,
    useSession: function (select) { return select(session); },
    useConversation: function (select) { return select(conversation); },
    useSessions: function (select) { return select(sessions); },
    openWorkspace: function () {},
    renderFactorySlot: function (name, input) {
      nativeFactoryCalls.push({ session: id, name: name, variant: input.variant, phase: input.phase, hero: input.hero });
      window.__chromeState.nativeFactoryCalls = nativeFactoryCalls;
      return createElement('div', {
        className: 'chrome-fake-slot', 'data-native-factory': name, 'data-native-session': id,
        'data-conversation-variant': input.variant, 'data-content-phase': input.phase,
      }, fakeConversation(entry));
    },
  });
}
const nativeHost = {
  SessionProvider: function (props) {
    return createElement(NativeSessionContext.Provider, { value: props.session }, props.children);
  },
  renderSlot: function (name) {
    if (name !== mod.__treeHelpers.SPLIT_NATIVE_SLOT) return null;
    return createElement(HarnessNativeConversation, { key: 'native' });
  },
};
// The panes retain a real session reference in production; this stub keeps the
// harness free of a live host and records the facets each pane requested.
if (!controller.ctx) controller.ctx = {};
controller.ctx.sessions = {
  retain: function (id, options) {
    window.__chromeState.retainCalls = (window.__chromeState.retainCalls || []).concat([{ id: id, options: options }]);
    return { ready: Promise.resolve(), release: function () {}, id: id };
  },
};

window.__dsrHarness = window.__dsrHarness || {};
if (mode === 'tabs' || mode === 'all') {
  const holder = document.createElement('div');
  document.body.appendChild(holder);
  mount(holder, createElement(parts.WorkspaceTabs, { controller: controller }));
}
if (mode === 'dock' || mode === 'all') {
  const holder = document.createElement('div');
  document.body.appendChild(holder);
  mount(holder, createElement(parts.SessionDock, { controller: controller }));
  // The plugin's seat holds its own controller, not this one; the tabs are read
  // back from state.ui below to see whether the press landed.
  window.__dsrHarness.dock = holder;
}
if (mode === 'dock' || mode === 'all' || mode === 'palette') {
  // The real shell.overlay keeps the radar Dock mounted even while closed, and
  // that is what registers the in-page shortcut fallback when the host refuses
  // the commands. Mount it hidden here so Alt+T and friends stay testable.
  const radarHolder = document.createElement('div');
  document.body.appendChild(radarHolder);
  mount(radarHolder, createElement(parts.Dock, { controller: controller }));
}
if (mode === 'settings') {
  mount(document.getElementById('right'), createElement(UseRadar, null, function (value) {
    return createElement(parts.PrefsSidebar, { controller: controller, prefs: value.prefs, state: value, variant: 'sidebar' });
  }));
}
if (mode === 'tree' || mode === 'git') {
  state.prefs = Object.assign({}, state.prefs, { dockOpen: false });
  mount(document.getElementById('right'), createElement(UseRadar, null, function (value) {
    return createElement(parts.TreePanel, { controller: controller, sessionId: value.currentId });
  }));
}
if (mode === 'split' || mode === 'all') {
  mount(document.getElementById('center'), createElement(UseRadar, null, function () {
    return createElement(parts.SplitWorkspace, {
      controller: controller,
      renderSlot: nativeHost.renderSlot,
      SessionProvider: nativeHost.SessionProvider,
    });
  }));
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
if (params.get('report')) {
  window.__dsrReport = [];
  const note = function (text) {
    window.__dsrReport.push(String(text));
    const log = document.getElementById('dsr-report') || document.querySelector('#root').appendChild(Object.assign(document.createElement('pre'), { id: 'dsr-report' }));
    log.textContent = window.__dsrReport.join('\n');
  };
  // React re-throws render errors from a timeout, which reaches us as an opaque
  // "Script error"; the stacks this records are the only way to see the cause.
  const lastLine = function () {
    const stack = String(new Error().stack || '').split('\n');
    return stack.slice(0, 6).map(function (line) { return line.trim().slice(0, 120); }).join(' | ');
  };
  window.addEventListener('error', function (event) {
    note('error: ' + (event.error && event.error.stack || event.message) + ' @ ' + lastLine());
  });
  window.addEventListener('unhandledrejection', function (event) { note('rejection: ' + event.reason); });
  const errorOf = function (error) {
    return error && error.message ? (error.message + '\n' + String(error.stack || '')) : String(error);
  };
  const nativeTimeout = window.setTimeout;
  window.setTimeout = function (fn, delay) {
    const args = Array.prototype.slice.call(arguments, 2);
    const run = args.length > 0 ? function () { return fn.apply(window, args); } : function () { return fn(); };
    return nativeTimeout(function () {
      try { return run(); } catch (error) { note('timeout-throw: ' + errorOf(error)); throw error; }
    }, delay);
  };
  // The dock's tab click re-renders the whole panel; a throw there leaves a
  // blank page, so it is recorded before the patched timer can swallow it.
  var nativeAdd = window.addEventListener;
  nativeAdd('error', function (event) { note('window-error: ' + errorOf(event.error)); }, true);
  note('mode=' + mode + ' start');
  const tick = function (left) {
    note('tick ' + left + ' clicked=' + String(window.__dsrClicked) + ' seat=' + String(window.__dsrSeat) + ' tab=' + String(window.__dsrTab) + ' dock=' + String(document.querySelector('[data-docktab]') !== null));
    if (left > 0) window.setTimeout(function () { tick(left - 1); }, 200);
  };
  window.setTimeout(function () { tick(4); }, 400);
}
// A screenshot can't click, so ?click=<docktab> presses that dock tab once the
// strip is on the page; without it the dock stays on its first tab.
if (params.get('click')) {
  const want = params.get('click');
  let tries = 0;
  const press = function () {
    const button = document.querySelector('[data-docktab="' + want + '"]');
    if (button) {
      // The plugin's seat kept its own controller instance, so the tab that is
      // selected afterwards is what proves the press landed.
      try {
        button.click();
        window.__dsrClicked = 'ok:' + String(button.getAttribute('aria-selected'));
      } catch (error) {
        window.__dsrClicked = 'threw:' + String(error && error.message);
      }
      return;
    }
    if (++tries < 80) setTimeout(press, 50);
  };
  const start = function () { window.setTimeout(press, 60); };
  // Before the page loads there is no DOM to look in, and params.get is only
  // read after the controller exists, which is what lands us here.
  if (document.readyState === 'complete') start();
  else window.addEventListener('load', start);
}
if (mode === 'pinfab') {
  const holder = document.createElement('div');
  document.body.appendChild(holder);
  mount(holder, createElement(parts.PinCurrentButton, { controller: controller }));
}
if (mode === 'palette' || mode === 'all') {
  // The quick-open field is an overlay occupant in the real host too: mounted
  // everywhere, rendering nothing until Ctrl+F opens it.
  if (mode === 'palette') {
    state.prefs = Object.assign({}, state.prefs, { dockOpen: true });
    state.ui = Object.assign({}, state.ui, { paletteOpen: true });
    // The snapshot is a shallow copy taken earlier; publish the fixture state
    // before the first mount so the palette and dock open on load.
    notify();
  }
  const dock = document.createElement('div');
  if (mode === 'palette') {
    document.body.appendChild(dock);
    mount(dock, createElement(parts.SessionDock, { controller: controller }));
  }
  const holder = document.createElement('div');
  document.body.appendChild(holder);
  mount(holder, createElement(parts.SessionPalette, { controller: controller }));
  const treeHolder = document.createElement('div');
  document.body.appendChild(treeHolder);
  mount(treeHolder, createElement(parts.SessionTreePopup, { controller: controller }));
}
if (mode === 'treepopup') {
  state.prefs = Object.assign({}, state.prefs, { dockOpen: false });
  state.ui = Object.assign({}, state.ui, { treePopup: { open: true, sessionId: state.currentId } });
  notify();
  const holder = document.createElement('div');
  document.body.appendChild(holder);
  mount(holder, createElement(parts.SessionTreePopup, { controller: controller }));
}
