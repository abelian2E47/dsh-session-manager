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
const WS_MAX_PANES = 6;
/** Width/height of one draggable divider inside the split grid, in px. */
const SPLIT_DIVIDER_SIZE = 14;
/** Below this a pane cannot hold a readable conversation, so it stops being a column. */
const SPLIT_MIN_COL = 236;

/**
 * Place the panes on the track grid, honouring per-pane spans.
 *
 * Row-major first fit: a pane that asks for two columns jumps to the next row
 * when it cannot fit, so a big pane never leaves a hole behind it. Returns the
 * placements plus how many rows the board now needs.
 */
function splitPaneLayout(ids, columns, spans) {
  const count = Math.max(1, columns);
  const taken = [];
  const isFree = function (row, col, spanC, spanR) {
    for (let r = row; r < row + spanR; r += 1) {
      for (let c = col; c < col + spanC; c += 1) {
        if (taken.some(cell => cell.r === r && cell.c === c)) return false;
      }
    }
    return true;
  };
  const panes = [];
  let row = 0;
  let col = 0;
  for (const id of ids) {
    const span = spans[id] || null;
    const spanC = Math.min(Math.max(1, Number(span?.c) || 1), count);
    const spanR = Math.max(1, Number(span?.r) || 1);
    let guard = 0;
    while (!(col + spanC <= count && isFree(row, col, spanC, spanR))) {
      col += 1;
      if (col + spanC > count) {
        col = 0;
        row += 1;
      }
      guard += 1;
      if (guard > 400) break;
    }
    for (let r = row; r < row + spanR; r += 1) {
      for (let c = col; c < col + spanC; c += 1) taken.push({ r: r, c: c });
    }
    panes.push({ id: id, row: row, col: col, spanC: spanC, spanR: spanR });
    col += spanC;
    if (col >= count) {
      col = 0;
      row += 1;
    }
  }
  const rows = panes.reduce(function (max, pane) { return Math.max(max, pane.row + pane.spanR); }, 1);
  return { panes: panes, rows: rows };
}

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

function wsClock(ms) {
  const value = Math.max(0, Number(ms) || 0);
  if (value <= 0) return '';
  return formatDuration(value);
}

