import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

/* The plugin's browser half only ever reaches the app through apply(): the
   tree's panel tab and both of its entry buttons are slot registrations, and a
   registration that silently stops happening looks exactly like a missing
   button. These tests boot the built bundle against a stub host and assert on
   what apply() actually registered. */

const bundlePath = new URL('../lib/client.js', import.meta.url);
const built = fs.existsSync(bundlePath);

const noop = function () {};
const observable = function (value) {
  return { getSnapshot: function () { return value; }, subscribe: function () { return noop; } };
};

/** Boot one fresh copy of the bundle and return its module face. */
function boot() {
  const source = fs.readFileSync(bundlePath, 'utf8');
  let factory = null;
  const store = new Map();
  const storage = {
    getItem: function (key) { return store.has(key) ? store.get(key) : null; },
    setItem: function (key, value) { store.set(key, String(value)); },
    removeItem: function (key) { store.delete(key); },
  };
  const element = function () {
    return { setAttribute: noop, appendChild: noop, style: {}, dataset: {}, classList: { add: noop, remove: noop }, sheet: { insertRule: noop } };
  };
  globalThis.window = {
    __ModuleLoader__: { load: function (spec) { factory = spec.factory; } },
    localStorage: storage,
    addEventListener: noop,
    removeEventListener: noop,
    matchMedia: function () { return { matches: false, addEventListener: noop, removeEventListener: noop }; },
  };
  globalThis.localStorage = storage;
  globalThis.document = {
    head: { appendChild: noop },
    body: { appendChild: noop, classList: { add: noop, remove: noop, toggle: noop }, dataset: {} },
    documentElement: { dataset: {} },
    createElement: element,
    getElementById: function () { return null; },
    querySelector: function () { return null; },
    querySelectorAll: function () { return []; },
    addEventListener: noop,
    removeEventListener: noop,
  };
  globalThis.__DSR_TEST__ = true;
  new Function(source)();
  if (factory === null) throw new Error('bundle did not register a factory');
  const React = {
    // Children matter to the strip tests: fold them in the way React does, so a
    // component tree can be walked without a renderer.
    createElement: function (type, props) {
      const children = Array.prototype.slice.call(arguments, 2);
      const shaped = Object.assign({}, props);
      if (children.length === 1) shaped.children = children[0];
      else if (children.length > 1) shaped.children = children;
      return { type: type, props: shaped };
    },
    Fragment: 'Fragment',
    useState: function (value) { return [value, noop]; },
    useEffect: noop,
    useLayoutEffect: noop,
    useMemo: function (fn) { return fn(); },
    useCallback: function (fn) { return fn; },
    useRef: function (value) { return { current: value }; },
    useSyncExternalStore: function (subscribe, get) { return get(); },
    createContext: function (value) { return { value: value }; },
    useContext: function (context) { return context && context.value; },
    Component: class Component {
      constructor(props) { this.props = props; this.state = {}; }
      setState(patch) { this.state = Object.assign({}, this.state, typeof patch === 'function' ? patch(this.state) : patch); }
    },
    memo: function (fn) { return fn; },
    Children: { map: function (children) { return children; }, toArray: function (children) { return [children]; } },
  };
  return factory(function (name) {
    if (name === 'react') return React;
    if (name === 'react-dom') return { createPortal: function (element) { return element; } };
    throw new Error('unexpected module ' + name);
  });
}

/** A stub host context that records every slot registration. */
function host(options = {}) {
  const registrations = [];
  const cleanups = [];
  const services = options.services || {};
  const slots = options.slots || {
    inject: function (name, callback) { return callback(); },
    register: function (registration, component) {
      registrations.push({ name: registration.name, key: registration.id || registration.key, component: component });
      return noop;
    },
  };
  const ctx = {
    slots: slots,
    sessions: {
      list: observable({ phase: 'ready', ids: [], byId: {} }),
      onScreen: observable(undefined),
      currentMainId: function () { return null; },
      refresh: function () { return Promise.resolve(); },
      events: function () { return Promise.resolve({ events: [], hasMore: false }); },
      fork: function () { return Promise.resolve({ id: 'x' }); },
      delete: function () { return Promise.resolve(); },
    },
    workspaces: { list: observable({ ids: [], byId: {} }), refresh: function () { return Promise.resolve(); } },
    remote: undefined,
    effect: function (callback) { const cleanup = callback(); if (typeof cleanup === 'function') cleanups.push(cleanup); return cleanup || noop; },
    get: function (name) { return services[name]; },
    inject: function (names, callback) { if (names.every(function (name) { return services[name] !== undefined; })) callback({ ...ctx, ...services }); },
    on: noop,
    logger: { warn: noop, error: noop, info: noop },
    reflect: { provide: function () { return noop; }, get: function () { return undefined; } },
  };
  return { ctx: ctx, registrations: registrations, slots: slots, dispose: function () { cleanups.reverse().forEach(function (cleanup) { cleanup(); }); } };
}

