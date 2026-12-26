/**
 * Browser-style session chrome: pinned tabs across the top, a right-hand dock,
 * a monitor board that watches several sessions at once, the rewind dialog and
 * the archive policy controls.
 *
 * Everything here reads the same RadarController snapshot as the radar board.
 * Expensive work (diffs, candidate scans) is deferred until a row is opened or
 * memoised on the snapshot identity, so a 64 ms telemetry publish never walks a
 * long transcript.
 */

const WS_TAB_HEIGHT = 38;
/** Matches the controller ceiling: each pane mounts one full native conversation. */
const WS_MAX_PANES = 3;
/* ---- small shared reads --------------------------------------------------- */

function wsEntry(state, id) {
  const entries = Array.isArray(state.entries) ? state.entries : [];
  const archived = Array.isArray(state.archivedEntries) ? state.archivedEntries : [];
  return entries.find(item => item.id === id) || archived.find(item => item.id === id) || null;
}

function wsLive(state) {
  return Array.isArray(state.entries) ? state.entries.filter(entry => entry.archived !== true) : [];
}

function wsTitle(entry, id) {
  return (entry && (entry.title || entry.name)) || id || '未命名会话';
}

function wsWorkspace(entry) {
  return (entry && (entry.workspace || entry.workspaceTitle)) || '未分组';
}

function wsMark(entry, id) {
  return sessionMark(wsTitle(entry, id));
}

/** Active session chrome: working, waiting on you, or finished and unreviewed. */
function wsTabActive(entry) {
  return typeof entryIsTabActive === 'function' ? entryIsTabActive(entry) : entry !== null && entry !== undefined && entry.origin !== 'subagent'
    && (entry.running === true || entry.unread === true || ['running', 'tool', 'approval', 'question'].includes(entry.status));
}

function wsTone(entry) {
  if (!entry) return 'idle';
  if (entry.stalled === true) return 'stalled';
  if (entry.status === 'approval' || entry.status === 'question') return entry.status;
  if (entry.running === true || entry.status === 'tool') return entry.status === 'tool' ? 'tool' : 'running';
  if (entry.unread === true) return 'unread';
  return 'idle';
}

function wsStatus(entry) {
  if (!entry) return '未知';
  if (entry.stalled === true) return '疑似卡住';
  if (entry.status === 'approval') return '等待审批';
  if (entry.status === 'question') return '等待回答';
  if (entry.currentTool) return entry.currentTool.label || entry.currentTool.name || '调用工具';
  if (entry.statusLabel) return entry.statusLabel;
  if (entry.running === true) return '运行中';
  return entry.unread === true ? '待查看' : '已结束';
}

function wsAction(entry) {
  if (!entry) return '没有读到这个会话';
  if (entry.stalled === true) return '工具调用超过安全区间';
  if (entry.status === 'approval') return '等你批准下一步';
  if (entry.status === 'question') return '等你补充信息';
  if (entry.currentTool) return (entry.currentTool.detail || entry.currentTool.name || '正在调用工具');
  if (entry.lastAction) return (entry.lastAction.detail || entry.lastAction.label || entry.lastAction.name || '最近的工具调用');
  if (entry.running === true) return entry.currentTodo ? entry.currentTodo.content : (entry.reasoning || '正在推进本轮');
  return entry.summary || '最近没有新的动作';
}

function wsAgo(at, now) {
  const value = Number(at) || 0;
  if (value <= 0) return '';
  const delta = Math.max(0, Number(now) - value);
  if (delta < 60 * 1000) return '刚刚';
  if (delta < 60 * 60 * 1000) return Math.floor(delta / 60000) + ' 分钟前';
  if (delta < 24 * 60 * 60 * 1000) return Math.floor(delta / 3600000) + ' 小时前';
  if (delta < 30 * 24 * 60 * 60 * 1000) return Math.floor(delta / 86400000) + ' 天前';
  return Math.floor(delta / (30 * 86400000)) + ' 个月前';
}

function wsShortPath(path) {
  const text = String(path || '');
  if (text === '') return '未命名文件';
  const parts = text.split(/[\\/]+/).filter(Boolean);
  if (parts.length <= 2) return text;
  return '…/' + parts.slice(-2).join('/');
}

function wsDiffTotals(changes) {
  const list = Array.isArray(changes) ? changes : [];
  let added = 0;
  let removed = 0;
  const paths = [];
  for (const change of list) {
    added += Math.max(0, Number(change.added) || 0);
    removed += Math.max(0, Number(change.removed) || 0);
    if (typeof change.path === 'string' && !paths.includes(change.path)) paths.push(change.path);
  }
  return { added, removed, files: paths.length, paths };
}

/** Read a drag payload the board and the dock share: a pane move or a session. */
function dragPayload(event) {
  if (event === null || event === undefined || event.dataTransfer === null || event.dataTransfer === undefined) return null;
  let raw = '';
  try { raw = event.dataTransfer.getData('text/plain') || ''; } catch (error) { raw = ''; }
  const colon = raw.indexOf(':');
  if (colon <= 0) return null;
  const kind = raw.slice(0, colon);
  const id = raw.slice(colon + 1);
  if (id === '') return null;
  if (kind === 'dsr-pane') return { kind: 'pane', id: id };
  if (kind === 'dsr-session') return { kind: 'session', id: id };
  return null;
}

/** Whether a drag can land here at all (dragover cannot read the payload). */
function dragCarriesText(event) {
  const transfer = event === null || event === undefined ? null : event.dataTransfer;
  if (transfer === null || transfer === undefined || transfer.types === undefined) return false;
  return Array.from(transfer.types).includes('text/plain');
}

function useWsNow(active, fast) {
  const [now, setNow] = useState(Date.now());
  useEffect(function () {
    const interval = active ? (fast ? 1000 : 5000) : 20000;
    const timer = setInterval(function () { setNow(Date.now()); }, interval);
    return function () { clearInterval(timer); };
  }, [active, fast]);
  return now;
}

/* ---- top tab bar ---------------------------------------------------------- */

function WsTabPicker(props) {
  const state = props.state;
  const controller = props.controller;
  const split = state.split || {};
  const [query, setQuery] = useState('');
  const inputRef = useRef(null);
  const wrapRef = useRef(null);
  const entries = useMemo(function () {
    const pinned = new Set(Array.isArray(state.pinnedIds) ? state.pinnedIds : []);
    const needle = query.trim().toLowerCase();
    return wsLive(state)
      .filter(entry => entry.origin !== 'subagent' && !pinned.has(entry.id))
      .filter(entry => needle === '' || (wsTitle(entry, entry.id) + ' ' + wsWorkspace(entry)).toLowerCase().includes(needle))
      .sort(function (a, b) { return (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0); })
      .slice(0, 30);
  }, [state.entries, state.pinnedIds, query]);
  useEffect(function () {
    const timer = setTimeout(function () { if (inputRef.current) inputRef.current.focus(); }, 40);
    return function () { clearTimeout(timer); };
  }, []);
  useEffect(function () {
    const close = function (event) {
      if (wrapRef.current !== null && !wrapRef.current.contains(event.target)) props.onClose();
    };
    document.addEventListener('pointerdown', close, true);
    return function () { document.removeEventListener('pointerdown', close, true); };
  }, [props.onClose]);
  const choose = function (entry) {
    controller.togglePin(entry.id);
    // The new pin must be visible at once, so the bar follows it to pin mode.
    if (typeof controller.setTabMode === 'function') controller.setTabMode('pinned');
    else if (typeof controller.setPref === 'function') controller.setPref('tabMode', 'pinned');
    if (split.view === true) controller.addToSplit(entry.id);
    else controller.openSession(entry.id);
    props.onClose();
  };
  return h('div', { className: 'dsr-tabbar__picker', ref: wrapRef, role: 'dialog', 'aria-label': '把会话固定到标签栏' }, [
    h('div', { className: 'dsr-tabbar__pickhead', key: 'head' }, [
      h(Icon, { name: 'search', size: 12, key: 'i' }),
      h('input', {
        ref: inputRef, type: 'search', className: 'dsr-tabbar__picksearch', value: query,
        placeholder: '搜索并固定一个会话', 'aria-label': '搜索会话',
        onChange: function (event) { setQuery(event.target.value); },
        onKeyDown: function (event) { if (event.key === 'Escape') { event.preventDefault(); props.onClose(); } },
        key: 'input',
      }),
    ]),
    h('div', { className: 'dsr-tabbar__picklist', key: 'list' }, entries.length === 0
      ? h('p', { className: 'dsr-tabbar__pickempty' }, query.trim() === '' ? '没有更多可固定的会话了。' : '没有匹配的会话。')
      : entries.map(function (entry) {
        return h('button', {
          type: 'button', key: entry.id, className: 'dsr-tabbar__pickrow',
          title: '固定并打开：' + wsTitle(entry, entry.id),
          onClick: function () { choose(entry); },
        }, [
          h('span', { className: 'dsr-tabbar__pickmark', key: 'mark' }, wsMark(entry, entry.id)),
          h('span', { className: 'dsr-tabbar__pickcopy', key: 'copy' }, [
            h('span', { className: 'dsr-tabbar__picktitle', key: 't' }, wsTitle(entry, entry.id)),
            h('span', { className: 'dsr-tabbar__pickmeta', key: 'm' }, [wsWorkspace(entry), wsStatus(entry), wsAgo(entry.updatedAt, Date.now())].filter(Boolean).join(' · ')),
          ]),
          h('span', { className: 'dsr-tabbar__pickdot', 'data-tone': wsTone(entry), key: 'dot' }),
        ]);
      })),
    h('div', { className: 'dsr-tabbar__pickfoot', key: 'foot' }, [
      h('span', { key: 'hint' }, entries.length + ' 个可固定'),
      h('button', {
        type: 'button', key: 'radar', className: 'dsr-tabbar__picklink',
        onClick: function () { props.onClose(); controller.openOverview(); },
      }, '打开雷达'),
    ]),
  ]);
}

function WorkspaceTabs(props) {
  const controller = props.controller;
  const state = useRadar(controller);
  const prefs = state.prefs || {};
  const visible = prefs.tabBar !== false;
  const pinned = Array.isArray(state.pinnedIds) ? state.pinnedIds : [];
  const split = state.split || {};
  const currentId = state.currentId || '';
  const splitView = split.view === true;
  const activeId = splitView ? (split.focusId || '') : currentId;
  const [picker, setPicker] = useState(false);
  const [dragId, setDragId] = useState('');
  const [overId, setOverId] = useState('');
  const listRef = useRef(null);
  const autoIds = Array.isArray(state.autoTabIds) ? state.autoTabIds : [];
  const mode = (state.tabMode || prefs.tabMode) === 'active' ? 'active' : 'pinned';
  const orderedTabIds = Array.isArray(state.tabIds) ? state.tabIds : pinned;
  const tabEntry = function (id) {
    const entry = wsEntry(state, id);
    return entry === null || entry.origin === 'subagent' ? null : entry;
  };
  const shownTabCount = orderedTabIds.filter(function (id) { return tabEntry(id) !== null; }).length;
  useEffect(function () {
    if (!visible) return undefined;
    document.body.classList.add('dsr-has-tabs');
    document.documentElement.style.setProperty('--dsr-tabbar-h', WS_TAB_HEIGHT + 'px');
    // Start the strip to the right of the host Sidebar instead of covering its
    // own top strip: the width has no public token, so measure the actual
    // column and keep the custom property in sync while it is dragged.
    const sidebar = typeof document.querySelector === 'function' ? document.querySelector('[class*="sidebarCol"]') : null;
    let observer = null;
    const measure = function () {
      if (!sidebar || typeof document.documentElement.style.setProperty !== 'function') return;
      const rect = sidebar.getBoundingClientRect();
      const width = rect.width > 0 ? Math.round(rect.width) : 0;
      document.documentElement.style.setProperty('--dsr-sidebar-w', width + 'px');
    };
    measure();
    if (sidebar && typeof ResizeObserver === 'function') {
      try {
        observer = new ResizeObserver(measure);
        observer.observe(sidebar);
      } catch (error) { observer = null; }
    }
    if (typeof window !== 'undefined') window.addEventListener('resize', measure);
    return function () {
      document.body.classList.remove('dsr-has-tabs');
      document.documentElement.style.removeProperty('--dsr-tabbar-h');
      document.documentElement.style.removeProperty('--dsr-sidebar-w');
      document.documentElement.style.removeProperty('--dsr-center-top');
      if (observer) { try { observer.disconnect(); } catch (error) { /* already gone */ } }
      if (typeof window !== 'undefined') window.removeEventListener('resize', measure);
    };
  }, [visible]);
  useEffect(function () {
    if (!visible || !listRef.current) return;
    const active = listRef.current.querySelector('[data-active="true"]');
    if (active && typeof active.scrollIntoView === 'function') active.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [activeId, visible, shownTabCount, mode]);
  if (!visible) return null;
  const focus = function (id) {
    if (splitView) {
      if (!split.ids || !split.ids.includes(id)) controller.addToSplit(id);
      else focusSplitPane(controller, id);
      return;
    }
    if (id === currentId) return;
    controller.openSession(id);
  };
  // Only a pinned tab can be closed here: a tab that rode in because its
  // session is live has no × for a reason, and middle-click or Delete must not
  // turn it into a permanent pin behind the reader's back.
  const remove = function (id) {
    if (!pinned.includes(id)) return;
    controller.togglePin(id);
  };
  const drop = function (targetId) {
    if (dragId === '' || dragId === targetId) return;
    // Resolve the target on the controller's own pin order: the visible ids can
    // be a filtered view of it (a stale pin whose session is not in the catalog
    // yet), and an index from the filtered list lands one slot off.
    if (typeof controller.reorderPinOnto === 'function') controller.reorderPinOnto(dragId, targetId);
  };
  const tabs = orderedTabIds.map(function (id) {
    const entry = tabEntry(id);
    if (entry === null) return null;
    const title = wsTitle(entry, id);
    const active = activeId === id && (splitView || currentId === id);
    const inSplit = Array.isArray(split.ids) && split.ids.includes(id);
    const tone = wsTone(entry);
    // The ring says what the tab is doing without a second glyph: green light
    // while it works, red once a tool call runs long, an amber outline for a
    // round nobody has looked at yet.
    const ring = entryRing(entry, { stallMs: state.ringStallMs });
    const auto = autoIds.includes(id);
    const tab = h('div', {
      key: 'tab-' + id,
      className: cx('dsr-tabbar__tab', active && 'is-active', inSplit && split.open && 'is-split', overId === id && dragId !== id && 'is-over', dragId === id && 'is-dragging', auto && 'is-auto'),
      role: 'tab',
      tabIndex: 0,
      'aria-selected': active ? 'true' : 'false',
      'data-active': active ? 'true' : 'false',
      'data-tone': tone,
      'data-ring': ring,
      'data-auto': auto ? 'true' : 'false',
      title: title + ' · ' + wsStatus(entry) + (auto ? ' · 活跃自动上栏' : '') + (splitView ? ' · 点击聚焦这个分屏' : ' · 点击打开'),
      draggable: !auto,
      onDragStart: function (event) {
        setDragId(id);
        try {
          event.dataTransfer.effectAllowed = 'copyMove';
          event.dataTransfer.setData('text/plain', 'dsr-session:' + id);
        } catch (error) { /* older webview */ }
      },
      onDragEnd: function () { setDragId(''); setOverId(''); },
      onDragOver: function (event) {
        // An auto tab is not a drop target: it is not in the pin order, so a
        // highlight there would promise a move the drop cannot keep.
        if (auto || dragId === '' || dragId === id) return;
        event.preventDefault();
        try { event.dataTransfer.dropEffect = 'move'; } catch (error) { /* no-op */ }
        if (overId !== id) setOverId(id);
      },
      onDragLeave: function () { if (overId === id) setOverId(''); },
      onDrop: function (event) {
        event.preventDefault();
        drop(id);
        setDragId('');
        setOverId('');
      },
      onClick: function () { focus(id); },
      onKeyDown: function (event) {
        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); focus(id); }
        if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); remove(id); }
      },
      onAuxClick: function (event) { if (event.button === 1) { event.preventDefault(); remove(id); } },
    }, [
      ring === 'run' || ring === 'stalled'
        ? h('span', { className: 'dsr-tabbar__live', key: 'live', 'data-ring': ring, 'aria-hidden': 'true' })
        : h('span', { className: 'dsr-tabbar__dot', key: 'dot', 'data-tone': tone }),
      h('span', { className: 'dsr-tabbar__mark', key: 'mark' }, wsMark(entry, id)),
      h('span', { className: 'dsr-tabbar__label', key: 'label' }, title),
      ring === 'review' ? h('span', { className: 'dsr-tabbar__badge', key: 'badge', title: '完成了，等你验收' }, '•') : null,
      inSplit && split.open ? h('span', { className: 'dsr-tabbar__splitmark', key: 'splitmark', title: '正在分屏监控' }, h(Icon, { name: 'split', size: 10 })) : null,
      auto
        ? null
        : h('button', {
          type: 'button', className: 'dsr-tabbar__close', key: 'close', tabIndex: -1,
          title: '取消固定「' + title + '」', 'aria-label': '取消固定 ' + title,
          onClick: function (event) { event.stopPropagation(); remove(id); },
        }, h(Icon, { name: 'close', size: 9 })),
    ]);
    return tab;
  });
  const working = wsLive(state).filter(entry => entry.running === true).length;
  const reviewing = wsLive(state).filter(entry => entry.unread === true && entry.running !== true).length;
  const addTab = h('button', {
    type: 'button', key: 'add', className: cx('dsr-tabbar__add', picker && 'is-open'),
    title: '固定一个会话', 'aria-label': '固定一个会话',
    onClick: function () { setPicker(!picker); },
  }, h(Icon, { name: 'plus', size: 11 }));
  const switchMode = function () {
    if (typeof controller.toggleTabMode === 'function') controller.toggleTabMode();
    else if (typeof controller.setPref === 'function') controller.setPref('tabMode', mode === 'active' ? 'pinned' : 'active');
  };
  const modeButton = h('button', {
    type: 'button', key: 'mode', className: cx('dsr-tabbar__mode', 'is-' + mode),
    'data-tab-mode': mode, 'aria-label': '切换会话列表，当前显示' + (mode === 'pinned' ? '置顶会话' : '活跃会话') + '（Alt+T）',
    title: mode === 'pinned'
      ? '当前：置顶会话 · 点击或按 Alt+T 切换到活跃会话'
      : '当前：活跃会话 · 点击或按 Alt+T 切换到置顶会话',
    onClick: switchMode,
  }, [
    h(Icon, { name: mode === 'pinned' ? 'pin-filled' : 'spark', size: 11, key: 'i' }),
    h('span', { key: 't' }, mode === 'pinned' ? '置顶' : '活跃'),
  ]);
  const visibleTabs = tabs.filter(Boolean);
  return h('div', { className: 'dsr-tabbar', role: 'navigation', 'aria-label': '会话标签栏', 'data-tab-mode': mode }, [
    h('button', {
      type: 'button', key: 'brand', className: 'dsr-tabbar__brand',
      title: '打开会话雷达', 'aria-label': '打开会话雷达',
      onClick: function () { controller.openOverview(); },
    }, h(ManagerPanelIcon, { size: 15 })),
    modeButton,
    h('div', { className: 'dsr-tabbar__list', key: 'list', ref: listRef, role: 'tablist', 'aria-label': mode === 'pinned' ? '置顶会话' : '活跃会话' }, [
      visibleTabs.length === 0
        ? h('span', { className: 'dsr-tabbar__empty', key: 'empty' }, mode === 'pinned'
          ? '还没有置顶会话，点 + 固定一个'
          : '当前没有活跃会话，切换到置顶会话或点 + 固定')
        : visibleTabs,
      addTab,
    ]),
    h('div', { className: 'dsr-tabbar__right', key: 'right' }, [
      working > 0 ? h('span', { className: 'dsr-tabbar__working', key: 'work', title: working + ' 个会话正在运行' }, h('i', { className: 'dsr-tabbar__pulse', 'aria-hidden': 'true' }), String(working)) : null,
      reviewing > 0 ? h('span', { className: 'dsr-tabbar__review', key: 'review', title: reviewing + ' 个会话等你验收' }, h('i', { className: 'dsr-tabbar__reviewdot', 'aria-hidden': 'true' }), String(reviewing)) : null,
      h('button', {
        type: 'button', key: 'search', className: 'dsr-tabbar__tool',
        title: '搜索会话（Ctrl+F）', 'aria-label': '搜索会话',
        onClick: function () { controller.openPalette(); },
      }, h(Icon, { name: 'search', size: 13 })),
      h('button', {
        type: 'button', key: 'tree', className: 'dsr-tabbar__tool',
        title: '打开会话树', 'aria-label': '打开会话树',
        onClick: function () {
          const target = splitView ? (split.focusId || split.ids && split.ids[0] || currentId) : currentId;
          if (target) controller.openTreeIn(target, { keepView: splitView });
          else controller.openOverview();
        },
      }, h(Icon, { name: 'branch', size: 13 })),
      h('button', {
        type: 'button', key: 'split', className: cx('dsr-tabbar__tool', splitView && 'is-active'),
        title: splitView ? '收起分屏，回到会话' : (split.open ? '打开分屏监控' : '用固定会话打开分屏监控'),
        'aria-pressed': splitView ? 'true' : 'false',
        onClick: function () { if (splitView) controller.hideSplit(); else controller.showSplit(); },
      }, [h(Icon, { name: 'split', size: 13, key: 'i' }), split.open ? h('span', { className: 'dsr-tabbar__count', key: 'c' }, String(split.ids ? split.ids.length : 0)) : null]),
      h('button', {
        type: 'button', key: 'dock', className: cx('dsr-tabbar__tool', prefs.dockOpen === true && 'is-active'),
        title: prefs.dockOpen === true ? '收起右侧会话坞' : '打开右侧会话坞',
        'aria-pressed': prefs.dockOpen === true ? 'true' : 'false',
        onClick: function () { controller.toggleDock(); },
      }, h(Icon, { name: 'dock', size: 13 })),
    ]),
    picker ? h(WsTabPicker, { key: 'picker', controller: controller, state: state, onClose: function () { setPicker(false); } }) : null,
  ]);
}

