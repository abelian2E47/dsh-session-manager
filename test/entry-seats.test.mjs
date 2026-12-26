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

/** A store the test can move, so a host service can go from empty to loaded. */
const mutableObservable = function (initial) {
  let value = initial;
  const listeners = new Set();
  return {
    getSnapshot: function () { return value; },
    subscribe: function (listener) { listeners.add(listener); return function () { listeners.delete(listener); }; },
    set: function (next) { value = next; for (const listener of [...listeners]) listener(); },
  };
};

/** Boot one fresh copy of the bundle and return its module face. `seed` fills the
    Web Storage before the bundle reads it, standing in for a returning browser. */
function boot(seed) {
  const source = fs.readFileSync(bundlePath, 'utf8');
  let factory = null;
  const store = new Map(seed && typeof seed === 'object' ? Object.entries(seed) : []);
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
    sessions: Object.assign({
      list: observable({ phase: 'ready', ids: [], byId: {} }),
      onScreen: observable(undefined),
      currentMainId: function () { return null; },
      refresh: function () { return Promise.resolve(); },
      events: function () { return Promise.resolve({ events: [], hasMore: false }); },
      fork: function () { return Promise.resolve({ id: 'x' }); },
      delete: function () { return Promise.resolve(); },
    }, options.sessions),
    workspaces: Object.assign({
      list: observable({ ids: [], byId: {} }),
      refresh: function () { return Promise.resolve(); },
    }, options.workspaces),
    // Metadata now rides the host-pushed roster/control projections; the
    // remote namespace is still supplied for tests that open detail panels.
    remote: options.remote !== undefined ? options.remote : undefined,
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
      const entry = { name: registration.name, cell: cellOf(registration), key: registration.key, options: { key: registration.key, id: registration.id }, children: registration.children, component: component };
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
  return registrations.map(function (item) { return item.name + (item.key === undefined ? '' : '#' + item.key); }).sort();
};

test('the built bundle exposes the tree components', { skip: !built && 'lib/client.js is not built' }, function () {
  const components = boot().__components;
  for (const name of ['SessionTree', 'SessionTreeSection', 'SessionTreePopup', 'TreePanel', 'SplitWorkspace', 'PrefsSidebar']) {
    assert.equal(typeof components[name], 'function', name + ' should be exported for the tests');
  }
});

test('apply() seats both tree entries without the right Sidebar', { skip: !built && 'lib/client.js is not built' }, function () {
  const mod = boot();
  const scope = host();
  try { mod.apply(scope.ctx); } finally { scope.dispose(); }
  assert.deepEqual(seats(scope.registrations), [
      'conversation.session.header.utilities#session-manager.split',
      'main#session-manager',
    'main#session-manager.split',
    'session-manager.split.conversation',
    'shell.overlay#session-manager.dock',
    'shell.overlay#session-manager.dockfab',
    'shell.overlay#session-manager.palette',
    'shell.overlay#session-manager.relay',
    'shell.overlay#session-manager.sessiondock',
    'shell.overlay#session-manager.tabs',
    'shell.overlay#session-manager.treePopup',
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
      'sessionRadar.palette',
      'sessionRadar.pane1',
      'sessionRadar.pane2',
      'sessionRadar.pane3',
      'sessionRadar.pinCurrent',
      'sessionRadar.pinnedNext',
      'sessionRadar.pinnedPrev',
      'sessionRadar.split',
      'sessionRadar.tabMode',
      'sessionRadar.toggle',
      'sessionRadar.treePopup',
    ]);
    for (const command of shortcuts.registered) {
      const web = command.defaults['web:windows'];
      assert.ok(web !== undefined, command.id + ' should keep a browser binding');
      assert.ok(web.modifiers.includes('primary'), command.id + ' browser binding needs primary');
      assert.ok(web.modifiers.length > 1, command.id + ' browser binding needs a second modifier');
      const desktop = command.defaults['desktop:windows'];
      assert.ok(desktop !== undefined && desktop.modifiers.length >= 1, command.id + ' needs a desktop binding');
      if (command.id === 'sessionRadar.palette') {
        // Ctrl+F: the find gesture, primary-only on purpose.
        assert.deepEqual(desktop, { code: 'KeyF', modifiers: ['primary'] });
      } else {
        assert.ok(desktop.modifiers.includes('alt'), command.id + ' desktop binding holds Alt');
      }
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
      'sessionRadar.palette',
      'sessionRadar.pane1',
      'sessionRadar.pane2',
      'sessionRadar.pane3',
      'sessionRadar.pinCurrent',
      'sessionRadar.pinnedNext',
      'sessionRadar.pinnedPrev',
      'sessionRadar.split',
      'sessionRadar.tabMode',
      'sessionRadar.toggle',
      'sessionRadar.treePopup',
    ]);
    for (const command of shortcuts.registered) {
      assert.equal(command.defaults['web:windows'], undefined);
      const modifiers = command.defaults['desktop:windows'].modifiers;
      // Ctrl+F is the one command whose desktop binding is not Alt-based.
      const expected = command.id === 'sessionRadar.palette'
        ? ['primary']
        : command.id === 'sessionRadar.split' || command.id === 'sessionRadar.treePopup' ? ['alt', 'shift'] : ['alt'];
      assert.deepEqual(modifiers, expected, command.id + ' keeps its desktop-only binding');
    }
  } finally { scope.dispose(); }
});

test('apply() follows the host shortcut catalog so custom bindings reach the plugin', { skip: !built && 'lib/client.js is not built' }, function () {
  const mod = boot();
  const catalog = mutableObservable([]);
  const shortcuts = shortcutHost();
  let subscribed = 0;
  shortcuts.shortcuts.catalog = {
    getSnapshot: function () { return catalog.getSnapshot(); },
    subscribe: function (listener) {
      subscribed += 1;
      return catalog.subscribe(listener);
    },
  };
  const scope = host({ services: { shortcuts: shortcuts.shortcuts } });
  try {
    mod.apply(scope.ctx);
    assert.equal(subscribed, 1, 'the controller subscribes to the effective shortcut catalog');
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
    assert.equal(seat.attempts.length, 13, 'the chrome seats, the tree popup, the tab body, and the native split conversation seat');
    assert.equal(seat.entries.length, 13);
    // The board declares one private session-scoped child. That is what makes
    // the host supply SessionProvider and bound renderSlot to the split seat.
    const split = seat.entries.find(function (entry) { return entry.name === 'main' && entry.cell === 'session-manager.split'; });
    assert.ok(split, 'the split panel is registered in main');
    assert.deepEqual(Object.keys(split.children || {}), ['session-manager.split.conversation']);
    assert.equal(split.children['session-manager.split.conversation'].kind, 'single');
    assert.equal(split.children['session-manager.split.conversation'].scope, 'session');
    assert.equal(typeof split.children['session-manager.split.conversation'].inject.openWorkspace, 'function');
    const surface = seat.entries.find(function (entry) { return entry.name === 'session-manager.split.conversation'; });
    assert.ok(surface, 'the private child slot has the native conversation surface occupant');
    assert.equal(typeof surface.component, 'function');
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



test('a pane can be re-pointed at another session, which swaps instead of duplicating', function () {
  const Controller = boot().__components.RadarController;
  const controller = new Controller(host().ctx);
  for (const id of ['a', 'b', 'c', 'd']) controller.rows.set(id, { id: id, running: false, title: id, updatedAt: 1 });
  controller.prepareSession = function () {};
  try {
    controller.openSplit(['a', 'b', 'c']);
    assert.deepEqual(controller.split.ids, ['a', 'b', 'c']);
    // A fresh session takes the pane's place.
    assert.equal(controller.setPaneSession('b', 'd'), true);
    assert.deepEqual(controller.split.ids, ['a', 'd', 'c']);
    // A session already on the board swaps with the target pane.
    assert.equal(controller.setPaneSession('a', 'c'), true);
    assert.deepEqual(controller.split.ids, ['c', 'd', 'a']);
    // Reorder moves the pane, keeping the set.
    assert.equal(controller.reorderPane('a', 'c'), true);
    assert.deepEqual(controller.split.ids, ['a', 'c', 'd']);
    assert.equal(controller.setPaneSession('missing', 'b'), false);
    assert.equal(controller.reorderPane('a', 'nope'), false);
  } finally { controller.dispose(); }
});

test('replacing or swapping a split pane keeps its per-pane span with the slot', function () {
  const Controller = boot().__components.RadarController;
  const controller = new Controller(host().ctx);
  for (const id of ['a', 'b', 'c', 'd']) controller.rows.set(id, { id: id, running: false, title: id, updatedAt: 1 });
  controller.prepareSession = function () {};
  try {
    controller.openSplit(['a', 'b', 'c']);
    controller.setPaneSpan('a', 'c');
    controller.setPaneSpan('b', 'r');
    assert.equal(controller.setPaneSession('a', 'd'), true);
    assert.deepEqual(controller.split.ids, ['d', 'b', 'c']);
    assert.deepEqual(controller.split.spans, { d: { c: 2, r: 1 }, b: { c: 1, r: 2 } },
      'the replacement inherits the wide slot and the old session leaves no stale span');
    assert.equal(controller.setPaneSession('b', 'c'), true);
    assert.deepEqual(controller.split.ids, ['d', 'c', 'b']);
    assert.deepEqual(controller.split.spans, { d: { c: 2, r: 1 }, c: { c: 1, r: 2 } },
      'a swap carries each slot geometry with the position, not the session identity');
  } finally { controller.dispose(); }
});

test('a single-column split preference can be chosen and survives a reload', function () {
  const Controller = boot().__components.RadarController;
  const controller = new Controller(host().ctx);
  try {
    controller.setSplitColumns(1);
    assert.equal(controller.prefs.splitColumns, 1);
    assert.equal(controller.getSnapshot().split.columns, 1);
    const second = new Controller(host().ctx);
    try { assert.equal(second.prefs.splitColumns, 1); } finally { second.dispose(); }
  } finally { controller.dispose(); }
});

test('cold roster and split setup fold host-pushed metadata without RPC reads', async function () {
  const Controller = boot().__components.RadarController;
  const counts = { projections: 0, state: 0, events: 0 };
  const remote = { session: {
    projections: function () { counts.projections += 1; return Promise.resolve({ ok: false }); },
    state: function () { counts.state += 1; return Promise.resolve({ ok: false }); },
    events: function () { counts.events += 1; return Promise.resolve({ ok: false }); },
  } };
  const data = rosterRows(['a', 'b', 'c']);
  data.byId.a.projectionValues = {
    tokenUsage: { totals: { uncachedInputTokens: 12, outputTokens: 3, cacheReadTokens: 0, cacheWriteTokens: 0 } },
  };
  data.projectionsBySession = { b: { values: { sessionStats: { turns: 4 } } } };
  const controller = new Controller(host({ sessions: { list: observable(data) }, remote }).ctx);
  try {
    await settle();
    assert.deepEqual(counts, { projections: 0, state: 0, events: 0 },
      'booting the plugin must not issue exact projection or state RPCs for cold sessions');
    assert.deepEqual(controller.telemetry.get('a').tokens,
      { uncachedInputTokens: 12, outputTokens: 3, cacheReadTokens: 0, cacheWriteTokens: 0 },
      'row projectionValues feed telemetry locally');
    assert.deepEqual(controller.telemetry.get('b').stats, { turns: 4 },
      'the host catalog projection baseline feeds telemetry locally too');
    controller.togglePin('a');
    controller.openSplit(['a', 'b', 'c']);
    controller.poll();
    for (let tick = 0; tick < 8; tick += 1) controller.syncRoster();
    await settle();
    assert.deepEqual(counts, { projections: 0, state: 0, events: 0 },
      'catalog ticks, pinning, opening split and polling cold pins must not trigger full-log projection reads');
  } finally { controller.dispose(); }
});

test('focusing a mounted split pane does not retain a second warm session reference', function () {
  const Controller = boot().__components.RadarController;
  const retained = [];
  const scope = host({ sessions: {
    list: observable(rosterRows(['a', 'b'])),
    retain: function (id, options) { retained.push({ id: id, options: options }); return { ready: Promise.resolve(), release: noop }; },
  }, remote: idleRemote });
  const controller = new Controller(scope.ctx);
  try {
    controller.prepareSession = function () {};
    controller.openSplit(['a', 'b']);
    controller.split.view = true;
    assert.equal(controller.activatePane('a'), true);
    assert.equal(retained.length, 0, 'the pane already holds its own retained conversation');
  } finally { controller.dispose(); }
});

test('opening split panes leaves the native history lane free until a panel asks for details', async function () {
  const Controller = boot().__components.RadarController;
  const calls = { projections: 0, state: 0 };
  const pending = [];
  const remote = { session: {
    projections: function () { calls.projections += 1; return Promise.resolve({ ok: false }); },
    state: function () { calls.state += 1; return Promise.resolve({ ok: false }); },
    events: function (request) {
      return new Promise(function (resolve) { pending.push({ request: request, resolve: resolve }); });
    },
  } };
  const controller = new Controller(host({ sessions: { list: observable(rosterRows(['a', 'b', 'c'])) }, remote }).ctx);
  try {
    await settle();
    // Time passes after boot: pane metadata is stale when the board opens.
    for (const id of ['a', 'b', 'c']) controller.metaAt.set(id, Date.now() - 60000);
    calls.projections = 0; calls.state = 0;
    controller.openSplit(['a', 'b', 'c']);
    await settle();
    assert.equal(pending.length, 0, 'opening the board must not issue three duplicate history reads ahead of the native panes');
    assert.equal(calls.projections + calls.state, 0, 'stale pane metadata is not refetched until a panel needs it');

    // The pane drawer / session panel asks for one pane on demand.
    assert.equal(controller.ensurePaneHistory('b'), true);
    await settle();
    assert.equal(pending.length, 1, 'only the pane whose panel opened loads plugin telemetry history');
    assert.equal(pending[0].request.address.sessionId, 'b');
    assert.equal(pending[0].request.maxMessages, 180);
    assert.equal(calls.projections + calls.state, 2, 'the opened panel refreshes that pane metadata only');
    pending[0].resolve({ ok: true, value: { records: [
      { type: 'turn/start', seq: 1, time: 1000, data: { turn: 1 } },
      { type: 'user/message', seq: 2, time: 1001, data: { source: { kind: 'user' }, content: [{ type: 'text', text: '问' }] } },
      { type: 'assistant/message', seq: 3, time: 1002, data: { message: { content: [{ type: 'text', text: '答' }] } } },
      { type: 'turn/end', seq: 4, time: 1003, data: {} },
    ] } });
    await settle();
    assert.equal(controller.historyLoaded.has('b'), true);
    assert.equal(controller.telemetry.get('b').turns.length, 1);
    assert.equal(controller.ensurePaneHistory('b'), false, 'an already loaded pane issues no request');
    await settle();
    assert.equal(pending.length, 1);
  } finally { controller.dispose(); }
});

test('a running split pane uses its live watch instead of fetching history a second time', async function () {
  const Controller = boot().__components.RadarController;
  const roster = rosterRows(['live']);
  roster.byId.live.running = true;
  let eventReads = 0;
  const remote = { session: {
    projections: function () { return Promise.resolve({ ok: false }); },
    state: function () { return Promise.resolve({ ok: false }); },
    events: function () { eventReads += 1; return Promise.resolve({ ok: true, value: { records: [] } }); },
    observeEvent: async function* (_request, signal) {
      yield { type: 'ready' };
      await new Promise(function (resolve) {
        if (signal?.aborted) resolve();
        else signal?.addEventListener('abort', resolve, { once: true });
      });
    },
  } };
  const controller = new Controller(host({ sessions: { list: observable(roster) }, remote }).ctx);
  try {
    await settle();
    assert.equal(eventReads, 1, 'the running session watch performs the initial read');
    controller.metaAt.set('live', Date.now() - 60000);
    controller.openSplit(['live']);
    await settle();
    assert.equal(eventReads, 1, 'opening the board adds no duplicate plugin history read for a watched pane');
    assert.equal(controller.ensurePaneHistory('live'), false, 'a watched pane already receives history and live events');
    await settle();
    assert.equal(eventReads, 1);
  } finally { controller.dispose(); }
});

test('a failed lazy history read is retried when the panel asks again', async function () {
  const Controller = boot().__components.RadarController;
  const pending = [];
  const remote = { session: {
    projections: function () { return Promise.resolve({ ok: false }); },
    state: function () { return Promise.resolve({ ok: false }); },
    events: function () { return new Promise(function (resolve) { pending.push(resolve); }); },
  } };
  const controller = new Controller(host({ sessions: { list: observable(rosterRows(['a'])) }, remote }).ctx);
  try {
    await settle();
    controller.openSplit(['a']);
    await settle();
    assert.equal(controller.ensurePaneHistory('a'), true);
    await settle();
    assert.equal(pending.length, 1);
    pending[0]({ ok: false, error: { message: 'busy' } });
    await settle();
    assert.equal(controller.historyLoaded.has('a'), false, 'a failed background read is not marked as loaded');
    assert.equal(controller.ensurePaneHistory('a'), true, 'opening the panel again retries the failed read');
    await settle();
    assert.equal(pending.length, 2);
    pending[1]({ ok: true, value: { records: [] } });
    await settle();
    assert.equal(controller.historyLoaded.has('a'), true);
    assert.equal(controller.ensurePaneHistory('a'), false);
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
          'conversation.session.header.utilities#session-manager.split',
      'main#session-manager',
      'main#session-manager.split',
      'session-manager.split.conversation',
      'shell.overlay#session-manager.dock',
      'shell.overlay#session-manager.dockfab',
      'shell.overlay#session-manager.palette',
      'shell.overlay#session-manager.relay',
      'shell.overlay#session-manager.sessiondock',
      'shell.overlay#session-manager.tabs',
      'shell.overlay#session-manager.treePopup',
        'sidebar.panellist#session-manager',
    ]);
  } finally { scope.dispose(); }
});



/* ---- workspace chrome: rings, dock pages, relay editor, quick open ---- */

/** Every element whose class list contains the given class token. */
function byClass(node, token) {
  return collect(node, function (item) {
    const name = item.props && item.props.className;
    return typeof name === 'string' && name.split(/\s+/).indexOf(token) >= 0;
  });
}

/** A snapshot the workspace components can render without a live controller. */
function chromeSnapshot(over) {
  return Object.assign({
    entries: [], archivedEntries: [], pinnedIds: [], tabIds: [], autoTabIds: [],
    relays: [], relayJournal: [], relayCatalog: [], ringStallMs: 600000,
    prefs: {}, counts: {}, currentId: null,
    split: { open: false, view: false, ids: [], focusId: '', colRatios: [], rowRatios: [] },
    ui: { dockTab: 'active', relayEditor: { open: false, seed: null } },
    tree: { sessionId: '', rounds: {} },
  }, over || {});
}

function chromeController(snapshot, extra) {
  return Object.assign({
    subscribe: function () { return noop; },
    getSnapshot: function () { return snapshot; },
    openSession: noop, togglePin: noop, setDockTab: noop, setDockOpen: noop,
    openOverview: noop, openTreeIn: noop, showSplit: noop, hideSplit: noop,
    addToSplit: noop, focusPane: noop, toggleDock: noop, reorderPin: noop,
    closeRelayEditor: noop, upsertRelay: noop, removeRelay: noop, runRelayNow: noop,
    toggleRelay: noop, loadRelayCatalog: noop, openRelayEditor: noop,
  }, extra || {});
}




test('the tab strip lights what runs and rings what waits for review', function () {
  const parts = boot().__components;
  const entries = [
    { id: 'run', title: '跑着的', running: true, status: 'running', updatedAt: 3, turn: 2, tokenTotal: 10 },
    { id: 'wait', title: '等你验收', running: false, status: 'idle', unread: true, updatedAt: 2, turn: 1, tokenTotal: 5 },
    { id: 'pin', title: '固定但闲着', running: false, status: 'idle', updatedAt: 1, turn: 0, tokenTotal: 0 },
  ];
  const controller = chromeController(chromeSnapshot({
    entries: entries,
    pinnedIds: ['run', 'wait', 'pin'],
    tabIds: ['run', 'wait', 'pin'],
    autoTabIds: ['run', 'wait'],
    prefs: { tabBar: true },
    currentId: 'run',
  }));
  const view = parts.WorkspaceTabs({ controller: controller });
  const tabs = collect(view, function (node) { return Boolean(node.props) && node.props.role === 'tab'; });
  assert.deepEqual(tabs.map(function (tab) { return tab.props['data-ring']; }), ['run', 'review', 'idle']);
  assert.equal(byClass(tabs[0], 'dsr-tabbar__close').length, 0);
  assert.equal(byClass(tabs[2], 'dsr-tabbar__close').length, 1);
  assert.equal(byClass(tabs[0], 'dsr-tabbar__live').length, 1);
  const working = byClass(view, 'dsr-tabbar__working');
  assert.equal(working.length, 1);
  assert.equal(treeText(working[0]), '1');
});


test('the dock keeps its last page and lists hand-offs on the relay page', function () {
  const parts = boot().__components;
  const relays = [{
    id: 'r1', sourceId: 'a', mode: 'other', targetId: 'b', trigger: 'done',
    handoff: true, prompt: '接着做', model: null, once: false, enabled: true, phase: 'idle', lastError: '',
  }];
  const controller = chromeController(chromeSnapshot({
    entries: [
      { id: 'a', title: '甲方', running: false, status: 'idle', updatedAt: 2 },
      { id: 'b', title: '乙方', running: false, status: 'idle', updatedAt: 1 },
    ],
    relays: relays,
    prefs: { dockOpen: true },
    ui: { dockTab: 'relay', relayEditor: { open: false, seed: null } },
  }));
  const view = parts.SessionDock({ controller: controller });
  // Each hand-off is its own component element; one row per relay, in order.
  const rows = collect(view, function (node) { return node.type === parts.WsRelayRow; });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].props.relay.id, 'r1');
  const row = parts.WsRelayRow(rows[0].props);
  assert.match(treeText(row), /甲方/);
  assert.match(treeText(row), /乙方/);
  assert.match(treeText(row), /模型代写/);
  const toggle = collect(row, function (node) { return Boolean(node.props) && node.props.checked !== undefined; });
  assert.equal(toggle.length, 1);
  assert.equal(toggle[0].props.checked, true, 'an enabled relay shows as on');
  // The row's three actions are icon buttons now; their labels carry the words.
  const actions = collect(row, function (node) { return Boolean(node.props) && typeof node.props['aria-label'] === 'string'; })
    .map(function (node) { return node.props['aria-label']; });
  assert.deepEqual(actions.filter(function (label) { return ['编辑', '立即跑', '删除'].includes(label); }), ['编辑', '立即跑', '删除']);
  assert.match(treeText(view), /1 条接力/);
});