/** A slot host that behaves like the real core where this plugin can trip: one
    entry per cell, and a colliding registration throws (the core then retires that
    attempt for good, which is what left the tree with no body at all). */
function seatHost(seed = [], options = {}) {
  const entries = seed.slice();
  const listeners = new Set();
  const attempts = [];
  const notify = function () { for (const listener of [...listeners]) listener(); };
  const cellOf = function (registration) { return registration.key !== undefined ? registration.key : registration.id; };
  const slots = {
    inject: function (name, callback) { return callback(); },
    spec: function () { return { kind: 'keyed', scope: 'session' }; },
    subscribe: function (name, listener) { listeners.add(listener); return function () { listeners.delete(listener); }; },
    register: function (registration, component) {
      attempts.push(cellOf(registration));
      if (entries.some(function (entry) { return entry.name === registration.name && entry.cell === cellOf(registration); })) {
        throw new Error('slot "' + registration.name + '" already has an entry for "' + cellOf(registration) + '"');
      }
      const entry = { name: registration.name, cell: cellOf(registration), key: registration.key, options: { key: registration.key, id: registration.id }, component: component };
      entries.push(entry);
      notify();
      return function () {
        const index = entries.indexOf(entry);
        if (index >= 0) { entries.splice(index, 1); notify(); }
      };
    },
  };
  // A real core answer to "who holds this cell"; a blind host answers nothing and
  // leaves the collision to the register() throw.
  if (options.blind !== true) {
    slots.entriesOfSlot = function (name) { return entries.filter(function (entry) { return entry.name === name; }); };
  }
  return {
    slots: slots,
    entries: entries,
    attempts: attempts,
    release: function (entry) {
      const index = entries.indexOf(entry);
      if (index >= 0) { entries.splice(index, 1); notify(); }
    },
  };
}

/** The tab-type registry of a host whose right Sidebar is up. */
function tabHost(seed = []) {
  const types = seed.slice();
  const listeners = new Set();
  const notify = function () { for (const listener of [...listeners]) listener(); };
  return {
    types: types,
    tabs: {
      get: function (kind) { return types.find(function (type) { return type.kind === kind; }); },
      register: function (definition) {
        if (types.some(function (type) { return type.id === definition.id; })) {
          throw new Error('sidebarRight: tab type id "' + definition.id + '" is already registered');
        }
        types.push(definition);
        notify();
        return function () { const index = types.indexOf(definition); if (index >= 0) { types.splice(index, 1); notify(); } };
      },
      subscribe: function (listener) { listeners.add(listener); return function () { listeners.delete(listener); }; },
    },
    release: function (type) { const index = types.indexOf(type); if (index >= 0) { types.splice(index, 1); notify(); } },
  };
}

const TREE_BODY_ID = 'dsh-session-manager.tree';
const treeBodies = function (seat) {
  return seat.entries.filter(function (entry) { return entry.name === 'sidebar.right.pane.tab' && entry.key === TREE_BODY_ID; });
};

const seats = function (registrations) {
  return registrations.map(function (item) { return item.name + '#' + item.key; }).sort();
};

test('the built bundle exposes the tree components', { skip: !built && 'lib/client.js is not built' }, function () {
  const components = boot().__components;
  for (const name of ['SessionTree', 'SessionTreeSection', 'TreePanel', 'TreeFab', 'SplitWorkspace', 'PrefsSidebar']) {
    assert.equal(typeof components[name], 'function', name + ' should be exported for the tests');
  }
});