/**
 * One click to keep (or drop) the session you are reading.
 *
 * The tab strip is where pinned sessions live; this is the button that follows
 * you into a full-screen conversation, where the strip is out of reach.
 */
function PinCurrentButton(props) {
  const controller = props.controller;
  const state = useRadar(controller);
  useHostSidebarVar();
  const prefs = state.prefs || {};
  if (prefs.pinnedFab === false) return null;
  // The board owns the whole center area and the tab strip is still on screen to
  // pin from, so the floating button steps aside instead of hovering over the
  // first pane's own header.
  if (state.split && state.split.view === true) return null;
  const currentId = state.currentId || '';
  const entry = currentId === '' ? null : wsEntry(state, currentId);
  if (entry === null || entry.origin === 'subagent') return null;
  const pinned = Array.isArray(state.pinnedIds) ? state.pinnedIds : [];
  const isPinned = pinned.includes(currentId);
  const rows = pinned.map(function (id) { return wsEntry(state, id); }).filter(Boolean);
  const running = rows.filter(function (item) { return item.running === true; }).length;
  const reviewing = rows.filter(function (item) { return item.unread === true && item.running !== true; }).length;
  const title = wsTitle(entry, currentId);
  return h('div', { className: 'dsr-pinfab-wrap' }, [
    h('button', {
      type: 'button',
      key: 'btn',
      className: cx('dsr-pinfab', isPinned && 'is-pinned'),
      'aria-pressed': isPinned ? 'true' : 'false',
      'data-pinned': isPinned ? 'true' : 'false',
      title: (isPinned ? '取消固定：' : '固定当前会话：') + title,
      'aria-label': isPinned ? '取消固定当前会话' : '固定当前会话',
      onClick: function () { controller.togglePin(currentId); },
    }, [
      h('span', { className: 'dsr-pinfab__glyph', key: 'g' }, h(Icon, { name: isPinned ? 'pin-filled' : 'pin', size: 14 })),
      pinned.length > 0 ? h('span', { className: 'dsr-pinfab__badge', key: 'b' }, String(pinned.length)) : null,
      running > 0 ? h('span', { className: 'dsr-pinfab__pulse', key: 'p', 'data-tone': 'run', 'aria-hidden': 'true' }) : null,
      running === 0 && reviewing > 0 ? h('span', { className: 'dsr-pinfab__pulse', key: 'r', 'data-tone': 'review', 'aria-hidden': 'true' }) : null,
    ]),
  ]);
}
/* ---- right dock ----------------------------------------------------------- */

function WsSwitch(props) {
  const on = props.checked === true;
  return h('label', { className: cx('dsr-ws-switch', on && 'is-on', props.disabled && 'is-disabled'), title: props.title || '' }, [
    h('input', {
      type: 'checkbox', checked: on, disabled: props.disabled === true,
      // A settings row puts its wording outside this label, so the input needs
      // the name for a screen reader to announce anything at all.
      'aria-label': props.ariaLabel || props.label || props.title || '开关',
      onChange: function (event) { if (typeof props.onChange === 'function') props.onChange(event.target.checked); },
      key: 'input',
    }),
    h('span', { className: 'dsr-ws-switch__track', key: 'track' }, h('span', { className: 'dsr-ws-switch__thumb', key: 'thumb' })),
    props.label ? h('span', { className: 'dsr-ws-switch__label', key: 'label' }, props.label) : null,
  ]);
}

function WsNumberField(props) {
  const value = Number(props.value) || 0;
  const [draft, setDraft] = useState(String(value));
  const [focused, setFocused] = useState(false);
  useEffect(function () { if (!focused) setDraft(String(value)); }, [value, focused]);
  const commit = function () {
    const parsed = Math.round(Number(draft));
    const min = Number(props.min) || 1;
    const max = Number(props.max) || 3650;
    const next = Number.isFinite(parsed) ? Math.max(min, Math.min(max, parsed)) : value;
    setDraft(String(next));
    if (next !== value && typeof props.onCommit === 'function') props.onCommit(next);
  };
  return h('label', { className: 'dsr-ws-field' }, [
    h('span', { className: 'dsr-ws-field__label', key: 'label' }, [
      props.icon ? h(Icon, { name: props.icon, size: 10, key: 'i' }) : null,
      h('span', { key: 't' }, props.label),
    ]),
    h('span', { className: 'dsr-ws-field__box', key: 'box' }, [
      h('input', {
        type: 'number', inputMode: 'numeric', min: props.min, max: props.max, step: 1,
        value: draft, className: 'dsr-ws-field__input', key: 'input',
        'aria-label': props.label,
        onFocus: function () { setFocused(true); },
        onBlur: function () { setFocused(false); commit(); },
        onChange: function (event) { setDraft(event.target.value); },
        onKeyDown: function (event) { if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); } },
      }),
      props.suffix ? h('span', { className: 'dsr-ws-field__suffix', key: 'suffix' }, props.suffix) : null,
    ]),
    props.hint ? h('span', { className: 'dsr-ws-field__hint', key: 'hint' }, props.hint) : null,
  ]);
}

function WsSegmented(props) {
  return h('div', { className: 'dsr-ws-seg', role: 'group', 'aria-label': props.label }, props.options.map(function (item) {
    const active = item.value === props.value;
    return h('button', {
      type: 'button', key: String(item.value), className: cx('dsr-ws-seg__item', active && 'is-active'),
      'aria-pressed': active ? 'true' : 'false', title: item.title || '',
      onClick: function () { if (typeof props.onChange === 'function') props.onChange(item.value); },
    }, item.label);
  }));
}

/**
 * The auto-archive policy: one window for silence, one for retention, and a
 * protection list. Numbers are day counts so the whole rule reads at a glance.
 */
function WsArchivePolicy(props) {
  const controller = props.controller;
  const state = props.state;
  const archive = state.archive || {};
  const policy = archive.policy || { enabled: true, archiveAfterDays: 30, deleteAfterDays: 30, protectPinned: true };
  const [busy, setBusy] = useState(false);
  const [armed, setArmed] = useState(false);
  // The snapshot already counts due rows during its single entry pass; scanning
  // them again here would make every telemetry publish walk the whole roster.
  const dueArchive = Math.max(0, Number(archive.archiveDue) || 0);
  const dueDelete = Math.max(0, Number(archive.deleteDue) || 0);
  const protectedCount = Array.isArray(archive.protectedIds) ? archive.protectedIds.length : 0;
  const on = policy.enabled !== false;
  useEffect(function () {
    if (!armed) return undefined;
    const timer = setTimeout(function () { setArmed(false); }, 6000);
    return function () { clearTimeout(timer); };
  }, [armed]);
  const scan = function () {
    if (busy) return;
    // A manual scan can purge archives for good. Ask for one extra click when
    // the current policy would delete something; archiving alone is reversible.
    if (dueDelete > 0 && !armed) { setArmed(true); return; }
    setArmed(false);
    setBusy(true);
    Promise.resolve(controller.runAutoArchive({ force: true, reason: 'manual' })).finally(function () { setBusy(false); });
  };
  const set = function (patch) { controller.setArchivePolicy(patch); };
  const last = archive.lastRun || null;
  return h('div', { className: cx('dsr-ws-policy', props.compact && 'is-compact', !on && 'is-off') }, [
    h('div', { className: 'dsr-ws-policy__head', key: 'head' }, [
      h('span', { className: 'dsr-ws-policy__mark', key: 'mark' }, h(Icon, { name: 'archive', size: 13 })),
      h('div', { className: 'dsr-ws-policy__copy', key: 'copy' }, [
        h('span', { className: 'dsr-ws-policy__title', key: 't' }, '自动归档'),
        h('span', { className: 'dsr-ws-policy__sub', key: 's' }, on ? '沉默到期归档，归档到期删除' : '已关闭，只在你手动执行时生效'),
      ]),
      h(WsSwitch, { key: 'enabled', checked: on, title: on ? '关闭自动归档' : '开启自动归档', onChange: function (value) { set({ enabled: value }); } }),
    ]),
    h('div', { className: 'dsr-ws-policy__grid', key: 'grid' }, [
      h(WsNumberField, {
        key: 'archive', icon: 'timer', label: '沉默多久后归档', suffix: '天', min: 1, max: 3650, value: policy.archiveAfterDays,
        hint: on ? '运行中的会话不会被收走' : '',
        onCommit: function (value) { set({ archiveAfterDays: value }); },
      }),
      h(WsNumberField, {
        key: 'delete', icon: 'trash', label: '归档多久后删除', suffix: '天', min: 1, max: 3650, value: policy.deleteAfterDays,
        hint: on ? '删除的是会话日志，不能恢复' : '',
        onCommit: function (value) { set({ deleteAfterDays: value }); },
      }),
    ]),
    h('div', { className: 'dsr-ws-policy__row', key: 'protect' }, [
      h(WsSwitch, {
        checked: policy.protectPinned !== false, label: '固定会话自动受保护',
        title: '固定到标签栏的会话既不会被自动归档，也不会被自动删除',
        onChange: function (value) { set({ protectPinned: value }); },
      }),
      protectedCount > 0 ? h('span', { className: 'dsr-ws-policy__protect', key: 'count', title: '手动保护中的会话' }, [
        h(Icon, { name: 'lock', size: 9, key: 'i' }),
        h('span', { key: 'n' }, String(protectedCount)),
      ]) : null,
    ]),
    h('div', { className: 'dsr-ws-policy__due', key: 'due' }, [
      h('span', { key: 'a', className: dueArchive > 0 ? 'is-warn' : '' }, [
        h(Icon, { name: 'archive', size: 9, key: 'i' }),
        h('span', { key: 'n' }, String(dueArchive)),
      ]),
      h('span', { key: 'd', className: dueDelete > 0 ? 'is-danger' : '' }, [
        h(Icon, { name: 'trash', size: 9, key: 'i' }),
        h('span', { key: 'n' }, String(dueDelete)),
      ]),
      last ? h('span', { key: 'last', className: 'dsr-ws-policy__last', title: new Date(Number(last.at) || 0).toLocaleString() }, '上次 · ' + wsAgo(last.at, Date.now())) : null,
      h('button', {
        type: 'button', key: 'scan', className: cx('dsr-ws-scan', busy && 'is-busy', armed && 'is-armed'), disabled: busy,
        title: dueDelete > 0
          ? '按当前期限立即执行；这次会永久删除 ' + dueDelete + ' 个到期归档，第一次点击只做确认'
          : '按当前期限立即扫描一次，不用等到下一个后台节拍',
        onClick: scan,
      }, busy ? h(Icon, { name: 'refresh', size: 10 }) : armed ? '删除 ' + dueDelete : h(Icon, { name: 'refresh', size: 10 })),
    ]),
    archive.running === true ? h('div', { className: 'dsr-ws-policy__running', key: 'running' }, [h('i', { className: 'dsr-ws-policy__spinner', key: 's' }), '正在执行归档…']) : null,
  ]);
}

function WsArchiveRow(props) {
  const entry = props.entry;
  const state = props.state;
  const controller = props.controller;
  const now = props.now;
  const [confirming, setConfirming] = useState(false);
  const policy = (state.archive && state.archive.policy) || { deleteAfterDays: 30 };
  const stamp = Number((state.archive && state.archive.archivedAt ? state.archive.archivedAt[entry.id] : 0)) || 0;
  const days = stamp > 0 ? daysBetween(stamp, now) : null;
  const left = days === null ? null : Math.max(0, (Number(policy.deleteAfterDays) || 30) - days);
  const protectedOn = (state.archive && Array.isArray(state.archive.protectedIds) ? state.archive.protectedIds : []).includes(entry.id);
  useEffect(function () {
    if (!confirming) return undefined;
    const timer = setTimeout(function () { setConfirming(false); }, 4000);
    return function () { clearTimeout(timer); };
  }, [confirming]);
  return h('div', { className: cx('dsr-ws-archive-row', protectedOn && 'is-protected') }, [
    h('span', { className: 'dsr-ws-archive-row__mark', key: 'mark' }, wsMark(entry, entry.id)),
    h('div', { className: 'dsr-ws-archive-row__copy', key: 'copy' }, [
      h('span', { className: 'dsr-ws-archive-row__title', key: 't', title: wsTitle(entry, entry.id) }, wsTitle(entry, entry.id)),
      h('span', { className: 'dsr-ws-archive-row__meta', key: 'm' }, [
        wsWorkspace(entry),
        stamp > 0 ? '归档于 ' + wsAgo(stamp, now) : '归档时间未知',
      ].filter(Boolean).join(' · ')),
    ]),
    left === null ? null : h('span', {
      className: cx('dsr-ws-archive-row__left', left <= 0 && 'is-due'),
      key: 'left',
      title: left <= 0 ? '已经到删除期' : '距离自动删除还有 ' + left + ' 天',
    }, [h(Icon, { name: left <= 0 ? 'warning' : 'timer', size: 9, key: 'i' }), h('span', { key: 'n' }, left <= 0 ? '0' : String(left))]),
    h('div', { className: 'dsr-ws-archive-row__acts', key: 'acts' }, [
      h('button', {
        type: 'button', className: cx('dsr-ws-icon', protectedOn && 'is-active'),
        title: protectedOn ? '取消保护这个会话' : '保护：不自动归档、不自动删除',
        'aria-pressed': protectedOn ? 'true' : 'false',
        onClick: function () { controller.toggleProtected(entry.id); },
      }, h(Icon, { name: 'lock', size: 11 })),
      h('button', {
        type: 'button', className: 'dsr-ws-icon', title: '恢复这个会话',
        onClick: function () { controller.unarchiveSessions([entry.id]); },
      }, h(Icon, { name: 'restore', size: 11 })),
      confirming
        ? h('button', {
          type: 'button', className: 'dsr-ws-icon is-danger is-confirming', title: '再点一次永久删除；这一步不能撤销',
          onClick: function () { setConfirming(false); controller.deleteArchivedSessions([entry.id]); },
        }, h(Icon, { name: 'check', size: 11 }))
        : h('button', {
          type: 'button', className: 'dsr-ws-icon is-danger', title: '永久删除这个会话的日志（需要再点一次确认）',
          onClick: function () { setConfirming(true); },
        }, h(Icon, { name: 'trash', size: 11 })),
    ]),
  ]);
}

/** The same four states the tabs use, for a dock row's rail. */
function wsRing(entry) {
  if (entry.stalled === true) return 'stalled';
  if (entry.unread === true) return 'review';
  if (entry.running === true || entry.status === 'tool') return 'run';
  if (entry.status === 'approval' || entry.status === 'question') return 'wait';
  return 'idle';
}

function WsPinRow(props) {
  const entry = props.entry;
  const state = props.state;
  const controller = props.controller;
  const split = state.split || {};
  const now = props.now;
  const inSplit = Array.isArray(split.ids) && split.ids.includes(entry.id);
  const pinned = Array.isArray(state.pinnedIds) && state.pinnedIds.includes(entry.id);
  const reorderable = props.reorderable !== false;
  const [panelOpen, setPanelOpen] = useState(false);
  const row = h('div', {
    className: cx('dsr-ws-row', state.currentId === entry.id && 'is-current', props.dragging && 'is-dragging', props.over && 'is-over'),
    'data-ring': wsRing(entry),
    draggable: reorderable,
    onDragStart: props.onDragStart,
    onDragEnd: props.onDragEnd,
    onDragOver: props.onDragOver,
    onDragLeave: props.onDragLeave,
    onDrop: props.onDrop,
  }, [
    reorderable ? h('span', { className: 'dsr-ws-row__handle', key: 'handle', title: '拖动调整标签顺序', 'aria-hidden': 'true' }, h(Icon, { name: 'menu', size: 10 })) : null,
    h('span', { className: 'dsr-ws-row__mark', key: 'mark', 'data-tone': wsTone(entry) }, wsMark(entry, entry.id)),
    h('button', {
      type: 'button', className: 'dsr-ws-row__main', key: 'main',
      title: '打开 ' + wsTitle(entry, entry.id) + ' · ' + wsStatus(entry),
      onClick: function () { controller.openSession(entry.id); },
    }, [
      h('span', { className: 'dsr-ws-row__line', key: 'line' }, [
        h('span', { className: 'dsr-ws-row__title', key: 't' }, wsTitle(entry, entry.id)),
        entry.archived === true ? h('span', { className: 'dsr-ws-row__tag', key: 'tag' }, '归档') : null,
        inSplit && split.open ? h('span', { className: 'dsr-ws-row__tag is-split', key: 'split' }, '分屏') : null,
      ]),
      h('span', { className: 'dsr-ws-row__meta', key: 'meta' }, [
        wsStatus(entry),
        wsAction(entry),
        wsAgo(entry.updatedAt, now),
      ].filter(Boolean).join(' · ')),
    ]),
    h('div', { className: 'dsr-ws-row__acts', key: 'acts' }, [
      h('button', {
        type: 'button', className: cx('dsr-ws-icon', panelOpen && 'is-active'),
        title: panelOpen ? '收起会话面板' : '查看会话面板：后台任务 / 进度 / Subagents / 交付物',
        'aria-label': (panelOpen ? '收起会话面板：' : '查看会话面板：') + wsTitle(entry, entry.id),
        'aria-expanded': panelOpen ? 'true' : 'false',
        onClick: function () { setPanelOpen(function (value) { return !value; }); },
      }, h(Icon, { name: 'layers', size: 11 })),
      h('button', {
        type: 'button', className: cx('dsr-ws-icon', inSplit && 'is-active'),
        title: inSplit ? '从分屏里移除' : '加入分屏监控', 'aria-label': inSplit ? '移出分屏' : '加入分屏',
        onClick: function () { if (inSplit) controller.removeFromSplit(entry.id); else controller.addToSplit(entry.id); },
      }, h(Icon, { name: 'split', size: 11 })),
      h('button', {
        type: 'button', className: cx('dsr-ws-icon', entry.protected === true && 'is-active'),
        title: entry.protected === true ? '取消保护这个会话' : '保护这个会话：不自动归档、不自动删除',
        'aria-pressed': entry.protected === true ? 'true' : 'false',
        onClick: function () { controller.toggleProtected(entry.id); },
      }, h(Icon, { name: 'lock', size: 11 })),
      entry.origin === 'subagent' ? null : h('button', {
        type: 'button', className: cx('dsr-ws-icon', pinned && 'is-active'),
        title: pinned ? '取消固定' : '固定会话',
        'aria-label': (pinned ? '取消固定 ' : '固定会话 ') + wsTitle(entry, entry.id),
        'aria-pressed': pinned,
        onClick: function () { controller.togglePin(entry.id); },
      }, h(Icon, { name: pinned ? 'pin-filled' : 'pin', size: 11 })),
    ]),
  ]);
  if (!panelOpen) return row;
  return h(Fragment, null, [
    row,
    h('div', { className: 'dsr-ws-panelwrap', key: 'panel-' + entry.id },
      h(SessionLivePanel, { entry: entry, state: state, controller: controller, now: now, variant: 'inline' })),
  ]);
}