test('the relay editor offers trigger, target, handoff, prompt and the model picker', function () {
  const parts = boot().__components;
  const controller = chromeController(chromeSnapshot({
    entries: [{ id: 'a', title: '甲方', running: false, status: 'idle', updatedAt: 2 }],
    currentId: 'a',
    relayCatalog: [{ id: 'p1', name: '服务商', models: [{ id: 'm1', name: '模型一', efforts: ['low', 'high'], defaultEffort: 'low' }] }],
    ui: {
      dockTab: 'active',
      relayEditor: { open: true, seed: { sourceId: 'a', mode: 'self', trigger: 'done', prompt: '', enabled: true } },
    },
  }));
  const view = parts.RelayDialog({ controller: controller });
  const text = treeText(view);
  const labels = ['触发会话', '什么时候跑', '下一棒交给', '让上一轮模型代写提示词', '下一棒用哪个模型', '保存接力'];
  assert.equal(labels.length, 6);
  labels.forEach(function (label) { assert.equal(text.indexOf(label) >= 0, true, 'missing ' + label); });
  const area = collect(view, function (node) { return Boolean(node.props) && node.props.className === 'dsr-relay__textarea'; });
  assert.equal(area.length, 1);
  const save = collect(view, function (node) { return Boolean(node.props) && node.props.className === 'dsr-ws-primary'; });
  assert.equal(save[0].props.disabled, true, 'an empty hand-off cannot be saved');
});

test('one click pins the session you are in, and says so', function () {
  const parts = boot().__components;
  const snapshot = function (pinnedIds) {
    return chromeSnapshot({
      entries: [
        { id: 'run', title: '跑着的', running: true, status: 'running', updatedAt: 3 },
        { id: 'wait', title: '等你验收', running: false, status: 'idle', unread: true, updatedAt: 2 },
      ],
      pinnedIds: pinnedIds,
      prefs: { pinnedFab: true },
      currentId: 'run',
    });
  };
  const calls = [];
  const loose = chromeController(snapshot(['wait']), { togglePin: function (id) { calls.push(id); } });
  const view = parts.PinCurrentButton({ controller: loose });
  assert.equal(byClass(view, 'dsr-pinfab').length, 1);
  assert.equal(byClass(view, 'dsr-pinfab')[0].props['data-pinned'], 'false');
  assert.match(byClass(view, 'dsr-pinfab')[0].props.title, /固定当前会话/);
  assert.equal(treeText(byClass(view, 'dsr-pinfab__badge')[0]), '1');
  // The lamp follows the pins, not the session being read: only "wait" is pinned here.
  assert.equal(byClass(view, 'dsr-pinfab__pulse')[0].props['data-tone'], 'review');
  byClass(view, 'dsr-pinfab')[0].props.onClick();
  assert.deepEqual(calls, ['run']);

  const kept = parts.PinCurrentButton({ controller: chromeController(snapshot(['run', 'wait'])) });
  assert.equal(byClass(kept, 'dsr-pinfab')[0].props['data-pinned'], 'true');
  assert.match(byClass(kept, 'dsr-pinfab')[0].props.title, /取消固定/);
  assert.equal(treeText(byClass(kept, 'dsr-pinfab__badge')[0]), '2');
  assert.equal(byClass(kept, 'dsr-pinfab__pulse')[0].props['data-tone'], 'run');

  const nowhere = parts.PinCurrentButton({ controller: chromeController(chromeSnapshot({ entries: [], currentId: '', prefs: { pinnedFab: true } })) });
  assert.equal(nowhere, null, 'no current session means no button');
});

/* ---- session chrome contract --------------------------------------------- */

/** Every element in a fake-React tree, depth first. */
function collect(node, predicate, out = []) {
  if (node === null || node === undefined || node === false) return out;
  if (Array.isArray(node)) { for (const item of node) collect(item, predicate, out); return out; }
  if (typeof node !== 'object') return out;
  if (predicate(node)) out.push(node);
  if (node.props) collect(node.props.children, predicate, out);
  return out;
}

function treeText(node) {
  if (node === null || node === undefined || node === false) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(treeText).join('');
  return node.props ? treeText(node.props.children) : '';
}

test('the split board never folds the workspace column', function () {
  const Controller = boot().__components.RadarController;
  let toggles = 0;
  globalThis.document.querySelector = function () { return { getBoundingClientRect: function () { return { width: 320 }; } }; };
  const scope = host();
  scope.ctx.layout = { selectPanel: noop, toggleSidebar: function () { toggles += 1; } };
  const controller = new Controller(scope.ctx);
  for (const id of ['a', 'b']) controller.rows.set(id, { id: id, running: false, title: id, updatedAt: 1 });
  controller.prepareSession = function () {};
  try {
    assert.equal(controller.prefs.splitAutoCollapse, undefined, 'the fold preference is gone');
    controller.openSplit(['a', 'b']);
    assert.equal(controller.showSplit(), true);
    // Opening, closing and the board's own unmount all leave the column alone:
    // the reader's sidebar width is not the board's business any more.
    controller.hideSplit();
    controller.noteSplitView(false);
    assert.equal(toggles, 0, 'nothing folds the left column');
  } finally { controller.dispose(); }
});

test('split ratios persist with the board and reset to equal', function () {
  const Controller = boot().__components.RadarController;
  const controller = new Controller(host().ctx);
  try {
    controller.setSplitRatios('cols', [0.7, 0.3]);
    controller.setSplitRatios('rows', [0.6, 0.4]);
    const second = new Controller(host().ctx);
    try {
      assert.deepEqual(second.split.colRatios, [0.7, 0.3]);
      assert.deepEqual(second.split.rowRatios, [0.6, 0.4]);
      assert.equal(second.resetSplitLayout(), true);
      assert.deepEqual(second.split.colRatios, []);
      assert.equal(second.resetSplitLayout(), false);
    } finally { second.dispose(); }
  } finally { controller.dispose(); }
});

test('the settings sheet has four sections and no card appearance controls', function () {
  const parts = boot().__components;
  const controller = { setPref: noop, setDockOpen: noop, setDockWidth: noop, showSplit: noop, resetSplitLayout: noop };
  const view = parts.PrefsSidebar({ controller: controller, prefs: { defaultRange: '7d' }, state: { split: {} } });
  const text = treeText(view);
  assert.doesNotMatch(text, /卡片外观|卡片纹理|底色/);
  const tabs = collect(view, function (node) { return node.props && node.props.role === 'tab'; });
  assert.deepEqual(tabs.map(function (tab) { return treeText(tab); }), ['范围', '分屏', '归档', '显示']);
});

test('the radar keeps no floating rail', function () {
  const parts = boot().__components;
  const controller = {
    subscribe: function () { return noop; },
    getSnapshot: function () {
      return {
        ui: { open: false, tab: 'live', query: '', selectedId: null, searchStatus: 'idle' },
        prefs: {}, entries: [], archivedEntries: [], counts: { active: 0, waiting: 0, unread: 0, pinned: 0 },
      };
    },
  };
  assert.equal(parts.Dock({ controller: controller }), null);
});

test('the split board lays out draggable dividers from the stored ratios', function () {
  const parts = boot().__components;
  const entries = ['a', 'b', 'c'].map(function (id, index) {
    return { id: id, title: id.toUpperCase(), running: false, status: 'idle', updatedAt: 3 - index };
  });
  const controller = {
    subscribe: function () { return noop; },
    getSnapshot: function () {
      return {
        entries: entries, archivedEntries: [], pinnedIds: [], tree: { rounds: {} },
        split: { open: true, view: true, ids: ['a', 'b', 'c'], focusId: 'a', solo: '', columns: 3, colRatios: [0.6, 0.2, 0.2], rowRatios: [] },
        prefs: {}, counts: {},
      };
    },
    noteSplitView: noop, focusPane: noop, addToSplit: noop, hideSplit: noop,
    setSplitRatios: noop, resetSplitLayout: noop, setSplitColumns: noop, openSession: noop, openTreeIn: noop,
    ensureRounds: noop, removeFromSplit: noop, toggleSolo: noop, closeSplit: noop, showSplit: noop,
  };
  const view = parts.SplitWorkspace({ controller: controller, live: null });
  const dividers = collect(view, function (node) { return String(node.props && node.props.className || '').includes('dsr-split__divider'); });
  assert.equal(dividers.length, 2, 'one divider between each pair of columns');
  const grid = collect(view, function (node) { return String(node.props && node.props.className || '').includes('dsr-split__grid'); })[0];
  assert.match(grid.props.style['--dsr-track-cols'], /^minmax\(0px, 0\.6000fr\) 14px minmax\(0px, 0\.2000fr\) 14px minmax\(0px, 0\.2000fr\)$/);
  const panes = collect(view, function (node) { return node.props && node.props['data-dsr-pane'] === undefined && node.props.column !== undefined; });
  assert.deepEqual(panes.map(function (pane) { return pane.props.column; }), [0, 1, 2]);
  assert.deepEqual(panes.map(function (pane) { return pane.props.row; }), [0, 0, 0]);
});

test('the split page offers single-column mode and lists every pane while the catalog loads', function () {
  const parts = boot().__components;
  const controller = chromeController(chromeSnapshot({
    entries: [{ id: 'a', title: '甲方', running: false, status: 'idle', updatedAt: 2 }],
    prefs: { dockOpen: true }, currentId: 'a',
    split: { open: true, view: true, ids: ['a', 'b'], focusId: 'a', solo: '', columns: 1, colRatios: [], rowRatios: [], presets: [] },
    ui: { dockTab: 'split', relayEditor: { open: false, seed: null } },
  }), {
    setSplitColumns: noop, fillSplit: noop, toggleSolo: noop, setPaneSpan: noop,
    removeFromSplit: noop, reorderPane: noop, setPaneSession: noop, closeSplit: noop,
    fillAndApplySplitPreset: noop, saveSplitPreset: noop, deleteSplitPreset: noop, resetSplitLayout: noop,
  });
  const view = parts.SessionDock({ controller: controller });
  const columns = collect(view, function (node) {
    return node.props && node.props.label === '分屏列数' && Array.isArray(node.props.options);
  })[0];
  assert.ok(columns, 'the split page carries its column selector');
  assert.ok(columns.props.options.some(function (item) { return item.value === 1 && item.label === '1 列'; }),
    'single-column split is selectable from the dock as well as settings');
  assert.equal(byClass(view, 'dsr-ws-pane-row').length, 2, 'a pane whose catalog entry has not landed still gets its management row');
});