test('apply() seats both tree entries without the right Sidebar', { skip: !built && 'lib/client.js is not built' }, function () {
  const mod = boot();
  const scope = host();
  try { mod.apply(scope.ctx); } finally { scope.dispose(); }
  assert.deepEqual(seats(scope.registrations), [
      'main#session-manager',
    'main#session-manager.split',
    'shell.overlay#session-manager.dock',
    'shell.overlay#session-manager.dockfab',
    'shell.overlay#session-manager.rollback',
    'shell.overlay#session-manager.sessiondock',
    'shell.overlay#session-manager.tabs',
    'shell.overlay#session-manager.tree',
    'sidebar.panellist#session-manager',
  ]);
});

test('apply() adds the tree tab to the right Sidebar when it is already there', { skip: !built && 'lib/client.js is not built' }, function () {
  const mod = boot();
  const tabTypes = [];
  const scope = host({
    services: {
      sidebarRight: { hide: noop, focus: noop, tabsIn: function () { return []; } },
      sidebarRightTabs: { register: function (definition) { tabTypes.push(definition); return noop; } },
    },
  });
  try { mod.apply(scope.ctx); } finally { scope.dispose(); }
  assert.deepEqual(seats(scope.registrations).filter(function (name) { return name.startsWith('sidebar.right.pane.tab'); }), ['sidebar.right.pane.tab#dsh-session-manager.tree']);
  assert.equal(tabTypes.length, 1);
  assert.equal(tabTypes[0].kind, 'session-tree');
  assert.equal(tabTypes[0].multiple, false);
  assert.equal(typeof tabTypes[0].title, 'function');
});


/** The host's shortcut registry, reduced to the rules this plugin can trip: it
    validates every declared runtime (desktop *and* web) on any host, and a Web
    binding must pair `primary` with another modifier. An Alt-only web default
    therefore rejects the whole command everywhere — the way Alt+P once stopped
    pinning anything at all. */
function shortcutHost(options = {}) {
  const registered = [];
  const platform = 'windows';
  const webAllowed = function (binding) {
    const modifiers = binding.modifiers.map(function (modifier) { return modifier === 'primary' ? 'control' : modifier; });
    if (modifiers.length >= 3) return true;
    return modifiers.includes('control') && (modifiers.includes('alt') || modifiers.includes('shift'));
  };
  return {
    registered: registered,
    shortcuts: {
      register: function (command) {
        for (const runtime of ['desktop', 'web']) {
          const candidate = command.defaults[runtime + ':' + platform];
          if (candidate === undefined) continue;
          if (runtime === 'web' && (options.refuseWeb === true || !webAllowed(candidate))) {
            throw new Error('Unsupported Web shortcut: ' + command.id);
          }
        }
        registered.push(command);
        return function () { const index = registered.indexOf(command); if (index >= 0) registered.splice(index, 1); };
      },
    },
  };
}

test('apply() declares a browser-legal binding for every shortcut', { skip: !built && 'lib/client.js is not built' }, function () {
  const mod = boot();
  const shortcuts = shortcutHost();
  const scope = host({ services: { shortcuts: shortcuts.shortcuts } });
  try {
    mod.apply(scope.ctx);
    // Assert while the commands are live: disposing the scope unregisters them.
    assert.deepEqual(shortcuts.registered.map(function (command) { return command.id; }).sort(), [
      'sessionRadar.pane1',
      'sessionRadar.pane2',
      'sessionRadar.pane3',
      'sessionRadar.pane4',
      'sessionRadar.pane5',
      'sessionRadar.pane6',
      'sessionRadar.pinCurrent',
      'sessionRadar.pinnedNext',
      'sessionRadar.pinnedPrev',
      'sessionRadar.split',
      'sessionRadar.toggle',
    ]);
    for (const command of shortcuts.registered) {
      const web = command.defaults['web:windows'];
      assert.ok(web !== undefined, command.id + ' should keep a browser binding');
      assert.ok(web.modifiers.includes('primary'), command.id + ' browser binding needs primary');
      assert.ok(web.modifiers.length > 1, command.id + ' browser binding needs a second modifier');
    }
    const pin = shortcuts.registered.find(function (command) { return command.id === 'sessionRadar.pinCurrent'; });
    assert.deepEqual(pin.defaults['desktop:windows'], { code: 'KeyP', modifiers: ['alt'] });
    assert.deepEqual(pin.regions, ['page', 'editable']);
  } finally { scope.dispose(); }
});