/* ---- split layout presets ------------------------------------------------ */

/**
 * One preset glyph: where each cell sits on its own board, in percent.
 *
 * Every preset has to read at 34×24 without being hovered, so the cards are
 * always drawn from a stand-in pane list — a preset describes a picture of six
 * possible cells, not the sessions that happen to be on screen right now.
 */
function presetCells(preset) {
  // The glyph describes the saved layout shape, not the live panes: draw the
  // same six stand-in cells even though a live board is capped at three.
  const columns = Math.max(1, Math.min(6, Number(preset && preset.columns) || 1));
  const spans = {};
  for (const span of Array.isArray(preset && preset.spans) ? preset.spans : []) {
    const index = Math.floor(Number(span.index));
    if (!Number.isFinite(index) || index < 0) continue;
    spans['p' + index] = { c: Math.min(columns, Number(span.c) || 1), r: Math.max(1, Math.min(2, Number(span.r) || 1)) };
  }
  const layout = splitPaneLayout(Array.from({ length: 6 }, function (_, index) { return 'p' + index; }), columns, spans);
  const rows = Math.max(1, layout.rows);
  return {
    rows: rows,
    cells: layout.panes.map(function (pane) {
      return {
        left: (pane.col / columns) * 100,
        width: Math.min(pane.spanC, columns - pane.col) / columns * 100,
        top: (pane.row / rows) * 100,
        height: Math.min(pane.spanR, rows - pane.row) / rows * 100,
      };
    }),
  };
}

/** The tiny board on a preset button: enough to tell one layout from another. */
function WsPresetGlyph(props) {
  const preset = props.preset || {};
  const shape = props.shape || presetCells(preset);
  return h('span', { className: cx('dsr-ws-preset__glyph', 'is-' + (props.size || 'sm')), 'aria-hidden': 'true' }, shape.cells.map(function (cell, index) {
    return h('span', {
      key: 'c' + index,
      className: 'dsr-ws-preset__cell',
      style: {
        left: cell.left + '%', top: cell.top + '%',
        width: 'calc(' + cell.width + '% - 2px)', height: 'calc(' + cell.height + '% - 2px)',
      },
    });
  }));
}

/** One named layout in the gallery. Built-in ones cannot be deleted. */
function WsPresetCard(props) {
  const preset = props.preset;
  const busy = props.active === preset.id;
  const canDelete = preset.id.indexOf('builtin-') !== 0;
  const [hovered, setHovered] = useState('');
  // A session tab can be dragged from the strip onto a card: "put this session
  // on the board, in this shape". Before the board is open its session area is
  // offscreen, so the card is the only thing in reach.
  const accepts = typeof props.onDropSession === 'function';
  const isSessionDrag = function (event) {
    try { return event.dataTransfer.getData('text/plain').indexOf('dsr-session:') === 0; } catch (error) { return false; }
  };
  return h('div', {
    className: cx('dsr-ws-preset', busy && 'is-active', hovered === preset.id && 'is-over'),
    'data-preset': preset.id,
    onDragOver: accepts ? function (event) {
      event.preventDefault();
      try { event.dataTransfer.dropEffect = 'copy'; } catch (error) { /* older webview */ }
      if (hovered !== preset.id) setHovered(preset.id);
    } : undefined,
    onDragLeave: accepts ? function () { if (hovered === preset.id) setHovered(''); } : undefined,
    onDrop: accepts ? function (event) {
      if (!isSessionDrag(event)) return;
      event.preventDefault();
      setHovered('');
      const id = String(event.dataTransfer.getData('text/plain')).slice('dsr-session:'.length);
      if (id !== '') props.onDropSession(preset, id);
    } : undefined,
  }, [
    h('button', {
      type: 'button', className: 'dsr-ws-preset__apply', key: 'apply',
      title: '用它重新排：' + preset.name + (busy ? '（当前布局）' : ''),
      'aria-pressed': busy ? 'true' : 'false',
      onClick: function () { if (typeof props.onApply === 'function') props.onApply(preset); },
    }, [
      h(WsPresetGlyph, { key: 'g', preset: preset }),
      h('span', { className: 'dsr-ws-preset__name', key: 'n' }, [
        busy ? h('span', { className: 'dsr-ws-preset__mark', key: 'm', 'aria-hidden': 'true' }, h(Icon, { name: 'check', size: 8 })) : null,
        h('span', { className: 'dsr-ws-preset__label', key: 't' }, preset.name),
      ]),
    ]),
    canDelete ? h('button', {
      type: 'button', className: 'dsr-ws-preset__drop', key: 'drop',
      title: '删除这个预设', 'aria-label': '删除预设 ' + preset.name,
      onClick: function () { if (typeof props.onDelete === 'function') props.onDelete(preset.id); },
    }, h(Icon, { name: 'close', size: 9 })) : null,
  ]);
}

/** The gallery plus the "save the board as a preset" line. */
function WsSplitPresets(props) {
  const controller = props.controller;
  const presets = Array.isArray(props.presets) ? props.presets : [];
  const active = typeof props.active === 'string' ? props.active : '';
  const [draft, setDraft] = useState('');
  const [open, setOpen] = useState(false);
  const commit = function () {
    const next = draft.trim();
    if (next === '') return;
    if (typeof controller.saveSplitPreset === 'function') controller.saveSplitPreset(next);
    setDraft('');
    setOpen(false);
  };
  // Four cards are always on screen; a built-in layout is superseded by saving
  // one, so the gallery shows the most recently touched four and offers the
  // rest behind one link.
  // Read only what the plugin's controller publishes; a preset without a name or
  // an id cannot be applied or remembered, so it is not offered at all.
  const usable = presets.filter(function (preset) {
    return preset !== null && typeof preset === 'object' && typeof preset.id === 'string' && preset.id !== ''
      && typeof preset.name === 'string' && preset.name !== '';
  });
  const shown = open || usable.length <= 4 ? usable : usable.slice(0, 4);
  const hidden = usable.length - shown.length;
  // Saving over an existing name replaces it, so the button says so.
  const presetNames = new Set(usable.map(function (preset) { return preset.name; }));
  return h('div', { className: 'dsr-ws-presets' }, [
    h('div', { className: 'dsr-ws-presets__head', key: 'head' }, [
      h('span', { className: 'dsr-ws-presets__title', key: 't' }, '布局预设'),
      active !== '' && typeof controller.resetSplitLayout === 'function' ? h('button', {
        type: 'button', className: 'dsr-ws-presets__clear', key: 'clear',
        title: '当前布局不在任何预设上，回到等分平铺', onClick: function () { controller.resetSplitLayout(); },
      }, '恢复等分') : null,
      hidden > 0 || open ? h('button', {
        type: 'button', className: 'dsr-ws-presets__more', key: 'more',
        'aria-expanded': open ? 'true' : 'false',
        title: open ? '收起多出来的布局' : '还有 ' + hidden + ' 个预设',
        onClick: function () { setOpen(function (was) { return !was; }); },
      }, open ? [h('span', { key: 'a' }, '收起'), h(Icon, { key: 'i', name: 'chevron-down', size: 9 })] : [
        h('span', { key: 'a' }, '更多'), h('span', { className: 'dsr-ws-presets__morecount', key: 'c' }, String(hidden)),
      ]) : null,
    ]),
    h('div', { className: 'dsr-ws-presets__grid', key: 'grid', role: 'group', 'aria-label': '分屏布局预设' }, shown.map(function (preset) {
      return h(WsPresetCard, {
        key: preset.id, preset: preset, active: active,
        onApply: function (item) {
          if (typeof controller.fillAndApplySplitPreset === 'function') {
            controller.fillAndApplySplitPreset(item, Array.isArray(props.candidates) ? props.candidates : []);
          } else if (typeof controller.applySplitPreset === 'function') controller.applySplitPreset(item);
        },
        onDelete: function (id) { if (typeof controller.deleteSplitPreset === 'function') controller.deleteSplitPreset(id); },
        onDropSession: function (item, id) {
          if (typeof controller.dropSessionOnPreset === 'function') controller.dropSessionOnPreset(item, id);
          else if (typeof controller.fillAndApplySplitPreset === 'function') {
            controller.fillAndApplySplitPreset(item, [id].concat(Array.isArray(props.candidates) ? props.candidates : []));
          }
        },
      });
    })),
    h('div', { className: 'dsr-ws-presets__save', key: 'save' }, [
      h('input', {
        type: 'text', value: draft, className: 'dsr-ws-presets__input', key: 'input',
        placeholder: '把当前布局存成预设', 'aria-label': '预设名称',
        maxLength: 24,
        onChange: function (event) { setDraft(event.target.value); setOpen(true); },
        onKeyDown: function (event) {
          if (event.key === 'Escape') { event.stopPropagation(); setDraft(''); return; }
          if (event.key === 'Enter') { event.preventDefault(); commit(); }
        },
      }),
      h('button', {
        type: 'button', className: 'dsr-ws-ghost', key: 'commit',
        disabled: draft.trim() === '',
        title: presetNames.has(draft.trim()) ? '同名预设会被这一版覆盖' : '把列数、列宽、行高和每格大小一起存下来',
        onClick: commit,
      }, presetNames.has(draft.trim()) ? '覆盖' : '存下'),
    ]),
  ]);
}

/**
 * The dock's pages, in order: the last one you were on is where it reopens.
 * Live and pinned sessions share one page — they are the same question ("which
 * session do I want?") and only differ in who put the row there, so the list
 * splits into two blocks under one scroll instead of two tabs with their own
 * scroll positions.
 */
const DOCK_TABS = ['sessions', 'split', 'relay', 'archive'];
/** Pages that no longer exist keep opening the page their rows moved to. */
const DOCK_TAB_ALIASES = { active: 'sessions', pinned: 'sessions' };

function dockTabOf(value) {
  const name = typeof value === 'string' ? value : '';
  if (DOCK_TABS.indexOf(name) >= 0) return name;
  const alias = DOCK_TAB_ALIASES[name];
  return alias === undefined ? 'sessions' : alias;
}

/** The state filter above the session list; `all` is the default. */
const DOCK_SCOPES = [
  { value: 'all', label: '全部', title: '不筛选' },
  { value: 'run', label: '在跑', title: '正在运行或调用工具的会话' },
  { value: 'wait', label: '等你', title: '等你审批或补充信息的会话' },
  { value: 'review', label: '待看', title: '跑完还没有人看过的会话' },
];

function wsScopeHit(entry, scope) {
  if (entry === null || entry === undefined) return false;
  if (scope === 'run') return entry.running === true || entry.status === 'tool';
  if (scope === 'wait') return entry.status === 'approval' || entry.status === 'question';
  if (scope === 'review') return entry.unread === true;
  return true;
}

function wsQueryHit(entry, id, query) {
  const needle = String(query === undefined || query === null ? '' : query).trim().toLowerCase();
  if (needle === '') return true;
  const hay = [wsTitle(entry, id), wsWorkspace(entry), wsStatus(entry), wsAction(entry)].join(' ').toLowerCase();
  return hay.indexOf(needle) >= 0;
}

/**
 * Triage order for the live block: whoever is blocked on you first, then the
 * stalled ones, then whoever is working, and the quiet tail by recency.
 */
function wsTriage(a, b) {
  const rank = function (entry) {
    if (entry.status === 'approval' || entry.status === 'question') return 0;
    if (entry.stalled === true) return 1;
    if (entry.running === true || entry.status === 'tool') return 2;
    return 3;
  };
  const delta = rank(a) - rank(b);
  if (delta !== 0) return delta;
  return (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0);
}

/* ---- per-session native-style activity panel ------------------------------ */

/** Background-job tool calls for one session, newest first. */
function sessionPanelJobs(entry) {
  const out = [];
  const seen = new Set();
  const add = function (item, status, text) {
    if (item === null || item === undefined) return;
    const name = String(item.name || '');
    if (name !== '' && !/^job_/.test(name) && toolCategory(name) !== 'job' && item.category !== 'job') return;
    const id = String(item.id || (name + ':' + String(item.startedAt || '')) + ':' + text);
    if (seen.has(id)) return;
    seen.add(id);
    out.push({ id: id, status: status, text: text || item.label || name || '后台任务', at: Number(item.startedAt) || Number(item.endedAt) || 0 });
  };
  const statusOf = function (item) {
    if (item.status === 'running' || item.status === 'pending') return 'running';
    if (item.isError === true || item.status === 'error' || item.status === 'failed') return 'failed';
    if (item.status === 'approval' || item.status === 'question' || item.status === 'waiting') return 'waiting';
    return 'done';
  };
  const current = entry && entry.currentTool;
  if (current && (toolCategory(current.name) === 'job' || /^job_/.test(String(current.name || '')))) {
    add({ ...current, id: 'current:' + String(current.name || '') + ':' + String(current.startedAt || '') }, 'running',
      [current.label || current.name, current.detail].filter(Boolean).join(' · '));
  }
  for (const action of entry && Array.isArray(entry.actions) ? entry.actions : []) {
    add(action, statusOf(action), [action.label || action.name, action.detail].filter(Boolean).join(' · '));
  }
  return out.slice(0, 12);
}

/** Every reachable local subagent beneath a session, depth first. */
function sessionPanelSubagents(state, id) {
  const pool = new Map();
  for (const entry of (Array.isArray(state.entries) ? state.entries : []).concat(Array.isArray(state.archivedEntries) ? state.archivedEntries : [])) {
    if (entry !== null && entry !== undefined && entry.origin !== 'subagent' || (entry && entry.origin === 'subagent')) pool.set(entry.id, entry);
  }
  const kids = new Map();
  for (const entry of pool.values()) {
    if (entry.origin !== 'subagent' || typeof entry.parentId !== 'string' || entry.parentId === '') continue;
    if (!kids.has(entry.parentId)) kids.set(entry.parentId, []);
    kids.get(entry.parentId).push(entry);
  }
  const out = [];
  const seen = new Set([id]);
  const walk = function (parentId, depth) {
    const list = (kids.get(parentId) || []).slice().sort(function (left, right) {
      const leftLive = left.running === true || left.status === 'tool' ? 0 : 1;
      const rightLive = right.running === true || right.status === 'tool' ? 0 : 1;
      if (leftLive !== rightLive) return leftLive - rightLive;
      return (Number(right.updatedAt) || 0) - (Number(left.updatedAt) || 0);
    });
    for (const child of list) {
      if (seen.has(child.id)) continue;
      seen.add(child.id);
      out.push({ entry: child, depth: depth });
      walk(child.id, depth + 1);
    }
  };
  walk(id, 0);
  return out;
}

function sessionPanelDeliverableGroups(entry) {
  const groups = new Map();
  for (const item of entry && Array.isArray(entry.deliverables) ? entry.deliverables : []) {
    const parts = String(item.path || item.name || '').replace(/\\/g, '/').split('/').filter(Boolean);
    const folder = parts.length > 1 ? parts[parts.length - 2] : (item.kind === 'presented' ? '交付物' : '文件改动');
    if (!groups.has(folder)) groups.set(folder, []);
    groups.get(folder).push(item);
  }
  return [...groups.entries()].map(function (pair) { return { name: pair[0], items: pair[1] }; });
}

/**
 * The native DSH session-panel language, repeated for every session in this
 * plugin: background jobs, progress, subagents and deliverables as quiet
 * folding groups using the host's own surface, line, accent and status tokens.
 */
function SessionLivePanel(props) {
  const entry = props.entry || {};
  const state = props.state || {};
  const controller = props.controller;
  const now = Number(props.now) || Date.now();
  const [folded, setFolded] = useState({});
  // Opening a session panel is the moment its history is needed. Split panes
  // no longer fetch three histories ahead of their native conversations, so
  // the drawer (and this inline dock panel) asks for its one session lazily.
  useEffect(function () {
    if (entry.id && controller && typeof controller.ensurePaneHistory === 'function') controller.ensurePaneHistory(entry.id);
  }, [controller, entry.id]);
  const toggle = function (key) {
    setFolded(function (prev) { return Object.assign({}, prev, { [key]: prev[key] !== true }); });
  };
  const jobs = sessionPanelJobs(entry);
  const todos = Array.isArray(entry.todos) ? entry.todos : [];
  const subagents = sessionPanelSubagents(state, entry.id);
  const groups = sessionPanelDeliverableGroups(entry);
  const deliverableCount = groups.reduce(function (sum, group) { return sum + group.items.length; }, 0);
  const done = entry.progress && Number.isFinite(Number(entry.progress.done))
    ? Number(entry.progress.done) : todos.filter(function (todo) { return todo.status === 'completed'; }).length;
  const section = function (key, title, count, children) {
    const collapsed = folded[key] === true;
    return h('section', { className: cx('dsr-sp__section', 'is-' + key), key: key, 'data-panel-section': key }, [
      h('button', {
        type: 'button', className: 'dsr-sp__head', key: 'head',
        'aria-expanded': collapsed ? 'false' : 'true',
        onClick: function () { toggle(key); },
      }, [
        h(Icon, { name: collapsed ? 'chevron-right' : 'chevron-down', size: 9, key: 'chev' }),
        h('span', { className: 'dsr-sp__title', key: 'title' }, title),
        count !== '' && count !== null && count !== undefined ? h('span', { className: 'dsr-sp__count', key: 'count' }, String(count)) : null,
      ]),
      collapsed ? null : h('div', { className: 'dsr-sp__body', key: 'body' }, children),
    ]);
  };
  const empty = function (text) {
    return h('p', { className: 'dsr-sp__empty' }, text);
  };
  const jobRows = jobs.length === 0 ? empty('暂无后台任务') : jobs.map(function (job) {
    return h('div', { className: 'dsr-sp__row dsr-sp__job', key: job.id, 'data-status': job.status, title: job.text }, [
      h('span', { className: 'dsr-sp__dot', key: 'dot', 'data-status': job.status, 'aria-hidden': 'true' }),
      h('span', { className: 'dsr-sp__text', key: 't' }, job.text),
    ]);
  });
  const progressRows = todos.length === 0 ? empty('暂无进度') : todos.map(function (todo, index) {
    const status = todo.status === 'completed' ? 'done' : todo.status === 'in_progress' ? 'doing' : 'todo';
    return h('div', { className: cx('dsr-sp__row', 'dsr-sp__todo', 'is-' + status), key: index, 'data-status': status }, [
      status === 'done'
        ? h('span', { className: 'dsr-sp__check', key: 'mark', 'aria-label': '已完成' }, h(Icon, { name: 'check', size: 9 }))
        : h('span', { className: 'dsr-sp__step', key: 'mark' }, String(index + 1)),
      h('span', { className: 'dsr-sp__text', key: 't' }, String(todo.content || '')),
      status === 'doing' ? h('span', { className: 'dsr-sp__doing', key: 'doing' }, '进行中') : null,
    ]);
  });
  const subRows = subagents.length === 0 ? empty('暂无子代理') : subagents.map(function (item) {
    const child = item.entry;
    const running = child.running === true || child.status === 'tool' || child.status === 'running';
    const failed = child.error !== undefined && child.error !== null && child.error !== '';
    const status = running ? 'running' : failed ? 'failed' : 'done';
    const open = function () {
      if (controller && typeof controller.openSession === 'function') controller.openSession(child.id);
    };
    return h('button', {
      type: 'button', className: 'dsr-sp__row dsr-sp__sub', key: child.id, 'data-status': status,
      style: { paddingLeft: String(item.depth * 10) + 'px' },
      title: (running ? '子代理运行中：' : '打开子代理：') + wsTitle(child, child.id),
      onClick: open,
    }, [
      h('span', { className: 'dsr-sp__subicon', key: 'i' }, h(Icon, { name: 'agent', size: 11 })),
      h('span', { className: 'dsr-sp__text', key: 't' }, wsTitle(child, child.id)),
      h('span', { className: 'dsr-sp__status', key: 's', 'data-status': status, 'aria-label': running ? '运行中' : failed ? '失败' : '已完成' },
        running ? h('span', { className: 'dsr-sp__pulse', 'aria-hidden': 'true' }) : h(Icon, { name: failed ? 'warning' : 'check', size: 9 })),
    ]);
  });
  const deliverableNodes = deliverableCount === 0 ? [empty('暂无交付物')] : groups.map(function (group) {
    return h('div', { className: 'dsr-sp__group', key: group.name }, [
      h('div', { className: 'dsr-sp__groupname', key: 'n' }, group.name),
      group.items.map(function (item, index) {
        const name = String(item.description || item.name || item.path || '文件');
        const sub = String(item.name || '') !== name ? String(item.name || '') : '';
        return h('div', { className: 'dsr-sp__row dsr-sp__file', key: String(item.path || '') + ':' + index, title: String(item.path || name) }, [
          h(Icon, { name: /^\.(png|jpe?g|gif|webp|svg|bmp)$/i.test(String(item.extension || item.name || '')) ? 'image' : 'file', size: 12, key: 'i' }),
          h('span', { className: 'dsr-sp__filecopy', key: 'c' }, [
            h('span', { className: 'dsr-sp__text', key: 't' }, name),
            sub !== '' ? h('span', { className: 'dsr-sp__subtext', key: 's' }, sub) : null,
          ]),
        ]);
      }),
    ]);
  });
  return h('section', {
    className: cx('dsr-sp', props.variant === 'inline' ? 'is-inline' : 'is-drawer'),
    'data-session-panel': props.variant || 'drawer', 'data-session-id': entry.id || '',
    'aria-label': wsTitle(entry, entry.id) + ' 的会话面板',
  }, [
    props.onClose ? h('header', { className: 'dsr-sp__top', key: 'top' }, [
      h('span', { className: 'dsr-sp__sessiontitle', key: 't' }, wsTitle(entry, entry.id)),
      h('button', { type: 'button', className: 'dsr-sp__close', key: 'x', title: '收起会话面板', 'aria-label': '收起会话面板', onClick: props.onClose }, h(Icon, { name: 'close', size: 11 })),
    ]) : null,
    section('jobs', '后台任务', jobs.length > 0 ? jobs.length : '', jobRows),
    section('progress', '进度', todos.length > 0 ? done + '/' + todos.length : '', progressRows),
    section('subagents', 'Subagents', subagents.length > 0 ? subagents.length : '', subRows),
    section('deliverables', '交付物', deliverableCount > 0 ? deliverableCount : '', deliverableNodes),
  ]);
}