function wsTurnList(state, id) {
  const rounds = state.tree && state.tree.rounds ? state.tree.rounds[id] : null;
  if (rounds && Array.isArray(rounds.turns) && rounds.turns.length > 0) return rounds.turns;
  const entry = wsEntry(state, id);
  return entry && Array.isArray(entry.turns) ? entry.turns : [];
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
      .filter(entry => !pinned.has(entry.id))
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
      ? h('p', { className: 'dsr-tabbar__pickempty' }, query.trim() === '' ? '所有活跃会话都已经在标签栏里了。' : '没有匹配的会话。')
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
  }, [activeId, visible, pinned.length]);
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
  const autoIds = Array.isArray(state.autoTabIds) ? state.autoTabIds : [];
  const tabIds = Array.isArray(state.tabIds) && state.tabIds.length > 0 ? state.tabIds : pinned;
  const tabs = tabIds.map(function (id) {
    const entry = wsEntry(state, id);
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
    return h('div', {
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
  });
  const working = wsLive(state).filter(entry => entry.running === true).length;
  const reviewing = wsLive(state).filter(entry => entry.unread === true && entry.running !== true).length;
  return h('div', { className: 'dsr-tabbar', role: 'navigation', 'aria-label': '固定会话标签栏' }, [
    h('button', {
      type: 'button', key: 'brand', className: 'dsr-tabbar__brand',
      title: '打开会话雷达', 'aria-label': '打开会话雷达',
      onClick: function () { controller.openOverview(); },
    }, h(ManagerPanelIcon, { size: 15 })),
    h('div', { className: 'dsr-tabbar__list', key: 'list', ref: listRef, role: 'tablist', 'aria-label': '固定会话' }, [
      tabs.length === 0
        ? h('span', { className: 'dsr-tabbar__empty', key: 'empty' }, '活跃会话会自动上栏，也可以点 + 固定')
        : tabs,
      h('button', {
        type: 'button', key: 'add', className: cx('dsr-tabbar__add', picker && 'is-open'),
        title: '固定一个会话', 'aria-label': '固定一个会话',
        onClick: function () { setPicker(!picker); },
      }, h(Icon, { name: 'plus', size: 11 })),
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
  if (entry === null) return null;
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
  return h('div', {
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
      h('button', {
        type: 'button', className: cx('dsr-ws-icon', pinned && 'is-active'),
        title: pinned ? '取消固定' : '固定会话',
        'aria-label': (pinned ? '取消固定 ' : '固定会话 ') + wsTitle(entry, entry.id),
        'aria-pressed': pinned,
        onClick: function () { controller.togglePin(entry.id); },
      }, h(Icon, { name: pinned ? 'pin-filled' : 'pin', size: 11 })),
    ]),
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
  const columns = Math.max(1, Math.min(WS_MAX_PANES, Number(preset && preset.columns) || 1));
  const spans = {};
  for (const span of Array.isArray(preset && preset.spans) ? preset.spans : []) {
    const index = Math.floor(Number(span.index));
    if (!Number.isFinite(index) || index < 0) continue;
    spans['p' + index] = { c: Math.min(columns, Number(span.c) || 1), r: Math.max(1, Math.min(2, Number(span.r) || 1)) };
  }
  const layout = splitPaneLayout(Array.from({ length: WS_MAX_PANES }, function (_, index) { return 'p' + index; }), columns, spans);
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
  const split = state.split || {};
  const pinned = Array.isArray(state.pinnedIds) ? state.pinnedIds : [];
  const archived = Array.isArray(state.archivedEntries) ? state.archivedEntries : [];
  const relays = Array.isArray(state.relays) ? state.relays : [];
  const active = wsLive(state).filter(function (entry) {
    return entry.running === true || entry.status === 'tool' || entry.status === 'approval' || entry.status === 'question';
  }).sort(wsTriage);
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
      if (state.ui && state.ui.paletteOpen === true) return;
      // A dialog opened over the dock owns Esc; closing the dock under it would
      // leave the reader looking at a dialog with nothing behind it.
      if (typeof document.querySelector === 'function'
        && document.querySelector('.dsr-tabbar__picker, .dsr-mrelay') !== null) return;
      controller.setDockOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return function () { window.removeEventListener('keydown', onKey); };
  }, [open, controller]);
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
  // Pinned rows that are also live ride in the live block, so a session never
  // shows up twice in one list; an archived session keeps its pin on disk but is
  // not "pinned to the strip" any more, so it does not belong here either.
  const liveIds = new Set(active.map(function (entry) { return entry.id; }));
  const pinnedRows = pinned
    .map(function (id) { return wsEntry(state, id); })
    .filter(function (entry) { return entry !== null && entry.archived !== true && !liveIds.has(entry.id); });
  const matches = function (entry) {
    return wsScopeHit(entry, scope) && wsQueryHit(entry, entry.id, query);
  };
  const liveRows = active.filter(matches);
  const pinRows = pinnedRows.filter(matches);
  const filtering = query.trim() !== '' || scope !== 'all';
  const sessionCount = liveRows.length + pinRows.length;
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
      { value: 'sessions', label: '会话', icon: 'turn', count: active.length + pinnedRows.length },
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
                const first = liveRows[0] || pinRows[0];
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
        if (sessionCount === 0) {
          nodes.push(filtering
            ? h(WsEmpty, {
              key: 'nomatch', icon: 'search', title: '没有匹配的会话',
              text: '换个词，或把筛选切回「全部」。', label: '清空筛选', onAction: resetFilters,
            })
            : h(WsEmpty, {
              key: 'empty', icon: 'turn', title: '还没有活跃或固定的会话',
              text: '运行中或等你的会话会自动上这里；固定过的会话排在下面的分栏里。',
              label: '打开雷达', onAction: function () { controller.openOverview(); },
            }));
        } else {
          nodes.push(h(WsGroupHead, {
            key: 'livehead', title: '正在活跃', count: liveRows.length,
            collapsed: folded.live === true, hint: '无需固定',
            onToggle: function () { toggleFold('live'); },
          }));
          if (folded.live === true) {
            // folded: the header alone stands in for the rows
          } else if (liveRows.length === 0) {
            nodes.push(h('p', { className: 'dsr-ws-groupnote', key: 'livenone' }, filtering ? '筛选里没有正在跑的会话。' : '现在没有正在跑或等你处理的会话。'));
          } else {
            for (const entry of liveRows) {
              nodes.push(h(WsPinRow, {
                key: 'live-' + entry.id, entry: entry, state: state,
                controller: controller, now: now, reorderable: false,
              }));
            }
          }
          nodes.push(h(WsGroupHead, {
            key: 'pinhead', divider: true, title: '已固定', count: pinRows.length,
            collapsed: folded.pinned === true, hint: pinRows.length > 1 ? '拖动排序' : '',
            onToggle: function () { toggleFold('pinned'); },
          }));
          if (folded.pinned === true) {
            // folded: the rule and its label are the whole block
          } else if (pinRows.length === 0) {
            nodes.push(h('p', { className: 'dsr-ws-groupnote', key: 'pinnone' }, pinnedRows.length > 0
              ? '筛选里没有已固定的会话。'
              : '还没有固定会话：点行尾的图钉，或用顶部标签栏的 + 挑一个。'));
          } else {
            for (const entry of pinRows) nodes.push(pinRow(entry));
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
                options: [{ value: 0, label: '自动', title: '按窗格数量自动排布' }, { value: 2, label: '2 列' }, { value: 3, label: '3 列' }],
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
                disabled: paneIds.length >= WS_MAX_PANES || active.length + pinnedRows.length === 0,
                title: '把正在活跃、已固定的会话依次铺到空窗格里，最多 ' + WS_MAX_PANES + ' 格',
                onClick: function () {
                  controller.fillSplit(active.concat(pinnedRows).map(function (entry) { return entry.id; }));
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
              const entry = wsEntry(state, id);
              if (entry === null) return null;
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
            h('span', { key: 'hint' }, [h('kbd', { key: 'k' }, 'Alt'), ' + ', h('kbd', { key: 'n' }, '1–6'), ' 聚焦窗格']),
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

/* ---- split board ---------------------------------------------------------- */

function WsTurnPreview(props) {
  const turn = props.turn;
  const asked = String(turn.prompt || '').replace(/\s+/g, ' ').trim();
  const replied = String(turn.text || '').replace(/\s+/g, ' ').trim();
  const running = turn.state === 'running';
  return h('div', { className: cx('dsr-split-turn', running && 'is-running') }, [
    h('div', { className: 'dsr-split-turn__head', key: 'head' }, [
      h('span', { className: 'dsr-split-turn__idx', key: 'i' }, '第 ' + turn.index + ' 轮'),
      h('span', { className: cx('dsr-split-turn__state', 'is-' + turn.state), key: 's' }, TURN_STATE_LABEL[turn.state] || turn.state),
      turn.durationMs > 0 ? h('span', { className: 'dsr-split-turn__time', key: 't' }, wsClock(turn.durationMs)) : null,
    ]),
    asked !== '' ? h('p', { className: 'dsr-split-turn__say is-user', key: 'ask' }, [h('span', { className: 'dsr-split-turn__who', key: 'w' }, '你'), h('span', { key: 'x' }, truncate(asked, 180))]) : null,
    replied !== '' ? h('p', { className: 'dsr-split-turn__say', key: 'say' }, [h('span', { className: 'dsr-split-turn__who', key: 'w' }, 'AI'), h('span', { key: 'x' }, truncate(replied, 220))]) : (running ? h('p', { className: 'dsr-split-turn__say is-live', key: 'live' }, '正在生成回复…') : null),
    Array.isArray(turn.changes) && turn.changes.length > 0 ? h('div', { className: 'dsr-split-turn__diff', key: 'diff' }, [
      h('span', { className: 'dsr-split-turn__plus', key: 'p' }, '+' + (turn.diff ? turn.diff.added : 0)),
      h('span', { className: 'dsr-split-turn__minus', key: 'm' }, '−' + (turn.diff ? turn.diff.removed : 0)),
      h('span', { className: 'dsr-split-turn__files', key: 'f' }, (turn.diff ? turn.diff.files : turn.changes.length) + ' 个文件'),
    ]) : null,
  ]);
}

function wsErrorMessage(error) {
  return error instanceof Error ? error.message : String(error || '未知错误');
}

/** Retain one Session for a split pane; released as soon as the pane unmounts. */
function useSessionReference(controller, id) {
  const [sessionState, setSessionState] = useState({ reference: null, error: '' });
  useEffect(function () {
    let reference = null;
    let active = true;
    const sessions = controller && (controller.sessions || (controller.ctx && controller.ctx.sessions));
    if (!sessions || typeof sessions.retain !== 'function') {
      setSessionState({ reference: null, error: '宿主没有暴露会话引用接口' });
      return undefined;
    }
    try {
      reference = sessions.retain(id, { source: 'sessionSplit' });
    } catch (error) {
      setSessionState({ reference: null, error: wsErrorMessage(error) });
      return undefined;
    }
    setSessionState({ reference: reference, error: '' });
    if (reference && reference.ready && typeof reference.ready.catch === 'function') {
      reference.ready.catch(function (error) {
        if (active) setSessionState({ reference: null, error: wsErrorMessage(error) });
      });
    }
    return function () {
      active = false;
      try { reference.release(); } catch (error) { /* already released by the host */ }
    };
  }, [controller, id]);
  return sessionState;
}

/** A broken conversation must not take the whole split board down with it. */
class WsLiveBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: '' };
  }

  static getDerivedStateFromError(error) {
    return { error: wsErrorMessage(error) };
  }

  componentDidCatch(error) {
    console.warn('[dsh-session-manager] split conversation failed:', error);
  }

  render() {
    if (this.state.error !== '') {
      return h('div', { className: 'dsr-split-pane__livefail' }, [
        h(Icon, { name: 'warning', size: 14, key: 'i' }),
        h('p', { key: 't' }, '这个会话的界面没有加载出来'),
        h('code', { key: 'e' }, this.state.error),
      ]);
    }
    return this.props.children;
  }
}

/**
 * The real conversation, not a telemetry copy.
 *
 * A pane is the host's own conversation seat, rendered under an explicit
 * SessionProvider bound to one retained session: the same slot tree an ordinary
 * session renders, so the pane has that session's header, message stream, tool
 * cards, approvals and composer. The pane renders the seat's own
 * `main.conversation` child, which is the host's whole per-session view -
 * header, transcript, composer and all. That view also publishes the width its
 * chat column is allowed to use, so every pane wraps its text at a readable
 * measure no matter how narrow the pane gets; rendering pieces of it separately
 * would lose exactly that.
 */
// Memoised so the board's clock never re-renders a live conversation subtree;
// its session binding owns its own updates.
const WsLiveConversation = React.memo(function WsLiveConversation(props) {
  const sessionState = useSessionReference(props.controller, props.id);
  if (sessionState.error !== '') {
    return h('div', { className: 'dsr-split-pane__livefail' }, [
      h(Icon, { name: 'warning', size: 14, key: 'i' }),
      h('p', { key: 't' }, '这个会话没有打开'),
      h('code', { key: 'e' }, sessionState.error),
    ]);
  }
  if (!sessionState.reference) {
    return h('div', { className: 'dsr-split-pane__loading' }, [
      h('span', { className: 'dsr-split-pane__spinner', key: 's' }),
      h('span', { key: 't' }, '正在连接会话…'),
    ]);
  }
  return h(props.SessionProvider, { session: sessionState.reference }, h('div', { className: 'dsr-split-pane__slot' }, [
    props.renderSlot('main.conversation', {}),
  ]));
});

/**
 * One pane's clock. It owns its own second: the board does not re-render a
 * pane (or its live conversation) just to move a number forward.
 */
function PaneClock(props) {
  const base = Math.max(0, Number(props.ms) || 0);
  const running = props.running === true;
  const [extra, setExtra] = useState(0);
  useEffect(function () {
    setExtra(0);
    if (!running) return undefined;
    const anchored = Date.now();
    const timer = setInterval(function () { setExtra(Date.now() - anchored); }, 1000);
    return function () { clearInterval(timer); };
  }, [base, running]);
  const ms = base + extra;
  if (ms <= 0) return null;
  return h('span', { className: 'dsr-split-pane__clock', title: running ? '本轮已运行' : '本轮耗时' }, wsClock(ms));
}

// Keyboard navigation follows the actual rectangles, including stacked panes and
// merged tracks. At most six bounds are read, only on a pane-shell key press.
function adjacentSplitPane(current, key) {
  const panes = Array.from(current.parentElement.querySelectorAll(':scope > [data-dsr-pane]'));
  if (key === 'Home' || key === 'End') return key === 'Home' ? panes[0] : panes[panes.length - 1];
  const horizontal = key === 'ArrowLeft' || key === 'ArrowRight';
  const forward = key === 'ArrowRight' || key === 'ArrowDown';
  const start = horizontal ? 'left' : 'top';
  const end = horizontal ? 'right' : 'bottom';
  const near = horizontal ? 'top' : 'left';
  const far = horizontal ? 'bottom' : 'right';
  const from = current.getBoundingClientRect();
  let winner = null;
  let score = Infinity;
  for (const pane of panes) {
    if (pane === current) continue;
    const rect = pane.getBoundingClientRect();
    const distance = forward ? rect[start] - from[end] : from[start] - rect[end];
    if (distance < 0) continue;
    const offset = Math.max(0, rect[near] - from[far], from[near] - rect[far]);
    const rank = distance + offset * 2 + Math.abs(rect[near] - from[near]) / 100;
    if (rank < score) { winner = pane; score = rank; }
  }
  return winner;
}

/** One monitored session: its chrome, its live status and its conversation. */
const SplitPane = React.memo(function SplitPane(props) {
  const controller = props.controller;
  const entry = props.entry;
  const id = props.id;
  const focused = props.focused;
  const solo = props.solo;
  const paneRef = useRef(null);
  const wasFocused = useRef(focused);
  useEffect(function () {
    // Moving focus between panes should be usable without a mouse. Only take
    // the caret when the previous focus was empty or another composer; a click
    // on a tool card must keep its own focus.
    const active = typeof document !== 'undefined' ? document.activeElement : null;
    const typing = active === null || active === undefined || active === document.body
      || active.tagName === 'TEXTAREA' || active.isContentEditable === true;
    // Never redirect a click or Tab already inside this pane (e.g. from
    // the second editor to the first), or a caret that moved before the timer.
    if (focused && !wasFocused.current && typing && paneRef.current && !paneRef.current.contains(active)) {
      const timer = setTimeout(function () {
        if (!paneRef.current || document.activeElement !== active) return;
        const input = paneRef.current.querySelector('textarea, [contenteditable="true"]');
        if (input && typeof input.focus === 'function') input.focus({ preventScroll: true });
      }, 0);
      wasFocused.current = true;
      return function () { clearTimeout(timer); };
    }
    wasFocused.current = focused;
    return undefined;
  }, [focused]);
  const turns = props.turns;
  const live = props.live;
  const canLive = live && typeof live.renderSlot === 'function' && typeof live.SessionProvider === 'function';
  const fallbackFeed = h('div', { className: 'dsr-split-pane__feed', key: 'feed' }, turns.length === 0
    ? h('div', { className: 'dsr-split-pane__empty', key: 'empty' }, [
      h(Icon, { name: 'turn', size: 15, key: 'i' }),
      h('p', { key: 't' }, entry.running === true ? '这一轮还没有记录到完整轮次，先看上面的实时动作。' : '还没有读到这个会话的轮次。'),
      h('button', { type: 'button', className: 'dsr-ws-link', key: 'b', onClick: function (event) { event.stopPropagation(); controller.ensureRounds(id, { force: true }); } }, '重新读取'),
    ])
    : turns.slice(-4).reverse().map(function (turn) { return h(WsTurnPreview, { key: 'turn-' + turn.index, turn: turn }); }));
  // A pane is the session area and nothing else: the host draws its own header,
  // status bar and composer, so the board adds no frame of its own.
  const shell = {
    ref: paneRef,
    'data-dsr-pane': id,
    className: cx('dsr-split-pane', focused && 'is-focused', entry.running === true && 'is-running', props.base === true && 'is-base'),
    'data-ring': entryRing(entry, { stallMs: props.stallMs }),
    // Placed explicitly: the grid reserves a divider track between panes, so
    // panes and dividers share one template that the reader can drag. A pane can
    // also span two tracks, which is how one session gets more room than its
    // neighbours without resizing the whole column.
    style: {
      gridColumn: String(props.column * 2 + 1) + ' / span ' + (Math.max(1, props.spanC || 1) * 2 - 1),
      gridRow: String(props.row * 2 + 1) + ' / span ' + (Math.max(1, props.spanR || 1) * 2 - 1),
    },
    tabIndex: 0,
    'aria-label': wsTitle(entry, id) + ' 的分屏',
    'aria-current': focused ? 'true' : undefined,
    'aria-keyshortcuts': 'ArrowLeft ArrowRight ArrowUp ArrowDown Home End Enter Escape',
    'aria-description': '方向键切换窗格，Enter ' + (solo ? '恢复全部窗格' : '只看此窗格') + '，Esc 返回。',
    onMouseDown: function () { if (!focused) controller.focusPane(id); },
    // Clicking straight into a pane's composer must count as choosing that pane:
    // typing here decides which session the next question goes to, and the
    // dock's highlighted row has to follow it.
    onInput: function () { if (!focused) controller.focusPane(id); },
    onFocus: function (event) {
      // Keyboard focus entering the shell or a child control should follow the
      // same session as a click, but a host dialog rendered into a portal should not.
      if (!focused && event.currentTarget.contains(event.target)) controller.focusPane(id);
    },
    onKeyDown: function (event) {
      if (event.target !== event.currentTarget || event.defaultPrevented || event.isComposing
        || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const key = event.key;
      if (key === 'Enter' || key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        if (event.repeat) return;
        if (key === 'Escape' && !solo) controller.hideSplit();
        else controller.toggleSolo(id);
      } else if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(key)) {
        event.preventDefault();
        event.stopPropagation();
        const next = adjacentSplitPane(event.currentTarget, key);
        if (next) next.focus();
      }
    },
  };
    // The mount is what the board's own `[data-dsr-pane]` counts and what the
    // grid tracks anchor to; it must also survive as the outer box around the
    // article, which is why the article is the only thing inside it.
  // A host that gave this seat its session-scoped child renders the real
  // conversation. Any other host gets the turn list - but it cannot be handed
  // to `article` as its child: a stray child would be parented into the host's
  // own conversation and break its layout.
  if (!canLive) {
    return h('article', shell, h('div', { className: 'dsr-split-pane__body', key: 'body' }, fallbackFeed));
  }
  return h('div', { className: 'dsr-split-pane__mount' }, h('article', shell,
    h(WsLiveBoundary, { key: 'live-boundary' }, h(WsLiveConversation, {
      controller: controller,
      id: id,
      renderSlot: live.renderSlot,
      SessionProvider: live.SessionProvider,
    }))));
}, function (a, b) {
  return a.id === b.id && a.entry === b.entry && a.turns === b.turns
    && a.focused === b.focused && a.live === b.live
    && a.solo === b.solo
    && a.column === b.column && a.row === b.row && a.spanC === b.spanC && a.spanR === b.spanR
    && a.base === b.base && a.stallMs === b.stallMs;
});

/** How many columns of a readable width fit the board's track area right now. */
function useBoardFit(columns) {
  const [fit, setFit] = useState({ width: 0, rightInset: 0 });
  // A callback ref, not a mount-time effect: an empty board renders no grid at
  // all, so the node this has to watch appears and disappears with the panes.
  const observerRef = useRef(null);
  const ref = useCallback(function (node) {
    const observer = observerRef.current;
    if (observer !== null) {
      observer.disconnect();
      observerRef.current = null;
    }
    if (node === null || typeof ResizeObserver !== 'function') return;
    const next = new ResizeObserver(function (entries) {
      const width = Math.round(entries[0].contentRect.width);
      // The host's right sidebar may already occupy most of the dock.
      // Do not deduct that area twice when calculating readable columns.
      const rightInset = Math.max(0, Math.round(window.innerWidth - node.getBoundingClientRect().right));
      setFit(prev => prev.width === width && prev.rightInset === rightInset ? prev : { width, rightInset });
    });
    observerRef.current = next;
    next.observe(node);
  }, []);
  useEffect(function () {
    return function () {
      if (observerRef.current !== null) {
        observerRef.current.disconnect();
        observerRef.current = null;
      }
    };
  }, []);
  // n columns need n - 1 dividers, not the maximum layout's divider count.
  const count = Math.max(1, Math.floor((fit.width + SPLIT_DIVIDER_SIZE) / (SPLIT_MIN_COL + SPLIT_DIVIDER_SIZE)));
  return { ref, columns: fit.width > 0 ? count : columns, rightInset: fit.rightInset };
}

/**
 * Keeps --dsr-sidebar-w and --dsr-center-left in sync with the host's columns.
 * Neither has a public token, so anything that parks itself at the conversation
 * area's left edge (the tab strip, the pin button) measures the real columns.
 */
function useHostSidebarVar() {
  useEffect(function () {
    const root = typeof document !== 'undefined' ? document.documentElement : null;
    if (root === null || typeof root.style.setProperty !== 'function') return undefined;
    const pick = function (pattern) {
      return typeof document.querySelector === 'function' ? document.querySelector('[class*="' + pattern + '"]') : null;
    };
    const sidebar = pick('sidebarCol');
    const center = pick('centerCol');
    const measure = function () {
      const rect = sidebar === null ? null : sidebar.getBoundingClientRect();
      const width = rect !== null && rect.width > 0 ? Math.round(rect.width) : 0;
      root.style.setProperty('--dsr-sidebar-w', width + 'px');
      const board = center === null ? null : center.getBoundingClientRect();
      if (board !== null && board.left > 0) root.style.setProperty('--dsr-center-left', Math.round(board.left) + 'px');
      else root.style.removeProperty('--dsr-center-left');
      // A host that still paints its own conversation header above this column
      // would have a pane cover it. The panes therefore start where an ordinary
      // conversation starts, whatever the strip height happens to be.
      if (board !== null && board.top > 0) root.style.setProperty('--dsr-center-top', Math.round(board.top) + 'px');
      else root.style.removeProperty('--dsr-center-top');
    };
    measure();
    let observer = null;
    if (typeof ResizeObserver === 'function') {
      try {
        observer = new ResizeObserver(measure);
        if (sidebar !== null) observer.observe(sidebar);
        if (center !== null) observer.observe(center);
      } catch (error) { observer = null; }
    }
    if (typeof window !== 'undefined') window.addEventListener('resize', measure);
    return function () {
      if (observer !== null) { try { observer.disconnect(); } catch (error) { /* already gone */ } }
      if (typeof window !== 'undefined') window.removeEventListener('resize', measure);
    };
  }, []);
}

/** Narrow windows stack the panes: a 300px column cannot hold a conversation. */
function useNarrowBoard() {
  const read = function () {
    return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(max-width: 860px)').matches === true
      : false;
  };
  const [narrow, setNarrow] = useState(read());
  useEffect(function () {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
    const query = window.matchMedia('(max-width: 860px)');
    const onChange = function (event) { setNarrow(event.matches === true); };
    if (typeof query.addEventListener === 'function') {
      query.addEventListener('change', onChange);
      return function () { query.removeEventListener('change', onChange); };
    }
    return undefined;
  }, []);
  return narrow;
}

/** The split board: several live sessions side by side, each fully usable. */
function SplitWorkspace(props) {
  const controller = props.controller;
  const state = useRadar(controller);
  const split = state.split || {};
  const ids = Array.isArray(split.ids) ? split.ids : [];
  useEffect(function () {
    if (typeof controller.noteSplitView !== 'function') return undefined;
    controller.noteSplitView(true);
    return function () { controller.noteSplitView(false); };
  }, [controller]);
  // Diffs and round lists are derived once per snapshot, never once per second.
  const panes = useMemo(function () {
    const out = [];
    for (const id of ids) {
      const entry = wsEntry(state, id);
      if (entry === null) continue;
      const turns = wsTurnList(state, id);
      out.push({ id: id, entry: entry, turns: turns });
    }
    return out;
  }, [state.entries, state.archivedEntries, state.tree, ids.join('|')]);
  const visible = split.solo !== '' && ids.includes(split.solo)
    ? panes.filter(function (pane) { return pane.id === split.solo; })
    : panes;
  const columns = visible.length > 1 ? splitColumns(visible.length, Number(split.columns) || 0) : 1;
  const narrow = useNarrowBoard();
  // A column that cannot hold a readable conversation is not a column: when the
  // board is narrower than its columns need, the panes stack instead of being
  // squeezed to a sliver. Measured off the grid's own content box, so a dock
  // that reserves room on the right is already accounted for.
  const boardFit = useBoardFit(columns);
  const boardColumns = narrow ? 1 : Math.max(1, Math.min(columns, boardFit.columns));
  const pinned = Array.isArray(state.pinnedIds) ? state.pinnedIds : [];
  // Moving focus moves the host's own conversation too. Every pane is a real
  // session and carries its own composer, so focus alone would leave the input
  // another key sends to pointing at whatever session the host still had
  // selected. Handing the host the focused pane keeps typing - including a
  // shortcut or a submission from a scrolled-away pane - in the same session,
  // and makes the tab strip mark the pane you are writing into.
  useEffect(function () {
    const focused = split.focusId;
    if (typeof focused !== 'string' || focused === '' || focused === state.currentId) return;
    if (typeof controller.openSession !== 'function') return;
    controller.openSession(focused);
  }, [split.focusId, controller]);

  // A board switched on from a shortcut has no focused pane yet; focusing the
  // one the host is showing means the composer you land on is the composer a
  // keystroke goes to without a click first.
  useEffect(function () {
    if (ids.length === 0) return;
    const focusId = typeof split.focusId === 'string' ? split.focusId : '';
    if (focusId !== '' && ids.includes(focusId)) return;
    const first = typeof state.currentId === 'string' && ids.includes(state.currentId) ? state.currentId : ids[0];
    if (typeof first === 'string' && typeof controller.focusPane === 'function') controller.focusPane(first);
  }, [ids.join('|'), split.focusId, controller]);

  if (ids.length === 0) {
    return h('section', { className: 'dsr-split dsr-split--empty' }, [
      h('div', { className: 'dsr-split-empty' }, [
        h('span', { className: 'dsr-split-empty__glyph', key: 'g' }, h(Icon, { name: 'split', size: 26 })),
        h('h1', { className: 'dsr-split-empty__title', key: 't' }, '还没有分屏'),
        h('p', { className: 'dsr-split-empty__text', key: 'x' }, '6 个会话并排，每个窗格都是完整会话：可以接着对话、批准操作、看实时输出。'),
        h('div', { className: 'dsr-split-empty__acts', key: 'a' }, [
          h('button', { type: 'button', className: 'dsr-ws-primary', key: 'start', onClick: function () { controller.showSplit(); } }, pinned.length > 0 ? '用固定会话开始' : '从当前会话开始'),
          h('button', { type: 'button', className: 'dsr-ws-ghost', key: 'back', onClick: function () { controller.hideSplit(); } }, '回到会话'),
        ]),
        pinned.length > 0 ? h('div', { className: 'dsr-split-empty__picks', key: 'picks' }, pinned.slice(0, 6).map(function (id) {
          const entry = wsEntry(state, id);
          if (entry === null) return null;
          return h('button', {
            type: 'button', key: id, className: 'dsr-split-empty__pick',
            title: wsTitle(entry, id),
            onClick: function () { controller.openSplit([id]); controller.showSplit(); },
          }, [h('span', { className: 'dsr-split-empty__pickmark', key: 'm' }, wsMark(entry, id)), h('span', { key: 't' }, wsTitle(entry, id))]);
        })) : null,
      ]),
    ]);
  }

  // ---- custom layout -------------------------------------------------------
  // The grid is described by track ratios rather than pixels, so a resize, a
  // reload or another pane count keeps the proportions the reader dragged. The
  // in-flight drag lives in local state: the store is written once, on release,
  // so a pointermove never re-publishes the whole radar.
  // Per-pane size: {id: {c, r}} lets one session claim two columns or two rows.
  const spans = split.spans !== null && typeof split.spans === 'object' ? split.spans : {};
  const visibleIds = visible.map(pane => pane.id);
  // A lone session on the final row can use the empty tracks. This is a view
  // decision only: never rewrite a user's stored sizes or span preferences.
  const fillLast = boardColumns > 1 && visibleIds.length > boardColumns && visibleIds.length % boardColumns === 1
    && !Number(split.columns) && !visibleIds.some(id => spans[id]);
  const layout = splitPaneLayout(visibleIds, boardColumns, fillLast
    ? { [visibleIds[visibleIds.length - 1]]: { c: boardColumns, r: 1 } }
    : spans);
  const slotOf = function (id) {
    return layout.panes.find(function (pane) { return pane.id === id; }) || { row: 0, col: 0, spanC: 1, spanR: 1 };
  };
  const rows = layout.rows;
  const [dragLayout, setDragLayout] = useState(null);
  const dividerDrag = useRef(null);
  const colRatios = dragLayout !== null && dragLayout.axis === 'cols'
    ? dragLayout.ratios
    : normalizeSplitRatios(split.colRatios, boardColumns);
  const rowRatios = dragLayout !== null && dragLayout.axis === 'rows'
    ? dragLayout.ratios
    : normalizeSplitRatios(split.rowRatios, rows);
  const trackTemplate = function (ratios, minimum) {
    return ratios.map(function (share) { return 'minmax(' + minimum + ', ' + share.toFixed(4) + 'fr)'; }).join(' ' + SPLIT_DIVIDER_SIZE + 'px ');
  };
  const startDivider = function (axis, index) {
    return function (event) {
      if (dividerDrag.current || (event.button !== undefined && event.button !== 0)) return;
      const grid = event.currentTarget.closest('.dsr-split__grid');
      if (grid === null) return;
      // clientWidth/Height exclude scrollbars. Padding includes the dock's
      // reservation and is not draggable track space. In a stacked, scrolling
      // layout the tracks can be taller than the visible grid.
      const style = getComputedStyle(grid);
      const ratios = axis === 'cols' ? colRatios : rowRatios;
      const size = axis === 'cols'
        ? grid.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
        : grid.scrollHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
      const usable = Math.max(1, size - (ratios.length - 1) * SPLIT_DIVIDER_SIZE);
      dividerDrag.current = { pointerId: event.pointerId, axis: axis, index: index, base: ratios, latest: ratios, moved: false, usable: usable, start: axis === 'cols' ? event.clientX : event.clientY };
      try { event.currentTarget.setPointerCapture(event.pointerId); } catch (error) { /* best-effort */ }
      event.preventDefault();
    };
  };
  const moveDivider = function (event) {
    const drag = dividerDrag.current;
    if (drag === null || drag.pointerId !== event.pointerId) return;
    const position = drag.axis === 'cols' ? event.clientX : event.clientY;
    // Every frame is measured against the ratios the drag started from, so a
    // long drag never accumulates rounding drift.
    const ratios = resizeSplitRatios(drag.base, drag.base.length, drag.index, (position - drag.start) / drag.usable);
    drag.latest = ratios;
    drag.moved = true;
    setDragLayout({ axis: drag.axis, ratios: ratios });
  };
  const endDivider = function (event) {
    const drag = dividerDrag.current;
    if (drag === null || drag.pointerId !== event.pointerId) return;
    dividerDrag.current = null;
    try { event.currentTarget.releasePointerCapture(event.pointerId); } catch (error) { /* best-effort */ }
    setDragLayout(null);
    // The last frame lives on the drag record: a state update may not have
    // flushed yet when the pointer goes up within one frame.
    if (!drag.moved || event.type === 'pointercancel' || event.type === 'lostpointercapture') return;
    if (typeof controller.setSplitRatios === 'function') controller.setSplitRatios(drag.axis, drag.latest);
  };
  const dividerProps = function (axis, index, start, end) {
    const extent = String(start * 2 + 1) + ' / ' + String(end * 2);
    return {
      key: 'divider-' + axis + '-' + index + '-' + start,
      className: cx('dsr-split__divider', axis === 'rows' && 'is-h'),
      role: 'separator',
      tabIndex: 0,
      'aria-label': axis === 'cols' ? '调整分屏列宽' : '调整分屏行高',
      'aria-valuenow': Math.round((axis === 'cols' ? colRatios : rowRatios).slice(0, index + 1).reduce((sum, value) => sum + value, 0) * 100),
      'aria-orientation': axis === 'cols' ? 'vertical' : 'horizontal',
      title: (axis === 'cols' ? '拖动或按左右键调整列宽' : '拖动或按上下键调整行高') + '，双击或按 Enter 重置布局',
      style: axis === 'cols'
        ? { gridColumn: String(index * 2 + 2), gridRow: extent }
        : { gridColumn: extent, gridRow: String(index * 2 + 2) },
      onPointerDown: startDivider(axis, index),
      onPointerMove: moveDivider,
      onPointerUp: endDivider,
      onPointerCancel: endDivider,
      onLostPointerCapture: endDivider,
      onDoubleClick: function () { if (typeof controller.resetSplitLayout === 'function') controller.resetSplitLayout(); },
      onKeyDown: function (event) {
        if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey || event.defaultPrevented) return;
        if (event.key === 'Enter' && typeof controller.resetSplitLayout === 'function') {
          event.preventDefault();
          controller.resetSplitLayout();
          return;
        }
        const keys = axis === 'cols' ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown'];
        if (!keys.includes(event.key)) return;
        event.preventDefault();
        const positive = event.key === keys[1];
        const current = axis === 'cols' ? colRatios : rowRatios;
        const next = resizeSplitRatios(current, current.length, index, (positive ? 1 : -1) * 0.04);
        if (typeof controller.setSplitRatios === 'function') controller.setSplitRatios(axis, next);
      },
    };
  };

  // No board chrome at all: the panes are the session area and the dividers are
  // the only thing added between them. Everything else lives in the dock's split
  // tab, which is the one place management already had.
  return h('section', { className: 'dsr-split' }, [
    h('div', {
      className: cx('dsr-split__grid', split.solo !== '' && 'is-solo', dragLayout !== null && 'is-resizing'),
      key: 'grid',
      // Divider tracks sit between the panes and carry the same 14px the gap
      // used to, so the resting layout is unchanged; dragging one just moves
      // share from one neighbouring track to the other.
      style: {
        '--dsr-track-cols': trackTemplate(colRatios, '0px'),
        '--dsr-track-rows': trackTemplate(rowRatios, '300px'),
        '--dsr-board-inset': boardFit.rightInset + 'px',
      },
      ref: boardFit.ref,
    }, visible.map(function (pane, position) {
      return h(SplitPane, {
        key: 'pane-' + pane.id,
        id: pane.id,
        entry: pane.entry,
        turns: pane.turns,
        column: slotOf(pane.id).col,
        row: slotOf(pane.id).row,
        spanC: slotOf(pane.id).spanC,
        spanR: slotOf(pane.id).spanR,
        focused: split.focusId === pane.id,
        solo: split.solo === pane.id,
        base: pane.id === state.currentId,
        stallMs: state.ringStallMs,
        controller: controller,
        live: props.live,
      });
    }), (function () {
      // A merged pane covers only its section of a divider. Keep the rest
      // draggable (e.g. two narrow panes above one wide one).
      const dividers = [];
      const segments = function (axis, count, length) {
        const vertical = axis === 'cols';
        for (let index = 0; index < count - 1; index += 1) {
          let first = 0;
          for (let at = 0; at <= length; at += 1) {
            const covered = at === length || layout.panes.some(function (pane) {
              const x = vertical ? index : at;
              const y = vertical ? at : index;
              return x >= pane.col && x + (vertical ? 1 : 0) < pane.col + pane.spanC
                && y >= pane.row && y + (vertical ? 0 : 1) < pane.row + pane.spanR;
            });
            if (!covered) continue;
            if (at > first) dividers.push(h('div', dividerProps(axis, index, first, at)));
            first = at + 1;
          }
        }
      };
      segments('cols', boardColumns, rows);
      segments('rows', rows, boardColumns);
      return dividers;
    })()),
  ]);
}

/** The board's entry from inside a conversation: one icon beside the title. */
function SplitEntryButton(props) {
  const controller = props.controller;
  const state = useRadar(controller);
  const split = state.split || {};
  const ids = Array.isArray(split.ids) ? split.ids : [];
  const current = typeof state.currentId === 'string' ? state.currentId : '';
  const open = split.view === true;
  return h('button', {
    type: 'button',
    className: cx('dsr-splittoggle', open && 'is-active'),
    'data-dsr-session-header': props.sessionId || current,
    title: open ? '收起分屏监控' : '在分屏里同时看多个会话 · Alt+Shift+S',
    'aria-label': open ? '收起分屏监控' : '打开分屏监控',
    'aria-pressed': open ? 'true' : 'false',
    onClick: function () {
      if (open) {
        controller.hideSplit();
        return;
      }
      if (current !== '' && !ids.includes(current) && ids.length < WS_MAX_PANES) controller.addToSplit(current);
      controller.showSplit();
    },
  }, h(Icon, { name: 'split', size: 15 }));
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

/**
 * `@工作区 关键词`: a leading scope, and the text that follows it. While the
 * scope is still being typed there is no space yet, which is what turns the
 * field into a workspace picker.
 */
function paletteQueryOf(query) {
  const text = String(query === undefined || query === null ? '' : query).trim();
  if (text.charAt(0) !== '@') return { scope: '', typed: text.toLowerCase(), completing: false };
  const space = text.search(/\s/);
  if (space < 0) return { scope: text.slice(1).toLowerCase(), typed: '', completing: true };
  return { scope: text.slice(1, space).toLowerCase(), typed: text.slice(space + 1).trim().toLowerCase(), completing: false };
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

/** Every non-archived session the query matches, best first. */
function paletteMatches(entries, query) {
  const parts = paletteQueryOf(query);
  const fields = parts.scope === '' ? PALETTE_FIELDS : PALETTE_SCOPED_FIELDS;
  const hits = [];
  for (const entry of Array.isArray(entries) ? entries : []) {
    if (entry === null || entry === undefined || entry.archived === true) continue;
    // A scope is a filter, not part of the words: it narrows to one workspace
    // (fuzzily, so "dsh" finds "dsh-dev") and the words then search inside it.
    if (parts.scope !== '' && fuzzyHit(parts.scope, wsWorkspace(entry).toLowerCase()) < 0) continue;
    const score = paletteScore(entry, parts.typed, fields);
    if (score < 0) continue;
    hits.push({ entry: entry, score: score });
  }
  // Strong matches first, then the dock's own triage order: whoever waits on
  // you, then whoever is working, then the recent tail.
  hits.sort(function (left, right) {
    if (left.score !== right.score) return left.score - right.score;
    return wsTriage(left.entry, right.entry);
  });
  return hits.map(function (hit) { return hit.entry; });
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
  const inputRef = useRef(null);
  const rowsRef = useRef(null);
  const openRef = useRef(open);
  openRef.current = open;
  const now = useWsNow(open, false);
  // Mounted globally for Ctrl+F: don't rank the entire roster while hidden.
  const parts = paletteQueryOf(query);
  const rows = useMemo(function () { return open ? paletteMatches(entries, query) : []; }, [open, entries, query]);
  const suggest = open && parts.completing;
  const workspaces = useMemo(function () { return suggest ? paletteWorkspaces(entries) : []; }, [suggest, entries]);
  // While `@…` is still being typed, the matching workspaces are offered above
  // the rows; picking one completes the scope and the caret stays in the field.
  const suggestions = parts.completing
    ? workspaces.filter(function (item) { return fuzzyHit(parts.scope, item.name.toLowerCase()) >= 0; }).slice(0, 6)
    : [];
  const shown = rows.slice(0, PALETTE_MAX);
  const active = Math.max(0, Math.min(Math.max(0, shown.length - 1), index));
  // Ctrl+F (⌘F) is the gesture a reader already knows, and the browser hands it
  // to the page, so the field owns it itself instead of depending on the host's
  // shortcut registry — a bare primary binding is not a legal Web default there.
  useEffect(function () {
    const onKey = function (event) {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
      if (event.code !== 'KeyF') return;
      // Swallowing it is the point: find-in-page is not what this app means.
      event.preventDefault();
      if (openRef.current) return;
      if (typeof controller.openPalette === 'function') controller.openPalette();
    };
    window.addEventListener('keydown', onKey, true);
    return function () { window.removeEventListener('keydown', onKey, true); };
  }, [controller]);
  // Opening starts a fresh search every time; closing throws it away.
  useEffect(function () {
    if (!open) {
      setQuery('');
      setIndex(0);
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
    controller.closePalette();
    controller.openSession(id);
  };
  const move = function (delta) {
    const count = shown.length;
    if (count === 0) return;
    setIndex((active + delta + count) % count);
  };
  const complete = function (name) {
    setQuery('@' + name + ' ');
    setIndex(0);
  };
  const onKey = function (event) {
    if (event.key === 'Escape') {
      event.preventDefault();
      // The dock also closes on Esc; the palette is the surface on screen.
      event.stopPropagation();
      controller.closePalette();
      return;
    }
    // Tab takes the first workspace suggestion: type `@ds`, Tab, and the scope
    // is closed off ready for a title.
    if (event.key === 'Tab' && suggestions.length > 0) {
      event.preventDefault();
      complete(suggestions[0].name);
      return;
    }
    if (event.key === 'ArrowDown') { event.preventDefault(); move(1); return; }
    if (event.key === 'ArrowUp') { event.preventDefault(); move(-1); return; }
    if (event.key === 'Enter') {
      event.preventDefault();
      const entry = shown[active];
      if (entry !== undefined) pick(entry.id);
    }
  };
  const emptyText = parts.completing && parts.scope !== ''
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
          placeholder: '搜索会话 · @工作区 只搜一个工作区', 'aria-label': '搜索未归档的会话，@ 开头按工作区筛选',
          onChange: function (event) { setQuery(event.target.value); setIndex(0); },
          onKeyDown: onKey,
        }),
        h('kbd', { className: 'dsr-palette__hint', key: 'esc' }, 'Esc'),
      ]),
      suggestions.length > 0 ? h('div', { className: 'dsr-palette__scopes', key: 'scopes', role: 'group', 'aria-label': '工作区' }, [
        h('span', { className: 'dsr-palette__scopeslabel', key: 'label' }, '工作区'),
        suggestions.map(function (item) {
          return h('button', {
            type: 'button', key: 'scope-' + item.name, className: 'dsr-palette__scope',
            title: item.name + ' · ' + item.count + ' 个会话 · Tab 补全',
            // Keep the caret in the field: the click is a completion, not a move.
            onMouseDown: function (event) { event.preventDefault(); },
            onClick: function () { complete(item.name); },
          }, [
            h('span', { className: 'dsr-palette__scopename', key: 'n' }, item.name),
            h('span', { className: 'dsr-palette__scopecount', key: 'c' }, String(item.count)),
          ]);
        }),
      ]) : null,
      h('div', { className: 'dsr-palette__list', key: 'list', ref: rowsRef, role: 'listbox', 'aria-label': '匹配的会话' }, shown.length === 0
        ? h('p', { className: 'dsr-palette__empty', key: 'empty' }, emptyText)
        : shown.map(function (entry, position) {
          const selected = position === active;
          // When the words only hit the session's current action or state, show
          // that instead of the workspace — otherwise the row gives no clue why
          // it matched at all.
          const actionHit = paletteWhyHit(entry, parts.typed);
          const meta = actionHit
            ? [wsStatus(entry), wsAction(entry)]
            : [wsWorkspace(entry), wsStatus(entry), wsAgo(entry.updatedAt, now)];
          return h('button', {
            type: 'button', key: 'row-' + entry.id, role: 'option',
            className: cx('dsr-palette__row', selected && 'is-active'),
            'aria-selected': selected ? 'true' : 'false',
            'data-active': selected ? 'true' : 'false',
            'data-session': entry.id,
            'data-ring': wsRing(entry),
            title: wsTitle(entry, entry.id) + ' · ' + wsStatus(entry),
            onPointerEnter: function () { setIndex(position); },
            onClick: function () { pick(entry.id); },
          }, [
            h('span', { className: 'dsr-palette__mark', key: 'mark', 'data-tone': wsTone(entry) }, wsMark(entry, entry.id)),
            h('span', { className: 'dsr-palette__body', key: 'body' }, [
              h('span', { className: 'dsr-palette__title', key: 'title' }, [
                h('span', { key: 't' }, wsTitle(entry, entry.id)),
                entry.pinned === true ? h('span', { className: 'dsr-palette__tag', key: 'pin', title: '已固定在标签栏' }, h(Icon, { name: 'pin-filled', size: 8 })) : null,
                entry.id === state.currentId ? h('span', { className: 'dsr-palette__tag is-current', key: 'cur' }, '当前') : null,
              ]),
              h('span', { className: 'dsr-palette__meta', key: 'meta' }, meta.filter(Boolean).join(' · ')),
            ]),
            h('span', { className: 'dsr-palette__enter', key: 'enter', 'aria-hidden': 'true' }, selected ? '↵' : ''),
          ]);
        })),
      h('footer', { className: 'dsr-palette__foot', key: 'foot' }, [
        h('span', { className: 'dsr-palette__footleft', key: 'left' }, [
          parts.scope !== '' ? h('span', { className: 'dsr-palette__footscope', key: 'scope', title: '只在这个工作区里搜' }, '@' + parts.scope) : null,
          h('span', { key: 'count' }, rows.length === 0
            ? '0 个匹配'
            : rows.length > shown.length ? rows.length + ' 个匹配 · 显示前 ' + shown.length + ' 个' : rows.length + ' 个匹配'),
        ]),
        h('span', { className: 'dsr-palette__keys', key: 'keys' }, [
          suggestions.length > 0 ? h(Fragment, { key: 'tab' }, [h('kbd', { key: 'tabk' }, 'Tab'), ' 补全 · ']) : null,
          h('kbd', { key: 'a' }, '↑↓'), ' 选择 · ', h('kbd', { key: 'b' }, 'Enter'), ' 打开 · ', h('kbd', { key: 'c' }, 'Esc'), ' 关闭',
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
      key: 'tabbar', icon: 'split', title: '顶部标签栏', sub: '固定会话排成浏览器标签',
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
      key: 'cols', icon: 'columns', title: '分屏列数', sub: '新分栏开在当前会话右边',
      children: h(WsSegmented, {
        label: '分屏列数', value: Number(prefs.splitColumns) || 0,
        options: [{ value: 0, label: '自动' }, { value: 2, label: '2' }, { value: 3, label: '3' }],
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
    h('p', { className: 'dsr-ws-keys', key: 'keys' }, [
      h('span', { className: 'dsr-ws-keys__group', key: 'a' }, [h('kbd', { key: 'k' }, 'Alt'), '+', h('kbd', { key: 'n' }, '1–6'), h('span', { key: 't' }, '聚焦')]),
      h('span', { className: 'dsr-ws-keys__group', key: 'b' }, [h('kbd', { key: 'k' }, 'Alt'), '+', h('kbd', { key: 'n' }, '[ ]'), h('span', { key: 't' }, '切换')]),
      h('span', { className: 'dsr-ws-keys__group', key: 'c' }, [h('kbd', { key: 'k' }, 'Alt'), '+', h('kbd', { key: 'n' }, '⇧S'), h('span', { key: 't' }, '分屏')]),
    ]),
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