test('a host that refuses the browser binding still keeps the desktop shortcuts', { skip: !built && 'lib/client.js is not built' }, function () {
  const mod = boot();
  const shortcuts = shortcutHost({ refuseWeb: true });
  const scope = host({ services: { shortcuts: shortcuts.shortcuts } });
  try {
    mod.apply(scope.ctx);
    assert.deepEqual(shortcuts.registered.map(function (command) { return command.id; }).sort(), [
      'sessionRadar.pane1',
      'sessionRadar.pane2',
      'sessionRadar.pane3',
      'sessionRadar.pane4',
      'sessionRadar.pane5',
      'sessionRadar.pane6',
      'sessionRadar.pinCurrent',
      'sessionRadar.pinnedNext',
      'sessionRadar.pinnedPrev',
    ]);
    for (const command of shortcuts.registered) {
      assert.equal(command.defaults['web:windows'], undefined);
      assert.deepEqual(command.defaults['desktop:windows'].modifiers, ['alt']);
    }
  } finally { scope.dispose(); }
});

test('full history reads every page and preserves old rounds and long text', async function () {
  const Controller = boot().__components.RadarController;
  const scope = host();
  const controller = new Controller(scope.ctx);
  const prompt = '完整用户指令'.repeat(1200);
  const reply = '完整 agent 回复'.repeat(1200);
  const records = [];
  for (let turn = 1; turn <= 240; turn += 1) {
    const at = (turn - 1) * 4;
    records.push(
      { type: 'turn/start', seq: at + 1, time: 1000 + at, data: { turn } },
      { type: 'user/message', seq: at + 2, time: 1001 + at, data: { source: { kind: 'user' }, content: [{ type: 'text', text: prompt }] } },
      { type: 'assistant/message', seq: at + 3, time: 1002 + at, data: { message: { content: [{ type: 'text', text: reply }] } } },
      { type: 'turn/end', seq: at + 4, time: 1003 + at, data: {} },
    );
  }
  const cursors = [];
  controller.rows.set('history', { id: 'history', running: false });
  controller.remote = { session: { events: async function (request) {
    cursors.push(request.beforeSeq);
    const available = records.filter(function (record) { return request.beforeSeq === undefined || record.seq < request.beforeSeq; });
    return { ok: true, value: { records: available.slice(-80), hasMore: available.length > 80 } };
  } } };
  try {
    const view = await controller.ensureRounds('history');
    assert.equal(cursors.length, 12);
    assert.equal(view.turns.length, 240);
    assert.equal(view.turns[0].index, 1);
    assert.equal(view.turns[0].prompt, prompt);
    assert.equal(view.turns[0].text, reply);
    assert.equal(view.truncated, false);
    assert.equal(view.turns[239].index, 240);
  } finally { controller.dispose(); }
});

test('a repeated history cursor fails instead of looping', async function () {
  const Controller = boot().__components.RadarController;
  const controller = new Controller(host().ctx);
  controller.rows.set('s1', { id: 's1' });
  controller.remote = { session: { events: async function () { return { ok: true, value: { records: [{ type: 'turn/start', seq: 10, data: { turn: 1 } }], hasMore: true } }; } } };
  try {
    const view = await controller.ensureRounds('s1');
    assert.equal(view.status, 'error');
    assert.match(view.error, /分页没有前进/);
  } finally { controller.dispose(); }
});

test('failed branch deletions retain their recorded parent relationship', async function () {
  const Controller = boot().__components.RadarController;
  const scope = host();
  const controller = new Controller(scope.ctx);
  controller.branches = { branch: { parentId: 'root', turnIndex: 1, atSeq: 4 } };
  controller.getSnapshot = function () { return { entries: [{ id: 'root' }, { id: 'branch' }], archivedEntries: [] }; };
  controller.workspaces.archiveSession = async function () {};
  controller.requestDelete = async function () { return { deleted: [], failed: [{ id: 'branch', error: 'permission denied' }] }; };
  try {
    assert.equal(await controller.deleteBranch('branch'), false);
    assert.equal(controller.branches.branch.parentId, 'root');
    assert.equal(controller.treeNotice.text, 'permission denied');
    assert.equal(await controller.deleteBranch('root'), false);
  } finally { controller.dispose(); }
});