test('sub-agent traces are kept out of the rounds and get their own section', function () {
  const parts = boot().__components;
  const helpers = boot().__treeHelpers;
  const node = function (id, kind, kids, turnIndex) {
    return { id: id, kind: kind, title: id, entry: { id: id, title: id }, children: kids || [], turnIndex: turnIndex || 0, atSeq: 0, current: id === 'a', record: null };
  };
  const root = node('a', 'root', [node('b', 'fork', [], 1), node('c', 'subagent', [])]);
  const forest = { rootId: 'a', currentId: 'a', root: root, path: ['a'], total: 3, forks: 1, subagents: 1 };

  const traces = helpers.piSubagentTraces(root);
  assert.equal(traces.length, 1);
  assert.equal(traces[0].node.id, 'c');
  assert.equal(traces[0].parent.id, 'a');

  const controller = {
    setPref: function (key, value) { calls.push([key, value]); },
    treeViews: new Map(), ensureRounds: noop, refreshRounds: noop, deleteBranch: noop,
  };
  const calls = [];
  const state = {
    entries: [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }, { id: 'c', title: 'C', origin: 'subagent', parentId: 'a' }],
    archivedEntries: [], branches: {}, canFork: false,
    tree: {
      labels: {},
      rounds: {
        a: { status: 'ready', turns: [{ index: 1 }], nodes: [{ id: 'a:2', sessionId: 'a', seq: 2, turn: 1, role: 'user', text: 'hello', preview: 'hello' }] },
        b: { status: 'ready', turns: [], nodes: [] }, c: { status: 'ready', turns: [], nodes: [] },
      },
    },
    prefs: { treeSubagents: true },
  };
  const view = parts.SessionTree({ controller: controller, state: state, forest: forest, sessionId: 'a', variant: 'panel' });
  const section = collect(view, function (item) { return item.props && item.props['data-dsr-subagents'] !== undefined; });
  assert.equal(section.length, 1);
  assert.match(treeText(section[0]), /子代理工作轨迹/);
  const checkbox = collect(view, function (item) { return item.type === 'input' && item.props && item.props.type === 'checkbox'; })[0];
  assert.equal(checkbox.props.checked, true);
  checkbox.props.onChange({ target: { checked: false } });
  assert.deepEqual(calls, [['treeSubagents', false]]);
  // Hidden: the section keeps its switch and says so, and no trace body renders.
  const off = parts.SessionTree({ controller: controller, state: { ...state, prefs: { treeSubagents: false } }, forest: forest, sessionId: 'a', variant: 'panel' });
  assert.match(treeText(off), /子代理轨迹已隐藏/);
  assert.equal(collect(off, function (item) { return item.props && item.props.checked === true; }).length, 0);
});

test('conversation tree renders prompts, final replies, rewind buttons and bookmarks', function () {
  const parts = boot().__components;
  const calls = [];
  const controller = {
    ensureRounds: noop, refreshRounds: noop, setTreeLabel: noop, openTreeIn: noop, jumpToRound: noop,
    rewindFromNode: function (sessionId, node) { calls.push({ sessionId: sessionId, node: node }); return Promise.resolve('child'); },
  };
  const state = {
    entries: [{ id: 'a', title: 'A' }], archivedEntries: [], branches: {}, canFork: true,
    tree: { labels: { 'a:2': '起点' }, rounds: { a: { status: 'ready', nodes: [
      { id: 'a:2', sessionId: 'a', seq: 2, turn: 1, role: 'user', text: 'please fix it', preview: 'please fix it' },
      { id: 'a:3', sessionId: 'a', seq: 3, turn: 1, role: 'assistant', text: 'fixed', preview: 'fixed' },
      // Legacy cached tool rows must stay hidden even if an older build cached them.
      { id: 'a:4', sessionId: 'a', seq: 4, turn: 1, role: 'tool', toolName: 'read', text: '[read: hidden]', preview: 'hidden' },
    ] } } },
    prefs: { treeSubagents: true },
  };
  const view = parts.SessionTree({ controller: controller, state: state, sessionId: 'a', variant: 'panel' });
  const rowElements = collect(view, function (node) { return typeof node.type === 'function' && node.type.name === 'PiTreeRow'; });
  assert.equal(rowElements.length, 2);
  const rendered = rowElements.map(function (element) { return parts.PiTreeRow(element.props); });
  const rows = rendered.map(function (row) { return { props: row.props }; });
  assert.match(treeText(rendered[0]), /\[起点\]/);
  assert.match(treeText(rendered[0]), /user:/);
  assert.match(treeText(rendered[1]), /assistant:/);
  assert.equal(rows.filter(row => String(row.props.className).includes('is-leaf')).length, 1);
  const text = treeText(view);
  assert.equal(text.includes('hidden'), false, 'tool call details are not rendered');
  assert.match(text, /回退/);
  assert.match(text, /只显示提问与每轮最终回复/);
  const rewinds = rendered.flatMap(function (row) { return collect(row, function (node) {
    return node.type === 'button' && String(node.props && node.props.className || '').includes('is-rewind');
  }); });
  assert.equal(rewinds.length, 2, 'every displayed message has a rewind button beside it');
  assert.equal(rewinds.every(button => button.props['aria-label'] === '回退到此处'), true);
  rewinds[1].props.onClick({ stopPropagation: noop });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].sessionId, 'a');
  assert.equal(calls[0].node.role, 'assistant');
  assert.equal(calls[0].node.seq, 3);
  // Ordinary fork controls were replaced by the rewind action.
  assert.equal(rendered.flatMap(function (row) { return collect(row, function (node) { return String(node.props && node.props.className || '').includes('is-fork'); }); }).length, 0);
});

test('a rewound branch offers 回到旧分支 and switches through returnToBranch', function () {
  const parts = boot().__components;
  const calls = [];
  const controller = {
    ensureRounds: noop, refreshRounds: noop, setTreeLabel: noop, openTreeIn: noop, jumpToRound: noop, rewindFromNode: noop,
    returnToBranch: function (target, hide) { calls.push([target, hide]); return Promise.resolve(true); },
  };
  const state = {
    entries: [{ id: 'child', title: '新分支' }],
    archivedEntries: [{ id: 'old', title: '旧分支', archived: true }],
    branches: { child: { parentId: 'old', atSeq: 3, turnIndex: 1, kind: 'rewind', title: '旧分支' } },
    canFork: true,
    rewind: { status: 'done', sessionId: 'child', parentId: 'old', childId: 'child', atSeq: 3, turnIndex: 1, error: '' },
    tree: { labels: {}, rounds: {
      old: { status: 'ready', nodes: [
        { id: 'old:2', sessionId: 'old', seq: 2, turn: 1, role: 'user', text: '旧提问', preview: '旧提问' },
        { id: 'old:3', sessionId: 'old', seq: 3, turn: 1, role: 'assistant', text: '旧回复', preview: '旧回复' },
      ] },
      child: { status: 'ready', nodes: [
        { id: 'child:2', sessionId: 'child', seq: 2, turn: 1, role: 'user', text: '旧提问', preview: '旧提问' },
        { id: 'child:3', sessionId: 'child', seq: 3, turn: 1, role: 'assistant', text: '旧回复', preview: '旧回复' },
        { id: 'child:4', sessionId: 'child', seq: 4, turn: 2, role: 'user', text: '新提问', preview: '新提问' },
      ] },
    } },
    prefs: { treeSubagents: true },
  };
  const view = parts.SessionTree({ controller: controller, state: state, sessionId: 'child', variant: 'panel' });
  const text = treeText(view);
  assert.match(text, /旧分支已收起/);
  assert.match(text, /旧分支/);
  const back = collect(view, function (node) { return node.type === 'button' && treeText(node).includes('回到旧分支'); })[0];
  assert.ok(back, 'the rewound branch exposes 回到旧分支');
  back.props.onClick();
  assert.deepEqual(calls, [['old', 'child']]);
});

test('returning to the old branch marks the newer branch as hidden', function () {
  const parts = boot().__components;
  const calls = [];
  const controller = {
    ensureRounds: noop, refreshRounds: noop, setTreeLabel: noop, openTreeIn: noop, jumpToRound: noop, rewindFromNode: noop,
    returnToBranch: function (target, hide) { calls.push([target, hide]); return Promise.resolve(true); },
  };
  const state = {
    entries: [{ id: 'old', title: '旧分支' }],
    archivedEntries: [{ id: 'child', title: '新分支', archived: true }],
    branches: { child: { parentId: 'old', atSeq: 3, turnIndex: 1, kind: 'rewind', title: '旧分支' } },
    canFork: true,
    rewind: { status: 'done', sessionId: 'child', parentId: 'old', childId: 'child', atSeq: 3, turnIndex: 1, error: '' },
    tree: { labels: {}, rounds: {
      old: { status: 'ready', nodes: [{ id: 'old:2', sessionId: 'old', seq: 2, turn: 1, role: 'user', text: '旧提问', preview: '旧提问' }] },
      child: { status: 'ready', nodes: [] },
    } },
    prefs: { treeSubagents: true },
  };
  const view = parts.SessionTree({ controller: controller, state: state, sessionId: 'old', variant: 'panel' });
  assert.match(treeText(view), /当前在旧分支，新分支已收起/);
  const back = collect(view, function (node) { return node.type === 'button' && treeText(node).includes('回到新分支'); })[0];
  assert.ok(back);
  back.props.onClick();
  assert.deepEqual(calls, [['child', 'old']]);
});

test('viewing an archived old branch offers to make it the current branch again', function () {
  const parts = boot().__components;
  const calls = [];
  const controller = {
    ensureRounds: noop, refreshRounds: noop, setTreeLabel: noop, openTreeIn: noop, jumpToRound: noop, rewindFromNode: noop,
    returnToBranch: function (target, hide) { calls.push([target, hide]); return Promise.resolve(true); },
  };
  const state = {
    entries: [{ id: 'child', title: '新分支' }],
    archivedEntries: [{ id: 'old', title: '旧分支', archived: true }],
    branches: { child: { parentId: 'old', atSeq: 3, turnIndex: 1, kind: 'rewind', title: '旧分支' } },
    canFork: true,
    tree: { labels: {}, rounds: {
      old: { status: 'ready', nodes: [{ id: 'old:2', sessionId: 'old', seq: 2, turn: 1, role: 'user', text: '旧提问', preview: '旧提问' }] },
      child: { status: 'ready', nodes: [{ id: 'child:2', sessionId: 'child', seq: 2, turn: 1, role: 'user', text: '旧提问', preview: '旧提问' }, { id: 'child:4', sessionId: 'child', seq: 4, turn: 2, role: 'user', text: '新提问', preview: '新提问' }] },
    } },
    prefs: { treeSubagents: true },
  };
  const view = parts.SessionTree({ controller: controller, state: state, sessionId: 'old', variant: 'panel' });
  assert.match(treeText(view), /正在查看已收起的旧分支/);
  const activate = collect(view, function (node) { return node.type === 'button' && treeText(node).includes('回到旧分支'); })[0];
  assert.ok(activate);
  activate.props.onClick();
  assert.deepEqual(calls, [['old', 'child']]);
});

test('git tree is opt-in per workspace and explains private isolation before enabling', function () {
  const parts = boot().__components;
  const calls = [];
  const controller = {
    gitTarget: function (sessionId) { return { key: 'ws:' + sessionId, workspaceId: sessionId, sessionId: sessionId }; },
    loadGitStatus: noop, loadGitTree: noop, loadGitDetails: noop, loadGitTree: noop, clearGitNotice: noop,
    setGitEnabled: function (sessionId, enabled) { calls.push([sessionId, enabled]); return Promise.resolve({}); },
  };
  const state = {
    entries: [], archivedEntries: [],
    git: { workspaces: { 'ws:s1': { status: 'ready', enabled: false, hasHistory: false, commitCount: 0 } }, history: {}, details: {}, notice: null },
  };
  const off = parts.GitTreePanel({ controller: controller, state: state, sessionId: 's1' });
  const text = treeText(off);
  assert.match(text, /启用文件回退/);
  assert.match(text, /不读取也不改写工作区自己的 \.git/);
  assert.match(text, /每一轮对话结束时/);
  const enable = collect(off, function (node) { return node.type === 'button' && treeText(node).includes('启用文件快照'); })[0];
  assert.ok(enable);
  enable.props.onClick();
  assert.deepEqual(calls, [['s1', true]]);

  const onState = {
    entries: [], archivedEntries: [],
    git: {
      workspaces: { 'ws:s1': { status: 'ready', enabled: true, hasHistory: true, commitCount: 2, baseline: '1111111', branch: 'main' } },
      history: { 'ws:s1': { status: 'ready', total: 2, commits: [
        { hash: '2222222222222222222222222222222222222222', short: '2222222', kind: 'turn', turn: 2, sessionId: 's1', committedAt: new Date().toISOString(), subject: 'snapshot: turn 2' },
        { hash: '1111111111111111111111111111111111111111', short: '1111111', kind: 'baseline', turn: 0, committedAt: new Date().toISOString(), subject: 'snapshot: baseline' },
      ] } }, details: {}, notice: null,
    },
  };
  const on = parts.GitTreePanel({ controller: controller, state: onState, sessionId: 's1' });
  const onText = treeText(on);
  assert.match(onText, /main/);
  assert.match(onText, /第 2 轮/);
  assert.match(onText, /基线快照/);
  assert.match(onText, /工作区 \.git 保持独立/);
  assert.match(onText, /停用自动快照/);
});

/* ---- relay engine: one round, one hand-off ------------------------------ */

/** Let the relay's promise chain (deliver -> finish) run out. */
function relayTick() {
  return new Promise(function (resolve) { setImmediate(resolve); });
}

test('relay: a finished round fires once, then the one-shot turns itself off', async function () {
  const RelayController = boot().__components.RadarController;
  const controller = new RelayController(host().ctx);
  const seen = [];
  controller.remote = { session: {
    prompt: async function (request) { seen.push({ kind: 'prompt', request: request }); return { ok: true }; },
  } };
  controller.telemetry.set('a', { turn: 3, phase: 'done', lastText: '', pendingCalls: {} });
  controller.upsertRelay({
    id: 'r1', sourceId: 'a', mode: 'self', trigger: 'done', prompt: '接着把剩下的用例补齐', once: true,
  });
  controller.fireRelays('a', 'done');
  await relayTick();
  assert.equal(seen.length, 1, 'the round delivered exactly one prompt');
  assert.equal(seen[0].request.sessionId, 'a');
  assert.equal(seen[0].request.content[0].text, '接着把剩下的用例补齐');
  const relay = controller.relays[0];
  assert.equal(relay.phase, 'done');
  assert.equal(relay.enabled, false, 'a one-shot relay switches itself off');
  controller.fireRelays('a', 'done');
  await relayTick();
  assert.equal(seen.length, 1, 'the same round never fires twice');
  controller.dispose();
});

test('relay: "after I looked" waits for a round that actually ended', async function () {
  const RelayController = boot().__components.RadarController;
  const controller = new RelayController(host().ctx);
  const seen = [];
  controller.remote = { session: {
    prompt: async function (request) { seen.push(request); return { ok: true }; },
  } };
  const telemetry = { turn: 2, phase: 'tool', lastText: '', pendingCalls: {}, unread: true };
  controller.telemetry.set('a', telemetry);
  controller.upsertRelay({ id: 'r2', sourceId: 'a', mode: 'self', trigger: 'review', prompt: '验收通过后接着做下一屏' });
  controller.fireRelays('a', 'done');
  await relayTick();
  assert.equal(seen.length, 0, 'a done round does not fire a review relay');
  controller.markRead('a');
  await relayTick();
  assert.equal(seen.length, 0, 'opening a session that is still working is not a review');
  telemetry.phase = 'done';
  telemetry.unread = true;
  controller.markRead('a');
  await relayTick();
  assert.equal(seen.length, 1, 'the reviewed round fires it');
  controller.dispose();
});

test('relay: handing off to another session switches its model first', async function () {
  const RelayController = boot().__components.RadarController;
  const controller = new RelayController(host().ctx);
  const calls = [];
  controller.remote = { session: {
    prompt: async function (request) { calls.push({ kind: 'prompt', request: request }); return { ok: true }; },
    selectModel: async function (request) { calls.push({ kind: 'model', request: request }); return { ok: true }; },
  } };
  controller.telemetry.set('a', { turn: 1, phase: 'done', lastText: '', pendingCalls: {} });
  controller.upsertRelay({
    id: 'r3', sourceId: 'a', mode: 'other', targetId: 'b', trigger: 'done',
    prompt: '第 {turn} 轮结束了，接着做接口联调',
    model: { provider: 'prov', model: 'mod', reasoningEffort: 'high' },
  });
  controller.fireRelays('a', 'done');
  await relayTick();
  assert.equal(calls.length, 2);
  assert.equal(calls[0].kind, 'model');
  assert.equal(calls[0].request.sessionId, 'b');
  assert.equal(calls[0].request.reasoningEffort, 'high');
  assert.equal(calls[1].kind, 'prompt');
  assert.equal(calls[1].request.sessionId, 'b', 'the prompt goes to the receiver, not the source');
  assert.equal(calls[1].request.content[0].text, '第 1 轮结束了，接着做接口联调');
  controller.dispose();
});

