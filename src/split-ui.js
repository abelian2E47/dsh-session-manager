/**
 * Split view: several real DSH conversations side by side.
 *
 * The host owns the conversation UI. Each pane keeps one Session reference for
 * its own lifetime, binds it with the host's SessionProvider, and renders the
 * reusable native `conversation.content` factory in its embedded presentation.
 * This file only arranges, focuses and resizes those native surfaces; it never
 * renders transcript rows, tool calls or message summaries of its own.
 */

const SPLIT_DIVIDER_SIZE = 14;
const SPLIT_MIN_COL = 236;
const SPLIT_NATIVE_SLOT = 'session-manager.split.conversation';

/** Row-major placement on the track grid, honouring per-pane column/row spans. */
function splitPaneLayout(ids, columns, spans) {
  const count = Math.max(1, Math.floor(Number(columns) || 1));
  const taken = [];
  const free = function (row, col, width, height) {
    for (let r = row; r < row + height; r += 1) {
      for (let c = col; c < col + width; c += 1) {
        if (taken.some(cell => cell.r === r && cell.c === c)) return false;
      }
    }
    return true;
  };
  const panes = [];
  let row = 0;
  let col = 0;
  for (const id of ids) {
    const span = spans && spans[id] ? spans[id] : null;
    const spanC = Math.min(Math.max(1, Number(span && span.c) || 1), count);
    const spanR = Math.max(1, Number(span && span.r) || 1);
    let guard = 0;
    while (!(col + spanC <= count && free(row, col, spanC, spanR))) {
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

function splitErrorMessage(error) {
  return error instanceof Error ? error.message : String(error || '未知错误');
}

/**
 * Retain the exact host session generation a pane displays. The conversation
 * facet keeps the binding subscribed to history and live events while mounted.
 */
function retainConversationReference(controller, id) {
  const sessions = controller && (controller.sessions || (controller.ctx && controller.ctx.sessions));
  if (!sessions || typeof sessions.retain !== 'function') {
    throw new Error('当前宿主没有提供会话引用接口，无法打开原版会话界面');
  }
  return sessions.retain(id, { source: 'sessionSplit', facets: { conversation: true } });
}

function useConversationReference(controller, id) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState({ status: 'loading', reference: null, error: '' });
  // Retain before the first paint: the loading notice never flashes, and the
  // host starts reading history in the same frame the pane first appears.
  const useSplitEffect = typeof useLayoutEffect === 'function' ? useLayoutEffect : useEffect;
  useSplitEffect(function () {
    let disposed = false;
    let reference = null;
    let released = false;
    const release = function () {
      if (released || reference === null) return;
      released = true;
      try { reference.release(); } catch (error) { /* the host already released it */ }
    };
    try {
      reference = retainConversationReference(controller, id);
    } catch (error) {
      setState({ status: 'error', reference: null, error: splitErrorMessage(error) });
      return undefined;
    }
    setState({ status: 'ready', reference: reference, error: '' });
    if (reference && reference.ready && typeof reference.ready.then === 'function') {
      // The host's native history fetch owns this pane's loading path. Do not
      // schedule plugin history here: even after this pane is ready, the other
      // panes may still be loading their native conversations, and an extra
      // telemetry read would compete with them on the host's cold-read path.
      // The drawer's SessionLivePanel asks for history only when opened.
      Promise.resolve(reference.ready).then(undefined, function (error) {
        if (disposed) return;
        release();
        setState({ status: 'error', reference: null, error: splitErrorMessage(error) });
      });
    }
    return function () {
      disposed = true;
      release();
    };
  }, [controller, id, attempt]);
  const retry = useCallback(function () { setAttempt(value => value + 1); }, []);
  return { status: state.status, reference: state.reference, error: state.error, retry: retry };
}

/** A failure stays inside its pane and never replaces the native UI with a transcript copy. */
class SplitConversationBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: '' };
    this.retry = this.retry.bind(this);
  }

  static getDerivedStateFromError(error) {
    return { error: splitErrorMessage(error) };
  }

  componentDidCatch(error) {
    console.warn('[dsh-session-manager] native split conversation failed:', error);
  }

  retry() {
    this.setState({ error: '' });
    if (typeof this.props.onRetry === 'function') this.props.onRetry();
  }

  render() {
    if (this.state.error === '') return this.props.children;
    return h('div', { className: 'dsr-split-pane__slot' }, h(SplitPaneNotice, {
      kind: 'error',
      title: '原版会话界面没有加载出来',
      detail: this.state.error,
      onRetry: this.retry,
    }));
  }
}

