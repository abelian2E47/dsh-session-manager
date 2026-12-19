/**
 * Workflow studio in Manager → Relay. The controller owns validation, durable
 * graphs and live counters. Keep edits local: neither typing nor previewing
 * should publish a snapshot, create a session or invoke a model.
 */
const wfEditors = new WeakMap();
const wfMode = new WeakMap();
const wfStates = { idle: '待启动', running: '运行中', paused: '已暂停', stopped: '已停止', done: '已完成', error: '出错' };
const wfKinds = { next: '默认', condition: '条件', loop: '循环' };
const wfIcons = ['plan', 'code', 'shield', 'agent', 'job'];
const wfCard = { width: 176, height: 102, dx: 246, dy: 188, margin: 32 };

function wfOpenOnArrival(controller, state) {
  return wfMode.get(controller) ?? (state.workflows || []).some(w => w.run?.status === 'running');
}
function wfRelayCount(state) {
  return (state.relays || []).length + (state.workflows || []).length;
}
function wfIcon(name, size = 14) { return h(Icon, { name, size }); }
function wfButton(label, icon, onClick, options = {}) {
  const { compact, symbol, tone = '', ...props } = options;
  return h('button', {
    type: 'button', title: label, 'aria-label': label, onClick,
    className: cx('dsr-wf-btn', compact && 'is-icon', tone), ...props,
  }, icon && wfIcon(icon), !compact && (symbol || label));
}
function wfOptions(values) {
  return values.map(([value, title, disabled]) => h('option', { value, key: value, disabled }, title));
}
function wfSelect(label, value, values, onChange, props = {}) {
  return h('select', { 'aria-label': label, value, onChange: e => onChange(e.target.value), ...props }, wfOptions(values));
}
function wfField(label, child) {
  return h('label', { className: 'dsr-wf-field' }, h('span', null, label), child);
}
function wfInput(label, value, maxLength, onChange, rows, placeholder) {
  return h(rows ? 'textarea' : 'input', {
    'aria-label': label, value: value || '', maxLength, rows, placeholder, autoComplete: 'off',
    onChange: e => onChange(e.target.value),
  });
}
function wfHint(text) { return h('p', { className: 'dsr-wf-hint' }, text); }
function wfSeq(index) { return String(index + 1).padStart(2, '0'); }
function wfSession(e) { return wsTitle(e, e.id) + ' · ' + wsWorkspace(e) + ' · ' + e.id; }

function WorkflowSwitch({ controller, state, studio, setStudio }) {
  const book = state.workflows || [];
  const running = book.filter(w => w.run?.status === 'running').length;
  return h('div', { className: 'dsr-wf-switch', role: 'group', 'aria-label': '接力方式' },
    [[false, 'relay', '单条接力'], [true, 'flow', '节点工作流']].map(([on, icon, title]) =>
      h('button', {
        key: title, type: 'button', 'aria-pressed': studio === on,
        onClick: () => { wfMode.set(controller, on); setStudio(on); },
      }, wfIcon(icon), title, on && running > 0 && h('span', { className: 'dsr-wf-live' }, running + ' 运行中'))));
}

function wfPosition(index) {
  const { margin, dx, dy } = wfCard;
  const row = Math.floor(index / 3), column = index % 3;
  return { x: margin + (row % 2 ? 2 - column : column) * dx, y: 64 + row * dy };
}
function wfNode(index, role, objective) {
  return {
    id: wfToken(), role, objective, sessionIds: [''], openPrompt: '', trigger: 'done', parallelism: 1,
    ...wfPosition(index),
  };
}
function wfEdge(from, to, kind) {
  return {
    id: wfToken(), from, to, kind, instruction: '',
    ...(kind === 'loop' && { rounds: 3 }),
    ...(kind === 'condition' && { match: { kind: 'contains', value: '', ignoreCase: true } }),
  };
}
function wfTemplate(kind = 'review') {
  const blank = kind === 'blank', parallel = kind === 'parallel';
  const nodes = blank ? [wfNode(0, '起点', '')] : [
    wfNode(0, '方案设计', '拆解任务，列出实现步骤、风险和可验证的验收标准。'),
    wfNode(1, parallel ? '并行审查' : '开发实现', parallel
      ? '按席位分工：第 1 席检查正确性，第 2 席检查性能。只分析，不修改文件。'
      : '依据方案或上轮反馈完成修改，运行相关测试，记录结果和待解决问题。'),
    wfNode(2, parallel ? '汇总建议' : '质量复核', parallel
      ? '合并审查意见，区分已确认问题与推测，按优先级列出改进计划。'
      : '依照验收标准逐项复核，给出可复现的失败用例与下一轮改进建议。'),
  ];
  if (parallel) { nodes[1].sessionIds.push(''); nodes[1].parallelism = 2; }
  const edges = nodes.slice(1).map((n, i) => wfEdge(nodes[i].id, n.id, 'next'));
  if (kind === 'review') edges.push(wfEdge(nodes[2].id, nodes[1].id, 'loop'));
  return { title: blank ? '新工作流' : parallel ? '并行审查与汇总' : '开发与复核', version: 1, entryId: nodes[0].id, nodes, edges };
}
function wfEditable({ id, title, entryId, nodes, edges }) {
  return {
    id, title, entryId, version: 1, edges,
    nodes: nodes.map((node, index) => ({ ...wfPosition(index), ...node })),
  };
}