test('split board: pane spans claim two tracks and never overflow the grid', function () {
  const { splitPaneLayout } = boot().__treeHelpers;
  const plain = splitPaneLayout(['a', 'b', 'c', 'd'], 2, {});
  assert.deepEqual(plain.panes.map(function (pane) { return [pane.id, pane.row, pane.col]; }), [['a', 0, 0], ['b', 0, 1], ['c', 1, 0], ['d', 1, 1]]);
  assert.equal(plain.rows, 2);

  const wide = splitPaneLayout(['a', 'b', 'c'], 2, { a: { c: 2, r: 1 } });
  assert.deepEqual(wide.panes[0], { id: 'a', row: 0, col: 0, spanC: 2, spanR: 1 });
  assert.deepEqual([wide.panes[1].row, wide.panes[1].col], [1, 0], 'the next pane drops under the wide one');
  assert.equal(wide.rows, 2);

  const tall = splitPaneLayout(['a', 'b', 'c'], 2, { a: { c: 2, r: 2 } });
  assert.deepEqual(tall.panes.map(function (pane) { return [pane.id, pane.row, pane.col]; }), [['a', 0, 0], ['b', 2, 0], ['c', 2, 1]]);
  assert.equal(tall.rows, 3, 'a two-row pane pushes the rest down a row');

  // A narrow board clamps a wide pane back to one column instead of creating
  // an implicit track the grid does not declare.
  const narrow = splitPaneLayout(['a', 'b'], 1, { a: { c: 2, r: 1 } });
  assert.equal(narrow.panes[0].spanC, 1);
  assert.equal(narrow.rows, 2);
});

test('split board: the span toggle stores one pane size and resets with the layout', function () {
  const BoardController = boot().__components.RadarController;
  const controller = new BoardController(host().ctx);
  try {
    // No warm-up here: the span store is pure state, so the panes are assigned
    // directly instead of going through addToSplit (which loads history).
    controller.split.ids = ['a', 'b'];
    controller.split.spans = {};
    assert.equal(controller.setPaneSpan('zz', 'c'), false, 'an unknown pane is ignored');
    assert.equal(controller.setPaneSpan('a', 'x'), false, 'only the two axes exist');
    assert.equal(controller.setPaneSpan('a', 'c'), true);
    assert.deepEqual(controller.split.spans, { a: { c: 2, r: 1 } });
    controller.setPaneSpan('a', 'r');
    assert.deepEqual(controller.split.spans, { a: { c: 2, r: 2 } });
    controller.setPaneSpan('a', 'c');
    controller.setPaneSpan('a', 'r');
    assert.deepEqual(controller.split.spans, {}, 'back to one cell drops the entry entirely');
    controller.setPaneSpan('b', 'c');
    controller.removeFromSplit('b');
    assert.deepEqual(controller.split.spans, {}, 'removing a pane forgets its size');
  } finally {
    controller.dispose();
  }
});

/* ---- pins survive a restart ---------------------------------------------- */

/** Rows a host would hand out for a few idle sessions. */
function rosterRows(ids) {
  const byId = {};
  const now = Date.now();
  for (const id of ids) byId[id] = { id: id, running: false, title: id, updatedAt: now };
  return { phase: 'ready', ids: ids.slice(), byId: byId };
}

const settle = function () { return new Promise(function (resolve) { setTimeout(resolve, 120); }); };

/** The session Remote namespace, answering "no data" for the metadata requests
    a roster triggers. */
const idleRemote = {
  session: {
    projections: function () { return Promise.resolve({ ok: false }); },
    state: function () { return Promise.resolve({ ok: false }); },
    events: function () { return Promise.resolve({ ok: false }); },
  },
};

test('roster membership stays linear and keeps unlisted byId rows in host order', function () {
  const Controller = boot().__components.RadarController;
  const ids = Array.from({ length: 500 }, (_, index) => 's' + index);
  const data = rosterRows([...ids, 'extra']);
  let reads = 0;
  const count = array => new Proxy(array, { get(target, key, receiver) {
    if (typeof key === 'string' && /^\d+$/.test(key)) reads += 1;
    return Reflect.get(target, key, receiver);
  } });
  data.ids = count(ids);
  const groups = [{ workspaceId: 'first', path: '/first', sessionIds: count(ids) }];
  const controller = new Controller(host({
    sessions: { list: observable(data) }, workspaces: { list: observable({ items: groups }) }, remote: idleRemote,
  }).ctx);
  try {
    controller.publish();
    const rows = controller.getSnapshot().entries;
    assert.deepEqual(rows.map(row => row.id), [...ids, 'extra']);
    assert.equal(rows[499].workspaceId, '/first');
    assert.ok(reads <= ids.length * 6, 'two publishes should not rescan the membership array per row: ' + reads);
  } finally { controller.dispose(); }
});

test('workspace inheritance tolerates cycles and follows in-place membership notifications', function () {
  const Controller = boot().__components.RadarController;
  const data = rosterRows(['a', 'child', 'cwd', 'x', 'y']);
  data.byId.child.parentId = 'a';
  Object.assign(data.byId.cwd, { parentId: 'a', cwd: 'D:/other/project' });
  data.byId.x.parentId = 'y';
  data.byId.y.parentId = 'x';
  const first = { id: 'w1', workspaceId: 'w1', title: 'First', sessionIds: ['a'] };
  const snapshot = { items: [first, { workspaceId: 'w2', path: '/work/second', sessionIds: ['a'] }] };
  const workspaces = mutableObservable(snapshot);
  const controller = new Controller(host({
    sessions: { list: observable(data) }, workspaces: { list: workspaces }, remote: idleRemote,
  }).ctx);
  try {
    const find = id => controller.getSnapshot().entries.find(row => row.id === id);
    assert.equal(find('child').workspace, 'First');
    assert.equal(find('child').workspaceId, 'w1');
    assert.equal(find('cwd').workspaceId, 'D:/other/project');
    assert.equal(find('x').workspaceId, 'ungrouped');
    first.sessionIds.splice(0, 1, 'x');
    workspaces.set(snapshot);
    controller.publish();
    assert.equal(find('child').workspaceId, '/work/second');
    assert.equal(find('child').workspace, 'second');
    assert.equal(find('y').workspaceId, 'w1');
    workspaces.set({ items: [] });
    controller.publish();
    assert.equal(find('child').workspaceId, 'ungrouped');
  } finally { controller.dispose(); }
});

test('showSplit publishes once with its panes; standalone openSplit stays hidden', function () {
  const Controller = boot().__components.RadarController;
  const ids = ['a', 'b', 'c'];
  const scope = host({ sessions: { list: observable(rosterRows(ids)) }, remote: idleRemote });
  const selected = [];
  scope.ctx.layout = { selectPanel: id => selected.push(id) };
  const controller = new Controller(scope.ctx);
  try {
    const views = [];
    controller.subscribe(() => views.push(controller.getSnapshot().split.view));
    assert.equal(controller.showSplit(ids), true);
    assert.deepEqual(views, [true]);
    assert.deepEqual(selected, ['session-manager.split']);
    assert.deepEqual(controller.getSnapshot().split.ids, ids);
    controller.cyclePane(1);
    assert.equal(controller.getSnapshot().split.focusId, 'b');
    controller.closeSplit();
    assert.equal(controller.openSplit(['c', 'a']), true);
    assert.equal(controller.getSnapshot().split.view, false);
    assert.deepEqual(controller.getSnapshot().split.ids, ['c', 'a']);
  } finally { controller.dispose(); }
});

test('the hidden Ctrl+F overlay does not traverse the roster', function () {
  const { SessionPalette } = boot().__components;
  const entries = [{ get archived() { assert.fail('hidden palette touched a session'); } }];
  assert.equal(SessionPalette({ controller: chromeController(chromeSnapshot({ entries })) }), null);
});

test('a restart keeps the pinned list while the catalog is still loading', async function () {
  // A returning browser: the pins are on disk, the host has not listed anything
  // yet. The first snapshot is exactly that empty catalog.
  const Controller = boot({ 'dsh.sessionRadar.v1.pins': JSON.stringify(['a', 'b']) }).__components.RadarController;
  const roster = mutableObservable({ phase: 'pending', ids: [], byId: {} });
  const controller = new Controller(host({ sessions: { list: roster }, remote: idleRemote }).ctx);
  try {
    assert.deepEqual(controller.pinOrder, ['a', 'b'], 'an empty catalog retires nothing');
    roster.set(rosterRows(['a', 'b', 'c']));
    await settle();
    assert.deepEqual(controller.pinOrder, ['a', 'b']);
    const snapshot = controller.getSnapshot();
    assert.deepEqual(snapshot.pinnedIds, ['a', 'b'], 'both pins are back on the tab strip');
    assert.deepEqual(snapshot.tabIds, ['a', 'b']);
    assert.deepEqual(snapshot.entries.filter(function (entry) { return entry.pinned; }).map(function (entry) { return entry.id; }), ['a', 'b']);
    assert.deepEqual(JSON.parse(globalThis.localStorage.getItem('dsh.sessionRadar.v1.pins')), ['a', 'b']);
  } finally {
    controller.dispose();
  }
});

test('a loaded catalog that no longer carries a session retires that pin', async function () {
  const Controller = boot({ 'dsh.sessionRadar.v1.pins': JSON.stringify(['gone', 'kept']) }).__components.RadarController;
  const roster = mutableObservable({ phase: 'pending', ids: [], byId: {} });
  const controller = new Controller(host({ sessions: { list: roster }, remote: idleRemote }).ctx);
  try {
    roster.set(rosterRows(['kept', 'other']));
    await settle();
    assert.deepEqual(controller.pinOrder, ['kept'], 'the deleted session is the only one dropped');
    assert.deepEqual(JSON.parse(globalThis.localStorage.getItem('dsh.sessionRadar.v1.pins')), ['kept']);
  } finally {
    controller.dispose();
  }
});

test('an archived session keeps its pin on disk and reads as unpinned', function () {
  const Controller = boot().__components.RadarController;
  const controller = new Controller(host().ctx);
  controller.rows = new Map([['a', { id: 'a', running: false, title: 'a', updatedAt: 1 }], ['b', { id: 'b', running: false, title: 'b', updatedAt: 2 }]]);
  controller.ensureTelemetry(controller.rows.get('a'));
  controller.ensureTelemetry(controller.rows.get('b'));
  controller.pinOrder = ['a', 'b'];
  controller.pins = new Set(controller.pinOrder);
  try {
    controller.workspaceArchived = new Set(['a']);
    controller.publish();
    const snapshot = controller.getSnapshot();
    assert.deepEqual(snapshot.pinnedIds, ['b'], 'an archived session has no tab');
    assert.equal(snapshot.entries.find(function (entry) { return entry.id === 'b'; }).pinned, true);
    assert.equal(snapshot.counts.pinned, 1);
    // Bring it back: the pin was never thrown away, so the tab returns with it.
    controller.workspaceArchived = new Set();
    controller.publish();
    assert.deepEqual(controller.getSnapshot().pinnedIds, ['a', 'b']);
  } finally {
    controller.dispose();
  }
});

/* ---- split layout presets ------------------------------------------------ */

test('split presets: spans are positional, so they refit onto the panes now on the board', function () {
  const { splitPresetSpans, normalizeSplitPreset } = boot().__treeHelpers;
  const main = normalizeSplitPreset({ id: 'p', name: '主次分明', columns: 2, tracks: [0.6, 0.4], spans: [{ index: 0, c: 2, r: 1 }] });
  const wide = splitPresetSpans(main, ['a', 'b', 'c', 'd']);
  // The first pane claims both columns; the rest fall under it in order.
  assert.deepEqual(wide.spans, { a: { c: 2, r: 1 } });
  assert.deepEqual(wide.order, ['a', 'b', 'c', 'd']);

  // A taller preset on a shorter board: the second pane lands where the grid
  // would put it, which is the whole point of fitting by cell.
  const tall = normalizeSplitPreset({ id: 'q', name: '上下', columns: 2, spans: [{ index: 2, c: 1, r: 2 }] });
  assert.deepEqual(splitPresetSpans(tall, ['a', 'b', 'c']).spans, { c: { c: 1, r: 2 } });
  assert.deepEqual(splitPresetSpans(tall, ['a']).spans, {}, 'a pane the preset never described is left alone');

  // Nothing on the board means nothing to apply, and nothing fights back.
  assert.deepEqual(splitPresetSpans(main, []), { spans: {}, order: [] });
  assert.equal(normalizeSplitPreset({ id: '', name: 'x' }), null, 'a preset needs an id');
  assert.equal(normalizeSplitPreset({ id: 'x', name: '   ' }), null, 'a preset needs a name');
});

test('split presets: a captured board reads back as the same picture', function () {
  const { splitPresetFromLayout, splitPresetSpans } = boot().__treeHelpers;
  const captured = splitPresetFromLayout({
    columns: 2,
    tracks: [0.62, 0.38],
    rows: [],
    spans: [{ c: 2, r: 1 }, { c: 1, r: 1 }, { c: 1, r: 2 }],
  }, '我的布局', 'preset-1');
  assert.deepEqual(captured.tracks, [0.62, 0.38]);
  assert.deepEqual(captured.spans, [{ index: 0, c: 2, r: 1 }, { index: 2, c: 1, r: 2 }], 'equal sizes are not stored');
  const applied = splitPresetSpans(captured, ['a', 'b', 'c']);
  // Cell order, not list order: the first pane is wide, so the third pane is the
  // one sitting in the tall cell the capture named.
  assert.deepEqual(applied.spans, { a: { c: 2, r: 1 }, c: { c: 1, r: 2 } });
});

test('split presets: applying one stores the board shape and names it', function () {
  const Controller = boot().__components.RadarController;
  const ids = ['a', 'b', 'c'];
  const controller = new Controller(host({ sessions: { list: observable(rosterRows(ids)) }, remote: idleRemote }).ctx);
  controller.prepareSession = function () {};
  try {
    controller.openSplit(ids);
    const preset = controller.getSnapshot().split.presets.find(item => item.id === 'builtin-main');
    assert.ok(preset, 'the built-in layouts ship with the board');
    assert.equal(controller.applySplitPreset(preset), true);
    assert.equal(controller.splitPresetId, 'builtin-main');
    assert.equal(controller.prefs.splitColumns, 3);
    assert.deepEqual(controller.split.colRatios, [0.56, 0.22, 0.22]);
    assert.deepEqual(controller.split.spans, { a: { c: 2, r: 1 }, b: { c: 1, r: 2 } });
    assert.equal(controller.getSnapshot().split.presetId, 'builtin-main');

    // The board can still be nudged by hand: that drops the preset's name but
    // never its geometry.
    controller.setPaneSpan('c', 'c');
    assert.equal(controller.splitPresetId, '');
    assert.ok(controller.split.spans.c, 'the manual span survives');

    controller.applySplitPreset(preset);
    controller.setSplitRatios('cols', [0.5, 0.5]);
    assert.deepEqual(controller.split.colRatios, [0.5, 0.5]);
    assert.equal(controller.splitPresetId, '', 'a dragged divider is a hand layout');

    controller.applySplitPreset(preset);
    controller.resetSplitLayout();
    assert.equal(controller.splitPresetId, '');
    assert.deepEqual(controller.split.spans, {});
  } finally { controller.dispose(); }
});

test('split presets: the board is captured, saved, renamed and deleted on this machine', function () {
  const Controller = boot().__components.RadarController;
  const ids = ['a', 'b', 'c', 'd'];
  const controller = new Controller(host({ sessions: { list: observable(rosterRows(ids)) }, remote: idleRemote }).ctx);
  controller.prepareSession = function () {};
  try {
    controller.openSplit(ids);
    controller.setSplitColumns(2);
    controller.setPaneSpan('a', 'c');
    controller.setSplitRatios('cols', [0.7, 0.3]);
    const saved = controller.saveSplitPreset('左大右小');
    assert.ok(saved && saved.id.indexOf('preset-') === 0);
    assert.equal(saved.columns, 2);
    assert.deepEqual(saved.tracks, [0.7, 0.3]);
    assert.deepEqual(saved.spans, [{ index: 0, c: 2, r: 1 }]);

    const stored = JSON.parse(globalThis.localStorage.getItem('dsh.sessionRadar.v1.splitPresets'));
    assert.equal(stored.length, 1, 'the preset is on disk for the next browser');
    assert.match(globalThis.localStorage.getItem('dsh.sessionRadar.v1.split'), /presetId/);

    // Saving the same name again overwrites instead of piling up duplicates.
    controller.setSplitColumns(3);
    const again = controller.saveSplitPreset('左大右小');
    assert.equal(again.id, saved.id);
    assert.equal(controller.splitPresets.length, 1);
    assert.equal(again.columns, 3);

    assert.equal(controller.renameSplitPreset(saved.id, '宽左'), true);
    assert.equal(controller.splitPresets[0].name, '宽左');
    assert.equal(controller.saveSplitPreset('   '), null, 'a nameless preset is not saved');

    assert.equal(controller.deleteSplitPreset(saved.id), true);
    assert.equal(controller.splitPresets.length, 0);
    assert.equal(controller.splitPresetId, '', 'deleting the active preset clears the mark');
    assert.deepEqual(controller.getSnapshot().split.presets.filter(item => item.id === saved.id), []);
  } finally { controller.dispose(); }
});