function SplitPaneNotice(props) {
  return h('div', {
    className: cx('dsr-split-pane__notice', props.kind === 'error' && 'is-error'),
    role: props.kind === 'error' ? 'alert' : 'status',
    'aria-busy': props.kind === 'loading' ? 'true' : undefined,
  }, [
    props.kind === 'loading'
      ? h('span', { className: 'dsr-split-pane__spinner', key: 'glyph', 'aria-hidden': 'true' })
      : h(Icon, { name: 'warning', size: 16, key: 'glyph' }),
    h('p', { className: 'dsr-split-pane__notice-title', key: 'title' }, props.title),
    props.detail ? h('p', { className: 'dsr-split-pane__notice-detail', key: 'detail' }, props.detail) : null,
    props.onRetry ? h('button', { type: 'button', className: 'dsr-split-pane__retry', key: 'retry', onClick: props.onRetry }, '重试') : null,
  ]);
}

function readAbsentHostValue(selector) {
  return selector(undefined);
}

/** Primitive selector so a streaming token update does not re-run the factory. */
function selectSessionShellFlags(value) {
  const session = value || {};
  return (session.blank ? 1 : 0)
    | (session.awaitingFirstTurn ? 2 : 0)
    | (session.running ? 4 : 0)
    | (session.promptAttempted ? 8 : 0)
    | (session.openState === 'loading' ? 16 : 0)
    | (session.openState === 'open' ? 32 : 0);
}

function selectConversationHasActiveTarget(value) {
  const targets = value && value.activeTargets;
  return targets !== undefined && targets !== null && Number(targets.size) > 0;
}

/**
 * Occupant of the plugin's private session-scoped child slot. The host renderer
 * binds the retained Session to these standard props; this component then asks
 * the host for the same embedded conversation used by its own side panels.
 */
function SplitConversationSurface(props) {
  const useSession = typeof props.useSession === 'function' ? props.useSession : readAbsentHostValue;
  const useConversation = typeof props.useConversation === 'function' ? props.useConversation : readAbsentHostValue;
  const useSessions = typeof props.useSessions === 'function' ? props.useSessions : readAbsentHostValue;
  // Select primitives, not whole session/conversation objects: the native
  // conversation updates on every streamed token, while this shell only cares
  // about a handful of phase flags. Re-rendering here would recreate the
  // factory element on every token even though the host owns the live view.
  const flags = Number(useSession(selectSessionShellFlags)) || 0;
  const blank = (flags & 1) !== 0;
  const awaitingFirstTurn = (flags & 2) !== 0;
  const running = (flags & 4) !== 0;
  const promptAttempted = (flags & 8) !== 0;
  const openLoading = (flags & 16) !== 0;
  const openOpen = (flags & 32) !== 0;
  const hasActiveTarget = useConversation(selectConversationHasActiveTarget) === true;
  const summaryBlank = useSessions(function (state) {
    return state && state.byId ? state.byId[props.sessionId] && state.byId[props.sessionId].blank : undefined;
  });
  // Mirrors the embedded conversation occurrence in the host's own side panels.
  const shellPhase = hasActiveTarget || (!blank && !awaitingFirstTurn) || running
    ? 'active'
    : promptAttempted ? 'engaging' : 'blank';
  const settling = shellPhase === 'blank' && openLoading && summaryBlank !== true;
  const hero = shellPhase === 'blank' && (openOpen || summaryBlank === true);
  const phase = settling ? 'settling' : hero ? 'hero' : 'active';
  if (typeof props.renderFactorySlot !== 'function') {
    return h(SplitPaneNotice, {
      kind: 'error',
      title: '当前宿主版本不支持原版内嵌会话',
      detail: '缺少 conversation.content 工厂入口，请升级 DSH 后再使用分屏。',
    });
  }
  return props.renderFactorySlot('conversation.content', {
    variant: 'embedded',
    phase: phase,
    hero: hero,
    onWorkspaceSelected: typeof props.openWorkspace === 'function' ? props.openWorkspace : function () {},
  });
}