test('live preferences persist and clamp their values', function () {
  const Controller = boot().__components.RadarController;
  const controller = new Controller(host().ctx);
  try {
    controller.setPref('splitColumns', 2);
    controller.setPref('dockWidth', 9999);
    controller.setPref('archiveAfterDays', 45);
    const second = new Controller(host().ctx);
    try {
      assert.equal(second.prefs.splitColumns, 2);
      assert.equal(second.prefs.dockWidth, 520);
      assert.equal(second.prefs.archiveAfterDays, 45);
    } finally { second.dispose(); }
    // An unsupported column count resets to automatic instead of persisting.
    controller.setPref('splitColumns', 9);
    assert.equal(controller.prefs.splitColumns, 0);
  } finally { controller.dispose(); }
});


test('an existing tab type from an earlier reload does not block the tree body', function () {
  const mod = boot();
  const scope = host({ services: {
    sidebarRight: {},
    sidebarRightTabs: {
      get: function () { return { id: 'dsh-session-manager.tree', kind: 'session-tree' }; },
      register: function () { throw new Error('duplicate tab type'); },
    },
  } });
  try { mod.apply(scope.ctx); } finally { scope.dispose(); }
  assert.ok(seats(scope.registrations).includes('sidebar.right.pane.tab#dsh-session-manager.tree'));
});

/* A client hot reload applies the new bundle before the old one unloads, so for a
   moment the earlier incarnation still holds the tab type and the tab body. The
   slot core retires a registration that throws, so one collision used to leave the
   tree with no body: the tab stayed, and the right Sidebar showed "nothing here can
   view this kind of content yet" until the page was reloaded. */

test('a tree body left by an earlier reload is taken over instead of colliding', function () {
  const mod = boot();
  const stale = { name: 'sidebar.right.pane.tab', key: TREE_BODY_ID, cell: TREE_BODY_ID, options: { key: TREE_BODY_ID }, component: noop };
  const seat = seatHost([stale]);
  const tabs = tabHost([{ id: TREE_BODY_ID, kind: 'session-tree' }]);
  const scope = host({ slots: seat.slots, services: { sidebarRight: {}, sidebarRightTabs: tabs.tabs } });
  try {
    mod.apply(scope.ctx);
    assert.equal(treeBodies(seat).length, 1);
    assert.equal(treeBodies(seat)[0], stale, 'the earlier incarnation keeps the seat while it is alive');
    seat.release(stale);
    assert.equal(treeBodies(seat).length, 1, 'the new copy takes the freed seat over');
    assert.notEqual(treeBodies(seat)[0], stale);
    assert.equal(seat.attempts.filter(function (cell) { return cell === TREE_BODY_ID; }).length, 1, 'the seat is taken over on the change, without a retry loop');
  } finally { scope.dispose(); }
  assert.equal(treeBodies(seat).length, 0, 'unload releases the adopted seat');
});

test('the tree body comes back when its seat was busy and later freed', function () {
  const mod = boot();
  const stale = { name: 'sidebar.right.pane.tab', key: TREE_BODY_ID, cell: TREE_BODY_ID, options: { key: TREE_BODY_ID }, component: noop };
  const seat = seatHost([stale], { blind: true });   // the collision is only visible as a throw
  const tabs = tabHost([{ id: TREE_BODY_ID, kind: 'session-tree' }]);
  const scope = host({ slots: seat.slots, services: { sidebarRight: {}, sidebarRightTabs: tabs.tabs } });
  try {
    mod.apply(scope.ctx);
    assert.equal(treeBodies(seat).length, 1);
    seat.release(stale);
    assert.equal(treeBodies(seat).length, 1, 'the deferred registration lands on the next seat change');
    assert.notEqual(treeBodies(seat)[0], stale);
  } finally { scope.dispose(); }
});