/** One block header inside the dock; `divider` turns it into the rule between the two lists. */
function WsGroupHead(props) {
  const collapsed = props.collapsed === true;
  return h('div', { className: cx('dsr-ws-grouphead', props.divider === true && 'is-divider') }, [
    h('button', {
      type: 'button', className: 'dsr-ws-grouphead__btn', key: 'btn',
      'aria-expanded': collapsed ? 'false' : 'true',
      title: (collapsed ? '展开「' : '收起「') + props.title + '」',
      onClick: props.onToggle,
    }, [
      h(Icon, { key: 'chev', name: collapsed ? 'chevron-right' : 'chevron-down', size: 9 }),
      h('span', { key: 't', className: 'dsr-ws-grouphead__title' }, props.title),
      h('span', { key: 'c', className: 'dsr-ws-grouphead__count' }, String(props.count)),
    ]),
    props.hint ? h('span', { key: 'hint', className: 'dsr-ws-grouphead__hint' }, props.hint) : null,
  ]);
}

/** The empty state every dock page shares: a glyph, what is missing, what to do. */
function WsEmpty(props) {
  return h('div', { className: 'dsr-ws-empty' }, [
    h('span', { className: 'dsr-ws-empty__glyph', key: 'g' }, h(Icon, { name: props.icon, size: 18 })),
    h('p', { className: 'dsr-ws-empty__title', key: 't' }, props.title),
    props.text ? h('p', { className: 'dsr-ws-empty__text', key: 'x' }, props.text) : null,
    props.label ? h('button', { type: 'button', className: 'dsr-ws-primary', key: 'b', onClick: props.onAction }, props.label) : null,
  ]);
}

/** One relay in the dock: the hand-off, its state and its three actions. */
function WsRelayRow(props) {
  const relay = props.relay;
  const state = props.state;
  const controller = props.controller;
  const source = wsEntry(state, relay.sourceId);
  const targetId = relay.mode === 'other' ? relay.targetId : relay.sourceId;
  const target = wsEntry(state, targetId);
  const phase = relay.phase || 'idle';
  const phaseLabel = phase === 'drafting' ? '模型在写提示词' : phase === 'delivering' ? '正在投递' : phase === 'done' ? '上次成功' : phase === 'error' ? '上次失败' : '待命';
  return h('div', { className: cx('dsr-relayrow', relay.enabled !== true && 'is-off'), 'data-phase': phase }, [
    h('div', { className: 'dsr-relayrow__head', key: 'head' }, [
      h('span', { className: 'dsr-relayrow__badge', key: 'b' }, h(Icon, { name: 'relay', size: 10 })),
      h('span', { className: 'dsr-relayrow__path', key: 'p' }, [
        h('span', { className: 'dsr-relayrow__name', key: 's' }, wsTitle(source, relay.sourceId)),
        h(Icon, { name: 'arrow-right', size: 9, key: 'a' }),
        h('span', { className: 'dsr-relayrow__name', key: 't' }, relay.mode === 'other' ? wsTitle(target, relay.targetId) : '本会话'),
      ]),
      h(WsSwitch, {
        key: 'sw', checked: relay.enabled === true, title: '启用 / 停用这条接力',
        onChange: function (on) { controller.toggleRelay(relay.id, on); },
      }),
    ]),
    h('p', { className: 'dsr-relayrow__meta', key: 'meta' }, [
      relay.trigger === 'review' ? '你查看之后跑' : '本轮跑完就跑',
      relay.handoff === true ? '模型代写' : '固定提示词',
      relay.model && relay.model.model ? relay.model.model : '',
      relay.once === true ? '只跑一次' : '',
      phaseLabel,
    ].filter(Boolean).join(' · ')),
    relay.lastError !== '' ? h('p', { className: 'dsr-relayrow__error', key: 'e' }, relay.lastError) : null,
    h('div', { className: 'dsr-relayrow__acts', key: 'acts' }, [
      h('button', {
        type: 'button', className: 'dsr-ws-icon is-lg', key: 'edit', title: '编辑这条接力', 'aria-label': '编辑',
        onClick: function () { controller.openRelayEditor({ id: relay.id }); },
      }, h(Icon, { name: 'edit', size: 12 })),
      h('button', {
        type: 'button', className: 'dsr-ws-icon is-lg', key: 'run', title: '不等这一轮，立刻跑一次', 'aria-label': '立即跑',
        onClick: function () { controller.runRelayNow(relay.id); },
      }, h(Icon, { name: 'play', size: 12 })),
      h('button', {
        type: 'button', className: 'dsr-ws-icon is-lg is-danger', key: 'del', title: '删除这条接力', 'aria-label': '删除',
        onClick: function () { controller.removeRelay(relay.id); },
      }, h(Icon, { name: 'trash', size: 12 })),
    ]),
  ]);
}

