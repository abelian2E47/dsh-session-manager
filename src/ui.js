/**
 * Session Radar browser surfaces.
 *
 * One controller feeds a right-edge rail/dock and a full center-column board.
 * Operate-mode vocabulary: dense data cards, restrained state color, and the
 * radar sweep as the single authored motion.
 */

function cx() {
  return Array.prototype.filter.call(arguments, Boolean).join(' ');
}

/**
 * Focus one split pane from outside the board (dock, tab strip, shortcuts).
 *
 * Each native conversation owns its composer through its SessionProvider, so
 * moving focus never re-targets submissions. The controller still remembers the
 * focused pane, reveals it from solo mode and lets the host chrome follow it.
 */
function focusSplitPane(controller, id) {
  if (controller === undefined || controller === null) return;
  if (typeof controller.focusPane === 'function') controller.focusPane(id);
  if (typeof controller.revealPane === 'function') controller.revealPane(id);
  if (typeof controller.activatePane === 'function') controller.activatePane(id);
  if (typeof document === 'undefined' || typeof setTimeout !== 'function') return;
  const selector = '[data-dsr-pane="' + String(id).replace(/"/g, '') + '"]';
  const writable = 'textarea, [contenteditable="true"], [contenteditable=""], input[type="text"], input:not([type])';
  const land = function () {
    const pane = document.querySelector(selector);
    if (pane === null || typeof pane.querySelector !== 'function') return null;
    const input = pane.querySelector(writable);
    if (input === null || typeof input.focus !== 'function') return null;
    input.focus({ preventScroll: true });
    try {
      if (typeof input.setSelectionRange === 'function' && typeof input.value === 'string') {
        input.setSelectionRange(input.value.length, input.value.length);
      }
    } catch (error) { /* editors that own their selection */ }
    return input;
  };
  let attempt = 0;
  const tick = function () {
    if (land() !== null) return;
    attempt += 1;
    if (attempt < 12) setTimeout(tick, 60);
  };
  setTimeout(tick, 40);
}

/**
 * What a click on a session card, row or bar means: enter the conversation.
 * Surfaces that cannot switch sessions (a read-only list) fall back to the
 * detail panel. Detail is never lost — every surface also carries an eye button.
 */
function openOrDetail(props, id) {
  if (typeof props.onOpen === 'function') props.onOpen(id);
  else if (typeof props.onSelect === 'function') props.onSelect(id);
}

function useRadar(controller) {
  const subscribe = useCallback(callback => controller.subscribe(callback), [controller]);
  const read = useCallback(() => controller.getSnapshot(), [controller]);
  return useSyncExternalStore(subscribe, read, read);
}

/**
 * Subscribe to a derived slice of the radar snapshot. The cache is what makes
 * useSyncExternalStore safe here: a publish that leaves the slice equal returns
 * the previous object, so React skips the render entirely. Surfaces that show
 * live native conversations use this to stay off the 64 ms telemetry tick.
 */
function useRadarSlice(controller, selector, equal) {
  const selectorRef = useRef(selector);
  const equalRef = useRef(equal);
  selectorRef.current = selector;
  equalRef.current = equal;
  const cacheRef = useRef(null);
  const subscribe = useCallback(callback => controller.subscribe(callback), [controller]);
  const read = useCallback(function () {
    const next = selectorRef.current(controller.getSnapshot());
    const cache = cacheRef.current;
    if (cache !== null) {
      const same = equalRef.current ? equalRef.current(cache.value, next) : Object.is(cache.value, next);
      if (same) return cache.value;
    }
    cacheRef.current = { value: next };
    return next;
  }, [controller]);
  return useSyncExternalStore(subscribe, read, read);
}

/**
 * In-page fallbacks for the plugin's own shortcuts.
 *
 * The host registry owns the gestures whenever it accepted every command. When
 * it refused one (an older Web build, a browser that dislikes Alt-only
 * bindings), these listeners keep the same keys alive. They run in the bubble
 * phase and skip anything the host already handled.
 */
function useShortcutFallback(controller) {
  useEffect(function () {
    const onKey = function (event) {
      if (event.defaultPrevented || event.isComposing) return;
      const state = typeof controller.getSnapshot === 'function' ? controller.getSnapshot() : {};
      const managed = controller.hasShortcut === true;
      // The host owns every registered command once it accepted all of them.
      // The one gesture the host cannot express on Web is the plain Ctrl+F
      // default, so keep that legacy alias until the reader customizes it.
      const legacyFind = shortcutAllowsLegacyFind(state) && shortcutIsPrimaryFindEvent(event);
      const hit = function (id) { return !managed && shortcutMatchesEvent(state, id, event); };
      if (hit('sessionRadar.split')) {
        event.preventDefault();
        controller.toggleSplit();
        return;
      }
      for (let slot = 1; slot <= SPLIT_MAX; slot += 1) {
        if (!hit('sessionRadar.pane' + slot)) continue;
        const id = typeof controller.splitIds === 'function' ? controller.splitIds()[slot - 1] : undefined;
        if (id !== undefined) {
          event.preventDefault();
          focusSplitPane(controller, id);
        }
        return;
      }
      if (hit('sessionRadar.pinnedNext')) {
        event.preventDefault();
        controller.cyclePinned(1);
        return;
      }
      if (hit('sessionRadar.pinnedPrev')) {
        event.preventDefault();
        controller.cyclePinned(-1);
        return;
      }
      if (hit('sessionRadar.pinCurrent')) {
        event.preventDefault();
        controller.togglePinnedCurrent();
        return;
      }
      if (hit('sessionRadar.tabMode')) {
        event.preventDefault();
        if (typeof controller.toggleTabMode === 'function') controller.toggleTabMode();
        return;
      }
      if (hit('sessionRadar.toggle')) {
        event.preventDefault();
        controller.toggle();
        return;
      }
      if (hit('sessionRadar.palette') || legacyFind) {
        if (typeof controller.openPalette !== 'function') return;
        event.preventDefault();
        if (state.ui && state.ui.paletteOpen === true) return;
        controller.openPalette();
      }
    };
    window.addEventListener('keydown', onKey);
    return function () { window.removeEventListener('keydown', onKey); };
  }, [controller]);
}

function useNow(interval) {
  const tick = interval || 1000;
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), tick);
    return () => clearInterval(timer);
  }, [tick]);
  return now;
}

function iconPath(d, extra) {
  return h('path', { d: d, ...(extra || {}) });
}

function iconCircle(cxValue, cyValue, r, extra) {
  return h('circle', { cx: cxValue, cy: cyValue, r: r, ...(extra || {}) });
}

function iconRect(x, y, width, height, rx, extra) {
  return h('rect', { x: x, y: y, width: width, height: height, rx: rx, ...(extra || {}) });
}

function Icon(props) {
  const name = props.name;
  const size = props.size || 16;
  const common = {
    viewBox: '0 0 16 16',
    width: size,
    height: size,
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.4,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': 'true',
    focusable: 'false',
    className: cx('dsr-icon', props.className),
  };
  let children;
  switch (name) {
    case 'search':
      children = [iconCircle(7, 7, 4.2), iconPath('M10.1 10.1 14 14')];
      break;
    case 'close':
      children = [iconPath('M3.2 3.2 12.8 12.8'), iconPath('M12.8 3.2 3.2 12.8')];
      break;
    case 'refresh':
      children = [iconPath('M13 6.2A5.2 5.2 0 1 0 13.2 10'), iconPath('M13 2.8v3.6H9.4')];
      break;
    case 'expand':
      children = [iconPath('M6.2 2.2H2.2v4'), iconPath('M9.8 13.8h4v-4'), iconPath('M2.2 2.2l4.2 4.2'), iconPath('M13.8 13.8 9.6 9.6')];
      break;
    case 'compress':
      children = [iconPath('M2.2 6.2h4v-4'), iconPath('M13.8 9.8h-4v4'), iconPath('M6.2 6.2 2.2 2.2'), iconPath('M9.8 9.8l4 4')];
      break;
    case 'branch':
      children = [iconCircle(3.4, 8, 1.4), iconPath('M4.8 8h2.6'), iconPath('M7.4 8C7.4 5.9 8.8 4.4 10.9 4.4'), iconPath('M7.4 8c0 2.1 1.4 3.6 3.5 3.6'), iconCircle(12.3, 4.4, 1.3), iconCircle(12.3, 11.6, 1.3)];
      break;
    case 'external':
      children = [iconPath('M9.2 2.2h4.6v4.6'), iconPath('M13.8 2.2 7.4 8.6'), iconPath('M12.2 9.4v3.2a1.2 1.2 0 0 1-1.2 1.2H3.4a1.2 1.2 0 0 1-1.2-1.2V5a1.2 1.2 0 0 1 1.2-1.2h3.2')];
      break;
    case 'pin':
      children = [iconPath('M5.2 2.2h5.6l-.9 3.2 2.1 2.2H4l2.1-2.2-.9-3.2Z'), iconPath('M8 7.6v6.2')];
      break;
    case 'pin-filled':
      children = [h('path', { d: 'M5.2 2.2h5.6l-.9 3.2 2.1 2.2H4l2.1-2.2-.9-3.2Z', fill: 'currentColor' }), iconPath('M8 7.6v6.2')];
      break;
    // Pane sizing: two columns wide / two rows tall.
    case 'wide':
      children = [iconRect(2.2, 3.4, 11.6, 9.2, 1.4), iconPath('M8 3.4v9.2')];
      break;
    case 'tall':
      children = [iconRect(3.4, 2.2, 9.2, 11.6, 1.4), iconPath('M3.4 8h9.2')];
      break;
    case 'lock':
      children = [iconRect(3.4, 6.8, 9.2, 7, 1.3), iconPath('M5.6 6.8V4.9a2.4 2.4 0 0 1 4.8 0v1.9'), iconPath('M8 9.7v1.8')];
      break;
    case 'stop':
      children = [iconRect(4.2, 4.2, 7.6, 7.6, 1.2, { fill: 'currentColor', stroke: 'none' })];
      break;
    case 'arrow-left':
      children = [iconPath('M13 8H3'), iconPath('M7 4 3 8l4 4')];
      break;
    case 'arrow-right':
      children = [iconPath('M3 8h10'), iconPath('M9 4l4 4-4 4')];
      break;
    case 'chevron-right':
      children = [iconPath('M6 3.5 10.5 8 6 12.5')];
      break;
    case 'chevron-down':
      children = [iconPath('M3.5 6 8 10.5 12.5 6')];
      break;
    case 'filter':
      children = [iconPath('M2.4 3h11.2l-4.3 4.7v5.5l-2.6-1.4V7.7z')];
      break;
    case 'sort':
      children = [iconPath('M2.6 4.2h10.8'), iconPath('M2.6 8h7.2'), iconPath('M2.6 11.8h3.6')];
      break;
    case 'model':
      children = [iconRect(3, 3, 10, 10, 1.7), iconRect(5.4, 5.4, 5.2, 5.2, 0.9), iconPath('M8 1.2v1.7'), iconPath('M8 13.1v1.7'), iconPath('M1.2 8H2.9'), iconPath('M13.1 8h1.7')];
      break;
    case 'folder':
      children = [iconPath('M2 3.2h4.4l1.3 1.8H14v8.4H2z'), iconPath('M2 5h12')];
      break;
    case 'archive':
      children = [iconRect(2, 3, 12, 3, 1), iconPath('M3.2 6v7.2h9.6V6'), iconPath('M6.2 8.3h3.6')];
      break;
    case 'trash':
      children = [iconPath('M3.2 4.6h9.6'), iconPath('M6.1 4.6V2.8h3.8v1.8'), iconPath('M4.4 4.6l.7 9h5.8l.7-9'), iconPath('M6.7 7.4v3.8'), iconPath('M9.3 7.4v3.8')];
      break;
    case 'activity':
      children = [iconPath('M2.2 13.4h11.6'), iconPath('M3.6 11V8.2'), iconPath('M6.7 11V4.8'), iconPath('M9.8 11V6.4'), iconPath('M12.9 11V2.6')];
      break;
    case 'pie':
      children = [iconCircle(8, 8, 5.6), iconPath('M8 2.4V8l4.4 3.3'), iconPath('M8 8h5.6')];
      break;
    case 'calendar':
      children = [iconRect(2.4, 3.3, 11.2, 10.2, 1.4), iconPath('M5 2v2.6'), iconPath('M11 2v2.6'), iconPath('M2.4 6.4h11.2'), iconPath('M5.3 9.2h1.2'), iconPath('M8 9.2h1.2'), iconPath('M10.7 9.2h1.2')];
      break;
    case 'restore':
      children = [iconPath('M2.8 6.2A5.4 5.4 0 1 1 3 10'), iconPath('M2.8 2.8v3.6h3.6'), iconPath('M8 6.2v4.2l2.5 1.4')];
      break;
    case 'layers':
      children = [iconPath('M8 2.2 13.5 5 8 7.8 2.5 5z'), iconPath('M2.5 8 8 10.8 13.5 8'), iconPath('M2.5 11 8 13.8 13.5 11')];
      break;
    case 'file':
      children = [iconPath('M4 1.8h5l3 3v9.4H4z'), iconPath('M9 1.8v3.2h3')];
      break;
    case 'code':
      children = [iconPath('M5.5 4.2 2 8l3.5 3.8'), iconPath('M10.5 4.2 14 8l-3.5 3.8'), iconPath('M9.2 2.8 6.8 13.2')];
      break;
    case 'terminal':
      children = [iconRect(2, 3, 12, 10, 1.4), iconPath('M4.8 6.2 7 8 4.8 9.8'), iconPath('M8.2 10.4h3')];
      break;
    case 'deliver':
      children = [iconPath('M2.6 6.6 8 2.2l5.4 4.4'), iconPath('M4.1 7.4v5.4a1 1 0 0 0 1 1h5.8a1 1 0 0 0 1-1V7.4'), iconPath('M8 10.6V5.2'), iconPath('M6.2 7 8 5.2 9.8 7')];
      break;
    case 'plan':
      children = [iconPath('M6 3.4h7'), iconPath('M6 8h7'), iconPath('M6 12.6h7'), iconPath('M2.4 3.4l.9.9 1.5-1.8'), iconPath('M2.4 8l.9.9 1.5-1.8'), iconPath('M2.4 12.6l.9.9 1.5-1.8')];
      break;
    case 'job':
      children = [iconCircle(8, 8, 5.8), iconPath('M8 4.4V8l2.3 1.4')];
      break;
    case 'image':
      children = [iconRect(2.2, 3, 11.6, 10, 1.5), iconCircle(5.2, 5.8, 1.1), iconPath('M3.2 11.5 6.5 8.2l2.2 2.2 1.8-1.8 2.3 2.9')];
      break;
    case 'computer':
      children = [iconRect(1.8, 3, 12.4, 8, 1.2), iconPath('M5.6 14h4.8'), iconPath('M8 11v3')];
      break;
    case 'tool':
      children = [iconPath('M9.6 2.4a3.2 3.2 0 0 0-3 4.3L2.4 10.9a1.4 1.4 0 0 0 2 2l4.2-4.2a3.2 3.2 0 0 0 4.3-3l-2 2-1.9-.5-.5-1.9 2-2Z')];
      break;
    case 'settings':
      children = [iconPath('M2.4 4.2h11.2'), iconPath('M2.4 8h11.2'), iconPath('M2.4 11.8h11.2'), iconCircle(5.2, 4.2, 1.2), iconCircle(10.2, 8, 1.2), iconCircle(6.8, 11.8, 1.2)];
      break;
    case 'copy':
      children = [iconRect(5, 5, 8, 8, 1.2), iconPath('M11 5V3.2A1.2 1.2 0 0 0 9.8 2H3.2A1.2 1.2 0 0 0 2 3.2v6.6A1.2 1.2 0 0 0 3.2 11H5')];
      break;
    case 'check':
      children = [iconPath('M3 8.2 6.4 11.6 13 4.6')];
      break;
    case 'warning':
    case 'approval':
      children = [iconPath('M8 2.2 14 13H2z'), iconPath('M8 6.2v3.2'), iconPath('M8 11.4h.01')];
      break;
    case 'plus':
      children = [iconPath('M8 3v10'), iconPath('M3 8h10')];
      break;
    case 'menu':
      children = [iconPath('M2.8 4h10.4'), iconPath('M2.8 8h10.4'), iconPath('M2.8 12h10.4')];
      break;
    case 'clock':
      children = [iconCircle(8, 8, 5.8), iconPath('M8 4.6V8l2.2 1.6')];
      break;
    case 'token':
      children = [iconCircle(8, 8, 5.8), iconCircle(8, 8, 2.2), iconPath('M8 2.2v1.4'), iconPath('M8 12.4v1.4'), iconPath('M2.2 8h1.4'), iconPath('M12.4 8h1.4')];
      break;
    case 'context':
      children = [iconPath('M5.4 2.2H3.2a1 1 0 0 0-1 1v3.2'), iconPath('M10.6 2.2h2.2a1 1 0 0 1 1 1v3.2'), iconPath('M5.4 13.8H3.2a1 1 0 0 1-1-1V9.6'), iconPath('M10.6 13.8h2.2a1 1 0 0 0 1-1V9.6')];
      break;
    case 'spark':
      children = [iconPath('M8 1.8 9.5 6.5 14.2 8 9.5 9.5 8 14.2 6.5 9.5 1.8 8 6.5 6.5z')];
      break;
    case 'turn':
      children = [iconPath('M3.4 5.6h6.4a3.2 3.2 0 0 1 0 6.4H6.6'), iconPath('M5.8 3.4 3.4 5.6 5.8 7.8')];
      break;
    case 'steps':
      children = [iconPath('M4.2 4 7.8 8 4.2 12'), iconPath('M8.8 4 12.4 8 8.8 12')];
      break;
    case 'flow':
      children = [iconCircle(3.2, 3.6, 1.5), iconCircle(12.8, 8, 1.5), iconCircle(3.2, 12.4, 1.5), iconPath('M4.6 4.4 11.4 7.2'), iconPath('M11.4 8.8 4.6 11.6')];
      break;
    case 'pulse':
      children = [iconPath('M1.8 8h2.4l1.5-4.2 2.6 8.4 1.6-4.2h4.3')];
      break;
    case 'gauge':
      children = [iconPath('M2.4 11.6a5.6 5.6 0 0 1 11.2 0'), iconPath('M8 11.4 10.8 6.6'), iconCircle(8, 11.4, 0.9, { fill: 'currentColor', stroke: 'none' })];
      break;
    case 'artifact':
      children = [iconPath('M8 1.9 13.6 4.7v6.6L8 14.1 2.4 11.3V4.7z'), iconPath('M2.4 4.7 8 7.5l5.6-2.8'), iconPath('M8 7.5v6.6')];
      break;
    case 'session':
      children = [iconPath('M2.4 3.2h11.2v7.4H7.2l-2.8 2.6v-2.6H2.4z')];
      break;
    case 'split':
      children = [
        iconRect(2.2, 2.2, 5.1, 5.1, 1.1, { key: 'a' }),
        iconRect(8.7, 2.2, 5.1, 5.1, 1.1, { key: 'b' }),
        iconRect(2.2, 8.7, 5.1, 5.1, 1.1, { key: 'c' }),
        iconRect(8.7, 8.7, 5.1, 5.1, 1.1, { opacity: 0.42, key: 'd' }),
      ];
      break;
    case 'split-focus':
      children = [iconRect(2.2, 2.2, 11.6, 11.6, 1.6, { opacity: 0.4, key: 'a' }), iconRect(4.6, 4.6, 6.8, 6.8, 1.2, { key: 'b' })];
      break;
    case 'dock':
      children = [iconRect(2.1, 2.6, 11.8, 10.8, 1.8, { key: 'frame' }), iconPath('M9.9 2.6v10.8', { key: 'split' }), iconPath('M11.6 5.6h1.3M11.6 8h1.3M11.6 10.4h1.3', { opacity: 0.55, key: 'lines' })];
      break;
    case 'undo':
      children = [iconPath('M5.4 3.2 2.6 6l2.8 2.8'), iconPath('M2.8 6h6.1a4.2 4.2 0 0 1 0 8.4H5.6')];
      break;
    case 'redo':
      children = [iconPath('M10.6 3.2 13.4 6l-2.8 2.8'), iconPath('M13.2 6H7.1a4.2 4.2 0 0 0 0 8.4h3.3')];
      break;
    case 'agent':
      children = [iconCircle(8, 5, 2.3), iconPath('M3.5 13.4a4.6 4.6 0 0 1 9 0')];
      break;
    case 'home':
      children = [iconPath('M2.4 7.3 8 2.5l5.6 4.8'), iconPath('M4.1 6.5v7h7.8v-7')];
      break;
    case 'timer':
      children = [iconCircle(8, 8.6, 5), iconPath('M8 5.8v2.8l1.9 1.2'), iconPath('M6.4 1.9h3.2')];
      break;
    case 'shield':
      children = [iconPath('M8 1.9 13 3.7v4.1c0 3-2 5.2-5 6.3-3-1.1-5-3.3-5-6.3V3.7z'), iconPath('M5.9 7.9 7.4 9.4l2.9-3')];
      break;
    case 'columns':
      children = [iconRect(2.2, 3, 11.6, 10, 1.4), iconPath('M8 3v10')];
      break;
    // Small action glyphs the lists lean on instead of text buttons.
    case 'play':
      children = [iconPath('M5.4 3.4 12.4 8l-7 4.6V3.4Z')];
      break;
    case 'edit':
      children = [iconPath('M11.1 2.6 13.4 4.9 5.6 12.7 2.6 13.4l.7-3 7.8-7.8Z')];
      break;
    case 'info':
      children = [iconCircle(8, 8, 5.6), iconPath('M8 7.2v4'), iconPath('M8 4.9v.9')];
      break;
    case 'eye':
      children = [iconPath('M1.8 8S4.3 3.9 8 3.9 14.2 8 14.2 8 11.7 12.1 8 12.1 1.8 8 1.8 8Z'), iconCircle(8, 8, 1.9)];
      break;
    case 'send':
      children = [iconPath('M14 2 2.6 6.6l4.3 2.1 2.1 4.3z'), iconPath('M14 2 6.9 8.7')];
      break;
    case 'grip':
      children = [
        iconCircle(6, 5, 1.1, { fill: 'currentColor', stroke: 'none', key: 'a' }),
        iconCircle(10, 5, 1.1, { fill: 'currentColor', stroke: 'none', key: 'b' }),
        iconCircle(6, 8, 1.1, { fill: 'currentColor', stroke: 'none', key: 'c' }),
        iconCircle(10, 8, 1.1, { fill: 'currentColor', stroke: 'none', key: 'd' }),
        iconCircle(6, 11, 1.1, { fill: 'currentColor', stroke: 'none', key: 'e' }),
        iconCircle(10, 11, 1.1, { fill: 'currentColor', stroke: 'none', key: 'f' }),
      ];
      break;
    case 'relay':
      children = [
        iconPath('M2.8 6.6a5.3 5.3 0 0 1 9-3.1', { key: 'a' }),
        iconPath('M13.2 9.4a5.3 5.3 0 0 1-9 3.1', { key: 'b' }),
        iconPath('M11.9 2.2v3.3H8.6', { key: 'c' }),
        iconPath('M4.1 13.8v-3.3h3.3', { key: 'd' }),
      ];
      break;
    case 'radar':
      children = [
        iconCircle(8, 8, 5.6, { key: 'a' }),
        iconCircle(8, 8, 2.4, { key: 'b' }),
        iconPath('M8 8 12.1 4.6', { key: 'c' }),
        iconCircle(8, 8, 0.9, { fill: 'currentColor', stroke: 'none', key: 'd' }),
      ];
      break;
    default:
      children = [iconCircle(8, 8, 4.8)];
  }
  return h('svg', common, children);
}

function RadarGlyph(props) {
  const size = props.size || 18;
  return h('svg', {
    viewBox: '0 0 16 16',
    width: size,
    height: size,
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.25,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': 'true',
    focusable: 'false',
    className: cx('dsr-radar', props.active && 'is-active', props.className),
  }, [
    iconCircle(8, 8, 6.2, { opacity: 0.28, key: 'a' }),
    iconCircle(8, 8, 3.2, { opacity: 0.45, key: 'b' }),
    h('path', { d: 'M8 8V1.8', className: 'dsr-radar__sweep', key: 'sweep' }),
    h('circle', { cx: 8, cy: 8, r: 1.05, fill: 'currentColor', stroke: 'none', key: 'dot' }),
  ]);
}

function ToolGlyph(props) {
  const names = { code: 'code', file: 'file', search: 'search', deliver: 'deliver', plan: 'plan', job: 'job', image: 'image', computer: 'computer', tool: 'tool' };
  return h('span', { className: 'dsr-tool-glyph' }, h(Icon, { name: names[props.category] || 'tool', size: props.size || 14 }));
}

function IconButton(props) {
  return h('button', {
    type: 'button',
    className: cx('dsr-icon-btn', props.active && 'is-active', props.className),
    'aria-label': props.label,
    title: props.title || props.label,
    disabled: props.disabled,
    onClick: props.onClick,
    'aria-pressed': props.active === undefined ? undefined : props.active,
  }, props.children || h(Icon, { name: props.name, size: 15 }));
}

function Badge(props) {
  return h('span', { className: cx('dsr-badge', props.tone && 'is-' + props.tone) }, props.children);
}

function Progress(props) {
  if (props.busy) return h('span', { className: cx('dsr-progress', 'is-busy', props.className), 'aria-hidden': 'true' }, h('span', { className: 'dsr-progress__fill' }));
  return h('span', {
    className: cx('dsr-progress', props.className),
    role: 'progressbar',
    'aria-valuemin': 0,
    'aria-valuemax': 100,
    'aria-valuenow': Math.round(props.value || 0),
  }, h('span', { className: 'dsr-progress__fill', style: { width: Math.max(0, Math.min(100, props.value || 0)) + '%' } }));
}

function Meter(props) {
  return h('div', { className: 'dsr-meter', 'aria-hidden': 'true' }, h('i', { className: props.warn ? 'is-warn' : undefined, style: { width: Math.max(0, Math.min(100, props.value || 0)) + '%' } }));
}

function Stat(props) {
  const contents = [
    props.icon ? h('span', { className: 'dsr-stat__icon', key: 'i' }, h(Icon, { name: props.icon, size: props.iconSize || 14 })) : null,
    h('span', { className: 'dsr-stat__body', key: 'b' }, [
      h('span', { className: 'dsr-stat__value', key: 'v' }, props.value),
      h('span', { className: 'dsr-stat__label', key: 'l' }, props.label),
    ]),
  ];
  return props.onClick
    ? h('button', { type: 'button', className: 'dsr-stat dsr-stat--button', 'data-tone': props.tone, onClick: props.onClick, title: props.title }, contents)
    : h('div', { className: 'dsr-stat', 'data-tone': props.tone, title: props.title }, contents);
}

function SectionHeader(props) {
  return h('div', { className: 'dsr-section__head' }, [
    h('h3', { className: 'dsr-section__title', key: 't' }, props.title),
    props.count === undefined ? null : h('span', { className: 'dsr-section__count', key: 'c' }, props.count),
  ]);
}

function BoardHead(props) {
  return h('div', { className: 'dsr-board__head' }, [
    props.icon ? h('span', { className: 'dsr-board__mark', key: 'mark' }, h(Icon, { name: props.icon, size: 14 })) : null,
    h('div', { className: 'dsr-board__headcopy', key: 'copy' }, [
      h('h2', { key: 't' }, props.title),
      props.sub ? h('p', { key: 's' }, props.sub) : null,
    ]),
    props.children === undefined || props.children === null ? null : h('div', { className: 'dsr-board__headmeta', key: 'meta' }, props.children),
  ]);
}

function EmptyRadar(props) {
  return h('div', { className: 'dsr-empty' }, [
    h('span', { className: 'dsr-empty__icon', key: 'i' }, h(RadarGlyph, { size: 21 })),
    h('p', { className: 'dsr-empty__title', key: 't' }, props.title || '雷达安静'),
    h('p', { className: 'dsr-empty__text', key: 'x' }, props.text || '没有正在运行的会话。开始一个新任务后，这里会显示步骤、工具、token 和交付物。'),
    h('div', { className: 'dsr-empty__actions', key: 'a' }, [
      props.onRecent ? h('button', { type: 'button', className: 'dsr-button', key: 'r', onClick: props.onRecent }, '看看最近会话') : null,
      props.onNew ? h('button', { type: 'button', className: 'dsr-button dsr-button--primary', key: 'n', onClick: props.onNew }, h(Icon, { name: 'plus', size: 14 }), '新建会话') : null,
    ]),
  ]);
}

function SkeletonRows(props) {
  const count = props.count || 4;
  return h('div', { className: 'dsr-skeleton', 'aria-label': '正在载入会话' }, Array.from({ length: count }, function (_, index) {
    return h('div', { className: 'dsr-skeleton__row', key: index });
  }));
}

function SearchBox(props) {
  return h('div', { className: 'dsr-search' }, [
    h(Icon, { name: 'search', size: 14, key: 'i' }),
    h('input', {
      key: 'input',
      ref: props.inputRef,
      value: props.value,
      onChange: function (event) { props.onChange(event.target.value); },
      onKeyDown: function (event) {
        if (event.key === 'Enter') { event.preventDefault(); if (props.onSubmit) props.onSubmit(); }
      },
      placeholder: props.placeholder || '筛选标题、工作区或工具',
      'aria-label': props.placeholder || '筛选会话',
      autoFocus: props.autoFocus,
      spellCheck: false,
    }),
    props.value ? h('button', { type: 'button', key: 'clear', onClick: function () { props.onChange(''); }, 'aria-label': '清除搜索' }, h(Icon, { name: 'close', size: 12 })) : null,
  ]);
}