test('the tree tab type comes back after the earlier reload releases it', function () {
  const mod = boot();
  const staleType = { id: TREE_BODY_ID, kind: 'session-tree' };
  const seat = seatHost();
  const tabs = tabHost([staleType]);
  const scope = host({ slots: seat.slots, services: { sidebarRight: {}, sidebarRightTabs: tabs.tabs } });
  try {
    mod.apply(scope.ctx);
    assert.equal(tabs.types.length, 1);
    assert.equal(tabs.types[0], staleType, 'the earlier incarnation keeps the type while it is alive');
    tabs.release(staleType);
    assert.equal(tabs.types.length, 1, 'the new copy registers the type once the earlier one is gone');
    assert.notEqual(tabs.types[0], staleType);
    assert.equal(tabs.types[0].kind, 'session-tree');
    assert.equal(treeBodies(seat).length, 1, 'and the body with it');
  } finally { scope.dispose(); }
  assert.equal(tabs.types.length, 0, 'unload releases the type');
  assert.equal(treeBodies(seat).length, 0);
});

test('a healthy host seats the tree once, without collisions', function () {
  const mod = boot();
  const seat = seatHost();
  const tabs = tabHost();
  const scope = host({ slots: seat.slots, services: { sidebarRight: {}, sidebarRightTabs: tabs.tabs } });
  try {
    mod.apply(scope.ctx);
    assert.equal(tabs.types.length, 1);
    assert.equal(treeBodies(seat).length, 1);
    assert.equal(seat.attempts.length, 10, 'nine entry seats plus the tab body, each registered once');
    assert.equal(seat.entries.length, 10);
  } finally { scope.dispose(); }
  assert.equal(seat.entries.length, 0, 'unload releases every seat');
});


test('tail refresh fills a burst larger than its page instead of skipping rounds', async function () {
  const Controller = boot().__components.RadarController;
  const controller = new Controller(host().ctx);
  let log = [];
  const appendTurn = function (turn) {
    const seq = (turn - 1) * 4;
    log.push(
      { type: 'turn/start', seq: seq + 1, data: { turn } },
      { type: 'user/message', seq: seq + 2, data: { source: { kind: 'user' }, content: [{ type: 'text', text: '问 ' + turn }] } },
      { type: 'assistant/message', seq: seq + 3, data: { message: { content: [{ type: 'text', text: '答 ' + turn }] } } },
      { type: 'turn/end', seq: seq + 4, data: {} },
    );
  };
  controller.rows.set('burst', { id: 'burst', running: true });
  controller.remote = { session: { events: async function (request) {
    const available = log.filter(function (record) { return request.beforeSeq === undefined || record.seq < request.beforeSeq; });
    return { ok: true, value: { records: available.slice(-80), hasMore: available.length > 80 } };
  } } };
  try {
    appendTurn(1);
    await controller.ensureRounds('burst');
    for (let turn = 2; turn <= 90; turn += 1) appendTurn(turn);
    const view = await controller.refreshRounds('burst');
    assert.equal(view.turns.length, 90);
    assert.equal(view.turns[1].index, 2);
    assert.equal(view.turns[1].prompt, '问 2');
    assert.equal(view.turns[89].text, '答 90');
  } finally { controller.dispose(); }
});


test('workspace chrome and archive policy persist through the real controller', function () {
  const Controller = boot().__components.RadarController;
  const controller = new Controller(host().ctx);
  try {
    assert.equal(controller.prefs.tabBar, true);
    assert.equal(controller.prefs.autoArchive, true);
    assert.equal(controller.prefs.archiveAfterDays, 30);
    controller.setPref('tabBar', false);
    controller.setPref('dockOpen', true);
    controller.setPref('dockWidth', 9);
    controller.setPref('splitColumns', 3);
    controller.setPref('archiveAfterDays', 0);
    controller.setPref('archiveDeleteDays', 12);
    controller.setPref('protectPinned', false);
    const second = new Controller(host().ctx);
    try {
      assert.equal(second.prefs.tabBar, false);
      assert.equal(second.prefs.dockOpen, true);
      assert.equal(second.prefs.dockWidth, 300);
      assert.equal(second.prefs.splitColumns, 3);
      assert.equal(second.prefs.archiveAfterDays, 30);
      assert.equal(second.prefs.archiveDeleteDays, 12);
      assert.equal(second.prefs.protectPinned, false);
    } finally { second.dispose(); }
    controller.setPref('splitColumns', 5);
    assert.equal(controller.prefs.splitColumns, 0);
    assert.notEqual(controller.workspaceKeyFor({ id: 'a', cwd: 'E:/one/repo' }), controller.workspaceKeyFor({ id: 'b', cwd: 'E:/two/repo' }));
  } finally { controller.dispose(); }
});