/** Graph lines use the same model coordinates as the buttons. Keep a separate
 * hit path, so a thin stroke is still selectable. The inspector also exposes
 * every route as a button, independent of overlap, zoom or pointer precision. */
function wfCurve(edge, a, b, lane) {
  const { width: w, height: h } = wfCard;
  const ax = a.x + w / 2, bx = b.x + w / 2, ay = a.y + h / 2, by = b.y + h / 2;
  const backward = edge.kind === 'loop';
  if (Math.abs(by - ay) < h && (backward || Math.abs(bx - ax) > wfCard.dx * 1.4 || edge.kind === 'condition')) {
    const side = backward ? 1 : -1;
    const y = (backward ? Math.max(ay, by) : Math.min(ay, by)) + side * (h / 2 + 43 + lane * 25);
    const start = ay + side * h / 2, end = by + side * (h / 2 + 4);
    return {
      d: 'M' + ax + ' ' + start + ' C' + ax + ' ' + y + ' ' + ax + ' ' + y + ' ' + (ax + bx) / 2 + ' ' + y +
        ' S' + bx + ' ' + y + ' ' + bx + ' ' + end,
      x: (ax + bx) / 2, y,
    };
  }
  if (Math.abs(by - ay) >= h) {
    const sign = Math.sign(by - ay);
    const sx = ax + (backward ? -36 : 30), tx = bx + (backward ? -36 : 30);
    const sy = ay + sign * h / 2, ty = by - sign * (h / 2 + 4);
    const y = (sy + ty) / 2 + (edge.kind === 'condition' ? sign * 20 : 0);
    return { d: 'M' + sx + ' ' + sy + ' C' + sx + ' ' + y + ' ' + sx + ' ' + y + ' ' + (sx + tx) / 2 + ' ' + y +
      ' S' + tx + ' ' + y + ' ' + tx + ' ' + ty, x: (sx + tx) / 2, y };
  }
  const vertical = Math.abs(by - ay) > Math.abs(bx - ax);
  const sx = vertical ? ax : ax + Math.sign(bx - ax) * w / 2;
  const tx = vertical ? bx : bx - Math.sign(bx - ax) * (w / 2 + 4);
  const sy = vertical ? ay + Math.sign(by - ay) * h / 2 : ay;
  const ty = vertical ? by - Math.sign(by - ay) * (h / 2 + 4) : by;
  const x = (sx + tx) / 2, y = (sy + ty) / 2;
  return { d: 'M' + sx + ' ' + sy + ' C' + (vertical ? sx + ' ' + y + ' ' + tx + ' ' + y : x + ' ' + sy + ' ' + x + ' ' + ty) + ' ' + tx + ' ' + ty, x, y };
}