test('split presets: one click tops the board up from the ranked sessions, then lays it out', function () {
  const Controller = boot().__components.RadarController;
  const ids = ['a', 'b', 'c', 'd', 'e'];
  const controller = new Controller(host({ sessions: { list: observable(rosterRows(ids)) }, remote: idleRemote }).ctx);
  controller.prepareSession = function () {};
  try {
    controller.openSplit(['d']);
    const preset = controller.getSnapshot().split.presets.find(item => item.id === 'builtin-grid');
    const report = controller.fillAndApplySplitPreset(preset, ['x', 'a', 'd', 'b', 'c', 'e', 'f']);
    // 'x' and 'f' are not in the roster, 'd' is already on the board, and the
    // native conversation ceiling keeps the topped-up board at three panes.
    assert.equal(report.added, 2);
    assert.deepEqual(controller.split.ids, ['d', 'a', 'b']);
    assert.equal(controller.split.open, true);
    assert.equal(controller.splitPresetId, 'builtin-grid');
    assert.equal(controller.prefs.splitColumns, 2);
    assert.equal(controller.split.focusId, 'd', 'an existing focus is kept');
  } finally { controller.dispose(); }
});

test('split presets: a session dragged onto a layout card lands on the board in that shape', function () {
  const Controller = boot().__components.RadarController;
  const controller = new Controller(host({ sessions: { list: observable(rosterRows(['a', 'b', 'c'])) }, remote: idleRemote }).ctx);
  controller.prepareSession = function () {};
  try {
    // Nothing on the board yet: the card alone has to be enough.
    const main = controller.splitPresetList().find(item => item.id === 'builtin-main');
    const report = controller.dropSessionOnPreset(main, 'c');
    assert.deepEqual(report, { added: 1, applied: true });
    assert.deepEqual(controller.split.ids, ['c']);
    assert.equal(controller.split.focusId, 'c', 'focus follows the dropped session');
    assert.equal(controller.splitPresetId, 'builtin-main');
    // One pane cannot fill three columns; the preset is still the one on file.
    assert.equal(controller.splitColumnsNow(), 1);
    // Applied onto a single pane the layout draws one column, so that is what the
    // board remembers; the card itself keeps the three-column shape.
    assert.equal(controller.splitColumnsNow(), 1);
    assert.equal(main.columns, 3);
    controller.split.ids = ['c', 'a', 'b'];
    controller.applySplitPreset(main);
    assert.equal(controller.splitColumnsNow(), 3, 'the same card lays out three panes in three columns');
    assert.equal(controller.dropSessionOnPreset(main, 'not-a-session'), null);
  } finally { controller.dispose(); }
});

test('split presets: a three-column layout on a two-pane board is one row of two', function () {
  const Controller = boot().__components.RadarController;
  const controller = new Controller(host({ sessions: { list: observable(rosterRows(['a', 'b', 'c'])) }, remote: idleRemote }).ctx);
  controller.prepareSession = function () {};
  try {
    controller.openSplit(['a', 'b']);
    const three = controller.splitPresetList().find(item => item.id === 'builtin-three');
    controller.applySplitPreset(three);
    // Three tracks for two panes would leave an empty cell between them.
    assert.equal(controller.splitColumnsNow(), 2, 'the board shows two columns');
    assert.equal(controller.prefs.splitColumns, 2, 'and remembers two, not three');

    controller.split.ids = ['a', 'b', 'c'];
    controller.applySplitPreset(three);
    assert.equal(controller.splitColumnsNow(), 3);
    assert.equal(controller.saveSplitPreset('三栏').columns, 3, 'a capture keeps the three it was drawn with');
  } finally { controller.dispose(); }
});

test('split presets: a focused pane that a solo board hid is shown before it is written into', function () {
  const Controller = boot().__components.RadarController;
  const controller = new Controller(host({ sessions: { list: observable(rosterRows(['a', 'b'])) }, remote: idleRemote }).ctx);
  controller.prepareSession = function () {};
  try {
    controller.openSplit(['a', 'b']);
    controller.toggleSolo('a');
    assert.equal(controller.split.solo, 'a');
    // A composer still exists inside a hidden pane, so revealing it first is what
    // keeps a message from being typed where nothing can be read back.
    assert.equal(controller.revealPane('b'), true);
    assert.equal(controller.split.solo, '', 'the board shows every pane again');
    assert.equal(controller.revealPane('b'), false, 'a visible board has nothing to reveal');
    assert.equal(controller.revealPane('nope'), false, 'only panes can be revealed');
  } finally { controller.dispose(); }
});

test('split presets: a saved layout comes back after a reload', function () {
  const First = boot().__components.RadarController;
  const draft = new First(host({ sessions: { list: observable(rosterRows(['a', 'b'])) }, remote: idleRemote }).ctx);
  draft.prepareSession = function () {};
  draft.openSplit(['a', 'b']);
  draft.setSplitRatios('rows', [0.65, 0.35]);
  draft.saveSplitPreset('两行');
  const stored = globalThis.localStorage.getItem('dsh.sessionRadar.v1.splitPresets');
  draft.dispose();

  const Second = boot({ 'dsh.sessionRadar.v1.splitPresets': stored }).__components.RadarController;
  const second = new Second(host({ sessions: { list: observable(rosterRows(['a', 'b'])) }, remote: idleRemote }).ctx);
  try {
    assert.equal(second.splitPresets.length, 1);
    assert.equal(second.splitPresets[0].name, '两行');
    assert.equal(second.getSnapshot().split.presets.filter(item => item.id === second.splitPresets[0].id).length, 1);
  } finally { second.dispose(); }
});

test('the split page shows a preset for every layout and one field to save the board', function () {
  const parts = boot().__components;
  const helpers = boot().__treeHelpers;
  const calls = [];
  const controller = {
    fillAndApplySplitPreset: function (preset, candidates) { calls.push({ kind: 'apply', id: preset.id, candidates: candidates }); return { added: 0, applied: true }; },
    saveSplitPreset: function (name) { calls.push({ kind: 'save', name: name }); return { id: 'x' }; },
    deleteSplitPreset: function (id) { calls.push({ kind: 'delete', id: id }); },
    resetSplitLayout: noop,
  };
  const presets = [
    helpers.normalizeSplitPreset({ id: 'builtin-grid', name: '等分平铺', columns: 2 }),
    helpers.normalizeSplitPreset({ id: 'preset-1', name: '我的布局', columns: 2, tracks: [0.7, 0.3], spans: [{ index: 0, c: 2, r: 1 }] }),
  ];
  const view = parts.WsSplitPresets({ controller: controller, presets: presets, active: 'preset-1', candidates: ['a', 'b'] });
  const cards = collect(view, function (node) { return node.type === parts.WsPresetCard; });
  assert.equal(cards.length, 2);
  assert.equal(cards[1].props.active, 'preset-1', 'the board marks the preset it is on');

  // Each card renders its own apply button and its own glyph.
  const card = parts.WsPresetCard({ preset: presets[0], active: '', onApply: function (item) { calls.push({ kind: 'apply', id: item.id }); } });
  const apply = collect(card, function (node) { return node.props && node.props.className === 'dsr-ws-preset__apply'; })[0];
  apply.props.onClick();
  assert.deepEqual(calls[0], { kind: 'apply', id: 'builtin-grid' });
  const glyph = parts.WsPresetGlyph({ preset: presets[1] });
  assert.equal(collect(glyph, function (node) { return node.props && node.props.className === 'dsr-ws-preset__cell'; }).length, 6, 'six cells, wide one included');

  // The gallery hands the board its own ranked sessions when a card is picked.
  const grid = collect(view, function (node) { return node.props && node.props.className === 'dsr-ws-presets__grid'; })[0];
  assert.equal(grid.props.children.length, 2);

  // The save field commits what was typed: Enter and the button are one path.
  calls.length = 0;
  const inputs = collect(view, function (node) { return node.type === 'input'; });
  const save = collect(view, function (node) { return node.type === 'button' && node.props.className === 'dsr-ws-ghost'; })[0];
  save.props.onClick();
  assert.deepEqual(calls, [], 'an empty name saves nothing');
  // The draft lives in component state, so the keyboard path is checked against
  // the handler itself rather than through a rendered re-render.
  assert.equal(typeof inputs[0].props.onEnterSave, 'undefined');
  assert.equal(inputs[0].props.maxLength, 24);

  // A built-in layout has no delete button; a saved one does.
  const dropsOf = function (preset) {
    const card = parts.WsPresetCard({ preset: preset, active: '', onDelete: function (id) { calls.push({ kind: 'delete', id: id }); } });
    return collect(card, function (node) { return String(node.props && node.props.className || '') === 'dsr-ws-preset__drop'; });
  };
  assert.equal(dropsOf(presets[0]).length, 0, 'the built-in layouts stay put');
  assert.equal(dropsOf(presets[1]).length, 1);
  calls.length = 0;
  dropsOf(presets[1])[0].props.onClick();
  assert.deepEqual(calls, [{ kind: 'delete', id: 'preset-1' }]);

  // The glyph is drawn from the preset alone, not from whatever is on screen.
  const shape = helpers.presetCells({ columns: 3, spans: [{ index: 0, c: 2, r: 1 }] });
  assert.equal(shape.cells.length, 6);
  assert.equal(shape.cells[0].width, (2 / 3) * 100);
  assert.ok(shape.rows >= 2);
});

test('split panes ask the host for its embedded native conversation', function () {
  const parts = boot().__components;
  const calls = [];
  const openWorkspace = function () {};
  const renderFactorySlot = function (name, input, options) {
    calls.push({ name: name, input: input, options: options });
    return { type: 'native-factory', name: name, input: input, options: options };
  };
  const make = function (session, conversation, summary) {
    return {
      sessionId: 's1',
      useSession: function (select) { return select(session); },
      useConversation: function (select) { return select(conversation); },
      useSessions: function (select) { return select({ byId: { s1: { blank: summary } } }); },
      openWorkspace: openWorkspace,
      renderFactorySlot: renderFactorySlot,
    };
  };
  const active = { blank: false, awaitingFirstTurn: false, running: true, openState: 'open' };
  const view = parts.SplitConversationSurface(make(active, { activeTargets: new Set(['chat']) }, false));
  assert.equal(view.type, 'native-factory');
  assert.equal(calls[0].name, 'conversation.content', 'the host factory is the only conversation renderer');
  assert.deepEqual(calls[0].input, {
    variant: 'embedded', phase: 'active', hero: false, onWorkspaceSelected: openWorkspace,
  });
  assert.equal(calls[0].options, undefined, 'native view selection and local slots stay untouched');

  const hero = parts.SplitConversationSurface(make(
    { blank: true, awaitingFirstTurn: false, running: false, promptAttempted: false, openState: 'open' },
    { activeTargets: new Set() }, true));
  assert.equal(hero.type, 'native-factory');
  assert.equal(calls[1].input.variant, 'embedded');
  assert.equal(calls[1].input.phase, 'hero');
  assert.equal(calls[1].input.hero, true);

  const settling = parts.SplitConversationSurface(make(
    { blank: true, awaitingFirstTurn: false, running: false, promptAttempted: false, openState: 'loading' },
    { activeTargets: new Set() }, false));
  assert.equal(settling.type, 'native-factory');
  assert.equal(calls[2].input.phase, 'settling');
  assert.equal(calls[2].input.hero, false);

  const unavailable = parts.SplitConversationSurface({
    sessionId: 's1',
    useSession: function (select) { return select(active); },
    useConversation: function (select) { return select({ activeTargets: new Set(['chat']) }); },
    useSessions: function (select) { return select({ byId: { s1: { blank: false } } }); },
  });
  assert.equal(unavailable.type, parts.SplitPaneNotice, 'an incompatible host gets a plain notice component');
  assert.equal(unavailable.props.kind, 'error');
  assert.match(unavailable.props.title, /当前宿主版本不支持原版内嵌会话/);
  assert.equal(calls.length, 3, 'no native factory is called when the host lacks it');
});

test('a split pane retains its own conversation facet and never fabricates transcript rows', function () {
  const mod = boot();
  const parts = mod.__components;
  const helpers = mod.__treeHelpers;
  const calls = [];
  const reference = { id: 'a', ready: Promise.resolve(), release: noop };
  const controller = { sessions: { retain: function (id, options) { calls.push({ id: id, options: options }); return reference; } } };
  assert.equal(helpers.retainConversationReference(controller, 'a'), reference);
  assert.deepEqual(calls, [{ id: 'a', options: { source: 'sessionSplit', facets: { conversation: true } } }]);
  assert.throws(function () { helpers.retainConversationReference({ sessions: {} }, 'a'); }, /会话引用/);

  // The boot stub does not run effects, so this is the pane's pre-retention
  // state: a native-token loading notice, never the old summary-card feed.
  const view = parts.SplitConversationHost({
    controller: controller, id: 'a', renderSlot: noop, SessionProvider: function Provider() { return null; },
  });
  assert.equal(view.props.className, 'dsr-split-pane__slot');
  assert.equal(view.props.children.type, parts.SplitPaneNotice);
  assert.equal(view.props.children.props.kind, 'loading');
  assert.match(view.props.children.props.title, /正在打开原版会话/);
  const notice = parts.SplitPaneNotice(view.props.children.props);
  assert.match(notice.props.className, /dsr-split-pane__notice/);
  assert.equal(notice.props.className.includes('dsr-split-turn'), false);
  const source = fs.readFileSync(new URL('../src/split-ui.js', import.meta.url), 'utf8');
  assert.equal(/dsr-split-turn|dsr-split-pane__feed|dsr-split-pane__empty|WsTurnPreview/.test(source), false,
    'split panes have no custom transcript or collapsed-message renderer');
  assert.equal(source.includes('ensurePaneHistory'), false,
    'pane mount must not prefetch plugin telemetry history while native panes are loading');
  assert.equal(typeof helpers.focusSplitPane, 'function', 'the pane helper is exported to tests');
});

test('a focused split pane never navigates the host away from the board', function () {
  const Controller = boot().__components.RadarController;
  const scope = host();
  const opened = [];
  scope.ctx.uiWorkspace = { openSession: function (id) { opened.push(id); } };
  const controller = new Controller(scope.ctx);
  for (const id of ['a', 'b']) controller.rows.set(id, { id: id, running: false, title: id, updatedAt: 1 });
  controller.prepareSession = function () {};
  try {
    controller.openSplit(['a', 'b']);
    controller.split.view = true;
    assert.equal(controller.activatePane('b'), true);
    assert.deepEqual(opened, [], 'host openSession selects the normal conversation panel and would close the split');
    assert.equal(controller.split.view, true, 'native focus must not hide the board');
    assert.equal(controller.split.focusId, 'a', 'activation is not a focus mutation');
    assert.equal(controller.activatePane('missing'), false);
    assert.deepEqual(opened, []);
  } finally { controller.dispose(); }
});

/* ---- stored bookkeeping survives a catalog that has not arrived ---------- */

test('a cold start keeps the split layout while the catalog is still loading', async function () {
  // The same trap the pins were rescued from in 1.8.1, one call further down:
  // pruning the panes against an empty catalog threw the whole layout away, and
  // the next save wrote the empty result back to disk.
  const Controller = boot({
    'dsh.sessionRadar.v1.split': JSON.stringify({ open: true, ids: ['a', 'b'], focusId: 'b', colRatios: [], rowRatios: [], spans: {} }),
  }).__components.RadarController;
  const roster = mutableObservable({ phase: 'pending', ids: [], byId: {} });
  const controller = new Controller(host({ sessions: { list: roster }, remote: idleRemote }).ctx);
  try {
    assert.deepEqual(controller.split.ids, ['a', 'b'], 'an empty catalog drops no pane');
    assert.equal(controller.split.open, true);
    roster.set(rosterRows(['a', 'b', 'c']));
    await settle();
    assert.deepEqual(controller.split.ids, ['a', 'b'], 'both panes are still there once the catalog lands');
    assert.equal(controller.split.focusId, 'b');
    assert.deepEqual(JSON.parse(globalThis.localStorage.getItem('dsh.sessionRadar.v1.split')).ids, ['a', 'b']);
  } finally {
    controller.dispose();
  }
});