/** The host's workspace context menu, reduced to the rules this plugin touches:
    one contribution per (target, id) pair — a duplicate throws, which is what a
    hot reload meets — and items resolved on demand. */
function menuHost() {
  const contributions = [];
  const contextMenus = {
    register: function (input) {
      if (contributions.some(function (entry) { return entry.target === input.target && entry.id === input.id; })) {
        throw new Error('Duplicate menu contribution: ' + input.target + '/' + input.id);
      }
      const contribution = { target: input.target, id: input.id, order: input.order, observe: input.observe, resolve: input.resolve };
      contributions.push(contribution);
      return function () {
        const index = contributions.indexOf(contribution);
        if (index >= 0) contributions.splice(index, 1);
      };
    },
  };
  return {
    contextMenus: contextMenus,
    contributions: contributions,
    item: function () { return contributions.find(function (entry) { return entry.id === 'dsh-session-manager.workspace.togglePin'; }); },
    labels: function (target) {
      const contribution = this.item();
      return contribution === undefined ? [] : contribution.resolve(target).map(function (entry) { return entry.label; });
    },
  };
}

test('apply() offers 置顶工作区 on the host workspace menu and flips to 取消置顶', { skip: !built && 'lib/client.js is not built' }, function () {
  const mod = boot();
  const menu = menuHost();
  const scope = host({ services: { contextMenus: menu.contextMenus } });
  try {
    mod.apply(scope.ctx);
    const contribution = menu.item();
    assert.ok(contribution !== undefined, 'the workspace menu should carry the pin toggle');
    assert.equal(contribution.target, 'workspace');
    assert.deepEqual(menu.labels({ workspaceId: 'ws-a', displayTitle: 'ws-a' }), ['置顶工作区']);
    contribution.resolve({ workspaceId: 'ws-a' })[0].run();
    // The same pin the quick bar reads: once set, the item offers the way back.
    assert.deepEqual(menu.labels({ workspaceId: 'ws-a' }), ['取消置顶工作区']);
    contribution.resolve({ workspaceId: 'ws-a' })[0].run();
    assert.deepEqual(menu.labels({ workspaceId: 'ws-a' }), ['置顶工作区']);
    // Nothing to pin means nothing to offer.
    assert.deepEqual(contribution.resolve({}), []);
    assert.deepEqual(contribution.resolve(undefined), []);
  } finally { scope.dispose(); }
});

test('a workspace menu held by the previous incarnation is retried, not dropped', { skip: !built && 'lib/client.js is not built' }, async function () {
  const mod = boot();
  const menu = menuHost();
  const held = { value: true };
  const busy = {
    register: function (input) {
      if (held.value) throw new Error('Duplicate menu contribution: workspace/' + input.id);
      return menu.contextMenus.register(input);
    },
  };
  const scope = host({ services: { contextMenus: busy } });
  try {
    mod.apply(scope.ctx);
    assert.equal(menu.item(), undefined);
    held.value = false;
    await new Promise(function (resolve) { setTimeout(resolve, 500); });
    assert.ok(menu.item() !== undefined, 'the action lands once the old incarnation releases the id');
  } finally { scope.dispose(); }
});

test('a host without the workspace menu service still gets every other surface', { skip: !built && 'lib/client.js is not built' }, function () {
  const mod = boot();
  const menu = menuHost();
  const scope = host();
  try {
    mod.apply(scope.ctx);
    assert.equal(menu.contributions.length, 0);
    assert.deepEqual(seats(scope.registrations), [
          'main#session-manager',
      'main#session-manager.split',
      'shell.overlay#session-manager.dock',
      'shell.overlay#session-manager.dockfab',
      'shell.overlay#session-manager.rollback',
      'shell.overlay#session-manager.sessiondock',
      'shell.overlay#session-manager.tabs',
      'shell.overlay#session-manager.tree',
      'sidebar.panellist#session-manager',
    ]);
  } finally { scope.dispose(); }
});