/** Mounts one native conversation under a provider explicitly bound to its own retained session. */
const SplitConversationHost = React.memo(function SplitConversationHost(props) {
  const retained = useConversationReference(props.controller, props.id);
  if (retained.status === 'error') {
    return h('div', { className: 'dsr-split-pane__slot' }, h(SplitPaneNotice, {
      kind: 'error',
      title: '这个会话没有打开',
      detail: retained.error,
      onRetry: retained.retry,
    }));
  }
  if (retained.status !== 'ready' || !retained.reference) {
    return h('div', { className: 'dsr-split-pane__slot' }, h(SplitPaneNotice, {
      kind: 'loading',
      title: '正在打开原版会话…',
    }));
  }
  const Provider = props.SessionProvider;
  if (typeof Provider !== 'function' || typeof props.renderSlot !== 'function') {
    return h('div', { className: 'dsr-split-pane__slot' }, h(SplitPaneNotice, {
      kind: 'error',
      title: '分屏没有拿到宿主的会话作用域',
      detail: '原版会话界面需要 SessionProvider 和会话子槽，当前宿主没有下发它们。',
      onRetry: retained.retry,
    }));
  }
  return h(SplitConversationBoundary, { onRetry: retained.retry },
    h(Provider, { session: retained.reference },
      h('div', { className: 'dsr-split-pane__slot' },
        props.renderSlot(SPLIT_NATIVE_SLOT, {}))));
});

// Keyboard navigation follows the measured rectangles, including stacked panes
// and merged tracks. Bounds are read only when a pane shell itself has focus.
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

/**
 * Per-pane session panel: the same quiet native sections every session has in
 * the dock, opened as an in-pane drawer so it never creates another native
 * conversation or leaves the split board.
 */
function SplitPanePanel(props) {
  const [open, setOpen] = useState(false);
  // Closed, this is only a 26px button: watch its title, not the whole radar.
  // The full snapshot subscription mounts with the drawer and leaves with it.
  const title = useRadarSlice(props.controller, function (state) {
    return wsTitle(wsEntry(state, props.id), props.id);
  });
  const button = h('button', {
    type: 'button', className: cx('dsr-split-pane__panelbtn', open && 'is-active'),
    title: open ? '收起会话面板' : '打开会话面板：后台任务 / 进度 / Subagents / 交付物',
    'aria-label': (open ? '收起' : '打开') + title + ' 的会话面板',
    'aria-expanded': open ? 'true' : 'false',
    onClick: function () { setOpen(function (value) { return !value; }); },
  }, h(Icon, { name: 'layers', size: 12 }));
  if (!open) return button;
  return h(Fragment, null, [
    button,
    h(SplitPanePanelDrawer, { key: 'drawer', controller: props.controller, id: props.id, onClose: function () { setOpen(false); } }),
  ]);
}

/** The open drawer is the only part of a pane that needs the full radar tick. */
function SplitPanePanelDrawer(props) {
  const state = useRadar(props.controller);
  const entry = wsEntry(state, props.id) || { id: props.id, title: props.id };
  return h('aside', { className: 'dsr-split-pane__drawer' },
    h(SessionLivePanel, { entry: entry, state: state, controller: props.controller, now: Date.now(), variant: 'drawer', onClose: props.onClose }));
}