function SessionDock(props) {
  const controller = props.controller;
  const state = useRadar(controller);
  const prefs = state.prefs || {};
  const open = prefs.dockOpen === true;
  // Read in the render that owns the Esc listener, not from an older closure:
  // the palette and the tree popup can open long after the dock itself did.
  const paletteOpen = state.ui && state.ui.paletteOpen === true;
  const treePopupOpen = Boolean(state.ui && state.ui.treePopup && state.ui.treePopup.open === true);
  const split = state.split || {};
  const pinned = Array.isArray(state.pinnedIds) ? state.pinnedIds : [];
  const archived = Array.isArray(state.archivedEntries) ? state.archivedEntries : [];
  const relays = Array.isArray(state.relays) ? state.relays : [];
  // One switchable list, sharing the tab bar's mode: active sessions (pinned
  // or not) or the pin list. Unread-but-idle work counts as active.
  const tabMode = (state.tabMode || prefs.tabMode) === 'active' ? 'active' : 'pinned';
  const active = wsLive(state).filter(wsTabActive).sort(wsTriage);
  // The chosen page outlives the panel: reopening the dock lands where you left it.
  const tab = dockTabOf(state.ui && state.ui.dockTab);
  const setTab = function (value) { controller.setDockTab(value); };
  // Which pane row is showing its "put another session here" picker.
  const [panePicker, setPanePicker] = useState('');
  const [dragId, setDragId] = useState('');
  const [overId, setOverId] = useState('');
  // The sessions page's own controls: a text filter, a state chip and two
  // collapsible blocks. They live with the panel, so closing the dock starts over.
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState('all');
  const [folded, setFolded] = useState({});
  const now = useWsNow(open, false);
  const width = Math.max(300, Math.min(520, Number(prefs.dockWidth) || 352));
  const ref = useRef(null);
  useEffect(function () {
    if (!open) return undefined;
    document.body.classList.add('dsr-dock-open');
    document.documentElement.style.setProperty('--dsr-dock-w', width + 'px');
    return function () {
      document.body.classList.remove('dsr-dock-open');
      document.documentElement.style.removeProperty('--dsr-dock-w');
    };
  }, [open, width]);
  // Esc is the way out of the dock, unless a dialog or a text field owns the key.
  useEffect(function () {
    if (!open) return undefined;
    const onKey = function (event) {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      const target = event.target;
      const tag = target && typeof target.tagName === 'string' ? target.tagName.toLowerCase() : '';
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || (target && target.isContentEditable === true)) return;
      // The quick-open field is layered over the dock and owns Esc while it is up.
      if (paletteOpen) return;
      // The floating session tree is layered over the dock and owns Esc too.
      if (treePopupOpen) return;
      // A dialog opened over the dock owns Esc; closing the dock under it would
      // leave the reader looking at a dialog with nothing behind it.
      if (typeof document.querySelector === 'function'
        && document.querySelector('.dsr-tabbar__picker, .dsr-mrelay') !== null) return;
      controller.setDockOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return function () { window.removeEventListener('keydown', onKey); };
  }, [open, controller, paletteOpen, treePopupOpen]);
  const resize = function (event) {
    event.preventDefault();
    const handle = event.currentTarget;
    const startX = event.clientX;
    const startWidth = width;
    const move = function (moveEvent) {
      controller.setDockWidth(startWidth + (startX - moveEvent.clientX));
    };
    const up = function () {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      try { if (handle && typeof handle.releasePointerCapture === 'function') handle.releasePointerCapture(event.pointerId); } catch (error) { /* never captured */ }
    };
    // Capture, so a release outside the window still ends the drag instead of
    // leaving the pointermove listener resizing the dock forever.
    try { if (handle && typeof handle.setPointerCapture === 'function') handle.setPointerCapture(event.pointerId); } catch (error) { /* no capture support */ }
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };
  if (!open) return null;
  // A click on the strip re-renders this panel on the plugin's own seat; if a
  // page throws, the reader loses the dock they were working in, so every page
  // is rendered through the guard and the message names which one failed.
  const pageId = tab === 'split' ? 'split' : (tab === 'relay' ? 'relay' : (tab === 'archive' ? 'archive' : 'sessions'));
  const paneIds = Array.isArray(split.ids) ? split.ids : [];
  // The pin list is shown on its own, in pin order; archived sessions keep the
  // record on disk but never appear here, and subagents are never pinned.
  const pinnedRows = pinned
    .map(function (id) { return wsEntry(state, id); })
    .filter(function (entry) { return entry !== null && entry.archived !== true && entry.origin !== 'subagent'; });
  const matches = function (entry) {
    return wsScopeHit(entry, scope) && wsQueryHit(entry, entry.id, query);
  };
  const activeRows = active.filter(matches);
  const pinRows = pinnedRows.filter(matches);
  const modeRows = tabMode === 'pinned' ? pinRows : activeRows;
  const filtering = query.trim() !== '' || scope !== 'all';
  const switchMode = function () {
    if (typeof controller.toggleTabMode === 'function') controller.toggleTabMode();
    else if (typeof controller.setPref === 'function') controller.setPref('tabMode', tabMode === 'active' ? 'pinned' : 'active');
  };
  const drop = function (targetId) {
    if (dragId === '' || dragId === targetId) return;
    if (pinned.indexOf(targetId) < 0) return;
    // The pin order is the controller's; the rows here are a filtered view of it
    // (archived pins and sessions still missing from the catalog are skipped),
    // so the target is named, not indexed.
    if (typeof controller.reorderPinOnto === 'function') controller.reorderPinOnto(dragId, targetId);
  };
  const toggleFold = function (group) {
    setFolded(function (prev) {
      const next = Object.assign({}, prev);
      next[group] = prev[group] !== true;
      return next;
    });
  };
  const resetFilters = function () { setQuery(''); setScope('all'); };
  /** One pinned row, wired for drag-reorder against the pin order. */
  const pinRow = function (entry) {
    const id = entry.id;
    return h(WsPinRow, {
      key: 'pin-' + id, entry: entry, state: state, controller: controller, now: now,
      dragging: dragId === id, over: overId === id && dragId !== id,
      onDragStart: function (event) {
        setDragId(id);
        try {
          event.dataTransfer.effectAllowed = 'copyMove';
          event.dataTransfer.setData('text/plain', 'dsr-session:' + id);
        } catch (error) { /* older webview */ }
      },
      onDragEnd: function () { setDragId(''); setOverId(''); },
      onDragOver: function (event) { if (dragId === '' || dragId === id) return; event.preventDefault(); setOverId(id); },
      onDragLeave: function () { setOverId(''); },
      onDrop: function (event) { event.preventDefault(); drop(id); setDragId(''); setOverId(''); },
    });
  };
  return h('aside', { className: 'dsr-ws-dock', ref: ref, 'aria-label': '会话坞' }, [
    h('div', { className: 'dsr-ws-dock__resize', key: 'resize', role: 'separator', 'aria-orientation': 'vertical', title: '拖动调整宽度 · 双击恢复 352px', onPointerDown: resize, onDoubleClick: function () { controller.setDockWidth(352); } }),
    h('header', { className: 'dsr-ws-dock__head', key: 'head' }, [
      h('span', { className: 'dsr-ws-dock__mark', key: 'mark' }, h(Icon, { name: 'dock', size: 15 })),
      h('div', { className: 'dsr-ws-dock__copy', key: 'copy' }, [
        h('h2', { className: 'dsr-ws-dock__title', key: 't' }, '会话坞'),
        // The tabs already count everything, so the line under the title says
        // what needs you instead of repeating the numbers beside them.
        h('p', { className: 'dsr-ws-dock__sub', key: 's' }, (function () {
          const waiting = active.filter(function (entry) { return entry.status === 'approval' || entry.status === 'question'; }).length;
          const working = active.filter(function (entry) { return entry.running === true && entry.status !== 'approval' && entry.status !== 'question'; }).length;
          return [waiting > 0 ? waiting + ' 个等你处理' : '', working > 0 ? working + ' 个在跑' : '', (relays || []).length > 0 ? relays.length + ' 条接力' : ''].filter(Boolean).join(' · ')
            || '没有在跑或等你的会话';
        })()),
      ]),
      h('div', { className: 'dsr-ws-dock__acts', key: 'acts' }, [
        h('button', {
          type: 'button', className: cx('dsr-ws-icon is-lg', split.view && 'is-active'),
          title: '打开分屏监控', 'aria-label': '打开分屏监控',
          onClick: function () { controller.showSplit(); },
        }, h(Icon, { name: 'split', size: 13 })),
        h('button', {
          type: 'button', className: 'dsr-ws-icon is-lg', title: '收起会话坞', 'aria-label': '收起会话坞',
          onClick: function () { controller.setDockOpen(false); },
        }, h(Icon, { name: 'close', size: 12 })),
      ]),
    ]),
    h('div', { className: 'dsr-ws-dock__tabs', key: 'tabs', role: 'tablist', 'aria-label': '会话坞分类' }, [
      { value: 'sessions', label: '会话', icon: 'turn', count: tabMode === 'pinned' ? pinnedRows.length : active.length },
      { value: 'split', label: '分屏', icon: 'split', count: paneIds.length },
      { value: 'relay', label: '接力', icon: 'relay', count: (relays || []).length },
      { value: 'archive', label: '归档', icon: 'archive', count: archived.length },
    ].map(function (item) {
      return h('button', {
        type: 'button', key: item.value, role: 'tab', 'aria-selected': tab === item.value,
        'data-docktab': item.value,
        className: cx('dsr-ws-dock__tab', tab === item.value && 'is-active'),
        onClick: function () { setTab(item.value); },
      }, [h(Icon, { key: 'i', name: item.icon, size: 12 }), h('span', { key: 'l' }, item.label), h('span', { className: 'dsr-ws-dock__tabcount', key: 'c' }, String(item.count))]);
    })),
    h('div', { className: 'dsr-ws-dock__body', key: 'body' }, h(WsDockPage, { page: pageId, resetKey: tab, onReset: function () { setTab('sessions'); } }, (function () {
      if (tab === 'sessions') {
        const nodes = [];
        nodes.push(h('div', { className: 'dsr-ws-dock__filter', key: 'filter' }, [
          h('label', { className: 'dsr-ws-search', key: 'q', title: '按标题、工作区或状态筛选 · 回车打开第一个' }, [
            h(Icon, { name: 'search', size: 11, key: 'i' }),
            h('input', {
              type: 'text', value: query, placeholder: '筛选会话', 'aria-label': '筛选会话',
              onChange: function (event) { setQuery(event.target.value); },
              onKeyDown: function (event) {
                if (event.key === 'Escape') { event.stopPropagation(); resetFilters(); return; }
                if (event.key !== 'Enter') return;
                const first = modeRows[0];
                if (first === undefined) return;
                event.preventDefault();
                controller.openSession(first.id);
              },
            }),
            query === '' ? null : h('button', {
              type: 'button', className: 'dsr-ws-search__clear', key: 'c', title: '清空筛选', 'aria-label': '清空筛选',
              onClick: resetFilters,
            }, h(Icon, { name: 'close', size: 9 })),
          ]),
          h('div', { className: 'dsr-ws-scopes', key: 'scopes', role: 'group', 'aria-label': '按状态筛选' }, DOCK_SCOPES.map(function (item) {
            return h('button', {
              type: 'button', key: item.value, className: cx('dsr-ws-scope', scope === item.value && 'is-active'),
              title: item.title, 'aria-pressed': scope === item.value ? 'true' : 'false',
              onClick: function () { setScope(item.value); },
            }, item.label);
          })),
        ]));
        nodes.push(h('div', { className: 'dsr-ws-modebar', key: 'modebar' }, [
          h('button', {
            type: 'button', className: cx('dsr-ws-modebtn', 'is-' + tabMode),
            'data-tab-mode': tabMode, 'aria-label': '切换会话列表，当前显示' + (tabMode === 'pinned' ? '置顶会话' : '活跃会话') + '（Alt+T）',
            title: tabMode === 'pinned' ? '当前：置顶会话 · 点击或按 Alt+T 切换到活跃会话' : '当前：活跃会话 · 点击或按 Alt+T 切换到置顶会话',
            onClick: switchMode,
          }, [
            h(Icon, { name: tabMode === 'pinned' ? 'pin-filled' : 'spark', size: 11, key: 'i' }),
            h('span', { key: 't' }, tabMode === 'pinned' ? '置顶会话' : '活跃会话'),
            h('span', { className: 'dsr-ws-modebtn__hint', key: 'h' }, 'Alt+T 切换'),
          ]),
        ]));
        if (modeRows.length === 0) {
          nodes.push(filtering
            ? h(WsEmpty, {
              key: 'nomatch', icon: 'search', title: '没有匹配的会话',
              text: '换个词，或把筛选切回「全部」。', label: '清空筛选', onAction: resetFilters,
            })
            : tabMode === 'pinned'
              ? h(WsEmpty, {
                key: 'empty', icon: 'pin', title: '还没有置顶会话',
                text: '点会话行尾的图钉，或用顶部标签栏的 + 固定一个；需要时再切回活跃会话。',
                label: active.length > 0 ? '查看活跃会话' : '打开雷达',
                onAction: active.length > 0 ? switchMode : function () { controller.openOverview(); },
              })
              : h(WsEmpty, {
                key: 'empty', icon: 'turn', title: '当前没有活跃会话',
                text: '运行中、等你处理或待验收的会话会自动上这里；固定过的会话在置顶列表里。',
                label: pinnedRows.length > 0 ? '查看置顶会话' : '打开雷达',
                onAction: pinnedRows.length > 0 ? switchMode : function () { controller.openOverview(); },
              }));
        } else {
          nodes.push(h(WsGroupHead, {
            key: 'modehead', title: tabMode === 'pinned' ? '置顶会话' : '活跃会话', count: modeRows.length,
            collapsed: folded[tabMode] === true,
            hint: tabMode === 'pinned' ? (modeRows.length > 1 ? '拖动排序' : '') : '无需固定',
            onToggle: function () { toggleFold(tabMode); },
          }));
          if (folded[tabMode] !== true) {
            for (const entry of modeRows) {
              if (tabMode === 'pinned') nodes.push(pinRow(entry));
              else nodes.push(h(WsPinRow, { key: 'live-' + entry.id, entry: entry, state: state, controller: controller, now: now, reorderable: false }));
            }
          }
        }
        return nodes;
      }
      if (tab === 'split') {
        // An older host snapshot has no split block at all; the page still
        // renders, with nothing on the board.
        const safeSplit = split && typeof split === 'object' ? split : {};
        // Presets top up the board from the same ranked list "铺满活跃" uses, so
        // picking a layout on an empty board fills it in one click.
        const presetCandidates = [state.currentId].concat(active.map(function (entry) { return entry.id; }), pinnedRows.map(function (entry) { return entry.id; }))
          .filter(function (id, index, list) { return typeof id === 'string' && id !== '' && list.indexOf(id) === index; });
        const splitCandidates = active.map(function (entry) { return entry.id; })
          .concat(pinnedRows.map(function (entry) { return entry.id; }))
          .filter(function (id, index, list) { return list.indexOf(id) === index; });
        return [
          h('div', { className: 'dsr-ws-sectionhead', key: 'head' }, [
            h('span', { className: 'dsr-ws-sectionhead__title', key: 't' }, '分屏'),
            h('span', { className: 'dsr-ws-sectionhead__hint', key: 'h' }, paneIds.length + ' / ' + WS_MAX_PANES),
          ]),
          h(WsSplitPresets, {
            key: 'presets', controller: controller, presets: safeSplit.presets || [], active: safeSplit.presetId || '',
            candidates: presetCandidates,
          }),
          h('div', { className: 'dsr-ws-splitctl', key: 'ctl' }, [
            h('div', { className: 'dsr-ws-splitctl__row', key: 'row' }, [
              h('span', { className: 'dsr-ws-splitctl__label', key: 'l' }, '列数'),
              h(WsSegmented, {
                key: 'cols', label: '分屏列数', value: Number(safeSplit.columns) || 0,
                options: [{ value: 0, label: '自动', title: '按窗格数量自动排布' }, { value: 1, label: '1 列' }, { value: 2, label: '2 列' }, { value: 3, label: '3 列' }],
                onChange: function (value) { controller.setSplitColumns(value); },
              }),
            ]),
            h('div', { className: 'dsr-ws-splitctl__row', key: 'buttons' }, [
              h('button', {
                type: 'button', className: 'dsr-ws-primary', key: 'open',
                onClick: function () { controller.showSplit(); },
              }, safeSplit.open ? '进入分屏面板' : '打开分屏监控'),
              h('button', {
                type: 'button', className: 'dsr-ws-ghost', key: 'fill',
                disabled: paneIds.length >= WS_MAX_PANES || splitCandidates.length === 0,
                title: '把正在活跃、已固定的会话依次铺到空窗格里，最多 ' + WS_MAX_PANES + ' 格',
                onClick: function () {
                  controller.fillSplit(splitCandidates);
                },
              }, '铺满活跃'),
              h('button', {
                type: 'button', className: 'dsr-ws-ghost', key: 'add',
                disabled: !state.currentId || paneIds.includes(state.currentId) || paneIds.length >= WS_MAX_PANES,
                title: '把当前正在看的会话加进分屏',
                onClick: function () { if (state.currentId) controller.addToSplit(state.currentId); },
              }, '加入当前'),
              h('button', {
                type: 'button', className: 'dsr-ws-ghost is-icon', title: '恢复等宽布局', 'aria-label': '恢复等宽布局',
                onClick: function () { controller.resetSplitLayout(); },
              }, h(Icon, { name: 'compress', size: 11 })),
            ]),
          ]),
          paneIds.length === 0
            ? h(WsEmpty, {
              key: 'empty', icon: 'split', title: '分屏是空的',
              text: '窗格即完整会话，可以直接继续对话、批准操作。',
              label: '开始分屏', onAction: function () { controller.showSplit(); },
            })
            : paneIds.map(function (id, index) {
              const entry = wsEntry(state, id) || { id: id, title: id };
              const focused = split.focusId === id;
              const picking = panePicker === id;
              const candidates = wsLive(state).filter(function (item) { return item.id !== id; });
              return h('div', { className: 'dsr-ws-pane-wrap', key: 'pane-' + id }, [
                h('div', {
                  className: cx('dsr-ws-pane-row', focused && 'is-focus', picking && 'is-picking'),
                  draggable: true,
                  onDragStart: function (event) {
                    try {
                      event.dataTransfer.effectAllowed = 'move';
                      event.dataTransfer.setData('text/plain', 'dsr-pane:' + id);
                    } catch (error) { /* older webview */ }
                  },
                  onDragOver: function (event) {
                    if (!dragCarriesText(event)) return;
                    event.preventDefault();
                  },
                  onDrop: function (event) {
                    const payload = dragPayload(event);
                    if (payload === null) return;
                    event.preventDefault();
                    if (payload.kind === 'pane') controller.reorderPane(payload.id, id);
                    else if (payload.kind === 'session') { setPanePicker(''); controller.setPaneSession(id, payload.id); }
                  },
                }, [
                  h('span', { className: 'dsr-ws-pane-row__index', key: 'i', title: '拖动可以换位置' }, String(index + 1)),
                  h('span', { className: 'dsr-ws-pane-row__dot', 'data-tone': wsTone(entry), key: 'dot' }),
                  h('button', {
                    type: 'button', className: 'dsr-ws-pane-row__main', key: 'main',
                    title: '在分屏里聚焦 ' + wsTitle(entry, id),
                    onClick: function () { focusSplitPane(controller, id); controller.showSplit(); },
                  }, [
                    h('span', { className: 'dsr-ws-pane-row__title', key: 't' }, wsTitle(entry, id)),
                    h('span', { className: 'dsr-ws-pane-row__meta', key: 'm' }, [wsStatus(entry), split.solo === id ? '单屏' : '', wsAgo(entry.updatedAt, now)].filter(Boolean).join(' · ')),
                  ]),
                  h('button', {
                    type: 'button', className: cx('dsr-ws-icon', picking && 'is-active'),
                    title: '给这一格换一个会话', 'aria-label': '给第 ' + (index + 1) + ' 格换会话',
                    'aria-expanded': picking ? 'true' : 'false',
                    onClick: function () { setPanePicker(picking ? '' : id); },
                  }, h(Icon, { name: 'refresh', size: 11 })),
                  h('button', {
                    type: 'button', className: cx('dsr-ws-icon', split.solo === id && 'is-active'),
                    title: split.solo === id ? '恢复全部窗格' : '只看这一个窗格',
                    onClick: function () { controller.toggleSolo(id); },
                  }, h(Icon, { name: split.solo === id ? 'compress' : 'expand', size: 11 })),
                  // The board itself carries no buttons any more, so the two size
                  // toggles live next to the other per-pane controls here.
                  h('button', {
                    type: 'button',
                    className: cx('dsr-ws-icon', split.spans && split.spans[id] && split.spans[id].c > 1 && 'is-active'),
                    title: '这一格占两列宽', 'aria-label': '调整第 ' + (index + 1) + ' 格宽度',
                    'aria-pressed': split.spans && split.spans[id] && split.spans[id].c > 1 ? 'true' : 'false',
                    'data-span': 'c',
                    onClick: function () { controller.setPaneSpan(id, 'c'); },
                  }, h(Icon, { name: 'wide', size: 11 })),
                  h('button', {
                    type: 'button',
                    className: cx('dsr-ws-icon', split.spans && split.spans[id] && split.spans[id].r > 1 && 'is-active'),
                    title: '这一格占两行高', 'aria-label': '调整第 ' + (index + 1) + ' 格高度',
                    'aria-pressed': split.spans && split.spans[id] && split.spans[id].r > 1 ? 'true' : 'false',
                    'data-span': 'r',
                    onClick: function () { controller.setPaneSpan(id, 'r'); },
                  }, h(Icon, { name: 'tall', size: 11 })),
                  h('button', {
                    type: 'button', className: 'dsr-ws-icon is-danger', title: '移出分屏',
                    // Close the picker with the row: the state is keyed by session
                    // id, so a later "add it back" would otherwise reopen it.
                    onClick: function () { setPanePicker(''); controller.removeFromSplit(id); },
                  }, h(Icon, { name: 'close', size: 10 })),
                ]),
                picking ? h('div', { className: 'dsr-ws-pane-pick', key: 'pick' }, [
                  h('span', { className: 'dsr-ws-pane-pick__label', key: 'l' }, '把这一格换成'),
                  candidates.length === 0
                    ? h('p', { className: 'dsr-ws-pane-pick__empty', key: 'e' }, '没有别的会话了。')
                    : candidates.slice(0, 14).map(function (item) {
                      const onBoard = paneIds.includes(item.id);
                      return h('button', {
                        type: 'button', key: 'c-' + item.id,
                        className: cx('dsr-ws-pane-pick__row', onBoard && 'is-board'),
                        title: wsTitle(item, item.id) + ' · ' + wsStatus(item) + (onBoard ? ' · 已在分屏里（互换位置）' : ''),
                        onClick: function () {
                          controller.setPaneSession(id, item.id);
                          setPanePicker('');
                        },
                      }, [
                        h('span', { className: 'dsr-ws-pane-pick__mark', key: 'm' }, wsMark(item, item.id)),
                        h('span', { className: 'dsr-ws-pane-pick__name', key: 'n' }, wsTitle(item, item.id)),
                        onBoard ? h(Icon, { name: 'split', size: 9, key: 'i' }) : null,
                      ]);
                    }),
                ]) : null,
              ]);
            }),
          paneIds.length > 0 ? h('div', { className: 'dsr-ws-splitfoot', key: 'foot' }, [
            h('span', { key: 'hint' }, [h('kbd', { key: 'k' }, 'Alt'), ' + ', h('kbd', { key: 'n' }, '1–3'), ' 聚焦窗格']),
            h('button', { type: 'button', className: 'dsr-ws-link', key: 'close', onClick: function () { controller.closeSplit(); } }, '关闭分屏'),
          ]) : null,
        ];
      }
      if (tab === 'relay') {
        const journal = Array.isArray(state.relayJournal) ? state.relayJournal : [];
        return [
          h('div', { className: 'dsr-ws-sectionhead', key: 'head' }, [
            h('span', { className: 'dsr-ws-sectionhead__title', key: 't' }, '会话接力'),
            typeof controller.openWorkflowStudio === 'function' && h('button', {
              type: 'button', className: 'dsr-ws-link', key: 'workflow',
              onClick: () => controller.openWorkflowStudio(),
            }, '节点工作流'),
            h('button', {
              type: 'button', className: 'dsr-ws-link', key: 'new',
              onClick: function () { controller.openRelayEditor({ sourceId: state.currentId || '' }); },
            }, '新建接力'),
          ]),
          (relays || []).length === 0
            ? h(WsEmpty, {
              key: 'empty', icon: 'relay', title: '还没有接力',
              text: '一个会话跑完，可以自动把下一棒交给它自己，也可以交给另一个会话，并指定模型与思考强度。',
              label: '新建一条', onAction: function () { controller.openRelayEditor({ sourceId: state.currentId || '' }); },
            })
            : (relays || []).map(function (relay) {
              return h(WsRelayRow, { key: 'relay-' + relay.id, relay: relay, state: state, controller: controller });
            }),
          journal.length > 0 ? h('div', { className: 'dsr-ws-relaylog', key: 'log' }, [
            h('span', { className: 'dsr-ws-sectionhead__title', key: 't' }, '最近执行'),
            journal.slice(0, 6).map(function (item, index) {
              return h('div', { className: 'dsr-ws-relaylog__row', key: 'j-' + index, 'data-error': item.error !== '' ? 'true' : 'false' }, [
                h('span', { className: 'dsr-ws-relaylog__at', key: 'a' }, wsAgo(item.at, now)),
                h('span', { className: 'dsr-ws-relaylog__text', key: 'x' }, item.error !== '' ? item.error : '第 ' + item.turn + ' 轮 → ' + (item.handoff ? '模型代写后投递' : '已投递') + (item.text ? '：' + truncate(item.text, 60) : '')),
              ]);
            }),
          ]) : null,
        ];
      }
      return [
        h(WsArchivePolicy, { key: 'policy', controller: controller, state: state, compact: true }),
        h('div', { className: 'dsr-ws-sectionhead', key: 'head' }, [
          h('span', { className: 'dsr-ws-sectionhead__title', key: 't' }, '已归档'),
          h('span', { className: 'dsr-ws-sectionhead__hint', key: 'h' }, archived.length > 0 ? '按归档时间从新到旧' : '空'),
        ]),
        archived.length === 0
          ? h(WsEmpty, { key: 'empty', icon: 'archive', title: '归档是空的', text: '沉默会话会按期限自动收进来。' })
          : archived
            .slice()
            .sort(function (a, b) {
              const at = state.archive && state.archive.archivedAt ? state.archive.archivedAt : {};
              return (Number(at[b.id]) || 0) - (Number(at[a.id]) || 0);
            })
            .map(function (entry) {
              return h(WsArchiveRow, { key: 'arch-' + entry.id, entry: entry, state: state, controller: controller, now: now });
            }),
      ];
    })())),
    h('footer', { className: 'dsr-ws-dock__foot', key: 'foot' }, [
      h('span', { className: 'dsr-ws-dock__foottext', key: 't' }, 'Esc 收起 · 30 分钟检查一次归档'),
      h('button', { type: 'button', className: 'dsr-ws-link', key: 'radar', onClick: function () { controller.openOverview(); } }, '打开雷达'),
    ]),
  ]);
}

/**
 * One dock page, rendered so a throw inside it costs that page and not the
 * whole dock. The strip stays usable, so the reader can get to another page.
 */
class WsDockPage extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
    this.retry = this.retry.bind(this);
  }

  static getDerivedStateFromError(error) {
    return { error: error || new Error('render failed') };
  }

  componentDidUpdate(prev) {
    // Switching pages is the way out of a broken one.
    if (prev.resetKey !== this.props.resetKey && this.state.error !== null) this.setState({ error: null });
  }

  retry() {
    this.setState({ error: null });
    this.props.onReset();
  }

  render() {
    if (this.state.error === null) return this.props.children;
    return h('div', { className: 'dsr-ws-pagefail', role: 'alert' }, [
      h('p', { className: 'dsr-ws-pagefail__title', key: 't' }, '这一页没能画出来'),
      h('p', { className: 'dsr-ws-pagefail__text', key: 'x' }, String(this.state.error.message || this.state.error)),
      h('button', { type: 'button', className: 'dsr-ws-link', key: 'b', onClick: this.retry }, '回到会话页'),
    ]);
  }
}

/* ---- quick open (Ctrl+F) -------------------------------------------------- */