function ReviewDot(props) {
  return h('span', {
    className: cx('dsr-review-dot', props && props.inline && 'is-inline'),
    role: 'img',
    'aria-label': '最近完成，尚未验收',
    title: '最近完成，尚未验收',
  });
}

/** Waiting badges carry how long the session has been blocked on the user. */
function waitingSuffix(entry) {
  const ms = Number(entry.waitingMs) || 0;
  return ms >= 15000 ? ' · ' + formatDuration(ms) : '';
}

function badgeForStatus(entry) {
  if (entry.status === 'approval') return h(Badge, { tone: 'warn' }, '等你审批' + waitingSuffix(entry));
  if (entry.status === 'question') return h(Badge, { tone: 'warn' }, '等你回答' + waitingSuffix(entry));
  if (entry.stalled === true) return h(Badge, { tone: 'alert' }, '疑似卡住 ' + formatDuration(entry.stalledMs));
  if (entry.status === 'migration') return h(Badge, { tone: 'warn' }, '需迁移');
  if (entry.origin === 'subagent') return h(Badge, null, '子会话');
  if (entry.queueLength > 0) return h(Badge, { tone: 'accent' }, '队列 ' + entry.queueLength);
  return null;
}

function isLiveEntry(entry) {
  return entry.status === 'running' || entry.status === 'tool' || entry.status === 'approval' || entry.status === 'question';
}

function sessionSubline(entry, now) {
  const parts = [];
  if (entry.current) parts.push('当前对话');
  if (entry.workspace) parts.push(entry.workspace);
  if (entry.model) parts.push(entry.model);
  if (entry.turn > 0) parts.push('T' + entry.turn + ' · S' + entry.step);
  parts.push(formatRelative(entry.updatedAt, now));
  return parts;
}

/** The user-chosen safety window as a short label, e.g. "5 分钟". */
function stallWindowLabel(ms) {
  const minutes = Math.round(((Number(ms) || STALL_AFTER_MS) / 60000) * 10) / 10;
  return (Number.isInteger(minutes) ? String(minutes) : minutes.toFixed(1)) + ' 分钟';
}

function liveLine(entry) {
  if (entry.stalled === true) {
    return {
      icon: h(Icon, { name: 'warning', size: 14 }),
      label: '疑似卡住',
      detail: entry.currentTool
      ? '这次工具调用已经跑了 ' + formatDuration(entry.stalledMs) + '，超出安全区间 ' + stallWindowLabel(entry.stallAfterMs) + '，可停止后重试'
      : '已 ' + formatDuration(entry.stalledMs) + ' 没有新事件，超出安全区间 ' + stallWindowLabel(entry.stallAfterMs) + '，可停止后重试',
      elapsed: entry.turnTimeMs > 0 ? formatDuration(entry.turnTimeMs) : '',
    };
  }
  if (entry.currentTool) {
    return {
      icon: h(ToolGlyph, { category: entry.currentTool.category, size: 14 }),
      label: entry.currentTool.label,
      detail: entry.currentTool.detail || entry.currentTool.name,
      elapsed: formatDuration(entry.currentTool.elapsedMs),
    };
  }
  if (entry.status === 'approval') return { icon: h(Icon, { name: 'warning', size: 14 }), label: '等待审批', detail: entry.waitingMs > 0 ? '已经等了 ' + formatDuration(entry.waitingMs) : '任务暂停，处理后会继续', elapsed: entry.waitingMs > 0 ? formatDuration(entry.waitingMs) : formatDuration(entry.turnTimeMs) };
  if (entry.status === 'question') return { icon: h(Icon, { name: 'warning', size: 14 }), label: '等待回答', detail: entry.waitingMs > 0 ? '已经等了 ' + formatDuration(entry.waitingMs) : 'Agent 正在等你补充信息', elapsed: entry.waitingMs > 0 ? formatDuration(entry.waitingMs) : formatDuration(entry.turnTimeMs) };
  if (entry.running) return { icon: h(Icon, { name: 'spark', size: 14 }), label: entry.phaseLabel, detail: entry.currentTodo ? entry.currentTodo.content : (entry.reasoning || '正在推进本轮任务'), elapsed: formatDuration(entry.turnTimeMs) };
  if (entry.lastAction) return { icon: h(ToolGlyph, { category: toolCategory(entry.lastAction.name), size: 14 }), label: entry.lastAction.label, detail: entry.lastAction.detail || entry.lastAction.name, elapsed: entry.lastAction.durationMs ? formatDuration(entry.lastAction.durationMs) : '' };
  return { icon: h(Icon, { name: 'clock', size: 14 }), label: entry.statusLabel, detail: entry.lastText || '还没有可展示的动作', elapsed: entry.lastEventAgo !== null ? formatRelative(entry.lastEventAt, Date.now()) : '' };
}

function SessionRow(props) {
  const entry = props.entry;
  const now = props.now;
  const live = liveLine(entry);
  const meta = sessionSubline(entry, now);
  return h('div', {
    className: cx('dsr-session-row', props.selected && 'is-selected', props.compact && 'is-compact', entry.unread && 'is-review', entry.stalled && 'is-stalled'),
    'data-tone': entry.status,
    'data-stalled': entry.stalled === true ? 'true' : undefined,
    'data-session-id': entry.id,
  }, [
    entry.unread ? h(ReviewDot, { key: 'review' }) : null,
    h('button', {
      type: 'button',
      className: 'dsr-row-main',
      key: 'main',
      onClick: function () { openOrDetail(props, entry.id); },
      onDoubleClick: function () { if (typeof props.onOpenFull === 'function') props.onOpenFull(entry.id); },
      title: '进入会话：' + entry.title + '（双击看详情全屏）',
      'aria-label': '进入会话 ' + entry.title + (entry.unread ? '（最近完成，尚未验收）' : ''),
    }, [
      h('span', { className: 'dsr-dot', key: 'dot', 'aria-hidden': 'true' }),
      h('span', { className: 'dsr-row-body', key: 'body' }, [
        h('span', { className: 'dsr-row-top', key: 'top' }, [
          h('span', { className: 'dsr-row-title', key: 'title', title: entry.title }, entry.title),
          badgeForStatus(entry),
        ]),
        h('span', { className: 'dsr-row-meta', key: 'meta' }, meta.map(function (part, index) {
          return [
            index > 0 ? h('span', { className: 'sep', key: 's' + index, 'aria-hidden': 'true' }, '·') : null,
            h('span', { key: 'm' + index, title: part }, part),
          ];
        })),
        h('span', { className: 'dsr-row-live', key: 'live' }, [
          live.icon,
          h('span', { className: 'dsr-live-label', key: 'label' }, live.label),
          h('span', { className: 'dsr-live-detail', key: 'detail' }, live.detail),
          live.elapsed ? h('span', { className: 'dsr-live-elapsed', key: 'time' }, live.elapsed) : null,
        ]),
        entry.progress ? h(Progress, { key: 'progress', value: entry.progress.percent }) : entry.running ? h(Progress, { key: 'progress', busy: true }) : null,
        h('span', { className: 'dsr-row-bottom', key: 'bottom' }, [
          (entry.turnTimeMs > 0 || entry.totalTimeMs > 0) ? h('span', { className: 'dsr-metric', key: 'time', title: '本轮 / 累计运行' }, [
            h(Icon, { name: 'clock', size: 11, key: 'i' }),
            h('span', { key: 't' }, '本轮 ', h('strong', null, formatDuration(entry.turnTimeMs))),
            h('span', { key: 'sep', className: 'sep' }, '·'),
            h('span', { key: 'total' }, '总 ', h('strong', null, formatDuration(entry.totalTimeMs))),
          ]) : null,
          entry.tokenTotal > 0 ? h('span', { className: 'dsr-metric', key: 'tokens', title: '本会话累计 token' }, h(Icon, { name: 'token', size: 11 }), h('strong', null, formatTokens(entry.tokenTotal)), ' tok') : null,
          entry.contextPercent !== null ? h('span', { className: 'dsr-metric', key: 'ctx', title: '当前上下文占用' }, [
            h('span', { key: 'l' }, 'ctx ', h('strong', null, entry.contextPercent + '%')),
            h('span', { className: 'dsr-mini-bar', key: 'b' }, h('i', { style: { width: entry.contextPercent + '%', background: entry.contextPercent >= 85 ? 'var(--dsr-amber)' : undefined } })),
          ]) : null,
          entry.deliverableCount > 0 ? h('span', { className: 'dsr-metric', key: 'files', title: '已捕获的改动/交付文件' }, h(Icon, { name: 'file', size: 11 }), h('strong', null, entry.deliverableCount), ' 产物') : null,
        ]),
      ]),
    ]),
    h('div', { className: 'dsr-row-actions', key: 'actions' }, [
      props.onSplit ? h(IconButton, { key: 'split', name: entry.split ? 'split-focus' : 'split', label: entry.split ? '从分屏移除' : '加入分屏监控', active: entry.split === true, onClick: function () { props.onSplit(entry.id); } }) : null,
      props.onProtect ? h(IconButton, { key: 'protect', name: 'lock', label: entry.protected ? '取消保护' : '保护：不自动归档、不自动删除', active: entry.protected === true, onClick: function () { props.onProtect(entry.id); } }) : null,
      props.onPin ? h(IconButton, { key: 'pin', name: entry.pinned ? 'pin-filled' : 'pin', label: entry.pinned ? '取消固定' : '固定到标签栏', active: entry.pinned, onClick: function () { props.onPin(entry.id); } }) : null,
      props.onSelect ? h(IconButton, { key: 'detail', name: 'eye', label: '打开侧边详情', onClick: function () { props.onSelect(entry.id); } }) : null,
    ]),
  ]);
}

const PREF_TABS = [
  { value: 'scope', label: '范围', icon: 'calendar' },
  { value: 'split', label: '分屏', icon: 'split' },
  { value: 'archive', label: '归档', icon: 'archive' },
  { value: 'display', label: '显示', icon: 'settings' },
];

function PrefsSidebar(props) {
  const [tab, setTab] = useState('scope');
  const prefs = props.prefs || {};
  const controller = props.controller;
  const [stallDraft, setStallDraft] = useState(String(normalizeStallMinutes(prefs.stallMinutes)));
  useEffect(function () {
    setStallDraft(String(normalizeStallMinutes(prefs.stallMinutes)));
  }, [prefs.stallMinutes]);
  const commitStall = function (raw) {
    const next = normalizeStallMinutes(raw);
    setStallDraft(String(next));
    set('stallMinutes', next);
  };
  const set = function (key, value) {
    if (controller && typeof controller.setPref === 'function') controller.setPref(key, value);
  };
  const close = props.onClose;
  const defaultRange = prefs.defaultRange || '7d';
  const scope = h('div', { className: 'dsr-settings__section', key: 'scope' }, [
    h('div', { className: 'dsr-settings__section-head', key: 'head' }, [
      h('span', { className: 'dsr-settings__section-title', key: 't' }, '默认时间范围'),
      h('span', { className: 'dsr-settings__badge', key: 'b' }, '浏览'),
    ]),
    h('p', { className: 'dsr-settings__note', key: 'note' }, '打开实况、工作区与用量时默认使用这个范围；统计信息页有自己的区间设置，各页仍可临时调整。'),
    h('div', { className: 'dsr-settings__range', key: 'ranges', role: 'group', 'aria-label': '默认时间范围' }, TIME_FILTERS.map(function (item) {
      const active = defaultRange === item.value;
      return h('button', {
        type: 'button', key: item.value, className: cx('dsr-settings__range-btn', active && 'is-active'),
        'aria-pressed': active, onClick: function () { set('defaultRange', item.value); },
      }, item.label);
    })),
    h('p', { className: 'dsr-settings__hint', key: 'hint' }, '默认：近 7 天。筛选条里的「全部时间」可以看到更早的历史。'),
  ]);
  const display = h('div', { className: cx('dsr-settings__section', 'dsr-ws-settings'), key: 'display' }, [
    h('span', { className: 'dsr-ws-group__title', key: 'title' }, [h(Icon, { name: 'settings', size: 12, key: 'i' }), h('span', { key: 'x' }, '显示与提醒')]),
    h(WsSettingRow, {
      key: 'subagents', icon: 'agent', title: '显示子会话', sub: '把子代理会话一起列出来',
      children: h(WsSwitch, { checked: prefs.includeSubagents !== false, onChange: function (value) { set('includeSubagents', value); } }),
    }),
    h(WsSettingRow, {
      key: 'compact', icon: 'layers', title: '紧凑卡片', sub: '卡片只留一行摘要',
      children: h(WsSwitch, { checked: prefs.compact === true, onChange: function (value) { set('compact', value); } }),
    }),
    h(WsSettingRow, {
      key: 'badge', icon: 'check', title: '完成待验收提醒', sub: '跑完但还没点开时留个标记',
      children: h(WsSwitch, { checked: prefs.completionBadge !== false, onChange: function (value) { set('completionBadge', value); } }),
    }),
    h(WsSettingRow, {
      key: 'stall', icon: 'timer', title: '疑似卡住的安全区间',
      sub: '跑过这个时长才提醒',
      children: h('span', { className: 'dsr-settings__unit' }, [
        h('input', {
          key: 'input',
          type: 'number',
          className: 'dsr-settings__num',
          min: STALL_MINUTES_MIN,
          max: STALL_MINUTES_MAX,
          step: 1,
          inputMode: 'numeric',
          value: stallDraft,
          'aria-label': '疑似卡住的安全区间（分钟）',
          onChange: function (event) { setStallDraft(event.target.value); },
          onBlur: function () { commitStall(stallDraft); },
          onKeyDown: function (event) {
            if (event.key !== 'Enter') return;
            event.preventDefault();
            commitStall(stallDraft);
          },
        }),
        h('span', { className: 'dsr-settings__suffix', key: 'suffix' }, '分钟'),
        h('button', {
          type: 'button', key: 'reset', className: 'dsr-settings__reset',
          title: '恢复默认 ' + STALL_MINUTES_DEFAULT + ' 分钟', 'aria-label': '把安全区间恢复为默认 ' + STALL_MINUTES_DEFAULT + ' 分钟',
          onClick: function () { commitStall(STALL_MINUTES_DEFAULT); },
        }, '默认'),
      ]),
    }),
    h('p', { className: 'dsr-ws-hint', key: 'stall-hint' }, '一次工具调用跑过这个时长（或运行中静默这么久）才标成「疑似卡住」，可填 ' + STALL_MINUTES_MIN + '–' + STALL_MINUTES_MAX + ' 分钟。'),
  ]);
  // Split, dock and archive policy live in their own sections: the old quick
  // navigation strip has been replaced by the browser-style tab bar.
  const splitSettings = h(SplitSettings, { key: 'split', controller: controller, prefs: prefs, state: props.state || {} });
  const archiveSettings = h(ArchiveSettings, { key: 'archive', controller: controller, prefs: prefs, state: props.state || {} });
  const content = tab === 'split' ? splitSettings
    : tab === 'archive' ? archiveSettings
      : tab === 'display' ? display
        : scope;
  return h('div', { className: cx('dsr-settings', props.variant && 'dsr-settings--' + props.variant) }, [
    h('header', { className: 'dsr-settings__head', key: 'head' }, [
      h('span', { className: 'dsr-settings__mark', key: 'mark' }, h(Icon, { name: 'settings', size: 15 })),
      h('div', { className: 'dsr-settings__headcopy', key: 'copy' }, [
        h('h2', { className: 'dsr-settings__title', key: 'title' }, '设置'),
        h('p', { className: 'dsr-settings__sub', key: 'sub' }, '范围 · 分屏 · 归档 · 显示'),
      ]),
      close ? h(IconButton, { key: 'close', name: 'close', label: '关闭设置', onClick: close }) : null,
    ]),
    h('div', { className: 'dsr-settings__tabs', key: 'tabs', role: 'tablist', 'aria-label': '设置分类' }, PREF_TABS.map(function (item) {
      return h('button', {
        type: 'button', key: item.value, role: 'tab', 'aria-selected': tab === item.value,
        title: item.label,
        className: cx('dsr-settings__tab', tab === item.value && 'is-active'),
        onClick: function () { setTab(item.value); },
      }, [h(Icon, { name: item.icon, size: 12, key: 'i' }), h('span', { key: 't' }, item.label)]);
    })),
    h('div', { className: 'dsr-settings__body', key: 'body', role: 'tabpanel' }, content),
    h('footer', { className: 'dsr-settings__foot', key: 'foot' }, [h(Icon, { name: 'check', size: 11, key: 'i' }), h('span', { key: 't' }, '自动保存到本机浏览器')]),
  ]);
}