/** One pane: a native DSH conversation plus the minimal shell needed for focus and layout. */
const SplitPane = React.memo(function SplitPane(props) {
  const controller = props.controller;
  const id = props.id;
  const focused = props.focused;
  const solo = props.solo;
  const shell = {
    'data-dsr-pane': id,
    className: cx('dsr-split-pane', focused && 'is-focused'),
    style: {
      gridColumn: String(props.column * 2 + 1) + ' / span ' + (Math.max(1, props.spanC || 1) * 2 - 1),
      gridRow: String(props.row * 2 + 1) + ' / span ' + (Math.max(1, props.spanR || 1) * 2 - 1),
    },
    tabIndex: 0,
    role: 'group',
    'aria-label': props.title + ' 的分屏',
    'aria-current': focused ? 'true' : undefined,
    'aria-keyshortcuts': 'ArrowLeft ArrowRight ArrowUp ArrowDown Home End Enter Escape',
    'aria-description': '方向键切换窗格，Enter ' + (solo ? '恢复全部窗格' : '只看此窗格') + '，Esc 返回。',
    onMouseDownCapture: function () { if (!focused) controller.focusPane(id); },
    onInput: function () { if (!focused) controller.focusPane(id); },
    onFocus: function (event) {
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
  return h('article', shell, [
    h(SplitConversationHost, {
      key: 'conversation',
      controller: controller,
      id: id,
      renderSlot: props.renderSlot,
      SessionProvider: props.SessionProvider,
    }),
    h(SplitPanePanel, { key: 'panel', controller: controller, id: id }),
  ]);
});

/** Number of readable columns the board can hold right now. */
function useSplitFit(columns) {
  const [fit, setFit] = useState({ width: 0, rightInset: 0 });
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
      const rightInset = Math.max(0, Math.round(window.innerWidth - node.getBoundingClientRect().right));
      setFit(prev => prev.width === width && prev.rightInset === rightInset ? prev : { width: width, rightInset: rightInset });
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
  const count = Math.max(1, Math.floor((fit.width + SPLIT_DIVIDER_SIZE) / (SPLIT_MIN_COL + SPLIT_DIVIDER_SIZE)));
  return { ref: ref, columns: fit.width > 0 ? count : columns, rightInset: fit.rightInset };
}

/** Keeps --dsr-sidebar-w and --dsr-center-left in sync with the host's columns. */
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

/** Narrow windows stack panes rather than squeezing native conversations into slivers. */
function useStackedSplit() {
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

function sameSplitList(left, right) {
  if (left === right) return true;
  if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
  for (let index = 0; index < left.length; index += 1) {
    if (!Object.is(left[index], right[index])) return false;
  }
  return true;
}

function sameSplitSpans(left, right) {
  if (left === right) return true;
  if (!left || !right) return false;
  const a = Object.keys(left);
  const b = Object.keys(right);
  if (a.length !== b.length) return false;
  for (const id of a) {
    const x = left[id];
    const y = right[id];
    if (x === y) continue;
    if (!x || !y || x.c !== y.c || x.r !== y.r) return false;
  }
  return true;
}

function sameSplitBoard(left, right) {
  if (left === right) return true;
  if (!left || !right) return false;
  if (left.currentId !== right.currentId) return false;
  const a = left.split;
  const b = right.split;
  if (a.focusId !== b.focusId || a.solo !== b.solo || a.columns !== b.columns) return false;
  if (!sameSplitList(a.ids, b.ids) || !sameSplitList(a.colRatios, b.colRatios)
    || !sameSplitList(a.rowRatios, b.rowRatios) || !sameSplitSpans(a.spans, b.spans)
    || !sameSplitList(left.titles, right.titles)) return false;
  if (left.picks.length !== right.picks.length) return false;
  for (let index = 0; index < left.picks.length; index += 1) {
    const x = left.picks[index];
    const y = right.picks[index];
    if (x.id !== y.id || x.title !== y.title || x.mark !== y.mark) return false;
  }
  return true;
}

/** Only the fields the board paints, so radar telemetry ticks skip its render. */
function splitBoardSlice(state) {
  const split = state.split || {};
  const ids = Array.isArray(split.ids) ? split.ids : [];
  const entries = Array.isArray(state.entries) ? state.entries : [];
  const archived = Array.isArray(state.archivedEntries) ? state.archivedEntries : [];
  const entryOf = function (id) {
    return entries.find(item => item.id === id) || archived.find(item => item.id === id) || null;
  };
  const titles = ids.map(function (id) { return wsTitle(entryOf(id), id); });
  const pinned = Array.isArray(state.pinnedIds) ? state.pinnedIds : [];
  const picks = [];
  for (const id of pinned.slice(0, 6)) {
    const entry = entryOf(id);
    if (entry === null) continue;
    picks.push({ id: id, title: wsTitle(entry, id), mark: wsMark(entry, id) });
  }
  return {
    currentId: typeof state.currentId === 'string' ? state.currentId : '',
    split: {
      ids: ids,
      focusId: typeof split.focusId === 'string' ? split.focusId : '',
      solo: typeof split.solo === 'string' ? split.solo : '',
      columns: Number(split.columns) || 0,
      colRatios: Array.isArray(split.colRatios) ? split.colRatios : [],
      rowRatios: Array.isArray(split.rowRatios) ? split.rowRatios : [],
      spans: split.spans !== null && typeof split.spans === 'object' ? split.spans : {},
    },
    titles: titles,
    picks: picks,
  };
}

/** The split board: native conversations arranged in a resizable grid. */
function SplitWorkspace(props) {
  const controller = props.controller;
  const model = useRadarSlice(controller, splitBoardSlice, sameSplitBoard);
  const split = model.split;
  const ids = split.ids;
  const idKey = ids.join('|');
  useEffect(function () {
    if (typeof controller.noteSplitView !== 'function') return undefined;
    controller.noteSplitView(true);
    return function () { controller.noteSplitView(false); };
  }, [controller]);

  // Mount every remembered pane immediately. Waiting for the radar catalog to
  // resolve a title used to delay the host retain/load by a full roster round
  // trip; the id is a fine placeholder title until its entry arrives.
  const panes = ids.map(function (id, index) { return { id: id, title: model.titles[index] || id }; });
  const visible = split.solo !== '' && ids.includes(split.solo)
    ? panes.filter(function (pane) { return pane.id === split.solo; })
    : panes;
  const columns = visible.length > 1 ? splitColumns(visible.length, Number(split.columns) || 0) : 1;
  const stacked = useStackedSplit();
  const boardFit = useSplitFit(columns);
  const boardColumns = stacked ? 1 : Math.max(1, Math.min(columns, boardFit.columns));
  const pinned = model.picks;

  // A board opened without a remembered pane starts on the host's current session.
  useEffect(function () {
    if (ids.length === 0) return;
    const focusId = typeof split.focusId === 'string' ? split.focusId : '';
    if (focusId !== '' && ids.includes(focusId)) return;
    const first = model.currentId !== '' && ids.includes(model.currentId) ? model.currentId : ids[0];
    if (typeof first === 'string') controller.focusPane(first);
  }, [idKey, split.focusId, model.currentId, controller]);

  // Pane focus is local to the board: record read state without navigating the
  // host, because openSession would select the normal conversation panel and
  // immediately unmount this split view.
  useEffect(function () {
    const focused = split.focusId;
    if (typeof focused !== 'string' || focused === '' || !ids.includes(focused)) return;
    if (typeof controller.activatePane === 'function') controller.activatePane(focused);
  }, [split.focusId, idKey, controller]);

  if (ids.length === 0) {
    return h('section', { className: 'dsr-split dsr-split--empty' }, [
      h('div', { className: 'dsr-split-empty' }, [
        h('span', { className: 'dsr-split-empty__glyph', key: 'g' }, h(Icon, { name: 'split', size: 26 })),
        h('h1', { className: 'dsr-split-empty__title', key: 't' }, '还没有分屏'),
        h('p', { className: 'dsr-split-empty__text', key: 'x' }, '把会话并排放在原版 DSH 界面里，每格都能继续对话、批准操作和查看实时输出。'),
        h('div', { className: 'dsr-split-empty__acts', key: 'a' }, [
          h('button', { type: 'button', className: 'dsr-ws-primary', key: 'start', onClick: function () { controller.showSplit(); } }, pinned.length > 0 ? '用固定会话开始' : '从当前会话开始'),
          h('button', { type: 'button', className: 'dsr-ws-ghost', key: 'back', onClick: function () { controller.hideSplit(); } }, '回到会话'),
        ]),
        pinned.length > 0 ? h('div', { className: 'dsr-split-empty__picks', key: 'picks' }, pinned.map(function (pick) {
          return h('button', {
            type: 'button', key: pick.id, className: 'dsr-split-empty__pick',
            title: pick.title,
            onClick: function () { controller.openSplit([pick.id]); controller.showSplit(); },
          }, [h('span', { className: 'dsr-split-empty__pickmark', key: 'm' }, pick.mark), h('span', { key: 't' }, pick.title)]);
        })) : null,
      ]),
    ]);
  }

  const spans = split.spans !== null && typeof split.spans === 'object' ? split.spans : {};
  const visibleIds = visible.map(pane => pane.id);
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
      const style = getComputedStyle(grid);
      const ratios = axis === 'cols' ? colRatios : rowRatios;
      const size = axis === 'cols'
        ? grid.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
        : grid.scrollHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
      const usable = Math.max(1, size - (ratios.length - 1) * SPLIT_DIVIDER_SIZE);
      dividerDrag.current = {
        pointerId: event.pointerId, axis: axis, index: index, base: ratios, latest: ratios,
        moved: false, usable: usable, start: axis === 'cols' ? event.clientX : event.clientY,
      };
      try { event.currentTarget.setPointerCapture(event.pointerId); } catch (error) { /* best-effort */ }
      event.preventDefault();
    };
  };
  const moveDivider = function (event) {
    const drag = dividerDrag.current;
    if (drag === null || drag.pointerId !== event.pointerId) return;
    const position = drag.axis === 'cols' ? event.clientX : event.clientY;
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
    if (!drag.moved || event.type === 'pointercancel' || event.type === 'lostpointercapture') return;
    controller.setSplitRatios(drag.axis, drag.latest);
  };
  const dividerProps = function (axis, index, start, end) {
    const extent = String(start * 2 + 1) + ' / ' + String(end * 2);
    return {
      key: 'divider-' + axis + '-' + index + '-' + start,
      className: cx('dsr-split__divider', axis === 'rows' && 'is-h'),
      role: 'separator',
      tabIndex: 0,
      'aria-label': axis === 'cols' ? '调整分屏列宽' : '调整分屏行高',
      'aria-valuemin': 0,
      'aria-valuemax': 100,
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
      onDoubleClick: function () { controller.resetSplitLayout(); },
      onKeyDown: function (event) {
        if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey || event.defaultPrevented) return;
        if (event.key === 'Enter') {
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
        controller.setSplitRatios(axis, next);
      },
    };
  };

  return h('section', { className: 'dsr-split' }, [
    h('div', {
      className: cx('dsr-split__grid', split.solo !== '' && 'is-solo', dragLayout !== null && 'is-resizing'),
      key: 'grid',
      style: {
        '--dsr-track-cols': trackTemplate(colRatios, '0px'),
        '--dsr-track-rows': trackTemplate(rowRatios, '300px'),
        '--dsr-board-inset': boardFit.rightInset + 'px',
        '--dsr-split-resize-cursor': dragLayout !== null && dragLayout.axis === 'rows' ? 'row-resize' : 'col-resize',
      },
      ref: boardFit.ref,
    }, visible.map(function (pane) {
      const cell = slotOf(pane.id);
      return h(SplitPane, {
        key: 'pane-' + pane.id,
        id: pane.id,
        title: pane.title,
        column: cell.col,
        row: cell.row,
        spanC: cell.spanC,
        spanR: cell.spanR,
        focused: split.focusId === pane.id,
        solo: split.solo === pane.id,
        controller: controller,
        renderSlot: props.renderSlot,
        SessionProvider: props.SessionProvider,
      });
    }), (function () {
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

/** Keeps a board-level failure visible and recoverable instead of blanking the main panel. */
class SplitBoardBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: '' };
    this.retry = this.retry.bind(this);
  }

  static getDerivedStateFromError(error) {
    return { error: splitErrorMessage(error) };
  }

  componentDidCatch(error) {
    console.error('[dsh-session-manager] split board failed:', error);
  }

  retry() {
    this.setState({ error: '' });
  }

  render() {
    if (this.state.error === '') return this.props.children;
    return h('section', { className: 'dsr-split dsr-split--empty' }, h('div', { className: 'dsr-split-empty' }, [
      h('span', { className: 'dsr-split-empty__glyph', key: 'g' }, h(Icon, { name: 'warning', size: 26 })),
      h('h1', { className: 'dsr-split-empty__title', key: 't' }, '分屏没有画出来'),
      h('p', { className: 'dsr-split-empty__text', key: 'x' }, this.state.error),
      h('div', { className: 'dsr-split-empty__acts', key: 'a' }, [
        h('button', { type: 'button', className: 'dsr-ws-primary', key: 'retry', onClick: this.retry }, '重试'),
        h('button', { type: 'button', className: 'dsr-ws-ghost', key: 'back', onClick: this.props.onBack }, '回到会话'),
      ]),
    ]));
  }
}

function entryButtonSlice(state) {
  const split = state.split || {};
  return {
    open: split.view === true,
    current: typeof state.currentId === 'string' ? state.currentId : '',
    ids: Array.isArray(split.ids) ? split.ids : [],
  };
}

function sameEntryButton(left, right) {
  return left.open === right.open && left.current === right.current && sameSplitList(left.ids, right.ids);
}

/** Entry from inside a conversation: one icon beside the session title. */
function SplitEntryButton(props) {
  const controller = props.controller;
  // The header is mounted in every conversation: watch only the toggle state,
  // not every telemetry publish, or each token update would re-render it.
  const view = useRadarSlice(controller, entryButtonSlice, sameEntryButton);
  const ids = view.ids;
  const current = view.current;
  const open = view.open;
  return h('button', {
    type: 'button',
    className: cx('dsr-splittoggle', open && 'is-active'),
    'data-dsr-session-header': props.sessionId || current,
    title: open ? '收起分屏' : '在分屏里同时查看原版会话 · Alt+Shift+S',
    'aria-label': open ? '收起分屏' : '打开分屏',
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