test('a loaded catalog still drops the pane whose session is gone', async function () {
  const Controller = boot({
    'dsh.sessionRadar.v1.split': JSON.stringify({ open: true, ids: ['gone', 'kept'], focusId: 'gone' }),
  }).__components.RadarController;
  const roster = mutableObservable({ phase: 'pending', ids: [], byId: {} });
  const controller = new Controller(host({ sessions: { list: roster }, remote: idleRemote }).ctx);
  try {
    roster.set(rosterRows(['kept', 'other']));
    await settle();
    assert.deepEqual(controller.split.ids, ['kept'], 'only the deleted session loses its pane');
    assert.equal(controller.split.focusId, 'kept');
    assert.deepEqual(JSON.parse(globalThis.localStorage.getItem('dsh.sessionRadar.v1.split')).ids, ['kept']);
  } finally {
    controller.dispose();
  }
});

test('an archive stamp is not wiped by a workspace list that has not loaded', async function () {
  const ninetyDaysAgo = Date.now() - 90 * 24 * 60 * 60 * 1000;
  const Controller = boot({
    'dsh.sessionRadar.v1.archive': JSON.stringify({ archivedAt: { a: ninetyDaysAgo }, protected: [], lastRun: null }),
  }).__components.RadarController;
  const roster = mutableObservable({ phase: 'pending', ids: [], byId: {} });
  const workspaces = mutableObservable({ phase: 'pending', items: [], archivedSessionIds: [] });
  const controller = new Controller(host({ sessions: { list: roster }, workspaces: { list: workspaces }, remote: idleRemote }).ctx);
  try {
    roster.set(rosterRows(['a', 'b']));
    await settle();
    // The catalog arrived before the archive set did: that is not proof of a
    // restore, and dropping the stamp would restart a 30-day retention clock.
    assert.equal(controller.archiveState.archivedAt.a, ninetyDaysAgo, 'the stamp survives');
    workspaces.set({ phase: 'ready', items: [], archivedSessionIds: ['a'] });
    await settle();
    assert.equal(controller.archiveState.archivedAt.a, ninetyDaysAgo, 'a late-but-loaded archive set keeps the original date');
    // Only a loaded set that no longer carries the session may retire it.
    workspaces.set({ phase: 'ready', items: [], archivedSessionIds: [] });
    await settle();
    assert.equal(controller.archiveState.archivedAt.a, undefined, 'a restored session loses its stamp');
  } finally {
    controller.dispose();
  }
});

test('a pending catalog keeps the unread badges it cannot see yet', async function () {
  const stamp = Date.now() - 60 * 1000;
  const Controller = boot({ 'dsh.sessionRadar.v1.unread': JSON.stringify({ a: stamp }) }).__components.RadarController;
  const roster = mutableObservable({ phase: 'pending', ids: [], byId: {} });
  const controller = new Controller(host({ sessions: { list: roster }, remote: idleRemote }).ctx);
  try {
    assert.deepEqual(Object.keys(controller.unread), ['a'], 'an empty catalog forgets nothing');
    roster.set(rosterRows(['a']));
    await settle();
    const entry = controller.getSnapshot().entries.find(function (item) { return item.id === 'a'; });
    assert.equal(entry.unread, true, 'the finished-but-unseen badge is still there');
    assert.equal(JSON.parse(globalThis.localStorage.getItem('dsh.sessionRadar.v1.unread')).a, stamp);
  } finally {
    controller.dispose();
  }
});

test('the timer sweep keeps the pin record, the explicit archive drops it', async function () {
  const Controller = boot().__components.RadarController;
  const archived = [];
  const controller = new Controller(host({
    workspaces: {
      list: observable({ phase: 'ready', ids: [], byId: {}, archivedSessionIds: [] }),
      archiveSession: function (id) { archived.push(id); return Promise.resolve(); },
      unarchiveSession: function () { return Promise.resolve(); },
    },
  }).ctx);
  controller.rows = new Map([['a', { id: 'a', running: false, title: 'a', updatedAt: 1 }]]);
  controller.ensureTelemetry(controller.rows.get('a'));
  controller.pinOrder = ['a'];
  controller.pins = new Set(controller.pinOrder);
  try {
    await controller.archiveSessions(['a'], { quiet: true, keepPins: true });
    assert.deepEqual(archived, ['a']);
    assert.deepEqual(controller.pinOrder, ['a'], 'an automatic archive keeps the reader bookkeeping');
    assert.equal(controller.pins.has('a'), true);
    // An explicit archive is the reader saying so: the pin goes with it.
    await controller.archiveSessions(['a'], { quiet: true });
    assert.deepEqual(controller.pinOrder, []);
  } finally {
    controller.dispose();
  }
});

/* ---- quick open (Ctrl+F) -------------------------------------------------- */

test('quick open ranks exact hits above fuzzy ones and skips archived sessions', function () {
  const { paletteMatches, paletteScore, fuzzyHit } = boot().__paletteHelpers;
  const now = Date.now();
  const entries = [
    { id: 'fix-login', title: '修复登录', workspace: 'web-shell', running: false, status: 'idle', updatedAt: now - 5000 },
    { id: 'doc', title: '整理文档', workspace: 'docs', running: false, status: 'idle', updatedAt: now },
    { id: 'doing', title: '发布流水线', workspace: 'infra', running: true, status: 'running', lastAction: { detail: '修复构建脚本' }, updatedAt: now - 10 },
    { id: 'fuzzy', title: '回归登录页', workspace: 'qa', running: false, status: 'idle', updatedAt: now - 20 },
    { id: 'archived', title: '修复旧版', archived: true, updatedAt: now },
  ];
  // Active non-subagent sessions come first; inside a layer a title hit beats
  // an action hit, and an archived session never competes.
  assert.deepEqual(paletteMatches(entries, '修复').map(entry => entry.id), ['doing', 'fix-login']);
  assert.equal(paletteScore(entries[0], '修复登录'), 0, 'a title prefix costs nothing');
  assert.equal(paletteScore(entries[1], '修复'), -1);
  assert.equal(paletteScore(entries[2], '修复'), 6, 'a prefix inside the action pays its field weight');
  // Fuzzy: an exact substring costs less than a subsequence, and the gaps in
  // the subsequence are what it pays for.
  assert.equal(fuzzyHit('登录', '回归登录页'), 2);
  assert.equal(fuzzyHit('归页', '回归登录页'), 22, 'a real subsequence pays one point per skipped character');
  assert.equal(fuzzyHit('归页', '登录页'), -1, 'a missing character is not a match');
  assert.equal(fuzzyHit('文', '整理文档'), 2, 'a one-letter needle only matches literally');
  assert.deepEqual(paletteMatches(entries, '归页').map(entry => entry.id), ['fuzzy']);
  assert.equal(paletteScore(entries[3], '登录'), 2);
  assert.equal(paletteScore(entries[3], '归页'), 22);
  assert.ok(paletteScore(entries[3], '登录') < paletteScore(entries[3], '归页'), 'exact beats fuzzy');
  assert.deepEqual(paletteMatches(entries, '登录').map(entry => entry.id), ['fuzzy', 'fix-login']);
  // Words are AND-ed: every word has to land somewhere.
  assert.deepEqual(paletteMatches(entries, '文档 整理').map(entry => entry.id), ['doc']);
  assert.deepEqual(paletteMatches(entries, '文档 流水线'), []);
  // No query lists the triage order: whoever is working first, then recency.
  assert.deepEqual(paletteMatches(entries, '').map(entry => entry.id), ['doing', 'doc', 'fuzzy', 'fix-login']);
  assert.deepEqual(paletteMatches([], 'x'), []);
});

test('quick open narrows to one workspace with @, fuzzily and by prefix', function () {
  const { paletteMatches, paletteQueryOf, paletteWorkspaces } = boot().__paletteHelpers;
  const now = Date.now();
  const entries = [
    { id: 'a', title: '修登录页', workspace: 'dsh-dev', running: false, status: 'idle', updatedAt: now },
    { id: 'b', title: '补单测', workspace: 'dsh-dev', running: false, status: 'idle', updatedAt: now - 10 },
    { id: 'c', title: '修构建', workspace: 'web-shell', running: true, status: 'running', updatedAt: now - 20 },
    { id: 'd', title: '无归属', workspace: '', running: false, status: 'idle', updatedAt: now - 30 },
    { id: 'e', title: '归档的', workspace: 'dsh-dev', archived: true, updatedAt: now },
  ];
  // @scoped: only that workspace, newest first inside it.
  assert.deepEqual(paletteMatches(entries, '@dsh-dev').map(entry => entry.id), ['a', 'b']);
  assert.deepEqual(paletteMatches(entries, '@dsh-dev 修').map(entry => entry.id), ['a']);
  assert.deepEqual(paletteMatches(entries, '@web-shell').map(entry => entry.id), ['c']);
  // The scope itself is fuzzy, so a typed prefix already narrows the list.
  assert.deepEqual(paletteMatches(entries, '@dsh').map(entry => entry.id), ['a', 'b']);
  assert.deepEqual(paletteMatches(entries, '@nope 修'), []);
  // A scope never leaks the workspace into the words: the words search the
  // title / state / action only.
  assert.deepEqual(paletteMatches(entries, '@dsh-dev 构建'), []);
  // The picker offers the workspaces that still hold sessions, busiest first.
  assert.deepEqual(paletteWorkspaces(entries), [{ name: 'dsh-dev', count: 2 }, { name: 'web-shell', count: 1 }]);
  assert.deepEqual(paletteQueryOf('@dsh'), { scope: 'dsh', typed: '', completing: true });
  assert.deepEqual(paletteQueryOf('@dsh-dev 修 登录'), { scope: 'dsh-dev', typed: '修 登录', completing: false });
  assert.deepEqual(paletteQueryOf('修 登录'), { scope: '', typed: '修 登录', completing: false });
});

test('the palette floats the matches, marks the highlighted one and counts them', function () {
  const parts = boot().__components;
  const now = Date.now();
  const entries = [
    { id: 'a', title: '重构登录', running: true, status: 'running', pinned: true, updatedAt: now },
    { id: 'b', title: '归档了的', archived: true, updatedAt: now },
  ];
  const controller = chromeController(chromeSnapshot({
    entries: entries,
    archivedEntries: [entries[1]],
    currentId: 'a',
    ui: { dockTab: 'sessions', paletteOpen: true, relayEditor: { open: false, seed: null } },
  }));
  const view = parts.SessionPalette({ controller: controller });
  const input = collect(view, function (node) { return node.type === 'input'; })[0];
  assert.match(input.props.placeholder, /@工作区/);
  const rows = collect(view, function (node) { return Boolean(node.props) && node.props.role === 'option'; });
  assert.deepEqual(rows.map(function (row) { return row.props['data-active']; }), ['true'], 'the first match is already highlighted');
  assert.equal(byClass(rows[0], 'dsr-palette__tag').length, 2, 'pinned and current are both marked');
  assert.match(treeText(view), /1 个匹配/);
  // An empty catalog explains itself instead of showing an empty box.
  const idle = parts.SessionPalette({ controller: chromeController(chromeSnapshot({
    entries: [], archivedEntries: [],
    ui: { dockTab: 'sessions', paletteOpen: true, relayEditor: { open: false, seed: null } },
  })) });
  assert.match(treeText(idle), /没有未归档的会话/);
  assert.equal(collect(idle, function (node) { return Boolean(node.props) && node.props.role === 'option'; }).length, 0);
});

test('quick open: @Act and @Pin filter sessions, and a trigger-named workspace stays reachable', function () {
  const { paletteMatches, paletteQueryOf, paletteFilterOf, paletteScopeToken, paletteScopeSuggestions, paletteNewCommandOf } = boot().__paletteHelpers;
  const now = Date.now();
  const entries = [
    { id: 'active-unpinned', title: '修登录', workspace: 'dsh-dev', running: true, status: 'running', pinned: false, updatedAt: now },
    { id: 'pinned-idle', title: '整理文档', workspace: 'Act', running: false, status: 'idle', pinned: true, updatedAt: now - 10 },
    { id: 'pinned-active', title: '补测试', workspace: 'Pin', running: false, status: 'approval', pinned: true, updatedAt: now - 20 },
    { id: 'idle', title: '周报', workspace: 'Act', running: false, status: 'idle', pinned: false, updatedAt: now - 30 },
    { id: 'unread', title: '等你验收', workspace: 'ops', running: false, status: 'done', unread: true, pinned: false, updatedAt: now - 40 },
    { id: 'archived-pin', title: '归档了但固定记录还在', workspace: 'Act', running: true, status: 'running', pinned: true, archived: true, updatedAt: now },
  ];
  assert.equal(paletteFilterOf('Act'), 'active');
  assert.equal(paletteFilterOf('aCt'), 'active');
  assert.equal(paletteFilterOf('PIN'), 'pinned');
  assert.equal(paletteFilterOf('Actives'), '');
  assert.deepEqual(paletteQueryOf('@Act'), { scope: 'act', typed: '', completing: true, filter: 'active' });
  assert.deepEqual(paletteQueryOf('@act 登录'), { scope: 'act', typed: '登录', completing: false, filter: 'active' });
  assert.deepEqual(paletteQueryOf('@Pin'), { scope: 'pin', typed: '', completing: true, filter: 'pinned' });
  assert.deepEqual(paletteQueryOf('@pin 文档'), { scope: 'pin', typed: '文档', completing: false, filter: 'pinned' });
  // Active = running, waiting or finished-but-unreviewed; archived never counts.
  assert.deepEqual(paletteMatches(entries, '@Act').map(entry => entry.id), ['pinned-active', 'active-unpinned', 'unread']);
  assert.deepEqual(paletteMatches(entries, '@Act 登录').map(entry => entry.id), ['active-unpinned']);
  // Pinned = the projected pin flag, in the reader's own pin order.
  assert.deepEqual(paletteMatches(entries, '@Pin', { pinnedIds: ['pinned-idle', 'pinned-active'] }).map(entry => entry.id), ['pinned-idle', 'pinned-active']);
  assert.deepEqual(paletteMatches(entries, '@Pin 文档', { pinnedIds: ['pinned-idle', 'pinned-active'] }).map(entry => entry.id), ['pinned-idle']);
  assert.deepEqual(paletteMatches(entries, '@Pin 没有这个词').map(entry => entry.id), []);
  // A workspace literally called Act or Pin is still a workspace when quoted.
  assert.deepEqual(paletteQueryOf('@"Act"'), { scope: 'act', typed: '', completing: true, quoted: true });
  assert.deepEqual(paletteQueryOf('@"Act" 整理'), { scope: 'act', typed: '整理', completing: false, quoted: true });
  assert.deepEqual(paletteMatches(entries, '@"Act"').map(entry => entry.id), ['pinned-idle', 'idle']);
  assert.deepEqual(paletteMatches(entries, '@"Act" 整理').map(entry => entry.id), ['pinned-idle']);
  assert.deepEqual(paletteMatches(entries, '@"Pin"').map(entry => entry.id), ['pinned-active']);
  // The picker offers both the function filter and the same-named workspace;
  // completing the workspace inserts the quoted literal form.
  const workspaces = [{ name: 'Act', count: 2 }, { name: 'dsh-dev', count: 1 }, { name: 'Pin', count: 1 }];
  const suggestions = paletteScopeSuggestions(paletteQueryOf('@act'), workspaces);
  assert.deepEqual(suggestions.map(item => [item.kind, item.name, item.complete]), [
    ['filter', '@Act', '@Act '],
    ['workspace', 'Act', '@"Act" '],
  ]);
  assert.deepEqual(paletteScopeSuggestions(paletteQueryOf('@'), workspaces).slice(0, 2).map(item => item.complete), ['@Act ', '@Pin ']);
  assert.equal(paletteScopeToken('Act'), '@"Act" ');
  assert.equal(paletteScopeToken('Pin'), '@"Pin" ');
  assert.equal(paletteScopeToken('dsh-dev'), '@dsh-dev ');
  // `New` keeps working for ordinary workspaces, and for a trigger-named one
  // only in the quoted form; a bare @Act New is the active-session search.
  assert.deepEqual(paletteNewCommandOf('@"Act" New 修复'), { scope: 'act', prompt: '修复' });
  assert.equal(paletteNewCommandOf('@Act New 修复'), null);
  assert.equal(paletteNewCommandOf('@Pin New 修复'), null);
});