function PrefsMenu(props) {
  const [open, setOpen] = useState(false);
  const wrap = useRef(null);
  useEffect(function () {
    if (!open) return;
    const close = function (event) {
      if (wrap.current !== null && !wrap.current.contains(event.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', close, true);
    return function () { document.removeEventListener('pointerdown', close, true); };
  }, [open]);
  return h('div', { className: 'dsr-prefs', ref: wrap }, [
    h(IconButton, { key: 'button', name: 'settings', label: '雷达显示设置', active: open, onClick: function () { setOpen(function (value) { return !value; }); } }),
    open ? h('div', { className: 'dsr-prefs__menu dsr-prefs__menu--dock', key: 'menu', role: 'dialog', 'aria-label': '雷达设置' }, h(PrefsSidebar, { controller: props.controller, prefs: props.prefs, state: props.state, variant: 'dock', onClose: function () { setOpen(false); } })) : null,
  ]);
}

function SearchResultsPanel(props) {
  const state = props.state;
  if (state.ui.searchStatus === 'idle') return null;
  if (state.ui.searchStatus === 'loading') return h('div', { className: 'dsr-search-results' }, h(SkeletonRows, { count: 3 }));
  if (state.ui.searchStatus === 'error') return h('div', { className: 'dsr-banner is-error' }, [h(Icon, { name: 'warning', size: 13 }), h('span', null, state.error || '搜索失败')]);
  if (state.ui.searchResults.length === 0) return h('div', { className: 'dsr-search-results dsr-search-results--empty' }, '没有命中。试试更短的关键词。');
  return h('div', { className: 'dsr-search-results' }, [
    h('div', { className: 'dsr-search-results__head', key: 'head' }, '消息命中 · ' + state.ui.searchResults.length + ' 条'),
    ...state.ui.searchResults.map(function (item) {
      return h('button', { type: 'button', className: 'dsr-result', key: item.sessionId, onClick: function () { props.onOpen(item.sessionId); } }, [
        h('span', { className: 'dsr-result__title', key: 't' }, item.title),
        h('span', { className: 'dsr-result__snippet', key: 's' }, item.snippet || '（没有可展示的摘要）'),
        h('span', { className: 'dsr-result__meta', key: 'm' }, item.workspace || ''),
      ]);
    }),
  ]);
}

function DockFooter(props) {
  const state = props.state;
  return h('div', { className: 'dsr-dock__foot' }, [
    h('span', { className: cx('dsr-footer__status', 'is-' + state.streaming), key: 'status' }, [
      h('span', { className: 'dsr-dot', 'aria-hidden': 'true' }),
      state.streaming === 'reconnecting' ? '事件流重连中' : state.streaming === 'live' ? '实时' : '目录已同步',
    ]),
    h('span', { className: 'dsr-dock__foottext', key: 'hint' }, '本轮与总计按事件 / sessionStats 计算'),
  ]);
}

function Dock(props) {
  const controller = props.controller;
  const state = useRadar(controller);
  const now = useNow(1000);
  const inputRef = useRef(null);
  const open = state.ui.open;
  useShortcutFallback(controller);
  useEffect(function () {
    if (!open) return;
    const timer = setTimeout(function () {
      const input = inputRef.current;
      if (input) input.focus({ preventScroll: true });
    }, 70);
    return function () { clearTimeout(timer); };
  }, [open]);
  useEffect(function () {
    if (!open) return;
    const keydown = function (event) {
      if (event.key !== 'Escape') return;
      // Escape leaves the full-screen dialog first; the detail panel handles that
      // and stops the event, so this only runs when there is nothing to leave.
      if (state.detailFull === true) return;
      event.preventDefault();
      if (state.ui.selectedId !== null) controller.back();
      else controller.close();
    };
    window.addEventListener('keydown', keydown, true);
    return function () { window.removeEventListener('keydown', keydown, true); };
  }, [open, state.ui.selectedId, state.detailFull, controller]);
  // The dock is the radar's only surface: no floating rail to drag around, no
  // button parked over the conversation. It opens from the Sidebar entry, the
  // keyboard shortcut or the settings sheet.
  if (!open) return null;
  const filtered = filterEntries(state.entries, state.ui.query);
  const recent = sortEntries(filtered, 'recent');
  const pinned = recent.filter(function (entry) { return entry.pinned; });
  const pinnedIds = new Set(pinned.map(function (entry) { return entry.id; }));
  const live = sortEntries(filtered.filter(function (entry) { return isLiveEntry(entry) && !pinnedIds.has(entry.id); }), 'live');
  const recentTailSource = recent.filter(function (entry) { return !pinnedIds.has(entry.id); });
  const liveIds = new Set(live.map(function (entry) { return entry.id; }));
  const recentTail = recentTailSource.filter(function (entry) { return !liveIds.has(entry.id); }).slice(0, 6);
  const selected = state.selected;
  const dockPool = state.entries.concat(state.archivedEntries || []);
  let body;
  if (selected) {
    body = h(DetailPanel, {
      key: 'detail',
      entry: selected,
      controller: controller,
      now: now,
      variant: 'dock',
      entries: dockPool,
      fork: state.fork,
      canFork: state.canFork !== false,
      full: state.detailFull === true,
      onFull: function (value) { controller.setDetailFull(value); },
      onSelect: function (id) { controller.select(id); },
      onOpenFull: function (id) { controller.openFullDetail(id); },
      onBack: function () { controller.back(); },
    });
  } else {
    const items = [];
    if (state.error) items.push(h('div', { className: 'dsr-banner is-error', key: 'error' }, [h(Icon, { name: 'warning', size: 13 }), h('span', null, state.error), h('button', { type: 'button', className: 'dsr-banner__action', onClick: function () { controller.refresh(); } }, '重试')]));
    if (state.streaming === 'reconnecting') items.push(h('div', { className: 'dsr-banner', key: 'reconnect' }, [h(Icon, { name: 'warning', size: 13 }), h('span', null, '事件流正在重连，数字可能滞后几秒。')]));
    if (state.ui.searchStatus !== 'idle') items.push(h(SearchResultsPanel, { key: 'search', state: state, onOpen: function (id) { controller.openSession(id); } }));
    if (state.phase !== 'ready' && state.entries.length === 0) items.push(h(SkeletonRows, { key: 'skeleton', count: 4 }));
    else if (state.ui.tab === 'live') items.push(h('section', { className: 'dsr-section', key: 'live' }, [
      h(SectionHeader, { key: 'head', title: '进行中', count: live.length }),
      live.length === 0 ? h(EmptyRadar, { key: 'empty', compact: true, onRecent: function () { controller.setTab('recent'); } }) : live.map(function (entry) {
        return h(SessionRow, { key: entry.id, entry: entry, now: now, compact: state.prefs.compact, onSelect: function (id) { controller.openDetail(id); }, onOpenFull: function (id) { controller.openFullDetail(id); }, onOpen: function (id) { controller.openSession(id); }, onPin: function (id) { controller.togglePin(id); }, onSplit: function (id) { if (entry.split === true) controller.removeFromSplit(id); else controller.addToSplit(id); }, onProtect: function (id) { controller.toggleProtected(id); } });
      }),
    ]));
    if (state.ui.tab === 'live' && recentTail.length > 0) items.push(h('section', { className: 'dsr-section', key: 'recent' }, [
      h(SectionHeader, { key: 'head', title: '最近', count: recentTailSource.length }),
      ...recentTail.map(function (entry) {
        return h(SessionRow, { key: entry.id, entry: entry, now: now, compact: true, onSelect: function (id) { controller.openDetail(id); }, onOpenFull: function (id) { controller.openFullDetail(id); }, onOpen: function (id) { controller.openSession(id); }, onPin: function (id) { controller.togglePin(id); } });
      }),
    ]));
    if (state.ui.tab === 'recent') items.push(h('section', { className: 'dsr-section', key: 'recent' }, [
      h(SectionHeader, { key: 'head', title: '最近会话', count: recentTailSource.length }),
      recentTailSource.length === 0 ? h(EmptyRadar, { key: 'empty', compact: true }) : recentTailSource.map(function (entry) {
        return h(SessionRow, { key: entry.id, entry: entry, now: now, compact: state.prefs.compact, onSelect: function (id) { controller.openDetail(id); }, onOpenFull: function (id) { controller.openFullDetail(id); }, onOpen: function (id) { controller.openSession(id); }, onPin: function (id) { controller.togglePin(id); }, onSplit: function (id) { if (entry.split === true) controller.removeFromSplit(id); else controller.addToSplit(id); }, onProtect: function (id) { controller.toggleProtected(id); } });
      }),
    ]));
    if (state.ui.tab === 'pinned') items.push(h('section', { className: 'dsr-section', key: 'pinned' }, [
      h(SectionHeader, { key: 'head', title: '正在跟踪', count: pinned.length }),
      pinned.length === 0 ? h('div', { className: 'dsr-banner' }, '点会话卡片上的图钉把它固定到顶部标签栏，也会出现在右侧会话坞和分屏选择里。') : pinned.map(function (entry) {
        return h(SessionRow, { key: entry.id, entry: entry, now: now, compact: state.prefs.compact, onSelect: function (id) { controller.openDetail(id); }, onOpenFull: function (id) { controller.openFullDetail(id); }, onOpen: function (id) { controller.openSession(id); }, onPin: function (id) { controller.togglePin(id); }, onSplit: function (id) { if (entry.split === true) controller.removeFromSplit(id); else controller.addToSplit(id); }, onProtect: function (id) { controller.toggleProtected(id); } });
      }),
    ]));
    body = h('div', { className: 'dsr-scroll' }, items);
  }
  return h(Fragment, null, [
    h('div', { className: 'dsr-scrim', key: 'scrim', onClick: function () { controller.close(); } }),
    h('aside', { className: 'dsr-dock', key: 'dock', id: 'dsr-dock', 'data-glyph-external': '' }, [
      h('header', { className: 'dsr-dock__head', key: 'head' }, [
        h('div', { className: 'dsr-brand', key: 'brand' }, [
          h('span', { className: 'dsr-brand__mark', key: 'mark' }, h(RadarGlyph, { size: 18, active: live.length > 0 })),
          h('div', { className: 'dsr-brand__copy', key: 'copy' }, [
            h('h2', { className: 'dsr-brand__title', key: 't' }, '会话雷达'),
            h('p', { className: 'dsr-brand__sub', key: 's' }, (state.counts.active + state.counts.waiting) + ' 个任务进行中 · ' + (state.counts.workspaces || 0) + ' 个工作区'),
          ]),
        ]),
        h('div', { className: 'dsr-header-actions', key: 'actions' }, [
          h(IconButton, { key: 'expand', name: 'expand', label: '打开总览', onClick: function () { controller.openOverview(); } }),
          h(IconButton, { key: 'close', name: 'close', label: '关闭会话雷达', onClick: function () { controller.close(); } }),
        ]),
      ]),
      h('div', { className: 'dsr-stats', key: 'stats' }, [
        h(Stat, { key: 'active', icon: 'pulse', iconSize: 13, tone: 'green', label: '运行中', value: String(state.counts.active), title: '正在执行或调用工具' }),
        h(Stat, { key: 'waiting', icon: 'warning', iconSize: 13, tone: 'amber', label: '等待你', value: String(state.counts.waiting), title: '审批或回答后继续' }),
        state.counts.stalled > 0 ? h(Stat, { key: 'stalled', icon: 'warning', iconSize: 13, tone: 'red', label: '卡住', value: String(state.counts.stalled), title: '工具调用或运行中的静默超过安全区间（' + stallWindowLabel(state.stallAfterMs) + '）才提醒，可以停止后重试' }) : null,
        h(Stat, { key: 'unread', icon: 'check', iconSize: 13, tone: 'green', label: '待验收', value: String(state.counts.unread), onClick: state.counts.unread > 0 ? function () { controller.clearUnread(); } : undefined, title: '最近完成且尚未点开验收的会话；点击清除提醒' }),
      ]),
      h('div', { className: 'dsr-tabs', key: 'tabs' }, [
        h('button', { type: 'button', className: cx('dsr-tab', state.ui.tab === 'live' && 'is-active'), key: 'live', onClick: function () { controller.setTab('live'); } }, ['实时', h('span', { className: 'dsr-tab__count' }, String(state.counts.active))]),
        h('button', { type: 'button', className: cx('dsr-tab', state.ui.tab === 'recent' && 'is-active'), key: 'recent', onClick: function () { controller.setTab('recent'); } }, ['最近']),
        h('button', { type: 'button', className: cx('dsr-tab', state.ui.tab === 'pinned' && 'is-active'), key: 'pinned', onClick: function () { controller.setTab('pinned'); } }, ['跟踪', h('span', { className: 'dsr-tab__count' }, String(state.counts.pinned || 0))]),
      ]),
      h('div', { className: 'dsr-searchrow', key: 'search' }, [
        h(SearchBox, { key: 'box', value: state.ui.query, onChange: function (value) { controller.setQuery(value); }, onSubmit: function () { controller.searchContent(); }, placeholder: '筛选或搜索会话', inputRef: inputRef }),
        h(IconButton, { key: 'refresh', name: 'refresh', label: '刷新全部数据', onClick: function () { controller.refresh(); } }),
        h(PrefsMenu, { key: 'prefs', controller: controller, prefs: state.prefs, state: state }),
      ]),
      body,
      h(DockFooter, { key: 'foot', state: state }),
    ]),
  ]);
}

function DStat(props) {
  return h('div', { className: 'dsr-dstat' }, [
    h('span', { className: 'dsr-dstat__head', key: 'head' }, [
      h('span', { className: 'dsr-dstat__icon', key: 'i' }, h(Icon, { name: props.icon, size: 11 })),
      h('span', { key: 'l' }, props.label),
    ]),
    h('span', { className: 'dsr-dstat__value', key: 'value' }, props.value, props.unit ? h('small', { key: 'u' }, props.unit) : null),
    props.children,
    props.note ? h('span', { className: 'dsr-file-path', key: 'note', style: { marginTop: '7px' } }, props.note) : null,
  ]);
}

function DetailStats(props) {
  const entry = props.entry;
  const contextLabel = entry.contextPercent === null || entry.contextPercent === undefined ? '—' : entry.contextPercent + '%';
  const contextDetail = entry.contextWindow > 0 ? formatTokens(entry.usagePromptTokens) + ' / ' + formatTokens(entry.contextWindow) : '等待 provider 采样';
  const steps = Number(entry.stats && entry.stats.steps) || entry.step || 0;
  const turns = Number(entry.stats && entry.stats.turns) || entry.turn || 0;
  const rate = Number(entry.tokensPerMinute) || 0;
  const waiting = entry.status === 'approval' || entry.status === 'question';
  const live = entry.status === 'running' || entry.status === 'tool';
  const healthIcon = entry.stalled === true ? 'warning' : waiting ? 'approval' : live ? 'running' : 'check';
  const healthValue = entry.stalled === true ? '疑似卡住' : waiting ? '等你处理' : live ? '正常' : entry.statusLabel;
  const healthNote = entry.stalled === true
    ? (entry.currentTool ? '工具调用 ' + formatDuration(entry.stalledMs) : formatDuration(entry.stalledMs) + ' 无事件') + ' / 区间 ' + stallWindowLabel(entry.stallAfterMs)
    : waiting
      ? '已等待 ' + formatDuration(entry.waitingMs)
      : entry.lastEventAt > 0 ? '最近事件 ' + formatRelative(entry.lastEventAt, Date.now()) : '还没有事件';
  return h('div', { className: 'dsr-detail-stats' }, [
    h(DStat, {
      key: 'ctx', icon: 'context', label: '上下文占用', value: contextLabel, note: contextDetail,
      children: h(Meter, { key: 'm', value: entry.contextPercent || 0, warn: (entry.contextPercent || 0) >= 85 }),
    }),
    h(DStat, {
      key: 'tokens', icon: 'token', label: '累计 token', value: formatTokens(entry.tokenTotal),
      note: entry.tokens ? ('入 ' + formatTokens(entry.tokens.uncachedInputTokens + entry.tokens.cacheReadTokens + entry.tokens.cacheWriteTokens) + ' · 出 ' + formatTokens(entry.tokens.outputTokens)) : '等待 provider 采样',
    }),
    h(DStat, {
      key: 'steps', icon: 'steps', label: '执行步数', value: String(steps),
      note: turns + ' 轮对话 · ' + String(entry.toolCount || 0) + ' 次工具',
    }),
    h(DStat, {
      key: 'rate', icon: 'spark', label: '吞吐', value: rate > 0 ? formatTokens(rate) : '—', unit: rate > 0 ? '/min' : '',
      note: rate > 0 ? '最近一轮的 token 速率' : '本轮结束后估算',
    }),
    h(DStat, {
      key: 'time', icon: 'clock', label: '本轮 / 总计', value: formatDuration(entry.turnTimeMs),
      note: '总计 ' + formatDuration(entry.totalTimeMs),
    }),
    h(DStat, {
      key: 'health', icon: healthIcon, label: '健康', value: healthValue, note: healthNote,
      children: entry.stalled === true || waiting
        ? h(Meter, { key: 'm', value: waiting && entry.waitingMs > 0 ? Math.min(100, entry.waitingMs / 6000) : 100, warn: true })
        : null,
    }),
  ]);
}

function CurrentState(props) {
  const entry = props.entry;
  const waiting = entry.status === 'approval' || entry.status === 'question';
  const tool = entry.currentTool;
  let icon;
  let label;
  let detail;
  if (waiting) {
    icon = h(Icon, { name: 'warning', size: 15 });
    label = entry.statusLabel;
    detail = entry.status === 'approval' ? '处理审批后任务会继续。' : '补充回答后任务会继续。';
  } else if (tool) {
    icon = h(ToolGlyph, { category: tool.category, size: 15 });
    label = tool.label;
    detail = tool.detail || tool.name;
  } else if (entry.running) {
    icon = h(Icon, { name: 'spark', size: 15 });
    label = entry.phaseLabel;
    detail = entry.currentTodo ? entry.currentTodo.content : (entry.reasoning || '正在推进本轮任务');
  } else {
    icon = h(Icon, { name: 'clock', size: 15 });
    label = entry.statusLabel;
    detail = entry.lastText || '还没有可展示的动作';
  }
  return h('div', { className: 'dsr-current' }, [
    h('div', { className: 'dsr-current__top', key: 'top' }, [
      h('span', { className: cx('dsr-current__icon', waiting && 'is-warn'), key: 'i' }, icon),
      h('span', { className: 'dsr-current__label', key: 'label' }, label),
      tool ? h('code', { className: 'dsr-badge', key: 'name' }, tool.name) : null,
      tool ? h('span', { className: 'dsr-live-elapsed', key: 'elapsed' }, formatDuration(tool.elapsedMs)) : null,
    ]),
    h('div', { className: 'dsr-current__detail', key: 'detail' }, detail),
    h('div', { className: 'dsr-current__meta', key: 'meta' }, [
      h('span', { key: 'pos' }, '回合 ' + (entry.turn || 0) + ' · 步骤 ' + (entry.step || 0)),
      entry.queueLength > 0 ? h('span', { key: 'queue' }, '队列 ' + entry.queueLength + ' 条') : null,
      entry.waitingMs > 0 ? h('span', { key: 'wait' }, '已等待 ' + formatDuration(entry.waitingMs)) : null,
      entry.stalled === true ? h('span', { key: 'stalled' }, '疑似卡住 ' + formatDuration(entry.stalledMs)) : null,
      entry.lastEventAt > 0 ? h('span', { key: 'event' }, formatRelative(entry.lastEventAt, Date.now())) : null,
    ]),
  ]);
}

function PlanSection(props) {
  const entry = props.entry;
  if (!Array.isArray(entry.todos) || entry.todos.length === 0) return null;
  return h('section', { className: 'dsr-detail__section' }, [
    h('div', { className: 'dsr-detail__section-head', key: 'head' }, [
      h('h3', { className: 'dsr-detail__section-title', key: 'title' }, '任务计划'),
      h('span', { className: 'dsr-detail__section-meta', key: 'meta' }, entry.progress ? entry.progress.done + ' / ' + entry.progress.total : ''),
    ]),
    h('div', { className: 'dsr-plan', key: 'plan' }, entry.todos.map(function (todo, index) {
      return h('div', { className: 'dsr-plan__item', key: index, 'data-status': todo.status }, [
        h('span', { className: 'dsr-plan__mark', key: 'mark' }, h(Icon, { name: todo.status === 'completed' ? 'check' : todo.status === 'in_progress' ? 'spark' : 'circle', size: 12 })),
        h('span', { className: 'dsr-plan__text', key: 'text' }, todo.content),
      ]);
    })),
  ]);
}

function DeliverablesSection(props) {
  const entry = props.entry;
  const all = Array.isArray(entry.deliverables) ? entry.deliverables : [];
  if (all.length === 0) return null;
  const covered = new Set();
  for (const turn of entry.turns || []) {
    for (const item of turn.deliverables || []) covered.add(item.path);
  }
  const items = all.filter(function (item) { return !covered.has(item.path); });
  if (items.length === 0) return null;
  return h('section', { className: 'dsr-detail__section' }, [
    h('div', { className: 'dsr-detail__section-head', key: 'head' }, [
      h('h3', { className: 'dsr-detail__section-title', key: 'title' }, [
        h(Icon, { name: 'artifact', size: 12, key: 'i' }),
        h('span', { key: 't' }, covered.size > 0 ? '更早的文件改动' : '文件改动'),
      ]),
      h('span', { className: 'dsr-detail__section-meta', key: 'meta' }, items.length + ' 个'),
    ]),
    h('div', { className: 'dsr-files', key: 'files' }, items.slice(0, 8).map(function (item, index) {
      return h('button', { type: 'button', className: 'dsr-file-row', key: index, onClick: function () { props.controller.previewFile(entry.id, item); } }, [
        h('span', { className: 'dsr-file-row__icon', key: 'i' }, h(Icon, { name: item.kind === 'presented' ? 'deliver' : 'artifact', size: 13 })),
        h('span', { className: 'dsr-file-row__name', key: 'n', title: item.path }, item.name || basename(item.path)),
        h('span', { className: 'dsr-file-row__meta', key: 'm' }, shortPath(item.path)),
      ]);
    })),
  ]);
}

function OutputSection(props) {
  const entry = props.entry;
  if (!entry.lastText) return null;
  return h('section', { className: 'dsr-detail__section' }, [
    h('div', { className: 'dsr-detail__section-head', key: 'head' }, [h('h3', { className: 'dsr-detail__section-title', key: 'title' }, '最近输出')]),
    h('p', { className: 'dsr-output', key: 'text' }, entry.lastText),
  ]);
}

/* ---- pi-style conversation tree -----------------------------------------
   Inspired by pi's session tree: entries are individual messages/tool calls,
   branches are children of the entry they were cut from, the active leaf is
   marked, and search/filter/fold/bookmark work over the same flattened tree.
   DSH stores each fork as a child session, so buildConversationTree() stitches
   the inherited prefix back into one shared ancestry before this renders it.
   ------------------------------------------------------------------------ */

function sessionPool(state) {
  const live = Array.isArray(state.entries) ? state.entries : [];
  const archived = Array.isArray(state.archivedEntries) ? state.archivedEntries : [];
  return live.concat(archived);
}

/** One session's rounds, preferring the complete read over the live tail. */
function roundsOf(state, id) {
  const reads = state.tree && state.tree.rounds ? state.tree.rounds : {};
  const read = reads[id] || null;
  if (read !== null && read.status === 'ready') {
    return { turns: Array.isArray(read.turns) ? read.turns : [], nodes: Array.isArray(read.nodes) ? read.nodes : [], status: read.refreshError ? 'error' : 'ready', error: read.error || '' };
  }
  const live = sessionPool(state).find(entry => entry.id === id) || null;
  return {
    turns: read !== null && Array.isArray(read.turns) ? read.turns : (live !== null && Array.isArray(live.turns) ? live.turns : []),
    nodes: read !== null && Array.isArray(read.nodes) ? read.nodes : [],
    status: read !== null ? (read.status || 'idle') : 'idle', error: read?.error || '',
  };
}

function piScopeSessions(forest, pool) {
  const ids = [];
  const walk = function (node) {
    if (!node || node.kind === 'subagent') return;
    ids.push(node.id);
    for (const kid of Array.isArray(node.children) ? node.children : []) walk(kid);
  };
  if (forest && forest.root) walk(forest.root);
  return ids.map(id => pool.find(entry => entry.id === id) || { id });
}

function piSubagentTraces(root) {
  const out = [];
  const walk = function (node) {
    for (const kid of Array.isArray(node?.children) ? node.children : []) {
      if (kid.kind === 'subagent') out.push({ node: kid, parent: node });
      walk(kid);
    }
  };
  if (root) walk(root);
  return out;
}

function PiTreeRow(props) {
  const row = props.row;
  const node = row.node;
  const controller = props.controller;
  const state = props.state;
  const editing = props.editing && props.editing.id === row.id;
  const rewindState = state.rewind && state.rewind.status !== 'idle' ? state.rewind : null;
  const rewinding = rewindState && rewindState.status === 'running' && rewindState.sessionId === node.sessionId
    && (Number(rewindState.turnIndex) || 0) === (Number(node.turn) || 0);
  const rewindBusy = rewindState && rewindState.status === 'running';
  const pending = node.role === 'pending';
  const role = pending ? 'branch' : node.role;
  const cutSeq = node.role === 'user' ? Number(node.seq) - 1 : Number(node.seq);
  const canRewind = !pending && (state.canFork !== false) && typeof controller.rewindFromNode === 'function'
    && Number.isFinite(cutSeq) && cutSeq >= 0;
  const jump = function () {
    if (pending) { if (typeof controller.openTreeIn === 'function') controller.openTreeIn(node.sessionId); return; }
    if (Number(node.turn) > 0 && typeof controller.jumpToRound === 'function') controller.jumpToRound(node.sessionId, node.turn, node.seq);
  };
  const fold = function (event) {
    event.stopPropagation();
    props.onFold(row.id);
  };
  const startEdit = function (event) { event.stopPropagation(); props.onEdit(row.id, node.label || ''); };
  const runRewind = function (event) {
    event.stopPropagation();
    if (!canRewind || rewindBusy) return;
    Promise.resolve(controller.rewindFromNode(node.sessionId, node)).catch(() => {});
  };
  const text = node.preview || node.text || node.id;
  return h('div', {
    className: cx('dsr-pi__row', 'is-' + role, row.active && 'is-active', row.leaf && 'is-leaf', row.folded && 'is-folded', pending && 'is-pending'),
    role: 'treeitem', 'aria-level': row.depth + 1, 'aria-expanded': row.hasChildren ? (row.folded ? 'false' : 'true') : undefined,
    'aria-selected': row.leaf ? 'true' : undefined, 'data-pi-id': row.id, 'data-role': role,
  }, [
    row.hasChildren ? h('button', {
      type: 'button', className: cx('dsr-pi__fold', row.folded && 'is-closed'), key: 'fold',
      title: row.folded ? '展开这一支' : '折叠这一支', 'aria-label': row.folded ? '展开分支' : '折叠分支',
      'aria-expanded': row.folded ? 'false' : 'true', onClick: fold,
    }, h(Icon, { name: row.folded ? 'chevron-right' : 'chevron-down', size: 10 })) : h('span', { className: 'dsr-pi__foldspace', key: 'space', 'aria-hidden': 'true' }),
    h('span', { className: 'dsr-pi__gutter', key: 'gutter', 'aria-hidden': 'true' }, row.prefix),
    row.active ? h('span', { className: 'dsr-pi__pathdot', key: 'path', title: '当前叶子的祖先路径', 'aria-hidden': 'true' }) : null,
    h('button', {
      type: 'button', key: 'main', className: 'dsr-pi__main', title: node.text || text,
      disabled: pending ? false : !(Number(node.turn) > 0), onClick: jump,
    }, [
      node.label ? h('span', { className: 'dsr-pi__label', key: 'label', title: '书签' }, '[' + node.label + '] ') : null,
      h('span', { className: 'dsr-pi__role', key: 'role' }, pending ? '[branch]:' : role + ':'),
      h('span', { className: 'dsr-pi__text', key: 'text' }, ' ' + text),
      props.archived ? h('span', { className: 'dsr-pi__old', key: 'old', title: '旧分支已从左侧会话栏收起' }, '旧分支') : null,
      row.leaf ? h('span', { className: 'dsr-pi__leaf', key: 'leaf' }, '当前') : null,
    ]),
    h('div', { className: 'dsr-pi__actions', key: 'acts' }, [
      h('button', { type: 'button', key: 'bookmark', className: 'dsr-pi__act', title: node.label ? '编辑书签' : '添加书签', 'aria-label': '编辑书签 ' + row.id, onClick: startEdit }, h(Icon, { name: 'edit', size: 10 })),
      pending ? null : h('button', {
        type: 'button', key: 'rewind', className: cx('dsr-pi__act', 'is-rewind', rewinding && 'is-busy'),
        title: canRewind
          ? (node.role === 'user' ? '回退到这条提问之前：生成新分支，旧分支收起' : '回退到这条回复：生成新分支，旧分支收起')
          : '这个条目没有可用的回退位置',
        'aria-label': '回退到此处', disabled: !canRewind || rewindBusy, onClick: runRewind,
      }, h(Icon, { name: 'undo', size: 10 })),
    ]),
    editing ? h('div', { className: 'dsr-pi__editor', key: 'editor' }, [
      h('input', {
        autoFocus: true, value: props.editing.value, maxLength: 60, placeholder: '书签名称，留空移除', 'aria-label': '书签名称',
        onChange: function (event) { props.onEditChange(event.target.value); },
        onKeyDown: function (event) {
          if (event.key === 'Enter') { event.preventDefault(); props.onEditSave(); }
          else if (event.key === 'Escape') { event.preventDefault(); props.onEditCancel(); }
        },
      }),
      h('button', { type: 'button', onClick: props.onEditSave }, '保存'),
      h('button', { type: 'button', onClick: props.onEditCancel }, '取消'),
    ]) : null,
  ]);
}

function PiTreeView(props) {
  const controller = props.controller;
  const state = props.state;
  const sessionId = typeof props.sessionId === 'string' ? props.sessionId : '';
  const pool = useMemo(function () { return sessionPool(state); }, [state.entries, state.archivedEntries]);
  const baseForest = useMemo(function () { return branchForest(pool, state.branches || {}, sessionId); }, [pool, state.branches, sessionId]);
  const scope = useMemo(function () { return piScopeSessions(baseForest, pool); }, [baseForest, pool]);
  const scopeKey = scope.map(item => item.id).join('|');
  useEffect(function () {
    if (typeof controller.ensureRounds !== 'function') return;
    for (const item of scope) controller.ensureRounds(item.id);
  }, [controller, sessionId, scopeKey]);
  const runningKey = scope.filter(item => item.running === true).map(item => item.id).join('|');
  useEffect(function () {
    if (runningKey === '' || typeof controller.refreshRounds !== 'function') return undefined;
    const ids = runningKey.split('|');
    const timer = setInterval(function () {
      if (typeof document !== 'undefined' && document.hidden === true) return;
      for (const id of ids) controller.refreshRounds(id);
    }, 6000);
    return function () { clearInterval(timer); };
  }, [controller, runningKey]);
  const tree = useMemo(function () {
    return buildConversationTree({
      sessions: scope.map(item => ({ id: item.id, title: item.title || item.displayTitle || item.id, updatedAt: item.updatedAt || 0, entry: item, origin: item.origin, nodes: roundsOf(state, item.id).nodes })),
      branches: state.branches || {}, currentId: sessionId, labels: state.tree?.labels || {},
    });
  }, [state.tree?.rounds, state.tree?.labels, state.branches, scopeKey, sessionId]);
  const [filter, setFilter] = useState('default');
  const [query, setQuery] = useState('');
  const [folded, setFolded] = useState([]);
  const [editing, setEditing] = useState(null);
  useEffect(function () { setEditing(null); setFolded([]); }, [sessionId]);
  const flat = useMemo(function () { return flattenPiTree(tree, { filter: filter, query: query, folded: folded }); }, [tree, filter, query, folded]);
  const onFold = function (id) { setFolded(previous => previous.includes(id) ? previous.filter(item => item !== id) : previous.concat(id)); };
  const onEdit = function (id, value) { setEditing({ id: id, value: value }); };
  const onEditSave = function () { if (editing) controller.setTreeLabel(editing.id, editing.value); setEditing(null); };
  const archivedIds = useMemo(function () {
    return new Set((Array.isArray(state.archivedEntries) ? state.archivedEntries : []).map(function (item) { return item.id; }));
  }, [state.archivedEntries]);
  const neighbor = useMemo(function () { return rewindNeighbor(state.branches || {}, sessionId); }, [state.branches, sessionId]);
  const rewind = state.rewind && state.rewind.status !== 'idle' ? state.rewind : null;
  const rewindRelevant = rewind !== null && (rewind.sessionId === sessionId || rewind.parentId === sessionId || rewind.childId === sessionId);
  const rewindNotice = rewindRelevant && rewind.status === 'running'
    ? { kind: 'busy', text: '正在回退并切出新分支…' }
    : rewindRelevant && rewind.status === 'error'
      ? { kind: 'error', text: rewind.error || '回退失败' }
      : null;
  let branchNotice = null;
  if (neighbor !== null) {
    const other = neighbor.otherId;
    const otherEntry = pool.find(function (item) { return item.id === other; });
    const otherTitle = otherEntry ? (otherEntry.title || otherEntry.displayTitle || other) : other;
    const switchTo = function () {
      if (typeof controller.returnToBranch !== 'function') return;
      Promise.resolve(controller.returnToBranch(other, sessionId)).catch(function () {});
    };
    const activateCurrent = function () {
      if (typeof controller.returnToBranch !== 'function') return;
      Promise.resolve(controller.returnToBranch(sessionId, other)).catch(function () {});
    };
    if (neighbor.role === 'child' && archivedIds.has(other)) {
      const fresh = rewind !== null && rewind.status === 'done' && rewind.childId === sessionId && rewind.parentId === other;
      branchNotice = {
        kind: 'done',
        text: fresh
          ? '已回退：新分支已放进左侧会话栏，旧分支已收起。'
          : '旧分支「' + otherTitle + '」已收起，只在这里或会话管理器里可见。',
        action: { label: '回到旧分支', run: switchTo },
      };
    } else if (neighbor.role === 'parent' && archivedIds.has(other)) {
      branchNotice = {
        kind: 'done',
        text: '当前在旧分支，新分支已收起。',
        action: { label: '回到新分支', run: switchTo },
      };
    } else if (neighbor.role === 'parent' && archivedIds.has(sessionId)) {
      branchNotice = {
        kind: 'busy',
        text: '正在查看已收起的旧分支；设为当前分支后会回到左侧会话栏。',
        action: { label: '回到旧分支', run: activateCurrent },
      };
    }
  }
  const notice = state.tree?.notice || null;
  const fork = state.fork && state.fork.status !== 'idle' ? state.fork : null;
  const shownNotice = notice || (fork ? { kind: fork.status === 'error' ? 'error' : fork.status === 'done' ? 'done' : 'busy', text: fork.status === 'running' ? '正在切出新分支…' : fork.status === 'done' ? '新分支已挂到分叉点下面，可以在这里继续或打开它。' : (fork.error || '分叉失败') } : null);
  const loading = flat.rows.length === 0 && scope.some(item => {
    const view = roundsOf(state, item.id);
    return view.status === 'loading' || (view.status === 'idle' && !view.nodes.length);
  });
  const errors = scope.map(item => roundsOf(state, item.id)).filter(view => view.status === 'error' && view.error && !view.nodes.length);
  const traces = piSubagentTraces(baseForest.root).filter(item => !tree.activePath.includes(item.node.id));
  const showTraces = state.prefs?.treeSubagents !== false;
  const [tracesOpen, setTracesOpen] = useState(false);
  const nodeTotal = tree.totalNodes;
  const archivedTags = new Set();
  const seenSessions = new Set();
  for (const row of flat.rows) {
    const sid = row.node.sessionId;
    if (seenSessions.has(sid)) continue;
    seenSessions.add(sid);
    if (archivedIds.has(sid)) archivedTags.add(row.id);
  }
  return h('div', { className: cx('dsr-pi', props.variant === 'card' && 'is-card') }, [
    h('div', { className: 'dsr-pi__tools', key: 'tools' }, [
      h('input', {
        type: 'search', className: 'dsr-pi__search', value: query, autoFocus: props.autoFocusSearch === true, placeholder: '搜索提问与回复…', 'aria-label': '搜索会话树条目',
        onChange: function (event) { setQuery(event.target.value); },
      }),
      h('select', { className: 'dsr-pi__filter', value: filter, 'aria-label': '筛选会话树条目类型', onChange: function (event) { setFilter(event.target.value); } },
        PI_TREE_FILTERS.map(item => h('option', { key: item.value, value: item.value }, item.label))),
      h('span', { className: 'dsr-pi__count', key: 'count', title: '筛选后可见 / 全部条目' }, flat.rows.length + ' / ' + nodeTotal),
    ]),
    rewindNotice ? h('div', { className: cx('dsr-cv__notice', rewindNotice.kind === 'error' && 'is-error', rewindNotice.kind === 'busy' && 'is-busy'), key: 'rewind-notice', role: 'status' }, [
      h(Icon, { name: rewindNotice.kind === 'error' ? 'warning' : 'refresh', size: 12, key: 'i' }),
      h('span', { className: 'dsr-cv__noticetext', key: 'text' }, rewindNotice.text),
      rewindNotice.kind === 'error' ? h('button', { type: 'button', className: 'dsr-cv__link', key: 'close', onClick: function () { controller.clearRewindNotice?.(); } }, '知道了') : null,
    ]) : null,
    branchNotice ? h('div', { className: cx('dsr-cv__notice', branchNotice.kind === 'done' && 'is-done', branchNotice.kind === 'busy' && 'is-busy'), key: 'branch-notice', role: 'status' }, [
      h(Icon, { name: branchNotice.kind === 'done' ? 'check' : 'branch', size: 12, key: 'i' }),
      h('span', { className: 'dsr-cv__noticetext', key: 'text' }, branchNotice.text),
      branchNotice.action ? h('button', { type: 'button', className: 'dsr-cv__link', key: 'switch', onClick: branchNotice.action.run }, branchNotice.action.label) : null,
    ]) : null,
    shownNotice ? h('div', { className: cx('dsr-cv__notice', shownNotice.kind === 'error' && 'is-error', shownNotice.kind === 'done' && 'is-done', shownNotice.kind === 'busy' && 'is-busy'), key: 'notice', role: 'status' }, [
      h(Icon, { name: shownNotice.kind === 'error' ? 'warning' : shownNotice.kind === 'done' ? 'check' : 'refresh', size: 12, key: 'i' }),
      h('span', { className: 'dsr-cv__noticetext', key: 'text' }, shownNotice.text),
      notice ? h('button', { type: 'button', className: 'dsr-cv__link', key: 'close', onClick: function () { controller.clearTreeNotice(); } }, '知道了') : null,
      fork && fork.status === 'done' && fork.childId ? h('button', { type: 'button', className: 'dsr-cv__link', key: 'openchild', onClick: function () { controller.openTreeIn(fork.childId); } }, '打开新分支') : null,
    ]) : null,
    loading ? h('p', { className: 'dsr-cv__hint', key: 'loading', role: 'status' }, '正在读取会话条目…') : null,
    errors.length > 0 ? h('div', { className: 'dsr-cv__hint is-error', key: 'error', role: 'status' }, [
      h('span', { key: 't' }, errors[0].error),
      h('button', { type: 'button', className: 'dsr-cv__link', key: 'retry', onClick: function () { for (const item of scope) controller.ensureRounds?.(item.id, { force: true }); } }, '重试'),
    ]) : null,
    !loading && flat.rows.length === 0 ? h('p', { className: 'dsr-cv__hint', key: 'empty' }, query.trim() !== '' || filter !== 'default' ? '没有符合筛选条件的条目。' : '这个会话还没有可显示的条目。') : null,
    flat.rows.length > 0 ? h('div', { className: 'dsr-pi__tree', key: 'rows', role: 'tree', 'aria-label': 'pi 风格会话树' }, flat.rows.map(row => h(PiTreeRow, {
      key: row.id, row: row, controller: controller, state: state, editing: editing, archived: archivedTags.has(row.id),
      onFold: onFold, onEdit: onEdit, onEditChange: function (value) { setEditing({ id: editing.id, value: value }); },
      onEditSave: onEditSave, onEditCancel: function () { setEditing(null); },
    }))) : null,
    traces.length > 0 ? h('section', { className: 'dsr-pi__traces', key: 'traces', 'data-dsr-subagents': String(traces.length) }, [
      h('header', { className: 'dsr-cv__traceshead', key: 'head' }, [
        h('button', { type: 'button', className: 'dsr-cv__tracestoggle', key: 'toggle', 'aria-expanded': tracesOpen ? 'true' : 'false', onClick: function () { setTracesOpen(!tracesOpen); } }, [
          h(Icon, { name: tracesOpen ? 'chevron-down' : 'chevron-right', size: 11, key: 'i' }),
          h('span', { key: 't' }, '子代理工作轨迹'),
          h('span', { className: 'dsr-cv__tracecount', key: 'c' }, String(traces.length)),
        ]),
        h('label', { className: 'dsr-cv__traceshow', key: 'show', title: '勾选：列出子代理会话；取消勾选则完全不显示' }, [
          h('input', { type: 'checkbox', checked: showTraces, key: 'input', onChange: function (event) { controller.setPref?.('treeSubagents', event.target.checked === true); } }),
          h('span', { key: 't' }, '显示'),
        ]),
      ]),
      !showTraces ? h('p', { className: 'dsr-cv__hint', key: 'off' }, '子代理轨迹已隐藏；勾选「显示」可以重新列出。')
        : tracesOpen ? h('div', { className: 'dsr-pi__tracebody', key: 'body' }, traces.map(item => h('button', {
          type: 'button', className: 'dsr-pi__trace', key: item.node.id,
          onClick: function () { controller.openTreeIn(item.node.id); },
        }, [
          h(Icon, { name: 'agent', size: 11, key: 'i' }),
          h('span', { key: 't' }, item.node.title || item.node.id),
          h('small', { key: 'm' }, '来自 ' + (item.parent.title || item.parent.id) + (item.node.turnIndex > 0 ? ' · 第 ' + item.node.turnIndex + ' 轮' : '')),
        ]))) : null,
    ]) : null,
    h('p', { className: 'dsr-pi__legend', key: 'legend' }, '只显示提问与每轮最终回复 · 回退会新建分支并收起旧分支（不改文件）· 书签仅保存在本机'),
  ]);
}

/** Public tree surface used by both the Sidebar panel and the radar detail. */
const SessionTree = PiTreeView;

/** The tree as the radar's own detail panel carries it. */
function SessionTreeSection(props) {
  const entry = props.entry;
  const controller = props.controller;
  const state = useRadar(controller);
  const forest = useMemo(function () {
    return branchForest(sessionPool(state), state.branches || {}, entry.id);
  }, [state.entries, state.archivedEntries, state.branches, entry.id]);
  const rounds = roundsOf(state, entry.id);
  const onJump = function (id) {
    if (typeof props.onSelect === 'function') props.onSelect(id);
    else controller.select(id);
  };
  const meta = [
    rounds.nodes.length + ' 条',
    forest.total > 1 ? forest.forks + ' 个分叉' : '',
    forest.subagents > 0 ? forest.subagents + ' 个子代理' : '',
  ].filter(Boolean).join(' · ');
  return h('section', { className: 'dsr-detail__section dsr-cv-section', key: 'tree' }, [
    h('div', { className: 'dsr-detail__section-head', key: 'head' }, [
      h('h3', { className: 'dsr-detail__section-title', key: 'title' }, [
        h(Icon, { name: 'branch', size: 12, key: 'i' }),
        h('span', { key: 't' }, '对话树'),
      ]),
      h('button', { type: 'button', className: 'dsr-cv__tool', key: 'git', title: '打开这个工作区的私有 Git 快照树', onClick: function () { controller.openGitIn?.(entry.id); } }, 'Git 树'),
      h('span', { className: 'dsr-detail__section-meta', key: 'meta' }, meta),
    ]),
    h(SessionTree, { key: 'tree', controller: controller, state: state, sessionId: entry.id, onJump: onJump, variant: 'card' }),
  ]);
}

function DetailPanel(props) {
  const entry = props.entry;
  const controller = props.controller;
  const now = props.now;
  const [confirmStop, setConfirmStop] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState(entry ? entry.title : '');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [reportCopied, setReportCopied] = useState(false);
  const [feedback, setFeedback] = useState('');
  const full = props.full === true;
  const setFull = function (value) {
    const next = value === true;
    if (typeof props.onFull === 'function') props.onFull(next);
    else if (typeof controller.setDetailFull === 'function') controller.setDetailFull(next);
  };
  useEffect(function () {
    setConfirmStop(false);
    setRenaming(false);
    setDraft(entry ? entry.title : '');
    setFeedback('');
    setCopied(false);
    setReportCopied(false);
  }, [entry && entry.id]);
  useEffect(function () {
    if (!full) return;
    const onKey = function (event) {
      if (event.key !== 'Escape') return;
      event.stopImmediatePropagation();
      setFull(false);
    };
    window.addEventListener('keydown', onKey, true);
    return function () { window.removeEventListener('keydown', onKey, true); };
  }, [full]);
  if (!entry) return h('div', { className: 'dsr-empty' }, '选择一个会话');
  const copyId = async function () {
    try {
      await navigator.clipboard.writeText(entry.id);
      setCopied(true);
      setTimeout(function () { setCopied(false); }, 1800);
    } catch (error) {
      setFeedback('无法写入剪贴板');
    }
  };
  const copyReport = async function () {
    try {
      const markdown = sessionReportMarkdown(entry, { now: Date.now() });
      await navigator.clipboard.writeText(markdown);
      setReportCopied(true);
      setTimeout(function () { setReportCopied(false); }, 2200);
    } catch (error) {
      setFeedback('无法写入剪贴板');
    }
  };
  const stop = async function () {
    if (!confirmStop) { setConfirmStop(true); return; }
    setBusy(true);
    setFeedback('');
    try { await controller.stop(entry.id); setConfirmStop(false); }
    catch (error) { setFeedback(error instanceof Error ? error.message : String(error)); }
    finally { setBusy(false); }
  };
  const saveRename = async function () {
    setBusy(true);
    setFeedback('');
    try { await controller.rename(entry.id, draft); setRenaming(false); }
    catch (error) { setFeedback(error instanceof Error ? error.message : String(error)); }
    finally { setBusy(false); }
  };
  return h(Fragment, null, [
    full ? h('div', { className: 'dsr-detail__scrim', key: 'scrim', onClick: function () { setFull(false); } }) : null,
  h('div', { className: cx('dsr-detail', props.variant === 'page' && 'dsr-detail--page', full && 'is-fullscreen') }, [
    h('header', { className: 'dsr-detail__head', key: 'head' }, [
      props.onBack ? h(IconButton, { key: 'back', name: 'arrow-left', label: '返回列表', onClick: props.onBack }) : null,
      h('div', { className: 'dsr-detail__headcopy', key: 'copy' }, [
        h('h2', { className: 'dsr-detail__title', key: 'title', title: entry.title }, entry.title),
        h('div', { className: 'dsr-detail__sub', key: 'sub' }, [entry.statusLabel, ' · ', entry.workspace || '未分组', entry.model ? ' · ' + entry.model : '']),
      ]),
      h('div', { className: 'dsr-header-actions', key: 'actions' }, [
        h(IconButton, { key: 'full', name: full ? 'compress' : 'expand', label: full ? '退出全屏' : '全屏查看会话详情', active: full, onClick: function () { setFull(!full); } }),
        h(IconButton, { key: 'pin', name: entry.pinned ? 'pin-filled' : 'pin', label: entry.pinned ? '取消固定' : '固定到标签栏', active: entry.pinned, onClick: function () { controller.togglePin(entry.id); } }),
        h(IconButton, { key: 'protect', name: 'lock', label: entry.protected ? '取消保护：允许自动归档' : '保护：不自动归档或删除', active: entry.protected === true, onClick: function () { controller.toggleProtected(entry.id); } }),
        h(IconButton, { key: 'open', name: 'arrow-right', label: '进入会话', onClick: function () { controller.openSession(entry.id); } }),
      ]),
    ]),
    h('div', { className: 'dsr-detail__body', key: 'body' }, [
      feedback ? h('div', { className: 'dsr-banner is-error', key: 'feedback' }, [h(Icon, { name: 'warning', size: 13 }), h('span', null, feedback)]) : null,
      h('section', { className: 'dsr-detail__section', key: 'stats' }, [
        h('div', { className: 'dsr-detail__section-head', key: 'head' }, [h('h3', { className: 'dsr-detail__section-title', key: 'title' }, '实时指标'), h('span', { className: 'dsr-detail__section-meta', key: 'meta' }, entry.presetLabel)]),
        h(DetailStats, { key: 'stats', entry: entry }),
      ]),
      h('section', { className: 'dsr-detail__section', key: 'current' }, [
        h('div', { className: 'dsr-detail__section-head', key: 'head' }, [h('h3', { className: 'dsr-detail__section-title', key: 'title' }, '当前状态'), h('span', { className: 'dsr-detail__section-meta', key: 'meta' }, entry.lastEventAt ? formatRelative(entry.lastEventAt, now) : '')]),
        h(CurrentState, { key: 'current', entry: entry }),
      ]),
      h(SessionTreeSection, {
        key: 'tree',
        entry: entry,
        controller: controller,
        onSelect: props.onSelect,
      }),
      h(PlanSection, { key: 'plan', entry: entry }),
      h(DeliverablesSection, { key: 'files', entry: entry, controller: controller }),
      h(OutputSection, { key: 'output', entry: entry }),
    ]),
    renaming ? h('div', { className: 'dsr-detail__actions', key: 'rename' }, [
      h('div', { className: 'dsr-inline-form', key: 'form' }, [
        h('input', { key: 'input', value: draft, onChange: function (event) { setDraft(event.target.value); }, onKeyDown: function (event) { if (event.key === 'Enter') saveRename(); if (event.key === 'Escape') setRenaming(false); }, 'aria-label': '会话名称', autoFocus: true }),
        h('button', { type: 'button', className: 'dsr-button dsr-button--primary', key: 'save', onClick: saveRename, disabled: busy }, '保存'),
        h('button', { type: 'button', className: 'dsr-button', key: 'cancel', onClick: function () { setRenaming(false); } }, '取消'),
      ]),
    ]) : h('div', { className: 'dsr-detail__actions', key: 'actions' }, [
      h(IconButton, { key: 'rename', name: 'edit', label: '重命名会话', onClick: function () { setRenaming(true); } }),
      h(IconButton, { key: 'copy', name: 'copy', label: copied ? 'ID 已复制' : '复制会话 ID', active: copied, onClick: copyId }),
      h(IconButton, { key: 'report', name: 'file', label: reportCopied ? '报告已复制' : '把这一支导出成 Markdown 报告并复制', active: reportCopied, onClick: copyReport }),
      h('span', { className: 'dsr-detail__spacer', key: 'spacer' }),
      entry.running || entry.status === 'tool' ? h('button', { type: 'button', className: 'dsr-button dsr-button--danger dsr-button--icon', key: 'stop', onClick: stop, disabled: busy }, [h(Icon, { name: 'stop', size: 12, key: 'i' }), confirmStop ? '确认停止' : '停止']) : null,
    ]),
  ])
  ]);
}

function SignalTiles(props) {
  const entry = props.entry;
  const steps = Number(entry.stats && entry.stats.steps) || entry.step || 0;
  const cells = [
    { key: 'turn', icon: 'turn', label: '轮次', value: entry.turn > 0 ? String(entry.turn) : '—', title: '已记录的对话轮次' },
    { key: 'steps', icon: 'steps', label: '步数', value: steps > 0 ? String(steps) : '—', title: '累计执行步数' },
    { key: 'tools', icon: 'tool', label: '工具', value: String(entry.toolCount || 0), title: '本会话工具调用次数' },
    { key: 'files', icon: 'artifact', label: '产物', value: String(entry.deliverableCount || 0), title: '捕获到的交付物与文件改动' },
  ];
  return h('div', { className: 'dsr-signals', role: 'group', 'aria-label': '会话信号' }, cells.map(function (cell) {
    return h('span', { className: 'dsr-signals__cell', key: cell.key, title: cell.title }, [
      h('span', { className: 'dsr-signals__label', key: 'l' }, [
        h(Icon, { name: cell.icon, size: 11, key: 'i' }),
        h('span', { key: 't' }, cell.label),
      ]),
      h('span', { className: 'dsr-signals__value', key: 'v' }, cell.value),
    ]);
  }));
}

function CostStrip(props) {
  const entry = props.entry;
  const items = [];
  if (entry.tokenTotal > 0) {
    items.push(h('span', { className: 'dsr-cost__item', key: 'tok', title: '本会话累计 token（含缓存）' }, [
      h(Icon, { name: 'token', size: 12, key: 'i' }),
      h('strong', { key: 'v' }, formatTokens(entry.tokenTotal)),
      h('span', { className: 'dsr-cost__unit', key: 'u' }, 'tok'),
    ]));
  }
  if (entry.contextPercent !== null && entry.contextPercent !== undefined) {
    items.push(h('span', { className: 'dsr-cost__item', key: 'ctx', title: '当前上下文占用' }, [
      h(Icon, { name: 'context', size: 12, key: 'i' }),
      h('span', { className: 'dsr-cost__label', key: 'l' }, 'ctx'),
      h('strong', { key: 'v' }, entry.contextPercent + '%'),
      h('span', { className: cx('dsr-cost__bar', entry.contextPercent >= 85 && 'is-warn'), key: 'b' }, h('i', { style: { width: Math.max(4, entry.contextPercent) + '%' } })),
    ]));
  }
  if (entry.tokensPerMinute > 0) {
    items.push(h('span', { className: 'dsr-cost__item', key: 'rate', title: '最近一轮的 token 吞吐（token / 分钟）' }, [
      h(Icon, { name: 'spark', size: 12, key: 'i' }),
      h('span', { className: 'dsr-cost__label', key: 'l' }, '速率'),
      h('strong', { key: 'v' }, formatRate(entry.tokensPerMinute)),
    ]));
  }
  items.push(h('span', { className: 'dsr-cost__item', key: 'time', title: '本轮 / 累计模型与工具运行时长' }, [
    h(Icon, { name: 'clock', size: 12, key: 'i' }),
    h('span', { className: 'dsr-cost__label', key: 'l' }, '本轮'),
    h('strong', { key: 'v' }, entry.turnTimeMs > 0 ? formatDuration(entry.turnTimeMs) : '—'),
    h('span', { className: 'dsr-cost__sep', key: 's' }, '·'),
    h('span', { className: 'dsr-cost__label', key: 'l2' }, '总'),
    h('strong', { key: 'v2' }, entry.totalTimeMs > 0 ? formatDuration(entry.totalTimeMs) : '—'),
  ]));
  return h('div', { className: 'dsr-cost' }, items);
}

function DeliveryChip(props) {
  const entry = props.entry;
  const count = entry.deliverableCount || 0;
  let state = entry.deliveryState;
  if (state === undefined || state === null || state === '') {
    const items = Array.isArray(entry.deliverables) ? entry.deliverables : [];
    state = items.some(function (item) { return item.kind === 'presented'; }) ? 'delivered' : items.length > 0 ? 'changed' : 'none';
  }
  if (state === 'none' || count === 0) return null;
  const label = state === 'delivered' ? '交付 ' + count : '改动 ' + count;
  return h('span', { className: cx('dsr-delivery', 'is-' + state), title: state === 'delivered' ? '已通过 present 交付 ' + count + ' 个产物' : state === 'changed' ? '写入了 ' + count + ' 个文件，但没有 present 交付' : '还没有捕获到交付物' }, [
    h(Icon, { name: state === 'delivered' ? 'deliver' : 'artifact', size: 12, key: 'i' }),
    h('span', { key: 't' }, label),
  ]);
}

function SessionCard(props) {
  const entry = props.entry;
  const live = liveLine(entry);
  const meta = sessionSubline(entry, props.now);
  return h('article', {
    className: cx('dsr-card', props.compact && 'is-compact', entry.running && 'is-live', props.selected && 'is-selected', entry.unread && 'is-review', entry.stalled && 'is-stalled'),
    'data-tone': entry.status,
    'data-stalled': entry.stalled === true ? 'true' : undefined,
    'data-session-id': entry.id,
    'aria-current': props.selected ? 'true' : undefined,
    onClick: function (event) {
      const target = event.target;
      if (target && target.closest && target.closest('button')) return;
      openOrDetail(props, entry.id);
    },
    onDoubleClick: function (event) {
      const target = event.target;
      if (target && target.closest && target.closest('button')) return;
      if (typeof props.onOpenFull === 'function') props.onOpenFull(entry.id);
      else openOrDetail(props, entry.id);
    },
  }, [
    entry.unread ? h(ReviewDot, { key: 'review' }) : null,
    h('div', { className: 'dsr-card__head', key: 'head' }, [
      h('div', { className: 'dsr-card__statusline', key: 'status' }, [
        h('span', { className: 'dsr-card__status', key: 'label' }, [
          h('span', { className: 'dsr-dot', key: 'dot', 'aria-hidden': 'true' }),
          h('span', { className: 'dsr-card__status-text', key: 'text' }, entry.statusLabel),
        ]),
        badgeForStatus(entry),
      ]),
      h('div', { className: 'dsr-card__headactions', key: 'actions' }, [
        props.onSelect ? h(IconButton, { key: 'detail', name: 'eye', label: '打开侧边详情', onClick: function () { props.onSelect(entry.id); } }) : null,
        props.onSplit ? h(IconButton, { key: 'split', name: entry.split ? 'split-focus' : 'split', label: entry.split ? '从分屏移除' : '加入分屏监控', active: entry.split === true, onClick: function () { props.onSplit(entry.id); } }) : null,
        props.onProtect ? h(IconButton, { key: 'protect', name: 'lock', label: entry.protected ? '取消保护' : '保护：不自动归档、不自动删除', active: entry.protected === true, onClick: function () { props.onProtect(entry.id); } }) : null,
        props.onPin ? h(IconButton, { key: 'pin', name: entry.pinned ? 'pin-filled' : 'pin', label: entry.pinned ? '取消固定' : '固定到标签栏', active: entry.pinned, onClick: function () { props.onPin(entry.id); } }) : null,
      ]),
    ]),
    h('button', {
      type: 'button',
      className: 'dsr-card__main',
      key: 'main',
      onClick: function () { openOrDetail(props, entry.id); },
      'aria-label': '进入会话 ' + entry.title + (entry.unread ? '（最近完成，尚未验收）' : ''),
    }, [
      h('span', { className: 'dsr-card__title', key: 'title', role: 'heading', 'aria-level': 3, title: entry.title }, entry.title),
      h('p', { className: 'dsr-card__meta', key: 'meta' }, meta.map(function (part, index) {
        return [
          index > 0 ? h('span', { className: 'sep', key: 's' + index, 'aria-hidden': 'true' }, '·') : null,
          h('span', { key: 'm' + index, title: part }, part),
        ];
      })),
      h('div', { className: 'dsr-card__live', key: 'live' }, [
        live.icon,
        h('span', { className: 'dsr-card__live-label', key: 'label' }, live.label),
        h('span', { className: 'dsr-card__live-detail', key: 'detail' }, live.detail),
        live.elapsed ? h('span', { className: 'dsr-card__live-time', key: 'time' }, live.elapsed) : null,
      ]),
      entry.progress || entry.running ? h('div', { className: 'dsr-card__progress', key: 'progress' }, [
        h(Progress, { key: 'bar', value: entry.progress ? entry.progress.percent : 0, busy: entry.running && !entry.progress }),
        entry.currentTodo ? h('span', { className: 'dsr-card__todo', key: 'todo', title: entry.currentTodo.content }, entry.currentTodo.content) : null,
      ]) : null,
      h(SignalTiles, { key: 'signals', entry: entry }),
      h(CostStrip, { key: 'cost', entry: entry }),
    ]),
    h('div', { className: 'dsr-card__footer', key: 'footer' }, [
      h(DeliveryChip, { key: 'delivery', entry: entry }),
      h('span', { className: 'dsr-card__spacer', key: 'spacer' }),
      props.onOpen ? h('button', { type: 'button', className: 'dsr-card__enter', key: 'open', onClick: function () { props.onOpen(entry.id); }, title: '进入会话', 'aria-label': '进入会话 ' + entry.title }, h(Icon, { name: 'arrow-right', size: 15 })) : null,
    ]),
  ]);
}

const SORT_OPTIONS = [
  { value: 'recent', label: '最近活动' },
  { value: 'longest', label: '最耗时' },
  { value: 'tokens', label: 'token 最多' },
];

const SORT_HINTS = {
  recent: '按最近活动排序，点卡片直接进会话，点眼睛看详情',
  longest: '本轮耗时最长的会话排在最前',
  tokens: '累计 token 最多的会话排在最前',
};

/** Sort switch for the recent board: recency, longest turn, or heaviest usage. */
function SortSelect(props) {
  return h('label', { className: 'dsr-sort', title: '切换最近会话的排序方式' }, [
    h(Icon, { name: 'sort', size: 12, key: 'i' }),
    h('select', {
      className: 'dsr-sort__select',
      value: props.value,
      'aria-label': '会话排序方式',
      onChange: function (event) { if (props.onChange) props.onChange(event.currentTarget.value); },
    }, SORT_OPTIONS.map(function (option) { return h('option', { value: option.value, key: option.value }, option.label); })),
    h(Icon, { name: 'chevron-down', size: 11, key: 'chevron' }),
  ]);
}

function FilterSelect(props) {
  const values = props.options.map(function (option) { return option.value; });
  const value = values.indexOf(props.value) >= 0 ? props.value : props.options[0] && props.options[0].value;
  const isSet = value !== (props.defaultValue || 'all');
  return h('label', { className: cx('dsr-filter', isSet && 'is-set'), title: props.title }, [
    h(Icon, { name: props.icon, size: 12, key: 'i' }),
    h('span', { className: 'dsr-filter__label', key: 'l' }, props.label),
    h('span', { className: 'dsr-filter__control', key: 'c' }, [
      h('select', {
        className: 'dsr-filter__select',
        value: value,
        'aria-label': props.title || props.label,
        onChange: function (event) { props.onChange(event.currentTarget.value); },
      }, props.options.map(function (option) {
        return h('option', { value: option.value, key: option.value }, option.count === undefined ? option.label : option.label + '（' + option.count + '）');
      })),
      h(Icon, { name: 'chevron-down', size: 11, key: 'chevron' }),
    ]),
  ]);
}

function FilterBar(props) {
  const filters = props.filters || {};
  const options = filterOptions(props.entries, props.now);
  const defaultRange = props.defaultRange || '7d';
  const active = Boolean((filters.range && filters.range !== defaultRange) || (filters.workspace && filters.workspace !== 'all') || (filters.model && filters.model !== 'all') || (filters.status && filters.status !== 'all'));
  return h('div', { className: cx('dsr-filterbar', active && 'is-active'), role: 'group', 'aria-label': '会话筛选' }, [
    h('span', { className: 'dsr-filterbar__lead', key: 'lead' }, [h(Icon, { name: 'filter', size: 13, key: 'i' }), h('span', { key: 't' }, '筛选')]),
    h(FilterSelect, {
      key: 'status', icon: 'pulse', label: '状态', title: '按运行状态筛选：运行中、等你处理、疑似卡住、已完成、空闲',
      value: filters.status || 'all', options: options.statuses || STATUS_FILTERS, defaultValue: 'all',
      onChange: function (value) { props.onChange('status', value); },
    }),
    h(FilterSelect, {
      key: 'range', icon: 'clock', label: '时间', title: '按最近活动时间筛选',
      value: filters.range || defaultRange, options: TIME_FILTERS, defaultValue: defaultRange,
      onChange: function (value) { props.onChange('range', value); },
    }),
    h(FilterSelect, {
      key: 'workspace', icon: 'folder', label: '工作区', title: '按工作区筛选',
      value: filters.workspace || 'all', options: [{ value: 'all', label: '全部工作区' }].concat(options.workspaces),
      onChange: function (value) { props.onChange('workspace', value); },
    }),
    h(FilterSelect, {
      key: 'model', icon: 'model', label: '模型', title: '按会话使用的模型筛选',
      value: filters.model || 'all', options: [{ value: 'all', label: '全部模型' }].concat(options.models),
      onChange: function (value) { props.onChange('model', value); },
    }),
    active ? h('button', { type: 'button', className: 'dsr-filterbar__clear', key: 'clear', onClick: props.onClear }, [h(Icon, { name: 'close', size: 11, key: 'i' }), h('span', { key: 't' }, '清除筛选')]) : null,
    h('span', { className: 'dsr-filterbar__count', key: 'count' }, props.shown + ' / ' + props.total + ' 个会话'),
  ]);
}

function PageLiveView(props) {
  const state = props.state;
  const filters = state.ui.filters || {};
  const defaultRange = props.defaultRange || '7d';
  const tracked = sortEntries(props.entries.filter(function (entry) { return entry.pinned; }), 'live');
  const trackedIds = new Set(tracked.map(function (entry) { return entry.id; }));
  const active = props.active.filter(function (entry) { return !trackedIds.has(entry.id); });
  const recent = props.recent.filter(function (entry) { return !trackedIds.has(entry.id); });
  if (state.entries.length === 0 && state.phase !== 'ready') return null;
  if (state.entries.length === 0) {
    return h('div', { className: 'dsr-page__view dsr-board' }, h(EmptyRadar, { onNew: props.onNew, title: '雷达安静', text: '没有可见的会话。新建一个会话，或确认当前工作区已经有对话记录。' }));
  }
  const liveIds = new Set(active.map(function (entry) { return entry.id; }));
  const tail = recent.filter(function (entry) { return !liveIds.has(entry.id); }).slice(0, 24);
  const cardActions = {
    onSelect: props.onSelect, onOpenFull: props.onOpenFull, onOpen: props.onOpen,
    onPin: props.onPin, onSplit: props.onSplit, onProtect: props.onProtect,
  };
  const bar = h(FilterBar, {
    key: 'filters', entries: state.entries, filters: filters, defaultRange: defaultRange, now: props.now,
    shown: props.entries.length, total: state.entries.length,
    onChange: props.onFilter, onClear: props.onClearFilters,
  });
  if (props.entries.length === 0) {
    const hasFilters = Boolean((filters.range && filters.range !== defaultRange) || (filters.workspace && filters.workspace !== 'all') || (filters.model && filters.model !== 'all') || (filters.status && filters.status !== 'all'));
    const query = String(state.ui.query || '').trim();
    const copy = hasFilters ? '没有符合当前筛选条件的会话。' : query ? '没有找到匹配「' + query + '」的会话。' : '没有可见的会话。';
    return h('div', { className: 'dsr-page__view dsr-board' }, [bar, h('div', { className: 'dsr-board__quiet', key: 'empty' }, [h(Icon, { name: hasFilters ? 'filter' : 'search', size: 19, key: 'i' }), h('span', { key: 'copy' }, copy)])]);
  }
  return h('div', { className: 'dsr-page__view dsr-board' }, [
    bar,
    tracked.length > 0 ? h('section', { className: 'dsr-board__section dsr-board__section--tracked', key: 'tracked' }, [
      h(BoardHead, {
        key: 'head', icon: 'pin', title: '正在跟踪的会话', sub: '关注的会话集中在这一栏；取消关注后会回到进行中或最近会话',
        children: h('span', { className: 'dsr-board__count', key: 'count' }, tracked.length + ' 个'),
      }),
      h('div', { className: 'dsr-card-grid dsr-card-grid--tracked', key: 'grid' }, tracked.map(function (entry) {
        return h(SessionCard, Object.assign({ key: entry.id, entry: entry, now: props.now, compact: state.prefs.compact, selected: props.selectedId === entry.id }, cardActions));
      })),
    ]) : null,
    h('section', { className: 'dsr-board__section dsr-board__section--active', key: 'active' }, [
      h(BoardHead, {
        key: 'head', icon: 'pulse', title: '进行中', sub: '正在执行的任务与当前的信号',
        children: [
          h('span', { className: 'dsr-board__count', key: 'count' }, active.length + ' 个'),
          h('button', { type: 'button', className: 'dsr-button', key: 'new', onClick: props.onNew }, h(Icon, { name: 'plus', size: 13 }), '新会话'),
        ],
      }),
      active.length === 0
        ? h('div', { className: 'dsr-board__quiet', key: 'empty' }, [h(RadarGlyph, { key: 'glyph', size: 19 }), h('span', { key: 'copy' }, '当前没有运行中的任务，最近的记录在下方。')])
        : h('div', { className: 'dsr-card-grid dsr-card-grid--live', key: 'grid' }, active.map(function (entry) {
          return h(SessionCard, Object.assign({ key: entry.id, entry: entry, now: props.now, compact: state.prefs.compact, selected: props.selectedId === entry.id }, cardActions));
        })),
    ]),
    h('section', { className: 'dsr-board__section dsr-board__section--recent', key: 'recent' }, [
      h(BoardHead, {
        key: 'head', icon: 'session', title: '最近会话', sub: SORT_HINTS[props.sort] || SORT_HINTS.recent,
        children: [
          h(SortSelect, { key: 'sort', value: props.sort || 'recent', onChange: props.onSort }),
          h('span', { className: 'dsr-board__count', key: 'count' }, recent.length + ' 个'),
        ],
      }),
      tail.length === 0
        ? h('div', { className: 'dsr-board__quiet', key: 'empty' }, h('span', { key: 'copy' }, '还没有最近会话。'))
        : h('div', { className: 'dsr-card-grid', key: 'grid' }, tail.map(function (entry) {
          return h(SessionCard, Object.assign({ key: entry.id, entry: entry, now: props.now, compact: state.prefs.compact, selected: props.selectedId === entry.id }, cardActions));
        })),
    ]),
    h('div', { className: 'dsr-board__foot', key: 'foot' }, '数据来自 Session Controller · token / 上下文来自投影 · 本轮与总计按事件及 sessionStats 计算'),
  ]);
}

function WorkspaceCard(props) {
  const workspace = props.workspace;
  const sessions = workspace.sessions || [];
  return h('button', {
    type: 'button',
    className: cx('dsr-workspace-card', props.selected && 'is-selected'),
    onClick: function () { props.onSelect(workspace.id); },
    'aria-pressed': props.selected,
  }, [
    h('span', { className: 'dsr-workspace-card__head', key: 'head' }, [
      h('span', { className: 'dsr-workspace-card__icon', key: 'icon' }, h(Icon, { name: 'folder', size: 16 })),
      h('span', { className: 'dsr-workspace-card__title', key: 'title' }, workspace.title),
      h('span', { className: 'dsr-workspace-card__arrow', key: 'arrow' }, h(Icon, { name: 'chevron-right', size: 14 })),
    ]),
    h('span', { className: 'dsr-workspace-card__path', key: 'path', title: workspace.path }, shortPath(workspace.path) || '未绑定路径'),
    h('span', { className: 'dsr-workspace-card__meters', key: 'meters' }, [
      h('span', { key: 'active', title: '运行中 / 等待中' }, h('i', { className: cx('dsr-dot', workspace.activeCount > 0 && 'is-on') }), workspace.activeCount > 0 ? workspace.activeCount + ' 运行中' : '空闲'),
      h('span', { key: 'total' }, workspace.count + ' 会话'),
      workspace.archivedCount > 0 ? h('span', { key: 'archived' }, workspace.archivedCount + ' 归档') : null,
    ]),
    h('span', { className: 'dsr-workspace-card__dots', key: 'dots', 'aria-hidden': 'true' }, sessions.slice(0, 9).map(function (entry, index) {
      return h('i', { key: entry.id + index, 'data-tone': entry.status });
    })),
    h('span', { className: 'dsr-workspace-card__foot', key: 'foot' }, [
      h('span', { key: 'last', title: workspace.updatedAt ? new Date(workspace.updatedAt).toLocaleString('zh-CN') : '' }, workspace.updatedAt ? formatRelative(workspace.updatedAt, props.now) : '还没有会话'),
      h('span', { key: 'open' }, '查看历史'),
    ]),
  ]);
}

function HistorySessionCard(props) {
  const entry = props.entry;
  const live = liveLine(entry);
  return h('article', { className: cx('dsr-history-card', props.checked && 'is-checked'), 'data-tone': entry.status }, [
    h('button', {
      type: 'button',
      className: cx('dsr-check', props.checked && 'is-checked'),
      role: 'checkbox',
      'aria-checked': props.checked,
      'aria-label': (props.checked ? '取消选择 ' : '选择 ') + entry.title,
      onClick: function () { props.onToggle(entry.id); },
      key: 'check',
    }, props.checked ? h(Icon, { name: 'check', size: 12 }) : null),
    h('button', {
      type: 'button',
      className: 'dsr-history-card__main',
      onClick: function () { openOrDetail(props, entry.id); },
      onDoubleClick: function () { if (typeof props.onOpenFull === 'function') props.onOpenFull(entry.id); },
      title: '进入会话' + (typeof props.onOpenFull === 'function' ? '（双击看详情全屏）' : ''),
      key: 'main',
    }, [
      h('span', { className: 'dsr-history-card__title', key: 'title', title: entry.title }, [
        entry.unread ? h(ReviewDot, { key: 'review', inline: true }) : null,
        h('span', { key: 'text' }, entry.title),
      ]),
      h('span', { className: 'dsr-history-card__meta', key: 'meta' }, [entry.workspace || '未分组', entry.model || '', entry.updatedAt ? formatRelative(entry.updatedAt, props.now) : ''].filter(Boolean).join(' · ')),
      h('span', { className: 'dsr-history-card__live', key: 'live' }, [live.icon, h('span', { key: 'l' }, live.label), h('span', { key: 'd' }, live.detail)]),
      h('span', { className: 'dsr-history-card__times', key: 'times' }, [
        h('span', { key: 'turn' }, '本轮 ', h('strong', null, entry.turnTimeMs > 0 ? formatDuration(entry.turnTimeMs) : '—')),
        h('span', { key: 'total' }, '总计 ', h('strong', null, entry.totalTimeMs > 0 ? formatDuration(entry.totalTimeMs) : '—')),
        h('span', { key: 'tokens' }, entry.tokenTotal > 0 ? formatTokens(entry.tokenTotal) + ' tok' : ''),
      ]),
    ]),
    props.onOpen ? h(IconButton, { key: 'open', name: 'arrow-right', label: '进入会话', onClick: function () { props.onOpen(entry.id); } }) : null,
    props.onDelete ? h(IconButton, { key: 'delete', name: 'trash', label: '永久删除会话', className: 'is-danger', onClick: function () { props.onDelete(entry.id); } }) : null,
  ]);
}

function BulkBar(props) {
  if (props.count === 0 && !props.confirm && !props.message && !props.error) return null;
  return h('div', { className: cx('dsr-bulkbar', props.danger && 'is-danger') }, [
    props.confirm ? h('div', { className: 'dsr-bulkbar__confirm', key: 'confirm' }, [
      h('strong', { key: 'title' }, '包含运行中的会话'),
      h('span', { key: 'text' }, '归档会停止当前执行。确定继续？'),
      h('div', { className: 'dsr-bulkbar__actions', key: 'actions' }, [
        h('button', { type: 'button', className: 'dsr-button dsr-button--danger', key: 'yes', onClick: props.onConfirm, disabled: props.busy }, props.busy ? '处理中…' : '停止并归档'),
        h('button', { type: 'button', className: 'dsr-button', key: 'no', onClick: props.onCancel, disabled: props.busy }, '取消'),
      ]),
    ]) : [
      h('span', { className: 'dsr-bulkbar__count', key: 'count' }, '已选 ' + props.count + ' 个会话'),
      props.message ? h('span', { className: 'dsr-bulkbar__message', key: 'message' }, props.message) : null,
      props.error ? h('span', { className: 'dsr-bulkbar__error', key: 'error', title: props.error }, props.error) : null,
      h('span', { className: 'dsr-bulkbar__spacer', key: 'spacer' }),
      h('div', { className: 'dsr-bulkbar__actions', key: 'actions' }, [
        h('button', { type: 'button', className: 'dsr-button', key: 'clear', onClick: props.onClear, disabled: props.busy }, '清空选择'),
        h('button', { type: 'button', className: cx('dsr-button', props.danger ? 'dsr-button--danger' : 'dsr-button--primary'), key: 'go', onClick: props.onAction, disabled: props.busy }, props.busy ? '处理中…' : (props.action === 'archive' ? '归档所选' : '恢复所选')),
      ]),
    ],
  ]);
}

function ConfirmDialog(props) {
  useEffect(function () {
    const onKey = function (event) { if (event.key === 'Escape') props.onCancel(); };
    document.addEventListener('keydown', onKey);
    return function () { document.removeEventListener('keydown', onKey); };
  }, [props.onCancel]);
  const titles = Array.isArray(props.titles) ? props.titles.filter(Boolean).slice(0, 3) : [];
  return h('div', {
    className: 'dsr-modal__scrim', role: 'presentation',
    onClick: function (event) { if (event.target === event.currentTarget) props.onCancel(); },
  }, h('div', { className: 'dsr-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': props.title || '确认操作' }, [
    h('div', { className: 'dsr-modal__head', key: 'head' }, [
      h('span', { className: 'dsr-modal__icon', key: 'icon' }, h(Icon, { name: props.icon || 'warning', size: 17 })),
      h('h3', { className: 'dsr-modal__title', key: 'title' }, props.title || '确认操作'),
    ]),
    h('p', { className: 'dsr-modal__text', key: 'text' }, props.text || ''),
    titles.length > 0 ? h('div', { className: 'dsr-modal__list', key: 'list' }, titles.map(function (title, index) {
      return h('span', { key: index, className: 'dsr-modal__item' }, title);
    })) : null,
    props.count > 3 ? h('p', { className: 'dsr-modal__more', key: 'more' }, '以及另外 ' + (props.count - 3) + ' 个会话') : null,
    h('div', { className: 'dsr-modal__actions', key: 'actions' }, [
      h('button', { type: 'button', className: 'dsr-button', key: 'cancel', onClick: props.onCancel, autoFocus: true }, props.cancelLabel || '取消'),
      h('button', { type: 'button', className: 'dsr-button dsr-button--danger', key: 'confirm', onClick: props.onConfirm, disabled: props.busy }, props.busy ? '处理中…' : (props.confirmLabel || '确认')),
    ]),
  ]));
}

function WorkspaceBoard(props) {
  const state = props.state;
  const controller = props.controller;
  const now = props.now;
  const allWorkspaces = state.workspaces || [];
  const workspaceQuery = String(state.ui.query || '').trim().toLowerCase();
  const workspaces = workspaceQuery === '' ? allWorkspaces : allWorkspaces.filter(function (workspace) {
    return (workspace.title + ' ' + workspace.path + ' ' + (workspace.sessions || []).map(function (entry) { return entry.title; }).join(' ')).toLowerCase().includes(workspaceQuery);
  });
  const [workspaceId, setWorkspaceId] = useState(null);
  const [picked, setPicked] = useState([]);
  const focusHandled = useRef(0);
  const [archivedPicked, setArchivedPicked] = useState([]);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [showAllArchived, setShowAllArchived] = useState(false);
  const [deleteRequest, setDeleteRequest] = useState(null);
  useEffect(function () {
    if (workspaceId !== null && !workspaces.some(function (workspace) { return workspace.id === workspaceId; })) {
      setWorkspaceId(null);
      setPicked([]);
    }
  }, [workspaces, workspaceId]);
  useEffect(function () {
    if (!props.focusId || !props.focusAt || focusHandled.current === props.focusAt) return;
    const target = workspaces.find(function (workspace) { return workspace.id === props.focusId; });
    if (!target) return;
    focusHandled.current = props.focusAt;
    setWorkspaceId(target.id);
    setPicked([]);
    setConfirmArchive(false);
  }, [props.focusId, props.focusAt, workspaces]);
  const workspace = workspaceId === null ? null : workspaces.find(function (item) { return item.id === workspaceId; }) || null;
  const bulk = state.ui.bulk || {};
  const busy = bulk.status === 'busy';
  const workspaceRange = state.ui.workspaceRange || (state.prefs && state.prefs.defaultRange) || '7d';
  const sessions = workspace ? workspace.sessions || [] : [];
  const visibleSessions = filterEntries(sessions, '', { range: workspaceRange, now: now });
  const pickedEntries = visibleSessions.filter(function (entry) { return picked.includes(entry.id); });
  const runningPicked = pickedEntries.filter(function (entry) { return entry.running || isLiveEntry(entry); });
  useEffect(function () { setPicked([]); setConfirmArchive(false); }, [workspaceRange, workspaceId]);
  const toggle = function (id) {
    setPicked(function (current) { return current.includes(id) ? current.filter(function (item) { return item !== id; }) : [...current, id]; });
    setConfirmArchive(false);
    if (state.ui.bulk && state.ui.bulk.status !== 'idle') controller.clearBulk();
  };
  const pickAll = function () {
    setPicked(visibleSessions.map(function (entry) { return entry.id; }));
    setConfirmArchive(false);
  };
  const archive = async function () {
    if (picked.length === 0) return;
    if (runningPicked.length > 0 && !confirmArchive) { setConfirmArchive(true); return; }
    const ok = await controller.archiveSessions(picked, { stopActivity: runningPicked.length > 0 });
    if (ok) { setPicked([]); setConfirmArchive(false); }
  };
  const toggleArchived = function (id) {
    setArchivedPicked(function (current) { return current.includes(id) ? current.filter(function (item) { return item !== id; }) : [...current, id]; });
    if (state.ui.bulk && state.ui.bulk.status !== 'idle') controller.clearBulk();
  };
  const askDelete = function (ids) {
    const unique = [...new Set((Array.isArray(ids) ? ids : []).filter(function (id) { return typeof id === 'string' && id !== ''; }))];
    const entries = (state.archivedEntries || []).filter(function (entry) { return unique.includes(entry.id); });
    if (entries.length > 0) setDeleteRequest(entries);
  };
  const confirmDelete = async function () {
    if (!Array.isArray(deleteRequest) || deleteRequest.length === 0) return;
    await controller.deleteArchivedSessions(deleteRequest.map(function (entry) { return entry.id; }));
    setDeleteRequest(null);
    setArchivedPicked([]);
  };
  const archivedEntries = (state.archivedEntries || []).filter(function (entry) { return workspaceQuery === '' || (entry.title + ' ' + (entry.workspace || '')).toLowerCase().includes(workspaceQuery); });
  return h('div', { className: 'dsr-page__view dsr-board dsr-workspaces' }, [
    h('section', { className: 'dsr-board__section', key: 'grid' }, [
      h(BoardHead, {
        key: 'head', icon: 'layers', title: '工作区', sub: '按工作区聚合会话，选择后批量整理',
        children: [
          h(FilterSelect, {
            key: 'range', icon: 'clock', label: '时间', title: '选择工作区后按最近活动时间筛选历史会话',
            value: workspaceRange, options: TIME_FILTERS, defaultValue: state.prefs && state.prefs.defaultRange || '7d',
            onChange: function (value) { if (typeof controller.setWorkspaceRange === 'function') controller.setWorkspaceRange(value); },
          }),
          h('span', { className: 'dsr-board__count', key: 'count' }, workspaces.length + ' 个'),
        ],
      }),
      workspaces.length === 0
        ? h('div', { className: 'dsr-board__quiet', key: 'empty' }, '还没有工作区。DSH 创建或打开工作区后会显示在这里。')
        : h('div', { className: 'dsr-workspace-grid', key: 'grid' }, workspaces.map(function (item) {
          return h('div', { className: 'dsr-workspace-card-slot', key: item.id }, [
            h(WorkspaceCard, {
              workspace: item, now: now, selected: item.id === workspaceId,
              onSelect: function (id) { setWorkspaceId(id === workspaceId ? null : id); setPicked([]); setConfirmArchive(false); const item = workspaces.find(function (workspace) { return workspace.id === id; }); if (item && Array.isArray(item.sessions) && typeof controller.queueMeta === 'function') item.sessions.forEach(function (entry) { controller.queueMeta(entry.id); }); const list = document.querySelector('.dsr-page__list'); if (list) list.scrollTo({ top: 0, behavior: 'smooth' }); },
            }),
            h(IconButton, {
              key: 'pin', name: item.pinned ? 'pin-filled' : 'pin',
              className: 'dsr-workspace-card__pin', active: item.pinned,
              label: (item.pinned ? '取消置顶工作区 ' : '置顶工作区 ') + item.title,
              onClick: function () { controller.toggleWorkspacePin(item.id); },
            }),
            h(IconButton, {
              key: 'stats', name: 'activity',
              className: 'dsr-workspace-card__stats',
              label: '在统计信息里只看「' + (item.title || item.path) + '」',
              onClick: function () { if (typeof props.onShowStats === 'function') props.onShowStats({ workspaces: [item.title || item.path], sessions: [] }); },
            }),
          ]);
        })),
    ]),
    workspace ? h('section', { className: 'dsr-workspace-detail', key: 'detail' }, [
      h(BoardHead, {
        key: 'head', icon: 'folder', title: workspace.title, sub: shortPath(workspace.path) || '工作区历史会话',
        children: [
          h('span', { className: 'dsr-board__count', key: 'count' }, visibleSessions.length + (visibleSessions.length !== sessions.length ? ' / ' + sessions.length : '') + ' 个会话'),
          h('button', {
            type: 'button', className: 'dsr-button', key: 'stats', title: '在统计信息里只看这个工作区',
            onClick: function () { if (typeof props.onShowStats === 'function') props.onShowStats({ workspaces: [workspace.title || workspace.path], sessions: [] }); },
          }, [h(Icon, { name: 'activity', size: 12 }), h('span', null, '看统计')]),
          h(IconButton, { key: 'pin', name: workspace.pinned ? 'pin-filled' : 'pin', label: (workspace.pinned ? '取消置顶工作区 ' : '置顶工作区 ') + workspace.title, active: workspace.pinned, onClick: function () { controller.toggleWorkspacePin(workspace.id); } }),
          h('button', { type: 'button', className: 'dsr-button', key: 'all', onClick: pickAll, disabled: visibleSessions.length === 0 }, '全选'),
          h('button', { type: 'button', className: 'dsr-button', key: 'none', onClick: function () { setPicked([]); setConfirmArchive(false); }, disabled: picked.length === 0 }, '清空'),
        ],
      }),
      visibleSessions.length === 0
        ? h('div', { className: 'dsr-board__quiet', key: 'empty' }, sessions.length === 0 ? '这个工作区还没有历史会话。' : '这个时间范围内还没有历史会话。')
        : h('div', { className: 'dsr-history-grid', key: 'grid' }, visibleSessions.map(function (entry) {
          return h(HistorySessionCard, {
            key: entry.id, entry: entry, now: now, checked: picked.includes(entry.id),
            onToggle: toggle, onSelect: props.onSelect, onOpenFull: props.onOpenFull, onOpen: props.onOpen,
          });
        })),
      h(BulkBar, {
        key: 'bulk', count: picked.length, action: 'archive', busy: busy, danger: true,
        onAction: archive, onClear: function () { setPicked([]); setConfirmArchive(false); controller.clearBulk(); },
        confirm: confirmArchive, onConfirm: archive, onCancel: function () { setConfirmArchive(false); },
        message: bulk.action === 'archive' && bulk.message ? bulk.message : '',
        error: bulk.action === 'archive' ? bulk.error : '',
      }),
    ]) : h('div', { className: 'dsr-board__hint', key: 'hint' }, [h(Icon, { name: 'chevron-right', size: 14 }), h('span', { key: 'text' }, '选择一个工作区，查看历史会话并进行批量归档。')]),
    h('section', { className: 'dsr-board__section dsr-archive-section', key: 'archived' }, [
      h(BoardHead, {
        key: 'head', icon: 'archive', title: '已归档', sub: '可恢复；永久删除会移除本地日志',
        children: [
          h('span', { className: 'dsr-board__count', key: 'count' }, String(archivedEntries.length)),
          archivedEntries.length > 0 ? h('button', { type: 'button', className: 'dsr-button', key: 'all', onClick: function () { setArchivedPicked(archivedEntries.map(function (entry) { return entry.id; })); } }, '全选') : null,
          archivedEntries.length > 12 ? h('button', { type: 'button', className: 'dsr-button', key: 'more', onClick: function () { setShowAllArchived(function (value) { return !value; }); } }, showAllArchived ? '收起' : '展开全部') : null,
          archivedPicked.length > 0 ? h('button', { type: 'button', className: 'dsr-button dsr-button--danger', key: 'delete', onClick: function () { askDelete(archivedPicked); } }, '删除所选') : null,
          archivedPicked.length > 0 ? h('button', { type: 'button', className: 'dsr-button', key: 'none', onClick: function () { setArchivedPicked([]); } }, '清空') : null,
        ],
      }),
      bulk.action === 'delete' && (bulk.message || bulk.error) ? h('div', { className: cx('dsr-inline-note', bulk.error && 'is-error'), key: 'delete-status' }, [h(Icon, { name: bulk.error ? 'warning' : 'check', size: 12 }), h('span', null, bulk.error || bulk.message)]) : null,
      archivedEntries.length === 0
        ? h('div', { className: 'dsr-board__quiet', key: 'empty' }, '还没有归档会话。批量归档后会出现在这里。')
        : h('div', { className: 'dsr-history-grid', key: 'grid' }, (showAllArchived ? archivedEntries : archivedEntries.slice(0, 12)).map(function (entry) {
          return h(HistorySessionCard, {
            key: entry.id, entry: entry, now: now, checked: archivedPicked.includes(entry.id),
            onToggle: toggleArchived, onSelect: props.onSelect, onOpenFull: props.onOpenFull, onOpen: undefined,
            onDelete: function (id) { askDelete([id]); },
          });
        })),
      h(BulkBar, {
        key: 'bulk', count: archivedPicked.length, action: 'restore', busy: busy,
        onAction: async function () { const ok = await controller.unarchiveSessions(archivedPicked); if (ok) setArchivedPicked([]); },
        onClear: function () { setArchivedPicked([]); controller.clearBulk(); },
        message: bulk.action === 'restore' && bulk.message ? bulk.message : '',
        error: bulk.action === 'restore' ? bulk.error : '',
      }),
      deleteRequest ? h(ConfirmDialog, {
        key: 'delete-dialog', count: deleteRequest.length,
        titles: deleteRequest.map(function (entry) { return entry.title; }),
        title: '永久删除归档会话？',
        text: '删除会移除本地会话日志、子会话记录和雷达统计，且无法恢复。确认继续？',
        confirmLabel: '永久删除 ' + deleteRequest.length + ' 个',
        busy: bulk.status === 'busy' && bulk.action === 'delete',
        onCancel: function () { if (bulk.status !== 'busy') setDeleteRequest(null); },
        onConfirm: confirmDelete,
      }) : null,
    ]),
  ]);
}

function UsageView(props) {
  const range = (props.state.ui && props.state.ui.usageRange) || (props.state.prefs && props.state.prefs.defaultRange) || '7d';
  const timed = filterEntries(props.entries, '', { range: range, now: props.now });
  const measured = timed.filter(function (entry) { return entry.tokenTotal > 0 || entry.contextPercent !== null; });
  const sorted = measured.slice().sort(function (a, b) { return b.tokenTotal - a.tokenTotal; });
  const max = Math.max(1, ...sorted.map(function (entry) { return entry.tokenTotal; }));
  const rangeLabel = (TIME_FILTERS.find(function (item) { return item.value === range; }) || {}).label || '近 7 天';
  function chooseRange(value) {
    if (props.controller && typeof props.controller.setUsageRange === 'function') props.controller.setUsageRange(value);
  }
  if (sorted.length === 0) return h('div', { className: 'dsr-page__view' }, h(EmptyRadar, { title: '还没有测量数据', text: '当前时间范围内没有可展示的 token 与上下文数据；换一个时间范围再试。' }));
  return h('div', { className: 'dsr-page__view dsr-board' }, [
    h(BoardHead, {
      key: 'head', icon: 'gauge', title: '会话用量', sub: formatTokens(sorted.reduce(function (sum, entry) { return sum + entry.tokenTotal; }, 0)) + ' tokens · ' + rangeLabel + ' · 按累计用量排序',
    }, h(FilterSelect, {
      key: 'range', icon: 'clock', label: '时间', title: '按最近活动时间筛选用量',
      value: range, options: TIME_FILTERS, defaultValue: props.state.prefs && props.state.prefs.defaultRange || '7d', onChange: chooseRange,
    })),
    h('div', { className: 'dsr-usage-grid', key: 'grid' }, sorted.map(function (entry) {
      return h('button', {
        type: 'button',
        className: 'dsr-usage-card',
        key: entry.id,
        title: entry.title + ' · ' + formatExactNumber(entry.tokenTotal) + ' token · 本轮 ' + formatExactDuration(entry.turnTimeMs) + ' · 总计 ' + formatExactDuration(entry.totalTimeMs),
        onClick: function () { openOrDetail(props, entry.id); },
        onDoubleClick: function () { if (typeof props.onOpenFull === 'function') props.onOpenFull(entry.id); },
      }, [
        h('span', { className: 'dsr-usage-card__title', key: 'title' }, entry.title),
        h('span', { className: 'dsr-usage-card__meta', key: 'meta' }, entry.workspace + (entry.model ? ' · ' + entry.model : '')),
        h('span', { className: 'dsr-usage-card__big', key: 'big' }, formatTokens(entry.tokenTotal), h('small', { key: 'unit' }, ' tok')),
        h('span', { className: 'dsr-usage-card__bar', key: 'bar' }, h('i', { style: { width: Math.max(2, Math.round(entry.tokenTotal / max * 100)) + '%' } })),
        h('span', { className: 'dsr-usage-card__foot', key: 'foot' }, [
          h('span', { key: 'ctx' }, 'ctx ', h('strong', null, entry.contextPercent === null ? '—' : entry.contextPercent + '%')),
          h('span', { key: 'turn' }, '本轮 ', h('strong', null, entry.turnTimeMs > 0 ? formatDuration(entry.turnTimeMs) : '—')),
          h('span', { key: 'total' }, '总 ', h('strong', null, entry.totalTimeMs > 0 ? formatDuration(entry.totalTimeMs) : '—')),
        ]),
      ]);
    })),
  ]);
}

function formatExactNumber(value) {
  const number = Math.max(0, Math.round(Number(value) || 0));
  return number.toLocaleString('zh-CN');
}

function formatExactDuration(value) {
  const ms = Math.max(0, Math.round(Number(value) || 0));
  if (ms < 1000) return ms + ' ms';
  const totalSeconds = Math.round(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) return hours + ' 小时 ' + minutes + ' 分 ' + seconds + ' 秒';
  if (minutes > 0) return minutes + ' 分 ' + seconds + ' 秒';
  return seconds + ' 秒';
}

const ACTIVITY_MODES = [
  { value: 'today', label: '当日', hint: '24 小时' },
  { value: 'day', label: '日', hint: '近 14 天' },
  { value: 'week', label: '周', hint: '近 12 周' },
  { value: 'month', label: '月', hint: '近 12 月' },
  { value: 'custom', label: '自定义', hint: '任意区间' },
];

const ACTIVITY_GRAIN_OPTIONS = [
  { value: 'hour', label: '小时' },
  { value: 'day', label: '天' },
  { value: 'week', label: '周' },
  { value: 'month', label: '月' },
];

const ACTIVITY_QUICK_SPANS = [7, 30, 90, 365];

/** YYYY-MM-DD key `count` local days away from the given timestamp. */
function dayKeyFromOffset(now, count) {
  const date = new Date(Number(now) || Date.now());
  date.setDate(date.getDate() + count);
  return localDayKey(date.getTime());
}

function activityGrainLabel(grain) {
  const match = ACTIVITY_GRAIN_OPTIONS.find(function (item) { return item.value === grain; });
  return match ? '按' + match.label : '按天';
}

/** Readable "from → to · N 天" label for a resolved window. */
function activityWindowLabel(start, end, days) {
  return localDayKey(start) + ' → ' + localDayKey(Math.max(start, end - 1)) + ' · ' + days + ' 天';
}

const MODEL_COLORS = ['#3d7dff', '#8b5cf6', '#f59e0b', '#10b981', '#ef4444', '#06b6d4', '#ec4899', '#84cc16'];

function compactTokenGroups(rows, max) {
  const list = rows
    .filter(item => item && item.tokens > 0)
    .slice()
    .sort((a, b) => b.tokens - a.tokens || String(a.name).localeCompare(String(b.name), 'zh-CN'));
  if (list.length <= max) return list;
  const head = list.slice(0, max - 1);
  const rest = list.slice(max - 1);
  const other = rest.reduce(function (total, item) {
    total.tokens += item.tokens;
    total.calls += item.calls || 0;
    total.durationMs += item.durationMs || 0;
    total.turns += item.turns || 0;
    return total;
  }, { id: 'other', name: '其他 ' + rest.length + ' 项', tokens: 0, calls: 0, durationMs: 0, turns: 0, isOther: true });
  return head.concat(other);
}

/** "13:00–15:00" inside one day, "11/6 22:00–11/7 03:00" across days. */
function spanClockLabel(start, end) {
  if (!(start > 0) || !(end > start)) return '';
  const from = new Date(start);
  const to = new Date(end);
  const pad = function (value) { return String(value).padStart(2, '0'); };
  const clock = function (date) { return pad(date.getHours()) + ':' + pad(date.getMinutes()); };
  if (localDayKey(start) === localDayKey(end)) return clock(from) + '–' + clock(to);
  return (from.getMonth() + 1) + '/' + from.getDate() + ' ' + clock(from) + '–' + (to.getMonth() + 1) + '/' + to.getDate() + ' ' + clock(to);
}

function ActivityView(props) {
  const state = props.state;
  const controller = props.controller;
  const prefs = state.prefs || {};
  const stored = prefs.activityRange || {};
  const mode = ACTIVITY_MODES.some(function (item) { return item.value === stored.mode; }) ? stored.mode : 'today';
  const grain = ACTIVITY_GRAIN_OPTIONS.some(function (item) { return item.value === stored.grain; }) ? stored.grain : 'day';
  const [groupMode, setGroupMode] = useState('model');
  const [scopeOpen, setScopeOpen] = useState(false);
  const [scopeQuery, setScopeQuery] = useState('');
  const [timeOpen, setTimeOpen] = useState(false);
  // A custom window keeps its own dates; presets keep their rolling windows.
  const customFrom = typeof stored.from === 'string' && stored.from !== '' ? stored.from : dayKeyFromOffset(props.now, -29);
  const customTo = typeof stored.to === 'string' && stored.to !== '' ? stored.to : localDayKey(props.now);
  const customActive = mode === 'custom';
  // Statistics can be narrowed to picked workspaces and sessions; the set of
  // session ids is what both the aggregation and the turn ledger filter on.
  const scopePref = prefs.activityScope || {};
  const scopeWorkspaces = Array.isArray(scopePref.workspaces) ? scopePref.workspaces : [];
  const scopeSessions = Array.isArray(scopePref.sessions) ? scopePref.sessions : [];
  const poolEntries = state.entries.concat(state.archivedEntries || []);
  const scopeIds = (function () {
    if (scopeSessions.length === 0 && scopeWorkspaces.length === 0) return null;
    const ids = new Set(scopeSessions);
    if (scopeWorkspaces.length > 0) {
      const wanted = new Set(scopeWorkspaces);
      for (const entry of poolEntries) {
        if (wanted.has(entry.workspace)) ids.add(entry.id);
      }
    }
    return ids;
  })();
  const turnLedger = state.activityTurns || null;
  const view = customActive
    ? activityRange(state.activity || {}, { from: customFrom, to: customTo, grain: grain, turns: turnLedger, scope: scopeIds }, props.now)
    : activityBuckets(state.activity || {}, mode, props.now, { turns: turnLedger, scope: scopeIds });
  const windowRange = customActive ? { start: view.start, end: view.end } : null;
  const wall = activityWall(state.activity || {}, props.now, 53, windowRange, scopeIds, turnLedger);
  const setRange = function (patch) {
    if (controller === undefined || controller === null || typeof controller.setPref !== 'function') return;
    controller.setPref('activityRange', { mode: mode, from: customFrom, to: customTo, grain: grain, timeMode: stored.timeMode === 'sum' ? 'sum' : 'busy', ...patch });
  };
  useEffect(function () {
    if (controller && typeof controller.ensureActivityHistory === 'function') controller.ensureActivityHistory();
  }, [controller]);
  const totalSessions = view.sessionTotals.length;
  const isToday = mode === 'today';
  const periodLabel = customActive
    ? activityWindowLabel(view.start, view.end, view.days)
    : mode === 'today' ? '今天' : mode === 'week' ? '近 12 周' : mode === 'month' ? '近 12 个月' : '近 14 天';
  const coarseNote = customActive && view.grain !== grain ? ' · 区间较长，已' + activityGrainLabel(view.grain) + '聚合' : '';
  const timeMode = stored.timeMode === 'sum' ? 'sum' : 'busy';
  const setTimeMode = function (value) { setRange({ timeMode: value }); };
  const saveScope = function (workspaces, sessions) {
    if (controller === undefined || controller === null || typeof controller.setPref !== 'function') return;
    controller.setPref('activityScope', { workspaces: workspaces, sessions: sessions });
  };
  const toggleScopeWorkspace = function (name) {
    const next = scopeWorkspaces.includes(name)
      ? scopeWorkspaces.filter(function (item) { return item !== name; })
      : scopeWorkspaces.concat(name);
    saveScope(next, scopeSessions);
  };
  const toggleScopeSession = function (id) {
    const next = scopeSessions.includes(id)
      ? scopeSessions.filter(function (item) { return item !== id; })
      : scopeSessions.concat(id);
    saveScope(scopeWorkspaces, next);
  };
  const clearScope = function () { saveScope([], []); };
  const scopePickerRows = scopeOpen
    ? poolEntries.slice()
      .sort(function (a, b) { return (b.tokenTotal || 0) - (a.tokenTotal || 0) || (b.updatedAt || 0) - (a.updatedAt || 0); })
      .filter(function (entry) {
        const needle = scopeQuery.trim().toLowerCase();
        if (needle === '') return true;
        return ((entry.title || '') + ' ' + (entry.workspace || '')).toLowerCase().includes(needle);
      })
      .slice(0, 60)
    : [];
  const scopeWorkspaceOptions = (state.workspaces || []).slice(0, 12);
  const scopeNote = scopeIds === null
    ? '默认统计全部会话。勾选工作区或会话后只看选中的部分，也可以到「工作区」页签点「统计」把整个工作区带过来。'
    : '统计 ' + scopeWorkspaces.length + ' 个工作区、' + scopeSessions.length + ' 个手选会话，共 ' + scopeIds.size + ' 个会话。';
  const busyMs = Math.max(0, Number(view.totalBusyMs) || 0);
  const sumMs = Math.max(0, Number(view.totalDurationMs) || 0);
  const overlapMs = Math.max(0, Number(view.overlapMs) || 0);
  const shownTimeMs = timeMode === 'sum' ? sumMs : busyMs;
  const timeLabel = timeMode === 'sum' ? '累计时长' : '总耗时';
  const timeTitle = '总耗时 ' + formatExactDuration(busyMs) + ' · 累计 ' + formatExactDuration(sumMs)
    + (overlapMs > 0 ? ' · 并行重叠 ' + formatExactDuration(overlapMs) + ' 只算一次' : '') + ' · ' + periodLabel;
  const windowStart = Number(view.windowStart) || 0;
  const windowEnd = Number(view.windowEnd) || 0;
  const spanWindowMs = Math.max(1, windowEnd - windowStart);
  const timeRows = (view.sessionTotals || []).map(function (item) {
    const spans = Array.isArray(item.spans) ? item.spans : [];
    const own = Number(item.busyMs) || 0;
    const durationMs = Number(item.durationMs) || 0;
    return {
      id: item.id,
      title: item.title || item.id,
      spans: spans,
      busyMs: own > 0 ? own : durationMs,
      durationMs: durationMs,
      turns: Number(item.turns) || 0,
      first: Number(item.first) || 0,
      last: Number(item.last) || 0,
    };
  }).sort(function (a, b) { return b.busyMs - a.busyMs || b.durationMs - a.durationMs || a.title.localeCompare(b.title, 'zh-CN'); });
  const ganttReady = windowEnd > windowStart && timeRows.some(function (item) { return item.spans.length > 0; });
  const timeListRows = timeRows.slice(0, 10);
  const maxRowMs = timeListRows.reduce(function (peak, item) { return Math.max(peak, item.busyMs); }, 0) || 1;
  const groupNoun = groupMode === 'model' ? '模型' : '会话';
  const rawModelRows = (view.modelTotals || []).map(function (item) {
    return { id: item.name, name: item.name, tokens: Number(item.tokens) || 0, calls: Number(item.calls) || 0, durationMs: 0, turns: 0 };
  });
  const modelCalls = rawModelRows.reduce(function (sum, item) { return sum + item.calls; }, 0);
  const modelTokenSum = rawModelRows.reduce(function (sum, item) { return sum + item.tokens; }, 0);
  let modelRows = rawModelRows;
  if (modelTokenSum === 0 && view.totalTokens > 0 && modelCalls > 0) {
    modelRows = rawModelRows.map(function (item) {
      return { ...item, tokens: Math.round(view.totalTokens * item.calls / modelCalls), estimated: true };
    });
  } else if (modelTokenSum < view.totalTokens) {
    modelRows = rawModelRows.concat({
      id: 'unmarked-model', name: '未标注模型', tokens: view.totalTokens - modelTokenSum,
      calls: 0, durationMs: 0, turns: 0,
    });
  }
  const rawSessionRows = (view.sessionTotals || []).map(function (item) {
    return { id: item.id, name: item.title || item.id, tokens: Number(item.tokens) || 0, calls: Number(item.calls) || 0, durationMs: Number(item.durationMs) || 0, turns: Number(item.turns) || 0 };
  });
  const rawGroups = groupMode === 'model' ? modelRows : rawSessionRows;
  const groups = compactTokenGroups(rawGroups, 7).map(function (item, index) {
    return { ...item, color: item.isOther ? '#94a3b8' : MODEL_COLORS[index % MODEL_COLORS.length] };
  });
  const groupTotal = groups.reduce(function (sum, item) { return sum + item.tokens; }, 0);
  const maxGroupTokens = groups.reduce(function (peak, item) { return Math.max(peak, item.tokens); }, 0) || 1;
  const estimated = groupMode === 'model' && modelRows.some(function (item) { return item.estimated === true; });
  const hasResidual = groupMode === 'model' && modelRows.some(function (item) { return item.id === 'unmarked-model'; });
  const groupSub = groupMode === 'model'
    ? '按模型汇总 token 消耗 · 扇区和柱体颜色对应同一模型'
    : '按会话汇总 token 消耗 · 扇区和柱体颜色对应同一会话';
  const detailSessions = view.sessionTotals
    .slice()
    .sort(function (a, b) { return b.tokens - a.tokens || b.durationMs - a.durationMs; })
    .slice(0, 12);
  const pieCircumference = 2 * Math.PI * 42;
  let pieOffset = 0;
  const pieSegments = groups.map(function (item) {
    const length = groupTotal > 0 ? item.tokens / groupTotal * pieCircumference : 0;
    const visible = Math.max(0, length - 2);
    const segment = h('circle', {
      cx: 60, cy: 60, r: 42, fill: 'none', stroke: item.color, strokeWidth: 15,
      strokeDasharray: visible + ' ' + Math.max(0, pieCircumference - visible),
      strokeDashoffset: -pieOffset,
      transform: 'rotate(-90 60 60)',
      key: item.id,
    }, h('title', { key: 'title' }, item.name + '：' + formatExactNumber(item.tokens) + ' token · ' + Math.round(item.tokens / Math.max(1, groupTotal) * 100) + '%'));
    pieOffset += length;
    return segment;
  });
  return h('div', { className: 'dsr-page__view dsr-board dsr-activity' }, [
    h(BoardHead, {
      key: 'head', icon: 'activity', title: '统计信息', sub: '区间内的 token 花费、会话总耗时（并行只算一次）、模型调用与用量分布',
      children: h('span', { className: 'dsr-board__count', key: 'count' }, view.activeDays + ' 个活跃时段 · ' + periodLabel),
    }),
    h('div', { className: 'dsr-activity__summary', key: 'summary' }, [
      h('div', { className: 'dsr-activity__metric dsr-activity__metric--tokens', key: 'tokens', title: '区间内对话 token：' + formatExactNumber(view.totalTokens) + ' · ' + periodLabel + ' · 按轮次实际发生的时间归属，不拿会话总量凑数' }, [
        h('span', { className: 'dsr-activity__metric-icon', key: 'icon' }, h(Icon, { name: 'token', size: 16 })),
        h('span', { className: 'dsr-activity__metric-copy', key: 'copy' }, [
          h('span', { className: 'dsr-activity__metric-label', key: 'label' }, '区间 token'),
          h('strong', { className: 'dsr-activity__metric-value', key: 'value' }, formatTokens(view.totalTokens)),
        ]),
      ]),
      h('div', { className: 'dsr-activity__metric dsr-activity__metric--time', key: 'time', title: timeTitle }, [
        h('span', { className: 'dsr-activity__metric-icon', key: 'icon' }, h(Icon, { name: 'clock', size: 16 })),
        h('span', { className: 'dsr-activity__metric-copy', key: 'copy' }, [
          h('span', { className: 'dsr-activity__metric-label', key: 'label' }, timeLabel),
          h('strong', { className: 'dsr-activity__metric-value', key: 'value' }, formatDuration(shownTimeMs)),
        ]),
      ]),
      h('div', { className: 'dsr-activity__metric dsr-activity__metric--sessions', key: 'sessions', title: '涉及会话：' + totalSessions + ' 个 · ' + periodLabel }, [
        h('span', { className: 'dsr-activity__metric-icon', key: 'icon' }, h(Icon, { name: 'session', size: 16 })),
        h('span', { className: 'dsr-activity__metric-copy', key: 'copy' }, [
          h('span', { className: 'dsr-activity__metric-label', key: 'label' }, '涉及会话'),
          h('strong', { className: 'dsr-activity__metric-value', key: 'value' }, String(totalSessions)),
        ]),
      ]),
      h('div', { className: 'dsr-activity__metric dsr-activity__metric--turns', key: 'turns', title: '对话轮次：' + formatExactNumber(view.totalTurns) + ' · ' + periodLabel }, [
        h('span', { className: 'dsr-activity__metric-icon', key: 'icon' }, h(Icon, { name: 'turn', size: 16 })),
        h('span', { className: 'dsr-activity__metric-copy', key: 'copy' }, [
          h('span', { className: 'dsr-activity__metric-label', key: 'label' }, '对话轮次'),
          h('strong', { className: 'dsr-activity__metric-value', key: 'value' }, String(view.totalTurns)),
        ]),
      ]),
      h('div', { className: 'dsr-activity__metric dsr-activity__metric--calls', key: 'calls', title: '模型调用：' + formatExactNumber(view.totalCalls) + ' 次 · ' + periodLabel }, [
        h('span', { className: 'dsr-activity__metric-icon', key: 'icon' }, h(Icon, { name: 'model', size: 16 })),
        h('span', { className: 'dsr-activity__metric-copy', key: 'copy' }, [
          h('span', { className: 'dsr-activity__metric-label', key: 'label' }, '模型调用'),
          h('strong', { className: 'dsr-activity__metric-value', key: 'value' }, formatTokens(view.totalCalls)),
        ]),
      ]),
    ]),
    h('section', { className: 'dsr-activity__panel dsr-scope-panel', key: 'scope-panel' }, [
      h('div', { className: 'dsr-activity__panel-head', key: 'head' }, [
        h('div', { className: 'dsr-activity__panel-title', key: 'title' }, [h(Icon, { name: 'filter', size: 13 }), h('span', null, '统计范围')]),
        h('div', { className: 'dsr-activity__controls', key: 'controls' }, [
          scopeIds === null ? null : h('button', {
            type: 'button', key: 'clear', className: 'dsr-button dsr-button--ghost',
            onClick: clearScope, title: '恢复统计全部会话',
          }, '恢复全部'),
          h('button', {
            type: 'button', key: 'pick', className: cx('dsr-button', scopeOpen && 'is-active'),
            'aria-expanded': scopeOpen, title: '逐个勾选要统计的会话',
            onClick: function () { setScopeOpen(!scopeOpen); },
          }, [h(Icon, { name: 'session', size: 12 }), h('span', null, '选择会话')]),
        ]),
      ]),
      h('div', { className: 'dsr-scope__chips', key: 'chips' }, [
        h('button', {
          type: 'button', key: 'all', className: cx('dsr-scope__chip', scopeIds === null && 'is-active'),
          'aria-pressed': scopeIds === null, onClick: clearScope, title: '统计全部会话',
        }, '全部会话'),
        ...scopeWorkspaceOptions.map(function (workspace) {
          const name = workspace.title || workspace.path || '工作区';
          const active = scopeWorkspaces.includes(name);
          return h('button', {
            type: 'button', key: 'w-' + workspace.id, className: cx('dsr-scope__chip', active && 'is-active'),
            'aria-pressed': active, title: '只看「' + name + '」的会话',
            onClick: function () { toggleScopeWorkspace(name); },
          }, [h('span', { key: 'n' }, name), h('small', { key: 'c' }, String(workspace.count || 0))]);
        }),
      ]),
      h('p', { className: 'dsr-scope__note', key: 'note' }, scopeNote),
      scopeOpen ? h('div', { className: 'dsr-scope__picker', key: 'picker' }, [
        h('input', {
          className: 'dsr-scope__search', key: 'search', type: 'search', value: scopeQuery,
          placeholder: '搜索会话标题或工作区', 'aria-label': '搜索要统计的会话',
          onChange: function (event) { setScopeQuery(event.target.value); },
        }),
        scopePickerRows.length === 0
          ? h('div', { className: 'dsr-activity__quiet', key: 'empty' }, '没有匹配的会话。')
          : h('div', { className: 'dsr-scope__list', key: 'list' }, scopePickerRows.map(function (entry) {
            const on = scopeSessions.includes(entry.id);
            return h('button', {
              type: 'button', key: entry.id, className: cx('dsr-scope__row', on && 'is-on'),
              'aria-pressed': on, onClick: function () { toggleScopeSession(entry.id); },
            }, [
              h(Icon, { name: on ? 'check' : 'plus', size: 12, key: 'mark' }),
              h('span', { className: 'dsr-scope__row-title', key: 'title' }, entry.title || entry.id),
              h('span', { className: 'dsr-scope__row-meta', key: 'meta' }, (entry.workspace || '未分组') + ' · ' + formatTokens(entry.tokenTotal || 0)),
            ]);
          })),
      ]) : null,
    ]),
    h('section', { className: 'dsr-activity__panel dsr-token-panel', key: 'token-panel' }, [
      h('div', { className: 'dsr-activity__panel-head', key: 'head' }, [
        h('div', { className: 'dsr-activity__panel-title', key: 'title' }, [h(Icon, { name: 'pie', size: 13 }), h('span', null, 'Token 用量分布')]),
        h('div', { className: 'dsr-activity__controls', key: 'controls' }, [
          h('div', { className: 'dsr-activity__modes', key: 'modes', role: 'tablist', 'aria-label': '统计范围' }, ACTIVITY_MODES.map(function (item) {
            return h('button', {
              type: 'button', key: item.value, role: 'tab', 'aria-selected': mode === item.value,
              className: cx('dsr-activity__mode', mode === item.value && 'is-active'),
              title: item.value === 'custom' ? '自定义统计区间：起止日期与聚合粒度' : '统计范围：' + item.hint,
              onClick: function () { setRange({ mode: item.value }); },
            }, [h('span', { key: 'label' }, item.label), h('small', { key: 'hint' }, item.hint)]);
          })),
          h('div', { className: 'dsr-token__group-switch', key: 'group-switch', role: 'group', 'aria-label': '用量分组' }, [
            h('button', { type: 'button', className: cx('dsr-token__group-btn', groupMode === 'model' && 'is-active'), 'aria-pressed': groupMode === 'model', onClick: function () { setGroupMode('model'); } }, h(Icon, { name: 'model', size: 12 }), h('span', null, '按模型')),
            h('button', { type: 'button', className: cx('dsr-token__group-btn', groupMode === 'session' && 'is-active'), 'aria-pressed': groupMode === 'session', onClick: function () { setGroupMode('session'); } }, h(Icon, { name: 'session', size: 12 }), h('span', null, '按会话')),
          ]),
        ]),
      ]),
      customActive ? h('div', { className: 'dsr-rangebar', key: 'rangebar' }, [
        h('label', { className: 'dsr-rangebar__field', key: 'from' }, [
          h('span', { className: 'dsr-rangebar__label', key: 'l' }, '从'),
          h('input', {
            type: 'date', value: customFrom, max: customTo, 'aria-label': '统计区间开始日期',
            onChange: function (event) { setRange({ from: event.target.value }); },
          }),
        ]),
        h('label', { className: 'dsr-rangebar__field', key: 'to' }, [
          h('span', { className: 'dsr-rangebar__label', key: 'l' }, '至'),
          h('input', {
            type: 'date', value: customTo, min: customFrom, 'aria-label': '统计区间结束日期',
            onChange: function (event) { setRange({ to: event.target.value }); },
          }),
        ]),
        h('div', { className: 'dsr-rangebar__grains', key: 'grains', role: 'group', 'aria-label': '统计粒度' }, ACTIVITY_GRAIN_OPTIONS.map(function (item) {
          return h('button', {
            type: 'button', key: item.value, className: cx('dsr-rangebar__grain', grain === item.value && 'is-active'),
            'aria-pressed': grain === item.value, title: '按' + item.label + '聚合',
            onClick: function () { setRange({ grain: item.value }); },
          }, item.label);
        })),
        h('div', { className: 'dsr-rangebar__quick', key: 'quick' }, ACTIVITY_QUICK_SPANS.map(function (span) {
          return h('button', {
            type: 'button', key: span, className: 'dsr-rangebar__preset', title: '把区间设为最近 ' + span + ' 天',
            onClick: function () { setRange({ from: dayKeyFromOffset(props.now, -(span - 1)), to: localDayKey(props.now) }); },
          }, span === 365 ? '近一年' : '近 ' + span + ' 天');
        })),
        h('span', { className: 'dsr-rangebar__resolved', key: 'resolved', title: '实际统计区间（含起止日）' }, activityWindowLabel(view.start, view.end, view.days) + coarseNote),
      ]) : null,
      h('p', { className: 'dsr-activity__chart-sub', key: 'sub' }, groupSub + (estimated ? ' · 历史记录按调用次数估算' : hasResidual ? ' · 未标注模型包含历史未记录的 token' : '')),
      groupTotal > 0 ? h('div', { className: 'dsr-token__layout', key: 'layout' }, [
        h('div', { className: 'dsr-token__pie-col', key: 'pie-col' }, [
          h('div', { className: 'dsr-token__pie', key: 'pie' }, [
            h('svg', { viewBox: '0 0 120 120', role: 'img', 'aria-label': groupNoun + ' token 用量分布', key: 'svg' }, [
              h('circle', { cx: 60, cy: 60, r: 42, fill: 'none', stroke: 'var(--dsr-soft)', strokeWidth: 15, key: 'track' }),
              pieSegments,
            ]),
            h('span', { className: 'dsr-token__pie-center', key: 'center' }, [h('strong', { key: 'n' }, formatTokens(groupTotal)), h('small', { key: 'u' }, 'token')]),
          ]),
          h('div', { className: 'dsr-token__legend', key: 'legend' }, groups.map(function (item) {
            const share = Math.round(item.tokens / Math.max(1, groupTotal) * 100);
            const detail = item.name + '：' + formatExactNumber(item.tokens) + ' token · ' + share + '%' + (item.calls > 0 ? ' · ' + formatExactNumber(item.calls) + ' 次调用' : '');
            return h('div', { className: 'dsr-token__legend-row', key: item.id, title: detail }, [
              h('i', { className: 'dsr-token__dot', style: { background: item.color }, key: 'dot' }),
              h('span', { className: 'dsr-token__legend-name', title: item.name, key: 'name' }, item.name),
              h('span', { className: 'dsr-token__legend-value', key: 'value' }, formatTokens(item.tokens)),
              h('span', { className: 'dsr-token__legend-share', key: 'share' }, share + '%'),
            ]);
          })),
        ]),
        h('div', { className: 'dsr-token__bar-col', key: 'bar-col' }, [
          h('div', { className: 'dsr-token__bar-head', key: 'bar-head' }, [
            h('span', { key: 'label' }, '按' + groupNoun + '用量'),
            h('span', { className: 'dsr-token__bar-total', key: 'total' }, formatExactNumber(groupTotal) + ' token'),
          ]),
          h('div', { className: 'dsr-token__bars', key: 'bars' }, [
            h('div', { className: 'dsr-token__grid', key: 'grid', 'aria-hidden': 'true' }, [0, 1, 2, 3].map(function (line) { return h('i', { key: line }); })),
            h('div', { className: 'dsr-token__bar-list', key: 'list' }, groups.map(function (item) {
              const height = Math.max(5, Math.round(item.tokens / maxGroupTokens * 100));
              const detail = item.name + '：' + formatExactNumber(item.tokens) + ' token · ' + Math.round(item.tokens / Math.max(1, groupTotal) * 100) + '%' + (item.calls > 0 ? ' · ' + formatExactNumber(item.calls) + ' 次调用' : '');
              return h('div', { className: cx('dsr-token__bar', item.isOther && 'is-other'), key: item.id, title: detail, tabIndex: 0, role: 'img', 'aria-label': detail }, [
                h('span', { className: 'dsr-token__bar-plot', key: 'plot' }, h('i', { className: 'dsr-token__bar-fill', style: { height: height + '%', background: item.color }, key: 'fill' })),
                h('span', { className: 'dsr-token__bar-label', key: 'label', title: item.name }, item.name),
              ]);
            })),
          ]),
          h('div', { className: 'dsr-token__axis', key: 'axis', 'aria-hidden': 'true' }, [h('span', { key: 'zero' }, '0'), h('span', { key: 'max' }, formatTokens(maxGroupTokens)), h('span', { key: 'unit' }, 'token')]),
        ]),
      ]) : h('div', { className: 'dsr-activity__quiet', key: 'quiet' }, isToday ? '今天还没有可统计的 token 数据。' : '这个范围还没有可统计的 token 数据。雷达会在会话产生事件后逐步累计。'),
    ]),
    h('section', { className: cx('dsr-activity__panel dsr-time-panel', !timeOpen && 'is-collapsed'), key: 'time-panel' }, [
      h('div', { className: 'dsr-activity__panel-head', key: 'head' }, [
        h('button', {
          type: 'button', key: 'title', className: 'dsr-activity__panel-title dsr-time__toggle',
          'aria-expanded': timeOpen, title: timeOpen ? '收起会话时间耗时' : '展开会话时间耗时',
          onClick: function () { setTimeOpen(!timeOpen); },
        }, [
          h(Icon, { name: timeOpen ? 'chevron-down' : 'chevron-right', size: 13, key: 'caret' }),
          h('span', { key: 'label' }, '会话时间耗时'),
          h('small', { key: 'peek' }, formatDuration(busyMs) + ' 总耗时 · ' + formatDuration(sumMs) + ' 累计'),
        ]),
        h('div', { className: 'dsr-activity__controls', key: 'controls' }, [
          h('div', { className: 'dsr-token__group-switch', key: 'metric', role: 'group', 'aria-label': '时长口径' }, [
            h('button', {
              type: 'button', key: 'busy', className: cx('dsr-token__group-btn', timeMode === 'busy' && 'is-active'),
              'aria-pressed': timeMode === 'busy', title: '总耗时：区间内所有会话叠在一起算一次，并行会话不重复计入',
              onClick: function () { setTimeMode('busy'); },
            }, h(Icon, { name: 'clock', size: 12 }), h('span', null, '总耗时')),
            h('button', {
              type: 'button', key: 'sum', className: cx('dsr-token__group-btn', timeMode === 'sum' && 'is-active'),
              'aria-pressed': timeMode === 'sum', title: '累计：每个会话的时长直接相加，并行会话各算各的',
              onClick: function () { setTimeMode('sum'); },
            }, h(Icon, { name: 'steps', size: 12 }), h('span', null, '累计')),
          ]),
        ]),
      ]),
      timeOpen ? h('div', { className: 'dsr-time__body', key: 'body' }, [
      h('div', { className: 'dsr-time__summary', key: 'summary' }, [
        h('span', { className: cx('dsr-time__total', timeMode === 'busy' && 'is-active'), key: 'busy', title: '总耗时：区间内至少有一个会话在跑的实际时长' }, [
          h('strong', { key: 'v' }, formatDuration(busyMs)), h('small', { key: 'l' }, '总耗时'),
        ]),
        h('span', { className: cx('dsr-time__total', timeMode === 'sum' && 'is-active'), key: 'sum', title: '累计：各会话时长直接相加，并行会话各算各的' }, [
          h('strong', { key: 'v' }, formatDuration(sumMs)), h('small', { key: 'l' }, '累计'),
        ]),
        overlapMs > 0 ? h('span', { className: 'dsr-time__total is-muted', key: 'overlap', title: '并行重叠的时间只算一次，所以总耗时比累计短这么多' }, [
          h('strong', { key: 'v' }, formatDuration(overlapMs)), h('small', { key: 'l' }, '并行重叠'),
        ]) : null,
        h('span', { className: 'dsr-time__hint', key: 'hint' }, view.busyEstimated
          ? '历史记录缺少时间戳，暂按累计时长显示'
          : ganttReady ? '一条轨道是一个会话；同一时刻叠在一起的段只计一次' : '按每个会话自身的耗时排序'),
      ]),
      timeListRows.length === 0
        ? h('div', { className: 'dsr-activity__quiet', key: 'quiet' }, '这个范围还没有会话运行记录。')
        : h('div', { className: 'dsr-time__rows', key: 'rows' }, timeListRows.map(function (item) {
          const detail = item.title + ' · 自身 ' + formatExactDuration(item.busyMs)
            + (item.durationMs > item.busyMs ? ' · 累计 ' + formatExactDuration(item.durationMs) : '')
            + ' · ' + item.turns + ' 轮' + (item.first > 0 ? ' · ' + spanClockLabel(item.first, item.last) : '');
          return h('div', { className: 'dsr-time__row', key: item.id, title: detail }, [
            h('span', { className: 'dsr-time__name', key: 'name', title: item.title }, item.title),
            ganttReady
              ? h('span', { className: 'dsr-time__track', key: 'track', 'aria-hidden': 'true' }, item.spans.map(function (span, index) {
                const left = Math.max(0, Math.min(99.2, (span[0] - windowStart) / spanWindowMs * 100));
                const width = Math.max(0.8, Math.min(100 - left, (span[1] - span[0]) / spanWindowMs * 100));
                return h('i', { className: 'dsr-time__seg', key: index, style: { left: left + '%', width: width + '%' } });
              }))
              : h('span', { className: 'dsr-time__track is-bar', key: 'track', 'aria-hidden': 'true' },
                h('i', { className: 'dsr-time__seg', style: { left: '0%', width: Math.max(2, Math.min(100, item.busyMs / maxRowMs * 100)) + '%' } })),
            h('span', { className: 'dsr-time__value', key: 'value' }, formatDuration(timeMode === 'sum' ? item.durationMs : item.busyMs)),
          ]);
        })),
      ]) : null,
    ]),
    h('section', { className: 'dsr-activity__panel dsr-wall-panel', key: 'wall-panel' }, [
      h('div', { className: 'dsr-activity__panel-head', key: 'head' }, [
        h('div', { className: 'dsr-activity__panel-title', key: 'title' }, [h(Icon, { name: 'calendar', size: 13 }), h('span', null, '使用热力图')]),
        h('span', { className: 'dsr-activity__wall-meta', key: 'meta' }, windowRange === null
          ? wall.activeDays + ' 天有活动 · 过去 53 周'
          : wall.activeDays === 0
            ? '所选区间不在最近 53 周内 · 热力图只覆盖最近一年'
            : '所选区间 ' + wall.activeDays + ' 天有活动 · 其余日期淡化'),
      ]),
      h('div', { className: 'dsr-wall__scroll', key: 'scroll' }, h('div', { className: 'dsr-wall__inner', key: 'inner' }, [
        h('div', { className: 'dsr-wall__months', key: 'months' }, wall.monthLabels.map(function (item) {
          return h('span', { key: item.index + item.label, className: 'dsr-wall__month', style: { left: (item.index * 12) + 'px' } }, item.label);
        })),
        h('div', { className: 'dsr-wall__body', key: 'body' }, [
          h('div', { className: 'dsr-wall__days', key: 'days', 'aria-hidden': 'true' }, ['一', '', '三', '', '五', '', '日'].map(function (label, index) { return h('span', { key: index }, label); })),
          h('div', { className: 'dsr-wall__weeks', key: 'weeks' }, wall.weeks.map(function (week, weekIndex) {
            return h('div', { className: 'dsr-wall__week', key: weekIndex }, week.map(function (cell) {
              return h('span', {
                key: cell.key,
                className: cx('dsr-wall__cell', cell.future && 'is-future', cell.outside && 'is-outside', 'is-level-' + cell.level),
                title: cell.future ? '未来' : cell.key + ' · ' + formatExactNumber(cell.tokens) + ' tok · 总耗时 ' + formatExactDuration(cell.busyMs || cell.durationMs) + ' · 累计 ' + formatExactDuration(cell.durationMs),
                'aria-label': cell.future ? '未来日期' : cell.key + '，' + formatExactNumber(cell.tokens) + ' token，' + formatExactDuration(cell.durationMs),
              });
            }));
          })),
        ]),
      ])),
      h('div', { className: 'dsr-wall__legend', key: 'legend' }, [h('span', { key: 'less' }, '少'), [0, 1, 2, 3, 4].map(function (level) { return h('i', { key: level, className: 'dsr-wall__cell is-level-' + level }); }), h('span', { key: 'more' }, '多')]),
    ]),
    h('section', { className: 'dsr-activity__panel dsr-activity__detail-panel', key: 'detail-panel' }, [
      h('div', { className: 'dsr-activity__panel-head', key: 'head' }, [
        h('div', { className: 'dsr-activity__panel-title', key: 'title' }, [h(Icon, { name: 'session', size: 13 }), h('span', null, '会话用量')]),
        h('span', { className: 'dsr-activity__detail-meta', key: 'meta' }, totalSessions + ' 个会话 · ' + formatExactNumber(view.totalTokens) + ' token'),
      ]),
      detailSessions.length === 0
        ? h('div', { className: 'dsr-activity__quiet', key: 'quiet' }, '这个范围还没有会话运行记录。')
        : h('div', { className: 'dsr-activity__session-list', key: 'list' }, detailSessions.map(function (item) {
          return h('button', { type: 'button', className: 'dsr-activity__session', key: item.id, title: (item.title || item.id) + ' · ' + formatExactNumber(item.tokens) + ' token · ' + formatExactDuration(item.durationMs), onClick: function () { openOrDetail(props, item.id); } }, [
            h('span', { className: 'dsr-activity__session-name', key: 'name', title: item.title }, item.title || item.id),
            h('span', { className: 'dsr-activity__session-turns', key: 'turns' }, item.turns + ' 轮'),
            h('span', { className: 'dsr-activity__session-value', key: 'value' }, formatDuration(timeMode === 'sum' ? item.durationMs : (item.busyMs > 0 ? item.busyMs : item.durationMs))),
            h('span', { className: 'dsr-activity__session-tokens', key: 'tokens' }, formatTokens(item.tokens) + ' tok'),
          ]);
        })),
    ]),
  ]);
}

function PageSearchView(props) {
  const state = props.state;
  const status = state.ui.searchStatus;
  return h('div', { className: 'dsr-page__view dsr-searchpage' }, [
    h('div', { className: 'dsr-searchpage__form', key: 'form' }, [
      h(SearchBox, { key: 'box', value: state.ui.query, onChange: function (value) { props.controller.setQuery(value); }, onSubmit: function () { props.controller.searchContent(); }, autoFocus: false, placeholder: '搜索会话标题、工作区或消息内容' }),
      h('button', { type: 'button', className: 'dsr-button dsr-button--primary', key: 'go', onClick: function () { props.controller.searchContent(); }, disabled: state.ui.query.trim() === '' }, h(Icon, { name: 'search', size: 14 }), '搜索'),
    ]),
    h('p', { className: 'dsr-searchpage__hint', key: 'hint' }, '消息内容搜索使用 DSH 的会话索引，不会打开或唤醒会话。按 Enter 也可以执行。'),
    status === 'loading' ? h(SkeletonRows, { key: 'loading', count: 3 }) : null,
    status === 'error' ? h('div', { className: 'dsr-banner is-error', key: 'error' }, [h(Icon, { name: 'warning', size: 13 }), h('span', null, state.error || '搜索失败')]) : null,
    status === 'ready' && state.ui.searchResults.length === 0 ? h('div', { className: 'dsr-page__empty', key: 'empty' }, h(EmptyRadar, { compact: true, title: '没有命中', text: '换一个更短的关键词，或只在左侧列表按标题筛选。' })) : null,
    status === 'ready' && state.ui.searchResults.length > 0 ? h('div', { key: 'results', style: { marginTop: '14px' } }, [
      h('div', { className: 'dsr-page__sectionhead', key: 'head', style: { paddingLeft: 0, paddingRight: 0 } }, [h('h2', { key: 't' }, '消息命中'), h('span', { key: 'c' }, state.ui.searchResults.length + ' 条' + (state.ui.searchHasMore ? '（仅显示前 ' + state.ui.searchResults.length + ' 条）' : ''))]),
      ...state.ui.searchResults.map(function (item) {
        return h('button', { type: 'button', className: 'dsr-result', key: item.sessionId, onClick: function () { props.onOpen(item.sessionId); } }, [
          h('span', { className: 'dsr-result__title', key: 't' }, item.title),
          h('span', { className: 'dsr-result__snippet', key: 's' }, item.snippet || '（没有可展示的摘要）'),
          h('span', { className: 'dsr-result__meta', key: 'm' }, item.workspace || ''),
        ]);
      }),
    ]) : null,
  ]);
}

/**
 * The relay section of the session manager: the whole relay book, its journal,
 * and the one button that opens the editor. The dock carries the short version
 * of the same list; this is the page you plan from.
 */
function ManagerRelayView(props) {
  const [studio, setStudio] = useState(() => wfOpenOnArrival(props.controller, props.state));
  const controller = props.controller;
  const state = props.state;
  const now = props.now;
  const relays = Array.isArray(state.relays) ? state.relays : [];
  const journal = Array.isArray(state.relayJournal) ? state.relayJournal : [];
  const titleOf = function (id) {
    const entry = wsEntry(state, id);
    return entry === null ? (id || '未知会话') : wsTitle(entry, id);
  };
  const switcher = h(WorkflowSwitch, { key: 'mode', state, controller, studio, setStudio });
  if (studio) return h(WorkflowStudio, { state, controller, switcher });
  return h('div', { className: 'dsr-mrelay' }, [
    switcher,
    h('div', { className: 'dsr-mrelay__head', key: 'head' }, [
      h('div', { className: 'dsr-mrelay__copy', key: 'copy' }, [
        h('h2', { className: 'dsr-mrelay__title', key: 't' }, '会话接力'),
        h('p', { className: 'dsr-mrelay__sub', key: 's' }, '一个会话跑完（或你验收完）之后，自动把下一棒交给它自己或另一个会话。'),
      ]),
      h('button', {
        type: 'button', className: 'dsr-ws-primary', key: 'new',
        onClick: function () { controller.openRelayEditor({ sourceId: state.currentId || '' }); },
      }, '新建接力'),
    ]),
    relays.length === 0
      ? h('div', { className: 'dsr-mrelay__empty', key: 'empty' }, [
        h(Icon, { name: 'relay', size: 20, key: 'i' }),
        h('p', { key: 'p' }, '还没有接力。排一条之后，上游一跑完就会自动把活交给下一棒。'),
      ])
      : h('div', { className: 'dsr-mrelay__list', key: 'list' }, relays.map(function (relay) {
        return h(WsRelayRow, { key: relay.id, relay: relay, state: state, controller: controller });
      })),
    relays.length < 3 ? h('div', { className: 'dsr-mrelay__tips', key: 'tips' }, [
      h('div', { className: 'dsr-mrelay__tip', key: 't1' }, [
        h('strong', { key: 'h' }, '什么时候交棒'),
        h('span', { key: 'b' }, '本轮跑完就交，或等你打开验收之后才交。'),
      ]),
      h('div', { className: 'dsr-mrelay__tip', key: 't2' }, [
        h('strong', { key: 'h' }, '交什么'),
        h('span', { key: 'b' }, '固定提示词，或让上一轮的模型按你的规矩代写下一棒。'),
      ]),
      h('div', { className: 'dsr-mrelay__tip', key: 't3' }, [
        h('strong', { key: 'h' }, '交给谁'),
        h('span', { key: 'b' }, '自己接着干，或转给另一个会话，并可指定模型与思考强度。'),
      ]),
    ]) : null,
    journal.length > 0 ? h('div', { className: 'dsr-mrelay__log', key: 'log' }, [
      h('h3', { className: 'dsr-mrelay__logtitle', key: 't' }, '最近执行'),
      ...journal.slice(0, 8).map(function (item, index) {
        return h('div', { className: cx('dsr-mrelay__logrow', item.error !== '' && 'is-error'), key: 'j' + index }, [
          h('span', { className: 'dsr-mrelay__logtime', key: 'w' }, wsAgo(item.at, now)),
          h('span', { className: 'dsr-mrelay__logtext', key: 'm' }, titleOf(item.sourceId) + ' → ' + (item.targetId === item.sourceId ? '本会话' : titleOf(item.targetId)) + ' · ' + (item.handoff ? '模型代写后投递' : '直接投递')),
          item.error !== '' ? h('span', { className: 'dsr-mrelay__logerr', key: 'e' }, item.error) : null,
        ]);
      }),
    ]) : null,
  ]);
}

function RadarPage(props) {
  const controller = props.controller;
  const state = useRadar(controller);
  const now = useNow(5000);
  const [view, setView] = useState('live');
  const [selectedId, setSelectedId] = useState(null);
  const [sortMode, setSortMode] = useState('recent');
  const [workflowRequest, setWorkflowRequest] = useState(0);
  useEffect(function () {
    if (!state.ui.workspaceFocusAt) return;
    setView('workspaces');
    setSelectedId(null);
  }, [state.ui.workspaceFocusAt]);
  useEffect(function () {
    if (!state.ui.statisticsFocusAt) return;
    setView('activity');
    setSelectedId(null);
  }, [state.ui.statisticsFocusAt]);
  useEffect(() => {
    const at = state.ui.workflowFocusAt;
    if (!at) return;
    wfMode.set(controller, true);
    setWorkflowRequest(at);
    setView('relay');
    setSelectedId(null);
    controller.consumeWorkflowFocus(at);
  }, [controller, state.ui.workflowFocusAt]);
  useEffect(function () {
    if (selectedId !== null && !state.entries.some(function (entry) { return entry.id === selectedId; }) && !(state.archivedEntries || []).some(function (entry) { return entry.id === selectedId; })) setSelectedId(null);
  }, [state.entries, state.archivedEntries, selectedId]);
  const filtered = filterEntries(state.entries, state.ui.query, state.ui.filters);
  const active = sortEntries(filtered.filter(isLiveEntry), 'live');
  const recent = sortEntries(filtered, sortMode);
  const selected = selectedId === null ? null : state.entries.find(function (entry) { return entry.id === selectedId; }) || (state.archivedEntries || []).find(function (entry) { return entry.id === selectedId; }) || null;
  const selectedPool = state.entries.concat(state.archivedEntries || []);
  const settingsOpen = state.ui.prefsOpen === true;
  useEffect(function () {
    if (!settingsOpen) return;
    const close = function (event) { if (event.key === 'Escape') { event.preventDefault(); controller.togglePrefs(); } };
    window.addEventListener('keydown', close, true);
    return function () { window.removeEventListener('keydown', close, true); };
  }, [settingsOpen, controller]);
  const onSelect = function (id) { if (state.ui.prefsOpen) controller.togglePrefs(); setSelectedId(id); controller.markRead(id); };
  // A double click always means "blow this session up": bring it into the side
  // panel first when it is not the one on show, then open the dialog.
  const onOpenFull = function (id) { onSelect(id); controller.setDetailFull(true); };
  const onOpen = function (id) { controller.openSession(id); };
  const onPin = function (id) { controller.togglePin(id); };
  const onSplit = function (id) {
    const entry = state.entries.find(function (item) { return item.id === id; }) || null;
    if (entry !== null && entry.split === true) controller.removeFromSplit(id);
    else controller.addToSplit(id);
  };
  const onProtect = function (id) { controller.toggleProtected(id); };
  const workspaceCount = state.workspaces ? state.workspaces.length : 0;
  return h('div', {
    className: 'dsr-page',
    'data-glyph-external': '',
    'data-dsh-session-manager-view': 'page',
  }, [
    h('header', { className: 'dsr-page__head', key: 'head' }, [
      h('div', { className: 'dsr-page__heading', key: 'heading' }, [
        h('span', { className: 'dsr-page__mark', key: 'mark' }, h(RadarGlyph, { size: 23, active: state.counts.active + state.counts.waiting > 0 })),
        h('div', { className: 'dsr-page__copy', key: 'copy' }, [
          h('div', { className: 'dsr-page__titlerow', key: 'row' }, [
            h('h1', { className: 'dsr-page__title', key: 'title' }, '会话管理器'),
            h('span', { className: cx('dsr-page__live', state.counts.active + state.counts.waiting > 0 && 'is-on'), key: 'live' }, [
              h('span', { className: 'dsr-dot', key: 'd', 'aria-hidden': 'true' }),
              state.counts.active + state.counts.waiting > 0 ? (state.counts.active + state.counts.waiting) + ' 个任务进行中' : '当前静默',
            ]),
          ]),
          h('p', { className: 'dsr-page__sub', key: 'sub' }, '雷达、工作区、用量、统计、搜索与接力'),
        ]),
      ]),
      h('div', { className: 'dsr-page__toolbar', key: 'toolbar' }, [
        h(SearchBox, { key: 'search', value: state.ui.query, onChange: function (value) { controller.setQuery(value); }, onSubmit: function () { controller.searchContent(); }, placeholder: '搜索会话或消息' }),
        h(IconButton, { key: 'refresh', name: 'refresh', label: '刷新全部数据', onClick: function () { controller.refresh(); } }),
        h(IconButton, { key: 'prefs', name: 'settings', label: '打开设置侧边栏', title: '设置', active: state.ui.prefsOpen === true, onClick: function () { if (selectedId !== null) setSelectedId(null); controller.togglePrefs(); } }),
        h(IconButton, { key: 'float', name: 'external', label: '打开悬浮雷达', onClick: function () { controller.open(); } }),
      ]),
    ]),
    h('div', { className: 'dsr-page__stats', key: 'stats' }, [
      h(Stat, { key: 'active', icon: 'pulse', tone: 'green', label: '运行中', value: String(state.counts.active), title: '正在执行或调用工具的会话' }),
      h(Stat, { key: 'waiting', icon: 'warning', tone: 'amber', label: '等待你', value: String(state.counts.waiting), title: '等待审批或回答' }),
      state.counts.stalled > 0 ? h(Stat, { key: 'stalled', icon: 'warning', tone: 'red', label: '卡住', value: String(state.counts.stalled), title: '工具调用或运行中的静默超过安全区间（' + stallWindowLabel(state.stallAfterMs) + '）才提醒' }) : null,
      h(Stat, { key: 'workspaces', icon: 'folder', label: '工作区', value: String(workspaceCount), title: '已加载的工作区' }),
      h(Stat, { key: 'tokens', icon: 'token', label: '累计 tokens', value: formatTokens(state.counts.tokenSum), title: '已同步会话的 token 总和' }),
      h(Stat, { key: 'sessions', icon: 'session', tone: 'accent', label: '会话总数', value: String(state.counts.total || 0), title: '目录中已同步的会话总数' }),
    ]),
    h('div', { className: 'dsr-page__views', key: 'views' }, [
      h('div', { className: 'dsr-tabs', key: 'tabs' }, [
        h('button', { type: 'button', className: cx('dsr-tab', view === 'live' && 'is-active'), key: 'live', onClick: function () { setView('live'); } }, [h(Icon, { name: 'radar', size: 13, key: 'i' }), '雷达', h('span', { className: 'dsr-tab__count' }, String(active.length))]),
        h('button', { type: 'button', className: cx('dsr-tab', view === 'workspaces' && 'is-active'), key: 'workspaces', onClick: function () { setView('workspaces'); } }, [h(Icon, { name: 'folder', size: 13, key: 'i' }), '工作区', h('span', { className: 'dsr-tab__count' }, String(workspaceCount))]),
        h('button', { type: 'button', className: cx('dsr-tab', view === 'usage' && 'is-active'), key: 'usage', onClick: function () { setView('usage'); } }, [h(Icon, { name: 'token', size: 13, key: 'i' }), '用量']),
        h('button', { type: 'button', className: cx('dsr-tab', view === 'activity' && 'is-active'), key: 'activity', onClick: function () { setView('activity'); } }, [h(Icon, { name: 'activity', size: 13, key: 'i' }), '统计信息']),
        h('button', { type: 'button', className: cx('dsr-tab', view === 'search' && 'is-active'), key: 'search', onClick: function () { setView('search'); } }, [h(Icon, { name: 'search', size: 13, key: 'i' }), '搜索']),
        h('button', { type: 'button', className: cx('dsr-tab', view === 'relay' && 'is-active'), key: 'relay', onClick: function () { setView('relay'); } }, [h(Icon, { name: 'relay', size: 13, key: 'i' }), '接力', wfRelayCount(state) > 0 ? h('span', { className: 'dsr-tab__count' }, String(wfRelayCount(state))) : null]),
      ]),
      h('span', { className: cx('dsr-footer__status', 'is-' + state.streaming), key: 'stream' }, [
        h('span', { className: 'dsr-dot', 'aria-hidden': 'true' }),
        state.streaming === 'reconnecting' ? '事件流重连中' : state.streaming === 'live' ? '实时' : '目录已同步',
      ]),
    ]),
    h('div', { className: cx('dsr-page__body', selected && !settingsOpen && 'has-selection', settingsOpen && 'has-settings'), key: 'body' }, [
      h('div', { className: 'dsr-page__list', key: 'list' }, [
        state.phase !== 'ready' && state.entries.length === 0 ? h(SkeletonRows, { key: 'skeleton', count: 5 }) : null,
        state.error ? h('div', { className: 'dsr-banner is-error', key: 'error' }, [h(Icon, { name: 'warning', size: 13 }), h('span', null, state.error), h('button', { type: 'button', className: 'dsr-banner__action', onClick: function () { controller.refresh(); } }, '重试')]) : null,
        view === 'live' ? h(PageLiveView, {
          key: 'live', entries: filtered, active: active, recent: recent, state: state, now: now, selectedId: selectedId, defaultRange: state.prefs.defaultRange || '7d',
          sort: sortMode, onSort: setSortMode,
          onSelect: onSelect, onOpenFull: onOpenFull, onOpen: onOpen, onPin: onPin, onSplit: onSplit, onProtect: onProtect,
          onNew: function () { controller.startSession(); },
          onFilter: function (key, value) { controller.setFilter(key, value); },
          onClearFilters: function () { controller.clearFilters(); },
        }) : null,
        view === 'workspaces' ? h(WorkspaceBoard, {
          key: 'workspaces', state: state, controller: controller, now: now,
          focusId: state.ui.workspaceFocus, focusAt: state.ui.workspaceFocusAt,
          onSelect: onSelect, onOpenFull: onOpenFull, onOpen: onOpen, onPin: onPin,
          onShowStats: function (scope) { if (typeof controller.showStatisticsFor === 'function') controller.showStatisticsFor(scope); },
        }) : null,
        view === 'usage' ? h(UsageView, { key: 'usage', entries: filterEntries(state.entries, state.ui.query), state: state, controller: controller, now: now, onSelect: onSelect, onOpenFull: onOpenFull, onOpen: onOpen }) : null,
        view === 'activity' ? h(ActivityView, { key: 'activity', state: state, controller: controller, now: now, onSelect: onSelect, onOpen: onOpen }) : null,
        view === 'search' ? h(PageSearchView, { key: 'search', state: state, controller: controller, onOpen: onOpen }) : null,
        view === 'relay' ? h(ManagerRelayView, { key: 'relay-' + workflowRequest, state: state, controller: controller, now: now }) : null,
      ]),
      settingsOpen ? h('aside', { className: 'dsr-page__settings', key: 'settings', 'aria-label': '雷达设置' },
        h(PrefsSidebar, { controller: controller, prefs: state.prefs, state: state, variant: 'page', onClose: function () { controller.togglePrefs(); } })
      ) : null,
      selected && !settingsOpen ? h('aside', { className: 'dsr-page__detail', key: 'detail', 'aria-label': '会话详情' },
        h(DetailPanel, { key: selected.id, entry: selected, controller: controller, now: now, variant: 'page', entries: selectedPool, fork: state.fork, canFork: state.canFork !== false, full: state.detailFull === true, onFull: function (value) { controller.setDetailFull(value); }, onSelect: function (id) { setSelectedId(id); }, onBack: function () { setSelectedId(null); } })
      ) : null,
    ]),
  ]);
}

/* ---------------------------------------------------------------------------
 * Conversation tree: one small floating button inside a session opens a
 * right-sidebar panel carrying every round of that session, hangs each fork
 * under the round it was cut from, and offers the three things a tree is for —
 * cut a new branch from any round, walk back to any other branch, and delete a
 * branch that is no longer wanted.
 * ------------------------------------------------------------------------- */

/** Session the right Sidebar is currently showing, as a plain observable read. */
/* ---- tree seats ---------------------------------------------------------
   Two ways to open the panel, both configurable, both independent of whether
   the Sidebar service is already up: the seats ask the radar controller for
   anything they need at render time.
   ------------------------------------------------------------------------ */

/** The right-Sidebar surface: pi-style conversation entries plus the private Git tree. */
function TreePanel(props) {
  const controller = props.controller;
  const sessionId = typeof props.sessionId === 'string' ? props.sessionId : '';
  const state = useRadar(controller);
  const mode = state.tree && state.tree.mode === 'git' ? 'git' : 'chat';
  const refresh = function () {
    if (mode === 'git') {
      controller.loadGitStatus?.(sessionId, { force: true });
      controller.loadGitTree?.(sessionId, { force: true });
    } else if (typeof controller.ensureRounds === 'function') controller.ensureRounds(sessionId, { force: true });
  };
  const head = h('header', { className: 'dsr-cv__head', key: 'head' }, [
    h('div', { className: 'dsr-cv__headcopy', key: 'copy' }, [
      h('h2', { className: 'dsr-cv__title', key: 'title' }, [
        h(Icon, { name: mode === 'git' ? 'code' : 'branch', size: 13, key: 'i' }),
        h('span', { key: 't' }, mode === 'git' ? 'Git 树' : '会话树'),
      ]),
      h('p', { className: 'dsr-cv__sub', key: 'sub' }, mode === 'git' ? '工作区私有快照 · 与工作区 .git 隔离' : '只显示提问与每轮最终回复 · 回退生成新分支'),
    ]),
    h('div', { className: 'dsr-cv__actions', key: 'actions' }, [
      h('button', { type: 'button', key: 'chat', className: cx('dsr-pi__tab', mode === 'chat' && 'is-active'), 'aria-pressed': mode === 'chat' ? 'true' : 'false', onClick: function () { controller.setTreeMode?.('chat'); } }, '会话'),
      h('button', { type: 'button', key: 'git', className: cx('dsr-pi__tab', mode === 'git' && 'is-active'), 'aria-pressed': mode === 'git' ? 'true' : 'false', onClick: function () { controller.setTreeMode?.('git'); } }, 'Git'),
      h(IconButton, { key: 'reload', name: 'refresh', label: mode === 'git' ? '刷新 Git 快照树' : '重新读取会话条目', onClick: refresh }),
    ]),
  ]);
  return h('section', { className: 'dsr-cv dsr-cv--pi' }, [
    head,
    mode === 'git'
      ? h(GitTreePanel, { key: 'git', controller: controller, state: state, sessionId: sessionId })
      : h(PiTreeView, { key: 'chat', controller: controller, state: state, sessionId: sessionId, variant: 'panel' }),
  ]);
}

/**
 * The conversation tree as a shortcut-opened modal: the same PiTreeView the
 * right Sidebar shows, floated over the page for one session. The Sidebar tab
 * remains the persistent home; this is only a second way in.
 */
function SessionTreePopup(props) {
  const controller = props.controller;
  const state = useRadar(controller);
  const popup = state.ui && state.ui.treePopup;
  const open = Boolean(popup && popup.open === true);
  const sessionId = open && typeof popup.sessionId === 'string' ? popup.sessionId : '';
  const entry = open && sessionId !== '' ? wsEntry(state, sessionId) : null;
  useEffect(function () {
    if (!open) return undefined;
    const onKey = function (event) {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      // A bookmark editor inside the tree calls preventDefault on its own Esc,
      // so this only closes the popup when the tree is not editing.
      if (typeof controller.closeTreePopup === 'function') controller.closeTreePopup();
    };
    window.addEventListener('keydown', onKey);
    return function () { window.removeEventListener('keydown', onKey); };
  }, [open, controller]);
  // Same pattern as the palette: when the host refused any command it keeps
  // controller.hasShortcut false, and this surface owns the effective
  // tree-popup binding itself. When the host accepted every command it runs
  // the toggle, so stay quiet.
  useEffect(function () {
    if (controller.hasShortcut === true) return undefined;
    const onKey = function (event) {
      if (event.defaultPrevented || event.isComposing) return;
      if (!shortcutMatchesEvent(state, 'sessionRadar.treePopup', event)) return;
      if (typeof controller.toggleTreePopup !== 'function') return;
      event.preventDefault();
      controller.toggleTreePopup();
    };
    window.addEventListener('keydown', onKey);
    return function () { window.removeEventListener('keydown', onKey); };
  }, [controller, state]);
  if (!open) return null;
  const close = function () { if (typeof controller.closeTreePopup === 'function') controller.closeTreePopup(); };
  const openSidebar = function () {
    close();
    if (sessionId !== '' && typeof controller.openTreeIn === 'function') controller.openTreeIn(sessionId);
  };
  return h('div', { className: 'dsr-treepopup', role: 'presentation' }, [
    h('div', { className: 'dsr-treepopup__veil', key: 'veil', 'aria-hidden': 'true', onClick: close }),
    h('div', { className: 'dsr-treepopup__panel', key: 'panel', role: 'dialog', 'aria-modal': 'true', 'aria-label': '会话树' }, [
      h('header', { className: 'dsr-treepopup__head', key: 'head' }, [
        h('div', { className: 'dsr-treepopup__copy', key: 'copy' }, [
          h('h2', { className: 'dsr-treepopup__title', key: 'title' }, [
            h(Icon, { name: 'branch', size: 13, key: 'i' }),
            h('span', { key: 't' }, '会话树'),
          ]),
          h('p', { className: 'dsr-treepopup__sub', key: 'sub' }, sessionId === ''
            ? '没有可显示的会话'
            : wsTitle(entry, sessionId) + ' · 只显示提问与每轮最终回复'),
        ]),
        h('div', { className: 'dsr-treepopup__acts', key: 'acts' }, [
          sessionId !== '' ? h('button', { type: 'button', className: 'dsr-treepopup__open', key: 'open', title: '在右侧栏的会话树页签里打开', onClick: openSidebar }, '在侧栏打开') : null,
          h(IconButton, { key: 'close', label: '关闭会话树', onClick: close }, h(Icon, { name: 'close', size: 13 })),
        ]),
      ]),
      h('div', { className: 'dsr-treepopup__body', key: 'body' }, sessionId === ''
        ? h('p', { className: 'dsr-treepopup__empty', key: 'empty' }, '当前没有可以展开会话树的会话。'
          + (shortcutLabel(state, 'sessionRadar.treePopup') !== ''
            ? '先打开一个会话，再按 ' + shortcutLabel(state, 'sessionRadar.treePopup') + '。'
            : '先打开一个会话。'))
        : h(PiTreeView, { key: 'tree-' + sessionId, controller: controller, state: state, sessionId: sessionId, variant: 'panel', autoFocusSearch: true })),
    ]),
  ]);
}

function gitCommitTitle(commit, state) {
  if (commit.kind === 'baseline') return '基线快照';
  if (commit.kind === 'safety') return '恢复前自动备份';
  if (commit.kind === 'restore') return '恢复到 ' + (commit.target ? commit.target.slice(0, 7) : '历史快照');
  if (commit.kind === 'turn') {
    const entry = (state.entries || []).concat(state.archivedEntries || []).find(item => item.id === commit.sessionId);
    return '第 ' + commit.turn + ' 轮' + (entry?.title ? ' · ' + entry.title : commit.title ? ' · ' + commit.title : '');
  }
  return commit.subject || '快照';
}

function gitWhen(value) {
  const time = new Date(value || '').getTime();
  if (!Number.isFinite(time) || time <= 0) return '';
  const date = new Date(time);
  const pad = n => String(n).padStart(2, '0');
  return (date.getMonth() + 1) + '/' + date.getDate() + ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes());
}

/** Private per-workspace Git history. Opt-in lives here, never in workspace .git. */
function GitTreePanel(props) {
  const controller = props.controller;
  const state = props.state;
  const sessionId = typeof props.sessionId === 'string' ? props.sessionId : '';
  const target = typeof controller.gitTarget === 'function' ? controller.gitTarget(sessionId) : { key: 'session:' + sessionId };
  const key = target.key;
  const info = state.git?.workspaces?.[key];
  const history = state.git?.history?.[key];
  const notice = state.git?.notice && state.git.notice.key === key ? state.git.notice : null;
  const restoring = state.git?.restoring && state.git.restoring.key === key ? state.git.restoring : null;
  const [selected, setSelected] = useState('');
  const [confirming, setConfirming] = useState('');
  useEffect(function () {
    setSelected('');
    setConfirming('');
    if (typeof controller.loadGitStatus === 'function') controller.loadGitStatus(sessionId);
  }, [controller, sessionId, key]);
  useEffect(function () {
    if (!info || info.enabled !== true || typeof controller.loadGitTree !== 'function') return undefined;
    controller.loadGitTree(sessionId);
    const timer = setInterval(function () {
      if (typeof document !== 'undefined' && document.hidden === true) return;
      controller.loadGitTree(sessionId, { force: true });
    }, 5000);
    return function () { clearInterval(timer); };
  }, [controller, sessionId, key, info && info.enabled]);
  useEffect(function () {
    if (selected !== '' && typeof controller.loadGitDetails === 'function') controller.loadGitDetails(sessionId, selected);
  }, [controller, sessionId, selected]);
  if (typeof controller.gitTarget !== 'function' || typeof controller.loadGitStatus !== 'function') {
    return h('div', { className: 'dsr-git__empty' }, '当前宿主不支持工作区 Git 快照，请重载会话管理器插件。');
  }
  const commits = Array.isArray(history?.commits) ? history.commits : [];
  const detail = selected !== '' ? state.git?.details?.[key + ':' + selected] : null;
  const toggle = function (enabled) { return Promise.resolve(controller.setGitEnabled(sessionId, enabled)).catch(() => {}); };
  const restore = function (oid) {
    setConfirming('');
    Promise.resolve(controller.restoreGitCommit(sessionId, oid)).catch(() => {});
  };
  const feedback = notice ? h('div', {
    className: cx('dsr-cv__notice', notice.kind === 'error' && 'is-error', notice.kind === 'done' && 'is-done', notice.kind === 'busy' && 'is-busy'),
    key: 'notice', role: 'status',
  }, [
    h(Icon, { name: notice.kind === 'error' ? 'warning' : notice.kind === 'done' ? 'check' : 'refresh', size: 12, key: 'i' }),
    h('span', { className: 'dsr-cv__noticetext', key: 't' }, notice.text),
    h('button', { type: 'button', className: 'dsr-cv__link', key: 'close', onClick: function () { controller.clearGitNotice?.(); } }, '知道了'),
  ]) : null;
  if (!info || info.status === 'loading') {
    return h('div', { className: 'dsr-git' }, [feedback, h('p', { className: 'dsr-cv__hint', key: 'loading', role: 'status' }, '正在读取工作区快照状态…')]);
  }
  if (info.status === 'error') {
    return h('div', { className: 'dsr-git' }, [
      feedback,
      h('div', { className: 'dsr-cv__hint is-error', key: 'error', role: 'status' }, [
        h('span', { key: 't' }, info.error || '读取 Git 快照状态失败'),
        h('button', { type: 'button', className: 'dsr-cv__link', key: 'retry', onClick: function () { controller.loadGitStatus(sessionId, { force: true }); } }, '重试'),
      ]),
    ]);
  }
  if (info.enabled !== true) {
    return h('div', { className: 'dsr-git' }, [
      feedback,
      h('div', { className: 'dsr-git__intro', key: 'intro' }, [
        h('span', { className: 'dsr-git__mark', key: 'mark' }, h(Icon, { name: 'branch', size: 16 })),
        h('h3', { key: 'title' }, info.hasHistory ? '这个工作区的文件快照已停用' : '为这个工作区启用文件回退？'),
        h('p', { key: 'p1' }, '启用后会在 DSH 数据目录新建一个只属于本插件的私有 Git 仓库：先记录当前基线，之后每一轮对话结束时，只要有文件改动就自动新提交一次。'),
        h('p', { key: 'p2' }, '这个私有仓库不放在工作区里，不读取也不改写工作区自己的 .git、索引、钩子或提交历史。工作区里的文件不会被本次启用改动。'),
        info.hasHistory ? h('p', { key: 'p3', className: 'dsr-git__muted' }, '此前已有 ' + info.commitCount + ' 个私有快照。重新启用会先把当前状态记成新的基线，再继续逐轮提交。') : null,
        h('div', { className: 'dsr-git__actions', key: 'acts' }, [
          h('button', { type: 'button', className: 'dsr-ws-primary', key: 'enable', disabled: notice?.kind === 'busy', onClick: function () { toggle(true); } }, notice?.kind === 'busy' ? '正在启用…' : info.hasHistory ? '重新启用并记录基线' : '启用文件快照'),
        ]),
        h('p', { className: 'dsr-git__fine', key: 'fine' }, '这是工作区级别设置；关闭后不会产生新快照，旧快照仍保留在私有仓库中。'),
      ]),
    ]);
  }
  return h('div', { className: 'dsr-git' }, [
    feedback,
    h('div', { className: 'dsr-git__bar', key: 'bar' }, [
      h('div', { className: 'dsr-git__branch', key: 'branch' }, [h('span', { className: 'dsr-git__dot', key: 'dot' }), h('strong', { key: 'name' }, 'main'), h('span', { key: 'count' }, (history?.total ?? info.commitCount ?? 0) + ' 个快照')]),
      h('button', { type: 'button', className: 'dsr-git__toggle', key: 'off', disabled: restoring !== null, title: '停用后不再自动提交新快照，已有历史保留', onClick: function () { toggle(false); } }, '停用自动快照'),
    ]),
    h('p', { className: 'dsr-git__isolated', key: 'iso' }, '私有仓库位于 DSH 数据目录，工作区 .git 保持独立。每轮有文件改动时提交一次；停用后只保留已有历史。'),
    history?.status === 'loading' && commits.length === 0 ? h('p', { className: 'dsr-cv__hint', key: 'loading' }, '正在读取 Git 树…') : null,
    history?.status === 'error' ? h('div', { className: 'dsr-cv__hint is-error', key: 'treeerror' }, [h('span', { key: 't' }, history.error || '读取 Git 树失败'), h('button', { type: 'button', className: 'dsr-cv__link', key: 'retry', onClick: function () { controller.loadGitTree(sessionId, { force: true }); } }, '重试')]) : null,
    commits.length === 0 && history?.status !== 'loading' && history?.status !== 'error' ? h('p', { className: 'dsr-cv__hint', key: 'empty' }, '还没有快照。下一轮对话有文件改动时会出现第一个回合提交。') : null,
    commits.length > 0 ? h('div', { className: 'dsr-git__tree', key: 'commits', role: 'tree', 'aria-label': '工作区 Git 快照历史' }, commits.map(function (commit, index) {
      const open = selected === commit.hash;
      const item = open && detail ? detail : null;
      return h('div', { className: cx('dsr-git__node', open && 'is-open'), key: commit.hash, role: 'treeitem', 'aria-expanded': open ? 'true' : 'false', 'data-git-commit': commit.hash }, [
        h('div', { className: 'dsr-git__rail', key: 'rail', 'aria-hidden': 'true' }, [
          h('span', { className: cx('dsr-git__commitdot', index === 0 && 'is-head', open && 'is-open'), key: 'dot' }),
          index < commits.length - 1 ? h('span', { className: 'dsr-git__line', key: 'line' }) : null,
        ]),
        h('div', { className: 'dsr-git__content', key: 'content' }, [
          h('button', { type: 'button', className: 'dsr-git__summary', key: 'summary', 'aria-expanded': open ? 'true' : 'false', onClick: function () { setSelected(open ? '' : commit.hash); setConfirming(''); } }, [
            h('span', { className: 'dsr-git__subject', key: 'subject' }, gitCommitTitle(commit, state)),
            h('span', { className: 'dsr-git__meta', key: 'meta' }, [
              h('code', { key: 'hash' }, commit.short),
              index === 0 ? h('span', { className: 'dsr-git__head', key: 'head' }, 'HEAD') : null,
              h('span', { key: 'time' }, gitWhen(commit.committedAt)),
              h(Icon, { name: open ? 'chevron-down' : 'chevron-right', size: 10, key: 'chev' }),
            ]),
            commit.kind === 'turn' ? h('span', { className: 'dsr-git__who', key: 'who' }, (commit.sessionId || '未知会话') + (commit.title ? ' · ' + commit.title : '')) : null,
          ]),
          open ? h('div', { className: 'dsr-git__detail', key: 'detail' }, [
            !detail || detail.status === 'loading' ? h('p', { className: 'dsr-cv__hint', key: 'loading' }, '正在读取改动…') : null,
            detail?.status === 'error' ? h('div', { className: 'dsr-cv__hint is-error', key: 'error' }, [h('span', { key: 't' }, detail.error || '读取提交详情失败'), h('button', { type: 'button', className: 'dsr-cv__link', key: 'retry', onClick: function () { controller.loadGitDetails(sessionId, commit.hash); } }, '重试')]) : null,
            item && item.status === 'ready' ? h(Fragment, { key: 'ready' }, [
              h('div', { className: 'dsr-git__files', key: 'files', role: 'list', 'aria-label': '这次快照改动的文件' }, (item.files || []).length === 0 ? [h('span', { className: 'dsr-git__muted', key: 'none' }, '空基线，没有文件改动')] : (item.files || []).map(file => h('div', { className: 'dsr-git__file', key: file.path, role: 'listitem', title: file.path }, [
                h('span', { className: 'dsr-git__status is-' + file.status, key: 'status' }, file.status === 'added' ? 'A' : file.status === 'deleted' ? 'D' : 'M'),
                h('code', { key: 'path' }, file.path),
                h('span', { className: 'dsr-git__stats', key: 'stats' }, file.binary ? '二进制' : '+' + file.added + ' −' + file.removed),
              ]))),
              item.diff ? h('pre', { className: 'dsr-git__diff', key: 'diff', tabIndex: 0, 'aria-label': '快照文件差异' }, item.diff) : null,
              item.truncated ? h('p', { className: 'dsr-git__muted', key: 'truncated' }, '差异过大，已截断显示。') : null,
            ]) : null,
            restoring?.commit === commit.hash ? h('p', { className: 'dsr-git__restoring', key: 'restoring', role: 'status' }, [h('span', { className: 'dsr-cv__spinner', key: 's' }), '正在备份当前状态并恢复文件…']) : confirming === commit.hash ? h('div', { className: 'dsr-git__confirm', key: 'confirm', role: 'group', 'aria-label': '确认恢复文件' }, [
              h('p', { key: 'p' }, '把工作区文件恢复到 ' + commit.short + ' 的内容？当前状态会先自动备份成一个新的 Git 提交；会话对话不会改变，工作区自己的 .git 也不会被改写。正在运行的会话请先停止。'),
              h('div', { className: 'dsr-git__confirmacts', key: 'acts' }, [
                h('button', { type: 'button', className: 'dsr-ws-primary is-danger', key: 'ok', onClick: function () { restore(commit.hash); } }, '备份并恢复文件'),
                h('button', { type: 'button', className: 'dsr-ws-ghost', key: 'no', onClick: function () { setConfirming(''); } }, '取消'),
              ]),
            ]) : h('div', { className: 'dsr-git__restore', key: 'restore' }, [
              h('button', { type: 'button', className: 'dsr-ws-primary', key: 'ask', disabled: restoring !== null, title: '只回退工作区文件，不改变对话', onClick: function () { setConfirming(commit.hash); } }, '恢复工作区到此快照'),
              h('span', { className: 'dsr-git__muted', key: 'hint' }, '仅文件 · 对话保持不变'),
            ]),
          ]) : null,
        ]),
      ]);
    })) : null,
    h('p', { className: 'dsr-git__fine', key: 'fine' }, '快照由插件私有 Git 管理；工作区里原有的 .git 分支、暂存区和配置不会出现在这里。'),
  ]);
}

function TreeGuideIcon(props) {
  const size = props && Number(props.size) > 0 ? Number(props.size) : 16;
  return h(Icon, { name: 'branch', size: size });
}

/**
 * Session-manager mark for the sidebar: three stacked rows (the list) with a
 * radar arc riding the top-right corner, so the entry still reads as the same
 * family as the in-page radar without being just a radar.
 */
function ManagerPanelIcon(props) {
  const size = props.size || 16;
  return h('svg', {
    viewBox: '0 0 16 16',
    width: size,
    height: size,
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.3,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': 'true',
    'data-dsh-panel-entry': 'session-manager',
  }, [
    iconRect(1.8, 3, 8.4, 10, 1.6, { key: 'frame' }),
    iconPath('M3.6 5.8h4.8', { key: 'r1' }),
    iconPath('M3.6 8h3.2', { key: 'r2' }),
    iconPath('M3.6 10.2h4.8', { key: 'r3' }),
    h('path', { d: 'M11.4 6.4a4 4 0 0 1 2.4 3.6', opacity: 0.75, key: 'arc' }),
    h('circle', { cx: 11.3, cy: 5, r: 1.05, fill: 'currentColor', stroke: 'none', key: 'dot' }),
  ]);
}

function installRadarStyles() {
  if (typeof document === 'undefined') return;
  const id = 'dsh-session-manager';
  // The plugin bundle can be hot-reloaded while the previous style tag is still
  // mounted. Update that tag in place instead of returning early, otherwise the
  // new UI renders with stale CSS (new rules would never take effect).
  const selector = 'style[data-plugin-css="' + id + '"], style[data-plugin="' + id + '"]';
  const existing = typeof document.querySelectorAll === 'function'
    ? document.querySelectorAll(selector)
    : [document.querySelector(selector)];
  const css = RADAR_CSS + WORKSPACE_CSS + SPLIT_CSS + WORKFLOW_CSS;
  let updated = false;
  for (const style of existing) {
    if (!style) continue;
    updated = true;
    if (!style.hasAttribute('data-plugin')) style.setAttribute('data-plugin', id);
    if (!style.hasAttribute('data-plugin-css')) style.setAttribute('data-plugin-css', id);
    if (style.textContent !== css) style.textContent = css;
  }
  if (updated) return;
  const style = document.createElement('style');
  style.dataset.plugin = id;
  style.dataset.pluginCss = id;
  style.textContent = css;
  document.head.appendChild(style);
}

const inject = ['slots', 'sessions', 'workspaces', 'remote', 'remote.session', 'uiWorkspace', 'layout'];

/**
 * Keep one slot occupant registered for as long as its seat declaration lives.
 *
 * The slot core retires a registration permanently when it throws, and the throw
 * this plugin actually meets is its own earlier incarnation still holding the
 * seat: a client hot reload applies the new bundle before the old one unloads, so
 * a keyed seat answers "an entry for key ... already exists" for a moment. One
 * failed attempt would then leave the tree with no body, and the right Sidebar
 * renders "nothing here can view this kind of content yet" until the page is
 * reloaded. So the occupant is never registered over an incumbent, and a seat
 * that is busy or not (yet) declared is retried on the seat's next change
 * instead of being given up on.
 *
 * @param resolve - returns the slot service, read again on every attempt so the
 *   effect a registration creates belongs to the calling plugin's fiber.
 * @param seat - slot key.
 * @param options - registration carrying the seat identity (`key` or `id`).
 * @param component - slot occupant.
 * @param injected - optional inject face of the occupant.
 * @returns disposer that stops waiting and releases the occupant.
 */
function occupySeat(resolve, seat, options, component, injected) {
  let own;
  let busy = false;
  let warned = false;
  const slotsService = function () {
    try { return resolve(); } catch (error) { return undefined; }
  };
  const incumbent = function () {
    const slots = slotsService();
    if (slots === undefined || typeof slots.entriesOfSlot !== 'function') return undefined;
    let occupants = [];
    try { occupants = slots.entriesOfSlot(seat) || []; } catch (error) { occupants = []; }
    return occupants.find(function (occupant) {
      const held = (occupant && occupant.options) || {};
      if (options.key !== undefined) return held.key === options.key;
      if (options.id !== undefined) return held.id === options.id;
      return false;
    });
  };
  const settle = function () {
    if (busy || own !== undefined) return;
    const slots = slotsService();
    if (slots === undefined || typeof slots.register !== 'function') return;
    // A collapsed declaration wipes its children's entries; the occupant comes
    // back with the next declaration rather than against a seat that is gone.
    if (typeof slots.spec === 'function' && slots.spec(seat) === undefined) return;
    if (incumbent() !== undefined) return;
    // The seat may announce the registration before register() returns, and that
    // announcement re-enters settle: one attempt per change, never a nested one.
    busy = true;
    try {
      const dispose = slots.register(injected ? { ...options, inject: injected } : options, component);
      own = typeof dispose === 'function' ? dispose : function () {};
    } catch (error) {
      if (!warned) {
        warned = true;
        console.warn('[dsh-session-manager] slot registration deferred:', seat, error);
      }
    } finally {
      busy = false;
    }
  };
  let stopListening = function () {};
  const slots = slotsService();
  if (slots !== undefined && typeof slots.subscribe === 'function') {
    try { stopListening = slots.subscribe(seat, settle) || function () {}; } catch (error) { stopListening = function () {}; }
  }
  settle();
  return function () {
    try { stopListening(); } catch (error) { /* a dying slot core has nothing left to unsubscribe from */ }
    stopListening = function () {};
    const dispose = own;
    own = undefined;
    if (dispose === undefined) return;
    try { dispose(); } catch (error) { /* already released with its declaration */ }
  };
}

/**
 * Pinning a workspace is a contribution to the host's own workspace menu: a
 * workspace row has no action slot, but every row already opens that menu, so
 * that is the only door in. The pin writes the same set the quick bar reads, so
 * "置顶工作区" means one thing everywhere — it shows up in its own section at the
 * top of the workspace column and in the quick bar, and clicking it again
 * unpins it.
 */
const WORKSPACE_PIN_MENU = 'dsh-session-manager.workspace.togglePin';

function workspaceIsPinned(controller, workspaceId) {
  const pins = controller === undefined || controller === null ? undefined : controller.workspacePins;
  if (pins === undefined || pins === null || typeof pins.has !== 'function') return false;
  return pins.has(workspaceId) === true;
}

/** A signal that ticks on every controller publish, so the menu item can relabel itself. */
function controllerSignal(controller) {
  const listeners = new Set();
  let version = 0;
  const stop = typeof controller.subscribe === 'function' ? controller.subscribe(function () {
    version += 1;
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch (error) {
        /* a menu listener must never break the controller */
      }
    }
  }) : null;
  return {
    getSnapshot: function () { return version; },
    subscribe: function (listener) {
      listeners.add(listener);
      return function () { listeners.delete(listener); };
    },
    stop: function () { if (typeof stop === 'function') stop(); },
  };
}

/** Contribute "置顶工作区 / 取消置顶工作区" to the host's workspace context menu. */
function mountWorkspacePinMenu(ctx, controller) {
  const menus = ctx.contextMenus === undefined && typeof ctx.get === 'function' ? ctx.get('contextMenus') : ctx.contextMenus;
  if (menus === undefined || menus === null || typeof menus.register !== 'function') return;
  if (controller === undefined || controller === null || typeof controller.toggleWorkspacePin !== 'function') return;
  const signal = controllerSignal(controller);
  const resolve = function (target) {
    const workspaceId = target === undefined || target === null ? undefined : target.workspaceId;
    if (typeof workspaceId !== 'string' || workspaceId === '') return [];
    const pinned = workspaceIsPinned(controller, workspaceId);
    return [{
      id: 'toggleWorkspacePin',
      label: pinned ? '取消置顶工作区' : '置顶工作区',
      icon: { key: pinned ? 'workspace.unpin' : 'workspace.pin' },
      run: function () { controller.toggleWorkspacePin(workspaceId); },
    }];
  };
  ctx.effect(function () {
    let dispose;
    let timer;
    let attempts = 0;
    const attach = function () {
      if (dispose !== undefined) return;
      attempts += 1;
      try {
        dispose = menus.register({
          id: WORKSPACE_PIN_MENU,
          target: 'workspace',
          order: 250,
          observe: function () { return [signal]; },
          resolve: resolve,
        });
      } catch (error) {
        // A client hot reload applies the new bundle before the old one unloads, and
        // the menu registry rejects a duplicate contribution: wait for the previous
        // incarnation to release the id instead of dropping the item.
        if (attempts < 20) timer = setTimeout(attach, 300);
        else console.warn('[dsh-session-manager] workspace menu registration failed:', error);
      }
    };
    attach();
    return function () {
      if (timer !== undefined) clearTimeout(timer);
      signal.stop();
      if (dispose !== undefined) {
        try { dispose(); } catch (error) { /* already released */ }
      }
    };
  }, 'session-manager: workspace pin menu');
}

function apply(ctx) {
  if (ctx.slots === undefined || ctx.sessions === undefined) return;
  installRadarStyles();
  const controller = new RadarController(ctx);
  const disposers = [];
  const register = function (slot, options, component, injected) {
    try {
      const dispose = ctx.slots.inject(slot, function () {
        return occupySeat(function () { return ctx.slots; }, slot, options, component, injected);
      });
      disposers.push(dispose);
    } catch (error) {
      console.warn('[dsh-session-manager] slot registration failed:', slot, error);
    }
  };
  register('sidebar.panellist', { name: 'sidebar.panellist', id: 'session-manager', order: 17, label: function () { return '会话管理器'; } }, ManagerPanelIcon);
  register('main', { name: 'main', key: 'session-manager' }, function (props) { return h(RadarPage, { controller: controller }); });
  // The board declares its own session-scoped child slot. That declaration is
  // what makes the host give this seat a SessionProvider and a bound renderSlot;
  // each pane then mounts its own retained session and asks the host for the
  // native embedded conversation. The child is private to this plugin, so the
  // host's own conversation slots keep their single owners.
  const splitOpenWorkspace = function (workspaceId, adopt) {
    return ctx.uiWorkspace.openWorkspace(workspaceId, adopt);
  };
  register('main', {
    name: 'main',
    key: 'session-manager.split',
    children: {
      [SPLIT_NATIVE_SLOT]: { kind: 'single', scope: 'session', inject: { openWorkspace: splitOpenWorkspace } },
    },
  }, function (props) {
    return h(SplitBoardBoundary, { onBack: function () { controller.hideSplit(); } },
      h(SplitWorkspace, props));
  }, function () { return { controller: controller }; });
  register(SPLIT_NATIVE_SLOT, { name: SPLIT_NATIVE_SLOT }, SplitConversationSurface);
  register('shell.overlay', { name: 'shell.overlay', id: 'session-manager.dock' }, Dock, function () { return { controller: controller }; });
  // The browser chrome: a fixed tab strip, the right dock, its collapsed
  // handle, and the rewind dialog. They are separate occupants so the tab bar
  // can exist even when the dock is closed.
  register('shell.overlay', { name: 'shell.overlay', id: 'session-manager.sessiondock' }, SessionDock, function () { return { controller: controller }; });
  register('shell.overlay', { name: 'shell.overlay', id: 'session-manager.dockfab' }, PinCurrentButton, function () { return { controller: controller }; });
  register('shell.overlay', { name: 'shell.overlay', id: 'session-manager.tabs' }, WorkspaceTabs, function () { return { controller: controller }; });
  // Ctrl+F: one floating search field over every session that is not archived.
  // Always mounted so the shortcut has somewhere to land; it renders nothing at
  // rest.
  register('shell.overlay', { name: 'shell.overlay', id: 'session-manager.palette' }, SessionPalette, function () { return { controller: controller }; });
  // The conversation tree as a shortcut-opened modal, alongside the Sidebar tab.
  register('shell.overlay', { name: 'shell.overlay', id: 'session-manager.treePopup' }, SessionTreePopup, function () { return { controller: controller }; });
  // One visible way into the split board from inside a conversation, next to the
  // session title's own utilities; the tab strip and the dock carry the rest.
  register('conversation.session.header.utilities', { name: 'conversation.session.header.utilities', id: 'session-manager.split', order: 30 }, SplitEntryButton, function () { return { controller: controller }; });
  // The relay editor: one dialog that writes a hand-off between two sessions.
  register('shell.overlay', { name: 'shell.overlay', id: 'session-manager.relay' }, RelayDialog, function () { return { controller: controller }; });
  // Recreate these registrations with the Sidebar services' own lifetime.
  const mountTreePanel = function (side) {
    const treeTabDefinition = function () {
      return {
        id: TREE_TAB_ID,
        kind: TREE_TAB_KIND,
        multiple: false,
        title: function () { return '会话树'; },
        guide: [{
          id: 'tree', order: 24,
          title: function () { return '会话树'; },
          description: function () { return '全部轮次、逐轮分叉和分支跳转'; },
          icon: TreeGuideIcon,
        }],
      };
    };
    side.effect(function () {
      const tabs = side.sidebarRightTabs;
      if (tabs === undefined || typeof tabs.register !== 'function') return;
      let own;
      let busy = false;
      let warned = false;
      const settle = function () {
        if (busy || own !== undefined) return;
        const registry = side.sidebarRightTabs;
        if (registry === undefined || typeof registry.register !== 'function') return;
        // A type an earlier incarnation still holds is the one in force, and its
        // own unload releases it: wait for that instead of colliding on the id or
        // the kind, which would throw and leave both the tab and its body gone.
        const inForce = typeof registry.get === 'function' ? registry.get(TREE_TAB_KIND) : undefined;
        if (inForce !== undefined && inForce.id === TREE_TAB_ID) return;
        busy = true;
        try {
          const dispose = registry.register(treeTabDefinition());
          own = typeof dispose === 'function' ? dispose : function () {};
        } catch (error) {
          if (!warned) {
            warned = true;
            console.warn('[dsh-session-manager] tree tab type deferred:', error);
          }
        } finally {
          busy = false;
        }
      };
      let stopListening = function () {};
      if (typeof tabs.subscribe === 'function') {
        try { stopListening = tabs.subscribe(settle) || function () {}; } catch (error) { stopListening = function () {}; }
      }
      settle();
      return function () {
        try { stopListening(); } catch (error) { /* nothing left to unsubscribe from */ }
        stopListening = function () {};
        const dispose = own;
        own = undefined;
        if (dispose === undefined) return;
        try { dispose(); } catch (error) { /* already released */ }
      };
    }, 'session-manager: tree tab');
    side.effect(function () {
      return side.slots.inject('sidebar.right.pane.tab', function () {
        return occupySeat(
          function () { return side.slots; },
          'sidebar.right.pane.tab',
          { name: 'sidebar.right.pane.tab', key: TREE_TAB_ID },
          TreePanel,
          function () { return { controller: controller }; },
        );
      });
    }, 'session-manager: tree panel');
  };
  ctx.inject(['sidebarRight', 'sidebarRightTabs'], mountTreePanel);
  const shortcuts = ctx.get ? ctx.get('shortcuts') : undefined;
  if (shortcuts && shortcuts.register !== undefined) {
    let allRegistered = true;
    /**
     * Register one command; if the host refuses it, retry with the desktop-only
     * declaration. A host validates every runtime it is handed — even the ones
     * it never runs — so an Alt-only browser binding throws for all of them and
     * the whole command would silently disappear.
     */
    const register = function (build, label) {
      try {
        disposers.push(shortcuts.register(build(true)));
        return true;
      } catch (error) {
        try {
          disposers.push(shortcuts.register(build(false)));
          // Registered for desktop only: the current Web runtime has no host
          // binding, so keep the in-page fallback armed.
          allRegistered = false;
          return true;
        } catch (retryError) {
          console.warn('[dsh-session-manager] ' + label + ' shortcut registration failed:', error, retryError);
          allRegistered = false;
          return false;
        }
      }
    };
    /** Defaults for a command whose desktop binding is Alt+code. */
    const altDefaults = function (code, desktopModifiers, webModifiers) {
      const defaults = {
        'desktop:windows': { code: code, modifiers: desktopModifiers },
        'desktop:macos': { code: code, modifiers: desktopModifiers },
        'desktop:linux': { code: code, modifiers: desktopModifiers },
      };
      if (webModifiers !== null) {
        defaults['web:windows'] = { code: code, modifiers: webModifiers };
        defaults['web:macos'] = { code: code, modifiers: webModifiers };
      }
      return defaults;
    };
    /** One shortcut spec, as the host wants it. */
    const asCommand = function (spec, withWeb) {
      const definition = SHORTCUT_DEFAULTS[spec.id] || {};
      const desktop = definition.desktop || { code: 'KeyF', modifiers: ['primary'] };
      const web = definition.web || null;
      return {
        id: spec.id,
        label: function () { return spec.label; },
        aliases: spec.aliases,
        defaults: altDefaults(desktop.code, desktop.modifiers, withWeb && web !== null ? web.modifiers : null),
        regions: spec.regions || definition.regions || ['page', 'editable'],
        modals: [],
        resolve: spec.resolve,
      };
    };
    register(function (withWeb) {
      return asCommand({
        id: 'sessionRadar.toggle',
        label: '切换会话雷达', aliases: ['open session radar', 'toggle session radar'],
        resolve: function () { return { status: 'handled', run: function () { controller.toggle(); } }; },
      }, withWeb);
    }, 'radar');

    for (const spec of [
      {
        id: 'sessionRadar.pinnedNext',
        label: '切换到下一个固定会话', aliases: ['next pinned session'],
        resolve: function () { return { status: 'handled', run: function () { return controller.cyclePinned(1); } }; },
      },
      {
        id: 'sessionRadar.pinnedPrev',
        label: '切换到上一个固定会话', aliases: ['previous pinned session'],
        resolve: function () { return { status: 'handled', run: function () { return controller.cyclePinned(-1); } }; },
      },
      {
        id: 'sessionRadar.pinCurrent',
        label: '固定或取消固定当前会话', aliases: ['pin current session', 'unpin current session'],
        resolve: function () { return { status: 'handled', run: function () { return controller.togglePinnedCurrent(); } }; },
      },
      {
        id: 'sessionRadar.tabMode',
        label: '切换置顶会话 / 活跃会话', aliases: ['toggle pinned and active sessions', 'switch session list'],
        resolve: function () { return { status: 'handled', run: function () { return controller.toggleTabMode(); } }; },
      },
      {
        id: 'sessionRadar.palette',
        label: '搜索并跳转到会话', aliases: ['quick open session', 'search sessions', 'jump to session'],
        resolve: function () { return { status: 'handled', run: function () { return controller.openPalette(); } }; },
      },
      {
        id: 'sessionRadar.treePopup',
        label: '打开或关闭会话树弹窗', aliases: ['open session tree', 'toggle session tree popup', 'conversation tree popup'],
        resolve: function () { return { status: 'handled', run: function () { return controller.toggleTreePopup(); } }; },
      },
    ]) {
      register(function (withWeb) { return asCommand(spec, withWeb); }, spec.id);
    }
    // Alt+1…3 jumps straight to the Nth split pane. The number is the pane's own
    // position on the board, so the gesture matches what the board shows.
    for (let slot = 1; slot <= SPLIT_MAX; slot += 1) {
      const index = slot - 1;
      register(function (withWeb) {
        return asCommand({
          id: 'sessionRadar.pane' + slot,
          label: '聚焦第 ' + slot + ' 个分屏窗格', aliases: ['focus split pane ' + slot],
          resolve: function () {
            const id = controller.splitIds()[index];
            if (id === undefined) return { status: 'ignored' };
            return { status: 'handled', run: function () { focusSplitPane(controller, id); } };
          },
        }, withWeb);
      }, 'pane ' + slot);
    }
    register(function (withWeb) {
      return asCommand({
        id: 'sessionRadar.split',
        label: '打开或收起分屏监控', aliases: ['toggle split monitor', 'split sessions'],
        resolve: function () { return { status: 'handled', run: function () { controller.toggleSplit(); } }; },
      }, withWeb);
    }, 'split');
    // Only claim host coverage when every command really registered: the in-page fallback
    // in Dock must stay armed while any of them is missing.
    controller.hasShortcut = allRegistered;
  } else {
    controller.hasShortcut = false;
  }
  if (shortcuts && typeof controller.watchShortcuts === 'function') controller.watchShortcuts(shortcuts);
  // The workspace column lives in the host, so its ordering is a host contribution
  // rather than a slot: wait for the menu service without blocking the rest.
  if (typeof ctx.inject === 'function') {
    ctx.inject(['contextMenus'], function (scope) { mountWorkspacePinMenu(scope, controller); });
  } else {
    mountWorkspacePinMenu(ctx, controller);
  }
  ctx.effect(function () {
    return function () {
      for (const dispose of disposers.splice(0)) {
        try { dispose(); } catch (error) { /* disposal is best-effort during reload */ }
      }
      controller.dispose();
    };
  }, 'session-manager: browser surfaces');
}