function WorkflowCanvas({ graph, selection, select, change, locked, run, sessions }) {
  const { nodes, edges, entryId } = graph;
  const { width, height, margin } = wfCard;
  const panel = useRef(null);
  const drag = useRef(null);
  const [moving, setMoving] = useState(null);
  const [zoom, setZoom] = useState(null);
  const [available, setAvailable] = useState(780);
  const marker = useRef(null);
  if (!marker.current) marker.current = 'dsr-arrow-' + wfToken();
  useEffect(() => {
    const el = panel.current;
    if (!el || typeof ResizeObserver !== 'function') return;
    const observer = new ResizeObserver(() => { if (el.clientWidth) setAvailable(el.clientWidth); });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const byId = new Map(nodes.map(node => [node.id, moving?.id === node.id ? moving : node]));
  const lanes = new Map();
  const paths = edges.map(edge => {
    const key = edge.from + ':' + edge.kind;
    const lane = lanes.get(key) || 0;
    lanes.set(key, lane + 1);
    return { edge, ...wfCurve(edge, byId.get(edge.from), byId.get(edge.to), lane) };
  });
  const list = [...byId.values()];
  const top = Math.min(0, ...paths.map(p => p.y - 18));
  const w = Math.max(...list.map(n => n.x)) + width + margin;
  const hgt = Math.max(...list.map(n => n.y + height), ...paths.map(p => p.y + 12)) + margin - top;
  const scale = drag.current?.scale || zoom || Math.max(.8, Math.min(1.15, (available - 4) / w));
  useEffect(() => {
    const view = panel.current;
    const target = selection.node && view?.querySelector('[data-wf-node="' + selection.node + '"]');
    if (!target || drag.current) return;
    const box = view.getBoundingClientRect(), card = target.getBoundingClientRect();
    const nearest = (start, end) => start < 8 ? start - 8 : end > -8 ? end + 8 : 0;
    view.scrollBy(nearest(card.left - box.left, card.right - box.right), nearest(card.top - box.top, card.bottom - box.bottom));
  }, [selection.node, nodes.length, scale]);
  function commit(node) {
    change({ nodes: nodes.map(n => n.id === node.id ? node : n) });
  }
  function step(node, dx, dy) {
    const coord = value => Math.min(50000, Math.max(16, Math.round(value / 4) * 4));
    return { ...node, x: coord(node.x + dx), y: coord(node.y + dy) };
  }
  function release(event, cancel = false) {
    const d = drag.current;
    if (!d || event.pointerId !== d.pointer) return;
    drag.current = null;
    setMoving(null);
    if (!cancel && !locked && d.next) commit(d.next);
  }
  function card(node, index) {
    const active = selection.node === node.id;
    const live = run?.nodeId === node.id && ['running', 'paused'].includes(run.status);
    const bound = node.sessionIds.filter(id => sessions.has(id)).length;
    const count = node.sessionIds.length;
    const first = sessions.get(node.sessionIds[0]);
    const label = node.role || '未命名节点';
    const summary = bound < count ? '待绑定 ' + (count - bound) + ' 个会话' :
      count === 1 ? wsTitle(first, first.id) : count + ' 席 · ' + (node.parallelism === 2 ? '两席并行' : '依次运行');
    return h('button', {
      key: node.id, type: 'button', 'data-wf-node': node.id,
      className: cx('dsr-wf-card', live && 'is-live', moving?.id === node.id && 'is-moving'),
      style: { left: node.x, top: node.y, width, height }, 'aria-pressed': active, 'data-index': index % 3, 'data-locked': locked,
      'aria-label': '节点 ' + (index + 1) + ' · ' + label + ' · ' + summary,
      title: label + ' · ' + summary + (locked ? '' : ' · 拖动或用方向键移动'),
      onClick: () => select({ node: node.id }),
      onPointerDown: e => {
        if (locked || e.button !== 0 || !e.isPrimary) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { pointer: e.pointerId, x: e.clientX, y: e.clientY, scale, node };
      },
      onPointerMove: e => {
        const d = drag.current;
        if (!d || e.pointerId !== d.pointer) return;
        const dx = e.clientX - d.x, dy = e.clientY - d.y;
        if (!d.next && Math.abs(dx) + Math.abs(dy) < 5) return;
        d.next = step(d.node, dx / d.scale, dy / d.scale);
        setMoving(d.next);
      },
      onPointerUp: e => release(e), onPointerCancel: e => release(e, true), onLostPointerCapture: e => release(e, true),
      onKeyDown: e => {
        if (e.key === 'Escape') { drag.current = null; setMoving(null); return; }
        const delta = { ArrowLeft: [-1,0], ArrowRight: [1,0], ArrowUp: [0,-1], ArrowDown: [0,1] }[e.key];
        if (!delta || locked || e.altKey || e.ctrlKey || e.metaKey) return;
        e.preventDefault();
        const amount = e.shiftKey ? 32 : 8;
        commit(step(node, delta[0] * amount, delta[1] * amount));
        select({ node: node.id });
      },
    },
    h('span', { className: 'dsr-wf-cardhead' },
      h('span', { className: 'dsr-wf-glyph' }, wfIcon(wfIcons[index % wfIcons.length], 15)),
      wfSeq(index), node.id === entryId && h('span', { className: 'dsr-wf-entry' }, '入口'),
      live && h('span', { className: 'dsr-wf-live' }, wfStates[run.status]),
      !locked && wfIcon('grip', 13)),
    h('strong', null, label),
    h('span', { className: cx('dsr-wf-summary', bound < count && 'is-empty') }, summary));
  }
  return h('div', { className: 'dsr-wf-area' },
    h('div', { className: 'dsr-wf-canvas', ref: panel, 'aria-label': '节点画布' },
      h('div', { className: 'dsr-wf-pad', style: { width: w * scale, height: hgt * scale } },
        h('div', { className: 'dsr-wf-plane', style: { width: w, height: hgt, transform: 'scale(' + scale + ')' } },
          h('div', { style: { position: 'absolute', top: -top, left: 0 } },
            h('svg', { width: w, height: hgt, className: 'dsr-wf-lines', 'aria-hidden': true },
              h('defs', null, ['next', 'condition', 'loop', 'selected'].map(kind =>
                h('marker', { key: kind, id: marker.current + kind, viewBox: '0 0 8 8', markerWidth: 6, markerHeight: 6, refX: 7, refY: 4, orient: 'auto' },
                  h('path', { d: 'M0 0 L8 4 L0 8 Z', fill: 'var(--wf-' + kind + ')' })))),
              paths.map(({ edge, d }) => {
                const kind = selection.edge === edge.id ? 'selected' : edge.kind;
                return h('g', { key: edge.id, onClick: () => select({ edge: edge.id }) },
                  h('path', { d, fill: 'none', stroke: 'transparent', strokeWidth: 18, className: 'dsr-wf-hit' }),
                  h('path', { d, fill: 'none', stroke: 'var(--wf-' + kind + ')', strokeWidth: kind === 'selected' ? 2.5 : 1.6,
                    strokeDasharray: edge.kind === 'next' ? undefined : '5 4', markerEnd: 'url(#' + marker.current + kind + ')', pointerEvents: 'none' }));
              })),
            paths.filter(p => p.edge.kind !== 'next').map(({ edge, x, y }) =>
              h('button', {
                key: edge.id, type: 'button', style: { left: x, top: y }, className: 'dsr-wf-path is-' + edge.kind,
                'aria-pressed': selection.edge === edge.id, onClick: () => select({ edge: edge.id }),
                title: edge.match?.value || wfKinds[edge.kind],
              }, edge.kind === 'loop' ? '↶ ' + edge.rounds + ' 轮' : '条件')),
            list.map(card))))),
    h('div', { className: 'dsr-wf-canvasbar' },
      !locked && h('span', { className: 'dsr-wf-canvas-hint' }, '拖动节点布局 · 点击连线编辑'),
      h('div', { className: 'dsr-wf-zoom' },
      wfButton('缩小画布', null, () => setZoom(Math.max(.5, scale - .1)), { symbol: '−', disabled: scale <= .5 }),
      wfButton('适应画布', null, () => { setZoom(null); panel.current?.scrollTo(0, 0); }, { symbol: Math.round(scale * 100) + '%' }),
      wfButton('放大画布', 'plus', () => setZoom(Math.min(1.5, scale + .1)), { disabled: scale >= 1.5, compact: true }))));
}

function WorkflowNode({ node, graph, update, change, sessions, select, addEdge, remove, locked, controller, run }) {
  const [query, setQuery] = useState('');
  const seats = node.sessionIds;
  const occupied = new Set(graph.nodes.flatMap(n => n.sessionIds));
  const max = Math.min(8, 32 - graph.nodes.reduce((s, n) => s + (n.id === node.id ? 0 : n.sessionIds.length), 0));
  const results = useMemo(() => {
    const pattern = query.trim().toLowerCase();
    const matches = [];
    for (const e of sessions.values()) {
      if (pattern && !wfSession(e).toLowerCase().includes(pattern)) continue;
      if (controller.workflowSessionError?.(e.id)) continue;
      matches.push(e);
      // Native option trees can be expensive across eight seats. A selected
      // value is always shown below, even when outside this first window.
      if (matches.length > 80) break;
    }
    return matches;
  }, [sessions, query, controller]);
  const outgoing = graph.edges.filter(e => e.from === node.id);
  return h('section', { className: 'dsr-wf-inspector', 'aria-label': '节点设置' },
    h('div', { className: 'dsr-wf-row' },
      h('strong', null, '节点 ' + wfSeq(graph.nodes.indexOf(node))),
      node.id === graph.entryId ? h('span', { className: 'dsr-wf-entry' }, '入口') :
        !locked && wfButton('设为入口', null, () => change({ entryId: node.id }), { tone: 'plain' }),
      !locked && wfButton('删除节点及其连线', 'trash', remove, { compact: true, tone: 'plain danger end', disabled: graph.nodes.length === 1 })),
    h('fieldset', { disabled: locked },
      wfField('角色', wfInput('角色', node.role, 60, role => update({ role }))),
      wfField('职责', wfInput('职责', node.objective, 4000, objective => update({ objective }), 3, '交付内容、限制和验收标准')),
      h('div', { className: 'dsr-wf-pair' },
        wfField('Agent 数量', wfSelect('Agent 数量', seats.length, Array.from({ length: max }, (_, i) => [i + 1, i + 1 + ' 席']), n =>
          update({ sessionIds: Array.from({ length: Number(n) }, (_, i) => seats[i] || ''), parallelism: Number(n) === 1 ? 1 : node.parallelism }))),
        wfField('执行方式', wfSelect('执行方式', node.parallelism || 1, [[1, '依次执行'], [2, '最多两席并行']], n => update({ parallelism: Number(n) }), { disabled: seats.length < 2 }))),
      h('div', { className: 'dsr-wf-stack' },
        h('span', { className: 'dsr-wf-key' }, '绑定会话'),
        !locked && sessions.size > 12 && wfInput('筛选会话', query, 240, setQuery, null, '按标题、工作区或 ID 筛选'),
        seats.map((sid, i) => {
          const current = sessions.get(sid);
          const choices = [['', '选择会话…']];
          if (sid && !current) choices.push([sid, '不可用 · ' + sid, true]);
          if (current && !results.slice(0, 80).includes(current)) choices.push([sid, wfSession(current)]);
          if (!locked) results.slice(0, 80).forEach(e => choices.push([e.id, wfSession(e), sid !== e.id && occupied.has(e.id)]));
          else if (current && choices.length === 1) choices.push([sid, wfSession(current)]);
          return h('label', { key: i, className: 'dsr-wf-seat' }, h('span', null, wfSeq(i)),
            wfSelect('席位 ' + (i + 1), sid, choices, next =>
              update({ sessionIds: seats.map((x, at) => i === at ? next : x) }),
            { title: current ? wfSession(current) : '选择现有会话' }));
        }),
        !locked && results.length > 80 && wfHint('仅列出前 80 个结果，可输入工作区或会话 ID 缩小范围。'),
        !locked && wfHint('每席使用一个已有会话，沿用该会话的模型，不会新建 Agent。')),
      wfField('交接时机', wfSelect('交接时机', node.trigger || 'done', [['done', '本轮结束后'], ['review', '结束并打开会话查看后']], trigger => update({ trigger }))),
      h('details', { className: 'dsr-wf-details' },
        h('summary', null, '首轮提示' + (node.openPrompt ? ' · 已设置' : '（可选）')),
        wfInput('首轮提示', node.openPrompt, 2000, openPrompt => update({ openPrompt }), 3, '每个席位仅首次执行时收到'))),
    locked && h('div', { className: 'dsr-wf-row' }, seats.map((sid, i) => {
      const review = run?.nodeId === node.id && run.reviewSeats?.includes(i + 1);
      return wfButton((review ? '查看并交接' : '打开') + ' · 席位 ' + (i + 1), 'external', () => controller.openSession(sid),
        { key: sid, disabled: !sessions.has(sid), title: '打开已完成的会话可能触发交接' });
    })),
    h('div', { className: 'dsr-wf-row' },
      h('strong', null, '交给谁'),
      !locked && wfButton('新增连线', 'plus', () => addEdge(node), { tone: 'plain end', disabled: graph.nodes.length === 1 || graph.edges.length >= 64 })),
    outgoing.length === 0 && wfHint('没有后续连线，到此结束。'),
    outgoing.map(edge => h('button', {
      key: edge.id, type: 'button', className: 'dsr-wf-out', onClick: () => select({ edge: edge.id }),
    }, h('span', { className: 'is-' + edge.kind }, edge.kind === 'loop' ? edge.rounds + ' 轮' : wfKinds[edge.kind]),
    h('span', null, graph.nodes.find(n => n.id === edge.to)?.role || '未命名'), wfIcon('chevron-right'))));
}

function WorkflowEdge({ edge, graph, change, update, remove, locked, run }) {
  const options = graph.nodes.map((n, i) => [n.id, wfSeq(i) + ' · ' + (n.role || '未命名')]);
  const siblings = graph.edges.filter(e => e.from === edge.from && e.kind === 'condition');
  const index = siblings.indexOf(edge);
  function reorder(delta) {
    const other = siblings[index + delta];
    change({ edges: graph.edges.map(e => e === edge ? other : e === other ? edge : e) });
  }
  return h('section', { className: 'dsr-wf-inspector', 'aria-label': '连线设置' },
    h('div', { className: 'dsr-wf-row' },
      h('strong', null, '连线 ' + wfSeq(graph.edges.indexOf(edge))),
      !locked && wfButton('删除连线', 'trash', remove, { compact: true, tone: 'plain danger end' })),
    h('fieldset', { disabled: locked },
      wfField('从', wfSelect('起点', edge.from, options, from => update({ from, to: from === edge.to ? edge.from : edge.to }))),
      wfField('交给', wfSelect('终点', edge.to, options.filter(([id]) => id !== edge.from), to => update({ to }))),
      wfField('连线类型', wfSelect('连线类型', edge.kind, [['next', '默认交接'], ['loop', '有限循环'], ['condition', '回复满足条件']], kind =>
        update({ kind, rounds: kind === 'loop' ? 3 : undefined, match: wfEdge(edge.from, edge.to, kind).match }))),
      edge.kind === 'loop' && h(Fragment, null,
        wfField('循环总轮数', wfSelect('循环总轮数', edge.rounds, Array.from({ length: 19 }, (_, i) => [i + 2, i + 2 + ' 轮']), count => update({ rounds: Number(count) }))),
        wfHint('含首轮，最多返回上游 ' + (edge.rounds - 1) + ' 次。用完后走默认线，没有默认线就结束。'),
        locked && wfHint('已返回 ' + (run?.loopCounts?.[edge.id] || 0) + ' 次。')),
      edge.kind === 'condition' && h(Fragment, null,
        wfField('末席的回复', wfSelect('匹配方式', edge.match.kind, [['contains', '包含'], ['equals', '等于']], kind => update({ match: { ...edge.match, kind } }))),
        wfInput('匹配内容', edge.match.value, 200, value => update({ match: { ...edge.match, value } }), null, '例如：验收通过'),
        h('label', { className: 'dsr-wf-row' },
          h('input', { type: 'checkbox', checked: edge.match.ignoreCase !== false, onChange: e => update({ match: { ...edge.match, ignoreCase: e.target.checked } }) }), '忽略大小写'),
        siblings.length > 1 && h('div', { className: 'dsr-wf-row' },
          '条件顺序 ' + (index + 1) + ' / ' + siblings.length,
          wfButton('提前', null, () => reorder(-1), { disabled: index === 0 }),
          wfButton('推后', null, () => reorder(1), { disabled: index === siblings.length - 1 }))),
      wfField('交接提示（可选）', wfInput('交接提示', edge.instruction, 2000, instruction => update({ instruction }), 3, '仅走这条线时附加的说明'))),
    wfHint('优先按顺序匹配条件，再走循环，最后走默认线。每个节点最多一条循环和一条默认线。'),
    wfHint('默认线和条件线不可成环。条件只看最后一个席位的回复，不是并行时最先完成的席位。'));
}

/** Sized list also acts as the keyboard-accessible alternative to the canvas. */
function WorkflowRoutes({ graph, selection, select, run }) {
  const { nodes, edges } = graph;
  const label = id => nodes.find(n => n.id === id)?.role || '未命名';
  return h('div', { className: 'dsr-wf-routes' },
    h('div', { className: 'dsr-wf-node-list' }, nodes.map((node, i) =>
      h('button', { key: node.id, type: 'button', 'aria-pressed': selection.node === node.id,
        onClick: () => select({ node: node.id }) }, wfSeq(i) + ' · ' + label(node.id)))),
    h('div', { className: 'dsr-wf-route-head' },
      h('strong', null, '交接路径'), h('span', null, edges.length + ' 条连线')),
    edges.length === 0 ? wfHint('新增节点，或从节点设置中添加连线。') : edges.map((edge, i) => {
      const count = run?.loopCounts?.[edge.id] || 0;
      const tag = edge.kind === 'loop' ? (count ? '已返回 ' + count + ' 次 · ' : '') + edge.rounds + ' 轮' :
        edge.kind === 'condition' ? (edge.match.kind === 'equals' ? '等于 ' : '包含 ') + (edge.match.value || '…') : '默认';
      return h('button', {
        key: edge.id, type: 'button', className: 'dsr-wf-route', 'data-wf-edge': edge.id,
        'aria-pressed': selection.edge === edge.id, onClick: () => select({ edge: edge.id }),
      }, h('span', { className: 'dsr-wf-index' }, wfSeq(i)),
      h('span', null, label(edge.from)), wfIcon('arrow-right'), h('span', null, label(edge.to)),
      h('span', { className: 'is-' + edge.kind, title: tag }, tag), wfIcon('chevron-right'));
    }));
}

function WorkflowPreview({ result, graph, sessions, select, close, start }) {
  const { errors, warnings, route, maxHops } = result;
  return h('section', { className: 'dsr-wf-preview', 'aria-label': '预演结果' },
    h('div', { className: 'dsr-wf-row' },
      wfIcon(result.ok ? 'check' : 'warning'),
      h('strong', { role: 'status' }, result.ok ? '校验通过' : '需要调整 · ' + errors.length + ' 项'),
      h('span', null, '预演不会投递消息'),
      wfButton('关闭预演', 'close', close, { compact: true, tone: 'plain end' })),
    errors.length > 0 && h('ul', { className: 'dsr-wf-errors', role: 'alert' }, errors.map((e, i) => h('li', { key: i }, e))),
    warnings.length > 0 && h('ul', { className: 'dsr-wf-warnings' }, warnings.map((e, i) => h('li', { key: i }, e))),
    route.length > 0 && h(Fragment, null,
      h('strong', null, '默认路径 · ' + route.length + ' 次投递' + (maxHops > 0 ? '，上限 ' + maxHops + ' 次' : '')),
      h('div', { className: 'dsr-wf-trace' }, route.map((hop, i) =>
        h('button', {
          type: 'button', key: i, onClick: () => select({ node: hop.nodeId }),
          title: sessions.has(hop.sessionId) ? wfSession(sessions.get(hop.sessionId)) : '未绑定',
        }, h('span', null, wfSeq(i)), hop.role + ' · 第 ' + hop.visit + ' 次 / 席 ' + hop.seat)))),
    result.ok && h('details', { className: 'dsr-wf-details', open: !!start },
      h('summary', null, '投递范围 · ' + result.seatCount + ' 个会话'),
      h('ul', null, graph.nodes.flatMap(n => n.sessionIds.map((id, index) =>
        h('li', { key: id }, n.role + ' / ' + (index + 1) + ' → ' + (sessions.has(id) ? wfSession(sessions.get(id)) : id)))))),
    result.ok && (start ? h('div', { className: 'dsr-wf-row' },
      h('p', null, '启动会实际调用以上会话，并将上游回复转交下游，可能跨工作区并产生模型用量。需保持此页面运行。'),
      wfButton('确认启动', 'play', start, { tone: 'primary end' })) :
      wfHint('保存不会启动。保存后请重新预览，核对会话再确认启动。')));
}

function WorkflowRun({ graph, run, select, controller, command, ask }) {
  const node = graph.nodes.find(n => n.id === run.nodeId);
  const active = run.status === 'running' || run.status === 'paused';
  const phases = { ready: '准备中', waiting: '等待回复', sending: '投递中', review: '等待查看' };
  return h('section', { className: 'dsr-wf-run', 'aria-label': '工作流进度' },
    h('div', { className: 'dsr-wf-row' },
      h('strong', { role: 'status' }, wfStates[run.status]),
      h('span', null, '已投递 ' + run.hops + ' 次'),
      node && wfButton(node.role + ' · 第 ' + run.visit + ' 次', null, () => select({ node: node.id }), { tone: 'plain' }),
      active && node && h('span', null,
        (phases[run.phase] || '') + ' · 已完成 ' + run.completedSeats + '/' + node.sessionIds.length + ' 席' +
        (run.activeSeats?.length ? ' · 当前席位 ' + run.activeSeats.join('、') : '')),
      run.status === 'running' && wfButton('暂停', null, () => command('pauseWorkflow'), { tone: 'end' }),
      run.status === 'paused' && wfButton('继续', 'play', () => command('resumeWorkflow'), { tone: 'primary end' }),
      active ? wfButton('停止交接', 'stop', () => command('stopWorkflow'), { tone: 'danger' }) :
        wfButton('重置并编辑', 'undo', () => ask('重置会清除本次计数和日志，不会撤回已投递的消息。', () => command('resetWorkflow')), { tone: 'end' })),
    active && wfHint('暂停或停止只影响后续投递，不会取消已发送的任务。'),
    run.error && h('p', { className: 'dsr-wf-errors', role: 'alert' }, run.error),
    active && node && run.reviewSeats?.length > 0 && h('div', { className: 'dsr-wf-row' },
      run.reviewSeats.map(seat => wfButton('打开席位 ' + seat + ' 并交接', 'external',
        () => controller.openSession(node.sessionIds[seat - 1]), { key: seat }))),
    run.journal?.length > 0 && h('details', { className: 'dsr-wf-details' },
      h('summary', null, '运行日志 · ' + run.journal[0].text),
      h('ol', null, run.journal.map((item, i) => h('li', { key: i },
        h('time', null, new Date(item.at).toLocaleTimeString()), ' · ', item.text)))));
}

function wfDocument(graph) {
  return { graph, dirty: false, selection: { node: graph.entryId }, past: [], future: [] };
}
function WorkflowStudio({ state, controller, switcher }) {
  const book = state.workflows || [];
  const [doc, setDoc] = useState(() => {
    const memory = wfEditors.get(controller);
    if (memory?.dirty || (memory && !memory.graph.id)) return memory;
    const last = book.find(w => w.id === memory?.graph.id) || book.find(w => w.run.status === 'running') || book[0];
    return wfDocument(last ? wfEditable(last) : wfTemplate());
  });
  const [preview, setPreview] = useState(false);
  const [confirm, setConfirm] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const { graph, dirty, selection, past, future } = doc;
  const { nodes, edges } = graph;
  const saved = graph.id && book.find(w => w.id === graph.id);
  const run = saved?.run;
  const locked = !!run && run.status !== 'idle';
  const node = nodes.find(n => n.id === selection.node);
  const edge = edges.find(e => e.id === selection.edge);
  const sessions = useMemo(() => new Map((state.entries || [])
    .filter(e => !e.archived && !e.blank && e.origin !== 'subagent')
    .map(e => [e.id, e])), [state.entries]);
  const plan = useMemo(() => compileWorkflow(graph), [graph]);
  const report = useMemo(() => preview ? controller.previewWorkflow(graph) : null, [preview, graph, controller, state]);
  const bound = nodes.reduce((sum, n) => sum + n.sessionIds.filter(id => sessions.has(id)).length, 0);
  const available = typeof controller.previewWorkflow === 'function';
  useEffect(() => { wfEditors.set(controller, doc); }, [controller, doc]);

  function clear() { setConfirm(null); setError(''); setNotice(''); setPreview(false); }
  function ask(text, action) { setConfirm({ text, action }); setError(''); setNotice(''); setPreview(false); }
  function switchTo(next) {
    const open = () => { clear(); setDoc(wfDocument(next)); };
    if (dirty) ask('切换会放弃尚未保存的更改。', open);
    else open();
  }
  function select(next) { setDoc(d => ({ ...d, selection: next })); }
  function change(patch, next = selection) {
    if (locked) return;
    clear();
    setDoc({ graph: { ...graph, ...patch }, dirty: true, selection: next,
      past: [...past.slice(-39), { graph, selection }], future: [] });
  }
  function undo(redo) {
    const list = redo ? future : past;
    if (locked || !list.length) return;
    clear();
    setDoc({ ...list.at(-1), dirty: true,
      past: redo ? [...past, { graph, selection }] : past.slice(0, -1),
      future: redo ? future.slice(0, -1) : [...future, { graph, selection }] });
  }
  function addNode() {
    const added = wfNode(nodes.length, '新角色 ' + (nodes.length + 1), '');
    // Reuse a hole after deletion instead of laying new cards on occupied cells.
    for (let i = 0; i < 100; i++) {
      const pos = wfPosition(i);
      if (!nodes.some(n => Math.abs(n.x - pos.x) < wfCard.width && Math.abs(n.y - pos.y) < wfCard.height)) {
        Object.assign(added, pos);
        break;
      }
    }
    const source = node || nodes.at(-1);
    const link = !edges.some(e => e.from === source.id && e.kind === 'next') && edges.length < 64;
    change({ nodes: [...nodes, added], edges: link ? [...edges, wfEdge(source.id, added.id, 'next')] : edges }, { node: added.id });
    if (!link) setNotice('已添加节点。请用「新增连线」将它接入工作流。');
  }
  function addEdge(source) {
    const from = source.id;
    const other = nodes[(nodes.indexOf(source) + 1) % nodes.length];
    const taken = kind => edges.some(e => e.from === from && e.kind === kind);
    const kind = !taken('next') && other !== nodes[0] ? 'next' : !taken('loop') && other === nodes[0] ? 'loop' : 'condition';
    const added = wfEdge(from, other.id, kind);
    change({ edges: [...edges, added] }, { edge: added.id });
  }
  function removeNode() {
    const remaining = nodes.filter(n => n !== node);
    const entryId = graph.entryId === node.id ? remaining[0].id : graph.entryId;
    change({ nodes: remaining, entryId, edges: edges.filter(e => e.from !== node.id && e.to !== node.id) }, { node: entryId });
  }
  function save() {
    clear();
    const check = controller.previewWorkflow(graph);
    if (!check.ok) { setPreview(true); return; }
    const result = controller.upsertWorkflow(graph);
    if (!result.ok) { setError(result.error); return; }
    const next = wfDocument({ ...check.graph, id: result.id });
    setDoc({ ...next, selection });
    setNotice('已保存到本机，尚未启动。');
  }
  function command(method) {
    clear();
    const result = controller[method](graph.id);
    if (!result.ok) { setError(result.error); return; }
    if (method === 'removeWorkflow') {
      const next = book.find(w => w.id !== graph.id);
      setDoc(wfDocument(next ? wfEditable(next) : wfTemplate()));
      setNotice('已删除工作流。');
    }
  }
  const shared = { graph, change, locked, run, sessions, controller, select, selection };
  return h('section', { className: 'dsr-wf', 'aria-label': '工作流编排' },
    h('div', { className: 'dsr-wf-bar' },
      switcher,
      h('div', { className: 'dsr-wf-library' },
        book.length > 0 && wfSelect('切换工作流', graph.id || '',
          [...(!saved ? [['', '当前草稿', true]] : []), ...book.map(w => [w.id, w.title + ' · ' + wfStates[w.run.status]])],
          id => switchTo(wfEditable(book.find(w => w.id === id)))),
        wfSelect('新建工作流', '', [['', '＋ 新建工作流', true], ['blank', '空白工作流'], ['review', '开发 → 复核循环'], ['parallel', '双席并行审查']],
          kind => switchTo(wfTemplate(kind))),
        wfButton('复制为新工作流', 'copy', () => switchTo({ ...graph, id: undefined, title: graph.title.slice(0, 75) + ' 副本' }), { compact: true }),
        saved && wfButton('删除工作流', 'trash', () => ask('删除「' + graph.title + '」及其运行记录？此操作不可撤销。', () => command('removeWorkflow')),
          { compact: true, tone: 'danger', disabled: ['running', 'paused'].includes(run.status) }))),
    h('div', { className: 'dsr-wf-editor' },
      h('div', { className: 'dsr-wf-titlebar' },
        h('input', {
          value: graph.title, maxLength: 80, 'aria-label': '工作流名称', placeholder: '工作流名称',
          readOnly: locked, onChange: e => change({ title: e.target.value }),
        }),
        !locked && h('span', null, dirty ? '未保存' : saved ? '已保存' : '草稿'),
        h('div', { className: 'dsr-wf-metrics' },
          h('span', null, nodes.length + ' 节点'),
          h('span', null, '会话 ' + bound + '/' + plan.seatCount),
          plan.maxHops > 0 && h('span', { className: plan.maxHops > WF_MAX_HOPS ? 'dsr-wf-errors' : '' }, '最多 ' + plan.maxHops + ' 次投递')),
        !locked && h('div', { className: 'dsr-wf-row end' },
          wfButton(saved && !dirty ? '预览与启动' : '预览校验', 'eye', () => { clear(); setPreview(true); },
            { tone: saved && !dirty ? 'primary' : '', disabled: !available }),
          wfButton('保存工作流', 'check', save, { tone: dirty || !saved ? 'primary' : '', disabled: !available || (!!saved && !dirty) }))),
      !available && h('p', { className: 'dsr-wf-errors', role: 'alert' }, '当前宿主未提供工作流控制器，无法保存和启动。'),
      error && h('p', { className: 'dsr-wf-errors', role: 'alert' }, error),
      notice && h('p', { className: 'dsr-wf-notice', role: 'status' }, notice),
      confirm && h('div', { className: 'dsr-wf-confirm', role: 'alert' },
        confirm.text, wfButton('取消', null, () => setConfirm(null)), wfButton('确认', 'check', confirm.action, { tone: 'danger' })),
      report && !locked && h(WorkflowPreview, { result: report, graph, sessions, select, close: () => setPreview(false),
        start: saved && !dirty ? () => command('startWorkflow') : null }),
      locked && h(WorkflowRun, { graph, run, select, controller, command, ask }),
      h('div', { className: 'dsr-wf-body' },
        h('div', { className: 'dsr-wf-main' },
          !locked && h('div', { className: 'dsr-wf-tools' },
            wfButton('添加节点', 'plus', addNode, { disabled: nodes.length >= 24 || plan.seatCount >= 32 }),
            wfButton('添加连线', 'branch', () => addEdge(node || nodes.find(n => n.id === edge.from)), { disabled: nodes.length < 2 || edges.length >= 64 }),
            wfButton('整理布局', 'columns', () => change({ nodes: nodes.map((n, i) => ({ ...n, ...wfPosition(i) })) }), { tone: 'plain end' }),
            wfButton('撤销', 'undo', () => undo(false), { compact: true, tone: 'plain', disabled: past.length === 0 }),
            wfButton('重做', 'redo', () => undo(true), { compact: true, tone: 'plain', disabled: future.length === 0 })),
          h(WorkflowCanvas, { ...shared, key: graph.id || graph.nodes[0].id }),
          h(WorkflowRoutes, shared)),
        node && h(WorkflowNode, {
          ...shared, key: node.id, node, addEdge, remove: removeNode,
          update: patch => change({ nodes: nodes.map(n => n === node ? { ...node, ...patch } : n) }),
        }),
        edge && h(WorkflowEdge, {
          ...shared, key: edge.id, edge,
          remove: () => change({ edges: edges.filter(e => e !== edge) }, { node: edge.from }),
          update: patch => change({ edges: edges.map(e => e === edge ? { ...edge, ...patch } : e) }),
        }))));
}