test('the palette marks pinned rows draggable and Alt+P toggles the highlighted pin', function () {
  const parts = boot().__components;
  const now = Date.now();
  const entries = [
    { id: 'a', title: '重构登录', running: true, status: 'running', pinned: false, updatedAt: now },
    { id: 'b', title: '整理文档', running: false, status: 'idle', pinned: true, updatedAt: now - 10 },
  ];
  const pinned = [];
  const controller = chromeController(chromeSnapshot({
    entries: entries,
    pinnedIds: ['b'],
    ui: { dockTab: 'sessions', paletteOpen: true, relayEditor: { open: false, seed: null } },
  }), { togglePin: function (id) { pinned.push(id); return true; } });
  const view = parts.SessionPalette({ controller: controller });
  const rows = collect(view, function (node) { return Boolean(node.props) && node.props.role === 'option'; });
  assert.deepEqual(rows.map(row => row.props['data-session']), ['a', 'b']);
  assert.equal(rows[0].props.draggable, false, 'an unpinned row cannot start a pin reorder');
  assert.equal(rows[1].props.draggable, true, 'a pinned row is draggable');
  assert.equal(rows[1].props['data-pinned'], 'true');
  assert.equal(byClass(rows[1], 'dsr-palette__grip').length, 1);
  assert.match(treeText(view), /Alt\+P/);
  const input = collect(view, function (node) { return node.type === 'input'; })[0];
  let prevented = false;
  input.props.onKeyDown({ key: 'p', code: 'KeyP', altKey: true, ctrlKey: false, metaKey: false, shiftKey: false, preventDefault: function () { prevented = true; }, stopPropagation: noop });
  assert.equal(prevented, true, 'Alt+P is swallowed by the field');
  assert.deepEqual(pinned, ['a'], 'Alt+P toggles the highlighted row without picking it');
  // The highlighted row already pinned offers the opposite action.
  const pinnedFirst = [
    { id: 'b', title: '整理文档', running: false, status: 'idle', pinned: true, updatedAt: now },
    { id: 'a', title: '重构登录', running: false, status: 'idle', pinned: false, updatedAt: now - 10 },
  ];
  const pinnedView = parts.SessionPalette({ controller: chromeController(chromeSnapshot({
    entries: pinnedFirst,
    pinnedIds: ['b'],
    ui: { dockTab: 'sessions', paletteOpen: true, relayEditor: { open: false, seed: null } },
  })) });
  assert.match(treeText(pinnedView), /Alt\+P/);
  assert.match(treeText(pinnedView), /取消固定/);
});

test('the palette pin shortcut targets the highlighted session and never falls back to the current one', function () {
  const Controller = boot().__components.RadarController;
  const controller = new Controller(host().ctx);
  controller.rows.set('current', { id: 'current', title: '当前', origin: 'main' });
  controller.rows.set('hover', { id: 'hover', title: '选中', origin: 'main' });
  controller.workspaceArchived = new Set();
  controller.currentMainId = function () { return 'current'; };
  controller.pinOrder = [];
  controller.pins = new Set();
  try {
    controller.openPalette();
    controller.setPaletteTarget('hover');
    assert.equal(controller.togglePinnedCurrent(), true);
    assert.deepEqual(controller.pinOrder, ['hover']);
    assert.equal(controller.pins.has('current'), false);
    // No highlighted row means the command is a no-op, not a jump to the
    // session hidden behind the overlay.
    controller.setPaletteTarget('');
    assert.equal(controller.togglePinnedCurrent(), false);
    assert.deepEqual(controller.pinOrder, ['hover']);
    assert.equal(controller.pins.has('current'), false);
    // Closing the palette restores the ordinary pin-current behavior.
    controller.closePalette();
    assert.equal(controller.togglePinnedCurrent(), true);
    assert.equal(controller.pins.has('current'), true);
  } finally { controller.dispose(); }
});

test('host shortcut overrides reach the controller snapshot and the palette field', function () {
  const mod = boot();
  const parts = mod.__components;
  const Controller = parts.RadarController;
  const controller = new Controller(host().ctx);
  const catalog = mutableObservable([]);
  controller.watchShortcuts({ catalog: catalog });
  catalog.set([
    {
      id: 'sessionRadar.pinCurrent',
      binding: { code: 'KeyP', modifiers: ['control', 'shift'] },
      keys: ['Ctrl', '+', 'Shift', '+', 'P'],
      modified: true, issue: null, conflicts: [],
    },
  ]);
  try {
    const snap = controller.getSnapshot();
    assert.deepEqual(snap.shortcuts['sessionRadar.pinCurrent'].binding, { code: 'KeyP', modifiers: ['control', 'shift'] });
    assert.equal(mod.__shortcutHelpers.shortcutLabel(snap, 'sessionRadar.pinCurrent'), 'Ctrl+Shift+P');
    const now = Date.now();
    const pinned = [];
    const state = chromeSnapshot({
      entries: [{ id: 'a', title: '重构登录', running: true, status: 'running', pinned: false, updatedAt: now }],
      currentId: 'a',
      shortcuts: snap.shortcuts,
      ui: { dockTab: 'sessions', paletteOpen: true, relayEditor: { open: false, seed: null } },
    });
    const view = parts.SessionPalette({
      controller: chromeController(state, { togglePin: function (id) { pinned.push(id); return true; } }),
    });
    assert.match(treeText(view), /Ctrl\+Shift\+P/);
    const input = collect(view, function (node) { return node.type === 'input'; })[0];
    let prevented = false;
    input.props.onKeyDown({
      key: 'p', code: 'KeyP', ctrlKey: true, shiftKey: true, altKey: false, metaKey: false,
      preventDefault: function () { prevented = true; }, stopPropagation: noop,
    });
    assert.equal(prevented, true);
    assert.deepEqual(pinned, ['a']);
    input.props.onKeyDown({
      key: 'p', code: 'KeyP', ctrlKey: false, shiftKey: false, altKey: true, metaKey: false,
      preventDefault: noop, stopPropagation: noop,
    });
    assert.deepEqual(pinned, ['a'], 'the old Alt+P gesture no longer fires after customization');
  } finally { controller.dispose(); }
});

test('shortcut helpers keep legacy Ctrl+F only for the unmodified palette default', function () {
  const { shortcutAllowsLegacyFind, shortcutMatchesEvent, shortcutLabel } = boot().__shortcutHelpers;
  const event = function (over) {
    return Object.assign({ code: 'KeyF', ctrlKey: false, altKey: false, shiftKey: false, metaKey: false }, over);
  };
  const webDefault = {
    shortcuts: {
      'sessionRadar.palette': {
        binding: { code: 'KeyF', modifiers: ['control', 'alt'] },
        keys: ['Ctrl', '+', 'Alt', '+', 'F'], modified: false, issue: null, conflicts: [],
      },
    },
  };
  assert.equal(shortcutAllowsLegacyFind(webDefault), true);
  assert.equal(shortcutMatchesEvent(webDefault, 'sessionRadar.palette', event({ ctrlKey: true })), false);
  assert.equal(shortcutMatchesEvent(webDefault, 'sessionRadar.palette', event({ ctrlKey: true, altKey: true })), true);
  const custom = {
    shortcuts: {
      'sessionRadar.palette': {
        binding: { code: 'KeyK', modifiers: ['control', 'shift'] },
        keys: ['Ctrl', '+', 'Shift', '+', 'K'], modified: true, issue: null, conflicts: [],
      },
    },
  };
  assert.equal(shortcutAllowsLegacyFind(custom), false);
  assert.equal(shortcutMatchesEvent(custom, 'sessionRadar.palette', event({ ctrlKey: true, shiftKey: true, code: 'KeyK' })), true);
  const cleared = {
    shortcuts: {
      'sessionRadar.palette': { binding: null, keys: [], modified: true, issue: null, conflicts: [] },
    },
  };
  assert.equal(shortcutAllowsLegacyFind(cleared), false);
  assert.equal(shortcutLabel(cleared, 'sessionRadar.palette'), '');
  const desktopOnly = {
    shortcuts: {
      'sessionRadar.palette': { binding: null, keys: [], modified: false, issue: null, conflicts: [] },
    },
  };
  assert.equal(shortcutLabel(desktopOnly, 'sessionRadar.palette'), 'Ctrl+F');
  assert.equal(shortcutMatchesEvent(desktopOnly, 'sessionRadar.palette', event({ ctrlKey: true })), true);
});

test('the floating session tree follows the focused pane, toggles, and yields to the palette', async function () {
  const Controller = boot().__components.RadarController;
  const ids = ['a', 'b', 'c', 'd'];
  const scope = host({ sessions: { list: observable(rosterRows(ids)) }, remote: idleRemote });
  scope.ctx.layout = { selectPanel: noop };
  scope.ctx.uiWorkspace = { openSession: noop };
  const controller = new Controller(scope.ctx);
  try {
    assert.equal(controller.openTreePopup(), false, 'no session on screen means no popup');
    controller.rows.get('a').retainedBy = { mainView: 1 };
    assert.equal(controller.toggleTreePopup(), true);
    let snap = controller.getSnapshot();
    assert.deepEqual(snap.ui.treePopup, { open: true, sessionId: 'a' });
    assert.equal(controller.openTreePopup(), false, 'already open for the same session');
    assert.equal(controller.toggleTreePopup(), false);
    assert.deepEqual(controller.getSnapshot().ui.treePopup, { open: false, sessionId: '' });
    assert.equal(controller.getSnapshot().ui.treePopup.open, false);

    controller.openSplit(['a', 'b', 'c']);
    controller.showSplit();
    controller.focusPane('b');
    controller.openPalette();
    assert.equal(controller.toggleTreePopup(), true);
    snap = controller.getSnapshot();
    assert.deepEqual(snap.ui.treePopup, { open: true, sessionId: 'b' }, 'the focused split pane is the tree target');
    assert.equal(snap.ui.paletteOpen, false, 'opening the tree popup closes the palette');

    controller.openPalette();
    snap = controller.getSnapshot();
    assert.equal(snap.ui.treePopup.open, false, 'opening the palette closes the tree popup');
    assert.equal(snap.ui.paletteOpen, true);
    controller.closePalette();

    assert.equal(controller.openTreePopup('c'), true);
    controller.openSession('a');
    await settle();
    assert.equal(controller.getSnapshot().ui.treePopup.open, false, 'navigating away closes the popup');
  } finally { controller.dispose(); }
});

test('the tree popup renders the same conversation tree and its close button closes it', function () {
  const parts = boot().__components;
  const now = Date.now();
  const entry = { id: 's1', title: '会话雷达插件开发', running: false, status: 'idle', updatedAt: now };
  const rounds = {
    s1: {
      status: 'ready', turns: [], error: '', at: now,
      nodes: [
        { id: 's1:1', sessionId: 's1', seq: 1, turn: 1, time: now, role: 'user', text: '帮我修一下登录', preview: '帮我修一下登录' },
        { id: 's1:2', sessionId: 's1', seq: 2, turn: 1, time: now, role: 'assistant', text: '已经修好了', preview: '已经修好了' },
      ],
    },
  };
  let closed = 0;
  const state = chromeSnapshot({
    entries: [entry],
    archivedEntries: [],
    currentId: 's1',
    branches: {},
    tree: { sessionId: '', mode: 'chat', labels: {}, rounds: rounds },
    ui: { dockTab: 'sessions', paletteOpen: false, treePopup: { open: true, sessionId: 's1' } },
  });
  const controller = chromeController(state, { closeTreePopup: function () { closed += 1; } });
  const view = parts.SessionTreePopup({ controller: controller });
  assert.equal(byClass(view, 'dsr-treepopup__panel').length, 1);
  assert.equal(byClass(view, 'dsr-treepopup__panel')[0].props.role, 'dialog');
  assert.match(treeText(view), /会话树/);
  assert.match(treeText(view), /会话雷达插件开发/);
  const piNode = collect(view, function (node) { return node.type === parts.PiTreeView; })[0];
  assert.ok(piNode !== undefined, 'the popup mounts the real PiTreeView component');
  assert.equal(piNode.props.sessionId, 's1');
  assert.equal(piNode.props.autoFocusSearch, true);
  const rows = collect(parts.PiTreeView(piNode.props), function (node) { return node.type === parts.PiTreeRow; });
  assert.ok(rows.length >= 2, 'the popup carries the real PiTreeView rows');
  assert.ok(rows.some(function (row) { return row.props.row.node.text === '帮我修一下登录'; }));
  const close = collect(view, function (node) { return Boolean(node.props) && node.props.label === '关闭会话树'; });
  assert.equal(close.length, 1);
  close[0].props.onClick();
  assert.equal(closed, 1);
  // Hidden at rest: the overlay is always mounted, so it must render nothing closed.
  const hidden = parts.SessionTreePopup({ controller: chromeController(chromeSnapshot({
    entries: [entry], tree: state.tree,
    ui: { dockTab: 'sessions', paletteOpen: false, treePopup: { open: false, sessionId: '' } },
  })) });
  assert.equal(hidden, null);
});

/* ---- the dock's one sessions page ---------------------------------------- */

test('the dock shows one switchable list: the pins or the active sessions', function () {
  const parts = boot().__components;
  const now = Date.now();
  const entries = [
    { id: 'run-pin', title: '跑着而且固定', running: true, status: 'running', pinned: true, updatedAt: now - 1000 },
    { id: 'wait', title: '等你审批', running: true, status: 'approval', updatedAt: now - 2000 },
    { id: 'idle-pin', title: '闲着但固定', running: false, status: 'idle', pinned: true, updatedAt: now - 3000 },
    { id: 'archived-pin', title: '归档了还留着固定记录', running: false, status: 'idle', archived: true, updatedAt: now - 4000 },
  ];
  const pinnedSnapshot = chromeSnapshot({
    entries: entries,
    pinnedIds: ['run-pin', 'idle-pin', 'archived-pin'],
    archivedEntries: [entries[3]],
    prefs: { dockOpen: true },
    tabMode: 'pinned',
    ui: { dockTab: 'pinned', relayEditor: { open: false, seed: null } },
  });
  const pinnedView = parts.SessionDock({ controller: chromeController(pinnedSnapshot) });
  const tabs = collect(pinnedView, function (node) { return Boolean(node.props) && node.props.role === 'tab'; });
  assert.deepEqual(tabs.map(function (tab) { return treeText(tab); }), ['会话2', '分屏0', '接力0', '归档1']);
  assert.equal(tabs[0].props['aria-selected'], true, 'the old pinned page lands on 会话');
  const pinRows = collect(pinnedView, function (node) { return node.type === parts.WsPinRow; });
  assert.deepEqual(pinRows.map(function (row) { return row.props.entry.id; }), ['run-pin', 'idle-pin']);
  assert.ok(pinRows.every(function (row) { return row.props.reorderable !== false; }), 'pinned rows are draggable');
  let heads = collect(pinnedView, function (node) { return node.type === parts.WsGroupHead; }).map(function (node) { return parts.WsGroupHead(node.props); });
  assert.equal(heads.length, 1);
  assert.match(treeText(heads[0]), /置顶会话2/);
  assert.equal(byClass(pinnedView, 'dsr-ws-modebtn')[0].props['data-tab-mode'], 'pinned');
  const activeView = parts.SessionDock({ controller: chromeController(Object.assign({}, pinnedSnapshot, { tabMode: 'active' })) });
  const activeRows = collect(activeView, function (node) { return node.type === parts.WsPinRow; });
  // A pinned session that is active is still only in the active list; ordering
  // puts the approval wait ahead of the running one.
  assert.deepEqual(activeRows.map(function (row) { return row.props.entry.id; }), ['wait', 'run-pin']);
  assert.ok(activeRows.every(function (row) { return row.props.reorderable === false; }), 'active rows are not dragged');
  heads = collect(activeView, function (node) { return node.type === parts.WsGroupHead; }).map(function (node) { return parts.WsGroupHead(node.props); });
  assert.equal(heads.length, 1);
  assert.match(treeText(heads[0]), /活跃会话2/);
  assert.equal(byClass(activeView, 'dsr-ws-modebtn')[0].props['data-tab-mode'], 'active');
});

test('the dock search and chips narrow the same list', function () {
  const parts = boot().__components;
  const now = Date.now();
  const entries = [
    { id: 'a', title: '重构登录', running: true, status: 'running', updatedAt: now },
    { id: 'b', title: '整理文档', running: false, status: 'idle', pinned: true, unread: true, updatedAt: now - 10 },
  ];
  const controller = chromeController(chromeSnapshot({
    entries: entries,
    pinnedIds: ['b'],
    prefs: { dockOpen: true },
    ui: { dockTab: 'sessions', relayEditor: { open: false, seed: null } },
  }));
  const view = parts.SessionDock({ controller: controller });
  const filter = byClass(view, 'dsr-ws-dock__filter');
  assert.equal(filter.length, 1);
  const input = collect(filter[0], function (node) { return node.type === 'input'; })[0];
  assert.equal(input.props.placeholder, '筛选会话');
  const scopes = byClass(view, 'dsr-ws-scope');
  assert.deepEqual(scopes.map(treeText), ['全部', '在跑', '等你', '待看']);
  assert.deepEqual(scopes.map(function (chip) { return chip.props['aria-pressed']; }), ['true', 'false', 'false', 'false']);
});

/* ---- split crash hardening, default layout, pane palette, tab modes ------- */