/** How many rows the palette renders; the footer reports the rest. */
const PALETTE_MAX = 40;
/** A hit that starts a word beats a hit buried inside one. */
const PALETTE_WORD_BREAK = /[\s\-_/\\.,:;·|()\[\]{}"'’]/;
/** Where a token can land, and what that costs: a title hit is worth the most. */
const PALETTE_FIELDS = [
  { weight: 0, read: function (entry) { return wsTitle(entry, entry.id); } },
  { weight: 3, read: function (entry) { return wsWorkspace(entry); } },
  { weight: 5, read: function (entry) { return wsStatus(entry); } },
  { weight: 6, read: function (entry) { return wsAction(entry); } },
];
/** Inside an `@workspace` scope the workspace is the container, not the text. */
const PALETTE_SCOPED_FIELDS = PALETTE_FIELDS.filter(function (field) { return field.weight !== 3; });

/**
 * One needle inside one haystack, fuzzy: 0 prefix, 1 word start, 2 substring,
 * 20 + gaps for a subsequence, -1 when a character is missing. A single-letter
 * needle only matches literally, or every session would answer to any letter.
 */
function fuzzyHit(needle, hay) {
  if (needle === '') return 0;
  const at = hay.indexOf(needle);
  if (at === 0) return 0;
  if (at > 0) return PALETTE_WORD_BREAK.test(hay.charAt(at - 1)) ? 1 : 2;
  if (needle.length < 2) return -1;
  let from = 0;
  let previous = -1;
  let gaps = 0;
  for (const character of needle) {
    const found = hay.indexOf(character, from);
    if (found < 0) return -1;
    if (previous >= 0) gaps += Math.max(0, found - previous - 1);
    previous = found;
    from = found + 1;
  }
  return 20 + gaps;
}

/** The best weighted hit for one token across an entry's fields, or -1. */
function tokenScore(entry, token, fields) {
  let best = -1;
  for (const field of fields) {
    const hit = fuzzyHit(token, String(field.read(entry) || '').toLowerCase());
    if (hit < 0) continue;
    const weighted = hit + field.weight;
    if (best < 0 || weighted < best) best = weighted;
  }
  return best;
}

/**
 * Score one session against a query: every word has to land somewhere (words
 * are AND-ed, not OR-ed), so "修复 登录" narrows instead of widening. Lower is
 * better; -1 means "not a match".
 */
function paletteScore(entry, needle, fields) {
  const tokens = String(needle === undefined || needle === null ? '' : needle).trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return 0;
  const scope = Array.isArray(fields) ? fields : PALETTE_FIELDS;
  let total = 0;
  for (const token of tokens) {
    const score = tokenScore(entry, token, scope);
    if (score < 0) return -1;
    total += score;
  }
  return total;
}

/** Function scopes typed after `@`: they filter sessions, not workspaces. */
const PALETTE_FILTERS = [
  { key: 'active', trigger: 'act', word: 'Act', label: '活跃会话', hint: '只看活跃会话（运行中、等你处理或待验收）' },
  { key: 'pinned', trigger: 'pin', word: 'Pin', label: '固定会话', hint: '只看已固定的会话；拖动固定行可以调整顺序' },
];

/** `@Act` / `@Pin` (any casing) are filters; everything else is a workspace. */
function paletteFilterOf(word) {
  const needle = String(word === undefined || word === null ? '' : word).trim().toLowerCase();
  if (needle === '') return '';
  for (const item of PALETTE_FILTERS) {
    if (item.trigger === needle) return item.key;
  }
  return '';
}

/** How a workspace name has to be written after `@` to stay a workspace. */
function paletteScopeToken(name) {
  const text = String(name === undefined || name === null ? '' : name).trim();
  if (/\s/.test(text) || text.charAt(0) === '"' || paletteFilterOf(text) !== '') {
    return '@"' + text.replace(/"/g, '') + '" ';
  }
  return '@' + text + ' ';
}

/**
 * `@工作区 关键词` or `@Act 关键词` / `@Pin 关键词`: a leading scope and the
 * text after it. A bare trigger word is a session filter; a quoted scope
 * (`@"Act" 关键词`) always names a workspace, so a workspace that shares a
 * trigger's name stays reachable. While the scope is still being typed there
 * is no space yet, which is what turns the field into a picker.
 */
function paletteQueryOf(query) {
  const text = String(query === undefined || query === null ? '' : query).trim();
  if (text.charAt(0) !== '@') return { scope: '', typed: text.toLowerCase(), completing: false };
  const rest = text.slice(1);
  if (rest.charAt(0) === '"') {
    const close = rest.indexOf('"', 1);
    if (close < 0) return { scope: rest.slice(1).toLowerCase(), typed: '', completing: true, quoted: true };
    const scope = rest.slice(1, close).trim().toLowerCase();
    const after = rest.slice(close + 1).trim();
    if (after === '') return { scope, typed: '', completing: true, quoted: true };
    return { scope, typed: after.toLowerCase(), completing: false, quoted: true };
  }
  const space = text.search(/\s/);
  if (space < 0) {
    const scope = rest.toLowerCase();
    const filter = paletteFilterOf(scope);
    return filter === '' ? { scope, typed: '', completing: true } : { scope, typed: '', completing: true, filter };
  }
  const scope = text.slice(1, space).toLowerCase();
  const filter = paletteFilterOf(scope);
  const base = { scope, typed: text.slice(space + 1).trim().toLowerCase(), completing: false };
  if (filter !== '') base.filter = filter;
  return base;
}

/**
 * The `@` picker: function filters first, then workspaces that still hold
 * sessions. Both are offered even when a workspace shares a trigger's name;
 * picking the workspace completes to the quoted form so it stays a workspace.
 */
function paletteScopeSuggestions(parts, workspaces) {
  const out = [];
  if (!parts || parts.completing !== true) return out;
  const typed = String(parts.scope || '').toLowerCase();
  if (parts.quoted !== true) {
    for (const item of PALETTE_FILTERS) {
      if (fuzzyHit(typed, item.trigger) < 0) continue;
      out.push({
        kind: 'filter', key: 'filter-' + item.key, name: '@' + item.word, detail: item.label,
        trigger: item.trigger, complete: '@' + item.word + ' ', title: item.hint + ' · Tab 补全',
      });
    }
  }
  const all = Array.isArray(workspaces) ? workspaces : [];
  // Workspaces that share a trigger's name go right after the filters, so the
  // eight-chip cap can never hide the one case where quoting matters most.
  const ordered = all.filter(function (item) { return paletteFilterOf(item.name) !== ''; })
    .concat(all.filter(function (item) { return paletteFilterOf(item.name) === ''; }));
  for (const item of ordered) {
    if (fuzzyHit(typed, item.name.toLowerCase()) < 0) continue;
    const collides = paletteFilterOf(item.name) !== '';
    out.push({
      kind: 'workspace', key: 'workspace-' + item.name, name: item.name, detail: String(item.count),
      complete: paletteScopeToken(item.name),
      title: item.name + ' · ' + item.count + ' 个会话' + (collides ? ' · 与筛选词同名的工作区（按字面限定）' : '') + ' · Tab 补全',
    });
  }
  return out.slice(0, 8);
}

/** Every workspace that still holds a session, busiest first. */
function paletteWorkspaces(entries) {
  const counts = new Map();
  for (const entry of Array.isArray(entries) ? entries : []) {
    if (entry === null || entry === undefined || entry.archived === true) continue;
    const name = wsWorkspace(entry);
    if (name === '' || name === '未分组') continue;
    counts.set(name, (counts.get(name) || 0) + 1);
  }
  return [...counts.entries()]
    .sort(function (left, right) { return right[1] - left[1] || left[0].localeCompare(right[0]); })
    .map(function (item) { return { name: item[0], count: item[1] }; });
}

/** True when none of the words landed in the title, so the row has to explain itself. */
function paletteWhyHit(entry, typed) {
  const tokens = String(typed === undefined || typed === null ? '' : typed).trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return false;
  const title = wsTitle(entry, entry.id).toLowerCase();
  return tokens.every(function (token) { return fuzzyHit(token, title) < 0; });
}

/**
 * Every non-archived session the query matches, best first. `options.pinnedIds`
 * is the reader's pin order, used when `@Pin` lists pinned sessions.
 */
function paletteMatches(entries, query, options) {
  const parts = paletteQueryOf(query);
  const filter = typeof parts.filter === 'string' ? parts.filter : '';
  // A filter trigger is not a workspace scope; only an unfiltered scope names
  // a workspace (a quoted scope stays a workspace even if it looks like one).
  const workspaceScope = filter === '' ? parts.scope : '';
  const fields = workspaceScope === '' ? PALETTE_FIELDS : PALETTE_SCOPED_FIELDS;
  const pinnedIds = options && Array.isArray(options.pinnedIds) ? options.pinnedIds : null;
  const hits = [];
  for (const entry of Array.isArray(entries) ? entries : []) {
    if (entry === null || entry === undefined || entry.archived === true) continue;
    if (filter === 'active' && !wsTabActive(entry)) continue;
    if (filter === 'pinned' && entry.pinned !== true) continue;
    // A scope is a filter, not part of the words: it narrows to one workspace
    // (fuzzily, so "dsh" finds "dsh-dev") and the words then search inside it.
    if (workspaceScope !== '' && fuzzyHit(workspaceScope, wsWorkspace(entry).toLowerCase()) < 0) continue;
    const score = paletteScore(entry, parts.typed, fields);
    if (score < 0) continue;
    hits.push({ entry: entry, score: score });
  }
  hits.sort(function (left, right) {
    if (filter === 'pinned') {
      // Pinned sessions keep the reader's own pin order (the tab order) when
      // the text match is equally good.
      if (left.score !== right.score) return left.score - right.score;
      const leftAt = pinnedIds === null ? -1 : pinnedIds.indexOf(left.entry.id);
      const rightAt = pinnedIds === null ? -1 : pinnedIds.indexOf(right.entry.id);
      const leftRank = leftAt < 0 ? Number.MAX_SAFE_INTEGER : leftAt;
      const rightRank = rightAt < 0 ? Number.MAX_SAFE_INTEGER : rightAt;
      if (leftRank !== rightRank) return leftRank - rightRank;
      return wsTriage(left.entry, right.entry);
    }
    // Active, non-subagent sessions come first even when a quiet title is a
    // slightly closer text match; within each layer stronger matches win, then
    // the dock's triage order (waiting on you, working, recent tail).
    const leftActive = wsTabActive(left.entry) ? 0 : 1;
    const rightActive = wsTabActive(right.entry) ? 0 : 1;
    if (leftActive !== rightActive) return leftActive - rightActive;
    if (left.score !== right.score) return left.score - right.score;
    return wsTriage(left.entry, right.entry);
  });
  return hits.map(function (hit) { return hit.entry; });
}

/**
 * `@workspace New <prompt>`: a create-session command rather than a search.
 * The prompt keeps its original casing; only the command word is insensitive.
 */
function paletteNewCommandOf(query) {
  const text = String(query === undefined || query === null ? '' : query).trim();
  const match = /^@(?:"([^"]+)"|(\S+))\s+[Nn][Ee][Ww](?:\s+([\s\S]*))?$/.exec(text);
  if (match === null) return null;
  const quoted = match[1] !== undefined;
  const raw = (quoted ? match[1] : match[2]).trim();
  if (raw === '') return null;
  // A bare @Act / @Pin is the session filter, not a workspace-create command.
  // A workspace that happens to be called Act or Pin is reached as @"Act".
  if (!quoted && paletteFilterOf(raw) !== '') return null;
  return { scope: raw.toLowerCase(), prompt: String(match[3] || '').trim() };
}

/** Workspace choices known to the snapshot, including empty workspaces. */
function paletteWorkspaceChoices(state) {
  const out = [];
  const seen = new Set();
  for (const item of Array.isArray(state && state.workspaces) ? state.workspaces : []) {
    if (item === null || item === undefined) continue;
    const name = String(item.title || item.path || item.id || '').trim();
    const id = String(item.id || item.path || name);
    if (name === '' || seen.has(name)) continue;
    seen.add(name);
    out.push({ id: id, name: name, path: String(item.path || '') });
  }
  for (const item of paletteWorkspaces(Array.isArray(state && state.entries) ? state.entries : [])) {
    if (seen.has(item.name)) continue;
    seen.add(item.name);
    out.push({ id: item.name, name: item.name, path: '' });
  }
  return out;
}

/** Resolve the palette's scoped workspace the same way the controller does. */
function paletteWorkspaceChoice(state, scope) {
  const needle = String(scope || '').trim().toLowerCase();
  if (needle === '') return null;
  const choices = paletteWorkspaceChoices(state);
  const exact = choices.find(function (item) { return item.name.toLowerCase() === needle || item.id.toLowerCase() === needle; });
  if (exact !== undefined) return exact;
  let winner = null;
  let best = Infinity;
  for (const item of choices) {
    const hit = fuzzyHit(needle, item.name.toLowerCase());
    if (hit >= 0 && hit < best) { winner = item; best = hit; }
  }
  return winner;
}

/**
 * Ctrl+F floats one search field over the page: type, ↑↓, Enter. It lists every
 * session that is not archived, ranked so the row you most likely meant is
 * already highlighted, and it reads like a dock row so a match looks the same
 * in both places. Typing `@` turns the field into a workspace picker.
 */
function SessionPalette(props) {
  const controller = props.controller;
  const state = useRadar(controller);
  const open = Boolean(state.ui && state.ui.paletteOpen === true);
  const entries = Array.isArray(state.entries) ? state.entries : [];
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const [dragId, setDragId] = useState('');
  const [overId, setOverId] = useState('');
  const inputRef = useRef(null);
  const rowsRef = useRef(null);
  const now = useWsNow(open, false);
  // Mounted globally for Ctrl+F: don't rank the entire roster while hidden.
  const parts = paletteQueryOf(query);
  const activeFilter = typeof parts.filter === 'string'
    ? PALETTE_FILTERS.find(function (item) { return item.key === parts.filter; }) || null
    : null;
  const command = open ? paletteNewCommandOf(query) : null;
  const commandTarget = command === null ? null : paletteWorkspaceChoice(state, command.scope);
  const commandBusy = Boolean(state.ui && state.ui.paletteCreate && state.ui.paletteCreate.status === 'busy');
  const commandError = command !== null && state.ui && state.ui.paletteCreate && state.ui.paletteCreate.status === 'error'
    ? String(state.ui.paletteCreate.error || '') : '';
  const paneId = state.ui && typeof state.ui.palettePaneId === 'string' && state.split && state.split.view === true
    && Array.isArray(state.split.ids) && state.split.ids.includes(state.ui.palettePaneId) ? state.ui.palettePaneId : '';
  const paneEntry = paneId === '' ? null : wsEntry(state, paneId);
  const paneIndex = paneId === '' ? -1 : state.split.ids.indexOf(paneId);
  const pinnedIds = Array.isArray(state.pinnedIds) ? state.pinnedIds : null;
  const rows = useMemo(function () {
    return open ? paletteMatches(entries, query, { pinnedIds: pinnedIds }) : [];
  }, [open, entries, query, pinnedIds]);
  const suggest = open && parts.completing;
  const workspaces = useMemo(function () { return suggest ? paletteWorkspaces(entries) : []; }, [suggest, entries]);
  // While `@…` is still being typed, the matching function filters and
  // workspaces are offered above the rows; picking one completes the scope and
  // the caret stays in the field.
  const suggestions = parts.completing ? paletteScopeSuggestions(parts, workspaces) : [];
  const shown = rows.slice(0, PALETTE_MAX);
  const commandOffset = command === null ? 0 : 1;
  const optionCount = shown.length + commandOffset;
  const active = Math.max(0, Math.min(Math.max(0, optionCount - 1), index));
  const highlighted = command === null ? shown[Math.max(0, active)] : undefined;
  const highlightedId = highlighted && typeof highlighted.id === 'string' ? highlighted.id : '';
  // The host command resolves "pin current" through the controller, so the
  // palette publishes the row under the keyboard cursor before a shortcut can
  // reach it (↑↓, hover, filtering and the command row all move this target).
  useEffect(function () {
    if (typeof controller.setPaletteTarget === 'function') controller.setPaletteTarget(open ? highlightedId : '');
  }, [open, highlightedId, controller]);
  // Opening starts a fresh search every time; closing throws it away.
  useEffect(function () {
    if (!open) {
      setQuery('');
      setIndex(0);
      setDragId('');
      setOverId('');
      return undefined;
    }
    const timer = setTimeout(function () {
      const node = inputRef.current;
      if (node !== null && node !== undefined && typeof node.focus === 'function') node.focus();
    }, 0);
    // Esc works even when the focus moved off the field (a row was clicked, the
    // footer got focus): the palette is the surface on screen, so it owns the key.
    const onKey = function (event) {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (typeof controller.closePalette === 'function') controller.closePalette();
    };
    window.addEventListener('keydown', onKey);
    return function () {
      clearTimeout(timer);
      window.removeEventListener('keydown', onKey);
    };
  }, [open, controller]);
  // Keep the highlighted row in view while the list is walked from the keyboard.
  useEffect(function () {
    if (!open || rowsRef.current === null) return;
    const node = rowsRef.current.querySelector('[data-active="true"]');
    if (node !== null && typeof node.scrollIntoView === 'function') node.scrollIntoView({ block: 'nearest' });
  }, [open, active, query]);
  if (!open) return null;
  const pick = function (id) {
    if (typeof controller.pickPaletteSession === 'function') { controller.pickPaletteSession(id); return; }
    if (paneId !== '') {
      controller.closePalette();
      controller.setPaneSession(paneId, id);
      return;
    }
    controller.closePalette();
    controller.openSession(id);
  };
  const createSession = function () {
    if (command === null || command.prompt === '' || commandBusy) return;
    if (commandTarget === null) return;
    if (typeof controller.createPaletteSession === 'function') {
      void controller.createPaletteSession(command.scope, command.prompt);
    }
  };
  const move = function (delta) {
    const count = optionCount;
    if (count === 0) return;
    setIndex((active + delta + count) % count);
  };
  const complete = function (suggestion) {
    setQuery(suggestion.complete);
    setIndex(0);
  };
  /** The pin shortcut toggles the highlighted row without closing the field. */
  const togglePin = function (entry) {
    if (entry === undefined || entry === null) return;
    if (entry.origin === 'subagent') return;
    if (typeof controller.togglePin === 'function') controller.togglePin(entry.id);
  };
  const pinShortcut = shortcutLabel(state, 'sessionRadar.pinCurrent');
  const onKey = function (event) {
    if (event.defaultPrevented || event.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      // The dock also closes on Esc; the palette is the surface on screen.
      event.stopPropagation();
      controller.closePalette();
      return;
    }
    // Tab takes the first suggestion: type `@ds`, Tab, and the workspace scope
    // is closed off ready for a title. `@` alone offers the active filter first.
    if (event.key === 'Tab' && suggestions.length > 0) {
      event.preventDefault();
      complete(suggestions[0]);
      return;
    }
    if (shortcutMatchesEvent(state, 'sessionRadar.pinCurrent', event)) {
      event.preventDefault();
      const entry = shown[active - commandOffset];
      if (entry !== undefined) togglePin(entry);
      return;
    }
    if (event.key === 'ArrowDown') { event.preventDefault(); move(1); return; }
    if (event.key === 'ArrowUp') { event.preventDefault(); move(-1); return; }
    if (event.key === 'Enter') {
      event.preventDefault();
      if (command !== null && active === 0) { createSession(); return; }
      const entry = shown[active - commandOffset];
      if (entry !== undefined) pick(entry.id);
    }
  };
  const emptyText = command !== null
    ? commandTarget === null ? '没有匹配「@' + command.scope + '」的工作区。'
      : command.prompt === '' ? '在「' + commandTarget.name + '」新建会话：在 New 后输入第一句提示词，按 Enter 创建。'
        : '按 Enter 在「' + commandTarget.name + '」创建会话并发送第一句提示词。'
    : activeFilter !== null
      ? (parts.typed !== ''
        ? '没有匹配「' + parts.typed + '」的' + activeFilter.label + '。'
        : '没有' + activeFilter.label + '。')
    : parts.completing && parts.scope !== ''
    ? '没有匹配「@' + parts.scope + '」的工作区。'
    : parts.scope !== ''
      ? '工作区「' + parts.scope + '」里没有匹配的会话。'
      : query.trim() === ''
        ? '没有未归档的会话。'
        : '没有匹配「' + query.trim() + '」的会话。';
  return h('div', { className: 'dsr-palette', role: 'presentation' }, [
    h('div', { className: 'dsr-palette__veil', key: 'veil', 'aria-hidden': 'true', onClick: function () { controller.closePalette(); } }),
    h('div', { className: 'dsr-palette__panel', role: 'dialog', 'aria-modal': 'true', 'aria-label': '搜索会话' }, [
      h('label', { className: 'dsr-palette__field', key: 'field' }, [
        h(Icon, { name: 'search', size: 13, key: 'icon' }),
        h('input', {
          ref: inputRef, key: 'input', type: 'text', value: query, autoComplete: 'off', spellCheck: false,
          placeholder: paneId !== ''
            ? '搜索并替换第 ' + (paneIndex + 1) + ' 格 · @Act 活跃 · @Pin 固定'
            : '搜索会话 · @Act 活跃 · @Pin 固定 · @工作区 限定',
          'aria-label': paneId !== '' ? '搜索会话并替换当前聚焦的分屏窗格，@Act 只看活跃，@Pin 只看固定' : '搜索未归档的会话，@Act 只看活跃，@Pin 只看固定，@ 开头按工作区筛选',
          onChange: function (event) { setQuery(event.target.value); setIndex(0); },
          onKeyDown: onKey,
        }),
        h('kbd', { className: 'dsr-palette__hint', key: 'esc' }, 'Esc'),
      ]),
      paneId !== '' ? h('div', { className: 'dsr-palette__target', key: 'target', role: 'status' }, [
        h(Icon, { name: 'split', size: 11, key: 'i' }),
        h('span', { key: 't' }, '替换第 ' + (paneIndex + 1) + ' 格 · ' + wsTitle(paneEntry, paneId)),
      ]) : null,
      suggestions.length > 0 ? h('div', { className: 'dsr-palette__scopes', key: 'scopes', role: 'group', 'aria-label': '筛选与工作区' }, [
        h('span', { className: 'dsr-palette__scopeslabel', key: 'label' }, '筛选'),
        suggestions.map(function (item) {
          return h('button', {
            type: 'button', key: 'scope-' + item.key, className: 'dsr-palette__scope',
            'data-scope-kind': item.kind, 'data-scope-key': item.key,
            title: item.title,
            // Keep the caret in the field: the click is a completion, not a move.
            onMouseDown: function (event) { event.preventDefault(); },
            onClick: function () { complete(item); },
          }, [
            h('span', { className: 'dsr-palette__scopename', key: 'n' }, item.name),
            h('span', { className: 'dsr-palette__scopecount', key: 'c' }, item.detail),
          ]);
        }),
      ]) : null,
      h('div', { className: 'dsr-palette__list', key: 'list', ref: rowsRef, role: 'listbox', 'aria-label': command !== null ? '新建会话' : '匹配的会话' }, [
        command !== null ? (function () {
          const selected = active === 0;
          const ready = commandTarget !== null && command.prompt !== '' && !commandBusy;
          const workspaceName = commandTarget === null ? command.scope : commandTarget.name;
          return h('button', {
            type: 'button', key: 'command-new', role: 'option',
            className: cx('dsr-palette__row', 'dsr-palette__new', selected && 'is-active', commandBusy && 'is-busy', !ready && 'is-disabled'),
            'aria-selected': selected ? 'true' : 'false',
            'aria-disabled': ready ? undefined : 'true',
            'data-active': selected ? 'true' : 'false',
            'data-command': 'new',
            'data-workspace': commandTarget === null ? '' : commandTarget.id,
            title: commandTarget === null ? '找不到工作区「' + command.scope + '」'
              : commandBusy ? '正在创建会话并发送第一句提示词…'
                : ready ? '按 Enter 在「' + workspaceName + '」新建会话，并把输入作为第一句提示词发送'
                  : '在「' + workspaceName + '」新建会话：先输入第一句提示词',
            onPointerEnter: function () { setIndex(0); },
            onClick: createSession,
          }, [
            h('span', { className: cx('dsr-palette__mark', 'dsr-palette__newmark'), key: 'mark', 'data-tone': 'new' }, h(Icon, { name: commandBusy ? 'refresh' : 'plus', size: 12 })),
            h('span', { className: 'dsr-palette__body', key: 'body' }, [
              h('span', { className: 'dsr-palette__title', key: 'title' }, [
                h('span', { key: 't' }, commandTarget === null ? '找不到工作区「' + command.scope + '」' : '在 ' + workspaceName + ' 新建会话'),
              ]),
              h('span', { className: 'dsr-palette__meta', key: 'meta' }, commandBusy
                ? '正在创建工作区会话并发送提示词…'
                : commandError !== '' ? commandError
                  : command.prompt === '' ? '在 New 后输入第一句提示词'
                    : '第一句：' + command.prompt),
            ]),
            h('span', { className: 'dsr-palette__enter', key: 'enter', 'aria-hidden': 'true' }, commandBusy ? '…' : ready && selected ? '↵' : ''),
          ]);
        })() : null,
        shown.length === 0 && (command === null || commandTarget === null || command.prompt === '')
          ? h('p', { className: 'dsr-palette__empty', key: 'empty' }, emptyText)
          : shown.map(function (entry, position) {
            const optionIndex = position + commandOffset;
            const selected = optionIndex === active;
            const hot = wsTabActive(entry);
            const pinned = entry.pinned === true;
            const dragging = dragId === entry.id;
            const over = overId === entry.id && dragId !== '' && dragId !== entry.id;
            // When the words only hit the session's current action or state, show
            // that instead of the workspace — otherwise the row gives no clue why
            // it matched at all.
            const actionHit = paletteWhyHit(entry, parts.typed);
            const meta = actionHit
              ? [wsStatus(entry), wsAction(entry)]
              : [wsWorkspace(entry), wsStatus(entry), wsAgo(entry.updatedAt, now)];
            return h('button', {
              type: 'button', key: 'row-' + entry.id, role: 'option',
              className: cx('dsr-palette__row', selected && 'is-active', hot && 'is-live', pinned && 'is-pinned', dragging && 'is-dragging', over && 'is-over'),
              'aria-selected': selected ? 'true' : 'false',
              'aria-grabbed': pinned ? (dragging ? 'true' : 'false') : undefined,
              draggable: pinned,
              'data-active': selected ? 'true' : 'false',
              'data-session': entry.id,
              'data-active-session': hot ? 'true' : 'false',
              'data-pinned': pinned ? 'true' : 'false',
              'data-ring': wsRing(entry),
              title: wsTitle(entry, entry.id) + ' · ' + wsStatus(entry) + (hot ? ' · 活跃会话' : '') + (pinned ? ' · 拖动调整固定顺序' : ''),
              onDragStart: function (event) {
                if (!pinned) return;
                setDragId(entry.id);
                try {
                  event.dataTransfer.effectAllowed = 'move';
                  event.dataTransfer.setData('text/plain', 'dsr-session:' + entry.id);
                } catch (error) { /* older webview */ }
              },
              onDragEnd: function () {
                setDragId('');
                setOverId('');
                // Dragging a button may move focus off the field; hand it back so
                // the next arrow / Alt+P keystroke still reaches the palette.
                const node = inputRef.current;
                if (node !== null && node !== undefined && typeof node.focus === 'function') {
                  setTimeout(function () { node.focus(); }, 0);
                }
              },
              onDragOver: function (event) {
                // Only pinned rows are reorderable; an unpinned row is not a slot.
                if (!pinned || dragId === '' || dragId === entry.id) return;
                event.preventDefault();
                try { event.dataTransfer.dropEffect = 'move'; } catch (error) { /* no-op */ }
                if (overId !== entry.id) setOverId(entry.id);
              },
              onDragLeave: function () { if (overId === entry.id) setOverId(''); },
              onDrop: function (event) {
                if (!pinned) return;
                event.preventDefault();
                if (dragId !== '' && dragId !== entry.id && typeof controller.reorderPinOnto === 'function') {
                  controller.reorderPinOnto(dragId, entry.id);
                }
                setDragId('');
                setOverId('');
                const node = inputRef.current;
                if (node !== null && node !== undefined && typeof node.focus === 'function') {
                  setTimeout(function () { node.focus(); }, 0);
                }
              },
              onPointerEnter: function () { setIndex(optionIndex); },
              onClick: function () { pick(entry.id); },
            }, [
              pinned ? h('span', { className: 'dsr-palette__grip', key: 'grip', title: '拖动调整固定顺序', 'aria-hidden': 'true' }, h(Icon, { name: 'menu', size: 9 })) : null,
              h('span', { className: 'dsr-palette__mark', key: 'mark', 'data-tone': wsTone(entry) }, wsMark(entry, entry.id)),
              h('span', { className: 'dsr-palette__body', key: 'body' }, [
                h('span', { className: 'dsr-palette__title', key: 'title' }, [
                  h('span', { key: 't' }, wsTitle(entry, entry.id)),
                  hot ? h('span', { className: 'dsr-palette__livedot', key: 'live', title: '活跃会话', 'aria-label': '活跃会话' }) : null,
                  entry.pinned === true ? h('span', { className: 'dsr-palette__tag', key: 'pin', title: '已置顶' }, h(Icon, { name: 'pin-filled', size: 8 })) : null,
                  entry.id === state.currentId ? h('span', { className: 'dsr-palette__tag is-current', key: 'cur' }, '当前') : null,
                ]),
                h('span', { className: 'dsr-palette__meta', key: 'meta' }, meta.filter(Boolean).join(' · ')),
              ]),
              h('span', { className: 'dsr-palette__enter', key: 'enter', 'aria-hidden': 'true' }, selected ? (paneId !== '' ? '替换' : '↵') : ''),
            ]);
          }),
      ]),
      h('footer', { className: 'dsr-palette__foot', key: 'foot' }, [
        h('span', { className: 'dsr-palette__footleft', key: 'left' }, command !== null ? [
          h('span', { className: 'dsr-palette__footscope', key: 'scope', title: '目标工作区' }, '@' + command.scope),
          h('span', { key: 'count' }, commandBusy ? '正在新建会话…' : commandTarget === null ? '找不到工作区' : command.prompt === '' ? '等待输入第一句提示词' : 'Enter 新建并发送第一句'),
        ] : [
          activeFilter !== null
            ? h('span', { className: 'dsr-palette__footscope', key: 'scope', 'data-filter': activeFilter.key, title: activeFilter.hint + '（@' + activeFilter.word + '）' }, '@' + activeFilter.word + ' · ' + activeFilter.label)
            : parts.scope !== ''
              ? h('span', { className: 'dsr-palette__footscope', key: 'scope', title: parts.quoted ? '只在同名工作区里搜（按字面限定）' : '只在这个工作区里搜' }, parts.quoted ? '@"' + parts.scope + '"' : '@' + parts.scope)
              : null,
          h('span', { key: 'count' }, rows.length === 0
            ? '0 个匹配'
            : rows.length > shown.length ? rows.length + ' 个匹配 · 显示前 ' + shown.length + ' 个' : rows.length + ' 个匹配'),
        ]),
        h('span', { className: 'dsr-palette__keys', key: 'keys' }, command !== null ? [
          h('kbd', { key: 'a' }, '↑↓'), ' 选择 · ', h('kbd', { key: 'b' }, 'Enter'), ' 新建 · ', h('kbd', { key: 'c' }, 'Esc'), ' 关闭',
        ] : [
          suggestions.length > 0 ? h(Fragment, { key: 'tab' }, [h('kbd', { key: 'tabk' }, 'Tab'), ' 补全 · ']) : null,
          h('kbd', { key: 'a' }, '↑↓'), ' 选择 · ', h('kbd', { key: 'b' }, 'Enter'), paneId !== '' ? ' 替换窗格 · ' : ' 打开 · ',
          pinShortcut !== '' ? h(Fragment, { key: 'pink' }, [
            h('kbd', { key: 'k' }, pinShortcut), ' ' + (highlighted !== undefined && highlighted.pinned === true ? '取消固定' : '固定') + ' · ',
          ]) : null,
          h('kbd', { key: 'c' }, 'Esc'), ' 关闭',
        ]),
      ]),
    ]),
  ]);
}

/* ---- settings ------------------------------------------------------------- */

/** One settings row: icon, title, optional hint, control on the right. */
function WsSettingRow(props) {
  return h('div', { className: 'dsr-ws-settingrow' }, [
    h('span', { className: 'dsr-ws-settingrow__icon', key: 'i' }, h(Icon, { name: props.icon, size: 13 })),
    h('div', { className: 'dsr-ws-settingrow__copy', key: 'c' }, [
      h('strong', { key: 't' }, props.title),
      props.sub ? h('span', { key: 's' }, props.sub) : null,
    ]),
    h('div', { className: 'dsr-ws-settingrow__ctl', key: 'x' }, props.children),
  ]);
}

/** Session chrome: the tab strip, the dock and the split board. */
function SplitSettings(props) {
  const controller = props.controller;
  const prefs = props.prefs || {};
  const split = (props.state || {}).split || {};
  const panes = Array.isArray(split.ids) ? split.ids.length : 0;
  return h('div', { className: 'dsr-ws-settings' }, [
    h('span', { className: 'dsr-ws-group__title', key: 't' }, [h(Icon, { name: 'dock', size: 12, key: 'i' }), h('span', { key: 'x' }, '会话窗口')]),
    h(WsSettingRow, {
      key: 'tabbar', icon: 'split', title: '顶部标签栏', sub: '一栏切换置顶 / 活跃会话，子代理不上栏',
      children: h(WsSwitch, { checked: prefs.tabBar !== false, onChange: function (on) { controller.setPref('tabBar', on); } }),
    }),
    h(WsSettingRow, {
      key: 'dock', icon: 'dock', title: '右侧会话坞', sub: '固定 / 分屏 / 归档',
      children: h(WsSwitch, { checked: prefs.dockOpen === true, onChange: function (on) { controller.setDockOpen(on); } }),
    }),
    h(WsSettingRow, {
      key: 'width', icon: 'expand', title: '会话坞宽度', sub: (Number(prefs.dockWidth) || 352) + ' px',
      children: h('input', {
        type: 'range', min: 300, max: 520, step: 4, value: Number(prefs.dockWidth) || 352,
        className: 'dsr-ws-range', 'aria-label': '会话坞宽度',
        onChange: function (event) { controller.setDockWidth(Number(event.target.value)); },
      }),
    }),
    h(WsSettingRow, {
      key: 'defaultPanes', icon: 'split', title: '默认窗格数', sub: '新开分屏时默认只分 3 个，最多 3 个原生会话',
      children: h(WsSegmented, {
        label: '默认窗格数', value: Number(prefs.defaultSplitPanes) || 3,
        options: [{ value: 1, label: '1', title: '单个会话' }, { value: 2, label: '2', title: '两个会话' }, { value: 3, label: '3', title: '三个会话' }],
        onChange: function (value) { controller.setPref('defaultSplitPanes', value); },
      }),
    }),
    h(WsSettingRow, {
      key: 'defaultPreset', icon: 'wide', title: '默认布局', sub: '下次新建分屏时使用，可先选内置或已保存的布局',
      children: h('select', {
        className: 'dsr-ws-select', 'aria-label': '默认布局',
        value: typeof prefs.defaultSplitPreset === 'string' && prefs.defaultSplitPreset !== '' ? prefs.defaultSplitPreset : 'builtin-three',
        onChange: function (event) { controller.setPref('defaultSplitPreset', event.target.value); },
      }, (Array.isArray(split.presets) && split.presets.length > 0 ? split.presets : SPLIT_PRESET_BUILTIN).map(function (preset) {
        return h('option', { key: preset.id, value: preset.id }, preset.name);
      })),
    }),
    h(WsSettingRow, {
      key: 'cols', icon: 'columns', title: '分屏列数', sub: '当前分屏的列数；默认布局会在新开分屏时重新套用',
      children: h(WsSegmented, {
        label: '分屏列数', value: Number(prefs.splitColumns) || 0,
        options: [{ value: 0, label: '自动' }, { value: 1, label: '1' }, { value: 2, label: '2' }, { value: 3, label: '3' }],
        onChange: function (value) { controller.setSplitColumns(value); },
      }),
    }),
    h(WsSettingRow, {
      key: 'rail', icon: 'pin-filled', title: '固定当前会话按钮', sub: '右下角的小按钮，点一下固定 / 取消固定当前会话',
      children: h(WsSwitch, {
        checked: prefs.pinnedFab !== false,
        onChange: function (on) { controller.setPref('pinnedFab', on); },
      }),
    }),
    h(WsSettingRow, {
      key: 'layout', icon: 'expand', title: '自定义布局', sub: '拖动分隔条调整比例；会话坞「分屏」页签里的宽 / 高让一格占两格；会话栏始终保持展开',
      children: h('button', {
        type: 'button', className: 'dsr-ws-ghost', title: '恢复等宽布局',
        onClick: function () { controller.resetSplitLayout(); },
      }, [h(Icon, { name: 'compress', size: 10, key: 'i' }), h('span', { key: 't' }, '等宽')]),
    }),
    h(WsSettingRow, {
      key: 'open', icon: 'split', title: '分屏', sub: split.open ? panes + ' 个窗格在监控' : '未打开',
      children: h('button', {
        type: 'button', className: 'dsr-ws-primary', title: '打开分屏监控',
        onClick: function () { controller.showSplit(); },
      }, [h(Icon, { name: 'arrow-right', size: 10, key: 'i' })]),
    }),
    h('div', { className: 'dsr-ws-keys', key: 'keys' }, (function () {
      const state = props.state || {};
      const groups = [
        { key: 'palette', label: '搜索会话', ids: ['sessionRadar.palette'] },
        { key: 'toggle', label: '会话管理器', ids: ['sessionRadar.toggle'] },
        { key: 'split', label: '分屏', ids: ['sessionRadar.split'] },
        { key: 'tree', label: '会话树', ids: ['sessionRadar.treePopup'] },
        { key: 'pin', label: '固定 / 取消固定', ids: ['sessionRadar.pinCurrent'] },
        { key: 'cycle', label: '切换固定会话', ids: ['sessionRadar.pinnedPrev', 'sessionRadar.pinnedNext'] },
        { key: 'tabMode', label: '置顶 / 活跃', ids: ['sessionRadar.tabMode'] },
        { key: 'panes', label: '聚焦窗格', ids: ['sessionRadar.pane1', 'sessionRadar.pane2', 'sessionRadar.pane3'] },
      ];
      const out = [];
      for (const group of groups) {
        const labels = group.ids.map(function (id) { return shortcutLabel(state, id); }).filter(Boolean);
        if (labels.length === 0) continue;
        out.push(h('span', { className: 'dsr-ws-keys__group', key: group.key }, [
          h('kbd', { key: 'k' }, labels.join(' / ')),
          h('span', { key: 't' }, group.label),
        ]));
      }
      out.push(h('p', { className: 'dsr-ws-hint', key: 'hint' }, '快捷键可在 DSH 的快捷键设置里自定义；这里显示当前生效的键位。'));
      return out;
    })()),
  ]);
}

/** Archive: the policy, then everything currently archived. */
function ArchiveSettings(props) {
  const controller = props.controller;
  const state = props.state || {};
  const archived = Array.isArray(state.archivedEntries) ? state.archivedEntries : [];
  const now = useWsNow(true, false);
  return h('div', { className: 'dsr-ws-settings' }, [
    h(WsArchivePolicy, { key: 'policy', controller: controller, state: state }),
    h('div', { className: 'dsr-ws-group__title', key: 't' }, [
      h(Icon, { name: 'archive', size: 12, key: 'i' }),
      h('span', { key: 'x' }, '已归档'),
      h('span', { className: 'dsr-ws-group__count', key: 'n' }, String(archived.length)),
    ]),
    archived.length === 0
      ? h('p', { className: 'dsr-ws-hint', key: 'empty' }, '归档里还没有会话。')
      : h('div', { className: 'dsr-ws-archivelist', key: 'list' }, archived.map(function (entry) {
        return h(WsArchiveRow, { key: entry.id, entry: entry, state: state, controller: controller, now: now });
      })),
  ]);
}

/* ---- per-round diff ------------------------------------------------------ */

const WS_CHANGE_KIND = { write: '写入', edit: '编辑', patch: '补丁', add: '新增', delete: '删除', observed: '文件' };

/** Turn a host line comparison into the tree's two-gutter rows. */
function wsRemoteLines(hunks) {
  const out = [];
  let previousNew = 0;
  for (const hunk of Array.isArray(hunks) ? hunks : []) {
    const newStart = Math.max(1, Number(hunk.newStart) || 1);
    const oldStart = Math.max(1, Number(hunk.oldStart) || 1);
    if (out.length > 0 && newStart > previousNew + 1) out.push({ type: '…', text: '', oldLine: 0, newLine: 0 });
    let oldLine = oldStart - 1;
    let newLine = newStart - 1;
    for (const raw of Array.isArray(hunk.lines) ? hunk.lines : []) {
      const sign = raw.charAt(0) === '+' || raw.charAt(0) === '-' ? raw.charAt(0) : ' ';
      const body = raw.slice(1);
      if (sign === '+') {
        newLine += 1;
        out.push({ type: '+', text: body, oldLine: 0, newLine });
      } else if (sign === '-') {
        oldLine += 1;
        out.push({ type: '-', text: body, oldLine, newLine: 0 });
      } else {
        oldLine += 1;
        newLine += 1;
        out.push({ type: ' ', text: body, oldLine, newLine });
      }
    }
    previousNew = newLine;
  }
  return out;
}

function WsDiffFile(props) {
  const change = props.change;
  const [open, setOpen] = useState(false);
  const [remote, setRemote] = useState({ status: 'idle', key: '', diff: null, error: '' });
  const localDiff = change && change.diff ? change.diff : null;
  const localLines = localDiff && Array.isArray(localDiff.lines) ? localDiff.lines : [];
  const remoteSeq = Number(change && change.workspaceSeq) || 0;
  const remoteIndex = Number.isInteger(change && change.index) ? change.index : -1;
  const canRemote = remoteSeq > 0 && remoteIndex >= 0
    && typeof props.sessionId === 'string' && props.sessionId !== ''
    && props.controller !== undefined && props.controller !== null
    && typeof props.controller.readWorkspaceDiff === 'function';
  const key = remoteSeq + ':' + remoteIndex;
  useEffect(function () {
    if (!open || !canRemote || localLines.length > 0) return undefined;
    let alive = true;
    setRemote(function (previous) {
      return previous.status === 'ready' && previous.key === key
        ? previous
        : { status: 'loading', key: key, diff: null, error: '' };
    });
    Promise.resolve(props.controller.readWorkspaceDiff(props.sessionId, remoteSeq, remoteIndex)).then(function (diff) {
      if (!alive) return;
      if (diff === null || diff === undefined) setRemote({ status: 'error', key: key, diff: null, error: '宿主的行级比较已不可用（会话可能已释放）。' });
      else setRemote({ status: 'ready', key: key, diff: diff, error: '' });
    }, function () {
      if (alive) setRemote({ status: 'error', key: key, diff: null, error: '读取行级比较失败。' });
    });
    return function () { alive = false; };
  }, [open, canRemote, key, props.sessionId, props.controller, localLines.length]);
  const remoteDiff = remote.status === 'ready' && remote.key === key ? remote.diff : null;
  const lines = localLines.length > 0 ? localLines : remoteDiff !== null && remoteDiff.kind === 'text' ? wsRemoteLines(remoteDiff.hunks) : [];
  const added = Math.max(0, Number(change && change.added) || 0);
  const removed = Math.max(0, Number(change && change.removed) || 0);
  const kind = WS_CHANGE_KIND[change && change.kind] || (change && change.kind) || '改动';
  const emptyText = remote.status === 'loading' && open
    ? '正在向宿主读取真实差异…'
    : remote.status === 'error' && open
      ? remote.error
      : remoteDiff !== null && remoteDiff.kind === 'binary'
        ? '二进制文件，不展示行级差异。'
        : remoteDiff !== null && remoteDiff.kind === 'oversized'
          ? '文件过大，宿主没有保留行级比较。'
          : change && change.reason
            ? change.reason
            : '这一处没有保留可展示的行级差异。';
  return h('div', { className: 'dsr-diff__file' }, [
    h('button', {
      type: 'button', className: 'dsr-diff__filehead', key: 'head',
      'aria-expanded': open ? 'true' : 'false',
      title: (change && change.path ? change.path : '') + ' · 点开看行级差异',
      onClick: function () { setOpen(!open); },
    }, [
      h(Icon, { name: open ? 'chevron-down' : 'chevron-right', size: 9, key: 'chev' }),
      h('span', { className: 'dsr-diff__filepath', key: 'path' }, wsShortPath(change && (change.display || change.path))),
      h('span', { className: 'dsr-diff__kind', key: 'kind' }, kind),
      h('span', { className: 'dsr-diff__filemeta', key: 'meta' }, [added > 0 ? '+' + added : '', removed > 0 ? '−' + removed : ''].filter(Boolean).join(' ') || '无行数'),
    ]),
    open ? h('div', { className: 'dsr-diff__code', key: 'code' }, lines.length === 0
      ? h('p', { className: 'dsr-diff__empty' }, emptyText)
      : lines.slice(0, 400).map(function (line, index) {
        const type = line.type === '+' ? 'add' : line.type === '-' ? 'del' : line.type === '…' ? 'gap' : 'same';
        return h('div', { className: cx('dsr-diff__line', 'is-' + type), key: 'l' + index }, [
          h('span', { className: 'dsr-diff__ln', key: 'o' }, line.oldLine ? String(line.oldLine) : ''),
          h('span', { className: 'dsr-diff__ln', key: 'n' }, line.newLine ? String(line.newLine) : ''),
          h('span', { className: 'dsr-diff__sign', key: 's' }, line.type === '…' ? '⋯' : line.type),
          h('span', { className: 'dsr-diff__text', key: 't' }, line.text),
        ]);
      })) : null,
    open && lines.length > 400 ? h('p', { className: 'dsr-diff__note', key: 'trunc' }, '差异太长，只展示前 400 行。') : null,
    open && localDiff && localDiff.truncated === true ? h('p', { className: 'dsr-diff__note', key: 'trunc2' }, '改动文本超过保存上限，回退时可能无法完整反解。') : null,
  ]);
}

const DIFF_FILE_PAGE = 6;

function WsDiffFiles(props) {
  const changes = Array.isArray(props.changes) ? props.changes : [];
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(DIFF_FILE_PAGE);
  const [collapsed, setCollapsed] = useState(false);
  const [foldVersion, setFoldVersion] = useState(0);
  const listRef = useRef(null);
  const foldRef = useRef(null);
  const focusAfterPage = useRef(null);
  React.useLayoutEffect(function () {
    const target = focusAfterPage.current;
    if (target === null) return;
    focusAfterPage.current = null;
    if (target === 'toolbar') foldRef.current?.focus();
    else listRef.current?.querySelectorAll('.dsr-diff__filehead')[target]?.focus();
  }, [limit]);
  const needle = query.trim().toLocaleLowerCase();
  // Search metadata only: do not fetch every file's line diff just to filter.
  const matches = useMemo(function () {
    return changes.map((change, index) => ({ change, index })).filter(({ change }) => {
      return !needle || String((change.path || '') + ' ' + (change.display || '')).toLocaleLowerCase().includes(needle);
    });
  }, [changes, needle]);
  const updateQuery = function (value) {
    setQuery(value);
    setLimit(DIFF_FILE_PAGE);
    setCollapsed(false);
  };
  const fold = function () {
    setCollapsed(true);
    setLimit(DIFF_FILE_PAGE);
    setFoldVersion(value => value + 1);
  };
  if (changes.length === 0) return null;
  const many = changes.length > DIFF_FILE_PAGE;
  const shown = matches.slice(0, limit);
  return h('div', { className: 'dsr-diff__files', ref: listRef }, [
    h('div', { className: 'dsr-diff__toolbar', key: 'tools' }, [
      many ? h('label', { className: 'dsr-diff__search', key: 'search' }, [
        h(Icon, { name: 'search', size: 12, key: 'icon' }),
        h('input', {
          type: 'search', value: query, key: 'input', placeholder: '搜索文件名或路径',
          'aria-label': '搜索本轮 diff 文件名或路径',
          onChange: event => updateQuery(event.target.value),
        }),
      ]) : null,
      h('span', { className: 'dsr-diff__resultcount', key: 'count', role: 'status' }, needle
        ? matches.length + ' / ' + changes.length + ' 处改动'
        : changes.length + ' 处改动'),
      h('button', {
        type: 'button', className: 'dsr-diff__fold', key: 'fold', ref: foldRef, 'aria-expanded': !collapsed,
        onClick: function () { if (collapsed) setCollapsed(false); else fold(); },
      }, collapsed ? '展开列表' : '收起列表'),
    ]),
    collapsed ? null : h(Fragment, { key: 'list' }, [
      shown.length === 0 ? h('p', { className: 'dsr-diff__empty', key: 'empty' }, '没有匹配的文件，试试其他文件名或路径。') : null,
      shown.map(function ({ change, index }) {
        return h(WsDiffFile, { key: foldVersion + ':' + (change.callId || 'c') + ':' + index, change: change, sessionId: props.sessionId, controller: props.controller });
      }),
      matches.length > limit ? h('button', {
        type: 'button', className: 'dsr-diff__loadmore', key: 'more',
        onClick: function () { focusAfterPage.current = limit; setLimit(value => value + DIFF_FILE_PAGE); },
      }, '再显示 ' + Math.min(DIFF_FILE_PAGE, matches.length - limit) + ' 处 · 还有 ' + (matches.length - limit) + ' 处') : null,
      limit > DIFF_FILE_PAGE ? h('button', {
        type: 'button', className: 'dsr-diff__fold', key: 'less',
        onClick: function () { focusAfterPage.current = 'toolbar'; setLimit(DIFF_FILE_PAGE); setFoldVersion(value => value + 1); },
      }, '收起更多改动') : null,
    ]),
  ]);
}

function WsRoundDiff(props) {
  const turn = props.turn;
  const changes = Array.isArray(turn && turn.changes) ? turn.changes : [];
  if (changes.length === 0) return null;
  const totals = wsDiffTotals(changes);
  const shown = changes.slice(0, 3);
  const rest = changes.length - shown.length;
  const open = function () { if (typeof props.onOpen === 'function') props.onOpen(); };
  return h('div', { className: 'dsr-diff' }, [
    h('div', { className: 'dsr-diff__strip', key: 'strip' }, [
      h('button', {
        type: 'button', className: 'dsr-diff__totals', key: 'totals',
        title: '展开这一轮的改动：' + totals.files + ' 个文件，+' + totals.added + ' / −' + totals.removed,
        onClick: open,
      }, [
        h(Icon, { name: 'code', size: 9, key: 'i' }),
        h('span', { className: 'dsr-diff__plus', key: 'p' }, '+' + totals.added),
        h('span', { className: 'dsr-diff__minus', key: 'm' }, '−' + totals.removed),
        h('span', { className: 'dsr-diff__count', key: 'f' }, String(totals.files)),
      ]),
      shown.map(function (change, index) {
        return h('button', {
          type: 'button', className: 'dsr-diff__chip', key: 'chip-' + index,
          title: change.path,
          onClick: open,
        }, [
          h(Icon, { name: 'file', size: 9, key: 'i' }),
          h('span', { className: 'dsr-diff__chipname', key: 'n' }, wsShortPath(change.path)),
          h('span', { className: 'dsr-diff__plus', key: 'p' }, '+' + (Number(change.added) || 0)),
        ]);
      }),
      rest > 0 ? h('button', { type: 'button', className: 'dsr-diff__more', key: 'more', onClick: open }, '+' + rest + ' 个') : null,
    ]),
  ]);
}


/* ---- session relay editor -------------------------------------------------- */

/** One relay: who fires it, who receives it, what it carries, which model runs it. */
/** One relay seed, shaped into the editor's working copy. */
function relayFormFromSeed(seed, currentId) {
  const input = seed || {};
  return {
    id: typeof input.id === 'string' ? input.id : '',
    sourceId: input.sourceId || currentId || '',
    mode: input.mode === 'other' ? 'other' : 'self',
    targetId: input.targetId || '',
    trigger: input.trigger === 'review' ? 'review' : 'done',
    handoff: input.handoff === true,
    prompt: typeof input.prompt === 'string' ? input.prompt : '',
    model: input.model || null,
    once: input.once === true,
    enabled: input.enabled !== false,
  };
}

function RelayDialog(props) {
  const controller = props.controller;
  const state = useRadar(controller);
  const editor = state.ui && state.ui.relayEditor ? state.ui.relayEditor : { open: false, seed: null };
  const open = editor.open === true;
  const seed = editor.seed || {};
  const catalogue = Array.isArray(state.relayCatalog) ? state.relayCatalog : [];
  const live = useMemo(function () { return wsLive(state); }, [state.entries]);
  // The form starts filled from the seed instead of filling in after paint: a
  // dialog that flashes empty and then jumps is worse than no animation at all.
  const seedKey = (typeof seed.id === 'string' ? seed.id : 'new') + '|' + (seed.sourceId || '');
  const base = relayFormFromSeed(seed, state.currentId);
  const [draft, setDraft] = useState(null);
  const [draftKey, setDraftKey] = useState(seedKey);
  const form = draftKey === seedKey && draft !== null ? draft : base;
  const panelRef = useRef(null);
  // A draft belongs to one opening of the dialog. Without this, cancelling an
  // edit left the abandoned text alive in `draft`, and the next open of the same
  // relay showed it as if it had been saved.
  useEffect(function () {
    if (open) return;
    setDraft(null);
    setDraftKey('');
  }, [open]);
  useEffect(function () {
    if (!open) return;
    if (typeof controller.loadRelayCatalog === 'function') controller.loadRelayCatalog();
  }, [open]);
  useEffect(function () {
    if (!open) return undefined;
    const onKey = function (event) {
      if (event.key === 'Escape') { event.preventDefault(); controller.closeRelayEditor(); }
    };
    window.addEventListener('keydown', onKey, true);
    return function () { window.removeEventListener('keydown', onKey, true); };
  }, [open, controller]);
  if (!open || form === null) return null;
  const patch = function (next) {
    const from = draftKey === seedKey && draft !== null ? draft : base;
    setDraft({ ...from, ...next });
    setDraftKey(seedKey);
  };
  const sourceEntry = wsEntry(state, form.sourceId);
  const targetEntry = wsEntry(state, form.targetId);
  const provider = catalogue.find(function (item) { return item.id === (form.model && form.model.provider); }) || null;
  const model = provider === null ? null : provider.models.find(function (item) { return item.id === form.model.model; }) || null;
  const canSave = form.sourceId !== '' && (form.mode !== 'other' || form.targetId !== '') && form.prompt.trim() !== '';
  const save = function () {
    if (!canSave) return;
    controller.upsertRelay({
      id: form.id,
      sourceId: form.sourceId,
      mode: form.mode,
      targetId: form.mode === 'other' ? form.targetId : '',
      trigger: form.trigger,
      handoff: form.handoff,
      prompt: form.prompt,
      model: form.model && form.model.model ? form.model : null,
      once: form.once,
      enabled: form.enabled,
    });
    controller.closeRelayEditor();
  };
  const picker = function (value, onChange, excluded) {
    return h('select', {
      className: 'dsr-relay__select', value: value,
      onChange: function (event) { onChange(event.target.value); },
    }, [
      h('option', { value: '', key: 'none' }, '选择会话…'),
      live.filter(function (entry) { return entry.id !== excluded; }).map(function (entry) {
        return h('option', { value: entry.id, key: entry.id }, wsTitle(entry, entry.id));
      }),
    ]);
  };
  return h('div', { className: 'dsr-relay-overlay', role: 'presentation' }, [
    h('div', { className: 'dsr-relay-overlay__veil', key: 'veil', onClick: function () { controller.closeRelayEditor(); } }),
    h('div', { className: 'dsr-relay', ref: panelRef, role: 'dialog', 'aria-modal': 'true', 'aria-label': '会话接力' }, [
      h('header', { className: 'dsr-relay__head', key: 'head' }, [
        h('span', { className: 'dsr-relay__glyph', key: 'g' }, h(Icon, { name: 'relay', size: 14 })),
        h('div', { className: 'dsr-relay__headcopy', key: 'c' }, [
          h('h2', { className: 'dsr-relay__title', key: 't' }, form.id === '' ? '新建会话接力' : '编辑会话接力'),
          h('p', { className: 'dsr-relay__sub', key: 's' }, '一个会话跑完，自动把下一棒交给这个会话，或者交给另一个会话。'),
        ]),
        h('button', {
          type: 'button', className: 'dsr-ws-icon is-lg', title: '关闭', 'aria-label': '关闭',
          onClick: function () { controller.closeRelayEditor(); },
        }, h(Icon, { name: 'close', size: 12 })),
      ]),
      h('div', { className: 'dsr-relay__body', key: 'body' }, [
        h('div', { className: 'dsr-relay__row', key: 'source' }, [
          h('span', { className: 'dsr-relay__label', key: 'l' }, '触发会话'),
          picker(form.sourceId, function (value) { patch({ sourceId: value }); }),
        ]),
        h('div', { className: 'dsr-relay__row', key: 'trigger' }, [
          h('span', { className: 'dsr-relay__label', key: 'l' }, '什么时候跑'),
          h(WsSegmented, {
            key: 'seg', label: '触发时机', value: form.trigger,
            options: [{ value: 'done', label: '这一轮跑完' }, { value: 'review', label: '我查看之后' }],
            onChange: function (value) { patch({ trigger: value }); },
          }),
        ]),
        h('div', { className: 'dsr-relay__row', key: 'target' }, [
          h('span', { className: 'dsr-relay__label', key: 'l' }, '下一棒交给'),
          h('div', { className: 'dsr-relay__targets', key: 't' }, [
            h(WsSegmented, {
              key: 'seg', label: '接手对象', value: form.mode,
              options: [{ value: 'self', label: '本会话' }, { value: 'other', label: '另一个会话' }],
              onChange: function (value) { patch({ mode: value }); },
            }),
            form.mode === 'other'
              ? picker(form.targetId, function (value) { patch({ targetId: value }); }, form.sourceId)
              : null,
          ]),
        ]),
        h('label', { className: 'dsr-relay__check', key: 'handoff' }, [
          h('input', {
            type: 'checkbox', checked: form.handoff,
            onChange: function (event) { patch({ handoff: event.target.checked }); },
          }),
          h('span', { className: 'dsr-relay__checkcopy', key: 'c' }, [
            h('strong', { key: 't' }, '让上一轮模型代写提示词'),
            h('span', { key: 's' }, '两个会话干同一件活时打开：先把下面的规范交给当前会话，它写出的接手提示词会被转发过去。')
          ]),
        ]),
        h('label', { className: 'dsr-relay__field', key: 'prompt' }, [
          h('span', { className: 'dsr-relay__label', key: 'l' }, form.handoff ? '交接规范（写给代写的模型）' : '发给接手会话的提示词'),
          h('textarea', {
            className: 'dsr-relay__textarea', rows: form.handoff ? 5 : 6, value: form.prompt,
            placeholder: form.handoff
              ? '例：写清楚目标、已完成、还没做完的部分和验收方式；接手者要能直接继续，不要再问一遍背景。'
              : '例：上一轮在 {title} 里跑完了第 {turn} 轮。接着把它做完，先跑测试再报告。',
            onChange: function (event) { patch({ prompt: event.target.value }); },
          }),
          h('span', { className: 'dsr-relay__hint', key: 'h' }, '可用占位符：{title} {turn} {summary} {workspace}'),
        ]),
        h('div', { className: 'dsr-relay__row', key: 'model' }, [
          h('span', { className: 'dsr-relay__label', key: 'l' }, '下一棒用哪个模型'),
          h('div', { className: 'dsr-relay__models', key: 'm' }, [
            h('select', {
              className: 'dsr-relay__select', 'aria-label': '模型服务商',
              value: form.model && form.model.provider ? form.model.provider : '',
              onChange: function (event) {
                const next = catalogue.find(function (item) { return item.id === event.target.value; });
                patch({ model: next ? { provider: next.id, model: next.models[0].id, reasoningEffort: next.models[0].defaultEffort || '' } : null });
              },
            }, [
              h('option', { value: '', key: 'none' }, '保持原样'),
              catalogue.map(function (item) { return h('option', { value: item.id, key: item.id }, item.name); }),
            ]),
            provider !== null ? h('select', {
              className: 'dsr-relay__select', 'aria-label': '模型',
              value: form.model.model,
              onChange: function (event) {
                const picked = provider.models.find(function (item) { return item.id === event.target.value; });
                patch({ model: { ...form.model, model: event.target.value, reasoningEffort: (picked && picked.defaultEffort) || '' } });
              },
            }, provider.models.map(function (item) { return h('option', { value: item.id, key: item.id }, item.name); })) : null,
            model !== null && model.efforts.length > 0 ? h('select', {
              className: 'dsr-relay__select', 'aria-label': '思考强度',
              value: (form.model.reasoningEffort || '') ,
              onChange: function (event) { patch({ model: { ...form.model, reasoningEffort: event.target.value } }); },
            }, [
              h('option', { value: '', key: 'none' }, '默认强度'),
              model.efforts.map(function (effort) { return h('option', { value: effort, key: effort }, effort); }),
            ]) : null,
          ]),
        ]),
        h('div', { className: 'dsr-relay__row', key: 'flags' }, [
          h(WsSwitch, {
            key: 'once', checked: form.once, label: '只跑一次',
            onChange: function (value) { patch({ once: value }); },
          }),
          h(WsSwitch, {
            key: 'on', checked: form.enabled, label: '启用',
            onChange: function (value) { patch({ enabled: value }); },
          }),
        ]),
        sourceEntry !== null || targetEntry !== null ? h('p', { className: 'dsr-relay__preview', key: 'preview' }, [
          h('span', { key: 'a' }, wsTitle(sourceEntry, form.sourceId)),
          h(Icon, { name: 'arrow-right', size: 10, key: 'i' }),
          h('span', { key: 'b' }, form.mode === 'other' ? wsTitle(targetEntry, form.targetId) : wsTitle(sourceEntry, form.sourceId)),
        ]) : null,
      ]),
      h('footer', { className: 'dsr-relay__foot', key: 'foot' }, [
        form.id !== '' ? h('button', {
          type: 'button', className: 'dsr-ws-link is-danger', key: 'del',
          onClick: function () { controller.removeRelay(form.id); controller.closeRelayEditor(); },
        }, '删除这条接力') : null,
        form.id !== '' ? h('button', {
          type: 'button', className: 'dsr-ws-ghost', key: 'run',
          onClick: function () { controller.runRelayNow(form.id); },
        }, '立即跑一次') : null,
        h('span', { className: 'dsr-relay__grow', key: 'grow' }),
        h('button', { type: 'button', className: 'dsr-ws-ghost', key: 'cancel', onClick: function () { controller.closeRelayEditor(); } }, '取消'),
        h('button', { type: 'button', className: 'dsr-ws-primary', key: 'save', disabled: !canSave, onClick: save }, '保存接力'),
      ]),
    ]),
  ]);
}
