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
      else controller.focusPane(id);
      return;
    }
    if (id === currentId) return;
    controller.openSession(id);
  };
  const remove = function (id) {
    controller.togglePin(id);
  };
  const drop = function (targetId) {
    if (dragId === '' || dragId === targetId) return;
    const order = Array.isArray(state.pinnedIds) ? state.pinnedIds : [];
    const to = order.indexOf(targetId);
    if (to >= 0) controller.reorderPin(dragId, to);
  };
  const tabs = pinned.map(function (id, index) {
    const entry = wsEntry(state, id);
    if (entry === null) return null;
    const title = wsTitle(entry, id);
    const active = activeId === id && (splitView || currentId === id);
    const inSplit = Array.isArray(split.ids) && split.ids.includes(id);
    const tone = wsTone(entry);
    return h('div', {
      key: 'tab-' + id,
      className: cx('dsr-tabbar__tab', active && 'is-active', inSplit && split.open && 'is-split', overId === id && dragId !== id && 'is-over', dragId === id && 'is-dragging'),
      role: 'tab',
      tabIndex: 0,
      'aria-selected': active ? 'true' : 'false',
      'data-active': active ? 'true' : 'false',
      'data-tone': tone,
      title: title + ' · ' + wsStatus(entry) + (splitView ? ' · 点击聚焦这个分屏' : ' · 点击打开'),
      draggable: true,
      onDragStart: function (event) {
        setDragId(id);
        try { event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', id); } catch (error) { /* older webview */ }
      },
      onDragEnd: function () { setDragId(''); setOverId(''); },
      onDragOver: function (event) {
        if (dragId === '' || dragId === id) return;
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
      entry.running === true
        ? h('span', { className: 'dsr-tabbar__live', key: 'live', 'aria-hidden': 'true' })
        : h('span', { className: 'dsr-tabbar__dot', key: 'dot', 'data-tone': tone }),
      h('span', { className: 'dsr-tabbar__mark', key: 'mark' }, wsMark(entry, id)),
      h('span', { className: 'dsr-tabbar__label', key: 'label' }, title),
      entry.unread === true ? h('span', { className: 'dsr-tabbar__badge', key: 'badge', title: '有未读进展' }, '•') : null,
      inSplit && split.open ? h('span', { className: 'dsr-tabbar__splitmark', key: 'splitmark', title: '正在分屏监控' }, h(Icon, { name: 'split', size: 10 })) : null,
      h('button', {
        type: 'button', className: 'dsr-tabbar__close', key: 'close', tabIndex: -1,
        title: '取消固定「' + title + '」', 'aria-label': '取消固定 ' + title,
        onClick: function (event) { event.stopPropagation(); remove(id); },
      }, h(Icon, { name: 'close', size: 9 })),
    ]);
  });
  const working = wsLive(state).filter(entry => entry.running === true).length;
  return h('div', { className: 'dsr-tabbar', role: 'navigation', 'aria-label': '固定会话标签栏' }, [
    h('button', {
      type: 'button', key: 'brand', className: 'dsr-tabbar__brand',
      title: '打开会话雷达', 'aria-label': '打开会话雷达',
      onClick: function () { controller.openOverview(); },
    }, h(RadarPanelIcon, { size: 15 })),
    h('div', { className: 'dsr-tabbar__list', key: 'list', ref: listRef, role: 'tablist', 'aria-label': '固定会话' }, [
      tabs.length === 0
        ? h('span', { className: 'dsr-tabbar__empty', key: 'empty' }, '固定会话到这里')
        : tabs,
      h('button', {
        type: 'button', key: 'add', className: cx('dsr-tabbar__add', picker && 'is-open'),
        title: '固定一个会话', 'aria-label': '固定一个会话',
        onClick: function () { setPicker(!picker); },
      }, h(Icon, { name: 'plus', size: 11 })),
    ]),
    h('div', { className: 'dsr-tabbar__right', key: 'right' }, [
      working > 0 ? h('span', { className: 'dsr-tabbar__working', key: 'work', title: working + ' 个会话正在运行' }, h('i', { className: 'dsr-tabbar__pulse', 'aria-hidden': 'true' }), String(working)) : null,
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

function DockFab(props) {
  const controller = props.controller;
  const state = useRadar(controller);
  const prefs = state.prefs || {};
  if (prefs.tabBar !== false || prefs.dockOpen === true) return null;
  return h('button', {
    type: 'button', className: 'dsr-dockfab',
    title: '打开会话坞', 'aria-label': '打开会话坞',
    onClick: function () { controller.setDockOpen(true); },
  }, h(Icon, { name: 'dock', size: 15 }));
}

/* ---- right dock ----------------------------------------------------------- */

function WsSwitch(props) {
  const on = props.checked === true;
  return h('label', { className: cx('dsr-ws-switch', on && 'is-on', props.disabled && 'is-disabled'), title: props.title || '' }, [
    h('input', {
      type: 'checkbox', checked: on, disabled: props.disabled === true,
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

function WsPinRow(props) {
  const entry = props.entry;
  const state = props.state;
  const controller = props.controller;
  const split = state.split || {};
  const now = props.now;
  const inSplit = Array.isArray(split.ids) && split.ids.includes(entry.id);
  return h('div', {
    className: cx('dsr-ws-row', state.currentId === entry.id && 'is-current', props.dragging && 'is-dragging', props.over && 'is-over'),
    draggable: true,
    onDragStart: props.onDragStart,
    onDragEnd: props.onDragEnd,
    onDragOver: props.onDragOver,
    onDragLeave: props.onDragLeave,
    onDrop: props.onDrop,
  }, [
    h('span', { className: 'dsr-ws-row__handle', key: 'handle', title: '拖动调整标签顺序', 'aria-hidden': 'true' }, h(Icon, { name: 'menu', size: 10 })),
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
        type: 'button', className: 'dsr-ws-icon', title: '取消固定', 'aria-label': '取消固定 ' + wsTitle(entry, entry.id),
        onClick: function () { controller.togglePin(entry.id); },
      }, h(Icon, { name: 'pin-filled', size: 11 })),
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
  const [tab, setTab] = useState('pinned');
  const [dragId, setDragId] = useState('');
  const [overId, setOverId] = useState('');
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
  const resize = function (event) {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = width;
    const move = function (moveEvent) {
      controller.setDockWidth(startWidth + (startX - moveEvent.clientX));
    };
    const up = function () {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  if (!open) return null;
  const paneIds = Array.isArray(split.ids) ? split.ids : [];
  const drop = function (targetId) {
    if (dragId === '' || dragId === targetId) return;
    const to = pinned.indexOf(targetId);
    if (to >= 0) controller.reorderPin(dragId, to);
  };
  return h('aside', { className: 'dsr-ws-dock', ref: ref, 'aria-label': '会话坞' }, [
    h('div', { className: 'dsr-ws-dock__resize', key: 'resize', role: 'separator', 'aria-orientation': 'vertical', title: '拖动调整宽度', onPointerDown: resize }),
    h('header', { className: 'dsr-ws-dock__head', key: 'head' }, [
      h('span', { className: 'dsr-ws-dock__mark', key: 'mark' }, h(Icon, { name: 'dock', size: 15 })),
      h('div', { className: 'dsr-ws-dock__copy', key: 'copy' }, [
        h('h2', { className: 'dsr-ws-dock__title', key: 't' }, '会话坞'),
        h('p', { className: 'dsr-ws-dock__sub', key: 's' }, [pinned.length + ' 个固定', paneIds.length > 0 ? paneIds.length + ' 个分屏' : '', archived.length > 0 ? archived.length + ' 个归档' : ''].filter(Boolean).join(' · ')),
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
      { value: 'pinned', label: '固定', count: pinned.length },
      { value: 'split', label: '分屏', count: paneIds.length },
      { value: 'archive', label: '归档', count: archived.length },
    ].map(function (item) {
      return h('button', {
        type: 'button', key: item.value, role: 'tab', 'aria-selected': tab === item.value,
        className: cx('dsr-ws-dock__tab', tab === item.value && 'is-active'),
        onClick: function () { setTab(item.value); },
      }, [h('span', { key: 'l' }, item.label), h('span', { className: 'dsr-ws-dock__tabcount', key: 'c' }, String(item.count))]);
    })),
    h('div', { className: 'dsr-ws-dock__body', key: 'body' }, (function () {
      if (tab === 'pinned') {
        return [
          h('div', { className: 'dsr-ws-sectionhead', key: 'head' }, [
            h('span', { className: 'dsr-ws-sectionhead__title', key: 't' }, '固定会话'),
            h('span', { className: 'dsr-ws-sectionhead__hint', key: 'h' }, '拖动排序'),
          ]),
          pinned.length === 0
            ? h('div', { className: 'dsr-ws-empty', key: 'empty' }, [
              h('span', { className: 'dsr-ws-empty__glyph', key: 'g' }, h(Icon, { name: 'pin', size: 18 })),
              h('p', { className: 'dsr-ws-empty__title', key: 't' }, '还没有固定会话'),
              h('p', { className: 'dsr-ws-empty__text', key: 'x' }, '点雷达里的图钉，或用顶部标签栏的 + 添加。'),
              h('button', { type: 'button', className: 'dsr-ws-primary', key: 'b', onClick: function () { controller.openOverview(); } }, '去雷达挑一个'),
            ])
            : pinned.map(function (id) {
              const entry = wsEntry(state, id);
              if (entry === null) return null;
              return h(WsPinRow, {
                key: 'pin-' + id, entry: entry, state: state, controller: controller, now: now,
                dragging: dragId === id, over: overId === id && dragId !== id,
                onDragStart: function () { setDragId(id); },
                onDragEnd: function () { setDragId(''); setOverId(''); },
                onDragOver: function (event) { if (dragId === '' || dragId === id) return; event.preventDefault(); setOverId(id); },
                onDragLeave: function () { setOverId(''); },
                onDrop: function (event) { event.preventDefault(); drop(id); setDragId(''); setOverId(''); },
              });
            }),
        ];
      }
      if (tab === 'split') {
        return [
          h('div', { className: 'dsr-ws-sectionhead', key: 'head' }, [
            h('span', { className: 'dsr-ws-sectionhead__title', key: 't' }, '分屏监控'),
            h('span', { className: 'dsr-ws-sectionhead__hint', key: 'h' }, paneIds.length + ' / ' + WS_MAX_PANES),
          ]),
          h('div', { className: 'dsr-ws-splitctl', key: 'ctl' }, [
            h('div', { className: 'dsr-ws-splitctl__row', key: 'row' }, [
              h('span', { className: 'dsr-ws-splitctl__label', key: 'l' }, '列数'),
              h(WsSegmented, {
                key: 'cols', label: '分屏列数', value: Number(split.columns) || 0,
                options: [{ value: 0, label: '自动', title: '按窗格数量自动排布' }, { value: 2, label: '2 列' }, { value: 3, label: '3 列' }],
                onChange: function (value) { controller.setSplitColumns(value); },
              }),
            ]),
            h('div', { className: 'dsr-ws-splitctl__row', key: 'buttons' }, [
              h('button', {
                type: 'button', className: 'dsr-ws-primary', key: 'open',
                onClick: function () { controller.showSplit(); },
              }, split.open ? '进入分屏面板' : '用固定会话开始分屏'),
              h('button', {
                type: 'button', className: 'dsr-ws-ghost', key: 'add',
                disabled: !state.currentId || paneIds.includes(state.currentId) || paneIds.length >= WS_MAX_PANES,
                title: '把当前正在看的会话加进分屏',
                onClick: function () { if (state.currentId) controller.addToSplit(state.currentId); },
              }, '加入当前'),
            ]),
          ]),
          paneIds.length === 0
            ? h('div', { className: 'dsr-ws-empty', key: 'empty' }, [
              h('span', { className: 'dsr-ws-empty__glyph', key: 'g' }, h(Icon, { name: 'split', size: 18 })),
              h('p', { className: 'dsr-ws-empty__title', key: 't' }, '分屏是空的'),
              h('p', { className: 'dsr-ws-empty__text', key: 'x' }, '窗格即完整会话，可以直接继续对话、批准操作。'),
              h('button', { type: 'button', className: 'dsr-ws-primary', key: 'b', onClick: function () { controller.showSplit(); } }, '开始分屏'),
            ])
            : paneIds.map(function (id, index) {
              const entry = wsEntry(state, id);
              if (entry === null) return null;
              const focused = split.focusId === id;
              return h('div', { className: cx('dsr-ws-pane-row', focused && 'is-focus'), key: 'pane-' + id }, [
                h('span', { className: 'dsr-ws-pane-row__index', key: 'i' }, String(index + 1)),
                h('span', { className: 'dsr-ws-pane-row__dot', 'data-tone': wsTone(entry), key: 'dot' }),
                h('button', {
                  type: 'button', className: 'dsr-ws-pane-row__main', key: 'main',
                  title: '在分屏里聚焦 ' + wsTitle(entry, id),
                  onClick: function () { controller.focusPane(id); controller.showSplit(); },
                }, [
                  h('span', { className: 'dsr-ws-pane-row__title', key: 't' }, wsTitle(entry, id)),
                  h('span', { className: 'dsr-ws-pane-row__meta', key: 'm' }, [wsStatus(entry), split.solo === id ? '单屏' : '', wsAgo(entry.updatedAt, now)].filter(Boolean).join(' · ')),
                ]),
                h('button', {
                  type: 'button', className: cx('dsr-ws-icon', split.solo === id && 'is-active'),
                  title: split.solo === id ? '恢复全部窗格' : '只看这一个窗格',
                  onClick: function () { controller.toggleSolo(id); },
                }, h(Icon, { name: split.solo === id ? 'compress' : 'expand', size: 11 })),
                h('button', {
                  type: 'button', className: 'dsr-ws-icon is-danger', title: '移出分屏',
                  onClick: function () { controller.removeFromSplit(id); },
                }, h(Icon, { name: 'close', size: 10 })),
              ]);
            }),
          paneIds.length > 0 ? h('div', { className: 'dsr-ws-splitfoot', key: 'foot' }, [
            h('span', { key: 'hint' }, [h('kbd', { key: 'k' }, 'Alt'), ' + ', h('kbd', { key: 'n' }, '1–6'), ' 聚焦窗格']),
            h('button', { type: 'button', className: 'dsr-ws-link', key: 'close', onClick: function () { controller.closeSplit(); } }, '关闭分屏'),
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
          ? h('div', { className: 'dsr-ws-empty', key: 'empty' }, [
            h('span', { className: 'dsr-ws-empty__glyph', key: 'g' }, h(Icon, { name: 'archive', size: 18 })),
            h('p', { className: 'dsr-ws-empty__title', key: 't' }, '归档是空的'),
            h('p', { className: 'dsr-ws-empty__text', key: 'x' }, '沉默会话会按期限自动收进来。'),
          ])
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
    })()),
    h('footer', { className: 'dsr-ws-dock__foot', key: 'foot' }, [
      h('span', { className: 'dsr-ws-dock__foottext', key: 't' }, '30 分钟检查一次 · 运行中的会话不动'),
      h('button', { type: 'button', className: 'dsr-ws-link', key: 'radar', onClick: function () { controller.openOverview(); } }, '打开雷达'),
    ]),
  ]);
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
 * The real conversation, not a telemetry copy: the host's `main.conversation`
 * occupant is rendered behind an explicit SessionProvider, so every pane has
 * the composer, tool cards, approvals and message stream of a normal session.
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
  return h(props.SessionProvider, { session: sessionState.reference }, h('div', { className: 'dsr-split-pane__slot' }, props.renderSlot('main.conversation', {})));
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
    if (focused && !wasFocused.current && typing && paneRef.current) {
      const timer = setTimeout(function () {
        const input = paneRef.current && paneRef.current.querySelector('textarea, [contenteditable="true"]');
        if (input && typeof input.focus === 'function') input.focus({ preventScroll: true });
      }, 0);
      wasFocused.current = true;
      return function () { clearTimeout(timer); };
    }
    wasFocused.current = focused;
    return undefined;
  }, [focused]);
  const turns = props.turns;
  const added = props.added;
  const removed = props.removed;
  const tone = wsTone(entry);
  const live = props.live;
  const canLive = live && typeof live.renderSlot === 'function' && typeof live.SessionProvider === 'function';
  const mark = wsMark(entry, id);
  const fallbackFeed = h('div', { className: 'dsr-split-pane__feed', key: 'feed' }, turns.length === 0
    ? h('div', { className: 'dsr-split-pane__empty', key: 'empty' }, [
      h(Icon, { name: 'turn', size: 15, key: 'i' }),
      h('p', { key: 't' }, entry.running === true ? '这一轮还没有记录到完整轮次，先看上面的实时动作。' : '还没有读到这个会话的轮次。'),
      h('button', { type: 'button', className: 'dsr-ws-link', key: 'b', onClick: function (event) { event.stopPropagation(); controller.ensureRounds(id, { force: true }); } }, '重新读取'),
    ])
    : turns.slice(-(solo ? 6 : 3)).reverse().map(function (turn) { return h(WsTurnPreview, { key: 'turn-' + turn.index, turn: turn }); }));
  return h('article', {
    ref: paneRef,
    'data-dsr-pane': id,
    className: cx('dsr-split-pane', focused && 'is-focused', solo && 'is-solo', entry.running === true && 'is-running'),
    tabIndex: 0,
    'aria-label': wsTitle(entry, id) + ' 的分屏',
    onMouseDown: function () { if (!focused) controller.focusPane(id); },
    onKeyDown: function (event) {
      if (event.key === 'Escape' && focused && event.target === event.currentTarget) { event.preventDefault(); controller.hideSplit(); }
    },
  }, [
    h('header', {
      className: 'dsr-split-pane__top',
      key: 'top',
      onDoubleClick: function () { controller.openSession(id); },
      title: '双击进入这个会话',
    }, [
      h('span', { className: 'dsr-split-pane__index', key: 'idx', title: 'Alt + ' + props.index + ' 聚焦这个窗格' }, String(props.index)),
      h('span', { className: 'dsr-split-pane__mark', 'data-tone': tone, key: 'mark' }, mark),
      h('div', { className: 'dsr-split-pane__copy', key: 'copy' }, [
        h('h3', { className: 'dsr-split-pane__title', key: 't', title: wsTitle(entry, id) }, wsTitle(entry, id)),
        h('p', { className: 'dsr-split-pane__sub', key: 's' }, [
          h('span', { className: 'dsr-split-pane__dot', 'data-tone': tone, key: 'd' }),
          h('span', { className: 'dsr-split-pane__ws', key: 'w' }, wsWorkspace(entry)),
        ]),
      ]),
      h('div', { className: 'dsr-split-pane__acts', key: 'acts' }, [
        h('button', {
          type: 'button', className: cx('dsr-ws-icon is-lg', solo && 'is-active'),
          title: solo ? '恢复全部窗格' : '只看这个窗格', 'aria-label': solo ? '恢复全部窗格' : '只看这个窗格',
          onClick: function (event) { event.stopPropagation(); controller.toggleSolo(id); },
        }, h(Icon, { name: solo ? 'compress' : 'expand', size: 12 })),
        h('button', {
          type: 'button', className: 'dsr-ws-icon is-lg', title: '在右侧打开这一支的会话树', 'aria-label': '打开会话树',
          onClick: function (event) { event.stopPropagation(); controller.openTreeIn(id, { keepView: true }); },
        }, h(Icon, { name: 'branch', size: 12 })),
        h('button', {
          type: 'button', className: 'dsr-ws-icon is-lg', title: '进入这个会话', 'aria-label': '进入这个会话',
          onClick: function (event) { event.stopPropagation(); controller.openSession(id); },
        }, h(Icon, { name: 'arrow-right', size: 12 })),
        h('button', {
          type: 'button', className: 'dsr-ws-icon is-lg', title: '移出分屏', 'aria-label': '移出分屏',
          onClick: function (event) { event.stopPropagation(); controller.removeFromSplit(id); },
        }, h(Icon, { name: 'close', size: 10 })),
      ]),
    ]),
    h('div', { className: 'dsr-split-pane__status', key: 'status' }, [
      h(Icon, { name: entry.running === true ? 'tool' : entry.status === 'approval' || entry.status === 'question' ? 'approval' : 'turn', size: 10, key: 'i' }),
      h('span', { className: 'dsr-split-pane__statuslabel', key: 't' }, wsAction(entry)),
      entry.stalled === true
        ? h('span', { className: 'dsr-split-pane__stalled', key: 's', title: '工具调用或静默超过安全区间' }, h(Icon, { name: 'warning', size: 10 }))
        : null,
      h(PaneClock, { ms: entry.turnTimeMs, running: entry.running === true, key: 'clock' }),
    ]),
    h('div', { className: 'dsr-split-pane__metrics', key: 'metrics' }, [
      h('span', { key: 'turn', title: '轮次' }, [h(Icon, { name: 'turn', size: 9, key: 'i' }), h('strong', { key: 'v' }, String(turns.length > 0 ? turns.length : (Number(entry.turn) || 0)))]),
      h('span', { key: 'tok', title: 'Token 用量' }, [h(Icon, { name: 'spark', size: 9, key: 'i' }), h('strong', { key: 'v' }, formatTokens(entry.tokenTotal || 0))]),
      added > 0 ? h('span', { className: 'is-add', key: 'add', title: '累计新增行' }, '+' + added) : null,
      removed > 0 ? h('span', { className: 'is-del', key: 'del', title: '累计删除行' }, '−' + removed) : null,
    ]),
    h('div', { className: 'dsr-split-pane__body', key: 'body' }, canLive
      ? h(WsLiveBoundary, { key: 'live-boundary' }, h(WsLiveConversation, { controller: controller, id: id, renderSlot: live.renderSlot, SessionProvider: live.SessionProvider }))
      : fallbackFeed),
  ]);
}, function (a, b) {
  return a.id === b.id && a.entry === b.entry && a.turns === b.turns
    && a.added === b.added && a.removed === b.removed
    && a.focused === b.focused && a.solo === b.solo && a.index === b.index && a.live === b.live;
});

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
  const [picker, setPicker] = useState(false);
  // Diffs and round lists are derived once per snapshot, never once per second.
  const panes = useMemo(function () {
    const out = [];
    for (const id of ids) {
      const entry = wsEntry(state, id);
      if (entry === null) continue;
      const turns = wsTurnList(state, id);
      let added = 0;
      let removed = 0;
      for (const turn of turns) {
        if (turn.diff) { added += Number(turn.diff.added) || 0; removed += Number(turn.diff.removed) || 0; }
      }
      out.push({ id: id, entry: entry, turns: turns, added: added, removed: removed });
    }
    return out;
  }, [state.entries, state.archivedEntries, state.tree, ids.join('|')]);
  const anyRunning = panes.some(function (pane) { return pane.entry.running === true; });
  const visible = split.solo !== '' && ids.includes(split.solo) ? panes.filter(function (pane) { return pane.id === split.solo; }) : panes;
  const columns = visible.length > 1 ? splitColumns(visible.length, Number(split.columns) || 0) : 1;
  const pinned = Array.isArray(state.pinnedIds) ? state.pinnedIds : [];
  const addable = pinned.filter(function (id) { return !ids.includes(id); });
  const recent = useMemo(function () {
    return wsLive(state)
      .filter(function (entry) { return !ids.includes(entry.id); })
      .sort(function (a, b) { return (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0); })
      .slice(0, 8);
  }, [state.entries, ids.join('|')]);
  if (ids.length === 0) {
    return h('section', { className: 'dsr-split dsr-split--empty' }, [
      h('div', { className: 'dsr-split-empty' }, [
        h('span', { className: 'dsr-split-empty__glyph', key: 'g' }, h(Icon, { name: 'split', size: 26 })),
        h('h1', { className: 'dsr-split-empty__title', key: 't' }, '分屏监控'),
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
  return h('section', { className: 'dsr-split' }, [
    h('header', { className: 'dsr-split__head', key: 'head' }, [
      h('div', { className: 'dsr-split__headcopy', key: 'copy' }, [
        h('h1', { className: 'dsr-split__title', key: 't' }, [h(Icon, { name: 'split', size: 15, key: 'i' }), h('span', { key: 'x' }, '分屏监控')]),
        h('p', { className: 'dsr-split__sub', key: 's' }, [
          visible.length + ' 个会话',
          anyRunning ? '实时刷新' : '静默中',
          split.solo !== '' ? '单屏' : '',
        ].filter(Boolean).join(' · ')),
      ]),
      h('div', { className: 'dsr-split__tools', key: 'tools' }, [
        h('div', { className: 'dsr-split__nav', key: 'nav', role: 'group', 'aria-label': '窗格聚焦' }, visible.map(function (pane, position) {
          return h('button', {
            type: 'button', key: 'nav-' + pane.id,
            className: cx('dsr-split__navdot', split.focusId === pane.id && 'is-focused'),
            'data-tone': wsTone(pane.entry),
            title: '聚焦 ' + wsTitle(pane.entry, pane.id) + ' · Alt+' + (position + 1),
            'aria-label': '聚焦第 ' + (position + 1) + ' 个窗格',
            onClick: function () { controller.focusPane(pane.id); },
          }, String(position + 1));
        })),
        h(WsSegmented, {
          key: 'cols', label: '分屏列数', value: Number(split.columns) || 0,
          options: [{ value: 0, label: '自动', title: '按窗格数量自动排布' }, { value: 2, label: '2' }, { value: 3, label: '3' }],
          onChange: function (value) { controller.setSplitColumns(value); },
        }),
        h('div', { className: 'dsr-split__addwrap', key: 'add' }, [
          h('button', {
            type: 'button', className: cx('dsr-ws-ghost is-icon', picker && 'is-active'),
            title: '把另一个会话加进分屏', 'aria-label': '添加会话到分屏', 'aria-expanded': picker ? 'true' : 'false',
            onClick: function () { setPicker(!picker); },
          }, h(Icon, { name: picker ? 'close' : 'plus', size: 11 })),
          picker ? h('div', { className: 'dsr-split__picker', key: 'picker' }, [
            addable.length > 0 ? h('div', { className: 'dsr-split__pickgroup', key: 'pins' }, [
              h('span', { className: 'dsr-split__picklabel', key: 'l' }, '固定会话'),
              addable.map(function (id) {
                const entry = wsEntry(state, id);
                if (entry === null) return null;
                return h('button', {
                  type: 'button', key: id, className: 'dsr-split__pickrow',
                  title: wsTitle(entry, id),
                  onClick: function () { controller.addToSplit(id); setPicker(false); },
                }, [h('span', { className: 'dsr-split__pickmark', key: 'm' }, wsMark(entry, id)), h('span', { key: 't' }, wsTitle(entry, id)), h(Icon, { name: 'plus', size: 10, key: 'i' })]);
              }),
            ]) : null,
            recent.length > 0 ? h('div', { className: 'dsr-split__pickgroup', key: 'recent' }, [
              h('span', { className: 'dsr-split__picklabel', key: 'l' }, '最近会话'),
              recent.map(function (entry) {
                return h('button', {
                  type: 'button', key: entry.id, className: 'dsr-split__pickrow',
                  title: wsTitle(entry, entry.id) + ' · ' + wsStatus(entry),
                  onClick: function () { controller.addToSplit(entry.id); setPicker(false); },
                }, [h('span', { className: 'dsr-split__pickmark', key: 'm' }, wsMark(entry, entry.id)), h('span', { key: 't' }, wsTitle(entry, entry.id)), h('span', { className: 'dsr-split__pickmeta', key: 'x' }, wsStatus(entry))]);
              }),
            ]) : null,
            addable.length === 0 && recent.length === 0 ? h('p', { className: 'dsr-split__pickempty' }, '没有可以加入的会话了。') : null,
          ]) : null,
        ]),
        h('button', {
          type: 'button', className: 'dsr-ws-ghost is-icon',
          title: '收起分屏，保留这些窗格', 'aria-label': '收起分屏',
          onClick: function () { controller.hideSplit(); },
        }, h(Icon, { name: 'arrow-left', size: 12 })),
      ]),
    ]),
    h('div', {
      className: cx('dsr-split__grid', split.solo !== '' && 'is-solo'),
      key: 'grid',
      style: { '--dsr-split-cols': String(columns) },
    }, visible.map(function (pane, position) {
      return h(SplitPane, {
        key: 'pane-' + pane.id,
        id: pane.id,
        entry: pane.entry,
        turns: pane.turns,
        added: pane.added,
        removed: pane.removed,
        index: position + 1,
        focused: split.focusId === pane.id,
        solo: split.solo === pane.id,
        controller: controller,
        live: props.live,
      });
    })),
    h('footer', { className: 'dsr-split__foot', key: 'foot' }, [
      h('span', { className: 'dsr-split__hints', key: 'hint' }, [
        h('kbd', { key: 'a' }, 'Alt'), h('span', { key: 'b' }, '+'), h('kbd', { key: 'c' }, '[ ]'), h('span', { key: 'd' }, '切换聚焦'),
        h('kbd', { key: 'e' }, 'Alt'), h('span', { key: 'f' }, '+'), h('kbd', { key: 'g' }, '1–6'), h('span', { key: 'h' }, '直达窗格'),
      ]),
      h('div', { className: 'dsr-split__footacts', key: 'acts' }, [
        split.solo !== '' ? h('button', { type: 'button', className: 'dsr-ws-link', key: 'solo', onClick: function () { controller.toggleSolo(split.solo); } }, '恢复全部窗格') : null,
        h('button', { type: 'button', className: 'dsr-ws-link is-danger', key: 'close', onClick: function () { controller.closeSplit(); } }, '关闭分屏'),
      ]),
    ]),
  ]);
}

/* ---- rewind dialog -------------------------------------------------------- */

function RollbackDialog(props) {
  const controller = props.controller;
  const state = useRadar(controller);
  const rollback = state.ui.rollback || { status: 'idle' };
  const [revert, setRevert] = useState(false);
  const [details, setDetails] = useState(true);
  const status = rollback.status || 'idle';
  useEffect(function () {
    setRevert(rollback.revertFiles === true);
  }, [rollback.status, rollback.sessionId, rollback.turnIndex]);
  useEffect(function () {
    if (status === 'idle') return undefined;
    const onKey = function (event) {
      if (event.key !== 'Escape' || status === 'running') return;
      event.preventDefault();
      controller.clearRollback();
    };
    document.addEventListener('keydown', onKey, true);
    return function () { document.removeEventListener('keydown', onKey, true); };
  }, [status, controller]);
  if (status === 'idle') return null;
  const summary = rollback.summary || {};
  const files = Array.isArray(summary.files) ? summary.files : [];
  const skipped = Array.isArray(summary.skipped) ? summary.skipped : [];
  const observed = Array.isArray(summary.observed) ? summary.observed : [];
  const warnings = Array.isArray(summary.warnings) ? summary.warnings : [];
  const entry = wsEntry(state, rollback.sessionId);
  const title = wsTitle(entry, rollback.sessionId);
  const canRevert = (Number(summary.opCount) || 0) > 0;
  const confirm = function () {
    if (status === 'running') return;
    controller.rollbackToRound(rollback.sessionId, rollback.turnIndex, { revertFiles: canRevert && revert });
  };
  const failed = rollback.report && Array.isArray(rollback.report.results) ? rollback.report.results.filter(function (item) { return item && item.ok === false; }) : [];
  return h('div', { className: 'dsr-rollback', role: 'presentation', onMouseDown: function (event) { if (event.target === event.currentTarget && status !== 'running') controller.clearRollback(); } }, [
    h('div', { className: 'dsr-rollback__panel', role: 'dialog', 'aria-modal': 'true', 'aria-label': '回退到某一轮' }, [
      h('header', { className: 'dsr-rollback__head', key: 'head' }, [
        h('span', { className: cx('dsr-rollback__mark', 'is-' + status), key: 'mark' }, h(Icon, { name: status === 'done' ? 'check' : 'undo', size: 16 })),
        h('div', { className: 'dsr-rollback__copy', key: 'copy' }, [
          h('h2', { className: 'dsr-rollback__title', key: 't' }, status === 'done' ? '已经切到新的分支' : status === 'confirm' ? '回退到第 ' + rollback.turnIndex + ' 轮' : status === 'running' ? '正在回退…' : '回退没有完成'),
          h('p', { className: 'dsr-rollback__sub', key: 's', title: title }, status === 'confirm' ? '会话：' + title + ' · 原会话不会被改写，会从这一轮末尾切出一条新分支。' : status === 'done' ? '原会话保持原样，新的分支已经打开。' : status === 'running' ? '先分叉会话，再按相反顺序写回文件。' : '看看下面的原因，再决定怎么处理。'),
        ]),
        status !== 'running' ? h('button', { type: 'button', className: 'dsr-ws-icon is-lg', key: 'close', title: '关闭', onClick: function () { controller.clearRollback(); } }, h(Icon, { name: 'close', size: 12 })) : null,
      ]),
      status === 'confirm' ? h('div', { className: 'dsr-rollback__body', key: 'body' }, [
        h('div', { className: 'dsr-rollback__flow', key: 'flow' }, [
          h('div', { className: 'dsr-rollback__stop', key: 'a' }, [h('span', { className: 'dsr-rollback__stopmark', key: 'm' }, String(rollback.turnIndex)), h('span', { key: 't' }, '第 ' + rollback.turnIndex + ' 轮结束')]),
          h('span', { className: 'dsr-rollback__arrow', key: 'arrow', 'aria-hidden': 'true' }, '→'),
          h('div', { className: 'dsr-rollback__stop is-new', key: 'b' }, [h('span', { className: 'dsr-rollback__stopmark', key: 'm' }, h(Icon, { name: 'branch', size: 12 })), h('span', { key: 't' }, '新分支')]),
        ]),
        h('label', { className: cx('dsr-rollback__check', canRevert ? '' : 'is-disabled'), key: 'check' }, [
          h('input', {
            type: 'checkbox', checked: canRevert && revert, disabled: !canRevert,
            onChange: function (event) { setRevert(event.target.checked); },
          }),
          h('span', { className: 'dsr-rollback__checkbox', key: 'box' }, h(Icon, { name: 'check', size: 10 })),
          h('span', { className: 'dsr-rollback__checkcopy', key: 'copy' }, [
            h('strong', { key: 't' }, canRevert ? '同时把工作区文件回退到这一轮结束时' : '这一轮之后没有可自动回退的文件改动'),
            h('span', { key: 's' }, canRevert ? '会按相反顺序撤销 ' + summary.opCount + ' 处写入/替换，原文件先备份到临时目录；不能自动反解的改动会列在下面。' : '只切出新分支，磁盘上的文件保持现在的样子。'),
          ]),
        ]),
        files.length > 0 ? h('div', { className: 'dsr-rollback__files', key: 'files' }, [
          h('button', { type: 'button', className: 'dsr-rollback__fileshead', key: 'h', onClick: function () { setDetails(!details); }, 'aria-expanded': details ? 'true' : 'false' }, [
            h(Icon, { name: details ? 'chevron-down' : 'chevron-right', size: 10, key: 'i' }),
            h('span', { key: 't' }, files.filter(function (file) { return file.revertible !== false; }).length + ' / ' + files.length + ' 个文件可写回'),
            h('span', { className: 'dsr-rollback__plus', key: 'p' }, '+' + files.reduce(function (sum, f) { return sum + (Number(f.added) || 0); }, 0)),
            h('span', { className: 'dsr-rollback__minus', key: 'm' }, '−' + files.reduce(function (sum, f) { return sum + (Number(f.removed) || 0); }, 0)),
          ]),
          details ? h('div', { className: 'dsr-rollback__filelist', key: 'list' }, files.slice(0, 40).map(function (file) {
            return h('div', { className: 'dsr-rollback__file', key: file.path }, [
              h(Icon, { name: 'file', size: 10, key: 'i' }),
              h('span', { className: 'dsr-rollback__filepath', key: 'p', title: file.path }, wsShortPath(file.path)),
              h('span', { className: 'dsr-rollback__filemeta', key: 'm' }, [
                '+' + (Number(file.added) || 0) + ' −' + (Number(file.removed) || 0),
                file.ops + ' 处',
                file.revertible === false ? (file.reason || '部分无法反解') : '',
              ].filter(Boolean).join(' · ')),
            ]);
          })) : null,
        ]) : null,
        warnings.length > 0 ? h('ul', { className: 'dsr-rollback__warnings', key: 'warn' }, warnings.map(function (text, index) {
          return h('li', { key: 'w' + index }, [h(Icon, { name: 'warning', size: 10, key: 'i' }), h('span', { key: 't' }, text)]);
        })) : null,
        skipped.length > 0 ? h('div', { className: 'dsr-rollback__skipped', key: 'skipped' }, [
          h('span', { className: 'dsr-rollback__skippedtitle', key: 't' }, '这些改动不能自动反解'),
          skipped.slice(0, 8).map(function (item) {
            return h('span', { className: 'dsr-rollback__skiprow', key: item.path + item.turn }, [h('code', { key: 'p' }, wsShortPath(item.path)), h('span', { key: 'r' }, item.reason)]);
          }),
        ]) : null,
        observed.length > 0 ? h('div', { className: 'dsr-rollback__skipped', key: 'observed' }, [
          h('span', { className: 'dsr-rollback__skippedtitle', key: 't' }, '命令 / 脚本改过、只能查看的文件'),
          observed.slice(0, 8).map(function (item) {
            return h('span', { className: 'dsr-rollback__skiprow', key: 'observed-' + item.path }, [h('code', { key: 'p' }, wsShortPath(item.path)), h('span', { key: 'r' }, '第 ' + item.turn + ' 轮 · 需要手动处理')]);
          }),
        ]) : null,
        h('div', { className: 'dsr-rollback__notice', key: 'notice' }, [
          h(Icon, { name: 'warning', size: 11, key: 'i' }),
          h('span', { key: 't' }, '文件回退直接改工作区。回退前会把原文件备份到系统临时目录，失败的那一处会跳过并报告。'),
        ]),
      ]) : null,
      status === 'running' ? h('div', { className: 'dsr-rollback__running', key: 'running' }, [
        h('span', { className: 'dsr-rollback__spinner', key: 'spinner' }),
        h('p', { key: 't' }, '正在从第 ' + rollback.turnIndex + ' 轮切出新分支' + (rollback.revertFiles ? '，并写回文件…' : '…')),
        h('span', { className: 'dsr-rollback__runninghint', key: 'h' }, '这一步不需要你操作，完成后会自动打开新分支。'),
      ]) : null,
      status === 'done' ? h('div', { className: 'dsr-rollback__body', key: 'done' }, [
        h('div', { className: 'dsr-rollback__result', key: 'result' }, [
          h('span', { className: 'dsr-rollback__resulticon', key: 'i' }, h(Icon, { name: 'check', size: 18 })),
          h('div', { key: 'copy' }, [
            h('strong', { key: 't' }, '新分支已从第 ' + rollback.turnIndex + ' 轮开始'),
            h('span', { key: 's' }, rollback.revertFiles ? (rollback.report && rollback.report.note ? rollback.report.note : '文件已经按相反顺序写回。') : '只有对话被切回，文件保持原样。'),
          ]),
        ]),
        rollback.report && rollback.report.backupDir ? h('p', { className: 'dsr-rollback__path', key: 'backup' }, [h(Icon, { name: 'folder', size: 10, key: 'i' }), h('span', { key: 't' }, '原文件备份：' + rollback.report.backupDir)]) : null,
        failed.length > 0 ? h('div', { className: 'dsr-rollback__failed', key: 'failed' }, failed.map(function (item) {
          return h('p', { key: item.path }, [h('code', { key: 'p' }, wsShortPath(item.path)), h('span', { key: 'r' }, item.reason || '写入失败')]);
        })) : null,
        rollback.childId ? h('div', { className: 'dsr-rollback__child', key: 'child' }, [h('span', { key: 'l' }, '新分支'), h('code', { key: 'i' }, rollback.childId)]) : null,
        h('div', { className: 'dsr-rollback__acts', key: 'acts' }, [
          rollback.childId ? h('button', { type: 'button', className: 'dsr-ws-primary', key: 'open', onClick: function () { controller.openSession(rollback.childId); controller.clearRollback(); } }, '打开新分支') : null,
          h('button', { type: 'button', className: 'dsr-ws-ghost', key: 'close', onClick: function () { controller.clearRollback(); } }, '完成'),
        ]),
      ]) : null,
      status === 'error' ? h('div', { className: 'dsr-rollback__body', key: 'error' }, [
        h('div', { className: 'dsr-rollback__errorbox', key: 'box' }, [h(Icon, { name: 'warning', size: 15, key: 'i' }), h('span', { key: 't' }, rollback.error || '回退失败')]),
        rollback.childId ? h('div', { className: 'dsr-rollback__child', key: 'child' }, [h('span', { key: 'l' }, '已经切出的分支'), h('code', { key: 'i' }, rollback.childId)]) : null,
        h('div', { className: 'dsr-rollback__acts', key: 'acts' }, [
          rollback.childId ? h('button', { type: 'button', className: 'dsr-ws-primary', key: 'open', onClick: function () { controller.openSession(rollback.childId); controller.clearRollback(); } }, '打开新分支') : null,
          h('button', { type: 'button', className: 'dsr-ws-ghost', key: 'close', onClick: function () { controller.clearRollback(); } }, '关闭'),
        ]),
      ]) : null,
      status === 'confirm' ? h('footer', { className: 'dsr-rollback__foot', key: 'foot' }, [
        h('span', { className: 'dsr-rollback__foothint', key: 'h' }, '原会话不会被改写，随时可以从树里回到它。'),
        h('div', { className: 'dsr-rollback__footacts', key: 'a' }, [
          h('button', { type: 'button', className: 'dsr-ws-ghost', key: 'cancel', onClick: function () { controller.clearRollback(); } }, '取消'),
          h('button', { type: 'button', className: 'dsr-ws-primary is-danger', key: 'go', onClick: confirm }, '回退并新建分支'),
        ]),
      ]) : null,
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
      key: 'cols', icon: 'columns', title: '分屏列数', sub: '自动按窗格数量排布',
      children: h(WsSegmented, {
        label: '分屏列数', value: Number(prefs.splitColumns) || 0,
        options: [{ value: 0, label: '自动' }, { value: 2, label: '2' }, { value: 3, label: '3' }],
        onChange: function (value) { controller.setSplitColumns(value); },
      }),
    }),
    h(WsSettingRow, {
      key: 'open', icon: 'split', title: '分屏监控', sub: split.open ? panes + ' 个窗格在监控' : '未打开',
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
      title: (change && change.path ? change.path : '') + (change && change.invertible === false ? ' · 只能查看，不能自动回退' : ' · 点开看行级差异'),
      onClick: function () { setOpen(!open); },
    }, [
      h(Icon, { name: open ? 'chevron-down' : 'chevron-right', size: 9, key: 'chev' }),
      h('span', { className: 'dsr-diff__filepath', key: 'path' }, wsShortPath(change && (change.display || change.path))),
      h('span', { className: 'dsr-diff__kind', key: 'kind' }, kind),
      change && change.invertible === false ? h(Icon, { name: 'lock', size: 8, key: 'lock' }) : null,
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

function WsDiffFiles(props) {
  const changes = Array.isArray(props.changes) ? props.changes : [];
  if (changes.length === 0) return null;
  return h('div', { className: 'dsr-diff__files' }, changes.map(function (change, index) {
    return h(WsDiffFile, { key: (change.callId || 'c') + '-' + index, change: change, sessionId: props.sessionId, controller: props.controller });
  }));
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