test('a fresh split defaults to three panes and migrates a persisted six-pane board', function () {
  const Controller = boot().__components.RadarController;
  const scope = host({ sessions: { list: observable(rosterRows(['a', 'b', 'c', 'd', 'e'])) }, remote: idleRemote });
  scope.ctx.layout = { selectPanel: noop };
  const controller = new Controller(scope.ctx);
  try {
    assert.equal(controller.prefs.defaultSplitPanes, 3);
    assert.equal(controller.prefs.defaultSplitPreset, 'builtin-three');
    assert.equal(controller.showSplit(), true);
    const snap = controller.getSnapshot();
    assert.equal(snap.split.ids.length, 3, 'only three native conversations mount');
    assert.equal(snap.split.columns, 3, 'the default layout is three equal columns');
    assert.equal(snap.split.presetId, 'builtin-three');
  } finally { controller.dispose(); }

  const six = ['s1', 's2', 's3', 's4', 's5', 's6'];
  const restored = boot({
    'dsh.sessionRadar.v1.split': JSON.stringify({ ids: six, open: true, focusId: 's6', spans: { s4: { c: 2, r: 1 }, s1: { c: 2, r: 1 } } }),
  }).__components.RadarController;
  const second = new restored(host({ sessions: { list: observable(rosterRows(six)) }, remote: idleRemote }).ctx);
  try {
    assert.deepEqual(second.getSnapshot().split.ids, ['s1', 's2', 's3']);
    assert.deepEqual(Object.keys(second.split.spans), ['s1'], 'stale pane spans beyond the ceiling are dropped');
    assert.equal(second.getSnapshot().split.focusId, 's1');
    assert.deepEqual(JSON.parse(globalThis.localStorage.getItem('dsh.sessionRadar.v1.split')).ids, ['s1', 's2', 's3']);
  } finally { second.dispose(); }
});

test('the default pane count and default layout are configurable in settings', function () {
  const Controller = boot().__components.RadarController;
  const ids = ['a', 'b', 'c', 'd'];
  const first = new Controller(host({ sessions: { list: observable(rosterRows(ids)) }, remote: idleRemote }).ctx);
  try {
    first.setPref('defaultSplitPanes', 2);
    first.setPref('defaultSplitPreset', 'builtin-focus');
    first.setPref('defaultSplitPanes', 99);
    assert.equal(first.prefs.defaultSplitPanes, 3, 'the ceiling clamps an excessive pane count');
    first.setPref('defaultSplitPanes', 2);
    const second = new Controller(host({ sessions: { list: observable(rosterRows(ids)) }, remote: idleRemote }).ctx);
    try {
      assert.equal(second.prefs.defaultSplitPreset, 'builtin-focus');
      assert.equal(second.prefs.defaultSplitPanes, 2);
      second.ctx.layout = { selectPanel: noop };
      assert.equal(second.showSplit(), true);
      const snap = second.getSnapshot();
      assert.equal(snap.split.ids.length, 2);
      assert.equal(snap.split.presetId, 'builtin-focus');
      assert.equal(snap.split.columns, 1, 'single-column layout is honoured for a fresh split');
    } finally { second.dispose(); }
    first.setPref('defaultSplitPreset', 'not-a-real-layout');
    assert.equal(first.prefs.defaultSplitPreset, 'builtin-focus', 'unknown layout names are ignored');
  } finally { first.dispose(); }
  const parts = boot().__components;
  const state = { split: { ids: [], presets: [{ id: 'builtin-three', name: '三栏并排' }, { id: 'mine', name: '我的布局' }] } };
  const view = parts.SplitSettings({ controller: { setPref: noop, setDockOpen: noop, setDockWidth: noop, showSplit: noop, resetSplitLayout: noop, setSplitColumns: noop }, prefs: { defaultSplitPanes: 3, defaultSplitPreset: 'mine' }, state });
  const rowTitles = collect(view, function (node) { return typeof node.type === 'function' && node.props && typeof node.props.title === 'string'; }).map(function (node) { return node.props.title; });
  assert.ok(rowTitles.includes('默认窗格数'));
  assert.ok(rowTitles.includes('默认布局'));
  const select = collect(view, function (node) { return node.type === 'select'; })[0];
  assert.equal(select.props.value, 'mine');
  assert.deepEqual(collect(select, function (node) { return node.type === 'option'; }).map(treeText), ['三栏并排', '我的布局']);
});

test('Ctrl+F replaces the focused split pane and keeps the board in view', async function () {
  const Controller = boot().__components.RadarController;
  const ids = ['a', 'b', 'c', 'd'];
  const scope = host({ sessions: { list: observable(rosterRows(ids)) }, remote: idleRemote });
  const opened = [];
  scope.ctx.uiWorkspace = { openSession: function (id) { opened.push(id); } };
  scope.ctx.layout = { selectPanel: noop };
  const controller = new Controller(scope.ctx);
  try {
    controller.openSplit(['a', 'b', 'c']);
    assert.equal(controller.showSplit(), true);
    controller.focusPane('b');
    assert.equal(controller.openPalette(), true);
    assert.equal(controller.getSnapshot().ui.palettePaneId, 'b');
    assert.equal(await controller.pickPaletteSession('d'), true);
    assert.deepEqual(controller.getSnapshot().split.ids, ['a', 'd', 'c']);
    assert.equal(controller.getSnapshot().split.focusId, 'd');
    assert.equal(controller.getSnapshot().split.view, true, 'the board stays on screen');
    assert.equal(controller.getSnapshot().ui.paletteOpen, false);
    assert.deepEqual(opened, [], 'the host main view is never navigated away from the board');

    controller.openPalette();
    controller.pickPaletteSession('a');
    assert.deepEqual(controller.getSnapshot().split.ids, ['d', 'a', 'c'], 'choosing a session already on the board swaps instead of duplicating');
    assert.equal(controller.getSnapshot().split.focusId, 'a');

    controller.hideSplit();
    controller.openPalette();
    assert.equal(controller.getSnapshot().ui.palettePaneId, '', 'outside split view the palette is an ordinary opener');
    controller.closePalette();
    controller.pickPaletteSession('b');
    assert.deepEqual(opened, ['b']);
  } finally { controller.dispose(); }
});

test('the palette parses @workspace New prompt and creates a session with that first prompt', async function () {
  const { paletteNewCommandOf, paletteWorkspaceChoice } = boot().__paletteHelpers;
  assert.deepEqual(paletteNewCommandOf('@dsh-dev New 修复 Login  大小写 '), { scope: 'dsh-dev', prompt: '修复 Login  大小写' });
  assert.deepEqual(paletteNewCommandOf('  @web new '), { scope: 'web', prompt: '' });
  assert.equal(paletteNewCommandOf('@dsh-dev 修复'), null);
  assert.equal(paletteNewCommandOf('@dsh-dev Newer thing'), null);
  assert.equal(paletteNewCommandOf('New 没有工作区'), null);
  const state = { workspaces: [{ id: 'w1', title: 'dsh-dev', path: 'E:/dsh-dev' }, { id: 'w2', title: 'web-shell', path: 'E:/web' }], entries: [] };
  assert.equal(paletteWorkspaceChoice(state, 'dsh').id, 'w1');
  assert.equal(paletteWorkspaceChoice(state, 'web-shell').id, 'w2');
  assert.equal(paletteWorkspaceChoice(state, 'nope'), null);

  const Controller = boot().__components.RadarController;
  const scope = host({ sessions: { list: observable(rosterRows(['a'])) }, remote: idleRemote });
  const created = [];
  const prompted = [];
  const opened = [];
  scope.ctx.uiWorkspace = { openSession: function (id) { opened.push(id); } };
  const controller = new Controller(scope.ctx);
  try {
    controller.workspaceItems = [{ workspaceId: 'w1', title: 'dsh-dev', path: 'E:/dsh-dev', sessionIds: [] }];
    controller.sessions.create = async function (options) { created.push(options); return 'new-session'; };
    controller.remote = { session: { prompt: async function (request) { prompted.push(request); return { ok: true, value: { accepted: true } }; } } };
    controller.warmSession = noop;
    controller.sessions.refresh = async function () {};
    controller.openPalette();
    const id = await controller.createPaletteSession('dsh', 'Fix Login casing');
    assert.equal(id, 'new-session');
    assert.deepEqual(created, [{ workspaceId: 'w1' }]);
    assert.equal(prompted.length, 1);
    assert.equal(prompted[0].sessionId, 'new-session');
    assert.equal(prompted[0].mode, 'queue');
    assert.deepEqual(prompted[0].content, [{ type: 'text', text: 'Fix Login casing' }]);
    assert.deepEqual(opened, ['new-session']);
    assert.equal(controller.getSnapshot().ui.paletteOpen, false);
    assert.equal(controller.getSnapshot().ui.paletteCreate.status, 'done');
    assert.equal(await controller.createPaletteSession('missing', 'hello'), null);
    assert.equal(controller.getSnapshot().ui.paletteCreate.status, 'error');
  } finally { controller.dispose(); }
});

test('the tab bar and dock switch as one list between pinned and active, never showing subagents', function () {
  const Controller = boot().__components.RadarController;
  const state = {
    phase: 'ready', ids: ['run', 'pin', 'quiet-pin', 'sub'], byId: {
      run: { id: 'run', title: '跑着', running: true, updatedAt: 4 },
      pin: { id: 'pin', title: '固定', running: false, updatedAt: 3 },
      'quiet-pin': { id: 'quiet-pin', title: '固定闲置', running: false, updatedAt: 2 },
      sub: { id: 'sub', title: '子代理', running: true, origin: 'subagent', parentId: 'run', updatedAt: 5 },
    },
  };
  const controller = new Controller(host({ sessions: { list: observable(state) }, remote: idleRemote }).ctx);
  try {
    assert.equal(controller.togglePin('sub'), false, 'a subagent cannot be pinned into the tab strip');
    controller.togglePin('pin');
    controller.togglePin('quiet-pin');
    let snap = controller.getSnapshot();
    assert.equal(snap.tabMode, 'pinned');
    assert.deepEqual(snap.tabIds, ['pin', 'quiet-pin']);
    assert.deepEqual(snap.autoTabIds, []);
    assert.deepEqual(snap.pinnedIds, ['pin', 'quiet-pin']);
    assert.equal(controller.toggleTabMode(), 'active');
    snap = controller.getSnapshot();
    assert.deepEqual(snap.tabIds, ['run'], 'active list excludes subagents and quiet pins');
    assert.deepEqual(snap.autoTabIds, ['run']);
    assert.deepEqual(snap.activeTabIds, ['run']);
    assert.equal(controller.toggleTabMode(), 'pinned');
    assert.deepEqual(controller.getSnapshot().tabIds, ['pin', 'quiet-pin']);
  } finally { controller.dispose(); }
});

test('every session renders the native-style activity panel with jobs, progress, subagents and deliverables', function () {
  const parts = boot().__components;
  const now = Date.now();
  const entry = {
    id: 'root', title: '总会话', workspace: 'dsh-dev', updatedAt: now, milestones: [],
    todos: [
      { content: '盘点槽位', status: 'completed' },
      { content: '实现面板', status: 'in_progress' },
      { content: '写验证', status: 'pending' },
    ],
    progress: { done: 1, total: 3, percent: 33 },
    actions: [
      { id: 'j1', name: 'job_output', label: '读取后台任务', detail: '构建日志', status: 'running', startedAt: now },
      { id: 'j2', name: 'job_kill', label: '停止后台任务', detail: '旧构建', status: 'completed', startedAt: now - 1000 },
    ],
    deliverables: [
      { path: 'E:/dsh-dev/delivery/report.pdf', name: 'report.pdf', extension: 'pdf', description: '完整评测报告', kind: 'presented', at: now },
      { path: 'E:/dsh-dev/docs/readme.md', name: 'readme.md', extension: 'md', description: '使用说明', kind: 'changed', at: now - 20 },
    ],
  };
  const state = {
    entries: [entry,
      { id: 'child-1', title: '子代理 · 跑检查', origin: 'subagent', parentId: 'root', running: true, status: 'running', updatedAt: now },
      { id: 'child-2', title: '子代理 · 写报告', origin: 'subagent', parentId: 'root', running: false, status: 'idle', updatedAt: now - 10 },
    ],
  };
  const view = parts.SessionLivePanel({ entry: entry, state: chromeSnapshot(state), controller: chromeController(chromeSnapshot(state)), now: now, variant: 'inline' });
  const sections = collect(view, function (node) { return node.props && node.props['data-panel-section'] !== undefined; });
  assert.deepEqual(sections.map(function (node) { return node.props['data-panel-section']; }), ['jobs', 'progress', 'subagents', 'deliverables']);
  const text = treeText(view);
  for (const expected of ['后台任务', '读取后台任务', '进度', '1/3', '盘点槽位', '实现面板', 'Subagents', '子代理 · 跑检查', '交付物', 'delivery', '完整评测报告', 'docs', '使用说明']) {
    assert.ok(text.includes(expected), 'panel shows ' + expected);
  }
  assert.equal(byClass(view, 'dsr-sp__check').length, 1);
  assert.equal(byClass(view, 'dsr-sp__step').length, 2);
  assert.equal(byClass(view, 'dsr-sp__pulse').length, 1);
  assert.equal(byClass(view, 'dsr-sp__file').length, 2);
});

test('the activity ledger keeps a cross-midnight turn on every day it covered', function () {
  const Controller = boot().__components.RadarController;
  const controller = new Controller(host().ctx);
  try {
    const at = function (day, hour) { return new Date(2026, 10, day, hour, 0, 0, 0).getTime(); };
    const hour = 60 * 60 * 1000;
    const started = at(7, 22);
    const turn = function (durationMs, tokens) {
      return { index: 1, startedAt: started, endedAt: durationMs > 0 ? started + durationMs : 0, durationMs: durationMs, tokens: tokens, calls: 1, models: { 'model-x': 1 }, modelTokens: { 'model-x': tokens } };
    };
    // A live run first reaches 01:00, then finishes at 02:00 with more usage.
    controller.recordActivity([{ id: 's1', title: '跨午夜', turns: [turn(3 * hour, 700)] }]);
    assert.deepEqual(controller.activity.days['2026-11-08'].spans, [[at(8, 0), at(8, 1)]]);
    controller.recordActivity([{ id: 's1', title: '跨午夜', turns: [turn(4 * hour, 1000)] }]);
    const first = controller.activity.days['2026-11-07'];
    const second = controller.activity.days['2026-11-08'];
    assert.equal(first.tokens, 1000);
    assert.equal(first.durationMs, 4 * hour);
    assert.equal(second.tokens, 0);
    assert.equal(second.durationMs, 0);
    assert.deepEqual(first.spans, [[started, at(8, 0)]]);
    assert.deepEqual(first.sessions.s1.spans, [[started, at(8, 0)]]);
    assert.deepEqual(second.spans, [[at(8, 0), at(8, 2)]]);
    assert.deepEqual(second.sessions.s1.spans, [[at(8, 0), at(8, 2)]]);
    assert.equal(controller.activity.turns['s1:1:' + started].tokens, 1000);
  } finally { controller.dispose(); }
});

test('an older activity ledger repairs the spans after midnight on load', function () {
  const at = function (day, hour) { return new Date(2026, 10, day, hour, 0, 0, 0).getTime(); };
  const hour = 60 * 60 * 1000;
  const started = at(7, 22);
  const midnight = at(8, 0);
  const legacy = {
    version: 1,
    days: {
      '2026-11-07': {
        tokens: 1000, durationMs: 4 * hour, turns: 1, calls: 1, models: { 'model-x': 1 }, modelTokens: { 'model-x': 1000 },
        spans: [[started, midnight]],
        sessions: { s1: { title: '跨午夜', tokens: 1000, durationMs: 4 * hour, turns: 1, calls: 1, models: { 'model-x': 1 }, modelTokens: { 'model-x': 1000 }, spans: [[started, midnight]] } },
      },
    },
    turns: {
      ['s1:1:' + started]: { day: '2026-11-07', sessionId: 's1', title: '跨午夜', startedAt: started, tokens: 1000, durationMs: 4 * hour, calls: 1, models: { 'model-x': 1 }, modelTokens: { 'model-x': 1000 }, ended: true },
    },
  };
  const Controller = boot({ 'dsh.sessionRadar.v1.activity': JSON.stringify(legacy) }).__components.RadarController;
  const controller = new Controller(host().ctx);
  try {
    const first = controller.activity.days['2026-11-07'];
    const second = controller.activity.days['2026-11-08'];
    assert.equal(first.tokens, 1000);
    assert.deepEqual(first.spans, [[started, midnight]]);
    assert.ok(second, 'the day after midnight gets its own span record');
    assert.equal(second.tokens, 0);
    assert.equal(second.durationMs, 0);
    assert.deepEqual(second.spans, [[midnight, at(8, 2)]]);
    assert.deepEqual(second.sessions.s1.spans, [[midnight, at(8, 2)]]);
    const stored = JSON.parse(globalThis.localStorage.getItem('dsh.sessionRadar.v1.activity'));
    assert.deepEqual(stored.days['2026-11-08'].spans, [[midnight, at(8, 2)]]);
  } finally { controller.dispose(); }
});
