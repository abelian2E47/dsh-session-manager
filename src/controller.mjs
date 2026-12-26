/**
 * Browser-side data controller for the session radar.
 *
 * It owns no transport of its own: catalog rows come from ctx.sessions, while
 * token/context/plan values and the event tail come from the public session
 * Remote namespace. Running sessions get one live event stream; every visible
 * session gets a cheap projection/state refresh on a bounded cadence.
 */

const STORAGE_KEYS = {
  pins: 'dsh.sessionRadar.v1.pins',
  workspacePins: 'dsh.sessionRadar.v1.workspacePins',
  unread: 'dsh.sessionRadar.v1.unread',
  prefs: 'dsh.sessionRadar.v1.prefs',
  activity: 'dsh.sessionRadar.v1.activity',
  branches: 'dsh.sessionRadar.v1.branches',
  treeLabels: 'dsh.sessionRadar.v1.treeLabels',
  archive: 'dsh.sessionRadar.v1.archive',
  split: 'dsh.sessionRadar.v1.split',
  splitPresets: 'dsh.sessionRadar.v1.splitPresets',
  relay: 'dsh.sessionRadar.v1.relay',
  workflows: 'dsh.sessionRadar.v1.workflows',
};

/**
 * Most live native conversations one split may carry. Every pane mounts the
 * full original conversation, so more than three at once exhausts the renderer.
 */
const SPLIT_MAX = 3;
const DEFAULT_SPLIT_PRESET = 'builtin-three';
const DEFAULT_SPLIT_PANES = 3;
/** How long a pane's metadata stays fresh enough to skip another fetch. */
const PREPARE_META_FRESH_MS = 15000;
/** Tree reads kept warm at once; the sidebar follows the current branch. */
const TREE_ROUNDS_MAX = 6;
/** Change records kept per session read, and the text budget behind them. */
const CHANGE_LOG_MAX = 3000;
const CHANGE_LOG_BYTES = 2 * 1024 * 1024;
const ACTIVITY_MODE_VALUES = new Set(['today', 'day', 'week', 'month', 'custom']);
const ACTIVITY_GRAIN_VALUES = new Set(['hour', 'day', 'week', 'month']);
const DAY_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** The right-Sidebar tab type the conversation tree opens as. */
const TREE_TAB_KIND = 'session-tree';
/** Implementation id the tab body and its chip title register under. */
const TREE_TAB_ID = 'dsh-session-manager.tree';
/** Message budget per history page; the tree reads until history is exhausted. */
const ROUND_PAGE_SIZE = 400;

const DEFAULT_PREFS = {
  includeSubagents: true,
  compact: false,
  completionBadge: true,
  stallMinutes: 5,
  defaultRange: '7d',
  /** The conversation tree lists sub-agent traces in their own section. */
  treeSubagents: true,
  /** Top tab strip: shown once a session is pinned unless the user hides it. */
  tabBar: true,
  /** The right-hand session dock (fixed sessions, split and archive controls). */
  dockOpen: false,
  dockWidth: 352,
  /** Split grid columns: 0 follows the pane count, 1–3 are fixed. */
  splitColumns: 0,
  /** Pane count a fresh split starts with; three is the safe default. */
  defaultSplitPanes: DEFAULT_SPLIT_PANES,
  /** Layout preset a fresh split starts with; adjustable in settings. */
  defaultSplitPreset: DEFAULT_SPLIT_PRESET,
  /**
   * Which session list the single tab bar / dock row shows: `active` for the
   * sessions doing something right now, `pinned` for the reader's pins.
   */
  tabMode: 'pinned',
  /** The floating rail of pinned sessions, bottom right. */
  pinnedFab: true,
  /** Auto archive: an inactive month, then an archived month, both adjustable. */
  autoArchive: true,
  archiveAfterDays: 30,
  archiveDeleteDays: 30,
  protectPinned: true,
  activityRange: { mode: 'today', from: '', to: '', grain: 'day', timeMode: 'busy' },
  activityScope: { workspaces: [], sessions: [] },
};

/**
 * One source of truth for the plugin's commands: the host shortcut registry
 * reads these defaults at registration time, and the controller/UI use the
 * same table whenever the host has not delivered its effective catalog yet.
 * The host remains the owner of user overrides and persists them per device.
 */
const SHORTCUT_DEFAULTS = {
  'sessionRadar.toggle': {
    desktop: { code: 'KeyR', modifiers: ['alt'] },
    web: { code: 'KeyR', modifiers: ['primary', 'alt', 'shift'] },
    regions: ['page', 'editable', 'terminal'],
  },
  'sessionRadar.pinnedNext': {
    desktop: { code: 'BracketRight', modifiers: ['alt'] },
    web: { code: 'BracketRight', modifiers: ['primary', 'alt'] },
    regions: ['page', 'editable'],
  },
  'sessionRadar.pinnedPrev': {
    desktop: { code: 'BracketLeft', modifiers: ['alt'] },
    web: { code: 'BracketLeft', modifiers: ['primary', 'alt'] },
    regions: ['page', 'editable'],
  },
  'sessionRadar.pinCurrent': {
    desktop: { code: 'KeyP', modifiers: ['alt'] },
    web: { code: 'KeyP', modifiers: ['primary', 'alt'] },
    regions: ['page', 'editable'],
  },
  'sessionRadar.tabMode': {
    desktop: { code: 'KeyT', modifiers: ['alt'] },
    web: { code: 'KeyT', modifiers: ['primary', 'alt'] },
    regions: ['page', 'editable'],
  },
  // Ctrl+F is the find gesture the reader already knows. Web hosts reject a
  // bare primary default, so the registered Web default keeps Alt as well;
  // the in-page fallback keeps plain Ctrl+F working until the user customizes
  // or clears this command.
  'sessionRadar.palette': {
    desktop: { code: 'KeyF', modifiers: ['primary'] },
    web: { code: 'KeyF', modifiers: ['primary', 'alt'] },
    regions: ['page', 'editable'],
  },
  'sessionRadar.treePopup': {
    desktop: { code: 'KeyT', modifiers: ['alt', 'shift'] },
    web: { code: 'KeyT', modifiers: ['primary', 'alt', 'shift'] },
    regions: ['page', 'editable', 'terminal'],
  },
  'sessionRadar.split': {
    desktop: { code: 'KeyS', modifiers: ['alt', 'shift'] },
    web: { code: 'KeyS', modifiers: ['primary', 'alt', 'shift'] },
    regions: ['page', 'editable', 'terminal'],
  },
};
for (let slot = 1; slot <= SPLIT_MAX; slot += 1) {
  SHORTCUT_DEFAULTS['sessionRadar.pane' + slot] = {
    desktop: { code: 'Digit' + slot, modifiers: ['alt'] },
    web: { code: 'Digit' + slot, modifiers: ['primary', 'alt'] },
    regions: ['page', 'editable'],
  };
}

const SHORTCUT_KEY_LABELS = {
  Slash: '/', Comma: ',', Period: '.', Backslash: '\\', Backquote: '`',
  Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']',
  Semicolon: ';', Quote: "'", Enter: 'Enter', Escape: 'Esc', Space: 'Space',
  Tab: 'Tab', Backspace: 'Backspace', Delete: 'Delete',
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→',
};

function shortcutIsMac() {
  try {
    const nav = globalThis.navigator;
    return Boolean(nav && /mac|iphone|ipad/i.test(String(nav.platform || nav.userAgent || '')));
  } catch (error) {
    return false;
  }
}

/** Present a normalized or default binding the way the host shortcut UI does. */
function shortcutPresentBinding(binding) {
  if (binding === null || binding === undefined || typeof binding.code !== 'string') {
    return { binding: null, keys: [], modified: false, issue: null, conflicts: [] };
  }
  const mac = shortcutIsMac();
  const modifiers = (Array.isArray(binding.modifiers) ? binding.modifiers : [])
    .map(modifier => modifier === 'primary' ? (mac ? 'meta' : 'control') : modifier);
  const ordered = ['control', 'alt', 'shift', 'meta'].filter(modifier => modifiers.includes(modifier));
  const symbols = mac
    ? { control: '⌃', alt: '⌥', shift: '⇧', meta: '⌘' }
    : { control: 'Ctrl', alt: 'Alt', shift: 'Shift', meta: 'Meta' };
  const codeLabel = function (code) {
    return SHORTCUT_KEY_LABELS[code] || String(code).replace(/^(Key|Digit)/, '');
  };
  const labels = ordered.map(modifier => symbols[modifier]).concat([codeLabel(binding.code)]);
  if (typeof binding.secondCode === 'string') labels.push(codeLabel(binding.secondCode));
  const keys = mac ? labels : labels.flatMap((label, index) => index === 0 ? [label] : ['+', label]);
  return { binding, keys, modified: false, issue: null, conflicts: [] };
}

/** Effective binding for one command, falling back to the plugin defaults. */
function shortcutInfo(state, id) {
  const row = state && state.shortcuts && typeof state.shortcuts === 'object' ? state.shortcuts[id] : undefined;
  const definition = SHORTCUT_DEFAULTS[id];
  if (row && typeof row === 'object' && Object.hasOwn(row, 'binding')) {
    // A command registered desktop-only has no Web default (binding null,
    // modified false). That is not a user-cleared shortcut: keep the plugin's
    // in-page default alive until the reader records or clears something.
    if (row.binding === null && row.modified !== true && definition) return shortcutPresentBinding(definition.desktop);
    return row;
  }
  return definition ? shortcutPresentBinding(definition.desktop) : shortcutPresentBinding(null);
}

function shortcutLabel(state, id) {
  const info = shortcutInfo(state, id);
  if (Array.isArray(info.keys) && info.keys.length > 0) return info.keys.join('');
  return shortcutPresentBinding(info.binding).keys.join('');
}

function shortcutModifierSet(binding) {
  const mac = shortcutIsMac();
  return new Set((Array.isArray(binding && binding.modifiers) ? binding.modifiers : [])
    .map(modifier => modifier === 'primary' ? (mac ? 'meta' : 'control') : modifier));
}

/** Match one single-key binding for the in-page fallback and palette field. */
function shortcutMatchesEvent(state, id, event) {
  const info = shortcutInfo(state, id);
  const binding = info && info.binding;
  if (!binding || typeof binding.code !== 'string' || binding.secondCode !== undefined) return false;
  const modifiers = shortcutModifierSet(binding);
  return event.code === binding.code
    && event.ctrlKey === modifiers.has('control')
    && event.altKey === modifiers.has('alt')
    && event.shiftKey === modifiers.has('shift')
    && event.metaKey === modifiers.has('meta');
}

function shortcutIsPrimaryFindEvent(event) {
  return (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.code === 'KeyF';
}

function shortcutIsPrimaryFindBinding(binding) {
  if (!binding || binding.code !== 'KeyF' || binding.secondCode !== undefined) return false;
  const modifiers = shortcutModifierSet(binding);
  return modifiers.size === 1 && modifiers.has(shortcutIsMac() ? 'meta' : 'control');
}

/**
 * Plain Ctrl+F stays available on Web while the command still uses its
 * unmodified default (the host can only register Ctrl+Alt+F there). Once the
 * reader records another binding or clears it, that choice is respected.
 */
function shortcutAllowsLegacyFind(state) {
  const info = shortcutInfo(state, 'sessionRadar.palette');
  if (info.modified === true) return false;
  return !shortcutIsPrimaryFindBinding(info.binding);
}

/** Statistics can be narrowed to picked workspaces and/or sessions. */
function normalizeScopeList(value, limit) {
  if (!Array.isArray(value)) return [];
  const out = [];
  for (const item of value) {
    if (typeof item !== 'string') continue;
    const name = item.trim();
    if (name === '' || out.includes(name)) continue;
    out.push(name);
    if (out.length >= limit) break;
  }
  return out;
}

function normalizeActivityScope(value) {
  const source = isRecord(value) ? value : {};
  return {
    workspaces: normalizeScopeList(source.workspaces, 60),
    sessions: normalizeScopeList(source.sessions, 400),
  };
}

/**
 * The statistics page keeps its own window: a preset (today / day / week /
 * month) or a custom day range with a chosen granularity.
 */
function normalizeActivityRange(value) {
  const source = isRecord(value) ? value : {};
  const mode = ACTIVITY_MODE_VALUES.has(String(source.mode)) ? String(source.mode) : 'today';
  const grain = ACTIVITY_GRAIN_VALUES.has(String(source.grain)) ? String(source.grain) : 'day';
  let from = typeof source.from === 'string' && DAY_KEY_PATTERN.test(source.from) ? source.from : '';
  let to = typeof source.to === 'string' && DAY_KEY_PATTERN.test(source.to) ? source.to : '';
  if (from !== '' && to !== '' && to < from) {
    const swap = from;
    from = to;
    to = swap;
  }
  const timeMode = source.timeMode === 'sum' ? 'sum' : 'busy';
  return { mode, from, to, grain, timeMode };
}

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason || new Error('aborted'));
      return;
    }
    let handler = null;
    const done = function () {
      // A reconnect loop sleeps every few seconds; leaving the abort listener
      // behind would accumulate one closure per attempt for the watch's life.
      if (handler !== null && typeof signal?.removeEventListener === 'function') {
        signal.removeEventListener('abort', handler);
        handler = null;
      }
      resolve();
    };
    const timer = setTimeout(done, ms);
    handler = function () {
      clearTimeout(timer);
      if (typeof signal?.removeEventListener === 'function') signal.removeEventListener('abort', handler);
      handler = null;
      reject(signal.reason || new Error('aborted'));
    };
    signal?.addEventListener('abort', handler, { once: true });
  });
}

function loadSet(key) {
  const value = readStoredJson(globalThis.localStorage, key, []);
  return new Set(Array.isArray(value) ? value.filter(item => typeof item === 'string') : []);
}

function loadPrefs() {
  const value = readStoredJson(globalThis.localStorage, STORAGE_KEYS.prefs, {});
  const prefs = { ...DEFAULT_PREFS, ...(isRecord(value) ? value : {}) };
  prefs.activityRange = normalizeActivityRange(prefs.activityRange);
  prefs.activityScope = normalizeActivityScope(prefs.activityScope);
  prefs.stallMinutes = normalizeStallMinutes(prefs.stallMinutes);
  prefs.tabBar = prefs.tabBar !== false;
  prefs.dockOpen = prefs.dockOpen === true;
  prefs.pinnedFab = prefs.pinnedFab !== false;
  prefs.treeSubagents = prefs.treeSubagents !== false;
  prefs.dockWidth = Math.max(300, Math.min(520, Math.round(Number(prefs.dockWidth) || DEFAULT_PREFS.dockWidth)));
  const columns = Number(prefs.splitColumns);
  prefs.splitColumns = Number.isInteger(columns) && columns >= 1 && columns <= SPLIT_MAX ? columns : 0;
  const defaultPanes = Math.round(Number(prefs.defaultSplitPanes));
  prefs.defaultSplitPanes = Number.isFinite(defaultPanes)
    ? Math.max(1, Math.min(SPLIT_MAX, defaultPanes))
    : DEFAULT_SPLIT_PANES;
  prefs.defaultSplitPreset = typeof prefs.defaultSplitPreset === 'string' && prefs.defaultSplitPreset !== ''
    ? prefs.defaultSplitPreset.slice(0, 64)
    : DEFAULT_SPLIT_PRESET;
  prefs.tabMode = prefs.tabMode === 'active' ? 'active' : 'pinned';
  prefs.autoArchive = prefs.autoArchive !== false;
  prefs.protectPinned = prefs.protectPinned !== false;
  const archivePolicy = normalizeArchivePolicy({
    enabled: prefs.autoArchive,
    archiveAfterDays: prefs.archiveAfterDays,
    deleteAfterDays: prefs.archiveDeleteDays,
    protectPinned: prefs.protectPinned,
  });
  prefs.archiveAfterDays = archivePolicy.archiveAfterDays;
  prefs.archiveDeleteDays = archivePolicy.deleteAfterDays;
  return prefs;
}

/** The reader's own split presets; the built-in ones live in the core. */
function loadSplitPresets() {
  return normalizeSplitPresets(readStoredJson(globalThis.localStorage, STORAGE_KEYS.splitPresets, []));
}

/** Pin order is the tab order; the set is only a fast membership test. */
function loadPinOrder() {
  const value = readStoredJson(globalThis.localStorage, STORAGE_KEYS.pins, []);
  const seen = new Set();
  const order = [];
  for (const id of Array.isArray(value) ? value : []) {
    if (typeof id !== 'string' || id === '' || seen.has(id)) continue;
    seen.add(id);
    order.push(id);
  }
  return order;
}

/** Local archive bookkeeping: when each session was archived, and who is protected. */
function loadArchiveState() {
  const value = readStoredJson(globalThis.localStorage, STORAGE_KEYS.archive, {});
  const source = isRecord(value) ? value : {};
  const archivedAt = {};
  if (isRecord(source.archivedAt)) {
    for (const [id, at] of Object.entries(source.archivedAt).slice(0, 5000)) {
      if (typeof id !== 'string' || id === '') continue;
      const time = Number(at);
      if (Number.isFinite(time) && time > 0) archivedAt[id] = time;
    }
  }
  const protectedIds = Array.isArray(source.protected)
    ? [...new Set(source.protected.filter(id => typeof id === 'string' && id !== ''))].slice(0, 1000)
    : [];
  return { archivedAt, protected: protectedIds, lastRun: isRecord(source.lastRun) ? source.lastRun : null };
}

/** The split workspace survives a reload; ids that vanished are dropped at sync. */
function loadSplitState() {
  const value = readStoredJson(globalThis.localStorage, STORAGE_KEYS.split, {});
  const source = isRecord(value) ? value : {};
  const seen = new Set();
  const ids = [];
  for (const id of Array.isArray(source.ids) ? source.ids : []) {
    if (typeof id !== 'string' || id === '' || seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
    if (ids.length >= SPLIT_MAX) break;
  }
  const focusId = typeof source.focusId === 'string' && ids.includes(source.focusId) ? source.focusId : (ids[0] || '');
  const ratios = function (value) {
    if (!Array.isArray(value)) return [];
    return value
      .map(Number)
      .filter(share => Number.isFinite(share) && share > 0)
      .slice(0, SPLIT_MAX);
  };
  const colRatios = ratios(source.colRatios);
  const rowRatios = ratios(source.rowRatios);
  return {
    open: source.open === true && ids.length > 0,
    view: false,
    ids,
    focusId,
    solo: typeof source.solo === 'string' && ids.includes(source.solo) ? source.solo : '',
    // Which named layout the board was last put on; '' after a manual drag.
    presetId: typeof source.presetId === 'string' ? source.presetId : '',
    // Custom track sizes, empty until the reader drags a divider.
    colRatios,
    rowRatios,
    // Per-pane size: a pane may take two columns and/or two rows.
    spans: normalizeSplitSpans(source.spans, ids),
  };
}

/** Per-pane spans: {id: {c: 1|2, r: 1|2}}, only for panes that exist. */
function normalizeSplitSpans(value, ids) {
  const source = isRecord(value) ? value : {};
  const allowed = new Set(Array.isArray(ids) ? ids : []);
  const out = {};
  for (const [id, span] of Object.entries(source)) {
    if (!allowed.has(id) || !isRecord(span)) continue;
    const c = Number(span.c) === 2 ? 2 : 1;
    const r = Number(span.r) === 2 ? 2 : 1;
    if (c === 1 && r === 1) continue;
    out[id] = { c: c, r: r };
  }
  return out;
}

/** The relay book plus the short journal of what it did. */
function loadRelayState() {
  const raw = readStoredJson(globalThis.localStorage, STORAGE_KEYS.relay, null);
  const source = isRecord(raw) ? raw : {};
  return {
    relays: normalizeRelays(source.relays),
    journal: (Array.isArray(source.journal) ? source.journal : [])
      .filter(item => isRecord(item))
      .slice(0, 40)
      .map(item => ({
        at: Number(item.at) || 0,
        relayId: String(item.relayId || ''),
        sourceId: String(item.sourceId || ''),
        targetId: String(item.targetId || ''),
        turn: Number(item.turn) || 0,
        handoff: item.handoff === true,
        text: String(item.text || '').slice(0, 400),
        error: String(item.error || '').slice(0, 300),
      })),
  };
}

/** The forwarded text a handoff relay produces: prose only, fences stripped. */
function relayDraftText(telemetry) {
  const raw = String(telemetry?.lastText || '').trim();
  if (raw === '') return '';
  const fenced = raw.match(/```[a-zA-Z]*\n([\s\S]*?)```/);
  const body = fenced === null ? raw : fenced[1];
  return body.replace(/^\s*(提示词|prompt)\s*[:：]\s*/i, '').trim().slice(0, 6000);
}

function relayErrorText(error) {
  return error instanceof Error ? error.message : String(error);
}

function loadUnread() {
  const value = readStoredJson(globalThis.localStorage, STORAGE_KEYS.unread, {});
  if (!isRecord(value)) return {};
  const out = {};
  const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
  for (const [id, at] of Object.entries(value)) {
    if (typeof id === 'string' && Number(at) > cutoff) out[id] = Number(at);
  }
  return out;
}


/**
 * The branch records this plugin keeps for the forks it cut.
 *
 * DSH's own session summary carries no source for an ordinary fork — the child
 * only inherits an event prefix — so the link from a branch back to the round it
 * was cut from is kept here, browser-side, and read back by the session tree.
 */
function loadBranches() {
  const value = readStoredJson(globalThis.localStorage, STORAGE_KEYS.branches, {});
  if (!isRecord(value)) return {};
  const out = {};
  const cutoff = Date.now() - 180 * 24 * 60 * 60 * 1000;
  for (const [id, record] of Object.entries(value)) {
    if (typeof id !== 'string' || id === '' || !isRecord(record)) continue;
    const parentId = typeof record.parentId === 'string' ? record.parentId : '';
    if (parentId === '' || parentId === id) continue;
    const at = Number(record.at) || 0;
    if (at > 0 && at < cutoff) continue;
    out[id] = {
      parentId,
      atSeq: Math.max(0, Number(record.atSeq) || 0),
      turnIndex: Math.max(0, Number(record.turnIndex) || 0),
      at,
      title: typeof record.title === 'string' ? record.title.slice(0, 200) : '',
      ...(record.kind === 'rewind' ? { kind: 'rewind' } : {}),
    };
  }
  return out;
}

/** User bookmarks on pi-style tree entries, keyed by owning session and seq. */
function loadTreeLabels() {
  const value = readStoredJson(globalThis.localStorage, STORAGE_KEYS.treeLabels, {});
  const out = {};
  if (!isRecord(value)) return out;
  for (const [id, label] of Object.entries(value)) {
    if (id === '' || typeof label !== 'string') continue;
    const text = label.trim().slice(0, 60);
    if (text !== '') out[id] = text;
  }
  return out;
}

function loadActivity() {
  const value = readStoredJson(globalThis.localStorage, STORAGE_KEYS.activity, null);
  if (isRecord(value) && value.version === 1 && isRecord(value.days) && isRecord(value.turns)) return value;
  return { version: 1, days: {}, turns: {} };
}

function emptyActivityCounter() {
  return { tokens: 0, durationMs: 0, turns: 0, calls: 0, models: {}, modelTokens: {}, spans: [] };
}

function ensureActivityCounter(value) {
  const counter = isRecord(value) ? value : emptyActivityCounter();
  counter.tokens = Math.max(0, Number(counter.tokens) || 0);
  counter.durationMs = Math.max(0, Number(counter.durationMs) || 0);
  counter.turns = Math.max(0, Number(counter.turns) || 0);
  counter.calls = Math.max(0, Number(counter.calls) || 0);
  if (!isRecord(counter.models)) counter.models = {};
  if (!isRecord(counter.modelTokens)) counter.modelTokens = {};
  if (!Array.isArray(counter.spans)) counter.spans = [];
  return counter;
}

function ensureActivityDay(activity, day) {
  const bucket = ensureActivityCounter(activity.days[day]);
  if (!isRecord(bucket.sessions)) bucket.sessions = {};
  if (!isRecord(bucket.hours)) bucket.hours = {};
  activity.days[day] = bucket;
  return bucket;
}

function ensureActivityHour(day, hour) {
  const bucket = ensureActivityCounter(day.hours[hour]);
  if (!isRecord(bucket.sessions)) bucket.sessions = {};
  day.hours[hour] = bucket;
  return bucket;
}

function ensureActivitySession(container, id, title) {
  const session = ensureActivityCounter(container.sessions[id]);
  session.title = title || session.title || id;
  if (!isRecord(session.hours)) session.hours = {};
  if (!Array.isArray(session.spans)) session.spans = [];
  container.sessions[id] = session;
  return session;
}

/** Local-day bounds used when clipping turn spans into a day bucket. */
function activityDayBounds(day) {
  const start = new Date(String(day) + 'T00:00:00').getTime();
  if (!Number.isFinite(start)) return { start: 0, end: Infinity };
  return { start, end: start + 24 * 60 * 60 * 1000 };
}

/** Local calendar-day keys a [start, end) wall-clock span touches, in order. */
function activityDaysBetween(start, end) {
  const days = [];
  if (!(start > 0) || !(end > start)) return days;
  const last = end - 1;
  const cursor = new Date(start);
  cursor.setHours(0, 0, 0, 0);
  for (let guard = 0; guard < 400 && cursor.getTime() <= last; guard += 1) {
    days.push(localDayKey(cursor.getTime()));
    cursor.setDate(cursor.getDate() + 1);
    cursor.setHours(0, 0, 0, 0);
  }
  return days;
}

function normalizeModelCalls(value) {
  const models = {};
  if (!isRecord(value)) return models;
  for (const [rawName, rawCount] of Object.entries(value)) {
    const name = String(rawName || '').trim() || '未标注模型';
    const count = Math.max(0, Number(rawCount) || 0);
    if (count > 0) models[name] = (Number(models[name]) || 0) + count;
  }
  return models;
}

function sumModelCalls(models) {
  return Object.values(models).reduce((sum, value) => sum + Math.max(0, Number(value) || 0), 0);
}

function normalizeModelTokens(value) {
  return normalizeModelCalls(value);
}

/**
 * Fast path for an already-recorded turn. The activity ledger is folded on
 * every radar snapshot, so unchanged historical turns must be rejected with a
 * few comparisons instead of rebuilding their normalized model maps each time.
 * Any doubt (a duplicate normalized model name, a grown counter, a new end)
 * returns false and lets the full pass decide.
 */
function turnActivityUnchanged(turn, state) {
  if (!isRecord(state.models) || !isRecord(state.modelTokens)) return false;
  if (Number(turn.endedAt) > 0 && state.ended !== true) return false;
  if (Math.max(0, Number(turn.tokens) || 0) > (Number(state.tokens) || 0)) return false;
  if (Math.max(0, Number(turn.durationMs) || 0) > (Number(state.durationMs) || 0)) return false;
  const declaredCalls = Math.max(0, Number(turn.calls) || 0);
  if (declaredCalls > (Number(state.calls) || 0)) return false;

  let modelSum = 0;
  let fallbackCount = 0;
  let firstName = null;
  let seenNames = null;
  if (isRecord(turn.models)) {
    for (const rawName in turn.models) {
      if (!Object.hasOwn(turn.models, rawName)) continue;
      const name = String(rawName || '').trim() || '未标注模型';
      if (firstName === null) firstName = name;
      else {
        if (seenNames === null) seenNames = new Set([firstName]);
        if (seenNames.has(name)) return false;
        seenNames.add(name);
      }
      const count = Math.max(0, Number(turn.models[rawName]) || 0);
      if (count <= 0) continue;
      if (count > (Number(state.models[name]) || 0)) return false;
      modelSum += count;
      if (name === '未标注模型') fallbackCount += count;
    }
  }
  const missingCalls = declaredCalls > modelSum ? declaredCalls - modelSum : 0;
  if (fallbackCount + missingCalls > (Number(state.models['未标注模型']) || 0)) return false;
  // normalizeModelCalls folds declared calls that no model accounted for into
  // the fallback bucket; the total call count can therefore exceed modelSum.
  if (Math.max(modelSum, declaredCalls) > (Number(state.calls) || 0)) return false;

  let firstTokenName = null;
  let seenTokenNames = null;
  if (isRecord(turn.modelTokens)) {
    for (const rawName in turn.modelTokens) {
      if (!Object.hasOwn(turn.modelTokens, rawName)) continue;
      const name = String(rawName || '').trim() || '未标注模型';
      if (firstTokenName === null) firstTokenName = name;
      else {
        if (seenTokenNames === null) seenTokenNames = new Set([firstTokenName]);
        if (seenTokenNames.has(name)) return false;
        seenTokenNames.add(name);
      }
      const count = Math.max(0, Number(turn.modelTokens[rawName]) || 0);
      if (count > 0 && count > (Number(state.modelTokens[name]) || 0)) return false;
    }
  }
  return true;
}

function addActivityCounter(target, delta) {
  target.tokens += Math.max(0, Number(delta.tokens) || 0);
  target.durationMs += Math.max(0, Number(delta.durationMs) || 0);
  target.turns += Math.max(0, Number(delta.turns) || 0);
  target.calls += Math.max(0, Number(delta.calls) || 0);
  if (!isRecord(target.models)) target.models = {};
  for (const [name, count] of Object.entries(delta.models || {})) {
    const amount = Math.max(0, Number(count) || 0);
    if (amount > 0) target.models[name] = (Number(target.models[name]) || 0) + amount;
  }
  if (!isRecord(target.modelTokens)) target.modelTokens = {};
  for (const [name, count] of Object.entries(delta.modelTokens || {})) {
    const amount = Math.max(0, Number(count) || 0);
    if (amount > 0) target.modelTokens[name] = (Number(target.modelTokens[name]) || 0) + amount;
  }
}

function subtractActivityCounter(target, amount) {
  target.tokens = Math.max(0, (Number(target.tokens) || 0) - Math.max(0, Number(amount.tokens) || 0));
  target.durationMs = Math.max(0, (Number(target.durationMs) || 0) - Math.max(0, Number(amount.durationMs) || 0));
  target.turns = Math.max(0, (Number(target.turns) || 0) - Math.max(0, Number(amount.turns) || 0));
  target.calls = Math.max(0, (Number(target.calls) || 0) - Math.max(0, Number(amount.calls) || 0));
  if (!isRecord(target.models)) target.models = {};
  for (const [name, count] of Object.entries(amount.models || {})) {
    const next = (Number(target.models[name]) || 0) - Math.max(0, Number(count) || 0);
    if (next > 0) target.models[name] = next;
    else delete target.models[name];
  }
  if (!isRecord(target.modelTokens)) target.modelTokens = {};
  for (const [name, count] of Object.entries(amount.modelTokens || {})) {
    const next = (Number(target.modelTokens[name]) || 0) - Math.max(0, Number(count) || 0);
    if (next > 0) target.modelTokens[name] = next;
    else delete target.modelTokens[name];
  }
}

export class RadarController {
  constructor(ctx) {
    this.ctx = ctx;
    this.sessions = ctx.sessions;
    this.workspaces = ctx.workspaces;
    this.remote = ctx.remote;
    this.listeners = new Set();
    this.rows = new Map();
    this.telemetry = new Map();
    this.watches = new Map();
    this.workspaceItems = [];
    this.workspaceArchived = new Set();
    this.workspacePhase = 'pending';
    this.pinOrder = loadPinOrder();
    this.pins = new Set(this.pinOrder);
    this.workspacePins = loadSet(STORAGE_KEYS.workspacePins);
    this.unread = loadUnread();
    this.prefs = loadPrefs();
    this.activity = loadActivity();
    this.branches = loadBranches();
    this.treeLabels = loadTreeLabels();
    this.archiveState = loadArchiveState();
    this.protected = new Set(this.archiveState.protected);
    this.split = loadSplitState();
    // The reader's named layouts, plus which one the board is currently on.
    this.splitPresets = loadSplitPresets();
    this.splitPresetId = '';
    if (!this.splitPresetList().some(preset => preset.id === this.prefs.defaultSplitPreset)) {
      this.prefs.defaultSplitPreset = DEFAULT_SPLIT_PRESET;
    }
    // Persist the sanitized copy right away, so a legacy six-pane record on
    // disk is migrated once instead of being trimmed again on every reload.
    this.persistSplit();
    const relayState = loadRelayState();
    this.relays = relayState.relays;
    this.relayJournal = relayState.journal;
    // Relays mid-flight: the writer turn a handoff relay is waiting on, keyed by relay id.
    this.relayDrafts = new Map();
    this.relayCatalog = null;
    this.relayCatalogAt = 0;
    this.relayBusy = false;
    this.workflowBook = new RelayWorkflowBook(this, STORAGE_KEYS.workflows);
    this.archiveRunning = false;
    this.gitWorkspaces = new Map();
    this.gitHistory = new Map();
    this.gitDetails = new Map();
    this.gitNotice = null;
    this.gitRestoring = null;
    this.treeRounds = new Map();
    this.treeLoading = new Map();
    this.treeRefreshing = new Map();
    this.treeHydrating = new Map();
    this.treeAccess = new Map();
    this.treeViews = new Map();
    this.warmSessions = new Map();
    this.treeNavigation = 0;
    // Host workspace summaries keyed session:seq; the tree reads them lazily.
    this.workspaceSummaryCache = new Map();
    this.workspaceDiffCache = new Map();
    this.workspaceSummaryPending = new Map();
    this.treeBusy = false;
    this.rewindBusy = false;
    this.treeNotice = null;
    this.activityLastPersist = 0;
    this.activityDirty = false;
    // Last turn-view array folded per session. buildTurnViews reuses the same
    // array for an unchanged log, so an identical reference means there is
    // nothing new to scan on this snapshot.
    this.activityTurnsSeen = new Map();
    this.historyLoaded = new Set();
    this.historyLoading = new Map();
    this.historyQueue = [];
    this.historyActive = 0;
    this.activityScanAt = 0;
    if (this.repairActivitySpans()) this.persistActivity();
    this.ui = {
      open: false,
      tab: 'live',
      selectedId: null,
      query: '',
      filters: { range: this.prefs.defaultRange || '7d', workspace: 'all', model: 'all', status: 'all' },
      searchStatus: 'idle',
      searchResults: [],
      searchQuery: '',
      searchHasMore: false,
      usageRange: this.prefs.defaultRange || '7d',
      workspaceRange: this.prefs.defaultRange || '7d',
      workspaceFocus: null,
      workspaceFocusAt: 0,
      statisticsFocus: null,
      statisticsFocusAt: 0,
      prefsOpen: false,
      detailFull: false,
      fork: { status: 'idle', sessionId: '', atSeq: 0, childId: '', error: '' },
      rewind: { status: 'idle', sessionId: '', parentId: '', childId: '', atSeq: 0, turnIndex: 0, error: '' },
      tree: { sessionId: '', waiting: [], mode: 'chat' },
      bulk: { status: 'idle', action: null, message: '', error: '', ids: [] },
      // The relay editor holds a seed, not the live draft: typing stays local to
      // the dialog so a keystroke never republishes the whole radar.
      relayEditor: { open: false, seed: null },
      workflowFocusAt: 0,
      dockTab: 'sessions',
      // The quick-open palette: one floating search field over the page. When
      // opened from a focused split pane it remembers that pane until close.
      paletteOpen: false,
      palettePaneId: '',
      // Last workspace-create command status shown in the palette footer.
      paletteCreate: { status: 'idle', workspace: '', error: '' },
      // The floating conversation tree opened by shortcut. The sidebar tab is
      // still the persistent home; this is the same PiTreeView over the page.
      treePopup: { open: false, sessionId: '' },
    };
    this.lastRunning = new Map();
    this.metaAt = new Map();
    this.metaInFlight = new Map();
    this.preloadQueue = [];
    this.preloadActive = 0;
    this.searchToken = 0;
    this.searchAbort = null;
    this.lifetime = new AbortController();
    this.disposed = false;
    this.error = null;
    this.rosterPhase = 'pending';
    this.lastSyncAt = 0;
    this.publishQueued = false;
    this.publishTimer = null;
    this.snapshot = null;
    this.hasShortcut = false;
    // Effective host shortcut bindings keyed by command id. Empty until the
    // host catalog arrives; UI helpers then fall back to SHORTCUT_DEFAULTS.
    this.shortcuts = {};
    // The highlighted row of the open quick-open palette. The host's
    // pin-current command reads this while the palette owns the keyboard.
    this.paletteActiveId = '';
    this.unsubscribeShortcuts = undefined;

    this.syncWorkspaces();
    if (typeof this.sessions.list.subscribe === 'function') {
      this.unsubscribeSessions = this.sessions.list.subscribe(() => this.syncRoster());
    }
    if (typeof this.workspaces?.list?.subscribe === 'function') {
      this.unsubscribeWorkspaces = this.workspaces.list.subscribe(() => {
        this.syncWorkspaces();
        // The archive ledger and the pane list both read this set, not only the
        // session catalog: reconcile the moment it lands instead of waiting for
        // the next roster change.
        this.reconcileArchiveStamps();
        this.ensureSplitSessions();
        this.publishSoon();
      });
    }
    this.syncRoster();
    this.snapshot = this.buildSnapshot();
    this.pollTimer = setInterval(() => this.poll(), 3000);
    this.pruneTimer = setInterval(() => this.pruneUnread(), 60 * 60 * 1000);
    // Archive maintenance is local and cheap; a half-hour beat is plenty, and
    // tickAutoArchive itself refuses to run twice inside the same half hour.
    this.archiveTimer = setInterval(() => this.tickAutoArchive(), 30 * 60 * 1000);
    this.archiveBootTimer = setTimeout(() => this.tickAutoArchive(), 25000);
    if (this.sessions.list.getSnapshot().phase === 'pending') {
      Promise.resolve(this.sessions.refresh()).catch(error => {
        this.error = '会话目录加载失败：' + (error instanceof Error ? error.message : String(error));
        this.publishSoon();
      });
    }
  }

  getSnapshot() {
    return this.snapshot || this.buildSnapshot();
  }

  subscribe(listener) {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    // Unloading while the board is up must not leave the workspace column folded.
    this.workflowBook.release();
    this.lifetime.abort();
    this.treeNavigation += 1;
    for (const warm of this.warmSessions.values()) { clearTimeout(warm.timer); warm.reference.release(); }
    this.warmSessions.clear();
    clearInterval(this.pollTimer);
    clearInterval(this.pruneTimer);
    clearInterval(this.archiveTimer);
    clearTimeout(this.archiveBootTimer);
    clearTimeout(this.publishTimer);
    this.unsubscribeSessions?.();
    this.unsubscribeWorkspaces?.();
    this.unsubscribeShortcuts?.();
    for (const id of [...this.watches.keys()]) this.stopWatch(id);
    this.searchAbort?.abort();
    this.listeners.clear();
  }

  publishSoon() {
    if (this.disposed) return;
    if (this.publishQueued) return;
    this.publishQueued = true;
    this.publishTimer = setTimeout(() => {
      this.publishQueued = false;
      this.publish();
    }, 64);
  }

  publish() {
    if (this.disposed) return;
    this.snapshot = this.buildSnapshot();
    for (const listener of [...this.listeners]) {
      try { listener(); } catch { /* a surface listener must not break the controller */ }
    }
  }

  syncWorkspaces() {
    const snapshot = this.workspaces?.list?.getSnapshot?.();
    this.workspaceItems = Array.isArray(snapshot?.items) ? snapshot.items : [];
    // A workspace can contain thousands of sessions. Rebuild on each workspace
    // notification (even for an in-place edit), not once per row per publish.
    // First membership wins, just as with the previous Array.find lookup.
    this.workspaceBySession = new Map();
    for (const item of this.workspaceItems) {
      if (!Array.isArray(item.sessionIds)) continue;
      for (const id of item.sessionIds) {
        if (!this.workspaceBySession.has(id)) this.workspaceBySession.set(id, item);
      }
    }
    this.workspaceArchived = new Set(Array.isArray(snapshot?.archivedSessionIds) ? snapshot.archivedSessionIds : []);
    // Both the archive ledger and the pane cleanup ask "is this session still
    // archived?" — a question an unloaded workspace list cannot answer. A host
    // that has no workspace service at all never claims to know.
    this.workspacePhase = snapshot !== undefined && (snapshot.phase === undefined || snapshot.phase === 'ready')
      ? 'ready'
      : 'pending';
  }

  // Prefer explicit membership, then cwd, then a parent. Both the search
  // results and the board must tolerate cycles in a partially loaded roster.
  resolveWorkspace(row) {
    let seen;
    while (row) {
      const item = this.workspaceBySession.get(row.id);
      if (item) {
        const label = item.title || basename(item.path) || '工作区';
        return { label, key: item.id || item.path || label };
      }
      if (typeof row.cwd === 'string' && row.cwd !== '') return { label: basename(row.cwd) || row.cwd, key: row.cwd };
      if (row.parentId === undefined) break;
      seen ||= new Set();
      if (seen.has(row.id)) break;
      seen.add(row.id);
      row = this.rows.get(row.parentId);
    }
    return { label: '未分组', key: 'ungrouped' };
  }

  workspaceFor(row) {
    return row ? this.resolveWorkspace(row).label : '';
  }

  workspaceKeyFor(row) {
    return this.resolveWorkspace(row).key;
  }

  currentMainId() {
    for (const row of this.rows.values()) {
      if ((row.retainedBy?.mainView ?? 0) > 0) return row.id;
    }
    return undefined;
  }

  ensureTelemetry(row) {
    let telemetry = this.telemetry.get(row.id);
    if (telemetry === undefined) {
      telemetry = createTelemetry(row);
      telemetry.unread = Boolean(this.unread[row.id]);
      this.telemetry.set(row.id, telemetry);
    }
    telemetry.running = row.running === true;
    telemetry.cwd = typeof row.cwd === 'string' ? row.cwd : telemetry.cwd;
    telemetry.origin = row.origin || telemetry.origin;
    telemetry.parentId = row.parentId || telemetry.parentId;
    telemetry.blank = row.blank === true;
    telemetry.updatedAt = Number(row.updatedAt) || telemetry.updatedAt;
    if (typeof row.title === 'string' && row.title !== '') telemetry.title = row.title;
    else if ((telemetry.title === '' || telemetry.title === telemetry.id) && row.displayTitle) telemetry.title = row.displayTitle;
    if (row.running === true && telemetry.unread) {
      telemetry.unread = false;
      delete this.unread[row.id];
      this.persistUnread();
    }
    return telemetry;
  }

  syncRoster() {
    if (this.disposed) return;
    const snapshot = this.sessions.list.getSnapshot();
    this.rosterPhase = snapshot.phase;
    if (snapshot.phase === 'ready') this.error = null;
    const nextRows = new Map();
    const rosterIds = new Set(snapshot.ids);
    for (const id of Object.keys(snapshot.byId)) rosterIds.add(id);
    for (const id of rosterIds) {
      const row = snapshot.byId[id];
      if (row === undefined) continue;
      nextRows.set(id, row);
      const telemetry = this.ensureTelemetry(row);
      // The host already pushes session projections through the catalog /
      // control stream. Fold that baseline here instead of calling
      // remote.session.projections, which on a cold session reads the whole
      // persisted log and computes every projection on the host.
      const pushed = row.projectionValues !== undefined
        ? row.projectionValues
        : (snapshot.projectionsBySession && snapshot.projectionsBySession[id]
          ? snapshot.projectionsBySession[id].values : undefined);
      if (pushed !== undefined) applyProjectionValues(telemetry, pushed);
    }
    // An empty roster during a refresh says nothing about a session having gone
    // away: only a catalog that arrived may forget one, or a cold start would
    // also drop the unread stamps the tab strip and the dock read.
    if (snapshot.phase === 'ready') {
      for (const id of [...this.telemetry.keys()]) {
        if (!nextRows.has(id)) {
          this.stopWatch(id);
          this.telemetry.delete(id);
          this.metaAt.delete(id);
          delete this.unread[id];
        }
      }
    }
    this.rows = nextRows;
    for (const [id, row] of nextRows) {
      const telemetry = this.ensureTelemetry(row);
      const wasRunning = this.lastRunning.get(id) === true;
      if (wasRunning && row.running !== true) this.finishSession(id, telemetry);
      if (row.running === true) {
        telemetry.completedAt = 0;
        this.ensureWatch(id);
      } else if (this.watches.has(id)) {
        this.stopWatch(id);
        telemetry.stream = 'idle';
        this.queueMeta(id);
      }
      this.lastRunning.set(id, row.running === true);
    }
    // A pin is the reader's own bookkeeping, not a projection of this snapshot:
    // the catalog is empty while it loads, and a restart starts exactly there,
    // so an empty or still-warming roster must retire nothing. Only a catalog
    // that actually arrived may drop the pins it does not carry.
    if (snapshot.phase === 'ready' && nextRows.size > 0 && this.retireMissingPins(nextRows)) {
      this.persistPins();
    }
    this.ensureSplitSessions();
    this.reconcileArchiveStamps();
    this.ensureRecentMetadata();
    this.pruneBranches();
    this.publishSoon();
  }

  /** Drop pins the loaded catalog no longer carries, and old subagent pins. */
  retireMissingPins(roster) {
    const next = this.pinOrder.filter(id => roster.has(id) && roster.get(id)?.origin !== 'subagent');
    if (next.length === this.pinOrder.length) return false;
    this.pinOrder = next;
    this.pins = new Set(next);
    return true;
  }

  finishSession(id, telemetry) {
    telemetry.completedAt = Date.now();
    telemetry.phase = 'done';
    telemetry.pendingCalls = {};
    telemetry.pendingInput = [];
    if (this.prefs.completionBadge && this.currentMainId() !== id) {
      telemetry.unread = true;
      this.unread[id] = Date.now();
      this.persistUnread();
    }
    this.queueMeta(id);
    this.fireRelays(id, 'done');
  }

  persistUnread() {
    writeStoredJson(globalThis.localStorage, STORAGE_KEYS.unread, this.unread);
  }

  persistPins() {
    writeStoredJson(globalThis.localStorage, STORAGE_KEYS.pins, this.pinOrder);
  }

  persistArchive() {
    writeStoredJson(globalThis.localStorage, STORAGE_KEYS.archive, {
      archivedAt: this.archiveState.archivedAt,
      protected: [...this.protected],
      lastRun: this.archiveState.lastRun,
    });
  }

  persistSplit() {
    writeStoredJson(globalThis.localStorage, STORAGE_KEYS.split, {
      open: this.split.open,
      ids: this.split.ids,
      focusId: this.split.focusId,
      solo: this.split.solo,
      colRatios: this.split.colRatios,
      rowRatios: this.split.rowRatios,
      spans: this.split.spans,
      presetId: this.splitPresetId,
    });
  }

  persistSplitPresets() {
    writeStoredJson(globalThis.localStorage, STORAGE_KEYS.splitPresets, this.splitPresets);
  }

  /** Stamp sessions archived elsewhere, and forget stamps for ones brought back. */
  reconcileArchiveStamps() {
    // The catalog and the workspace list load on their own schedules. Reading
    // "not in the archived set" as "restored" while that set is still empty
    // wipes every stamp on startup, so each archive silently restarts its
    // retention clock and a 30-day purge never happens.
    if (this.workspacePhase !== 'ready') return;
    let changed = false;
    const now = Date.now();
    for (const id of this.workspaceArchived) {
      if (this.archiveState.archivedAt[id] === undefined) {
        this.archiveState.archivedAt[id] = now;
        changed = true;
      }
    }
    for (const id of Object.keys(this.archiveState.archivedAt)) {
      if (!this.workspaceArchived.has(id) && this.rows.has(id)) {
        delete this.archiveState.archivedAt[id];
        changed = true;
      }
    }
    if (changed) this.persistArchive();
  }

  /**
   * Make a split pane ready without competing with the host conversation it is
   * about to mount. The native pane owns the history read the reader is waiting
   * for; plugin telemetry history and metadata are loaded lazily by
   * ensurePaneHistory() when a panel needs them, or by ensureActivityHistory()
   * when the radar overview opens. Running sessions are watched once by
   * syncRoster(), so opening or focusing a pane adds no plugin network work.
   */
  prepareSession(id) {
    const row = this.rows.get(id);
    if (row === undefined) return;
    // A running session is already watched by syncRoster(); this path is only
    // opening the board, so do no network work here.
    this.ensureTelemetry(row);
  }

  /**
   * On-demand telemetry load for a panel that is actually showing one session
   * (the pane drawer or the dock's inline session panel). Opening the split
   * board itself deliberately does not call this: three eager plugin reads
   * were queued ahead of the three native conversations and doubled the
   * history traffic the reader was waiting on.
   */
  ensurePaneHistory(id) {
    if (this.disposed || typeof id !== 'string' || id === '') return false;
    const row = this.rows.get(id);
    if (row === undefined) return false;
    // A watch already reads the durable history and keeps it current live.
    if (this.watches.has(id)) return false;
    let requested = false;
    if (!this.historyLoaded.has(id) && !this.historyLoading.has(id)) {
      this.queueHistory(id);
      requested = true;
    }
    const at = this.metaAt.get(id);
    if (!this.metaInFlight.has(id) && !this.preloadQueue.includes(id)
      && (at === undefined || Date.now() - at >= PREPARE_META_FRESH_MS)) {
      this.queueMeta(id);
      requested = true;
    }
    return requested;
  }

  /**
   * Drop panes whose session disappeared and warm the ones that remain.
   *
   * The layout is stored bookkeeping like the pin order, so the same rule as
   * 1.8.1 applies: a roster that has not arrived yet (or is still warming) must
   * retire nothing. Only a loaded catalog can say a pane's session is gone —
   * otherwise every cold start empties the board and the next save overwrites
   * the layout the reader configured.
   */
  ensureSplitSessions() {
    if (this.rosterPhase === 'ready' && this.rows.size > 0) {
      // The hard ceiling is also a migration: an older six-pane layout is
      // trimmed before its real conversations can mount again on hot reload.
      const ids = this.split.ids
        .filter(id => this.rows.has(id) && !this.workspaceArchived.has(id))
        .slice(0, SPLIT_MAX);
      if (ids.length !== this.split.ids.length) {
        this.split.ids = ids;
        for (const id of Object.keys(this.split.spans || {})) {
          if (!ids.includes(id)) delete this.split.spans[id];
        }
        this.persistSplit();
      }
      if (!ids.includes(this.split.focusId)) this.split.focusId = ids[0] || '';
      if (this.split.solo !== '' && !ids.includes(this.split.solo)) this.split.solo = '';
      if (ids.length === 0) {
        this.split.open = false;
        this.split.view = false;
      }
    }
    if (this.split.open) for (const id of this.split.ids) this.prepareSession(id);
  }

  persistWorkspacePins() {
    writeStoredJson(globalThis.localStorage, STORAGE_KEYS.workspacePins, [...this.workspacePins]);
  }

  persistPrefs() {
    writeStoredJson(globalThis.localStorage, STORAGE_KEYS.prefs, this.prefs);
  }

  pruneUnread() {
    const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
    let changed = false;
    for (const [id, at] of Object.entries(this.unread)) {
      if (!(Number(at) > cutoff)) {
        delete this.unread[id];
        changed = true;
      }
    }
    if (changed) this.persistUnread();
  }

  ensureRecentMetadata() {
    // Recent rows are already fed by the host's pushed projections. This used
    // to queue exact projection/state RPCs for up to sixteen sessions at boot;
    // on cold logs each projection call is a full host-side read and starves
    // the native conversations the split board is waiting for. Keep this pass
    // local and synchronous, and leave exact reads to an opened detail panel.
    const snapshot = this.sessions.list.getSnapshot();
    const rows = [...this.rows.values()]
      .filter(row => row.blank !== true)
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
      .slice(0, 16);
    for (const row of rows) {
      const telemetry = this.ensureTelemetry(row);
      const block = snapshot.projectionsBySession && snapshot.projectionsBySession[row.id];
      const pushed = row.projectionValues !== undefined ? row.projectionValues : (block ? block.values : undefined);
      if (pushed !== undefined) applyProjectionValues(telemetry, pushed);
    }
  }

  queueMeta(id) {
    if (this.disposed || this.metaInFlight.has(id)) return;
    if (this.preloadQueue.includes(id)) return;
    this.preloadQueue.push(id);
    this.pumpPreload();
  }

  pumpPreload() {
    if (this.disposed) return;
    while (this.preloadActive < 3 && this.preloadQueue.length > 0) {
      const id = this.preloadQueue.shift();
      if (this.metaInFlight.has(id)) continue;
      this.preloadActive += 1;
      Promise.resolve(this.refreshMeta(id)).finally(() => {
        this.preloadActive -= 1;
        this.pumpPreload();
      });
    }
  }

  addressFor(id) {
    const child = this.sessions.subagentAddress?.(id);
    return child || { kind: 'session', sessionId: id };
  }

  async refreshMeta(id) {
    if (this.disposed) return;
    const existing = this.metaInFlight.get(id);
    if (existing !== undefined) return existing;
    const row = this.rows.get(id);
    const telemetry = row ? this.ensureTelemetry(row) : this.telemetry.get(id);
    if (telemetry === undefined) return;
    const snapshot = this.sessions.list.getSnapshot();
    const block = snapshot && snapshot.projectionsBySession && snapshot.projectionsBySession[id];
    const pushed = row && row.projectionValues !== undefined ? row.projectionValues : (block ? block.values : undefined);
    if (pushed !== undefined) applyProjectionValues(telemetry, pushed);
    const job = (async () => {
      const signal = this.lifetime.signal;
      const [projection, state] = await Promise.allSettled([
        this.remote.session.projections({ sessionId: id }, signal),
        this.remote.session.state({ sessionId: id }, signal),
      ]);
      if (this.disposed) return;
      if (projection.status === 'fulfilled' && projection.value?.ok) {
        const value = projection.value.value;
        if (value && (value.kind === 'sequenced' || value.kind === 'migration-required')) {
          applyProjectionValues(telemetry, value.values);
        }
      }
      if (state.status === 'fulfilled' && state.value?.ok) applyState(telemetry, state.value.value);
      this.metaAt.set(id, Date.now());
      this.lastSyncAt = Date.now();
      this.publishSoon();
    })();
    this.metaInFlight.set(id, job);
    try { await job; } finally { this.metaInFlight.delete(id); }
  }

  ensureWatch(id) {
    if (this.disposed) return;
    const existing = this.watches.get(id);
    if (existing !== undefined) return;
    const row = this.rows.get(id);
    if (!row) return;
    const watch = {
      abort: new AbortController(),
      ready: false,
      snapshotLoaded: false,
      buffer: [],
      stream: 'connecting',
      retry: null,
    };
    this.watches.set(id, watch);
    const telemetry = this.ensureTelemetry(row);
    telemetry.stream = 'connecting';
    void this.loadInitial(id, watch);
    void this.runEventStream(id, watch);
    this.publishSoon();
  }

  stopWatch(id) {
    const watch = this.watches.get(id);
    if (watch === undefined) return;
    this.watches.delete(id);
    watch.abort.abort();
    clearTimeout(watch.retry);
  }

  async loadInitial(id, watch) {
    const telemetry = this.telemetry.get(id);
    if (telemetry === undefined) return;
    const signal = watch.abort.signal;
    try {
      const result = await this.remote.session.events({
        address: this.addressFor(id),
        maxMessages: 120,
      }, signal);
      if (signal.aborted || this.disposed) return;
      if (result?.ok) {
        telemetry.error = null;
        reduceEvents(telemetry, result.value?.records || []);
        watch.snapshotLoaded = true;
        const buffered = watch.buffer.splice(0).sort((a, b) => Number(a.seq) - Number(b.seq));
        for (const event of buffered) reduceEvent(telemetry, event);
        this.lastSyncAt = Date.now();
      } else {
        telemetry.error = result?.error?.message || '读取会话事件失败';
      }
    } catch (error) {
      if (!signal.aborted) telemetry.error = error instanceof Error ? error.message : String(error);
    }
    watch.snapshotLoaded = true;
    void this.refreshMeta(id);
    this.publishSoon();
  }

  async runEventStream(id, watch) {
    const signal = watch.abort.signal;
    while (!signal.aborted && !this.disposed) {
      try {
        const stream = this.remote.session.observeEvent({ address: this.addressFor(id) }, signal);
        for await (const frame of stream) {
          if (signal.aborted || this.disposed) return;
          if (frame?.type === 'ready') {
            watch.ready = true;
            watch.stream = 'live';
            const telemetry = this.telemetry.get(id);
            if (telemetry) telemetry.stream = 'live';
            this.publishSoon();
            continue;
          }
          if (frame?.type !== 'event' || !isRecord(frame.event)) continue;
          const telemetry = this.telemetry.get(id);
          if (telemetry === undefined) continue;
          if (!watch.snapshotLoaded) {
            watch.buffer.push(frame.event);
            continue;
          }
          if (reduceEvent(telemetry, frame.event)) this.lastSyncAt = Date.now();
          this.publishSoon();
        }
        if (signal.aborted || this.disposed) return;
        throw new Error('event stream ended');
      } catch (error) {
        if (signal.aborted || this.disposed) return;
        watch.stream = 'reconnecting';
        watch.ready = false;
        const telemetry = this.telemetry.get(id);
        if (telemetry) {
          telemetry.stream = 'reconnecting';
          telemetry.error = error instanceof Error ? error.message : String(error);
        }
        this.publishSoon();
        try { await this.loadInitial(id, watch); } catch { /* the tail read is best-effort too */ }
        try { await sleep(2500, signal); } catch { return; }
        watch.stream = 'connecting';
      }
    }
  }

  poll() {
    if (this.disposed) return;
    const ids = new Set();
    for (const id of this.watches.keys()) ids.add(id);
    if (this.ui.selectedId !== null) ids.add(this.ui.selectedId);
    for (const id of ids) {
      const row = this.rows.get(id);
      if (row === undefined) continue;
      const telemetry = this.telemetry.get(id);
      // Pinned cold sessions are not shown in a plugin detail panel; polling
      // them with session.projections forced full cold reads in the host every
      // fifteen seconds. Only live-watched or explicitly selected details ask
      // for an exact metadata refresh.
      const should = row.running === true || this.ui.selectedId === id;
      if (should && telemetry !== undefined) {
        const age = Date.now() - (this.metaAt.get(id) || 0);
        const cadence = row.running === true || this.ui.selectedId === id ? 3000 : 15000;
        if (age >= cadence) this.queueMeta(id);
      }
    }
    this.pumpRelays();
    this.workflowBook.pump();
  }

  toggle() {
    this.ui.open = !this.ui.open;
    if (this.ui.open) {
      const firstActive = this.snapshot?.entries?.find(entry => entry.status === 'running' || entry.status === 'tool' || entry.status === 'approval' || entry.status === 'question');
      if (this.ui.selectedId === null && firstActive) {
        // Leave selection empty for the overview list; the header already exposes the count.
      }
    }
    this.publish();
  }

  open() {
    this.ui.open = true;
    this.publish();
  }

  close() {
    this.ui.open = false;
    this.ui.detailFull = false;
    this.publish();
  }

  setTab(tab) {
    if (tab !== 'live' && tab !== 'recent' && tab !== 'pinned') return;
    this.ui.tab = tab;
    this.ui.selectedId = null;
    this.publish();
  }

  setQuery(query) {
    const next = String(query || '');
    if (next !== this.ui.searchQuery && this.ui.searchStatus !== 'idle') {
      this.ui.searchStatus = 'idle';
      this.ui.searchResults = [];
      this.ui.searchHasMore = false;
    }
    this.ui.query = next;
    this.publishSoon();
  }

  setFilter(key, value) {
    if (key !== 'range' && key !== 'workspace' && key !== 'model' && key !== 'status') return;
    const next = String(value || 'all');
    if (this.ui.filters[key] === next) return;
    this.ui.filters = { ...this.ui.filters, [key]: next };
    this.publishSoon();
  }

  clearFilters() {
    this.ui.filters = { range: this.prefs.defaultRange || '7d', workspace: 'all', model: 'all', status: 'all' };
    this.publishSoon();
  }

  setUsageRange(range) {
    const next = String(range || '7d');
    if (this.ui.usageRange === next) return;
    this.ui.usageRange = next;
    this.publishSoon();
  }

  setWorkspaceRange(range) {
    const next = String(range || '7d');
    if (this.ui.workspaceRange === next) return;
    this.ui.workspaceRange = next;
    this.publishSoon();
  }

  /** One click: bring the session up in the side panel. */
  openDetail(id) {
    if (this.ui.prefsOpen) this.ui.prefsOpen = false;
    this.ui.open = true;
    this.ui.detailFull = false;
    this.select(id);
  }

  /** Two clicks: the same detail, blown up to a full-screen dialog. */
  openFullDetail(id) {
    if (this.ui.prefsOpen) this.ui.prefsOpen = false;
    this.ui.open = true;
    this.select(id);
    this.ui.detailFull = true;
    this.publish();
  }

  setDetailFull(value) {
    const next = value === true;
    if (this.ui.detailFull === next) return;
    this.ui.detailFull = next;
    this.publish();
  }

  select(id) {
    this.ui.selectedId = id;
    this.ui.detailFull = false;
    this.markRead(id);
    const row = this.rows.get(id);
    if (row?.running === true) this.ensureWatch(id);
    else {
      this.queueMeta(id);
      this.queueHistory(id);
    }
    this.publish();
  }

  back() {
    this.ui.selectedId = null;
    this.publish();
  }

  markRead(id) {
    const telemetry = this.telemetry.get(id);
    if (telemetry?.unread) {
      telemetry.unread = false;
      delete this.unread[id];
      this.persistUnread();
      this.publishSoon();
    }
    this.fireRelays(id, 'review');
  }

  clearUnread() {
    for (const telemetry of this.telemetry.values()) telemetry.unread = false;
    this.unread = {};
    this.persistUnread();
    this.publish();
  }

  /** Pin or unpin a session; the pin order is the tab order. */
  togglePin(id) {
    if (typeof id !== 'string' || id === '') return false;
    const row = this.rows.get(id);
    if (row === undefined || this.workspaceArchived.has(id) || row.origin === 'subagent') return false;
    if (this.pins.has(id)) {
      this.pins.delete(id);
      this.pinOrder = this.pinOrder.filter(item => item !== id);
    } else {
      this.pins.add(id);
      if (!this.pinOrder.includes(id)) this.pinOrder.push(id);
    }
    this.persistPins();
    this.publish();
    return this.pins.has(id);
  }

  /** Move a tab within the pin order, from a drag or a keyboard nudge. */
  reorderPin(id, toIndex) {
    if (!this.pins.has(id)) return false;
    const next = moveInList(this.pinOrder, id, toIndex);
    if (next.join('\u0000') === this.pinOrder.join('\u0000')) return false;
    this.pinOrder = next;
    this.persistPins();
    this.publish();
    return true;
  }

  /**
   * Drop one pin onto another by id. The surfaces only ever see a filtered view
   * of the pin order (a pin whose session is archived or not yet in the catalog
   * has no row), so an index taken there would land on the wrong slot.
   */
  reorderPinOnto(id, targetId) {
    if (typeof targetId !== 'string' || targetId === '' || targetId === id) return false;
    const to = this.pinOrder.indexOf(targetId);
    if (to < 0) return false;
    return this.reorderPin(id, to);
  }

  /**
   * Alt+[ / ] walks the same list the tab strip orders - sessions doing
   * something first, then the pinned tabs - so the keyboard never lands on a
   * session that is neither.
   */
  cyclePinned(direction) {
    if (this.split.view === true) return this.cyclePane(direction);
    const snapshot = this.snapshot || this.buildSnapshot();
    const rows = Array.isArray(snapshot.tabIds) ? snapshot.tabIds : [];
    if (rows.length === 0) return false;
    const currentId = this.currentMainId();
    const at = rows.indexOf(currentId);
    const step = Number(direction) < 0 ? -1 : 1;
    const next = at < 0 ? (step < 0 ? rows.length - 1 : 0) : (at + step + rows.length) % rows.length;
    const nextId = rows[next];
    if (nextId === currentId) return false;
    this.openSession(nextId);
    return true;
  }

  togglePinnedCurrent() {
    // While the quick-open palette is open, "pin" means the row the reader is
    // pointing at (↑↓ or hover), never the session hidden behind the overlay.
    if (this.ui.paletteOpen === true) {
      const id = typeof this.paletteActiveId === 'string' ? this.paletteActiveId : '';
      if (id === '') return false;
      const row = this.rows.get(id);
      if (row === undefined || this.workspaceArchived.has(id) || row.origin === 'subagent') return false;
      this.togglePin(id);
      return true;
    }
    const id = this.currentMainId();
    if (!id) return false;
    this.togglePin(id);
    return true;
  }

  /** SessionPalette reports its highlighted row here; no publish is needed. */
  setPaletteTarget(id) {
    this.paletteActiveId = typeof id === 'string' ? id : '';
  }

  /**
   * Follow the host's effective shortcut catalog so hints, the palette field
   * and the in-page fallback all agree with the reader's custom bindings.
   */
  watchShortcuts(service) {
    if (this.unsubscribeShortcuts !== undefined) {
      try { this.unsubscribeShortcuts(); } catch (error) { /* already released */ }
      this.unsubscribeShortcuts = undefined;
    }
    const catalog = service && service.catalog;
    if (!catalog || typeof catalog.getSnapshot !== 'function' || typeof catalog.subscribe !== 'function') return;
    const apply = () => {
      if (this.disposed) return;
      let rows;
      try { rows = catalog.getSnapshot(); } catch (error) { return; }
      const next = {};
      for (const row of Array.isArray(rows) ? rows : []) {
        if (!row || typeof row.id !== 'string' || !Object.hasOwn(SHORTCUT_DEFAULTS, row.id)) continue;
        const binding = row.binding && typeof row.binding.code === 'string'
          ? {
              code: row.binding.code,
              ...(typeof row.binding.secondCode === 'string' ? { secondCode: row.binding.secondCode } : {}),
              modifiers: Array.isArray(row.binding.modifiers) ? row.binding.modifiers.slice() : [],
            }
          : null;
        next[row.id] = {
          binding,
          keys: Array.isArray(row.keys) ? row.keys.slice() : shortcutPresentBinding(binding).keys,
          modified: row.modified === true,
          issue: row.issue || null,
          conflicts: Array.isArray(row.conflicts) ? row.conflicts.slice() : [],
        };
      }
      if (JSON.stringify(next) === JSON.stringify(this.shortcuts)) return;
      this.shortcuts = next;
      this.publish();
    };
    try { this.unsubscribeShortcuts = catalog.subscribe(apply) || undefined; } catch (error) { this.unsubscribeShortcuts = undefined; }
    apply();
  }

  /** Switch the single session bar between the active list and the pin list. */
  setTabMode(mode) {
    const next = mode === 'active' ? 'active' : 'pinned';
    if (this.prefs.tabMode === next) return false;
    this.prefs = { ...this.prefs, tabMode: next };
    this.persistPrefs();
    this.publish();
    return true;
  }

  toggleTabMode() {
    this.setTabMode(this.prefs.tabMode === 'active' ? 'pinned' : 'active');
    return this.prefs.tabMode;
  }

  /* ---- session relay ----------------------------------------------------- */

  // Workflow configurations are separate from the legacy one-hop relay book.
  openWorkflowStudio() {
    this.ui.workflowFocusAt = Math.max(Date.now(), this.ui.workflowFocusAt + 1);
    this.ui.prefsOpen = false;
    this.openOverview();
  }

  consumeWorkflowFocus(at) {
    if (!at || at !== this.ui.workflowFocusAt) return;
    this.ui.workflowFocusAt = 0;
    this.publishSoon();
  }

  workflowSessionError(id) { return this.workflowBook.sessionError(id); }
  previewWorkflow(input) { return this.workflowBook.preview(input); }
  upsertWorkflow(input) { return this.workflowBook.edit('save', input?.id, input); }
  removeWorkflow(id) { return this.workflowBook.edit('remove', id); }
  resetWorkflow(id) { return this.workflowBook.edit('reset', id); }
  startWorkflow(id) { return this.workflowBook.start(id); }
  pauseWorkflow(id) { return this.workflowBook.control(id, 'pause'); }
  resumeWorkflow(id) { return this.workflowBook.control(id, 'resume'); }
  stopWorkflow(id) { return this.workflowBook.control(id, 'stop'); }

  relayTargetOf(relay) {
    return relay !== null && relay !== undefined && relay.mode === 'other' ? relay.targetId : relay?.sourceId || '';
  }

  /** What a template may interpolate about the round that just finished. */
  relayFacts(sourceId) {
    const entry = this.snapshot !== null && Array.isArray(this.snapshot.entries)
      ? this.snapshot.entries.find(item => item.id === sourceId) || null
      : null;
    const telemetry = this.telemetry.get(sourceId);
    return {
      title: (entry && (entry.title || entry.id)) || sourceId,
      turn: Number(telemetry?.turn) || 0,
      summary: String(telemetry?.lastText || '').replace(/\s+/g, ' ').slice(0, 300),
      workspace: (entry && entry.workspace) || '',
      changed: Number(entry?.deliverableCount) || 0,
    };
  }

  persistRelays(quiet) {
    writeStoredJson(globalThis.localStorage, STORAGE_KEYS.relay, {
      relays: this.relays.map(relay => ({ ...relay })),
      journal: this.relayJournal,
    });
    if (quiet === true) this.publishSoon();
    else this.publish();
  }

  /** Create or patch one relay; the id is minted here the first time. */
  upsertRelay(patch) {
    const input = isRecord(patch) ? patch : {};
    const existing = typeof input.id === 'string' && input.id !== ''
      ? this.relays.find(item => item.id === input.id)
      : undefined;
    const id = existing !== undefined
      ? existing.id
      : 'relay-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const relay = normalizeRelay({ ...(existing || {}), ...input, id, phase: 'idle', lastError: '' }, this.relays.length);
    if (relay.sourceId === '' || (relay.enabled && this.workflowBook.conflicts(relay))) return null;
    if (existing !== undefined) this.relays = this.relays.map(item => (item.id === id ? relay : item));
    else this.relays = [...this.relays, relay].slice(0, 40);
    this.persistRelays();
    return relay;
  }

  removeRelay(id) {
    const before = this.relays.length;
    this.relays = this.relays.filter(relay => relay.id !== id);
    if (this.relays.length === before) return false;
    this.relayDrafts.delete(id);
    this.persistRelays();
    return true;
  }

  toggleRelay(id, enabled) {
    const relay = this.relays.find(item => item.id === id);
    if (relay === undefined) return false;
    const next = enabled === undefined ? relay.enabled !== true : enabled === true;
    if (next && this.workflowBook.conflicts(relay)) return false;
    relay.enabled = next;
    relay.phase = 'idle';
    relay.lastError = '';
    this.persistRelays();
    return true;
  }

  /** Fire a relay by hand, ignoring the round guard. */
  runRelayNow(id) {
    const relay = this.relays.find(item => item.id === id);
    if (relay === undefined || this.workflowBook.conflicts(relay)) return false;
    relay.lastTurn = Math.max(0, (Number(this.telemetry.get(relay.sourceId)?.turn) || 0) - 1);
    relay.phase = 'idle';
    this.startRelay(relay, 'manual');
    return true;
  }

  /**
   * A round finished (or was reviewed). Every enabled relay watching that
   * session fires once per finished round, never twice for the same one.
   */
  fireRelays(sourceId, reason) {
    this.workflowBook.signal(sourceId, reason);
    if (!Array.isArray(this.relays) || this.relays.length === 0) return;
    const turn = Number(this.telemetry.get(sourceId)?.turn) || 0;
    let changed = false;
    for (const relay of this.relays) {
      if (relay.enabled !== true || relay.sourceId !== sourceId) continue;
      if (relay.phase === 'drafting' || relay.phase === 'delivering') continue;
      if (relay.trigger === 'review') {
        // "After I looked" only counts for a round that actually ended: opening
        // a session that is still working is not a review, and would otherwise
        // fire this relay twice - once mid-round, once when it lands.
        if (reason !== 'review') continue;
        const phase = this.telemetry.get(sourceId)?.phase;
        if (phase === 'thinking' || phase === 'responding' || phase === 'tool') continue;
      }
      if (relay.lastTurn > 0 && turn > 0 && relay.lastTurn >= turn) continue;
      relay.lastTurn = turn;
      changed = true;
      this.startRelay(relay, reason);
    }
    if (changed) this.persistRelays(true);
  }

  startRelay(relay) {
    if (this.workflowBook.conflicts(relay)) return false;
    if (relay.phase === 'drafting' || relay.phase === 'delivering') return false;
    const facts = this.relayFacts(relay.sourceId);
    relay.lastRunAt = Date.now();
    relay.lastError = '';
    if (relay.handoff !== true) {
      relay.phase = 'delivering';
      this.persistRelays(true);
      const text = relayPromptFor(relay, facts);
      if (text === '') {
        this.finishRelay(relay, '', '提示词是空的');
        return false;
      }
      this.deliverRelay(relay, text)
        .then(() => this.finishRelay(relay, text, ''))
        .catch(error => this.finishRelay(relay, '', relayErrorText(error)));
      return true;
    }
    // Handoff: the source model writes the receiving prompt, so the relay waits
    // for one more round to end before it can forward anything.
    relay.phase = 'drafting';
    this.persistRelays(true);
    const sourceId = relay.sourceId;
    const row = this.rows.get(sourceId);
    this.relayDrafts.set(relay.id, {
      seenBusy: row !== undefined && row.running === true,
      turnAt: Number(this.telemetry.get(sourceId)?.turn) || 0,
      createdAt: Date.now(),
    });
    this.sendPrompt(sourceId, relayDraftPrompt(relay, facts), '交接提示词').catch(error => {
      this.relayDrafts.delete(relay.id);
      this.finishRelay(relay, '', relayErrorText(error));
    });
    return true;
  }

  /** The drafting half of a handoff relay, stepped by the poll beat. */
  pumpRelays() {
    if (this.relayDrafts.size === 0) return;
    for (const [relayId, draft] of [...this.relayDrafts]) {
      const relay = this.relays.find(item => item.id === relayId);
      if (relay === undefined) {
        this.relayDrafts.delete(relayId);
        continue;
      }
      const row = this.rows.get(relay.sourceId);
      const telemetry = this.telemetry.get(relay.sourceId);
      if (row !== undefined && row.running === true) {
        draft.seenBusy = true;
        continue;
      }
      const advanced = (Number(telemetry?.turn) || 0) > draft.turnAt;
      const expired = Date.now() - draft.createdAt > 120 * 1000;
      if (!draft.seenBusy && !advanced && !expired) continue;
      this.relayDrafts.delete(relayId);
      const text = relayDraftText(telemetry);
      if (text === '') {
        this.finishRelay(relay, '', '上游没有产出交接提示词');
        continue;
      }
      relay.phase = 'delivering';
      this.persistRelays(true);
      this.deliverRelay(relay, text)
        .then(() => this.finishRelay(relay, text, ''))
        .catch(error => this.finishRelay(relay, '', relayErrorText(error)));
    }
  }

  /** One prompt through the host's own submission path. */
  async sendPrompt(sessionId, text, label, requireAck = false) {
    const body = String(text || '').trim();
    if (body === '') throw new Error('提示词是空的');
    const remote = this.remote && this.remote.session ? this.remote.session : null;
    if (remote === null || typeof remote.prompt !== 'function') throw new Error('当前 DSH 部署不支持直接投递消息');
    const requestId = 'relay-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
    const result = await remote.prompt({
      requestId: requestId,
      sessionId: sessionId,
      mode: 'queue',
      content: [{ type: 'text', text: body }],
    });
    if (result !== null && result !== undefined && result.ok === false) {
      throw new Error((result.error && result.error.message) || ((label || '投递') + '失败'));
    }
    if (requireAck && result?.ok !== true) throw new Error('没有收到投递确认');
    return body;
  }

  /** Hand the text over, switching the receiver's model first when asked to. */
  async deliverRelay(relay, text) {
    const targetId = this.relayTargetOf(relay);
    if (targetId === '' || targetId === undefined) throw new Error('还没有选择接手会话');
    if (relay.model !== null && relay.model !== undefined && relay.model.model !== '') {
      const remote = this.remote && this.remote.session ? this.remote.session : null;
      if (remote !== null && typeof remote.selectModel === 'function') {
        try {
          const picked = await remote.selectModel({
            sessionId: targetId,
            provider: relay.model.provider,
            model: relay.model.model,
            reasoningEffort: relay.model.reasoningEffort === '' ? undefined : relay.model.reasoningEffort,
          });
          if (picked !== null && picked !== undefined && picked.ok === false) {
            relay.lastError = '模型切换失败：' + ((picked.error && picked.error.message) || '未知原因');
          }
        } catch (error) {
          relay.lastError = '模型切换失败：' + relayErrorText(error);
        }
      }
    }
    // A relay that feeds its own session has just created a new round: mark it
    // handled so that round cannot fire the same relay again.
    if (relay.mode === 'self') {
      const telemetry = this.telemetry.get(targetId);
      relay.lastTurn = (Number(telemetry?.turn) || 0) + 1;
    }
    await this.sendPrompt(targetId, text, '接力');
  }

  finishRelay(relay, text, error) {
    relay.phase = error === '' ? 'done' : 'error';
    relay.lastError = error === '' ? '' : String(error).slice(0, 300);
    relay.lastRunAt = Date.now();
    if (error === '' && relay.once === true) relay.enabled = false;
    this.relayJournal = [{
      at: relay.lastRunAt,
      relayId: relay.id,
      sourceId: relay.sourceId,
      targetId: this.relayTargetOf(relay),
      turn: Number(this.telemetry.get(relay.sourceId)?.turn) || 0,
      handoff: relay.handoff === true,
      text: String(text || '').slice(0, 400),
      error: relay.lastError,
    }, ...this.relayJournal].slice(0, 40);
    this.persistRelays();
  }

  /**
   * Switch the dock's page; the choice sticks across open/close. `active` and
   * `pinned` were pages of their own before 1.9 and still open the sessions
   * page, so a hot reload with an old snapshot cannot land on a dead tab.
   */
  setDockTab(tab) {
    const raw = typeof tab === 'string' ? tab : '';
    const next = raw === 'active' || raw === 'pinned' ? 'sessions' : raw;
    if (['sessions', 'split', 'relay', 'archive'].indexOf(next) < 0) return false;
    if (this.ui.dockTab === next) return false;
    this.ui.dockTab = next;
    this.publish();
    return true;
  }

  /**
   * Float the quick-open palette. When the split board is on screen, the
   * focused pane is captured here so Enter replaces that pane instead of
   * navigating the main column away from the board. Typing stays local to the
   * component, so a keystroke never republishes the radar.
   */
  openPalette(paneId) {
    if (this.ui.paletteOpen === true) return false;
    const explicit = typeof paneId === 'string' && this.split.ids.includes(paneId);
    const target = explicit ? paneId
      : this.split.view === true && this.split.open === true && this.split.ids.includes(this.split.focusId)
        ? this.split.focusId : '';
    this.ui.paletteOpen = true;
    this.ui.palettePaneId = target;
    this.ui.paletteCreate = { status: 'idle', workspace: '', error: '' };
    this.paletteActiveId = '';
    // Only one floating surface at a time: the search field and the tree
    // popup both own Esc and the backdrop.
    this.ui.treePopup = { open: false, sessionId: '' };
    this.publish();
    return true;
  }

  closePalette() {
    if (this.ui.paletteOpen !== true) return false;
    this.ui.paletteOpen = false;
    this.ui.palettePaneId = '';
    this.ui.paletteCreate = { status: 'idle', workspace: '', error: '' };
    this.paletteActiveId = '';
    this.publish();
    return true;
  }

  /** Enter on a search result: replace the captured pane, or open it normally. */
  pickPaletteSession(id) {
    const paneId = this.ui.palettePaneId;
    const replace = typeof paneId === 'string' && paneId !== ''
      && this.split.view === true && this.split.open === true && this.split.ids.includes(paneId);
    this.ui.paletteOpen = false;
    this.ui.palettePaneId = '';
    this.ui.paletteCreate = { status: 'idle', workspace: '', error: '' };
    this.paletteActiveId = '';
    if (replace) {
      if (id === paneId) { this.publish(); return true; }
      if (this.setPaneSession(paneId, id)) return true;
    }
    this.openSession(id);
    return true;
  }

  /** Resolve the `@workspace` part of a palette query to a real workspace row. */
  paletteWorkspaceTarget(scope) {
    const needle = String(scope || '').trim().toLowerCase();
    if (needle === '') return null;
    const choices = this.workspaceItems.map(item => ({
      id: item.workspaceId,
      title: item.title || basename(item.path) || '未命名工作区',
      path: item.path || '',
    }));
    const exact = choices.find(item => item.title.toLowerCase() === needle || String(item.id).toLowerCase() === needle);
    if (exact) return exact;
    const fuzzy = choices
      .map(item => ({ item, hit: fuzzyHit(needle, item.title.toLowerCase()) }))
      .filter(row => row.hit >= 0)
      .sort((left, right) => left.hit - right.hit)[0];
    return fuzzy ? fuzzy.item : null;
  }

  /**
   * Enter in the palette's `@workspace New prompt` mode: create a fresh
   * session attached to that workspace and send the text as its first prompt.
   */
  async createPaletteSession(workspaceId, prompt) {
    const text = String(prompt || '').trim();
    const workspace = this.paletteWorkspaceTarget(workspaceId);
    if (workspace === null || text === '') {
      this.ui.paletteCreate = { status: 'error', workspace: workspace ? workspace.title : String(workspaceId || ''), error: workspace === null ? '找不到这个工作区' : '请先输入第一句提示词' };
      this.publish();
      return null;
    }
    if (this.ui.paletteCreate.status === 'busy') return null;
    this.ui.paletteCreate = { status: 'busy', workspace: workspace.title, error: '' };
    this.publish();
    let sessionId = '';
    try {
      if (this.sessions === undefined || typeof this.sessions.create !== 'function') throw new Error('当前宿主不支持新建会话');
      sessionId = String(await this.sessions.create({ workspaceId: workspace.id }) || '');
      if (sessionId === '') throw new Error('宿主没有返回新会话 ID');
      await this.sendPrompt(sessionId, text, '新建会话', true);
      this.ui.paletteOpen = false;
      this.ui.palettePaneId = '';
      this.ui.paletteCreate = { status: 'done', workspace: workspace.title, error: '' };
      this.ui.open = false;
      this.split.view = false;
      try { this.ctx.uiWorkspace.openSession(sessionId); } catch { /* catalog refresh still exposes it */ }
      await Promise.resolve(this.sessions.refresh?.()).catch(() => {});
      this.warmSession(sessionId);
      this.publish();
      return sessionId;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.ui.paletteCreate = { status: 'error', workspace: workspace.title, error: message };
      this.publish();
      return null;
    }
  }

  openRelayEditor(seed) {
    const input = isRecord(seed) ? seed : {};
    const existing = typeof input.id === 'string' && input.id !== ''
      ? this.relays.find(item => item.id === input.id)
      : undefined;
    const sourceId = typeof input.sourceId === 'string' && input.sourceId !== ''
      ? input.sourceId
      : (existing !== undefined ? existing.sourceId : (this.currentMainId() || ''));
    if (sourceId === '' && existing === undefined) return false;
    this.ui.relayEditor = { open: true, seed: existing !== undefined ? { ...existing } : { sourceId: sourceId, mode: 'self', trigger: 'done', prompt: '', enabled: true } };
    this.publish();
    return true;
  }

  closeRelayEditor() {
    if (this.ui.relayEditor.open !== true) return false;
    this.ui.relayEditor = { open: false, seed: null };
    this.publish();
    return true;
  }

  /** Provider/model/effort catalog for the relay editor's pickers. */
  async loadRelayCatalog(force) {
    if (this.relayCatalog !== null && force !== true && Date.now() - this.relayCatalogAt < 5 * 60 * 1000) return this.relayCatalog;
    const remote = this.remote && this.remote.session ? this.remote.session : null;
    if (remote === null || typeof remote.modelCatalog !== 'function') return this.relayCatalog;
    try {
      const result = await remote.modelCatalog();
      if (result === null || result === undefined || result.ok === false) return this.relayCatalog;
      const value = result.value || {};
      const providers = Array.isArray(value.providers) ? value.providers : [];
      this.relayCatalog = providers.map(provider => ({
        id: String(provider.id || ''),
        name: String(provider.name || provider.id || ''),
        models: (Array.isArray(provider.models) ? provider.models : []).map(model => ({
          id: String(model.id || ''),
          name: String(model.name || model.id || ''),
          efforts: (Array.isArray(model.reasoning?.efforts) ? model.reasoning.efforts : []).map(effort => String(effort.id || '')),
          defaultEffort: String(model.reasoning?.defaultEffort || ''),
        })),
      })).filter(provider => provider.models.length > 0);
      this.relayCatalogAt = Date.now();
      this.publish();
    } catch (error) {
      this.relayCatalog = this.relayCatalog || null;
    }
    return this.relayCatalog;
  }

  /* ---- split workspace -------------------------------------------------- */

  splitIds() {
    return this.split.ids.filter(id => this.rows.has(id) && !this.workspaceArchived.has(id));
  }

  openSplit(ids) {
    if (!this.configureSplit(ids)) return false;
    this.persistSplit();
    this.publish();
    return true;
  }

  // Prepare the panes without publishing an intermediate hidden board when
  // showSplit is opening and selecting it as a single user action.
  configureSplit(ids) {
    const explicit = Array.isArray(ids);
    const wanted = explicit
      ? [...new Set(ids.filter(id => typeof id === 'string' && this.rows.has(id) && !this.workspaceArchived.has(id)))]
      : [];
    let list = wanted;
    const usingDefault = list.length === 0;
    if (usingDefault) {
      const count = Math.max(1, Math.min(SPLIT_MAX, Number(this.prefs.defaultSplitPanes) || DEFAULT_SPLIT_PANES));
      const candidates = [];
      const add = (id) => {
        if (candidates.length >= count * 3) return;
        if (typeof id !== 'string' || id === '' || candidates.includes(id)) return;
        const row = this.rows.get(id);
        if (row === undefined || this.workspaceArchived.has(id) || row.origin === 'subagent') return;
        candidates.push(id);
      };
      for (const id of this.pinOrder) add(id);
      add(this.currentMainId());
      for (const entry of this.snapshot?.entries || []) {
        if (entryIsTabActive(entry)) add(entry.id);
      }
      for (const row of [...this.rows.values()]
        .filter(item => item.origin !== 'subagent' && !this.workspaceArchived.has(item.id))
        .sort((left, right) => (Number(right.updatedAt) || 0) - (Number(left.updatedAt) || 0))) add(row.id);
      list = candidates.slice(0, count);
      // withOnlyEntry: one session still opens as a single pane.
      if (list.length === 0) {
        const current = this.currentMainId();
        if (current !== undefined) list = [current];
      }
    }
    if (list.length === 0) return false;
    this.split.ids = list.slice(0, SPLIT_MAX);
    this.split.open = true;
    this.split.solo = '';
    const current = this.currentMainId();
    this.split.focusId = current !== undefined && this.split.ids.includes(current) ? current : this.split.ids[0];
    if (usingDefault) {
      // A fresh board takes its shape from the settings: three equal columns
      // until the reader chooses another default layout.
      const preset = this.splitPresetList().find(item => item.id === this.prefs.defaultSplitPreset)
        || this.splitPresetList().find(item => item.id === DEFAULT_SPLIT_PRESET);
      if (preset !== undefined) this.applySplitPreset(preset, { publish: false });
      this.persistPrefs();
    }
    for (const id of this.split.ids) this.prepareSession(id);
    return true;
  }

  /** Leave the split board without dropping the panes it was showing. */
  hideSplit() {
    if (this.split.view !== true) return false;
    this.split.view = false;
    this.publish();
    try { this.ctx.layout.selectPanel(null); } catch (error) { /* the host may not have a main slot */ }
    return true;
  }

  /** Bring the split board into the center column, opening it if needed. */
  showSplit(ids) {
    if (this.split.open !== true && this.configureSplit(ids) !== true) {
      // No session at all to monitor: say so where the radar shows errors,
      // rather than making the entry look broken.
      if (this.rows.size === 0) {
        this.error = '还没有可以分屏的会话，先在左侧打开一个会话';
        this.publish();
      }
      return false;
    }
    this.split.view = true;
    // Split panes skip eager telemetry history so native conversations load
    // first. Returning to the overview must scan the recent sessions again
    // instead of trusting a scan timestamp from before the board opened.
    this.activityScanAt = 0;
    this.persistSplit();
    this.publish();
    try {
      this.ctx.layout.selectPanel('session-manager.split');
    } catch (error) {
      this.split.view = false;
      this.error = error instanceof Error ? error.message : String(error);
      this.publish();
      return false;
    }
    return true;
  }

  closeSplit() {
    const hadView = this.split.view === true;
    if (!this.split.open && !hadView) return false;
    this.split.open = false;
    this.split.view = false;
    this.split.solo = '';
    this.persistSplit();
    this.publish();
    if (hadView) {
      try { this.ctx.layout.selectPanel(null); } catch (error) { /* already back on the conversation */ }
    }
    return true;
  }

  toggleSplit() {
    return this.split.view === true ? this.hideSplit() : this.showSplit();
  }

  /* ---- pane configuration ------------------------------------------------ */

  /** Put another session into one pane, keeping the board's shape. */
  setPaneSession(paneId, sessionId) {
    const ids = this.split.ids;
    const at = ids.indexOf(paneId);
    if (at < 0) return false;
    if (typeof sessionId !== 'string' || sessionId === '' || !this.rows.has(sessionId) || this.workspaceArchived.has(sessionId)) return false;
    if (sessionId === paneId) return true;
    const existing = ids.indexOf(sessionId);
    const spans = this.split.spans || {};
    if (existing >= 0) {
      // Already on the board: swap the two panes instead of duplicating it.
      ids[existing] = paneId;
      ids[at] = sessionId;
      // Spans describe the pane's geometry, not the session's identity: swap
      // them with the positions so a wide/tall pane keeps its shape on swap.
      const paneSpan = spans[paneId];
      const otherSpan = spans[sessionId];
      if (otherSpan === undefined) delete spans[paneId];
      else spans[paneId] = otherSpan;
      if (paneSpan === undefined) delete spans[sessionId];
      else spans[sessionId] = paneSpan;
      if (this.split.focusId === paneId) this.split.focusId = sessionId;
      else if (this.split.focusId === sessionId) this.split.focusId = paneId;
      if (this.split.solo === paneId) this.split.solo = sessionId;
      else if (this.split.solo === sessionId) this.split.solo = paneId;
    } else {
      ids[at] = sessionId;
      // Replacing the session in a pane must not collapse a spanned pane or
      // leave a stale span behind under the old session id.
      if (spans[paneId] !== undefined) {
        spans[sessionId] = spans[paneId];
        delete spans[paneId];
      }
      if (this.split.focusId === paneId) this.split.focusId = sessionId;
      if (this.split.solo === paneId) this.split.solo = sessionId;
      this.prepareSession(sessionId);
    }
    this.split.spans = spans;
    this.split.open = true;
    this.persistSplit();
    this.publish();
    return true;
  }

  /** Move one pane to another pane's position (drag reorder). */
  reorderPane(fromId, toId) {
    const ids = this.split.ids;
    const from = ids.indexOf(fromId);
    const to = ids.indexOf(toId);
    if (from < 0 || to < 0 || from === to) return false;
    ids.splice(from, 1);
    ids.splice(to, 0, fromId);
    this.persistSplit();
    this.publish();
    return true;
  }

  /**
   * The board is the only thing that knows whether it is on screen: the host can
   * swap the center panel without going through showSplit/hideSplit, so the
   * chrome would otherwise keep claiming a view nobody is looking at.
   */
  noteSplitView(visible) {
    const next = visible === true && this.split.open === true && this.split.ids.length > 0;
    // Leaving the board by any other route (a host panel switch, an unmount on
    // hot reload) still owes the workspace column its width back.
    if (this.split.view === next) return;
    this.split.view = next;
    if (next) this.activityScanAt = 0;
    this.publish();
  }

  addToSplit(id) {
    if (typeof id !== 'string' || !this.rows.has(id) || this.workspaceArchived.has(id)) return false;
    if (this.split.ids.includes(id)) {
      this.focusPane(id);
      return true;
    }
    if (this.split.ids.length >= SPLIT_MAX) return false;
    this.split.ids.push(id);
    this.split.open = true;
    this.split.focusId = id;
    this.split.solo = '';
    this.persistSplit();
    this.prepareSession(id);
    this.publish();
    return true;
  }

  /**
   * Fill the board from a candidate list, in order, up to the pane limit.
   * Panes already on the board are kept where they are; returns how many were
   * added, and opens the board when at least one landed.
   */
  fillSplit(ids) {
    const list = Array.isArray(ids) ? ids : [];
    const added = [];
    for (const id of list) {
      if (this.split.ids.length >= SPLIT_MAX) break;
      if (typeof id !== 'string' || id === '' || this.split.ids.includes(id)) continue;
      if (!this.rows.has(id) || this.workspaceArchived.has(id)) continue;
      this.split.ids.push(id);
      added.push(id);
    }
    if (added.length === 0) return 0;
    this.split.open = true;
    this.split.solo = '';
    if (!this.split.ids.includes(this.split.focusId)) this.split.focusId = added[0];
    this.persistSplit();
    for (const id of added) this.prepareSession(id);
    this.publish();
    return added.length;
  }

  removeFromSplit(id) {
    const index = this.split.ids.indexOf(id);
    if (index === -1) return false;
    this.split.ids.splice(index, 1);
    if (this.split.spans && this.split.spans[id] !== undefined) delete this.split.spans[id];
    if (this.split.solo === id) this.split.solo = '';
    if (this.split.focusId === id) this.split.focusId = this.split.ids[Math.min(index, this.split.ids.length - 1)] || '';
    if (this.split.ids.length === 0) { this.split.open = false; this.split.view = false; }
    this.persistSplit();
    this.publish();
    return true;
  }

  focusPane(id) {
    if (!this.split.ids.includes(id)) return false;
    const changed = this.split.open !== true || this.split.focusId !== id
      || (this.split.solo !== '' && this.split.solo !== id);
    this.split.open = true;
    this.split.focusId = id;
    if (this.split.solo !== '' && this.split.solo !== id) this.split.solo = '';
    this.prepareSession(id);
    // Focus can arrive twice for one click (mousedown capture + focus/input);
    // persisting and publishing an identical focus only churns every pane.
    if (changed) {
      this.persistSplit();
      this.publish();
    }
    return true;
  }

  /**
   * Record that a split pane is active. Never call the host's openSession here:
   * it selects the normal conversation panel and would unmount the board. Each
   * native pane is already bound to its own session by SessionProvider, so
   * switching panes needs no host navigation at all.
   */
  activatePane(id) {
    if (!this.split.open || !this.split.ids.includes(id) || this.workspaceArchived.has(id)) return false;
    this.markRead(id);
    // The pane already retains its own conversation reference while mounted.
    // Warming a second controller reference here doubles the host session work
    // and memory for every focus change, so leave warming to openSession().
    return true;
  }

  cyclePane(direction) {
    const ids = this.split.ids;
    if (ids.length === 0) return false;
    const index = Math.max(0, ids.indexOf(this.split.focusId));
    const step = Number(direction) < 0 ? -1 : 1;
    return this.focusPane(ids[(index + step + ids.length) % ids.length]);
  }

  toggleSolo(id) {
    if (!this.split.ids.includes(id)) return false;
    this.split.solo = this.split.solo === id ? '' : id;
    this.split.focusId = id;
    this.split.open = true;
    this.persistSplit();
    this.publish();
    return true;
  }

  setSplitColumns(value) {
    const columns = Number(value);
    // 1 is a real single-column layout (and the default of the focus preset),
    // not a synonym for auto: 0 alone means "follow the pane count".
    this.prefs.splitColumns = Number.isInteger(columns) && columns >= 1 && columns <= SPLIT_MAX ? columns : 0;
    // Picking a column count by hand replaces whatever the preset said.
    if (this.forgetPreset()) this.persistSplit();
    this.persistPrefs();
    this.publish();
  }

  /**
   * Store the track sizes the reader dragged. `axis` is 'cols' or 'rows'; the
   * list arrives already normalised by the board, and is kept as-is so a resize
   * of the window or a reload reproduces the same proportions.
   */
  setSplitRatios(axis, ratios) {
    if (axis !== 'cols' && axis !== 'rows') return false;
    const list = Array.isArray(ratios)
      ? ratios.map(Number).filter(share => Number.isFinite(share) && share > 0).slice(0, SPLIT_MAX)
      : [];
    if (axis === 'cols') this.split.colRatios = list;
    else this.split.rowRatios = list;
    // Dragging a divider is the reader taking the layout over by hand: the board
    // is no longer "on" the preset it started from.
    this.forgetPreset();
    this.persistSplit();
    this.publish();
    return true;
  }

  /**
   * Grow one pane to two tracks along one axis, or shrink it back. Tracks are
   * shared, so this is what lets a single session claim a bigger cell without
   * making every other pane pay for it.
   */
  setPaneSpan(id, axis) {
    if (!this.split.ids.includes(id)) return false;
    if (axis !== 'c' && axis !== 'r') return false;
    const spans = this.split.spans || {};
    const current = spans[id] || { c: 1, r: 1 };
    const next = { c: current.c, r: current.r };
    next[axis] = next[axis] === 2 ? 1 : 2;
    if (next.c === 1 && next.r === 1) delete spans[id];
    else spans[id] = next;
    this.split.spans = spans;
    this.forgetPreset();
    this.persistSplit();
    this.publish();
    return true;
  }

  /**
   * Give a focused-but-invisible pane its room back before it is written into.
   * A solo board hides every other pane, and a composer inside a hidden pane
   * still exists: without this, the message would go to a session the reader
   * cannot see. Only the board hides panes this way, so this is a no-op on a
   * normal layout.
   */
  revealPane(id) {
    if (this.split.solo === '' || this.split.solo === id) return false;
    if (!this.split.ids.includes(id)) return false;
    this.split.solo = '';
    this.persistSplit();
    this.publish();
    return true;
  }

  /** A preset stands for one exact picture, so any manual change drops its name. */
  forgetPreset() {
    if (this.splitPresetId === '') return false;
    this.splitPresetId = '';
    return true;
  }

  /** Back to equal panes. */
  resetSplitLayout() {
    const had = this.split.colRatios.length > 0 || this.split.rowRatios.length > 0 || Object.keys(this.split.spans || {}).length > 0;
    this.split.colRatios = [];
    this.split.rowRatios = [];
    this.split.spans = {};
    this.splitPresetId = '';
    this.persistSplit();
    this.publish();
    return had;
  }

  /**
   * One click, one board: panes are topped up from the candidate list (live and
   * pinned sessions, in the order the caller ranked them), the columns and the
   * per-pane sizes come from the preset as it applies to the panes now, and the
   * track ratios are what the preset stored. Everything about it is a view
   * decision: no session is opened, moved or forgotten by applying a layout.
   */
  fillAndApplySplitPreset(preset, candidates) {
    const ids = Array.isArray(this.split.ids) ? this.split.ids.slice(0, SPLIT_MAX) : [];
    for (const id of Array.isArray(candidates) ? candidates : []) {
      if (ids.length >= SPLIT_MAX) break;
      if (typeof id !== 'string' || id === '' || ids.includes(id)) continue;
      if (!this.rows.has(id) || this.workspaceArchived.has(id)) continue;
      ids.push(id);
    }
    const added = ids.filter(id => !this.split.ids.includes(id));
    this.split.ids = ids;
    // Applying writes the column preference too, so it is saved with the rest.
    const applied = this.applySplitPreset(preset, { publish: false });
    this.persistPrefs();
    if (added.length > 0 || applied) {
      this.split.open = true;
      this.split.solo = '';
      if (!ids.includes(this.split.focusId)) this.split.focusId = added[0] || ids[0] || '';
      for (const id of added) this.prepareSession(id);
    }
    this.persistSplit();
    this.publish();
    return { added: added.length, applied: applied };
  }

  /**
   * Apply a layout preset to the board's current panes and remember which one it
   * is. The preset is positional (first pane wide, second tall), so its spans are
   * refitted onto the pane order the grid would produce now; a preset saved from a
   * bigger board therefore degrades gracefully instead of spilling.
   */
  applySplitPreset(preset, options = {}) {
    const normalized = normalizeSplitPreset(preset);
    if (normalized === null) return false;
    const fitted = splitPresetSpans(normalized, this.split.ids);
    // The column count the preset was drawn with, capped at the panes it has to
    // place: a two-pane board laid out for three columns is one row of two, not
    // two panes in three tracks with an empty cell between them. A single-column
    // preset keeps an explicit 1 so three stacked panes really stay in one column.
    const drawnFor = Math.max(1, Math.min(normalized.columns, Math.max(1, this.split.ids.length)));
    this.prefs.splitColumns = drawnFor;
    // A single-column preset has no column split to share; rows still apply.
    this.split.colRatios = drawnFor === 1 || normalized.tracks.length !== normalized.columns
      ? []
      : normalized.tracks.slice();
    this.split.rowRatios = normalized.rows.length > 0 ? normalized.rows.slice() : [];
    this.split.spans = fitted.spans;
    this.splitPresetId = normalized.id;
    if (options.publish !== false) {
      this.persistPrefs();
      this.persistSplit();
      this.publish();
    }
    return true;
  }

  /**
   * Drop one session onto a layout card: that session goes first on the board
   * and the layout is laid out around it. The board opens on the dropped pane,
   * because the drop happened in the dock and the reader is looking there.
   */
  dropSessionOnPreset(preset, id) {
    if (typeof id !== 'string' || id === '' || !this.rows.has(id) || this.workspaceArchived.has(id)) return null;
    const candidates = [id].concat(this.split.ids.filter(pane => pane !== id));
    const report = this.fillAndApplySplitPreset(preset, candidates);
    this.focusPane(id);
    // The session area is what the board occupies; a drop made in the dock is
    // only useful once the result is on screen. A host that refused the panel
    // switch already reported why, so the layout is kept either way.
    try { this.showSplit(); } catch (error) { /* the board stays in the dock */ }
    this.persistPrefs();
    this.persistSplit();
    this.publish();
    return report;
  }

  /** Every preset the board can apply: the built-in ones, then the reader's. */
  splitPresetList() {
    return [
      ...SPLIT_PRESET_BUILTIN.map(preset => normalizeSplitPreset(preset)).filter(Boolean),
      ...normalizeSplitPresets(this.splitPresets),
    ];
  }

  /** Capture the board as it stands under a name. Saving twice reuses the id. */
  saveSplitPreset(name) {
    const label = String(name || '').trim().slice(0, 24);
    if (label === '') return null;
    const existing = this.splitPresets.find(preset => preset.name === label);
    const board = this.split;
    const preset = splitPresetFromLayout({
      // The board's real column count, not the preference: "auto" is stored as 0.
      columns: this.splitColumnsNow(),
      tracks: board.colRatios,
      rows: board.rowRatios,
      spans: this.paneSpansInOrder(),
    }, label, existing ? existing.id : 'preset-' + Date.now().toString(36));
    if (preset === null) return null;
    this.splitPresets = existing
      ? this.splitPresets.map(item => (item.id === existing.id ? preset : item)).slice(0, SPLIT_PRESETS_MAX)
      : [...this.splitPresets, preset].slice(-SPLIT_PRESETS_MAX);
    this.splitPresetId = preset.id;
    this.persistSplitPresets();
    this.persistSplit();
    this.publish();
    return preset;
  }

  /** The columns the board is actually showing, for a preset captured from it. */
  splitColumnsNow() {
    const count = Math.max(1, this.split.ids.length);
    return splitColumns(count, this.prefs.splitColumns);
  }

  /**
   * The board's spans as a positional list (index order), which is what a preset
   * stores. Reading through the same layout the grid uses keeps a capture and an
   * apply the same picture.
   */
  paneSpansInOrder() {
    const columns = this.splitColumnsNow();
    const placed = splitPaneLayout(this.split.ids, columns, this.split.spans || {}).panes;
    return placed.slice().sort(function (left, right) {
      if (left.row !== right.row) return left.row - right.row;
      return left.col - right.col;
    }).map(pane => ({ c: pane.spanC, r: pane.spanR }));
  }

  renameSplitPreset(id, name) {
    const label = String(name || '').trim().slice(0, 24);
    if (label === '' || typeof id !== 'string') return false;
    const target = this.splitPresets.find(preset => preset.id === id);
    if (target === undefined) return false;
    this.splitPresets = this.splitPresets.map(preset => (preset.id === id ? { ...preset, name: label } : preset));
    this.persistSplitPresets();
    this.publish();
    return true;
  }

  deleteSplitPreset(id) {
    if (typeof id !== 'string') return false;
    const next = this.splitPresets.filter(preset => preset.id !== id);
    if (next.length === this.splitPresets.length) return false;
    this.splitPresets = next;
    if (this.splitPresetId === id) {
      this.splitPresetId = '';
      this.persistSplit();
    }
    if (this.prefs.defaultSplitPreset === id) {
      this.prefs.defaultSplitPreset = DEFAULT_SPLIT_PRESET;
      this.persistPrefs();
    }
    this.persistSplitPresets();
    this.publish();
    return true;
  }

  setDockOpen(open) {
    this.prefs.dockOpen = open === true;
    this.persistPrefs();
    this.publish();
  }

  toggleDock() {
    this.setDockOpen(!this.prefs.dockOpen);
  }

  setDockWidth(width) {
    this.prefs.dockWidth = Math.max(300, Math.min(520, Math.round(Number(width) || 352)));
    this.persistPrefs();
    this.publishSoon();
  }

  toggleWorkspacePin(id) {
    if (typeof id !== 'string' || id === '') return;
    if (this.workspacePins.has(id)) this.workspacePins.delete(id);
    else this.workspacePins.add(id);
    this.persistWorkspacePins();
    this.publish();
  }

  /** Narrow the statistics page to picked workspaces and/or sessions. */
  setActivityScope(scope) {
    this.setPref('activityScope', normalizeActivityScope(scope));
  }

  /**
   * Jump to the statistics page showing only one workspace. Used by the
   * workspace board so a card can hand its sessions over to the stats.
   */
  showStatisticsFor(scope) {
    this.setActivityScope(scope);
    this.ui.statisticsFocus = isRecord(scope) ? normalizeActivityScope(scope) : null;
    this.ui.statisticsFocusAt = Date.now();
    this.ui.prefsOpen = false;
    this.publish();
  }

  async archiveSessions(ids, options = {}) {
    const unique = [...new Set((Array.isArray(ids) ? ids : []).filter(id => typeof id === 'string' && id !== ''))];
    if (unique.length === 0) return false;
    if (typeof this.workspaces?.archiveSession !== 'function') {
      this.ui.bulk = { status: 'error', action: 'archive', message: '', error: '当前 DSH 部署没有提供会话归档接口。', ids: unique };
      this.publish();
      return false;
    }
    const quiet = options.quiet === true;
    if (!quiet) {
      this.ui.bulk = { status: 'busy', action: 'archive', message: '正在归档 ' + unique.length + ' 个会话…', error: '', ids: unique };
      this.publishSoon();
    }
    let done = 0;
    const failures = [];
    const archived = [];
    for (const id of unique) {
      try {
        await this.workspaces.archiveSession(id, { stopActivity: options.stopActivity === true });
        done += 1;
        archived.push(id);
        this.archiveState.archivedAt[id] = Date.now();
        // An explicit archive drops the pin (the reader asked for it); the
        // timer sweep passes keepPins so an automatic move never destroys the
        // bookkeeping that decides where a restored tab comes back to.
        if (options.keepPins !== true) {
          this.pins.delete(id);
          this.pinOrder = this.pinOrder.filter(item => item !== id);
        }
        this.split.ids = this.split.ids.filter(item => item !== id);
        if (this.split.focusId === id) this.split.focusId = this.split.ids[0] || '';
        if (this.split.solo === id) this.split.solo = '';
        if (this.split.ids.length === 0) { this.split.open = false; this.split.view = false; }
        const telemetry = this.telemetry.get(id);
        if (telemetry) telemetry.unread = false;
        delete this.unread[id];
        this.stopWatch(id);
      } catch (error) {
        failures.push((error instanceof Error ? error.message : String(error)));
      }
    }
    if (archived.length > 0) {
      this.persistArchive();
      this.persistSplit();
    }
    this.persistPins();
    this.persistUnread();
    this.syncWorkspaces();
    if (!quiet) {
      this.ui.bulk = {
        status: failures.length === 0 ? 'done' : done > 0 ? 'partial' : 'error',
        action: 'archive',
        message: done > 0 ? '已归档 ' + done + ' 个会话' + (failures.length > 0 ? '，' + failures.length + ' 个失败' : '') : '',
        error: failures.length > 0 ? failures[0] : '',
        ids: unique,
      };
      this.publish();
    }
    Promise.resolve(this.sessions.refresh?.()).catch(() => {});
    return failures.length === 0;
  }

  async unarchiveSessions(ids) {
    const unique = [...new Set((Array.isArray(ids) ? ids : []).filter(id => typeof id === 'string' && id !== ''))];
    if (unique.length === 0) return false;
    if (typeof this.workspaces?.unarchiveSession !== 'function') {
      this.ui.bulk = { status: 'error', action: 'restore', message: '', error: '当前 DSH 部署没有提供会话恢复接口。', ids: unique };
      this.publish();
      return false;
    }
    this.ui.bulk = { status: 'busy', action: 'restore', message: '正在恢复 ' + unique.length + ' 个会话…', error: '', ids: unique };
    this.publishSoon();
    let done = 0;
    const failures = [];
    for (const id of unique) {
      try {
        await this.workspaces.unarchiveSession(id);
        done += 1;
        delete this.archiveState.archivedAt[id];
      } catch (error) {
        failures.push((error instanceof Error ? error.message : String(error)));
      }
    }
    this.persistArchive();
    this.syncWorkspaces();
    this.ui.bulk = {
      status: failures.length === 0 ? 'done' : done > 0 ? 'partial' : 'error',
      action: 'restore',
      message: done > 0 ? '已恢复 ' + done + ' 个会话' + (failures.length > 0 ? '，' + failures.length + ' 个失败' : '') : '',
      error: failures.length > 0 ? failures[0] : '',
      ids: unique,
    };
    this.publish();
    Promise.resolve(this.sessions.refresh?.()).catch(() => {});
    return failures.length === 0;
  }

  /* ---- auto archive ------------------------------------------------------ */

  archivePolicy() {
    return normalizeArchivePolicy({
      enabled: this.prefs.autoArchive,
      archiveAfterDays: this.prefs.archiveAfterDays,
      deleteAfterDays: this.prefs.archiveDeleteDays,
      protectPinned: this.prefs.protectPinned,
    });
  }

  /** Protected sessions are skipped by auto archive and by the purge. */
  toggleProtected(id) {
    if (typeof id !== 'string' || id === '') return false;
    if (this.protected.has(id)) this.protected.delete(id);
    else this.protected.add(id);
    this.persistArchive();
    this.publish();
    return this.protected.has(id);
  }

  setArchivePolicy(patch) {
    const next = normalizeArchivePolicy({ ...this.archivePolicy(), ...(isRecord(patch) ? patch : {}) });
    this.prefs.autoArchive = next.enabled;
    this.prefs.archiveAfterDays = next.archiveAfterDays;
    this.prefs.archiveDeleteDays = next.deleteAfterDays;
    this.prefs.protectPinned = next.protectPinned;
    this.persistPrefs();
    this.publish();
  }

  /** What the current policy would archive and purge, without doing it. */
  archivePreview(now = Date.now()) {
    const policy = this.archivePolicy();
    const entries = Array.isArray(this.snapshot?.entries) ? this.snapshot.entries : [];
    const archived = Array.isArray(this.snapshot?.archivedEntries) ? this.snapshot.archivedEntries : [];
    const protectedIds = [...this.protected];
    return {
      policy,
      archive: archiveCandidates(entries, policy, now, { protected: protectedIds }),
      delete: deleteCandidates(archived, this.archiveState.archivedAt, policy, now, { protected: protectedIds, pinned: [...this.pins] }),
      archivedTotal: archived.length,
      now,
    };
  }

  /** Archive the sessions whose inactivity window elapsed, then purge old archives. */
  async runAutoArchive(options = {}) {
    if (this.archiveRunning) return null;
    if (options.force !== true && this.prefs.autoArchive !== true) return null;
    const preview = this.archivePreview();
    const limit = Math.max(1, Math.min(100, Number(options.limit) || 40));
    const archiveIds = preview.archive.map(entry => entry.id).slice(0, limit);
    const deleteIds = preview.delete.map(entry => entry.id).slice(0, limit);
    const reason = typeof options.reason === 'string' && options.reason !== '' ? options.reason : 'timer';
    if (archiveIds.length === 0 && deleteIds.length === 0) {
      this.archiveState.lastRun = { at: Date.now(), archived: 0, deleted: 0, reason };
      this.persistArchive();
      if (options.force === true) this.publish();
      return { archived: 0, deleted: 0 };
    }
    this.archiveRunning = true;
    this.publish();
    let failure = '';
    try {
      if (archiveIds.length > 0) await this.archiveSessions(archiveIds, { quiet: true, keepPins: true });
      if (deleteIds.length > 0) await this.deleteArchivedSessions(deleteIds, { quiet: true });
    } catch (error) {
      failure = error instanceof Error ? error.message : String(error);
      this.error = '自动归档失败：' + failure;
    } finally {
      this.archiveRunning = false;
      const archived = archiveIds.filter(id => this.workspaceArchived.has(id)).length;
      const deleted = deleteIds.filter(id => !this.workspaceArchived.has(id)).length;
      this.archiveState.lastRun = { at: Date.now(), archived, deleted, reason, error: failure };
      this.persistArchive();
      this.publish();
    }
    return { archived: archiveIds.length, deleted: deleteIds.length, error: failure };
  }

  /** A quiet beat: only while visible, at most once per 30 minutes. */
  tickAutoArchive() {
    if (this.disposed || this.prefs.autoArchive !== true) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    const last = Number(this.archiveState.lastRun?.at) || 0;
    if (last > 0 && Date.now() - last < 30 * 60 * 1000) return;
    void this.runAutoArchive({ reason: 'timer' });
  }

  /* ---- private workspace git snapshots ----------------------------------- */

  /** Workspace target for the host routes: registered id first, then session id. */
  gitTarget(sessionId) {
    const id = typeof sessionId === 'string' ? sessionId : '';
    const registered = this.workspaceBySession?.get?.(id);
    const workspaceId = registered !== undefined && typeof registered.id === 'string' && registered.id !== '' && !registered.id.startsWith('cwd:')
      ? registered.id
      : '';
    return {
      key: workspaceId !== '' ? workspaceId : 'session:' + id,
      workspaceId,
      sessionId: id,
    };
  }

  async gitRequest(action, sessionId, fields = {}) {
    if (typeof globalThis.fetch !== 'function') throw new Error('当前环境没有可用的网络接口');
    const target = this.gitTarget(sessionId);
    const identity = target.workspaceId !== '' ? { workspaceId: target.workspaceId } : { sessionId: target.sessionId };
    if (target.sessionId === '' && target.workspaceId === '') throw new Error('还没有选中的会话');
    const response = await globalThis.fetch('/api/session-manager.git', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action, ...identity, ...(isRecord(fields) ? fields : {}) }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload && typeof payload.error === 'string' ? payload.error : 'Git 快照操作失败（HTTP ' + response.status + '）');
    return { target, payload };
  }

  async loadGitStatus(sessionId, options = {}) {
    if (this.disposed || typeof sessionId !== 'string' || sessionId === '') return null;
    const target = this.gitTarget(sessionId);
    const existing = this.gitWorkspaces.get(target.key);
    if (existing?.status === 'ready' && options.force !== true) return existing;
    if (existing?.status === 'loading' && existing.job !== undefined) return existing;
    const loading = { status: 'loading', job: true };
    this.gitWorkspaces.set(target.key, loading);
    this.publishSoon();
    try {
      const { payload } = await this.gitRequest('status', sessionId);
      if (this.disposed) return null;
      const next = { status: 'ready', ...payload, at: Date.now() };
      this.gitWorkspaces.set(target.key, next);
      this.publishSoon();
      return next;
    } catch (error) {
      if (this.disposed) return null;
      const failed = { status: 'error', error: error instanceof Error ? error.message : String(error), enabled: false, at: Date.now() };
      this.gitWorkspaces.set(target.key, failed);
      this.publishSoon();
      return failed;
    }
  }

  async loadGitTree(sessionId, options = {}) {
    if (this.disposed || typeof sessionId !== 'string' || sessionId === '') return null;
    const target = this.gitTarget(sessionId);
    const existing = this.gitHistory.get(target.key);
    if (existing?.status === 'ready' && options.force !== true) return existing;
    if (existing?.status === 'loading' && existing.job !== undefined) return existing;
    this.gitHistory.set(target.key, { status: 'loading', job: true, ...(existing?.status === 'ready' ? { commits: existing.commits, total: existing.total } : {}) });
    this.publishSoon();
    try {
      const { payload } = await this.gitRequest('tree', sessionId, { limit: 200 });
      if (this.disposed) return null;
      const next = { status: 'ready', ...payload, at: Date.now() };
      this.gitHistory.set(target.key, next);
      this.publishSoon();
      return next;
    } catch (error) {
      if (this.disposed) return null;
      const failed = { status: 'error', error: error instanceof Error ? error.message : String(error), commits: [], at: Date.now() };
      this.gitHistory.set(target.key, failed);
      this.publishSoon();
      return failed;
    }
  }

  async setGitEnabled(sessionId, enabled) {
    const target = this.gitTarget(sessionId);
    this.gitNotice = { key: target.key, kind: 'busy', text: enabled ? '正在创建隔离快照仓库并记录基线…' : '正在停用文件快照…' };
    this.publish();
    try {
      const { payload } = await this.gitRequest(enabled === true ? 'enable' : 'disable', sessionId);
      if (this.disposed) return null;
      this.gitWorkspaces.set(target.key, { status: 'ready', ...payload, at: Date.now() });
      this.gitHistory.delete(target.key);
      this.gitDetails.delete(target.key + ':');
      this.gitNotice = {
        key: target.key, kind: 'done',
        text: enabled === true ? '已启用：基线已记录，之后每轮有文件改动会提交一次' : '已停用：不会再有新的自动快照，历史仍保留在私有仓库中',
      };
      this.publish();
      if (enabled === true) void this.loadGitTree(sessionId, { force: true });
      return payload;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.gitNotice = { key: target.key, kind: 'error', text: message };
      this.publish();
      return null;
    }
  }

  async loadGitDetails(sessionId, oid) {
    const target = this.gitTarget(sessionId);
    const key = target.key + ':' + String(oid || '');
    const existing = this.gitDetails.get(key);
    if (existing?.status === 'ready' || existing?.status === 'loading') return existing;
    this.gitDetails.set(key, { status: 'loading', oid });
    this.publishSoon();
    try {
      const { payload } = await this.gitRequest('commit', sessionId, { commit: oid });
      if (this.disposed) return null;
      const next = { status: 'ready', ...payload, at: Date.now() };
      this.gitDetails.set(key, next);
      this.publishSoon();
      return next;
    } catch (error) {
      if (this.disposed) return null;
      const failed = { status: 'error', error: error instanceof Error ? error.message : String(error), oid };
      this.gitDetails.set(key, failed);
      this.publishSoon();
      return failed;
    }
  }

  async restoreGitCommit(sessionId, oid) {
    if (this.gitRestoring !== null) return null;
    const target = this.gitTarget(sessionId);
    this.gitRestoring = { key: target.key, commit: oid };
    this.gitNotice = { key: target.key, kind: 'busy', text: '正在备份当前状态并恢复文件…' };
    this.publish();
    try {
      const { payload } = await this.gitRequest('restore', sessionId, { commit: oid });
      if (this.disposed) return null;
      this.gitNotice = { key: target.key, kind: 'done', text: payload.message || '工作区文件已恢复' };
      this.gitHistory.delete(target.key);
      this.gitDetails.clear();
      this.gitRestoring = null;
      this.publish();
      await Promise.all([this.loadGitStatus(sessionId, { force: true }), this.loadGitTree(sessionId, { force: true })]);
      return payload;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.gitRestoring = null;
      this.gitNotice = { key: target.key, kind: 'error', text: message };
      this.publish();
      return null;
    }
  }

  clearGitNotice() {
    if (this.gitNotice === null) return;
    this.gitNotice = null;
    this.publish();
  }

  persistActivity() {
    this.activityLastPersist = Date.now();
    this.activityDirty = false;
    const cutoff = Date.now() - 400 * 24 * 60 * 60 * 1000;
    const days = {};
    for (const [key, bucket] of Object.entries(this.activity.days)) {
      const time = new Date(key + 'T00:00:00').getTime();
      if (!Number.isFinite(time) || time < cutoff) continue;
      if (!isRecord(bucket) || !isRecord(bucket.sessions)) continue;
      days[key] = bucket;
    }
    this.activity.days = days;
    const turnEntries = Object.entries(this.activity.turns);
    if (turnEntries.length > 6000) {
      this.activity.turns = Object.fromEntries(turnEntries.slice(-6000));
    }
    writeStoredJson(globalThis.localStorage, STORAGE_KEYS.activity, this.activity);
  }

  recordActivity(entries) {
    if (!Array.isArray(entries) || entries.length === 0) return;
    const now = Date.now();
    const touchedDays = new Set();
    const seen = this.activityTurnsSeen;
    let changed = false;
    let completed = false;
    for (const entry of entries) {
      if (!entry || typeof entry.id !== 'string' || !Array.isArray(entry.turns)) continue;
      if (seen !== undefined && seen.get(entry.id) === entry.turns) continue;
      if (seen !== undefined) seen.set(entry.id, entry.turns);
      for (const turn of entry.turns) {
        const startedAt = Number(turn && turn.startedAt) || 0;
        if (startedAt <= 0) continue;
        const index = Number(turn.index) || 0;
      const key = entry.id + ':' + index + ':' + startedAt;
      const previous = this.activity.turns[key];
      if (previous !== undefined && turnActivityUnchanged(turn, previous)) continue;
      const tokens = Math.max(0, Number(turn.tokens) || 0);
        const durationMs = Math.max(0, Number(turn.durationMs) || 0);
        const ended = Number(turn.endedAt) > 0;
        const state = previous || {
          day: localDayKey(startedAt), sessionId: entry.id, title: entry.title || entry.id,
          startedAt, tokens: 0, durationMs: 0, calls: 0, models: {}, modelTokens: {}, ended: false,
        };
        if (!isRecord(state.models)) state.models = {};
        if (!isRecord(state.modelTokens)) state.modelTokens = {};
        const modelCalls = normalizeModelCalls(turn.models);
        const declaredCalls = Math.max(0, Number(turn.calls) || 0);
        if (declaredCalls > sumModelCalls(modelCalls)) {
          modelCalls['未标注模型'] = (Number(modelCalls['未标注模型']) || 0) + declaredCalls - sumModelCalls(modelCalls);
        }
        const modelDelta = {};
        let modelDeltaCalls = 0;
        for (const [model, count] of Object.entries(modelCalls)) {
          const previousCount = Math.max(0, Number(state.models[model]) || 0);
          if (count > previousCount) {
            modelDelta[model] = count - previousCount;
            modelDeltaCalls += count - previousCount;
          }
          state.models[model] = Math.max(previousCount, count);
        }
        const previousCalls = Math.max(0, Number(state.calls) || 0);
        const totalCalls = Math.max(previousCalls, declaredCalls, sumModelCalls(modelCalls));
        const callsDelta = Math.max(0, totalCalls - previousCalls);
        if (callsDelta > modelDeltaCalls) {
          const missing = callsDelta - modelDeltaCalls;
          modelDelta['未标注模型'] = (Number(modelDelta['未标注模型']) || 0) + missing;
        }
        state.calls = totalCalls;
        const modelTokens = normalizeModelTokens(turn.modelTokens);
        const modelTokenDelta = {};
        let modelTokenDeltaTotal = 0;
        for (const [model, count] of Object.entries(modelTokens)) {
          const previousCount = Math.max(0, Number(state.modelTokens[model]) || 0);
          if (count > previousCount) {
            modelTokenDelta[model] = count - previousCount;
            modelTokenDeltaTotal += count - previousCount;
          }
          state.modelTokens[model] = Math.max(previousCount, count);
        }
        const deltaTokens = Math.max(0, tokens - (Number(state.tokens) || 0));
        const deltaDuration = Math.max(0, durationMs - (Number(state.durationMs) || 0));
        const firstSeen = previous === undefined;
        if (!firstSeen && deltaTokens === 0 && deltaDuration === 0 && callsDelta === 0 && modelTokenDeltaTotal === 0 && Object.keys(modelDelta).length === 0 && state.ended === ended) continue;
        state.startedAt = startedAt;
        state.tokens = Math.max(Number(state.tokens) || 0, tokens);
        state.durationMs = Math.max(Number(state.durationMs) || 0, durationMs);
        state.ended = state.ended === true || ended;
        state.title = entry.title || state.title || entry.id;
        this.activity.turns[key] = state;

        const hour = localHourKey(startedAt);
        const bucket = ensureActivityDay(this.activity, state.day);
        const hourBucket = ensureActivityHour(bucket, hour);
        const session = ensureActivitySession(bucket, entry.id, state.title);
        const hourSession = ensureActivitySession(hourBucket, entry.id, state.title);
        const sessionHour = ensureActivityCounter(session.hours[hour]);
        session.hours[hour] = sessionHour;
        const delta = {
          tokens: deltaTokens,
          durationMs: deltaDuration,
          turns: firstSeen ? 1 : 0,
          calls: callsDelta,
          models: modelDelta,
          modelTokens: modelTokenDelta,
        };
        addActivityCounter(bucket, delta);
        addActivityCounter(session, delta);
        addActivityCounter(hourBucket, delta);
        addActivityCounter(hourSession, delta);
        addActivityCounter(sessionHour, delta);
        // A run that crosses midnight keeps its counters on the start day
        // (aggregation spreads them by time) but needs a day record holding the
        // session's span on every day it actually covered.
        for (const day of activityDaysBetween(startedAt, startedAt + state.durationMs)) {
          const covered = ensureActivityDay(this.activity, day);
          ensureActivitySession(covered, entry.id, state.title);
          touchedDays.add(day);
        }
        touchedDays.add(state.day);
        changed = true;
        if (ended) completed = true;
      }
    }
    if (!changed) return;
    this.rebuildActivitySpans(touchedDays);
    this.activityDirty = true;
    if (completed || now - this.activityLastPersist >= 15000) this.persistActivity();
  }

  /**
   * Re-derive the wall-clock spans of changed days from the turn ledger. Turns
   * of one session never overlap, so merging them answers "how long was
   * something actually running": two sessions 13:00–15:00 and 14:00–16:00
   * cover three hours, not four.
   */
  rebuildActivitySpans(days) {
    const wanted = new Set();
    for (const day of days || []) if (typeof day === 'string' && day !== '') wanted.add(day);
    if (wanted.size === 0) return;
    const byDay = new Map();
    for (const day of wanted) byDay.set(day, { bounds: activityDayBounds(day), sessions: new Map() });
    for (const state of Object.values(this.activity.turns)) {
      if (!isRecord(state)) continue;
      const start = Math.max(0, Number(state.startedAt) || 0);
      const length = Math.max(0, Number(state.durationMs) || 0);
      if (start <= 0 || length <= 0) continue;
      const id = String(state.sessionId || '');
      if (id === '') continue;
      const end = start + length;
      // One turn can run across several local days; every day it touched gets
      // only the part of the span that actually fell inside that day.
      for (const [day, slot] of byDay) {
        const from = Math.max(start, slot.bounds.start);
        const to = Math.min(end, slot.bounds.end);
        if (to <= from) continue;
        const list = slot.sessions.get(id) || [];
        list.push([from, to]);
        slot.sessions.set(id, list);
      }
    }
    for (const [day, slot] of byDay) {
      const bucket = this.activity.days[day];
      if (!isRecord(bucket)) continue;
      const all = [];
      for (const list of slot.sessions.values()) for (const span of list) all.push(span);
      bucket.spans = mergeSpans(all, slot.bounds.start, slot.bounds.end);
      if (!isRecord(bucket.sessions)) continue;
      for (const [id, session] of Object.entries(bucket.sessions)) {
        if (!isRecord(session)) continue;
        const list = slot.sessions.get(id) || [];
        session.spans = list.length === 0 ? [] : mergeSpans(list, slot.bounds.start, slot.bounds.end);
      }
    }
  }

  /**
   * Ledgers written before spans were split per day kept a cross-midnight
   * turn's whole run on its start day. Re-derive those day records from the
   * turn ledger once at load so the days after midnight show their real time.
   */
  repairActivitySpans() {
    const days = new Set();
    for (const state of Object.values(this.activity.turns)) {
      if (!isRecord(state)) continue;
      const id = String(state.sessionId || '');
      if (id === '') continue;
      const start = Math.max(0, Number(state.startedAt) || 0);
      const length = Math.max(0, Number(state.durationMs) || 0);
      if (start <= 0 || length <= 0) continue;
      for (const day of activityDaysBetween(start, start + length)) {
        const bucket = ensureActivityDay(this.activity, day);
        ensureActivitySession(bucket, id, state.title);
        days.add(day);
      }
    }
    if (days.size === 0) return false;
    this.rebuildActivitySpans(days);
    this.activityDirty = true;
    return true;
  }

  removeActivityFor(ids) {
    const removed = new Set(Array.isArray(ids) ? ids : []);
    if (removed.size === 0) return;
    if (this.activityTurnsSeen !== undefined) {
      for (const id of removed) this.activityTurnsSeen.delete(id);
    }
    const affectedDays = new Set();
    for (const [key, bucket] of Object.entries(this.activity.days)) {
      if (!isRecord(bucket) || !isRecord(bucket.sessions)) continue;
      if (!isRecord(bucket.hours)) bucket.hours = {};
      for (const id of removed) {
        const session = bucket.sessions[id];
        if (!isRecord(session)) continue;
        affectedDays.add(key);
        subtractActivityCounter(bucket, session);
        for (const [hourKey, hourData] of Object.entries(isRecord(session.hours) ? session.hours : {})) {
          const hour = bucket.hours[hourKey];
          if (!isRecord(hour)) continue;
          subtractActivityCounter(hour, hourData);
          if (isRecord(hour.sessions)) delete hour.sessions[id];
          if (hour.tokens === 0 && hour.durationMs === 0 && hour.turns === 0 && hour.calls === 0 && Object.keys(hour.modelTokens || {}).length === 0 && Object.keys(hour.sessions || {}).length === 0) delete bucket.hours[hourKey];
        }
        delete bucket.sessions[id];
      }
      if (bucket.tokens === 0 && bucket.durationMs === 0 && bucket.turns === 0 && bucket.calls === 0 && Object.keys(bucket.modelTokens || {}).length === 0 && Object.keys(bucket.sessions).length === 0) delete this.activity.days[key];
    }
    for (const [key, state] of Object.entries(this.activity.turns)) {
      if (removed.has(state.sessionId)) delete this.activity.turns[key];
    }
    this.rebuildActivitySpans(affectedDays);
    this.persistActivity();
  }

  queueHistory(id) {
    if (this.disposed || typeof id !== 'string' || id === '') return;
    if (this.historyLoaded.has(id) || this.historyLoading.has(id) || this.historyQueue.includes(id)) return;
    this.historyQueue.push(id);
    this.pumpHistory();
  }

  pumpHistory() {
    if (this.disposed) return;
    while (this.historyActive < 3 && this.historyQueue.length > 0) {
      const id = this.historyQueue.shift();
      if (this.historyLoaded.has(id) || this.historyLoading.has(id)) continue;
      this.historyActive += 1;
      Promise.resolve(this.loadHistory(id)).finally(() => {
        this.historyActive -= 1;
        this.pumpHistory();
      });
    }
  }

  async loadHistory(id) {
    if (this.disposed || this.historyLoaded.has(id)) return;
    const row = this.rows.get(id);
    if (row === undefined) return;
    const telemetry = this.ensureTelemetry(row);
    const job = (async () => {
      let loaded = false;
      try {
        const result = await this.remote.session.events({
          address: this.addressFor(id),
          maxMessages: 180,
        }, this.lifetime.signal);
        if (result?.ok) {
          reduceEvents(telemetry, result.value?.records || []);
          this.lastSyncAt = Date.now();
          loaded = true;
        }
      } catch (error) {
        if (!this.lifetime.signal.aborted) telemetry.error = telemetry.error || (error instanceof Error ? error.message : String(error));
      } finally {
        this.historyLoading.delete(id);
        // Only a successful read is final: a background prefetch that failed
        // must not leave the pane drawer thinking its history is already there.
        if (loaded) this.historyLoaded.add(id);
        this.publishSoon();
      }
    })();
    this.historyLoading.set(id, job);
    return job;
  }

  ensureActivityHistory() {
    const now = Date.now();
    if (now - this.activityScanAt < 60000) return;
    this.activityScanAt = now;
    const rows = [...this.rows.values()]
      .filter(row => row.blank !== true)
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
      .slice(0, 80);
    for (const row of rows) {
      if (this.watches.has(row.id)) continue;
      if (!this.historyLoaded.has(row.id)) this.queueHistory(row.id);
    }
  }

  async deleteArchivedSessions(ids, options = {}) {
    const unique = [...new Set((Array.isArray(ids) ? ids : []).filter(id => typeof id === 'string' && id !== ''))];
    if (unique.length === 0) return false;
    const archived = new Set(this.workspaceArchived);
    const targets = unique.filter(id => archived.has(id));
    if (targets.length === 0) {
      this.ui.bulk = { status: 'error', action: 'delete', message: '', error: '只能删除已归档的会话。', ids: unique };
      this.publish();
      return false;
    }
    if (typeof globalThis.fetch !== 'function') {
      this.ui.bulk = { status: 'error', action: 'delete', message: '', error: '当前环境没有可用的网络接口。', ids: targets };
      this.publish();
      return false;
    }
    const quiet = options.quiet === true;
    if (!quiet) {
      this.ui.bulk = { status: 'busy', action: 'delete', message: '正在永久删除 ' + targets.length + ' 个归档会话…', error: '', ids: targets };
      this.publishSoon();
    }
    try {
      const { deleted, failed } = await this.requestDelete(targets);
      for (const id of deleted) {
        this.workspaceArchived.delete(id);
        this.pins.delete(id);
        this.pinOrder = this.pinOrder.filter(item => item !== id);
        this.split.ids = this.split.ids.filter(item => item !== id);
        if (this.split.focusId === id) this.split.focusId = this.split.ids[0] || '';
        if (this.split.solo === id) this.split.solo = '';
        if (this.split.ids.length === 0) { this.split.open = false; this.split.view = false; }
        delete this.archiveState.archivedAt[id];
        this.protected.delete(id);
        delete this.unread[id];
        this.stopWatch(id);
        this.telemetry.delete(id);
        this.metaAt.delete(id);
        this.metaInFlight.delete(id);
        this.retireTreeRead(id);
        if (this.ui.selectedId === id) this.ui.selectedId = null;
      }
      this.persistPins();
      this.persistSplit();
      this.persistArchive();
      this.persistUnread();
      this.removeActivityFor(deleted);
      this.syncWorkspaces();
      await Promise.resolve(this.sessions.refresh?.()).catch(() => {});
      const failureText = failed.length > 0 ? failed.map(item => item && item.error ? item.error : '未知错误').slice(0, 2).join('；') : '';
      if (!quiet) {
        this.ui.bulk = {
          status: failed.length === 0 ? 'done' : deleted.length > 0 ? 'partial' : 'error',
          action: 'delete',
          message: deleted.length > 0 ? '已永久删除 ' + deleted.length + ' 个归档会话' + (failed.length > 0 ? '，' + failed.length + ' 个失败' : '') : '',
          error: failureText,
          ids: deleted,
        };
        this.publish();
      }
      return failed.length === 0 && deleted.length === targets.length;
    } catch (error) {
      if (!quiet) {
        this.ui.bulk = {
          status: 'error', action: 'delete', message: '', ids: targets,
          error: error instanceof Error ? error.message : String(error),
        };
        this.publish();
      }
      return false;
    }
  }

  clearBulk() {
    this.ui.bulk = { status: 'idle', action: null, message: '', error: '', ids: [] };
    this.publish();
  }

  /** The user-chosen safety window in milliseconds, clamped to the supported range. */
  stallAfterMs() {
    return normalizeStallMinutes(this.prefs.stallMinutes) * 60000;
  }

  setPref(key, value) {
    if (!Object.hasOwn(DEFAULT_PREFS, key)) return;
    if (key === 'defaultRange' && !['today', '7d', '30d', 'all'].includes(String(value))) return;
    if (key === 'stallMinutes') value = normalizeStallMinutes(value);
    if (key === 'activityRange') value = normalizeActivityRange(value);
    if (key === 'activityScope') value = normalizeActivityScope(value);
    if (key === 'archiveAfterDays') {
      value = normalizeArchivePolicy({ archiveAfterDays: value, enabled: true, protectPinned: true }).archiveAfterDays;
    }
    if (key === 'archiveDeleteDays') {
      // The preference is named archiveDeleteDays; the policy key is
      // deleteAfterDays. Mapping them explicitly keeps the retention input honest.
      value = normalizeArchivePolicy({ deleteAfterDays: value, enabled: true, protectPinned: true }).deleteAfterDays;
    }
    if (key === 'dockWidth') value = Math.max(300, Math.min(520, Math.round(Number(value) || 352)));
    if (key === 'splitColumns') {
      const columns = Number(value);
      value = Number.isInteger(columns) && columns >= 1 && columns <= SPLIT_MAX ? columns : 0;
    }
    if (key === 'defaultSplitPanes') {
      const panes = Math.round(Number(value));
      if (!Number.isFinite(panes)) return;
      value = Math.max(1, Math.min(SPLIT_MAX, panes));
    }
    if (key === 'defaultSplitPreset') {
      const id = typeof value === 'string' ? value : '';
      if (!this.splitPresetList().some(preset => preset.id === id)) return;
      value = id;
    }
    if (key === 'tabMode') value = value === 'active' ? 'active' : 'pinned';
    if (key === 'tabBar' || key === 'dockOpen' || key === 'autoArchive' || key === 'protectPinned'
      || key === 'pinnedFab' || key === 'treeSubagents') value = value === true;
    this.prefs = { ...this.prefs, [key]: value };
    if (key === 'defaultRange') {
      const range = String(value);
      this.ui.filters = { ...this.ui.filters, range };
      this.ui.usageRange = range;
      this.ui.workspaceRange = range;
    }
    this.persistPrefs();
    this.publish();
  }

  togglePrefs() {
    this.ui.prefsOpen = !this.ui.prefsOpen;
    this.publish();
  }

  async refresh() {
    try {
      await this.sessions.refresh();
      this.error = null;
    } catch (error) {
      this.error = '刷新失败：' + (error instanceof Error ? error.message : String(error));
    }
    for (const id of [...this.watches.keys()]) this.queueMeta(id);
    this.ensureRecentMetadata();
    this.publish();
  }

  /** Keep the two most recently opened host generations warm for a short round trip.
   *  Two, not three: every warm generation holds a retained host session, so the
   *  third slot cost memory without being reachable within a switch. */
  warmSession(id) {
    if (this.disposed || !id || typeof this.sessions.retain !== 'function') return;
    const previous = this.warmSessions.get(id);
    if (previous) { clearTimeout(previous.timer); this.warmSessions.delete(id); }
    let reference = previous?.reference;
    if (!reference) {
      try { reference = this.sessions.retain(id, { source: 'controllerOperation' }); }
      catch { return; }
      Promise.resolve(reference.ready).catch(() => {
        const warm = this.warmSessions.get(id);
        if (warm?.reference === reference) { clearTimeout(warm.timer); this.warmSessions.delete(id); reference.release(); }
      });
    }
    const timer = setTimeout(() => {
      if (this.warmSessions.get(id)?.reference !== reference) return;
      this.warmSessions.delete(id);
      reference.release();
    }, 45000);
    this.warmSessions.set(id, { reference, timer });
    while (this.warmSessions.size > 2) {
      const key = this.warmSessions.keys().next().value;
      const warm = this.warmSessions.get(key);
      clearTimeout(warm.timer);
      warm.reference.release();
      this.warmSessions.delete(key);
    }
  }

  openSession(id) {
    // Cheap state first: no floating surface may survive the switch.
    this.ui.open = false;
    this.ui.paletteOpen = false;
    this.ui.palettePaneId = '';
    this.ui.paletteCreate = { status: 'idle', workspace: '', error: '' };
    this.ui.treePopup = { open: false, sessionId: '' };
    this.split.view = false;
    if (this.split.open && this.split.ids.includes(id)) this.split.focusId = id;
    this.markRead(id);
    // Hand the switch to the host *before* redrawing our board. Rendering the
    // whole snapshot first only postpones the route change the click asked for;
    // one coalesced publish afterwards is enough for every surface.
    try {
      this.ctx.uiWorkspace.openSession(id);
    } catch (error) {
      this.error = error instanceof Error ? error.message : String(error);
    }
    this.warmSession(id);
    this.publishSoon();
  }

  /** Open the source conversation, load its exact prefix, then reveal the turn. */
  async jumpToRound(sessionId, turnIndex, firstSeq) {
    const turn = Math.floor(Number(turnIndex));
    if (!sessionId || !(turn > 0)) return false;
    const request = Symbol('turn-jump');
    this.turnJump = request;
    this.openSession(sessionId);
    this.setTreeNotice('busy', '正在定位第 ' + turn + ' 轮…');
    let reference;
    try {
      reference = this.sessions.retain(sessionId, { source: 'controllerOperation' });
      const binding = await reference.ready;
      if (Number(firstSeq) > 0) await binding.session.loadThrough(Number(firstSeq));
      if (this.turnJump !== request || this.disposed) return false;
      const mainRoot = () => {
        const marker = Array.from(document.querySelectorAll('[data-dsr-session-header]')).find(element =>
          element.getAttribute('data-dsr-session-header') === sessionId && !element.closest('[data-dsr-pane]')
          && element.getClientRects().length > 0 && !element.closest('[data-slot="sidebar.right.pane.tab"]'));
        return marker?.closest('[data-slot="main.conversation"]');
      };
      const selectChat = () => {
        const root = mainRoot();
        const tab = root && Array.from(root.querySelectorAll('[role="tab"]')).find(element => /^(对话|Chat)$/.test(element.textContent.trim()));
        if (tab && tab.getAttribute('aria-selected') !== 'true') tab.click();
      };
      selectChat();
      const find = () => {
        selectChat();
        return Array.from(mainRoot()?.querySelectorAll('[data-chat-turn="' + turn + '"]') || []).find(element => element.getClientRects().length > 0);
      };
      const found = await new Promise(resolve => {
        let observer;
        let timer;
        const finish = element => { observer?.disconnect(); clearTimeout(timer); resolve(element); };
        const check = () => {
          if (this.disposed || this.turnJump !== request || this.currentMainId() !== sessionId) { finish(null); return; }
          const element = find();
          if (element) finish(element);
        };
        observer = new MutationObserver(check);
        observer.observe(document.body, { childList: true, subtree: true });
        timer = setTimeout(() => finish(null), 4000);
        check();
      });
      if (!found) throw new Error('未找到这一轮的对话位置，请切到「对话」视图后重试');
      found.scrollIntoView({ block: 'start', behavior: 'instant' });
      found.setAttribute('tabindex', '-1');
      found.focus({ preventScroll: true });
      this.setTreeNotice('done', '已定位到第 ' + turn + ' 轮');
      return true;
    } catch (error) {
      if (this.turnJump === request) this.setTreeNotice('error', error instanceof Error ? error.message : String(error));
      return false;
    } finally { reference?.release(); }
  }

  startSession() {
    this.ui.open = false;
    this.publish();
    try { this.ctx.uiWorkspace.startSession?.(); } catch { /* the current host may not expose creation */ }
  }

  openOverview() {
    this.ui.open = false;
    this.ui.treePopup = { open: false, sessionId: '' };
    this.split.view = false;
    this.publish();
    try { this.ctx.layout.selectPanel('session-manager'); } catch (error) {
      this.error = error instanceof Error ? error.message : String(error);
      this.publish();
    }
  }

  /** Whether the host exposes the fork primitive at all. */
  canFork() {
    return this.sessions !== undefined && this.sessions !== null && typeof this.sessions.fork === 'function';
  }

  /**
   * Fork the session at the end of one round. The host slices the log at that
   * exact event seq, closes the inherited tail with synthetic closers, names the
   * child after the source and returns its id; the new branch is then selected
   * here so the panel shows where it landed.
   */
  async forkFromTurn(sessionId, atSeq, turnIndex) {
    const seq = Number(atSeq) || 0;
    const id = String(sessionId || '');
    if (id === '' || !this.canFork()) {
      this.ui.fork = { status: 'error', sessionId: id, atSeq: seq, childId: '', error: '当前宿主没有提供分叉能力' };
      this.publish();
      return null;
    }
    if (!(seq > 0)) {
      this.ui.fork = { status: 'error', sessionId: id, atSeq: 0, childId: '', error: '这一轮还没有可用的日志位置，等它结束后再分叉' };
      this.publish();
      return null;
    }
    if (this.forkBusy === true) return null;
    this.forkBusy = true;
    this.ui.fork = { status: 'running', sessionId: id, atSeq: seq, childId: '', error: '', turn: Number(turnIndex) || 0 };
    this.publish();
    try {
      const childId = await this.sessions.fork({ sessionId: id, atSeq: seq, increaseTitle: true });
      const child = String(childId || '');
      if (child === '') throw new Error('宿主没有返回分叉会话');
      // DSH records no source for an ordinary fork, so the round it was cut from
      // only survives if it is kept here; that is what the tree hangs it on.
      this.noteBranch(child, id, seq, Number(turnIndex) || 0);
      this.ui.fork = { status: 'done', sessionId: id, atSeq: seq, childId: child, error: '', turn: Number(turnIndex) || 0 };
      // Stay on the source session: the new branch shows up in its tree, and the
      // notice offers the jump, so the reader keeps the context they forked from.
      this.publish();
      return child;
    } catch (error) {
      const raw = error instanceof Error ? error.message : String(error);
      const unavailable = error instanceof Error && error.name === 'SessionForkError' && error.rpcError && error.rpcError.code === 'session/fork-unavailable';
      this.ui.fork = {
        status: 'error',
        sessionId: id,
        atSeq: seq,
        childId: '',
        error: unavailable ? '这一轮还不能分叉（宿主没有可继承的对话前缀）' : '分叉失败：' + raw,
        turn: Number(turnIndex) || 0,
      };
      return null;
    } finally {
      this.forkBusy = false;
      this.publish();
    }
  }

  // ---- conversation tree -------------------------------------------------
  // One right-Sidebar surface per session: every round of the session on
  // screen, the branch each fork was cut from, and the actions that create or
  // remove a branch. Forks are cut with the same host primitive the radar's own
  // round action uses; what is added here is the tree that makes them visible
  // and navigable from inside the conversation itself.

  /** The on-screen session the tree should speak for. */
  treeFocusedSession() {
    const sidebar = this.treeSidebar();
    const mounted = sidebar && sidebar.mounted !== undefined ? sidebar.mounted.getSnapshot?.() : undefined;
    if (typeof mounted === 'string' && mounted !== '') return mounted;
    const main = this.currentMainId();
    return typeof main === 'string' ? main : '';
  }

  treeSidebar() {
    return typeof this.ctx.get === 'function' ? this.ctx.get('sidebarRight') : undefined;
  }

  /** The tree tab open in one session, if any. */
  treeTab(sessionId) {
    const sidebar = this.treeSidebar();
    if (sidebar === undefined || typeof sidebar.tabsIn !== 'function') return undefined;
    let tabs = [];
    try { tabs = sidebar.tabsIn(sessionId) || []; } catch { tabs = []; }
    return tabs.find(tab => tab !== undefined && tab !== null && tab.kind === TREE_TAB_KIND);
  }

  /**
   * Follow a branch: switch the app to that session and put the tree in front
   * there too, so walking the tree does not keep costing a second click. The
   * new session's tab layout is adopted once it is on screen, so the open is
   * retried briefly instead of racing that adoption.
   */
  openTreeIn(sessionId, options = {}) {
    const target = typeof sessionId === 'string' ? sessionId : '';
    if (target === '') return false;
    const sidebar = this.treeSidebar();
    // From a split pane the tree opens beside the board; switching the main
    // column to the conversation there would collapse the very panes the user
    // is monitoring, so only a plain entry may navigate.
    if (options.keepView === true) this.markRead(target);
    else this.openSession(target);
    if (sidebar === undefined) return false;
    const navigation = ++this.treeNavigation;
    let tries = 0;
    const attempt = () => {
      if (this.disposed || navigation !== this.treeNavigation || tries >= 8) return;
      tries += 1;
      try {
        const tab = this.treeTab(target);
        if (tab !== undefined) {
          sidebar.focus(tab.id);
          if (typeof sidebar.isExpanded === 'function' && sidebar.isExpanded() !== true) sidebar.toggleExpanded();
          return;
        }
        if (this.treeFocusedSession() === target) sidebar.openTabIn(target, TREE_TAB_KIND);
      } catch { /* adoption may still be in flight */ }
      setTimeout(attempt, 40 + tries * 20);
    };
    attempt();
    return true;
  }

  /**
   * The session a floating tree should speak for: the focused split pane when
   * the board is on screen, otherwise the session the reader is looking at.
   */
  treePopupTarget() {
    if (this.split.view === true && Array.isArray(this.split.ids) && this.split.ids.includes(this.split.focusId)) {
      return this.split.focusId;
    }
    const focused = this.treeFocusedSession();
    if (typeof focused === 'string' && focused !== '') return focused;
    const main = this.currentMainId();
    return typeof main === 'string' ? main : '';
  }

  /** Float the conversation tree for one session (default: the one on screen). */
  openTreePopup(sessionId) {
    const explicit = typeof sessionId === 'string' && sessionId !== '' ? sessionId : '';
    const target = explicit !== '' ? explicit : this.treePopupTarget();
    if (target === '') return false;
    if (this.ui.treePopup.open === true && this.ui.treePopup.sessionId === target) return false;
    // The tree and the quick-open field are both modal: opening one closes the
    // other so the reader never has two dialogs fighting over Esc.
    this.ui.paletteOpen = false;
    this.ui.palettePaneId = '';
    this.ui.paletteCreate = { status: 'idle', workspace: '', error: '' };
    this.ui.treePopup = { open: true, sessionId: target };
    this.publish();
    return true;
  }

  closeTreePopup() {
    if (this.ui.treePopup.open !== true) return false;
    this.ui.treePopup = { open: false, sessionId: '' };
    this.publish();
    return true;
  }

  /** Alt+Shift+T: open the tree popup, or close it when it is already up. */
  toggleTreePopup(sessionId) {
    if (this.ui.treePopup.open === true) {
      this.closeTreePopup();
      return false;
    }
    return this.openTreePopup(sessionId);
  }

  /** Open the Sidebar surface directly on this workspace's private Git tree. */
  openGitIn(sessionId, options = {}) {
    this.ui.tree.mode = 'git';
    this.publish();
    return this.openTreeIn(sessionId, options);
  }

  /** Remember which session and round a branch was cut from. */
  noteBranch(childId, parentId, atSeq, turnIndex, options = {}) {
    const child = typeof childId === 'string' ? childId : '';
    const parent = typeof parentId === 'string' ? parentId : '';
    if (child === '' || parent === '' || child === parent) return;
    const parentEntry = this.telemetry.get(parent);
    this.branches[child] = {
      parentId: parent,
      atSeq: Math.max(0, Number(atSeq) || 0),
      turnIndex: Math.max(0, Number(turnIndex) || 0),
      at: Date.now(),
      title: parentEntry !== undefined && typeof parentEntry.title === 'string' ? parentEntry.title.slice(0, 200) : '',
      ...(isRecord(options) && options.kind === 'rewind' ? { kind: 'rewind' } : {}),
    };
    this.persistBranches();
    this.publishSoon();
  }

  persistBranches() {
    writeStoredJson(globalThis.localStorage, STORAGE_KEYS.branches, this.branches);
  }

  /** Drop records whose sessions the catalog no longer lists, once they are stale. */
  pruneBranches() {
    const live = new Set(this.rows.keys());
    const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
    let changed = false;
    for (const [childId, record] of Object.entries(this.branches)) {
      if (live.has(childId)) continue;
      if (live.has(record.parentId)) continue;
      if ((Number(record.at) || 0) >= cutoff) continue;
      delete this.branches[childId];
      changed = true;
    }
    if (changed) this.persistBranches();
  }

  forgetBranches(ids) {
    let changed = false;
    for (const id of Array.isArray(ids) ? ids : []) {
      if (Object.hasOwn(this.branches, id)) { delete this.branches[id]; changed = true; }
    }
    if (changed) this.persistBranches();
  }

  /** Switch the session tree surface between conversation entries and git commits. */
  setTreeMode(mode) {
    const next = mode === 'git' ? 'git' : 'chat';
    if (this.ui.tree.mode === next) return;
    this.ui.tree.mode = next;
    this.publish();
  }

  persistTreeLabels() {
    writeStoredJson(globalThis.localStorage, STORAGE_KEYS.treeLabels, this.treeLabels);
  }

  /** Bookmark one pi-style tree entry; an empty label removes the bookmark. */
  setTreeLabel(id, label) {
    const key = typeof id === 'string' ? id : '';
    if (key === '') return false;
    const text = typeof label === 'string' ? label.trim().slice(0, 60) : '';
    if (text === '') delete this.treeLabels[key];
    else this.treeLabels = { ...this.treeLabels, [key]: text };
    this.persistTreeLabels();
    this.publish();
    return text !== '';
  }

  /** Rewind from a displayed prompt or final reply: keep the selected message
   *  in the new branch when it is an assistant reply, or cut just before the
   *  selected prompt. */
  rewindFromNode(sessionId, node) {
    if (!isRecord(node)) return null;
    const seq = Number(node.seq) || 0;
    const cutSeq = node.role === 'user' ? seq - 1 : seq;
    if (!(cutSeq >= 0)) return null;
    return this.rewindFromTurn(sessionId, cutSeq, Number(node.turn) || 0);
  }

  /**
   * Rewind by creating a child session at the cut, opening that child in DSH,
   * and archiving the branch it left. The child is an ordinary session, so it
   * lands in DSH's own left sidebar. The old branch stays readable through the
   * session manager and the tree, but is hidden from the sidebar until the
   * reader explicitly returns to it.
   */
  async rewindFromTurn(sessionId, atSeq, turnIndex) {
    const seq = Number(atSeq) || 0;
    const id = String(sessionId || '');
    const turn = Number(turnIndex) || 0;
    const fail = function (message, extra = {}) {
      this.ui.rewind = {
        status: 'error', sessionId: id, parentId: id, childId: '', atSeq: seq, turnIndex: turn, error: message, ...extra,
      };
      this.publish();
      return null;
    }.bind(this);
    if (id === '' || !this.canFork()) return fail('当前宿主没有提供分叉能力');
    if (!(seq > 0)) return fail('这一条还没有可用的日志位置，等这一轮结束后再回退');
    if (this.rewindBusy === true) return null;
    this.rewindBusy = true;
    this.ui.rewind = { status: 'running', sessionId: id, parentId: id, childId: '', atSeq: seq, turnIndex: turn, error: '' };
    this.publish();
    let child = '';
    try {
      const childId = await this.sessions.fork({ sessionId: id, atSeq: seq, increaseTitle: true });
      child = String(childId || '');
      if (child === '') throw new Error('宿主没有返回分叉会话');
      let archived = false;
      try {
        archived = await this.archiveSessions([id], { quiet: true, stopActivity: true, keepPins: true });
      } catch { archived = false; }
      if (!archived) {
        // The new child already exists. Keep it reachable and linked even
        // though the old branch could not be hidden, and say what failed.
        this.noteBranch(child, id, seq, turn);
        this.ui.rewind = {
          status: 'error', sessionId: id, parentId: id, childId: child, atSeq: seq, turnIndex: turn,
          error: '新分支已建立，但旧分支收起失败',
        };
        this.openSession(child);
        return null;
      }
      this.workspaceArchived.add(id);
      this.noteBranch(child, id, seq, turn, { kind: 'rewind' });
      this.ui.rewind = { status: 'done', sessionId: child, parentId: id, childId: child, atSeq: seq, turnIndex: turn, error: '' };
      this.publish();
      this.openSession(child);
      return child;
    } catch (error) {
      const raw = error instanceof Error ? error.message : String(error);
      const unavailable = error instanceof Error && error.name === 'SessionForkError' && error.rpcError && error.rpcError.code === 'session/fork-unavailable';
      this.ui.rewind = {
        status: 'error', sessionId: id, parentId: id, childId: child, atSeq: seq, turnIndex: turn,
        error: unavailable ? '这一条还不能回退（宿主没有可继承的对话前缀）' : '回退失败：' + raw,
      };
      return null;
    } finally {
      this.rewindBusy = false;
      this.publish();
    }
  }

  /**
   * Switch the visible main branch: restore `targetId` to DSH's sidebar and
   * open it, then archive the branch being left so only one branch stays in
   * the sidebar. `hideId` is optional when the reader is only coming back to
   * an already visible branch.
   */
  async returnToBranch(targetId, hideId = '') {
    const target = String(targetId || '');
    const hide = String(hideId || '');
    if (target === '' || this.rewindBusy === true) return false;
    if (typeof this.workspaces?.unarchiveSession !== 'function') {
      this.setTreeNotice('error', '当前 DSH 部署没有提供会话恢复接口。');
      return false;
    }
    const hideRow = hide !== '' && hide !== target ? this.rows.get(hide) : undefined;
    if (hideRow !== undefined && hideRow.running === true) {
      this.setTreeNotice('error', '当前分支还在运行，先停止再切回去');
      return false;
    }
    this.rewindBusy = true;
    this.treeNotice = null;
    this.publishSoon();
    try {
      const liveArchived = Array.isArray(this.workspaces?.list?.getSnapshot?.()?.archivedSessionIds)
        ? this.workspaces.list.getSnapshot().archivedSessionIds
        : [];
      if (this.workspaceArchived.has(target) || liveArchived.includes(target)) {
        await this.workspaces.unarchiveSession(target);
        this.workspaceArchived.delete(target);
        delete this.archiveState.archivedAt[target];
        this.persistArchive();
      }
      this.syncWorkspaces();
      if (hide !== '' && hide !== target) {
        const hidden = await this.archiveSessions([hide], { quiet: true, stopActivity: true, keepPins: true });
        if (!hidden) throw new Error('目标分支已恢复，但收起另一支失败');
      }
      await Promise.resolve(this.sessions.refresh?.()).catch(() => {});
      this.syncWorkspaces();
      this.treeNotice = null;
      this.openSession(target);
      return true;
    } catch (error) {
      this.syncWorkspaces();
      this.setTreeNotice('error', error instanceof Error ? error.message : String(error));
      return false;
    } finally {
      this.rewindBusy = false;
      this.publish();
    }
  }

  clearRewindNotice() {
    if (this.ui.rewind.status === 'running') return;
    this.ui.rewind = { status: 'idle', sessionId: '', parentId: '', childId: '', atSeq: 0, turnIndex: 0, error: '' };
    this.publish();
  }

  setTreeNotice(kind, text) {
    this.treeNotice = kind === null ? null : { kind, text: String(text || ''), at: Date.now() };
    this.publish();
  }

  clearTreeNotice() {
    if (this.treeNotice === null) return;
    this.treeNotice = null;
    this.publish();
  }

  // The wire may return a descending page or begin in the middle of a turn.
  // Only explicit, ordered turn numbers are safe to display before page two.
  previewRoundTail(row, records) {
    const events = records.map(record => record?.type === 'event' ? record.event : record);
    events.sort((a, b) => Number(a?.seq) - Number(b?.seq));
    const starts = [];
    let previousSeq = 0;
    let previousTurn = 0;
    for (let i = 0; i < events.length; i += 1) {
      const event = events[i];
      const seq = Number(event?.seq);
      if (!Number.isSafeInteger(seq) || seq <= previousSeq) return [];
      previousSeq = seq;
      if (event.type !== 'turn/start') continue;
      const turn = Number(event.data?.turn);
      if (!Number.isSafeInteger(turn) || turn <= previousTurn) return [];
      starts.push(i);
      previousTurn = turn;
    }
    if (starts.length === 0) return [];
    const tail = createTelemetry(row);
    reduceEvents(tail, events.slice(starts[Math.max(0, starts.length - 40)]));
    // firstSeq is a real navigation anchor; zero lastSeq disables fork/rewind.
    return buildTurnViews(tail).map(turn => ({ ...turn, preview: true, lastSeq: 0 }));
  }

  retireTreeRead(id) {
    this.treeRounds.delete(id);
    this.treeLoading.delete(id);
    this.treeRefreshing.delete(id);
    this.treeHydrating.delete(id);
    this.treeAccess.delete(id);
  }

  /** Rounds read for the tree, one entry per session, status included. */
  treeRoundsFor(id) {
    return this.treeRounds.get(id) || null;
  }

  /**
   * Make sure the tree has this session's rounds. A ready read is reused unless
   * `force` asks for a fresh one; concurrent asks share one read.
   */
  ensureRounds(id, options = {}) {
    if (this.disposed || typeof id !== 'string' || id === '') return null;
    const existing = this.treeRounds.get(id);
    this.treeAccess.set(id, Date.now());
    if (existing !== undefined && existing.status === 'ready' && options.force !== true) return existing;
    const inFlight = this.treeLoading.get(id);
    if (inFlight !== undefined) return inFlight;
    const loading = {
      ...existing,
      status: 'loading',
      turns: existing !== undefined && Array.isArray(existing.turns) ? existing.turns : [],
      error: '',
      telemetry: existing !== undefined ? existing.telemetry || null : null,
      at: Date.now(),
    };
    this.treeRounds.set(id, loading);
    this.publishSoon();
    const job = this.readRounds(id, loading).catch(error => {
      if (this.disposed || this.treeRounds.get(id) !== loading) return null;
      const failed = {
        ...existing,
        status: 'error',
        turns: existing?.turns || [],
        error: error instanceof Error ? error.message : String(error),
        telemetry: existing?.telemetry || null,
        at: Date.now(),
      };
      this.treeRounds.set(id, failed);
      return failed;
    }).finally(() => {
      if (this.treeLoading.get(id) !== job) return;
      this.treeLoading.delete(id);
      this.publishSoon();
    });
    this.treeLoading.set(id, job);
    return job;
  }

  /**
   * Read one session's rounds from the oldest page forward.
   *
   * Session history is paged backwards from the newest message, so a single
   * request only ever carries the tail of a long session. The tree needs every
   * round the user might branch from, so it walks the pages until the log runs
   * out, then reduces the merged log in one pass into a telemetry of
   * its own — the live telemetry of a watched session only accepts increasing
   * seqs and could never take an older page.
   */
  async readRounds(id, loading) {
    const row = this.rows.get(id);
    if (row === undefined) throw new Error('这个会话不在当前列表里');
    const records = [];
    let beforeSeq;
    while (!this.disposed) {
      const request = { address: this.addressFor(id), maxMessages: ROUND_PAGE_SIZE };
      if (beforeSeq !== undefined) request.beforeSeq = beforeSeq;
      const result = await this.remote.session.events(request, this.lifetime.signal);
      // A branch can be retired and even reopened while a page is in flight.
      // Do not fetch more pages or publish over a replacement generation.
      if (this.disposed || this.treeRounds.get(id) !== loading) return null;
      if (result?.ok !== true) throw new Error(result?.error?.message || '读取轮次失败');
      const pageRecords = Array.isArray(result.value?.records) ? result.value.records : [];
      records.push(...pageRecords);
      let oldest = 0;
      for (const record of pageRecords) {
        const event = isRecord(record) && isRecord(record.event) ? record.event : record;
        const seq = isRecord(event) ? Number(event.seq) : NaN;
        if (Number.isFinite(seq) && (oldest === 0 || seq < oldest)) oldest = seq;
      }
      if (result.value?.hasMore !== true || pageRecords.length === 0 || !(oldest > 0)) break;
      if (beforeSeq !== undefined && oldest >= beforeSeq) throw new Error('历史分页没有前进，请重新读取');
      // Show an anchored tail only on a cold, multi-page read. Never replace
      // a warm tree or live telemetry, and never use this preview as a cut.
      if (beforeSeq === undefined && loading.turns.length === 0 && !this.telemetry.get(id)?.turns?.length) {
        try {
          const preview = this.previewRoundTail(row, pageRecords);
          if (preview.length > 0) { loading.turns = preview; this.publishSoon(); }
        } catch { /* A malformed preview cannot interrupt the authoritative read. */ }
      }
      beforeSeq = oldest;
    }
    if (this.disposed) throw new Error('插件已卸载');
    const seqOf = record => {
      const event = isRecord(record) && isRecord(record.event) ? record.event : record;
      const seq = isRecord(event) ? Number(event.seq) : NaN;
      return Number.isFinite(seq) ? seq : 0;
    };
    records.sort((left, right) => seqOf(left) - seqOf(right));
    const telemetry = createTelemetry(row);
    telemetry.fullHistory = true;
    reduceEvents(telemetry, records);
    const collected = collectRoundChanges(records);
    const trimmed = this.trimChangeLog(collected.changes);
    const nodes = collectConversationNodes(records, { sessionId: id });
    const view = {
      status: 'ready',
      turns: attachRoundChanges(buildTurnViews(telemetry, Date.now()), trimmed.changes),
      nodes,
      changes: trimmed.changes,
      unknown: collected.unknown,
      changeTruncated: trimmed.truncated,
      error: '',
      telemetry,
      at: Date.now(),
      truncated: false,
      sourceUpdatedAt: Number(row.updatedAt) || 0,
      sourceRunning: row.running === true,
    };
    this.treeRounds.set(id, view);
    this.trimTreeRounds([id, this.ui.tree.sessionId]);
    // The host's workspace summary is the authoritative diff: it sees shell
    // edits and repository state the tool-call parser cannot. Fetch it after
    // the tree is usable so a slow repository never blocks the panel.
    this.hydrateWorkspaceChanges(id, view).catch(() => {});
    return view;
  }

  /**
   * Ask the host for the real per-turn change summaries. The route belongs to
   * the deliverables plugin and may be absent in a trimmed build, in which case
   * the tool-argument diffs already attached to the rows stay in place.
   */
  hydrateWorkspaceChanges(id, view) {
    const pending = this.treeHydrating.get(id);
    if (pending?.view === view) return pending.job;
    const job = this.loadWorkspaceChanges(id, view).finally(() => {
      if (this.treeHydrating.get(id)?.job === job) this.treeHydrating.delete(id);
    });
    this.treeHydrating.set(id, { view, job });
    return job;
  }

  async loadWorkspaceChanges(id, view) {
    if (this.disposed || view === null || view === undefined || !Array.isArray(view.turns)) return;
    const misses = new Set(Array.isArray(view.workspaceMiss) ? view.workspaceMiss : []);
    const candidates = view.turns
      .filter(turn => Number(turn.workspaceSeq) > 0 && turn.workspace === undefined && !misses.has(turn.index))
      .slice(-48);
    if (candidates.length === 0) return;
    const summaries = new Map();
    const failed = [];
    let cursor = 0;
    const worker = async () => {
      while (cursor < candidates.length && !this.disposed && this.treeRounds.get(id) === view) {
        const turn = candidates[cursor];
        cursor += 1;
        const summary = await this.fetchWorkspaceSummary(id, turn.workspaceSeq);
        if (summary === null) failed.push(turn.index);
        else summaries.set(turn.index, summary);
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, candidates.length) }, worker));
    if (this.disposed || this.treeRounds.get(id) !== view) return;
    if (summaries.size === 0) {
      if (failed.length > 0) view.workspaceMiss = [...new Set([...misses, ...failed])];
      return;
    }
    view.turns = attachWorkspaceSummaries(view.turns, summaries);
    view.workspaceMiss = [...new Set([...misses, ...failed])];
    view.workspaceAt = Date.now();
    this.publishSoon();
  }

  /**
   * One changed file's line comparison, fetched only when a file row unfolds.
   * The host keeps the snapshots; this client keeps the last few results.
   */
  async readWorkspaceDiff(id, seq, index) {
    if (typeof fetch !== 'function' || typeof document === 'undefined') return null;
    const key = id + ':' + String(seq) + ':' + String(index);
    if (this.workspaceDiffCache.has(key)) return this.workspaceDiffCache.get(key);
    try {
      const url = new URL('api/changes.diff', document.baseURI);
      url.searchParams.set('sessionId', id);
      url.searchParams.set('seq', String(seq));
      url.searchParams.set('index', String(index));
      const response = await fetch(url, {
        credentials: 'same-origin',
        headers: { accept: 'application/json' },
        signal: this.lifetime.signal,
      });
      if (!response.ok) return null;
      const body = await response.json();
      if (body === null || typeof body !== 'object') return null;
      this.workspaceDiffCache.set(key, body);
      if (this.workspaceDiffCache.size > 120) {
        const first = this.workspaceDiffCache.keys().next();
        if (!first.done) this.workspaceDiffCache.delete(first.value);
      }
      return body;
    } catch {
      return null;
    }
  }

  /** One summary fetch with a small LRU so reopening the tree stays instant. */
  async fetchWorkspaceSummary(id, seq) {
    if (typeof fetch !== 'function' || typeof document === 'undefined') return null;
    const key = id + ':' + String(seq);
    if (this.workspaceSummaryCache.has(key)) return this.workspaceSummaryCache.get(key);
    const pending = this.workspaceSummaryPending.get(key);
    if (pending !== undefined) return pending;
    const job = this.loadWorkspaceSummary(id, seq, key);
    this.workspaceSummaryPending.set(key, job);
    try { return await job; } finally { this.workspaceSummaryPending.delete(key); }
  }

  async loadWorkspaceSummary(id, seq, key) {
    try {
      const url = new URL('api/changes.summary', document.baseURI);
      url.searchParams.set('sessionId', id);
      url.searchParams.set('seq', String(seq));
      const response = await fetch(url, {
        credentials: 'same-origin',
        headers: { accept: 'application/json' },
        signal: this.lifetime.signal,
      });
      if (!response.ok) {
        this.workspaceSummaryCache.set(key, null);
        return null;
      }
      const body = await response.json();
      if (body === null || typeof body !== 'object' || !Array.isArray(body.files)) return null;
      const summary = { ...body, seq: Number(seq) };
      this.workspaceSummaryCache.set(key, summary);
      if (this.workspaceSummaryCache.size > 160) {
        const first = this.workspaceSummaryCache.keys().next();
        if (!first.done) this.workspaceSummaryCache.delete(first.value);
      }
      return summary;
    } catch {
      return null;
    }
  }

  /** Keep the full change texts of a few sessions at most; rounds themselves stay. */
  trimChangeLog(changes) {
    const list = Array.isArray(changes) ? changes : [];
    let total = 0;
    const kept = [];
    let truncated = false;
    for (let index = list.length - 1; index >= 0; index -= 1) {
      const change = list[index];
      const size = (typeof change.oldText === 'string' ? change.oldText.length : 0)
        + (typeof change.newText === 'string' ? change.newText.length : 0);
      if (kept.length >= CHANGE_LOG_MAX || total + size > CHANGE_LOG_BYTES) { truncated = true; break; }
      kept.push(change);
      total += size;
    }
    kept.reverse();
    return { changes: kept, truncated };
  }

  mergeChangeLog(existing, incoming) {
    const merged = Array.isArray(existing) ? existing.slice() : [];
    const seen = new Set(merged.map(change => change.callId + '|' + change.seq + '|' + change.path + '|' + change.kind));
    for (const change of Array.isArray(incoming) ? incoming : []) {
      const key = change.callId + '|' + change.seq + '|' + change.path + '|' + change.kind;
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(change);
    }
    return merged;
  }

  /** LRU bound on full round reads: the focused tree and its neighbors stay warm. */
  trimTreeRounds(keepIds) {
    if (this.treeRounds.size <= TREE_ROUNDS_MAX) return;
    const keep = new Set((Array.isArray(keepIds) ? keepIds : []).filter(id => typeof id === 'string' && id !== ''));
    const oldestFirst = [...this.treeRounds.entries()].sort((a, b) => (this.treeAccess.get(a[0]) || Number(a[1].at) || 0) - (this.treeAccess.get(b[0]) || Number(b[1].at) || 0));
    for (const [id] of oldestFirst) {
      if (this.treeRounds.size <= TREE_ROUNDS_MAX) break;
      if (keep.has(id)) continue;
      this.retireTreeRead(id);
    }
  }

  /**
   * Cheap tail refresh for a session that is still running: the newest page is
   * merged into the rounds already read instead of re-reading the whole log.
   */
  async refreshRounds(id, options = {}) {
    if (this.disposed) return null;
    this.treeAccess.set(id, Date.now());
    const loading = this.treeLoading.get(id);
    if (loading) return loading;
    const pending = this.treeRefreshing.get(id);
    if (pending) {
      const result = await pending;
      if (options.strict === true && this.treeRounds.get(id)?.refreshError) throw new Error('无法确认最新文件改动，请重试');
      return result;
    }
    const cached = this.treeRounds.get(id);
    const row = this.rows.get(id);
    // Catalog timestamps and the live stream invalidate an idle snapshot.
    const unchanged = cached?.status === 'ready' && row?.running !== true
      && cached.sourceRunning !== true
      && (Number(row?.updatedAt) || 0) <= (Number(cached.sourceUpdatedAt) || 0)
      && (this.telemetry.get(id)?.lastSeq || 0) <= (cached.telemetry?.lastSeq || 0);
    if (options.force !== true && unchanged) return cached;
    const job = this.loadRoundTail(id, options).finally(() => {
      if (this.treeRefreshing.get(id) === job) this.treeRefreshing.delete(id);
    });
    this.treeRefreshing.set(id, job);
    return job;
  }

  async loadRoundTail(id, options = {}) {
    if (this.disposed) return null;
    const sourceRow = this.rows.get(id);
    const cached = this.treeRounds.get(id);
    if (cached === undefined || cached.status !== 'ready' || cached.telemetry === null || cached.telemetry === undefined) {
      return this.ensureRounds(id, { force: true });
    }
    try {
      const result = await this.remote.session.events({ address: this.addressFor(id), maxMessages: 200 }, this.lifetime.signal);
      if (this.disposed) return null;
      if (this.treeRounds.get(id) !== cached) return this.treeLoading.get(id) || this.treeRounds.get(id) || null;
      if (result?.ok !== true || result.value === undefined) throw new Error(result?.error?.message || '读取最新轮次失败');
      let records = Array.isArray(result.value.records) ? result.value.records.slice() : [];
      const seqOf = record => {
        const event = isRecord(record) && isRecord(record.event) ? record.event : record;
        const seq = isRecord(event) ? Number(event.seq) : NaN;
        return Number.isFinite(seq) ? seq : 0;
      };
      records.sort((left, right) => seqOf(left) - seqOf(right));
      // A busy session can add more than one tail page between refreshes.
      // Re-read the complete log if this page no longer reaches the last read.
      if (result.value.hasMore === true && records.length > 0 && seqOf(records[0]) > cached.telemetry.lastSeq) {
        return this.ensureRounds(id, { force: true });
      }
      cached.telemetry.running = this.rows.get(id)?.running === true;
      const knownTurn = Number(cached.telemetry.turn) || 1;
      const previousSeq = cached.telemetry.lastSeq;
      reduceEvents(cached.telemetry, records);
      // Keep overlapping call/read records for pairing, but merge only new
      // results so a call crossing the refresh boundary is not lost.
      const collected = collectRoundChanges(records, { turn: knownTurn });
      collected.changes = collected.changes.filter(change => change.seq > previousSeq);
      collected.unknown = collected.unknown.filter(call => call.seq > previousSeq);
      const merged = this.trimChangeLog(this.mergeChangeLog(cached.changes, collected.changes));
      const unseen = collected.unknown.filter(call => !(Array.isArray(cached.unknown) ? cached.unknown : []).some(old => old.name === call.name && old.seq === call.seq));
      const mergedNodes = mergeConversationNodes(cached.nodes, collectConversationNodes(records, { sessionId: id, turn: knownTurn }));
      const next = {
        status: 'ready',
        turns: attachRoundChanges(buildTurnViews(cached.telemetry, Date.now()), merged.changes),
        nodes: mergedNodes,
        changes: merged.changes,
        unknown: [...(Array.isArray(cached.unknown) ? cached.unknown : []), ...unseen],
        changeTruncated: cached.changeTruncated === true || merged.truncated,
        error: '',
        telemetry: cached.telemetry,
        at: Date.now(),
        truncated: cached.truncated === true,
        sourceUpdatedAt: Number(sourceRow?.updatedAt) || 0,
        sourceRunning: sourceRow?.running === true,
      };
      this.treeRounds.set(id, next);
      this.trimTreeRounds([id, this.ui.tree.sessionId]);
      this.hydrateWorkspaceChanges(id, next).catch(() => {});
      this.publishSoon();
      return next;
    } catch (error) {
      if (this.disposed) return null;
      if (options.strict === true) throw error;
      if (this.treeRounds.get(id) !== cached) return this.treeLoading.get(id) || this.treeRounds.get(id) || null;
      this.treeRounds.set(id, { ...cached, error: error instanceof Error ? error.message : String(error), refreshError: true });
      this.publishSoon();
      return cached;
    }
  }

  /**
   * Delete one branch and everything under it.
   *
   * DSH's persistence seam has no delete of its own, so a branch is archived
   * first (which also stops whatever is still running in it) and then removed
   * through the maintenance route the host half exposes. The session the app is
   * sitting on is left before its log goes away, and the root is never a target.
   */
  async deleteBranch(id) {
    const target = typeof id === 'string' ? id : '';
    if (target === '' || this.treeBusy) return false;
    const snapshot = this.getSnapshot();
    const entries = snapshot.entries.concat(snapshot.archivedEntries || []);
    const forest = branchForest(entries, this.branches, target);
    const node = branchFindNode(forest.root, target);
    if (node === null) {
      this.setTreeNotice('error', '这一支已经不在会话列表里了');
      return false;
    }
    if (node.kind === 'root') {
      this.setTreeNotice('error', '根会话不能从这里删除：只能删它下面的分支');
      return false;
    }
    const ids = branchSubtreeIds(node);
    const size = branchSubtreeSize(node, key => {
      const rounds = this.treeRounds.get(key);
      return rounds !== undefined && Array.isArray(rounds.turns) ? rounds.turns : null;
    });
    if (size.running > 0) {
      this.setTreeNotice('error', '这一支里还有正在运行的会话，先停掉它再删除');
      return false;
    }
    this.treeBusy = true;
    this.setTreeNotice('busy', '正在删除 ' + ids.length + ' 个会话…');
    try {
      const current = this.currentMainId();
      if (typeof current === 'string' && ids.includes(current)) {
        const parent = node.record !== null && typeof node.record.parentId === 'string' ? node.record.parentId : forest.rootId;
        if (parent !== '' && !ids.includes(parent)) this.openSession(parent);
      }
      for (const key of ids) {
        try { await this.workspaces.archiveSession(key, { stopActivity: true }); } catch { /* already archived, or gone */ }
      }
      this.syncWorkspaces();
      const result = await this.requestDelete(ids);
      for (const key of result.deleted) {
        this.stopWatch(key);
        this.telemetry.delete(key);
        this.metaAt.delete(key);
        this.metaInFlight.delete(key);
        this.retireTreeRead(key);
        this.pins.delete(key);
        this.pinOrder = this.pinOrder.filter(item => item !== key);
        this.split.ids = this.split.ids.filter(item => item !== key);
        if (this.split.focusId === key) this.split.focusId = this.split.ids[0] || '';
        delete this.archiveState.archivedAt[key];
        this.protected.delete(key);
        delete this.unread[key];
        if (this.ui.selectedId === key) this.ui.selectedId = null;
      }
      this.forgetBranches(result.deleted);
      this.persistPins();
      this.persistSplit();
      this.persistArchive();
      this.persistUnread();
      this.removeActivityFor(result.deleted);
      this.syncWorkspaces();
      await Promise.resolve(this.sessions.refresh?.()).catch(() => {});
      this.treeBusy = false;
      if (result.failed.length > 0 && result.deleted.length === 0) {
        const first = result.failed[0];
        this.setTreeNotice('error', first && first.error ? String(first.error) : '删除失败');
        return false;
      }
      this.setTreeNotice('done', '已删除 ' + result.deleted.length + ' 个会话' + (result.failed.length > 0 ? '，' + result.failed.length + ' 个失败' : ''));
      return result.failed.length === 0;
    } catch (error) {
      this.treeBusy = false;
      this.setTreeNotice('error', error instanceof Error ? error.message : String(error));
      return false;
    }
  }

  /** Ask the host half to remove archived session logs for good. */
  async requestDelete(ids) {
    if (typeof globalThis.fetch !== 'function') throw new Error('当前环境没有可用的网络接口');
    const targets = (Array.isArray(ids) ? ids : []).filter(id => typeof id === 'string' && id !== '');
    if (targets.length === 0) return { deleted: [], failed: [] };
    const response = await globalThis.fetch('/api/session-manager.delete', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ids: targets }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload && typeof payload.error === 'string' ? payload.error : '删除失败（HTTP ' + response.status + '）');
    return {
      deleted: Array.isArray(payload.deleted) ? payload.deleted.filter(id => typeof id === 'string') : [],
      failed: Array.isArray(payload.failed) ? payload.failed : [],
    };
  }

  async rename(id, title) {
    const clean = String(title || '').trim();
    if (clean === '') throw new Error('名称不能为空');
    const result = await this.remote.session.rename({ sessionId: id, title: clean });
    if (!result?.ok) throw new Error(result?.error?.message || '重命名失败');
    const telemetry = this.telemetry.get(id);
    if (telemetry) telemetry.title = result.value?.title || clean;
    this.publish();
  }

  async stop(id) {
    const result = await this.remote.session.cancel({ sessionId: id });
    if (!result?.ok) throw new Error(result?.error?.message || '停止失败');
    const telemetry = this.telemetry.get(id);
    if (telemetry) telemetry.phase = 'thinking';
    this.publish();
  }

  previewFile(sessionId, item) {
    this.openSession(sessionId);
    const sidebar = this.ctx.get?.('sidebarRight');
    if (sidebar?.openResourceIn === undefined || !item?.path) return;
    const address = fileAddress(sessionId, item.path);
    setTimeout(() => {
      try { sidebar.openResourceIn(sessionId, address); } catch { /* the sidebar may be disabled */ }
    }, 180);
  }

  async searchContent() {
    const query = String(this.ui.query || '').trim();
    if (query === '') {
      this.ui.searchStatus = 'idle';
      this.ui.searchResults = [];
      this.publish();
      return;
    }
    if (typeof this.sessions.search !== 'function') {
      this.ui.searchStatus = 'error';
      this.error = '当前 DSH 部署没有挂载会话内容搜索。';
      this.publish();
      return;
    }
    this.searchAbort?.abort();
    const gate = new AbortController();
    this.searchAbort = gate;
    const token = ++this.searchToken;
    this.ui.searchStatus = 'loading';
    this.ui.searchQuery = query;
    this.ui.searchResults = [];
    this.publish();
    try {
      const result = await this.sessions.search(query, gate.signal);
      if (token !== this.searchToken) return;
      if (!result?.ok) throw new Error(result?.error?.message || '搜索失败');
      const items = Array.isArray(result.value?.items) ? result.value.items : [];
      this.ui.searchResults = items.map(item => {
        const sessionId = item.sessionId || item.id;
        const row = this.rows.get(sessionId);
        return {
          sessionId,
          snippet: String(item.snippet || ''),
          title: row?.title || row?.displayTitle || sessionId,
          workspace: this.workspaceFor(row),
        };
      });
      this.ui.searchHasMore = result.value?.hasMore === true;
      this.ui.searchStatus = 'ready';
    } catch (error) {
      if (token !== this.searchToken) return;
      this.ui.searchStatus = 'error';
      this.ui.searchResults = [];
      this.error = '内容搜索失败：' + (error instanceof Error ? error.message : String(error));
    }
    this.publish();
  }

  buildSnapshot() {
    const now = Date.now();
    const allEntries = [];
    const entries = [];
    for (const row of this.rows.values()) {
      if (row.blank === true) continue;
      const telemetry = this.telemetry.get(row.id);
      if (telemetry === undefined) continue;
      const workspace = this.resolveWorkspace(row);
      const entry = deriveEntry(row, telemetry, { now, workspace: workspace.label, stallAfterMs: this.stallAfterMs() });
      entry.workspaceId = workspace.key;
      // An archived session has no tab, but it keeps its pin: unarchiving it
      // puts the tab back where the reader left it.
      entry.pinned = this.pins.has(row.id) && this.workspaceArchived.has(row.id) !== true;
      entry.unread = telemetry.unread === true;
      entry.archived = this.workspaceArchived.has(row.id);
      entry.archivedAt = Number(this.archiveState.archivedAt[row.id]) || 0;
      entry.protected = this.protected.has(row.id);
      entry.split = this.split.ids.includes(row.id);
      allEntries.push(entry);
      if (entry.archived === true) continue;
      if (row.origin === 'subagent' && !this.prefs.includeSubagents && entry.status !== 'running' && entry.status !== 'tool') continue;
      entries.push(entry);
    }
    allEntries.sort((a, b) => b.updatedAt - a.updatedAt);
    entries.sort((a, b) => b.updatedAt - a.updatedAt);
    const byId = new Map(allEntries.map(entry => [entry.id, entry]));
    const liveStatus = entry => entry.status === 'running' || entry.status === 'tool' || entry.status === 'approval' || entry.status === 'question';
    let workspaceGroups = this.workspaceItems.map(item => {
      const sessionIds = Array.isArray(item.sessionIds) ? item.sessionIds.slice() : [];
      const sessions = sessionIds.map(id => byId.get(id)).filter(entry => entry !== undefined && entry.archived !== true);
      return {
        id: item.workspaceId,
        title: item.title || basename(item.path) || '未命名工作区',
        path: item.path || '',
        sessionIds,
        sessions: sessions.sort((a, b) => b.updatedAt - a.updatedAt),
        count: sessions.length,
        activeCount: sessions.filter(liveStatus).length,
        archivedCount: sessionIds.filter(id => this.workspaceArchived.has(id)).length,
        updatedAt: sessions.reduce((latest, entry) => Math.max(latest, entry.updatedAt || 0), 0),
        pinned: this.workspacePins.has(item.workspaceId),
      };
    });
    if (workspaceGroups.length === 0) {
      const groups = new Map();
      for (const entry of allEntries) {
        const key = entry.cwd || '未分组';
        if (!groups.has(key)) groups.set(key, {
          id: 'cwd:' + key,
          title: basename(key) || key,
          path: key,
          sessionIds: [],
          sessions: [],
          count: 0,
          activeCount: 0,
          archivedCount: 0,
          updatedAt: 0,
          pinned: this.workspacePins.has('cwd:' + key),
        });
        const group = groups.get(key);
        if (entry.archived !== true) {
          group.sessionIds.push(entry.id);
          group.sessions.push(entry);
          group.count += 1;
          if (liveStatus(entry)) group.activeCount += 1;
          group.updatedAt = Math.max(group.updatedAt, entry.updatedAt || 0);
        }
      }
      workspaceGroups = [...groups.values()];
    }
    workspaceGroups.sort((a, b) => b.activeCount - a.activeCount || b.updatedAt - a.updatedAt || a.title.localeCompare(b.title, 'zh-CN'));
    const archivedEntries = [...this.workspaceArchived].map(id => byId.get(id) || {
      id,
      title: '已归档会话',
      workspace: '已归档',
      cwd: '',
      updatedAt: 0,
      status: 'idle',
      statusLabel: '已归档',
      archived: true,
      pinned: false,
      unread: false,
      tokenTotal: 0,
      contextPercent: null,
      stats: null,
      deliverables: [],
      deliverableCount: 0,
      actions: [],
      todos: null,
      progress: null,
      currentTool: null,
      lastAction: null,
      lastText: '',
    }).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    const treeRounds = {};
    for (const [id, rounds] of this.treeRounds) {
      treeRounds[id] = {
        status: rounds.status,
        turns: Array.isArray(rounds.turns) ? rounds.turns : [],
        nodes: Array.isArray(rounds.nodes) ? rounds.nodes : [],
        error: rounds.error || '',
        refreshError: rounds.refreshError === true,
        truncated: rounds.truncated === true,
        at: Number(rounds.at) || 0,
      };
    }
    const counts = computeCounts(entries);
    counts.workspaces = workspaceGroups.length;
    counts.workspacePinned = workspaceGroups.filter(workspace => workspace.pinned === true).length;
    counts.archived = archivedEntries.length;
    const archivePolicy = this.archivePolicy();
    const protectedIds = [...this.protected];
    const archiveDue = archiveCandidates(entries, archivePolicy, now, { protected: protectedIds }).length;
    const deleteDue = deleteCandidates(archivedEntries, this.archiveState.archivedAt, archivePolicy, now, { protected: protectedIds }).length;
    this.recordActivity(allEntries);
    const pinnedIds = this.pinOrder.filter(id => {
      const entry = byId.get(id);
      return entry !== undefined && entry.archived !== true && entry.origin !== 'subagent';
    });
    // One visible bar, two switchable lists. Active shows every active
    // non-subagent session (pinned or not); pinned shows the pins in pin order.
    // Sub-agent traces never enter either list. `autoTabIds` still marks the
    // unpinned active sessions so their close affordance stays meaningful.
    const tabRows = switchOrder(entries, this.pinOrder);
    const activeTabIds = tabRows.filter(row => row.active).map(row => row.entry.id);
    const pinnedTabIds = this.pinOrder.filter(id => pinnedIds.includes(id));
    const tabMode = this.prefs.tabMode === 'active' ? 'active' : 'pinned';
    const tabIds = tabMode === 'pinned' ? pinnedTabIds : activeTabIds;
    const autoTabIds = tabMode === 'active' ? tabIds.filter(id => !this.pins.has(id)) : [];
    return {
      entries,
      workspaces: workspaceGroups,
      archivedEntries,
      pinnedIds,
      tabMode,
      tabIds,
      autoTabIds,
      activeTabIds,
      pinnedTabIds,
      relays: this.relays.map(relay => ({ ...relay })),
      relayJournal: this.relayJournal.slice(),
      workflows: this.workflowBook.view,
      relayCatalog: this.relayCatalog,
      ringStallMs: RING_STALL_MS,
      split: {
        open: this.split.open === true && this.split.ids.length > 0,
        view: this.split.view === true && this.split.open === true && this.split.ids.length > 0,
        ids: this.split.ids.slice(),
        focusId: this.split.focusId,
        solo: this.split.solo,
        columns: this.prefs.splitColumns,
        colRatios: this.split.colRatios,
        rowRatios: this.split.rowRatios,
        spans: this.split.spans || {},
        presetId: this.splitPresetId,
        presets: this.splitPresetList(),
        maxPanes: SPLIT_MAX,
        defaultPanes: this.prefs.defaultSplitPanes,
        defaultPreset: this.prefs.defaultSplitPreset,
      },      archive: {
        policy: archivePolicy,
        protectedIds,
        archivedAt: this.archiveState.archivedAt,
        lastRun: this.archiveState.lastRun,
        running: this.archiveRunning === true,
        archiveDue,
        deleteDue,
        archivedTotal: archivedEntries.length,
      },
      counts,
      activity: this.activity.days,
      activityTurns: this.activity.turns,
      ui: { ...this.ui, filters: { ...this.ui.filters }, searchResults: this.ui.searchResults.slice(), bulk: { ...this.ui.bulk }, paletteCreate: { ...this.ui.paletteCreate } },
      currentId: this.currentMainId() || null,
      prefs: { ...this.prefs },
      shortcuts: Object.fromEntries(Object.entries(this.shortcuts).map(([id, info]) => [id, {
        ...info,
        binding: info.binding ? { ...info.binding, modifiers: info.binding.modifiers.slice() } : null,
        keys: info.keys.slice(),
        conflicts: info.conflicts.slice(),
      }])),
      fork: { ...this.ui.fork },
      branches: { ...this.branches },
      tree: {
        sessionId: this.ui.tree.sessionId,
        mode: this.ui.tree.mode === 'git' ? 'git' : 'chat',
        busy: this.treeBusy === true,
        notice: this.treeNotice === null || this.treeNotice === undefined ? null : { ...this.treeNotice },
        labels: { ...this.treeLabels },
        rounds: treeRounds,
      },
      git: {
        workspaces: Object.fromEntries([...this.gitWorkspaces].map(([key, value]) => [key, { ...value, job: undefined }])),
        history: Object.fromEntries([...this.gitHistory].map(([key, value]) => [key, { ...value, job: undefined }])),
        details: Object.fromEntries([...this.gitDetails].map(([key, value]) => [key, { ...value }])),
        notice: this.gitNotice === null ? null : { ...this.gitNotice },
        restoring: this.gitRestoring === null ? null : { ...this.gitRestoring },
      },
      detailFull: this.ui.detailFull === true,
      canFork: this.canFork(),
      rewind: { ...this.ui.rewind },
      stallAfterMs: this.stallAfterMs(),
      phase: this.rosterPhase,
      streaming: [...this.watches.values()].some(watch => watch.stream === 'reconnecting') ? 'reconnecting' : [...this.watches.values()].some(watch => watch.stream === 'live') ? 'live' : 'idle',
      error: this.error,
      lastSyncAt: this.lastSyncAt,
      now,
    };
  }
}
