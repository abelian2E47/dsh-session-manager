window.__ModuleLoader__.load({
  id: 'dsh-session-manager',
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' });
    const React = require('react');
    const { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } = React;
    const h = React.createElement;
    const Fragment = React.Fragment;
    // The left sidebar strip portals into the host workspace column; a host
    // without the react-dom seed simply keeps the strip unrendered.
    let ReactDOM = null;
    try { ReactDOM = require('react-dom'); } catch (error) { ReactDOM = null; }
    const createPortal = ReactDOM && typeof ReactDOM.createPortal === 'function' ? ReactDOM.createPortal : null;

    // ---- core -------------------------------------------------------------
/**
 * Pure telemetry and presentation helpers for dsh-session-manager.
 *
 * The module deliberately has no imports and no React: the browser entry is
 * produced by concatenating it into a single DSH client bundle, while the unit
 * tests import this file directly. Everything here is deterministic and
 * side-effect free except for the tiny JSON-storage helpers at the bottom.
 */

/** Tool names that mutate files and therefore produce a deliverable record. */
const MUTATING_TOOLS = new Set([
  'write',
  'edit',
  'apply_patch',
  'str_replace_editor',
]);

/** Chinese labels for the tools this UI is likely to see. */
const TOOL_LABELS = {
  run_code: '执行代码',
  bash: '运行命令',
  pwsh: '运行命令',
  terminal: '终端操作',
  read_file: '读取文件',
  write: '写入文件',
  edit: '编辑文件',
  apply_patch: '应用补丁',
  str_replace_editor: '编辑文件',
  web_search: '搜索网页',
  web_fetch: '读取网页',
  present: '交付文件',
  todo_write: '更新计划',
  job_list: '查看后台任务',
  job_output: '读取后台任务',
  job_kill: '停止后台任务',
  generate_image: '生成图片',
  generate_audio: '生成音频',
  generate_video: '生成视频',
  computer_use: '操作电脑',
  computer_use_reset: '重置电脑控制',
  ask_user: '询问用户',
  skill: '加载技能',
  task: '派发任务',
};

/** Short labels for status values. */
const STATUS_LABELS = {
  running: '运行中',
  tool: '调用工具',
  approval: '等待审批',
  question: '等待回答',
  done: '刚完成',
  idle: '空闲',
  migration: '待迁移',
};

/**
 * Safety window for a single tool call (or for a live session that stopped
 * emitting): a working session only looks stuck once it exceeds this, so long
 * builds and heavy edits do not raise a false alarm. Users pick their own
 * window in the settings; five minutes is the default.
 */
const STALL_AFTER_MS = 5 * 60 * 1000;
/** Bounds for the user-chosen safety window, in minutes. */
const STALL_MINUTES_MIN = 1;
const STALL_MINUTES_MAX = 120;
const STALL_MINUTES_DEFAULT = STALL_AFTER_MS / 60000;

/** Clamp a user-supplied safety window (milliseconds) into the supported range. */
function normalizeStallMs(value) {
  const ms = Number(value);
  const fallback = STALL_AFTER_MS;
  if (!Number.isFinite(ms) || ms <= 0) return fallback;
  return Math.min(STALL_MINUTES_MAX * 60000, Math.max(STALL_MINUTES_MIN * 60000, Math.round(ms)));
}

/** Clamp the settings value (minutes) into the supported range. */
function normalizeStallMinutes(value) {
  const minutes = Number(value);
  if (!Number.isFinite(minutes) || minutes <= 0) return STALL_MINUTES_DEFAULT;
  return Math.min(STALL_MINUTES_MAX, Math.max(STALL_MINUTES_MIN, Math.round(minutes * 10) / 10));
}

/** Status filter vocabulary shared by the filter bar and the core predicate. */
const STATUS_FILTERS = [
  { value: 'all', label: '全部状态' },
  { value: 'live', label: '运行中' },
  { value: 'waiting', label: '等你处理' },
  { value: 'stalled', label: '疑似卡住' },
  { value: 'finished', label: '已完成' },
  { value: 'idle', label: '空闲' },
];

/**
 * True when a live session has been working on one thing for longer than the
 * safety window: the clock runs from the start of the tool call that is still
 * running, or from the last event when nothing is executing. A derived entry
 * already carries the verdict, so its own flag wins.
 */
function isStalledEntry(entry, now = Date.now(), stallAfterMs = STALL_AFTER_MS) {
  if (!isRecord(entry)) return false;
  const window = normalizeStallMs(stallAfterMs);
  if (entry.stalled === true) return true;
  if (entry.stalled === false) return false;
  const status = entry.status;
  if (status !== 'running' && status !== 'tool' && status !== 'stalled') return false;
  const toolStart = Number(entry.currentTool && entry.currentTool.startedAt) || 0;
  const anchor = toolStart > 0
    ? toolStart
    : Math.max(Number(entry.lastEventAt) || 0, Number(entry.turnStartedAt) || 0);
  if (anchor <= 0) return false;
  return Math.max(0, Number(now) - anchor) >= window;
}

/** One icon category per tool family. */
function toolCategory(name) {
  const tool = String(name || '').toLowerCase();
  if (tool === 'run_code' || tool === 'bash' || tool === 'pwsh' || tool.includes('terminal')) return 'code';
  if (tool === 'present') return 'deliver';
  if (tool === 'todo_write') return 'plan';
  if (tool.startsWith('job_')) return 'job';
  if (tool.includes('search') || tool.includes('grep') || tool.includes('glob') || tool === 'web_fetch') return 'search';
  if (tool.startsWith('generate_') || tool.includes('image')) return 'image';
  if (tool.startsWith('computer_') || tool === 'computer_use') return 'computer';
  if (tool.includes('file') || MUTATING_TOOLS.has(tool)) return 'file';
  return 'tool';
}

/** Human label for a tool name. */
function toolLabel(name) {
  return TOOL_LABELS[name] || String(name || '工具');
}

/** Whether a value is a plain record. */
function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Parse JSON without throwing. */
function safeParseJson(value) {
  if (typeof value !== 'string' || value.trim() === '') return undefined;
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
}

/** Collapse whitespace and cap a string for a single-line UI slot. */
function truncate(value, max = 120) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (text.length <= max) return text;
  return text.slice(0, Math.max(0, max - 1)).trimEnd() + '…';
}

/** Basename accepting both Windows and POSIX separators. */
function basename(value) {
  const trimmed = String(value ?? '').replace(/[\\/]+$/, '');
  const at = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
  return at === -1 ? trimmed : trimmed.slice(at + 1);
}

/** Lowercase file extension without the dot, or an empty string. */
function fileExtension(name) {
  const base = basename(name);
  const at = base.lastIndexOf('.');
  return at <= 0 ? '' : base.slice(at + 1).toLowerCase();
}

/** Compact token count: 923, 12.4k, 3.08M, 1.2B. */
function formatTokens(value) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) return '0';
  if (number < 1000) return String(Math.round(number));
  if (number < 10000) return trimZeros((number / 1000).toFixed(1)) + 'k';
  if (number < 1000000) {
    const k = Math.round(number / 1000);
    // 999,500 … 999,999 round to a four-digit "1000k"; that is a million.
    return k >= 1000 ? '1M' : k + 'k';
  }
  if (number < 999500000) return number < 10000000 ? trimZeros((number / 1000000).toFixed(2)) + 'M' : Math.round(number / 1000000) + 'M';
  const billions = number / 1000000000;
  if (billions < 10) return trimZeros(billions.toFixed(2)) + 'B';
  if (billions < 100) return trimZeros(billions.toFixed(1)) + 'B';
  return Math.round(billions) + 'B';
}

function trimZeros(text) {
  return text.replace(/0+$/, '').replace(/\.$/, '');
}

/** Throughput label for a tokens-per-minute figure. */
function formatRate(value) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) return '—';
  return formatTokens(number) + '/min';
}

/** Exact token count with grouping separators. */
function formatTokensExact(value) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) return '0';
  return Math.round(number).toLocaleString('zh-CN');
}

/** Short elapsed duration. */
function formatDuration(ms) {
  const value = Number(ms);
  if (!Number.isFinite(value) || value < 0) return '—';
  if (value <= 0) return '0s';
  if (value < 1000) return Math.round(value) + 'ms';
  const seconds = Math.round(value / 1000);
  if (seconds < 60) return seconds + 's';
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  if (minutes < 60) return rest === 0 ? minutes + 'm' : minutes + 'm ' + rest + 's';
  const hours = Math.floor(minutes / 60);
  const minuteRest = minutes % 60;
  return minuteRest === 0 ? hours + 'h' : hours + 'h ' + minuteRest + 'm';
}

/** Relative timestamp in the product's language. */
function formatRelative(timestamp, now = Date.now()) {
  const value = Number(timestamp);
  if (!Number.isFinite(value) || value <= 0) return '—';
  const delta = Math.max(0, now - value);
  if (delta < 45000) return '刚刚';
  if (delta < 3600000) return Math.max(1, Math.round(delta / 60000)) + ' 分钟前';
  if (delta < 86400000) return Math.max(1, Math.round(delta / 3600000)) + ' 小时前';
  if (delta < 172800000) return '昨天';
  if (delta < 604800000) return Math.round(delta / 86400000) + ' 天前';
  return new Date(value).toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' });
}

/** Sum every billable bucket reported by tokenUsage. */
function tokenTotal(tokens) {
  if (!isRecord(tokens)) return 0;
  return (
    (Number(tokens.uncachedInputTokens) || 0) +
    (Number(tokens.cacheReadTokens) || 0) +
    (Number(tokens.cacheWriteTokens) || 0) +
    (Number(tokens.outputTokens) || 0)
  );
}

/** Prompt-side token count from one provider usage sample. */
function promptTokens(usage) {
  if (!isRecord(usage)) return 0;
  return (
    (Number(usage.inputTokens ?? usage.uncachedInputTokens) || 0) +
    (Number(usage.cacheReadTokens) || 0) +
    (Number(usage.cacheWriteTokens) || 0)
  );
}

/** Context utilization as a 0..1 ratio, or null when not measurable. */
function contextRatio(pressure) {
  if (!isRecord(pressure)) return null;
  const used = Number(pressure.pressureTokens ?? pressure.projectedTokens);
  const capacity = Number(pressure.contextWindow);
  if (!Number.isFinite(used) || used <= 0 || !Number.isFinite(capacity) || capacity <= 0) return null;
  return Math.min(1, used / capacity);
}

/** Normalize the todo projection/event payload. */
function normalizeTodos(value) {
  if (!Array.isArray(value)) return null;
  const out = [];
  for (const item of value) {
    if (!isRecord(item) || typeof item.content !== 'string') continue;
    const content = item.content.trim();
    if (content === '') continue;
    const status = item.status === 'completed' || item.status === 'in_progress' ? item.status : 'pending';
    out.push({ content, status });
  }
  return out;
}

/** Todo completion summary. */
function todoProgress(todos) {
  if (!Array.isArray(todos) || todos.length === 0) return null;
  const done = todos.filter(item => item.status === 'completed').length;
  return { done, total: todos.length, percent: Math.round((done / todos.length) * 100) };
}

/** Create the mutable per-session telemetry accumulator. */
function createTelemetry(row) {
  return {
    id: String(row?.id || ''),
    title: row?.title || row?.displayTitle || String(row?.id || ''),
    cwd: typeof row?.cwd === 'string' ? row.cwd : '',
    origin: row?.origin,
    parentId: row?.parentId,
    blank: row?.blank === true,
    updatedAt: Number(row?.updatedAt) || 0,
    running: row?.running === true,
    active: false,
    lastSeq: -1,
    lastEventAt: 0,
    eventsSeen: 0,
    turn: 0,
    step: 0,
    turnStartedAt: 0,
    stepStartedAt: 0,
    completedAt: 0,
    phase: 'idle',
    model: '',
    requestConfig: null,
    provider: '',
    preset: '',
    contextWindow: 0,
    lastUsage: null,
    eventTokens: null,
    reasoning: '',
    // A relay handoff forwards this whole reply as the next prompt, so it is
    // kept longer than the one-line preview it also serves.
    lastText: '',
    lastPrompt: '',
    pendingCalls: {},
    pendingInput: [],
    pendingSince: 0,
    queueLength: 0,
    actions: [],
    deliverables: [],
    turns: [],
    toolsTotal: 0,
    todos: null,
    tokens: null,
    pressure: null,
    stats: null,
    stream: 'idle',
    error: null,
  };
}

/** Apply a complete projection snapshot/update to one accumulator. */
function applyProjectionValues(telemetry, values) {
  if (!isRecord(values)) return;
  if (typeof values.title === 'string' && values.title.trim() !== '') telemetry.title = values.title.trim();
  if (isRecord(values.tokenUsage)) {
    const usage = values.tokenUsage;
    const totals = isRecord(usage.totals) ? usage.totals : usage;
    const hasBuckets = ['uncachedInputTokens', 'outputTokens', 'cacheReadTokens', 'cacheWriteTokens'].some(key => totals[key] !== undefined);
    if (hasBuckets) {
      telemetry.tokens = {
        uncachedInputTokens: Number(totals.uncachedInputTokens) || 0,
        outputTokens: Number(totals.outputTokens) || 0,
        cacheReadTokens: Number(totals.cacheReadTokens) || 0,
        cacheWriteTokens: Number(totals.cacheWriteTokens) || 0,
      };
    }
    const buckets = isRecord(usage.last) && isRecord(usage.last.buckets) ? usage.last.buckets : undefined;
    if (buckets !== undefined) {
      telemetry.lastUsage = {
        inputTokens: Number(buckets.uncachedInputTokens) || 0,
        outputTokens: Number(buckets.outputTokens) || 0,
        cacheReadTokens: Number(buckets.cacheReadTokens) || 0,
        cacheWriteTokens: Number(buckets.cacheWriteTokens) || 0,
      };
    }
  }
  if (isRecord(values.contextPressure)) {
    telemetry.pressure = {};
    for (const key of ['pressureTokens', 'projectedTokens', 'contextWindow']) {
      const number = Number(values.contextPressure[key]);
      if (Number.isFinite(number) && number > 0) telemetry.pressure[key] = number;
    }
    if (telemetry.pressure.contextWindow) telemetry.contextWindow = telemetry.pressure.contextWindow;
  }
  if (isRecord(values.sessionStats)) telemetry.stats = { ...values.sessionStats };
  if (values.todos === null || Array.isArray(values.todos)) telemetry.todos = normalizeTodos(values.todos);
  if (typeof values.agentPreset === 'string' && values.agentPreset !== '') telemetry.preset = values.agentPreset;
  const lastUsed = isRecord(values.modelSelection) && isRecord(values.modelSelection.lastUsed) ? values.modelSelection.lastUsed : undefined;
  if (lastUsed !== undefined) {
    if (typeof lastUsed.provider === 'string') telemetry.provider = lastUsed.provider;
    if (typeof lastUsed.model === 'string') telemetry.model = lastUsed.model;
  }
  const outline = isRecord(values.turnOutline) && Array.isArray(values.turnOutline.turns) ? values.turnOutline.turns : undefined;
  if (outline !== undefined && outline.length > 0) {
    const last = outline[outline.length - 1];
    if (telemetry.lastText === '' && typeof last.response === 'string') telemetry.lastText = truncate(last.response, LAST_TEXT_MAX);
    if (telemetry.lastPrompt === '' && typeof last.prompt === 'string') telemetry.lastPrompt = truncate(last.prompt, 260);
  }
}

/** Apply the passive state read/stream value. */
function applyState(telemetry, state) {
  if (!isRecord(state)) return;
  if (typeof state.running === 'boolean') telemetry.running = state.running;
  if (typeof state.active === 'boolean') telemetry.active = state.active;
  if (Array.isArray(state.pendingInput)) {
    telemetry.pendingInput = state.pendingInput.map(String);
    syncPendingSince(telemetry, telemetry.lastEventAt);
  }
  if (state.queue === null) telemetry.queueLength = 0;
  else if (Array.isArray(state.queue)) telemetry.queueLength = state.queue.length;
}

/** Upsert one action by call id while preserving display order. */
function upsertAction(actions, action) {
  const index = actions.findIndex(item => item.id === action.id);
  if (index === -1) return [...actions, action].slice(-16);
  const next = actions.slice();
  next[index] = action;
  return next;
}

/** Turn records kept per session; older turns fall off the head. */
const MAX_TURNS = 200;

/** How much of a round's own words are kept, so a whole round reads back verbatim. */
const MAX_TURN_PROMPT = 4000;
const MAX_TURN_TEXT = 6000;
const MAX_TURN_REASONING = 2500;
/** The reply preview is also what a relay handoff forwards, so it is not one line. */
const LAST_TEXT_MAX = 6000;

/** Tool calls kept per turn: enough to read one whole round of work. */
const MAX_TURN_CHAIN = 40;

/** Most recent turn record, or null when the log is empty. */
function currentTurn(telemetry) {
  return telemetry.turns.length > 0 ? telemetry.turns[telemetry.turns.length - 1] : null;
}

/** Append one turn record and keep the log bounded. */
function openTurn(telemetry, index, at) {
  const turn = {
    index: Number(index) || telemetry.turns.length + 1,
    startedAt: Number(at) || 0,
    endedAt: 0,
    steps: 0,
    tools: 0,
    errors: 0,
    tokens: 0,
    calls: 0,
    models: {},
    modelTokens: {},
    reasoningEfforts: [],
    model: '',
    prompt: '',
    text: '',
    reasoning: '',
    firstSeq: 0,
    lastSeq: 0,
    chain: [],
    changes: [],
  };
  telemetry.turns.push(turn);
  if (telemetry.fullHistory !== true && telemetry.turns.length > MAX_TURNS) telemetry.turns = telemetry.turns.slice(-MAX_TURNS);
  return turn;
}

/** Turn an event belongs to; the tail read can start mid-turn, so create one. */
function ensureTurn(telemetry, at) {
  return currentTurn(telemetry) || openTurn(telemetry, telemetry.turn || 1, at);
}

/** Build the human description of one tool call. */
function describeToolCall(name, argumentsText) {
  const tool = String(name || 'tool');
  const args = typeof argumentsText === 'string' ? safeParseJson(argumentsText) : argumentsText;
  const record = isRecord(args) ? args : {};
  const label = toolLabel(tool);
  let detail = '';
  let path = '';
  if (tool === 'run_code') {
    detail = typeof record.description === 'string' ? record.description : '';
    if (detail === '' && typeof record.code === 'string') {
      const first = record.code.split('\n').find(line => line.trim() !== '') || '';
      detail = truncate(first, 110);
    }
  } else if (tool === 'bash' || tool === 'pwsh' || tool === 'terminal') {
    detail = truncate(record.command || record.cmd || record.input || '', 110);
  } else if (tool === 'read' || tool === 'read_file' || tool === 'write' || tool === 'edit' || tool === 'str_replace_editor') {
    path = String(record.path || record.file_path || record.filePath || '');
    detail = path;
  } else if (tool === 'apply_patch') {
    const patch = String(record.patch || record.diff || record.input || '');
    const match = /\*\*\* (?:Update|Add|Delete) File:\s*([^\n]+)/.exec(patch);
    path = match?.[1]?.trim() || String(record.path || '');
    detail = path || truncate(patch, 110);
  } else if (tool === 'present') {
    const files = Array.isArray(record.files) ? record.files : [];
    path = files.map(file => String(file?.path || '')).filter(Boolean)[0] || '';
    detail = files.length > 0 ? files.map(file => basename(file?.path)).join('、') : '';
  } else if (tool.includes('search')) {
    detail = truncate(record.query || record.q || record.pattern || '', 110);
  } else if (tool === 'todo_write') {
    const todos = Array.isArray(record.todos) ? record.todos : [];
    detail = todos.length + ' 项计划';
  } else if (tool.startsWith('job_')) {
    detail = truncate(record.job_id || record.jobId || record.id || '', 80);
  } else if (tool === 'ask_user') {
    detail = truncate(record.question || record.prompt || '', 110);
  } else if (tool === 'computer_use') {
    detail = truncate(record.title || record.description || record.code || '', 110);
  } else {
    const values = Object.values(record);
    const firstText = values.find(value => typeof value === 'string' && value.trim() !== '');
    detail = truncate(firstText || '', 110);
  }
  return { label, detail, path };
}

/** Add or refresh a deliverable on the telemetry record. */
function upsertDeliverable(telemetry, item) {
  const path = String(item?.path || '').trim();
  if (path === '') return;
  const next = {
    path,
    name: basename(path),
    extension: fileExtension(path),
    description: truncate(item.description || '', 160),
    kind: item.kind === 'presented' ? 'presented' : 'changed',
    tool: String(item.tool || ''),
    at: Number(item.at) || Date.now(),
    turn: Number(item.turn) || telemetry.turn || 0,
  };
  const index = telemetry.deliverables.findIndex(entry => entry.path === path);
  if (index === -1) telemetry.deliverables = [...telemetry.deliverables, next].slice(-40);
  else {
    const existing = telemetry.deliverables[index];
    const updated = {
      ...existing,
      ...next,
      kind: existing.kind === 'presented' || next.kind === 'presented' ? 'presented' : 'changed',
      description: next.description || existing.description,
    };
    const copy = telemetry.deliverables.slice();
    copy[index] = updated;
    telemetry.deliverables = copy;
  }
}

/** Whether a successfully completed tool call produced a changed file. */
function mutationPath(action) {
  if (!action || !MUTATING_TOOLS.has(action.name)) return '';
  if (action.name === 'str_replace_editor' && /"command"\s*:\s*"view"/.test(action.argsText || '')) return '';
  return action.path || '';
}

/** Consume one durable Session wire event. Returns false for a stale duplicate. */
function reduceEvent(telemetry, input) {
  const event = isRecord(input) && input.type === 'event' && isRecord(input.event) ? input.event : input;
  if (!isRecord(event) || typeof event.type !== 'string') return false;
  const seq = Number(event.seq);
  if (Number.isFinite(seq)) {
    if (seq <= telemetry.lastSeq) return false;
    telemetry.lastSeq = seq;
  }
  const time = Number(event.time) || Date.now();
  telemetry.lastEventAt = Math.max(telemetry.lastEventAt, time);
  telemetry.eventsSeen += 1;
  const data = isRecord(event.data) ? event.data : {};
  switch (event.type) {
    case 'turn/start': {
      const turnIndex = Number(data.turn) || telemetry.turn + 1;
      const previous = currentTurn(telemetry);
      if (previous !== null && previous.index === turnIndex && previous.endedAt === 0) {
        previous.startedAt = Math.min(previous.startedAt || time, time);
      } else {
        if (previous !== null && previous.endedAt === 0) previous.endedAt = time;
        openTurn(telemetry, turnIndex, time);
      }
      telemetry.turn = turnIndex;
      telemetry.step = 0;
      telemetry.turnStartedAt = time;
      telemetry.stepStartedAt = time;
      telemetry.completedAt = 0;
      telemetry.pendingCalls = {};
      telemetry.actions = [];
      telemetry.phase = 'thinking';
      telemetry.reasoning = '';
      telemetry.lastText = '';
      break;
    }
    case 'step/start': {
      telemetry.step = Number(data.step) || telemetry.step + 1;
      ensureTurn(telemetry, time).steps += 1;
      telemetry.stepStartedAt = time;
      telemetry.pendingCalls = {};
      telemetry.phase = 'thinking';
      telemetry.reasoning = '';
      break;
    }
    case 'step/end': {
      if (Object.keys(telemetry.pendingCalls).length === 0) telemetry.phase = 'thinking';
      break;
    }
    case 'assistant/message': {
      const message = isRecord(data.message) ? data.message : {};
      const source = isRecord(message.source) ? message.source : {};
      if (typeof source.provider === 'string') telemetry.provider = source.provider;
      if (typeof source.model === 'string') telemetry.model = source.model;
      if (isRecord(data.usage)) {
        telemetry.lastUsage = data.usage;
        const usage = data.usage;
        if (telemetry.eventTokens === null) telemetry.eventTokens = { uncachedInputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
        telemetry.eventTokens.uncachedInputTokens += Number(usage.inputTokens ?? usage.uncachedInputTokens) || 0;
        telemetry.eventTokens.outputTokens += Number(usage.outputTokens) || 0;
        telemetry.eventTokens.cacheReadTokens += Number(usage.cacheReadTokens) || 0;
        telemetry.eventTokens.cacheWriteTokens += Number(usage.cacheWriteTokens) || 0;
      }
      let hasText = false;
      let fullText = '';
      let fullReasoning = '';
      if (Array.isArray(message.content)) {
        for (const block of message.content) {
          if (!isRecord(block)) continue;
          if (block.type === 'reasoning' && typeof block.text === 'string') fullReasoning += block.text;
          if (block.type === 'text' && typeof block.text === 'string' && block.text.trim() !== '') {
            fullText += (fullText === '' ? '' : '\n\n') + block.text;
            hasText = true;
          }
        }
      }
      // The live line only ever shows a preview, so it stays short; the turn keeps
      // the whole body so the panel can unfold the real reply later.
      if (fullReasoning !== '') telemetry.reasoning = truncate(fullReasoning, 220);
      if (hasText) telemetry.lastText = truncate(fullText, LAST_TEXT_MAX);
      if (Object.keys(telemetry.pendingCalls).length > 0) telemetry.phase = 'tool';
      else telemetry.phase = hasText ? 'responding' : 'thinking';
      const messageTurn = ensureTurn(telemetry, time);
      const modelName = typeof source.model === 'string' && source.model.trim() !== '' ? source.model.trim() : (telemetry.requestConfig?.model || '未标注模型');
      const request = telemetry.requestConfig;
      if (request && request.model === modelName && (!source.provider || request.provider === source.provider)) {
        const effort = typeof request.reasoningEffort === 'string' && request.reasoningEffort !== '' ? request.reasoningEffort : 'default';
        if (!messageTurn.reasoningEfforts.includes(effort)) messageTurn.reasoningEfforts.push(effort);
      }
      const messageTokens = isRecord(data.usage) ? promptTokens(data.usage) + (Number(data.usage.outputTokens) || 0) : 0;
      messageTurn.calls = (Number(messageTurn.calls) || 0) + 1;
      if (!isRecord(messageTurn.models)) messageTurn.models = {};
      messageTurn.models[modelName] = (Number(messageTurn.models[modelName]) || 0) + 1;
      if (!isRecord(messageTurn.modelTokens)) messageTurn.modelTokens = {};
      if (messageTokens > 0) messageTurn.modelTokens[modelName] = (Number(messageTurn.modelTokens[modelName]) || 0) + messageTokens;
      if (messageTurn.model === undefined || messageTurn.model === '') messageTurn.model = modelName;
      if (messageTokens > 0) messageTurn.tokens += messageTokens;
      if (hasText) messageTurn.text = telemetry.fullHistory === true ? fullText : truncate(fullText, MAX_TURN_TEXT);
      if (fullReasoning !== '') messageTurn.reasoning = telemetry.fullHistory === true ? fullReasoning : truncate(fullReasoning, MAX_TURN_REASONING);
      break;
    }
    case 'tool/call':
    case 'tool/ptc-dispatch-start': {
      const toolName = String(data.name || 'tool');
      const callId = String(data.callId || data.subCallId || ('call-' + String(seq)));
      const rawArguments = data.arguments || data.input || '';
      const description = describeToolCall(toolName, rawArguments);
      const action = {
        id: callId,
        name: toolName,
        label: description.label,
        detail: description.detail,
        path: description.path,
        status: 'running',
        startedAt: time,
        endedAt: 0,
        durationMs: 0,
        argsText: truncate(typeof rawArguments === 'string' ? rawArguments : JSON.stringify(rawArguments), 800),
        result: '',
        isError: false,
      };
      telemetry.pendingCalls[callId] = action;
      telemetry.actions = upsertAction(telemetry.actions, action);
      telemetry.toolsTotal += 1;
      const callTurn = ensureTurn(telemetry, time);
      callTurn.tools += 1;
      const summaries = toolChangeSummaries(toolName, rawArguments);
      for (const summary of summaries) pushTurnChange(callTurn, summary);
      if (callTurn.chain.length < MAX_TURN_CHAIN && !callTurn.chain.some(item => item.id === callId)) {
        callTurn.chain.push({
          id: callId,
          name: toolName,
          label: description.label,
          detail: description.detail,
          path: description.path || (summaries.length > 0 ? summaries[0].path : ''),
          category: toolCategory(toolName),
          status: 'running',
          durationMs: 0,
          at: time,
          changes: summaries.length,
        });
      }
      telemetry.phase = 'tool';
      break;
    }
    case 'tool/result': {
      const message = isRecord(data.message) ? data.message : {};
      const source = isRecord(message.source) ? message.source : {};
      const callId = String(data.callId || message.toolCallId || source.callId || '');
      const action = telemetry.pendingCalls[callId] || telemetry.actions.find(item => item.id === callId);
      const isError = message.isError === true || data.error !== undefined;
      if (action) {
        const next = {
          ...action,
          status: isError ? 'error' : 'done',
          endedAt: time,
          durationMs: Math.max(0, time - action.startedAt),
          result: truncate(Array.isArray(message.content) ? message.content.map(part => part?.text || '').join(' ') : '', 220),
          isError,
        };
        telemetry.actions = upsertAction(telemetry.actions, next);
        delete telemetry.pendingCalls[callId];
        if (!isError) {
          const path = mutationPath(next);
          if (path) upsertDeliverable(telemetry, { path, tool: next.name, at: time, kind: 'changed' });
        }
        const resultTurn = currentTurn(telemetry);
        if (resultTurn !== null) {
          const chainItem = resultTurn.chain.find(item => item.id === callId);
          if (chainItem !== undefined) {
            chainItem.status = isError ? 'error' : 'done';
            chainItem.durationMs = next.durationMs;
            if (next.path) chainItem.path = next.path;
          }
          if (isError) resultTurn.errors += 1;
        }
      }
      if (Object.keys(telemetry.pendingCalls).length === 0) telemetry.phase = 'thinking';
      break;
    }
    case 'tool/ptc-dispatch': {
      // run_code fans a step out into nested tool dispatches. They never get a
      // top-level tool/result, so this frame is their result: without it every
      // nested read/write stayed "running" and the tree could not pair a file
      // change with the content it replaced.
      const callId = String(data.subCallId || data.callId || '');
      const action = telemetry.pendingCalls[callId] || telemetry.actions.find(item => item.id === callId);
      const isError = data.isError === true;
      if (action !== undefined) {
        const next = {
          ...action,
          status: isError ? 'error' : 'done',
          endedAt: time,
          durationMs: Math.max(0, time - action.startedAt),
          result: truncate(Array.isArray(data.content) ? data.content.map(part => part?.text || '').join(' ') : '', 220),
          isError,
        };
        telemetry.actions = upsertAction(telemetry.actions, next);
        delete telemetry.pendingCalls[callId];
        if (!isError) {
          const path = mutationPath(next);
          if (path) upsertDeliverable(telemetry, { path, tool: next.name, at: time, kind: 'changed' });
        }
        const resultTurn = currentTurn(telemetry);
        if (resultTurn !== null) {
          const chainItem = resultTurn.chain.find(item => item.id === callId);
          if (chainItem !== undefined) {
            chainItem.status = isError ? 'error' : 'done';
            chainItem.durationMs = next.durationMs;
            if (next.path) chainItem.path = next.path;
          }
          if (isError) resultTurn.errors += 1;
        }
      }
      if (Object.keys(telemetry.pendingCalls).length === 0) telemetry.phase = 'thinking';
      break;
    }
    case 'deliverables/presented': {
      if (Array.isArray(data.files)) {
        for (const file of data.files) upsertDeliverable(telemetry, {
          path: file?.path,
          description: file?.description,
          tool: 'present',
          at: time,
          kind: 'presented',
          turn: data.turn,
        });
      }
      break;
    }
    case 'todo/write': {
      telemetry.todos = normalizeTodos(data.todos);
      break;
    }
    case 'request/context': {
      const window = Number(data.contextWindow);
      if (Number.isFinite(window) && window > 0) telemetry.contextWindow = window;
      break;
    }
    case 'request/header': {
      const header = isRecord(data.header) ? data.header : {};
      const config = isRecord(header.config) ? header.config : {};
      if (typeof config.provider === 'string') telemetry.provider = config.provider;
      if (typeof config.model === 'string') telemetry.model = config.model;
      telemetry.requestConfig = { ...config };
      const turn = currentTurn(telemetry);
      if (turn && turn.endedAt === 0) {
        if (typeof config.model === 'string' && !turn.model) turn.model = config.model;
        const effort = typeof config.reasoningEffort === 'string' && config.reasoningEffort !== '' ? config.reasoningEffort : 'default';
        if (!turn.reasoningEfforts.includes(effort)) turn.reasoningEfforts.push(effort);
      }
      break;
    }
    case 'model/selection': {
      if (typeof data.provider === 'string') telemetry.provider = data.provider;
      if (typeof data.model === 'string') telemetry.model = data.model;
      break;
    }
    case 'session/title': {
      if (typeof data.title === 'string' && data.title.trim() !== '') telemetry.title = data.title.trim();
      break;
    }
    case 'agent-preset/selected': {
      if (typeof data.preset === 'string') telemetry.preset = data.preset;
      break;
    }
    case 'approval/asked': {
      if (!telemetry.pendingInput.includes('approval')) telemetry.pendingInput = [...telemetry.pendingInput, 'approval'];
      break;
    }
    case 'approval/decided': {
      telemetry.pendingInput = telemetry.pendingInput.filter(item => item !== 'approval');
      break;
    }
    case 'question/asked': {
      if (!telemetry.pendingInput.includes('question')) telemetry.pendingInput = [...telemetry.pendingInput, 'question'];
      break;
    }
    case 'question/answered': {
      telemetry.pendingInput = telemetry.pendingInput.filter(item => item !== 'question');
      break;
    }
    case 'compaction/start': {
      telemetry.phase = 'compacting';
      break;
    }
    case 'compaction/end': {
      telemetry.phase = 'thinking';
      break;
    }
    case 'workspace/changes': {
      // The host summarizes the files a finished turn changed (git snapshot plus
      // whole-file captures), then announces only the turn number. Keep the
      // announcement's seq so the tree can ask the host for the real summary and
      // a line comparison without walking the repository itself.
      const changedTurnIndex = Number(data.turn) || 0;
      const changedTurn = telemetry.turns.find(item => Number(item.index) === changedTurnIndex);
      if (changedTurn !== undefined && changedTurn !== null) {
        changedTurn.workspaceSeq = Number(seq) || 0;
        changedTurn.workspaceAt = time;
      }
      break;
    }
    case 'turn/end': {
      const finishedTurn = currentTurn(telemetry);
      if (finishedTurn !== null && finishedTurn.endedAt === 0) finishedTurn.endedAt = time;
      telemetry.completedAt = time;
      telemetry.pendingCalls = {};
      telemetry.phase = 'done';
      telemetry.pendingInput = [];
      break;
    }
    case 'user/message': {
      if (data.source?.kind === 'user' && Array.isArray(data.content)) {
        const text = data.content.map(part => part?.text || '').join(' ').trim();
        if (text !== '') {
          telemetry.lastPrompt = truncate(text, 260);
          ensureTurn(telemetry, time).prompt = telemetry.fullHistory === true ? text : truncate(text, MAX_TURN_PROMPT);
        }
      }
      break;
    }
    default: break;
  }
  if (Number.isFinite(seq)) {
    const activeTurn = currentTurn(telemetry);
    if (activeTurn !== null) {
      if (!(Number(activeTurn.firstSeq) > 0)) activeTurn.firstSeq = seq;
      activeTurn.lastSeq = seq;
    }
  }
  syncPendingSince(telemetry, time);
  return true;
}

/**
 * Remember when the session started waiting for the user, so the UI can show
 * how long an approval or question has been sitting unanswered.
 */
function syncPendingSince(telemetry, time) {
  if (!isRecord(telemetry)) return;
  const pending = Array.isArray(telemetry.pendingInput) ? telemetry.pendingInput : [];
  if (pending.length === 0) {
    telemetry.pendingSince = 0;
    return;
  }
  if (!(Number(telemetry.pendingSince) > 0)) {
    telemetry.pendingSince = Number(time) || Number(telemetry.lastEventAt) || Date.now();
  }
  return;
}

/** Consume an ascending page of records. */
function reduceEvents(telemetry, records) {
  if (!Array.isArray(records)) return 0;
  let changed = 0;
  for (const record of records) if (reduceEvent(telemetry, record)) changed += 1;
  return changed;
}

/** Current status, combining roster, passive state, and telemetry. */
function deriveStatus(telemetry, row) {
  if (telemetry.pendingInput.includes('approval')) return 'approval';
  if (telemetry.pendingInput.includes('question')) return 'question';
  if (row?.formatStatus === 'migration-required') return 'migration';
  const isRunning = row === undefined || row === null ? telemetry.running === true : row.running === true;
  if (isRunning) {
    return Object.keys(telemetry.pendingCalls).length > 0 || telemetry.phase === 'tool' ? 'tool' : 'running';
  }
  if (telemetry.unread === true) return 'done';
  if (telemetry.completedAt > 0 && Date.now() - telemetry.completedAt < 10 * 60 * 1000) return 'done';
  return 'idle';
}

/** Human phase wording when no tool is active. */
function phaseLabel(telemetry) {
  switch (telemetry.phase) {
    case 'thinking': return '正在思考';
    case 'responding': return '正在生成回复';
    case 'tool': return '正在调用工具';
    case 'compacting': return '正在整理上下文';
    case 'done': return '本轮已完成';
    default: return '等待新指令';
  }
}

/** Latest pending tool call, if any. */
function activeTool(telemetry) {
  const calls = Object.values(telemetry.pendingCalls || {});
  if (calls.length === 0) return null;
  return calls.sort((a, b) => b.startedAt - a.startedAt)[0];
}

/**
 * Presentation rows for the session flow: one per turn, oldest first.
 * Every row carries the tool chain and the files that turn delivered.
 */
function buildTurnViews(telemetry, now = Date.now()) {
  const turns = Array.isArray(telemetry.turns) ? telemetry.turns : [];
  const deliverables = Array.isArray(telemetry.deliverables) ? telemetry.deliverables : [];
  // A snapshot build walks every session, and most of them changed nothing
  // since the last one. The view array is rebuilt only when the log or the
  // deliverable set moved; a live round still gets a fresh duration each time.
  const stamp = [telemetry.lastSeq, turns.length, deliverables.length].join(':');
  const cached = telemetry._turnViews;
  if (cached !== undefined && cached.stamp === stamp && cached.views.length === turns.length) {
    const views = cached.views;
    const last = views.length > 0 ? views[views.length - 1] : null;
    if (last === null || last.endedAt !== 0 || telemetry.running !== true) return views;
    const durationMs = Math.max(0, now - last.startedAt);
    if (durationMs === last.durationMs) return views;
    const copy = views.slice();
    copy[copy.length - 1] = { ...last, durationMs };
    return copy;
  }
  const views = turns.map(turn => {
    const open = turn.endedAt === 0;
    const live = open && telemetry.running === true;
    const durationMs = open ? (live ? Math.max(0, now - turn.startedAt) : 0) : Math.max(0, turn.endedAt - turn.startedAt);
    return {
      index: turn.index,
      startedAt: turn.startedAt,
      endedAt: turn.endedAt,
      durationMs,
      firstSeq: Number(turn.firstSeq) || 0,
      lastSeq: Number(turn.lastSeq) || 0,
      state: turn.errors > 0 ? 'error' : live ? 'running' : open ? 'open' : 'done',
      prompt: turn.prompt,
      text: turn.text,
      steps: turn.steps,
      tools: turn.tools,
      errors: turn.errors,
      tokens: turn.tokens,
      calls: Number(turn.calls) || 0,
      models: isRecord(turn.models) ? { ...turn.models } : {},
      modelTokens: isRecord(turn.modelTokens) ? { ...turn.modelTokens } : {},
      model: turn.model || '',
      reasoningEfforts: Array.isArray(turn.reasoningEfforts) ? turn.reasoningEfforts.slice() : [],
      reasoning: turn.reasoning || '',
      chain: turn.chain.slice(0, MAX_TURN_CHAIN),
      chainTotal: turn.chain.length,
      deliverables: deliverables.filter(item => Number(item.turn) === turn.index).slice(0, 24),
      changes: Array.isArray(turn.changes) ? turn.changes.slice(0, MAX_ROUND_CHANGES) : [],
      workspaceSeq: Number(turn.workspaceSeq) || 0,
      diff: summarizeChanges(turn.changes),
    };
  });
  Object.defineProperty(telemetry, '_turnViews', { value: { stamp, views }, writable: true, configurable: true, enumerable: false });
  return views;
}

/** Derive the full presentation record for one row. */
function deriveEntry(row, telemetry, options = {}) {
  const now = Number(options.now) || Date.now();
  const status = deriveStatus(telemetry, row);
  const pending = activeTool(telemetry);
  const progress = todoProgress(telemetry.todos);
  const currentTodo = Array.isArray(telemetry.todos)
    ? telemetry.todos.find(item => item.status === 'in_progress') || telemetry.todos.find(item => item.status === 'pending')
    : null;
  const lastAction = telemetry.actions.length > 0 ? telemetry.actions[telemetry.actions.length - 1] : null;
  const pressure = telemetry.pressure || null;
  const tokens = telemetry.tokens || telemetry.eventTokens || null;
  const prompt = pressure?.pressureTokens || promptTokens(telemetry.lastUsage) || promptTokens(telemetry.eventTokens) || 0;
  const capacity = Number(pressure?.contextWindow || telemetry.contextWindow) || 0;
  const ratio = contextRatio(pressure) ?? (capacity > 0 && prompt > 0 ? Math.min(1, prompt / capacity) : null);
  const startedAt = telemetry.stepStartedAt || telemetry.turnStartedAt || telemetry.updatedAt;
  const busy = status === 'running' || status === 'tool' || status === 'approval' || status === 'question';
  const turnAnchor = telemetry.turnStartedAt || startedAt;
  const turnTimeMs = busy
    ? Math.max(0, now - turnAnchor)
    : telemetry.completedAt > 0 && telemetry.turnStartedAt > 0
      ? Math.max(0, telemetry.completedAt - telemetry.turnStartedAt)
      : 0;
  const elapsedMs = busy
    ? Math.max(0, now - startedAt)
    : turnTimeMs;
  const workTimeMs = Math.max(0, Number(telemetry.stats?.llmMs) || 0) + Math.max(0, Number(telemetry.stats?.toolMs) || 0);
  const totalTimeMs = workTimeMs > 0 ? workTimeMs : turnTimeMs;
  const title = telemetry.title || row?.displayTitle || row?.id || '';
  const phaseText = telemetry.phase === 'idle' && (status === 'running' || status === 'tool') ? '正在启动' : phaseLabel(telemetry);
  const turns = buildTurnViews(telemetry, now);
  const lastTurn = turns.length > 0 ? turns[turns.length - 1] : null;
  const pendingSince = Number(telemetry.pendingSince) || 0;
  const waitingMs = pendingSince > 0 ? Math.max(0, now - pendingSince) : 0;
  // A running tool owns the clock: the window measures how long that one call
  // has been going, not how recently anything else touched the session.
  const toolAnchor = Number(pending?.startedAt) || 0;
  const activityAnchor = toolAnchor > 0 ? toolAnchor : Math.max(0, Number(telemetry.lastEventAt) || 0);
  const stalledMs = (status === 'running' || status === 'tool') && activityAnchor > 0 ? Math.max(0, now - activityAnchor) : 0;
  const stallAfterMs = normalizeStallMs(options.stallAfterMs);
  const tokensPerMinute = lastTurn !== null && lastTurn.durationMs > 0 && lastTurn.tokens > 0
    ? Math.round(lastTurn.tokens / (lastTurn.durationMs / 60000))
    : 0;
  return {
    id: String(row?.id || telemetry.id),
    title,
    cwd: telemetry.cwd || row?.cwd || '',
    workspace: options.workspace || '',
    origin: row?.origin || telemetry.origin,
    parentId: row?.parentId || telemetry.parentId,
    // DSH keeps ordinary forks out of parentId: the branch facts live in the
    // row's forkLineage projection, so the tree has to read them from there.
    forkSource: forkSourceOf(row) || telemetry.forkSource || '',
    blank: row?.blank === true,
    running: row === undefined || row === null ? telemetry.running === true : row.running === true,
    current: (row?.retainedBy?.mainView ?? 0) > 0,
    status,
    statusLabel: STATUS_LABELS[status] || status,
    phase: telemetry.phase,
    phaseLabel: phaseText,
    model: telemetry.model,
    provider: telemetry.provider,
    preset: telemetry.preset,
    turn: telemetry.turn,
    step: telemetry.step,
    currentTool: pending ? {
      name: pending.name,
      label: pending.label,
      detail: pending.detail,
      startedAt: pending.startedAt,
      elapsedMs: Math.max(0, now - pending.startedAt),
      category: toolCategory(pending.name),
    } : null,
    lastAction,
    actions: telemetry.actions.slice().reverse().slice(0, 10),
    turns,
    toolCount: telemetry.toolsTotal,
    todos: telemetry.todos,
    currentTodo,
    progress,
    tokens,
    tokenTotal: tokenTotal(tokens),
    usagePromptTokens: prompt,
    contextWindow: capacity,
    contextRatio: ratio,
    contextPercent: ratio === null ? null : Math.round(ratio * 100),
    stats: telemetry.stats,
    pendingInput: telemetry.pendingInput.slice(),
    pendingSince,
    waitingMs,
    stalledMs,
    stallAfterMs,
    stalled: stalledMs >= stallAfterMs,
    tokensPerMinute,
    queueLength: telemetry.queueLength,
    deliverables: telemetry.deliverables.slice().sort((a, b) => b.at - a.at),
    deliverableCount: telemetry.deliverables.length,
    deliveryState: telemetry.deliverables.some(item => item.kind === 'presented') ? 'delivered' : telemetry.deliverables.length > 0 ? 'changed' : 'none',
    // Cards and rows only ever show the first line, so the snapshot carries a
    // preview: the full reply stays on the telemetry record for relay handoff.
    lastText: telemetry.lastText.length > 400 ? telemetry.lastText.slice(0, 400) : telemetry.lastText,
    lastPrompt: telemetry.lastPrompt,
    reasoning: telemetry.reasoning,
    elapsedMs,
    turnTimeMs,
    totalTimeMs,
    lastEventAt: telemetry.lastEventAt,
    lastEventAgo: telemetry.lastEventAt > 0 ? Math.max(0, now - telemetry.lastEventAt) : null,
    updatedAt: Number(row?.updatedAt) || telemetry.updatedAt || 0,
    unread: telemetry.unread === true,
    stream: telemetry.stream,
    error: telemetry.error,
    presetLabel: telemetry.preset || '默认预设',
    formatStatus: row?.formatStatus,
  };
}

/** Sort entries for the live rail, the recent board and the usage ranking. */
function sortEntries(entries, mode = 'live') {
  const rank = { tool: 0, running: 0, approval: 1, question: 1, done: 2, migration: 2, idle: 3 };
  return entries.slice().sort((a, b) => {
    if (mode === 'recent') {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return b.updatedAt - a.updatedAt;
    }
    if (mode === 'longest') {
      const delta = (Number(b.turnTimeMs) || 0) - (Number(a.turnTimeMs) || 0);
      return delta !== 0 ? delta : (Number(b.totalTimeMs) || 0) - (Number(a.totalTimeMs) || 0) || b.updatedAt - a.updatedAt;
    }
    if (mode === 'tokens') {
      const delta = (Number(b.tokenTotal) || 0) - (Number(a.tokenTotal) || 0);
      return delta !== 0 ? delta : b.updatedAt - a.updatedAt;
    }
    const ar = rank[a.status] ?? 9;
    const br = rank[b.status] ?? 9;
    if (ar !== br) return ar - br;
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return b.updatedAt - a.updatedAt;
  });
}

/** Local YYYY-MM-DD key for a timestamp; activity rolls up by the user's calendar. */
function localDayKey(value) {
  const date = new Date(Number(value) || Date.now());
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return date.getFullYear() + '-' + month + '-' + day;
}

/** Local two-digit hour key (00–23) for intraday activity buckets. */
function localHourKey(value) {
  const date = new Date(Number(value) || Date.now());
  return String(date.getHours()).padStart(2, '0');
}

function dayKeyTime(key) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(key || ''));
  if (match === null) return 0;
  const time = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])).getTime();
  return Number.isFinite(time) ? time : 0;
}

function startOfLocalDay(value) {
  const date = new Date(Number(value) || Date.now());
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

function addLocalDays(value, count) {
  const date = new Date(value);
  date.setDate(date.getDate() + count);
  return date.getTime();
}

function startOfLocalWeek(value) {
  const start = new Date(startOfLocalDay(value));
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
  return start.getTime();
}

function startOfLocalMonth(value) {
  const date = new Date(Number(value) || Date.now());
  date.setDate(1);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

function shortDayLabel(time) {
  const date = new Date(time);
  return (date.getMonth() + 1) + '/' + date.getDate();
}

/**
 * Normalise any list of intervals into sorted, non-overlapping spans. Two
 * sessions running 13:00–15:00 and 14:00–16:00 therefore cover three hours of
 * wall-clock time, not four: overlap is counted once.
 */
function mergeSpans(list, start = 0, end = Infinity) {
  const merged = [];
  if (!Array.isArray(list) || list.length === 0) return merged;
  const lower = Math.max(0, Number(start) || 0);
  const upper = Number(end) > lower ? Number(end) : Infinity;
  const spans = [];
  for (const raw of list) {
    const from = Array.isArray(raw) ? Number(raw[0]) : Number(raw && raw.start);
    const to = Array.isArray(raw) ? Number(raw[1]) : Number(raw && raw.end);
    if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) continue;
    const begin = Math.max(from, lower);
    const finish = Math.min(to, upper);
    if (finish > begin) spans.push([begin, finish]);
  }
  spans.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  for (const span of spans) {
    const last = merged[merged.length - 1];
    if (last !== undefined && span[0] <= last[1]) {
      if (span[1] > last[1]) last[1] = span[1];
    } else {
      merged.push([span[0], span[1]]);
    }
  }
  return merged;
}

/** Wall-clock coverage of already merged spans. */
function spanTotalMs(spans) {
  if (!Array.isArray(spans)) return 0;
  return spans.reduce((total, span) => total + Math.max(0, (Number(span && span[1]) || 0) - (Number(span && span[0]) || 0)), 0);
}

/**
 * Hour records keep their own counters but borrow the day's spans so an hourly
 * window still knows which session was running when. Clipping happens later,
 * when the spans are merged into the hour bucket.
 */
function withDaySpans(record, dayRaw) {
  if (!isRecord(record)) return {};
  if (!isRecord(dayRaw) || !Array.isArray(dayRaw.spans) || dayRaw.spans.length === 0) return record;
  const source = isRecord(record.sessions) ? record.sessions : null;
  if (source === null) return { ...record, spans: dayRaw.spans };
  const daySessions = isRecord(dayRaw.sessions) ? dayRaw.sessions : {};
  const sessions = {};
  for (const [id, session] of Object.entries(source)) {
    const own = isRecord(daySessions[id]) && Array.isArray(daySessions[id].spans) ? daySessions[id].spans : null;
    sessions[id] = own === null ? session : { ...session, spans: own };
  }
  return { ...record, sessions, spans: dayRaw.spans };
}

function emptyActivityBucket(key, label, start, end) {
  return {
    key,
    label,
    start,
    end,
    tokens: 0,
    durationMs: 0,
    busyMs: 0,
    turns: 0,
    calls: 0,
    models: {},
    modelTokens: {},
    sessions: {},
    sessionCount: 0,
    spans: [],
  };
}

function mergeModelCounts(target, source) {
  if (!isRecord(source)) return 0;
  let added = 0;
  for (const [rawName, rawCount] of Object.entries(source)) {
    const name = String(rawName || '').trim() || '未标注模型';
    const count = Math.max(0, Number(rawCount) || 0);
    if (count <= 0) continue;
    target[name] = (Number(target[name]) || 0) + count;
    added += count;
  }
  return added;
}

function sumModelCounts(models) {
  if (!isRecord(models)) return 0;
  return Object.values(models).reduce((sum, value) => sum + Math.max(0, Number(value) || 0), 0);
}

/** Model token maps use the same additive merge as call maps. */
function mergeModelTokens(target, source) {
  return mergeModelCounts(target, source);
}

function sumModelTokens(models) {
  return sumModelCounts(models);
}

function emptySessionEntry() {
  return { title: '', tokens: 0, durationMs: 0, busyMs: 0, turns: 0, calls: 0, models: {}, modelTokens: {}, spans: [] };
}

/**
 * Fold one ledger record into a bucket. A scope (set of session ids) narrows
 * every counter to the picked sessions, so the page can answer "only these
 * sessions / this workspace" without a second aggregation path.
 */
function absorbActivityRecord(bucket, raw, scope = null) {
  if (!isRecord(raw)) return;
  const scoped = scope instanceof Set;
  const records = isRecord(raw.sessions) ? raw.sessions : {};
  if (!scoped) {
    bucket.tokens += Math.max(0, Number(raw.tokens) || 0);
    bucket.durationMs += Math.max(0, Number(raw.durationMs) || 0);
    // Spans are merged, never summed: the bucket reports wall-clock coverage.
    if (Array.isArray(raw.spans) && raw.spans.length > 0) {
      bucket.spans = mergeSpans(bucket.spans.concat(raw.spans), bucket.start, bucket.end);
    }
    bucket.turns += Math.max(0, Number(raw.turns) || 0);
    bucket.calls += Math.max(0, Number(raw.calls) || 0);
    mergeModelCounts(bucket.models, raw.models);
    mergeModelTokens(bucket.modelTokens, raw.modelTokens);
  }
  for (const [id, session] of Object.entries(records)) {
    if (!isRecord(session)) continue;
    if (scoped && !scope.has(id)) continue;
    const item = bucket.sessions[id] || emptySessionEntry();
    item.title = item.title || String(session.title || id);
    const tokens = Math.max(0, Number(session.tokens) || 0);
    const durationMs = Math.max(0, Number(session.durationMs) || 0);
    const turns = Math.max(0, Number(session.turns) || 0);
    const calls = Math.max(0, Number(session.calls) || 0);
    const spans = Array.isArray(session.spans) ? session.spans : [];
    item.tokens += tokens;
    item.durationMs += durationMs;
    if (spans.length > 0) {
      item.spans = mergeSpans(item.spans.concat(spans), bucket.start, bucket.end);
    }
    item.turns += turns;
    item.calls += calls;
    mergeModelCounts(item.models, session.models);
    mergeModelTokens(item.modelTokens, session.modelTokens);
    item.calls = Math.max(item.calls, sumModelCounts(item.models));
    bucket.sessions[id] = item;
    if (scoped) {
      // The record header mixes every session, so scoped totals come from the
      // session rows themselves.
      bucket.tokens += tokens;
      bucket.durationMs += durationMs;
      bucket.turns += turns;
      bucket.calls += calls;
      if (spans.length > 0) bucket.spans = mergeSpans(bucket.spans.concat(spans), bucket.start, bucket.end);
      mergeModelCounts(bucket.models, session.models);
      mergeModelTokens(bucket.modelTokens, session.modelTokens);
    }
  }
  if (Object.keys(bucket.models).length === 0) {
    for (const session of Object.values(bucket.sessions)) mergeModelCounts(bucket.models, session.models);
  }
  if (Object.keys(bucket.modelTokens).length === 0) {
    for (const session of Object.values(bucket.sessions)) mergeModelTokens(bucket.modelTokens, session.modelTokens);
  }
  bucket.calls = Math.max(bucket.calls, sumModelCounts(bucket.models));
  bucket.sessionCount = Object.keys(bucket.sessions).length;
}

/** Index of the bucket holding a timestamp, or -1 when it falls outside. */
function bucketIndexAt(buckets, time) {
  let low = 0;
  let high = buckets.length - 1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    const bucket = buckets[mid];
    if (time < bucket.start) high = mid - 1;
    else if (time >= bucket.end) low = mid + 1;
    else return mid;
  }
  return -1;
}

function activityDeltaFor(map, index) {
  let entry = map.get(index);
  if (entry === undefined) {
    entry = { tokens: 0, sessions: new Map(), models: {}, modelTokens: {} };
    map.set(index, entry);
  }
  return entry;
}

function activitySessionDeltaFor(entry, id) {
  let session = entry.sessions.get(id);
  if (session === undefined) {
    session = { title: '', tokens: 0, models: {}, modelTokens: {} };
    entry.sessions.set(id, session);
  }
  return session;
}

/**
 * Turns are credited to the bucket their start fell in, which is wrong for a
 * turn that ran across midnight or past the edge of the picked window: the
 * whole spend shows up on one side. Here each turn's tokens are spread over
 * the buckets its wall-clock span covers, and the part that happened outside
 * the window is dropped, so the page reports "what was spent inside the range"
 * rather than "what the session spent in total".
 *
 * Returns true when at least one turn needed correction.
 */
function spreadTurnTokens(buckets, turns, scope = null) {
  if (buckets.length === 0 || !isRecord(turns)) return false;
  const delta = new Map();
  let touched = false;
  for (const state of Object.values(turns)) {
    if (!isRecord(state)) continue;
    const id = String(state.sessionId || '');
    if (id === '') continue;
    if (scope instanceof Set && !scope.has(id)) continue;
    const total = Math.max(0, Number(state.tokens) || 0);
    const modelTokens = isRecord(state.modelTokens) ? state.modelTokens : {};
    const modelTotal = sumModelTokens(modelTokens);
    if (total <= 0 && modelTotal <= 0) continue;
    const start = Math.max(0, Number(state.startedAt) || 0);
    if (start <= 0) continue;
    const length = Math.max(0, Number(state.durationMs) || 0);
    if (length <= 0) continue;
    const end = start + length;
    if (end <= buckets[0].start || start >= buckets[buckets.length - 1].end) continue;
    const startIndex = bucketIndexAt(buckets, start);
    // A turn that starts and ends inside one bucket is already where it belongs.
    if (startIndex >= 0 && end <= buckets[startIndex].end) continue;
    touched = true;
    const title = String(state.title || id);
    // Add the in-window portion to every bucket the turn covers.
    for (let index = Math.max(0, startIndex); index < buckets.length && buckets[index].start < end; index += 1) {
      const bucket = buckets[index];
      const overlap = Math.min(end, bucket.end) - Math.max(start, bucket.start);
      if (overlap <= 0) continue;
      const share = Math.min(1, overlap / length);
      const entry = activityDeltaFor(delta, index);
      entry.tokens += total * share;
      const session = activitySessionDeltaFor(entry, id);
      session.title = session.title || title;
      session.tokens += total * share;
      for (const [name, value] of Object.entries(modelTokens)) {
        const amount = Math.max(0, Number(value) || 0) * share;
        if (amount <= 0) continue;
        entry.modelTokens[name] = (entry.modelTokens[name] || 0) + amount;
        session.modelTokens[name] = (session.modelTokens[name] || 0) + amount;
      }
    }
    // Take back what the start bucket was credited with.
    if (startIndex < 0) continue;
    const origin = activityDeltaFor(delta, startIndex);
    origin.tokens -= total;
    const originSession = activitySessionDeltaFor(origin, id);
    originSession.title = originSession.title || title;
    originSession.tokens -= total;
    for (const [name, value] of Object.entries(modelTokens)) {
      const amount = Math.max(0, Number(value) || 0);
      if (amount <= 0) continue;
      origin.modelTokens[name] = (origin.modelTokens[name] || 0) - amount;
    }
  }
  if (!touched) return false;
  for (const [index, entry] of delta) {
    const bucket = buckets[index];
    if (bucket === undefined) continue;
    bucket.tokens = Math.max(0, Math.round(bucket.tokens + entry.tokens));
    for (const [id, session] of entry.sessions) {
      const item = bucket.sessions[id] || (bucket.sessions[id] = { ...emptySessionEntry(), title: session.title || id });
      if (!item.title) item.title = session.title || id;
      item.tokens = Math.max(0, Math.round(item.tokens + session.tokens));
      for (const [name, value] of Object.entries(session.modelTokens)) {
        item.modelTokens[name] = Math.max(0, Math.round((Number(item.modelTokens[name]) || 0) + value));
      }
    }
    for (const [name, value] of Object.entries(entry.modelTokens)) {
      bucket.modelTokens[name] = Math.max(0, Math.round((Number(bucket.modelTokens[name]) || 0) + value));
    }
    bucket.sessionCount = Object.keys(bucket.sessions).length;
  }
  return true;
}

/**
 * Shared tail of every activity aggregation: bucket totals, the per-session
 * roll-up and the per-model call/token mix. `todayRaw` only matters for the
 * hourly "today" shape, whose day record may predate the hourly breakdown.
 */
function assembleActivityView(shape, buckets, todayRaw) {
  const sessionTotals = new Map();
  for (const bucket of buckets) {
    bucket.sessionCount = Object.keys(bucket.sessions).length;
    bucket.spans = mergeSpans(bucket.spans, bucket.start, bucket.end);
    bucket.busyMs = spanTotalMs(bucket.spans);
    for (const [id, session] of Object.entries(bucket.sessions)) {
      const total = sessionTotals.get(id) || { id, title: session.title || id, tokens: 0, durationMs: 0, busyMs: 0, turns: 0, calls: 0, models: {}, modelTokens: {}, spans: [] };
      total.title = total.title || session.title || id;
      total.tokens += Math.max(0, Number(session.tokens) || 0);
      total.durationMs += Math.max(0, Number(session.durationMs) || 0);
      total.turns += Math.max(0, Number(session.turns) || 0);
      total.calls += Math.max(0, Number(session.calls) || 0);
      if (Array.isArray(session.spans) && session.spans.length > 0) {
        // Bucket spans are already clipped; clipping again here would drop the
        // earlier hours of a session that spans several buckets.
        total.spans = mergeSpans(total.spans.concat(session.spans));
      }
      mergeModelCounts(total.models, session.models);
      mergeModelTokens(total.modelTokens, session.modelTokens);
      sessionTotals.set(id, total);
    }
  }
  for (const total of sessionTotals.values()) {
    // A single session barely overlaps itself, so this is its own busy time.
    total.spans = mergeSpans(total.spans);
    total.busyMs = spanTotalMs(total.spans);
    total.first = total.spans.length > 0 ? total.spans[0][0] : 0;
    total.last = total.spans.length > 0 ? total.spans[total.spans.length - 1][1] : 0;
  }

  const modelCounts = {};
  const modelTokens = {};
  for (const bucket of buckets) {
    mergeModelCounts(modelCounts, bucket.models);
    mergeModelTokens(modelTokens, bucket.modelTokens);
  }
  if (shape === 'today' && Object.keys(modelCounts).length === 0 && isRecord(todayRaw.models)) mergeModelCounts(modelCounts, todayRaw.models);
  if (shape === 'today' && Object.keys(modelTokens).length === 0 && isRecord(todayRaw.modelTokens)) mergeModelTokens(modelTokens, todayRaw.modelTokens);
  const modelTotalCalls = sumModelCounts(modelCounts);
  const modelTokenTotal = sumModelTokens(modelTokens);
  const modelNames = new Set([...Object.keys(modelCounts), ...Object.keys(modelTokens)]);
  const modelTotals = [...modelNames]
    .map(name => {
      const calls = Math.max(0, Number(modelCounts[name]) || 0);
      const tokens = Math.max(0, Number(modelTokens[name]) || 0);
      return { name, calls, tokens, share: modelTotalCalls > 0 ? calls / modelTotalCalls : 0, tokenShare: modelTokenTotal > 0 ? tokens / modelTokenTotal : 0 };
    })
    .sort((a, b) => b.calls - a.calls || b.tokens - a.tokens || a.name.localeCompare(b.name, 'zh-CN'));

  const sum = key => buckets.reduce((total, bucket) => total + bucket[key], 0);
  // The hourly "today" shape tolerates a day record written before the hourly
  // split existed: the day total is used when it is larger than the hours.
  const whole = shape === 'today' ? todayRaw : null;
  const totalTokens = whole === null ? sum('tokens') : Math.max(sum('tokens'), Math.max(0, Number(whole.tokens) || 0));
  const totalDurationMs = whole === null ? sum('durationMs') : Math.max(sum('durationMs'), Math.max(0, Number(whole.durationMs) || 0));
  const totalTurns = whole === null ? sum('turns') : Math.max(sum('turns'), Math.max(0, Number(whole.turns) || 0));
  const totalCalls = whole === null ? sum('calls') : Math.max(sum('calls'), Math.max(0, Number(whole.calls) || 0));

  // Wall-clock coverage of the whole window: overlapping sessions count once.
  const windowSpans = mergeSpans(buckets.reduce((all, bucket) => all.concat(bucket.spans), []));
  const coveredMs = spanTotalMs(windowSpans);
  const busyEstimated = coveredMs <= 0 && totalDurationMs > 0;
  const totalBusyMs = coveredMs > 0 ? coveredMs : totalDurationMs;

  return {
    mode: shape,
    buckets,
    maxTokens: buckets.reduce((peak, bucket) => Math.max(peak, bucket.tokens), 0),
    maxDurationMs: buckets.reduce((peak, bucket) => Math.max(peak, bucket.durationMs), 0),
    busyBuckets: buckets.filter(bucket => bucket.busyMs > 0).length,
    maxCalls: buckets.reduce((peak, bucket) => Math.max(peak, bucket.calls), 0),
    totalTokens,
    totalDurationMs,
    totalBusyMs,
    busyEstimated,
    overlapMs: Math.max(0, totalDurationMs - totalBusyMs),
    spans: windowSpans,
    windowStart: buckets.length > 0 ? buckets[0].start : 0,
    windowEnd: buckets.length > 0 ? buckets[buckets.length - 1].end : 0,
    maxBusyMs: buckets.reduce((peak, bucket) => Math.max(peak, bucket.busyMs), 0),
    totalTurns,
    totalCalls,
    totalModelTokens: modelTokenTotal,
    modelTotals,
    activeDays: buckets.filter(bucket => bucket.tokens > 0 || bucket.durationMs > 0 || bucket.turns > 0 || bucket.calls > 0).length,
    sessionTotals: [...sessionTotals.values()].sort((a, b) => b.durationMs - a.durationMs || b.tokens - a.tokens || a.title.localeCompare(b.title, 'zh-CN')),
  };
}

/**
 * Aggregate the controller's daily activity ledger into today/hour, day, week,
 * or month buckets. The ledger stores local calendar days plus an optional
 * per-hour, per-model breakdown, so the UI can answer both "what happened
 * today" and "which model was called when".
 */
function activityBuckets(days, mode = 'day', now = Date.now(), options = {}) {
  const source = isRecord(days) ? days : {};
  const shape = mode === 'today' ? 'today' : mode === 'week' ? 'week' : mode === 'month' ? 'month' : 'day';
  const scope = isRecord(options) && options.scope instanceof Set ? options.scope : null;
  const turns = isRecord(options) && isRecord(options.turns) ? options.turns : null;
  const buckets = [];
  let todayRaw = {};
  if (shape === 'today') {
    const todayStart = startOfLocalDay(now);
    todayRaw = isRecord(source[localDayKey(now)]) ? source[localDayKey(now)] : {};
    const hourRecords = isRecord(todayRaw.hours) ? todayRaw.hours : {};
    for (let hour = 0; hour < 24; hour += 1) {
      const start = new Date(todayStart);
      start.setHours(hour, 0, 0, 0);
      const key = String(hour).padStart(2, '0');
      const bucket = emptyActivityBucket(key, key + ':00', start.getTime(), start.getTime() + 60 * 60 * 1000);
      const hourRecord = isRecord(hourRecords[key]) ? hourRecords[key] : {};
      absorbActivityRecord(bucket, withDaySpans(hourRecord, todayRaw), scope);
      buckets.push(bucket);
    }
  } else {
    const count = shape === 'day' ? 14 : 12;
    const current = shape === 'week' ? startOfLocalWeek(now) : shape === 'month' ? startOfLocalMonth(now) : startOfLocalDay(now);
    for (let index = count - 1; index >= 0; index -= 1) {
      let start;
      let end;
      if (shape === 'day') {
        start = addLocalDays(current, -index);
        end = addLocalDays(start, 1);
      } else if (shape === 'week') {
        start = addLocalDays(current, -index * 7);
        end = addLocalDays(start, 7);
      } else {
        const anchor = new Date(current);
        anchor.setMonth(anchor.getMonth() - index, 1);
        start = anchor.getTime();
        const next = new Date(start);
        next.setMonth(next.getMonth() + 1, 1);
        end = next.getTime();
      }
      buckets.push(emptyActivityBucket(
        shape === 'month' ? localDayKey(start).slice(0, 7) : localDayKey(start),
        shape === 'month' ? (new Date(start).getFullYear() + '.' + String(new Date(start).getMonth() + 1).padStart(2, '0')) : shortDayLabel(start),
        start,
        end,
      ));
    }
    for (const [key, raw] of Object.entries(source)) {
      if (!isRecord(raw)) continue;
      const time = dayKeyTime(key);
      if (time === 0) continue;
      const bucket = buckets.find(item => time >= item.start && time < item.end);
      if (bucket !== undefined) absorbActivityRecord(bucket, raw, scope);
    }
  }
  // Range-exact tokens: spread cross-bucket turns, then drop the day-record
  // fallback, which would put whole-session numbers back on the page.
  const spread = turns === null ? false : spreadTurnTokens(buckets, turns, scope);
  return assembleActivityView(shape, buckets, spread || scope !== null ? {} : todayRaw);
}

/** Granularities a custom window can be cut into. */
const ACTIVITY_GRAINS = ['hour', 'day', 'week', 'month'];

/** Bucket ceiling for one custom window; coarser grains keep the page fast. */
const MAX_RANGE_BUCKETS = 240;

/**
 * Inclusive local-day bounds for a custom window given two YYYY-MM-DD keys.
 * Missing or unusable keys fall back to today and reversed keys are swapped,
 * so the UI can hand over whatever the date inputs currently hold.
 */
function activityRangeBounds(from, to, now = Date.now()) {
  const fromTime = dayKeyTime(from);
  const toTime = dayKeyTime(to);
  const anchor = startOfLocalDay(now);
  let startDay = fromTime > 0 ? startOfLocalDay(fromTime) : anchor;
  let endDay = toTime > 0 ? startOfLocalDay(toTime) : anchor;
  if (endDay < startDay) {
    const swap = startDay;
    startDay = endDay;
    endDay = swap;
  }
  return { start: startDay, end: addLocalDays(endDay, 1) };
}

function stepActivityBucket(time, grain) {
  if (grain === 'hour') {
    const date = new Date(time);
    date.setHours(date.getHours() + 1);
    return date.getTime();
  }
  if (grain === 'month') {
    const date = new Date(time);
    date.setMonth(date.getMonth() + 1, 1);
    return date.getTime();
  }
  if (grain === 'week') return addLocalDays(time, 7);
  return addLocalDays(time, 1);
}

function activityBucketCount(start, end, grain) {
  if (grain === 'hour') return Math.ceil((end - start) / (60 * 60 * 1000));
  if (grain === 'week') return Math.ceil((end - start) / (7 * 24 * 60 * 60 * 1000));
  if (grain === 'month') {
    const from = new Date(start);
    const to = new Date(end);
    return (to.getFullYear() - from.getFullYear()) * 12 + (to.getMonth() - from.getMonth()) + 1;
  }
  return Math.ceil((end - start) / (24 * 60 * 60 * 1000));
}

/** Coarsen the requested granularity until the window fits the bucket ceiling. */
function activityRangeGrain(grain, start, end) {
  let index = Math.max(0, ACTIVITY_GRAINS.indexOf(String(grain)));
  while (index < ACTIVITY_GRAINS.length - 1 && activityBucketCount(start, end, ACTIVITY_GRAINS[index]) > MAX_RANGE_BUCKETS) index += 1;
  return ACTIVITY_GRAINS[index];
}

function bucketStartFor(start, grain) {
  if (grain === 'month') return startOfLocalMonth(start);
  if (grain === 'week') return startOfLocalWeek(start);
  return start;
}

function bucketKeyFor(time, grain) {
  if (grain === 'hour') return localDayKey(time) + 'T' + localHourKey(time);
  if (grain === 'month') return localDayKey(time).slice(0, 7);
  return localDayKey(time);
}

function bucketLabelFor(time, grain) {
  if (grain === 'hour') return localHourKey(time) + ':00';
  if (grain === 'month') return new Date(time).getFullYear() + '.' + String(new Date(time).getMonth() + 1).padStart(2, '0');
  return shortDayLabel(time);
}

/**
 * Any window the user picks: every metric in {@link activityBuckets} is
 * recomputed for [from, to] only, cut into hours, days, weeks or months.
 */
function activityRange(days, options = {}, now = Date.now()) {
  const source = isRecord(days) ? days : {};
  const scope = isRecord(options) && options.scope instanceof Set ? options.scope : null;
  const turns = isRecord(options) && isRecord(options.turns) ? options.turns : null;
  const bounds = activityRangeBounds(options.from, options.to, now);
  const requestedGrain = ACTIVITY_GRAINS.includes(String(options.grain)) ? String(options.grain) : 'day';
  const grain = activityRangeGrain(requestedGrain, bounds.start, bounds.end);
  const buckets = [];
  let cursor = bucketStartFor(bounds.start, grain);
  while (cursor < bounds.end) {
    const next = stepActivityBucket(cursor, grain);
    buckets.push(emptyActivityBucket(bucketKeyFor(cursor, grain), bucketLabelFor(cursor, grain), cursor, next));
    cursor = next;
  }
  for (const [key, raw] of Object.entries(source)) {
    if (!isRecord(raw)) continue;
    const time = dayKeyTime(key);
    if (time === 0 || time < bounds.start || time >= bounds.end) continue;
    if (grain === 'hour') {
      const hours = isRecord(raw.hours) ? raw.hours : {};
      for (let hour = 0; hour < 24; hour += 1) {
        const at = new Date(time);
        at.setHours(hour, 0, 0, 0);
        const bucket = buckets.find(item => at.getTime() >= item.start && at.getTime() < item.end);
        const hourRecord = isRecord(hours[String(hour).padStart(2, '0')]) ? hours[String(hour).padStart(2, '0')] : {};
        if (bucket !== undefined) absorbActivityRecord(bucket, withDaySpans(hourRecord, raw), scope);
      }
    } else {
      const bucket = buckets.find(item => time >= item.start && time < item.end);
      if (bucket !== undefined) absorbActivityRecord(bucket, raw, scope);
    }
  }
  if (turns !== null) spreadTurnTokens(buckets, turns, scope);
  const view = assembleActivityView('custom', buckets, {});
  return {
    ...view,
    mode: 'custom',
    grain,
    requestedGrain,
    start: bounds.start,
    end: bounds.end,
    days: Math.max(1, Math.round((bounds.end - bounds.start) / (24 * 60 * 60 * 1000))),
  };
}

/** Narrow a ledger record to the picked sessions (wall cells reuse it). */
function scopedRecord(raw, scope) {
  if (!(scope instanceof Set) || !isRecord(raw)) return raw;
  let tokens = 0;
  let durationMs = 0;
  let spans = [];
  for (const [id, session] of Object.entries(isRecord(raw.sessions) ? raw.sessions : {})) {
    if (!scope.has(id) || !isRecord(session)) continue;
    tokens += Math.max(0, Number(session.tokens) || 0);
    durationMs += Math.max(0, Number(session.durationMs) || 0);
    if (Array.isArray(session.spans)) spans = spans.concat(session.spans);
  }
  return { tokens, durationMs, spans };
}

/**
 * GitHub-style daily activity wall: seven weekday rows by 53 weeks, with a
 * four-step token intensity scale. Future cells stay blank rather than zero.
 * When a window is supplied, cells outside it are flagged so the wall can dim
 * them while keeping the long-range rhythm readable.
 */
function activityWall(days, now = Date.now(), weeks = 53, range = null, scope = null) {
  const source = isRecord(days) ? days : {};
  const count = Math.max(4, Math.min(60, Math.floor(Number(weeks) || 53)));
  const bounds = isRecord(range) && Number(range.start) > 0 && Number(range.end) > Number(range.start)
    ? { start: Number(range.start), end: Number(range.end) }
    : null;
  const today = startOfLocalDay(now);
  const first = addLocalDays(startOfLocalWeek(now), -(count - 1) * 7);
  const rawWeeks = [];
  let maxTokens = 0;
  let activeDays = 0;
  let totalTokens = 0;
  for (let week = 0; week < count; week += 1) {
    const cells = [];
    for (let day = 0; day < 7; day += 1) {
      const time = addLocalDays(first, week * 7 + day);
      const key = localDayKey(time);
      const raw = scopedRecord(isRecord(source[key]) ? source[key] : {}, scope);
      const tokens = Math.max(0, Number(raw.tokens) || 0);
      const durationMs = Math.max(0, Number(raw.durationMs) || 0);
      const busyMs = spanTotalMs(mergeSpans(Array.isArray(raw.spans) ? raw.spans : [], time, time + 24 * 60 * 60 * 1000));
      const future = time > today;
      const outside = bounds !== null && !future && (time < bounds.start || time >= bounds.end);
      if (!future && !outside && (tokens > 0 || durationMs > 0)) activeDays += 1;
      if (!future) {
        // Inside a chosen window only that window decides the colour scale.
        totalTokens += outside ? 0 : tokens;
        maxTokens = Math.max(maxTokens, outside ? 0 : tokens);
      }
      cells.push({ key, time, tokens, durationMs, busyMs, future, outside, level: 0 });
    }
    rawWeeks.push(cells);
  }
  for (const cells of rawWeeks) {
    for (const cell of cells) {
      if (cell.future) continue;
      if (cell.tokens <= 0 && cell.durationMs <= 0) continue;
      cell.level = maxTokens <= 0 ? 1 : Math.max(1, Math.min(4, Math.ceil(cell.tokens / maxTokens * 4)));
    }
  }
  const monthLabels = [];
  let previousMonth = -1;
  for (let week = 0; week < rawWeeks.length; week += 1) {
    const firstCell = rawWeeks[week][0];
    const month = new Date(firstCell.time).getMonth();
    if (month !== previousMonth) {
      previousMonth = month;
      monthLabels.push({ index: week, label: (month + 1) + '月' });
    }
  }
  return { weeks: rawWeeks, monthLabels, maxTokens, activeDays, totalTokens, start: first, range: bounds };
}

/** Time windows offered by the overview filter bar. */
const TIME_FILTERS = [
  { value: 'all', label: '全部时间' },
  { value: 'today', label: '今天' },
  { value: '7d', label: '近 7 天' },
  { value: '30d', label: '近 30 天' },
];

/** Local timestamp floor for a time filter, or 0 when unbounded. */
function timeFilterFloor(range, now = Date.now()) {
  if (range === 'today') {
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    return start.getTime();
  }
  if (range === '7d') return now - 7 * 24 * 60 * 60 * 1000;
  if (range === '30d') return now - 30 * 24 * 60 * 60 * 1000;
  return 0;
}

/** Does one session belong to the selected status bucket? */
function matchesStatus(entry, status, now = Date.now(), stallAfterMs = STALL_AFTER_MS) {
  if (!status || status === 'all') return true;
  if (status === 'live') return entry.status === 'running' || entry.status === 'tool';
  if (status === 'waiting') return entry.status === 'approval' || entry.status === 'question';
  if (status === 'stalled') return isStalledEntry(entry, now, stallAfterMs);
  if (status === 'finished') return entry.status === 'done' || entry.status === 'migration';
  if (status === 'idle') return entry.status === 'idle';
  return true;
}

/** Case-insensitive local filter across visible fields, narrowed by time, workspace, model and status. */
function filterEntries(entries, query, filters) {
  const settings = filters || {};
  const terms = String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
  const workspace = settings.workspace && settings.workspace !== 'all' ? settings.workspace : '';
  const model = settings.model && settings.model !== 'all' ? settings.model : '';
  const status = typeof settings.status === 'string' ? settings.status : 'all';
  const now = Number(settings.now) || Date.now();
  const stallAfterMs = normalizeStallMs(settings.stallAfterMs);
  const floor = timeFilterFloor(settings.range, now);
  const statusActive = status !== '' && status !== 'all';
  if (terms.length === 0 && workspace === '' && model === '' && floor === 0 && !statusActive) return entries.slice();
  return entries.filter(entry => {
    if (!matchesStatus(entry, status, now, stallAfterMs)) return false;
    if (workspace !== '' && entry.workspace !== workspace) return false;
    if (model !== '' && entry.model !== model) return false;
    if (floor > 0 && (Number(entry.updatedAt) || 0) < floor) return false;
    if (terms.length === 0) return true;
    const haystack = [
      entry.title,
      entry.workspace,
      entry.cwd,
      entry.model,
      entry.currentTool?.name,
      entry.currentTool?.label,
      entry.currentTodo?.content,
      ...entry.actions.map(action => action.name + ' ' + action.label + ' ' + action.detail),
    ].join(' ').toLowerCase();
    return terms.every(term => haystack.includes(term));
  });
}

/** Distinct workspace and model values available for the filter bar, with session counts. */
function filterOptions(entries, now = Date.now(), options = {}) {
  const stallAfterMs = normalizeStallMs(options.stallAfterMs);
  const workspaces = new Map();
  const models = new Map();
  for (const entry of entries) {
    if (entry.workspace) workspaces.set(entry.workspace, (workspaces.get(entry.workspace) || 0) + 1);
    if (entry.model) models.set(entry.model, (models.get(entry.model) || 0) + 1);
  }
  const list = map => [...map.entries()]
    .sort((a, b) => String(a[0]).localeCompare(String(b[0]), 'zh-Hans-CN'))
    .map(([value, count]) => ({ value, label: value, count }));
  const statuses = STATUS_FILTERS
    .map(option => ({
      value: option.value,
      label: option.label,
      count: option.value === 'all' ? entries.length : entries.filter(entry => matchesStatus(entry, option.value, now, stallAfterMs)).length,
    }))
    .filter(option => option.value === 'all' || option.count > 0);
  return { workspaces: list(workspaces), models: list(models), statuses };
}

/** Counters used by the rail, the dock header, and the overview. */
function computeCounts(entries) {
  let active = 0;
  let waiting = 0;
  let unread = 0;
  let pinned = 0;
  let tokenSum = 0;
  let steps = 0;
  let deliverables = 0;
  let stalled = 0;
  for (const entry of entries) {
    if (entry.status === 'running' || entry.status === 'tool') active += 1;
    if (entry.stalled === true) stalled += 1;
    if (entry.status === 'approval' || entry.status === 'question') waiting += 1;
    if (entry.unread) unread += 1;
    if (entry.pinned) pinned += 1;
    tokenSum += entry.tokenTotal || 0;
    steps += Number(entry.stats?.steps) || 0;
    deliverables += entry.deliverableCount || 0;
  }
  return { active, waiting, unread, pinned, stalled, tokenSum, steps, deliverables, total: entries.length };
}

/**
 * Aggregate the tool chain of every kept turn: how often a tool ran, how long it
 * took in total, and how many of those calls failed. Sorted by total time.
 */
function toolBreakdown(turns, limit = 6) {
  const map = new Map();
  for (const turn of Array.isArray(turns) ? turns : []) {
    const chain = Array.isArray(turn && turn.chain) ? turn.chain : [];
    for (const step of chain) {
      const name = String((step && (step.name || step.label)) || 'tool');
      const row = map.get(name) || { name, count: 0, totalMs: 0, failed: 0, slowestMs: 0, lastPath: '' };
      const duration = Math.max(0, Number(step && step.durationMs) || 0);
      row.count += 1;
      row.totalMs += duration;
      row.slowestMs = Math.max(row.slowestMs, duration);
      if (step && step.status === 'error') row.failed += 1;
      if (step && step.path) row.lastPath = step.path;
      map.set(name, row);
    }
  }
  const rows = [...map.values()].map(row => ({ ...row, avgMs: row.count > 0 ? Math.round(row.totalMs / row.count) : 0 }));
  rows.sort((a, b) => b.totalMs - a.totalMs || b.count - a.count || a.name.localeCompare(b.name));
  const head = typeof limit === 'number' && limit > 0 ? rows.slice(0, limit) : rows;
  const rest = rows.slice(head.length);
  if (rest.length > 0) {
    const sum = key => rest.reduce((total, row) => total + row[key], 0);
    head.push({
      name: '其他 ' + rest.length + ' 种工具',
      count: sum('count'),
      totalMs: sum('totalMs'),
      failed: sum('failed'),
      slowestMs: 0,
      avgMs: 0,
      lastPath: '',
      other: true,
    });
  }
  return head;
}

/** Which kind of work a tool call stands for, independent of its exact name. */
const WORK_KIND = {
  read_file: 'read', list_files: 'read', read_dir: 'read', glob: 'read', grep: 'read', search_files: 'read', list_directory: 'read',
  write_file: 'write', edit_file: 'write', apply_patch: 'write', str_replace_editor: 'write', multi_edit: 'write', create_file: 'write',
  run_code: 'run', run_command: 'run', shell: 'run', pwsh: 'run', bash: 'run', computer_use: 'run', kill_job: 'run', job_output: 'run',
  web_search: 'search', web_fetch: 'search', fetch: 'search', recalc: 'run',
  todo_write: 'plan', update_plan: 'plan', exit_plan: 'plan',
  present_file: 'present', present: 'present', send_file: 'present',
};

const WORK_CATEGORY_KIND = { file: 'read', code: 'run', plan: 'plan', deliver: 'present', search: 'search', job: 'run', image: 'run', computer: 'run' };

/** Human label + plural unit for one work kind, used to build a one-line digest. */
const WORK_TEXT = {
  read: ['读文件', '次'],
  write: ['改代码', '处'],
  run: ['执行', '次'],
  search: ['查资料', '次'],
  plan: ['更新计划', '次'],
  present: ['交付产物', '份'],
  other: ['其他操作', '次'],
};

/**
 * What one round actually did, in one line. The UI shows this instead of the
 * raw tool chain: "改代码 4 处 · 执行 3 次 · 读文件 2 次" tells a reader more
 * than a list of nine tool names.
 */
function turnDigest(turn) {
  const chain = Array.isArray(turn && turn.chain) ? turn.chain : [];
  const counts = { read: 0, write: 0, run: 0, search: 0, plan: 0, present: 0, other: 0 };
  for (const step of chain) {
    const name = String((step && step.name) || '');
    const kind = WORK_KIND[name] || WORK_CATEGORY_KIND[step && step.category] || 'other';
    counts[kind] = (counts[kind] || 0) + 1;
  }
  const files = Array.isArray(turn && turn.deliverables) ? turn.deliverables.length : 0;
  const writes = Math.max(counts.write, files);
  const parts = [];
  const order = ['write', 'run', 'read', 'search', 'plan', 'present', 'other'];
  for (const kind of order) {
    const value = kind === 'write' ? writes : counts[kind];
    if (!value) continue;
    const text = WORK_TEXT[kind];
    parts.push(text[0] + ' ' + value + ' ' + text[1]);
  }
  const errors = Number(turn && turn.errors) || 0;
  if (errors > 0) parts.push('失败 ' + errors + ' 次');
  return {
    counts: Object.assign({}, counts, { write: writes }),
    files: files,
    steps: chain.length,
    summary: parts.join(' · '),
  };
}

/** Session a row was forked from, from whichever field carries it. */
function forkSourceOf(row) {
  if (!isRecord(row)) return '';
  const direct = typeof row.forkSource === 'string' ? row.forkSource : '';
  if (direct !== '') return direct;
  const values = isRecord(row.projectionValues) ? row.projectionValues : null;
  const lineage = values !== null && isRecord(values.forkLineage) ? values.forkLineage : null;
  const source = lineage !== null && typeof lineage.sourceSessionId === 'string' ? lineage.sourceSessionId : '';
  return source;
}

/**
 * Which round of a session a fork cut belongs to: the round whose log span
 * contains the cut seq, or 0 when the rounds are not loaded or the cut is
 * unknown. The branch tree hangs a child session under the round it was cut
 * from, so this is what turns a flat lineage into a conversation tree.
 */
function roundIndexForSeq(turns, atSeq) {
  const seq = Number(atSeq) || 0;
  const list = Array.isArray(turns) ? turns : [];
  if (seq <= 0 || list.length === 0) return 0;
  for (const turn of list) {
    if (!isRecord(turn)) continue;
    const last = Number(turn.lastSeq) || 0;
    if (last > 0 && last >= seq) return Number(turn.index) || 0;
  }
  return 0;
}

/**
 * One session's place in the branch forest, nested.
 *
 * The link a branch was cut from is not in DSH's own session summary: an
 * ordinary fork records no source session, only an inherited event prefix. The
 * records this plugin keeps when it cuts a branch carry that link, subagents
 * keep DSH's parentage, and older rows may still carry a lineage projection, so
 * every one of those is consulted before a row is treated as its own root.
 */
function branchForest(entries, branches, currentId) {
  const list = (Array.isArray(entries) ? entries : [])
    .filter(entry => isRecord(entry) && typeof entry.id === 'string' && entry.id !== '');
  const byId = new Map();
  for (const entry of list) if (!byId.has(entry.id)) byId.set(entry.id, entry);
  const records = isRecord(branches) ? branches : {};
  const recordOf = function (id) {
    const record = records[id];
    return isRecord(record) ? record : null;
  };
  const parentOf = function (entry) {
    const record = recordOf(entry.id);
    const candidates = [record ? record.parentId : '', entry.parentId, entry.forkSource, forkSourceOf(entry)];
    for (const candidate of candidates) {
      if (typeof candidate !== 'string' || candidate === '' || candidate === entry.id) continue;
      if (byId.has(candidate)) return candidate;
    }
    return '';
  };
  const current = typeof currentId === 'string' ? currentId : '';
  const empty = { rootId: '', currentId: current, root: null, path: [], total: 0, forks: 0, subagents: 0 };
  if (!byId.has(current)) {
    // A session the panel was opened for can still be its own single root while
    // its row is missing from the catalog; nothing else can be placed without it.
    return empty;
  }
  let rootId = current;
  const climbed = new Set();
  let cursor = byId.get(current);
  while (cursor !== undefined) {
    if (climbed.has(cursor.id)) break;
    climbed.add(cursor.id);
    const parent = parentOf(cursor);
    if (parent === '') break;
    rootId = parent;
    cursor = byId.get(parent);
  }
  const children = new Map();
  for (const entry of byId.values()) {
    const parent = parentOf(entry);
    if (parent === '') continue;
    const bucket = children.get(parent);
    if (bucket === undefined) children.set(parent, [entry]);
    else bucket.push(entry);
  }
  for (const bucket of children.values()) {
    bucket.sort(function (left, right) {
      const leftSeq = Number(recordOf(left.id)?.atSeq) || 0;
      const rightSeq = Number(recordOf(right.id)?.atSeq) || 0;
      // Branches stay in the order of the rounds they were cut from; a branch
      // without a recorded cut falls to the end, newest activity first.
      if (leftSeq > 0 && rightSeq > 0 && leftSeq !== rightSeq) return leftSeq - rightSeq;
      if (leftSeq > 0 && rightSeq === 0) return -1;
      if (leftSeq === 0 && rightSeq > 0) return 1;
      return (Number(right.updatedAt) || 0) - (Number(left.updatedAt) || 0) || String(left.id).localeCompare(String(right.id));
    });
  }
  const seen = new Set();
  let total = 0;
  let forks = 0;
  let subagents = 0;
  const build = function (id, depth) {
    const entry = byId.get(id);
    if (entry === undefined || seen.has(id)) return null;
    seen.add(id);
    total += 1;
    const kind = id === rootId ? 'root' : entry.origin === 'subagent' ? 'subagent' : 'fork';
    if (kind === 'fork') forks += 1;
    else if (kind === 'subagent') subagents += 1;
    const record = recordOf(id);
    const kids = [];
    for (const kid of children.get(id) || []) {
      const node = build(kid.id, depth + 1);
      if (node !== null) kids.push(node);
    }
    return {
      id,
      entry,
      kind,
      depth,
      current: id === current,
      record,
      atSeq: record ? Number(record.atSeq) || 0 : 0,
      turnIndex: record ? Number(record.turnIndex) || 0 : 0,
      title: String(entry.title || entry.displayTitle || entry.id || ''),
      children: kids,
    };
  };
  const root = build(rootId, 0);
  const path = [];
  const search = function (node) {
    if (node === null) return false;
    path.push(node.id);
    if (node.current === true) return true;
    for (const kid of node.children) if (search(kid)) return true;
    path.pop();
    return false;
  };
  search(root);
  return { rootId, currentId: current, root, path, total, forks, subagents };
}

/** Depth-first ids of one subtree, the node itself first. */
function branchSubtreeIds(node, out = []) {
  if (!isRecord(node) || typeof node.id !== 'string') return out;
  out.push(node.id);
  for (const kid of Array.isArray(node.children) ? node.children : []) branchSubtreeIds(kid, out);
  return out;
}

/** The node with this id anywhere in the forest, or null. */
function branchFindNode(node, id) {
  if (!isRecord(node)) return null;
  if (node.id === id) return node;
  for (const kid of Array.isArray(node.children) ? node.children : []) {
    const found = branchFindNode(kid, id);
    if (found !== null) return found;
  }
  return null;
}

/** How much a subtree holds, in the words the delete confirmation uses. */
function branchSubtreeSize(node, roundsOf) {
  const ids = branchSubtreeIds(node);
  let rounds = 0;
  let running = 0;
  const walk = function (item) {
    if (!isRecord(item)) return;
    const rounds_ = typeof roundsOf === 'function' ? roundsOf(item.id) : null;
    rounds += Array.isArray(rounds_) ? rounds_.length : 0;
    if (item.entry && item.entry.running === true) running += 1;
    for (const kid of Array.isArray(item.children) ? item.children : []) walk(kid);
  };
  walk(node);
  return { sessions: ids.length, rounds, running };
}

const TURN_STATE_TEXT = { done: '已完成', running: '进行中', open: '已中断', error: '有失败' };

const FILE_TOOL_TEXT = { write: '写入', edit: '编辑', apply_patch: '补丁', str_replace_editor: '编辑', present: '交付' };

/**
 * Markdown report of one session: what each round asked for, what the agent
 * replied, which tools it ran and which files it touched. Built for the
 * "导出报告" button so a run can be pasted into a note or a PR.
 */
function sessionReportMarkdown(entry, options = {}) {
  const turns = Array.isArray(entry && entry.turns) ? entry.turns : [];
  const now = Number(options.now) || Date.now();
  const lines = [];
  lines.push('# ' + (entry.title || entry.id || '会话'));
  lines.push('');
  lines.push('- 会话：`' + String(entry.id || '') + '`');
  if (entry.workspace) lines.push('- 工作区：' + entry.workspace);
  if (entry.model) lines.push('- 模型：' + entry.model);
  lines.push('- 状态：' + (entry.statusLabel || entry.status || '未知'));
  lines.push('- 累计 token：' + formatTokens(entry.tokenTotal) + (entry.tokenTotal > 0 ? '（' + formatTokensExact(entry.tokenTotal) + '）' : ''));
  if (entry.contextPercent !== null && entry.contextPercent !== undefined) lines.push('- 上下文占用：' + entry.contextPercent + '%');
  lines.push('- 轮次：' + turns.length + ' · 工具调用：' + (Number(entry.toolCount) || 0) + ' · 文件改动：' + (Number(entry.deliverableCount) || 0));
  const tools = toolBreakdown(turns, 5).filter(row => row.other !== true);
  if (tools.length > 0) {
    lines.push('- 主要工具：' + tools.map(row => row.name + ' × ' + row.count).join('、'));
  }
  lines.push('- 生成时间：' + new Date(now).toLocaleString('zh-CN'));
  lines.push('');
  if (turns.length === 0) {
    lines.push('_还没有记录到对话轮次。_');
    return lines.join('\n');
  }
  for (const turn of turns) {
    const head = [];
    head.push('## 第 ' + turn.index + ' 轮');
    head.push(TURN_STATE_TEXT[turn.state] || '已完成');
    if (turn.durationMs > 0) head.push(formatDuration(turn.durationMs));
    if (turn.calls > 0) head.push(turn.calls + ' 次工具');
    if (turn.tokens > 0) head.push(formatTokens(turn.tokens) + ' token');
    lines.push(head.join(' · '));
    lines.push('');
    if (turn.prompt) {
      lines.push('**用户指令**');
      lines.push('');
      for (const line of String(turn.prompt).split(/\r?\n/)) lines.push('> ' + line);
      lines.push('');
    }
    if (turn.text) {
      lines.push('**AI 回复**');
      lines.push('');
      lines.push(String(turn.text).trim());
      lines.push('');
    }
    if (turn.reasoning) {
      lines.push('**思考摘要**');
      lines.push('');
      lines.push(String(turn.reasoning).trim());
      lines.push('');
    }
    const chain = Array.isArray(turn.chain) ? turn.chain : [];
    if (chain.length > 0) {
      lines.push('**工具链**' + (turn.chainTotal > chain.length ? '（共 ' + turn.chainTotal + ' 步，列出前 ' + chain.length + ' 步）' : ''));
      lines.push('');
      chain.forEach((step, index) => {
        const parts = [];
        const label = String(step.label || step.name || 'tool');
        parts.push('`' + String(step.name || 'tool') + '`');
        if (label !== '' && label !== step.name) parts.push(label);
        const target = step.path || step.detail || '';
        if (target !== '' && target !== label && target !== step.name) parts.push(String(target));
        if (step.durationMs > 0) parts.push(formatDuration(step.durationMs));
        if (step.status === 'error') parts.push('失败');
        lines.push((index + 1) + '. ' + parts.filter(Boolean).join(' · '));
      });
      lines.push('');
    }
    const files = Array.isArray(turn.deliverables) ? turn.deliverables : [];
    if (files.length > 0) {
      lines.push('**文件改动**');
      lines.push('');
      for (const item of files) lines.push('- `' + String(item.path || '') + '`（' + (FILE_TOOL_TEXT[item.tool] || '改动') + '）');
      lines.push('');
    }
    const models = turn.models || {};
    const modelNames = Object.keys(models);
    if (modelNames.length > 0) {
      lines.push('**模型**：' + modelNames.map(name => name + (models[name] > 0 ? ' × ' + models[name] : '')).join('、'));
      lines.push('');
    }
  }
  return lines.join('\n').replace(/\n{3,}/g, '\n\n');
}

/** dsh-resource://file/... builder shared with the Sidebar file preview. */
function fileAddress(sessionId, path) {
  const normalized = String(path || '').replace(/\\/g, '/').replace(/^(?:\.\/)+/, '');
  const encode = segment => encodeURIComponent(segment).replace(/%3A/gi, ':');
  return 'dsh-resource://file/session/' + encode(String(sessionId)) + '/' + normalized.split('/').map(encode).join('/');
}

/** Last two path segments, enough to identify a file in a dense row. */
function shortPath(path) {
  const normalized = String(path || '').replace(/\\/g, '/');
  const parts = normalized.split('/').filter(Boolean);
  if (parts.length <= 2) return normalized;
  return '…/' + parts.slice(-2).join('/');
}

/* ---- per-round changes, diffs, and rollback ------------------------------
   A round's diff is derived from the tool calls it made, because the host's
   event log carries no file-patch events of its own. The live telemetry only
   keeps a cheap summary (path + line counts) so a hundred monitored sessions
   cost nothing extra; the tree asks for the full change log when it reads a
   session's rounds, and that is the only place a revert is planned from.
   ------------------------------------------------------------------------ */

/** Tools whose arguments name a file and the exact text they wrote. */
const FILE_MUTATING_TOOLS = new Set(['write', 'edit', 'apply_patch', 'str_replace_editor']);
/** Tools that can change files without saying which: listed as unknown impact. */
const SHELL_MUTATING_TOOLS = new Set(['run_code', 'bash', 'pwsh', 'terminal', 'computer_use']);

/** Longest side of one recorded change text that is kept for a revert. */
const MAX_CHANGE_TEXT = 96 * 1024;
/** Changes kept per round in the live summary. */
const MAX_ROUND_CHANGES = 24;
/** Lines a rendered diff may carry before it is folded. */
const MAX_DIFF_LINES = 140;
/** Inverse edits one revert may carry. */
const MAX_REVERT_OPS = 240;

function textLineCount(text) {
  if (typeof text !== 'string' || text === '') return 0;
  return text.split('\n').length;
}

function capChangeText(text) {
  const value = typeof text === 'string' ? text : '';
  if (value.length <= MAX_CHANGE_TEXT) return { text: value, truncated: false };
  return { text: value.slice(0, MAX_CHANGE_TEXT), truncated: true };
}

function asToolArgs(argsText) {
  if (isRecord(argsText)) return argsText;
  const parsed = safeParseJson(typeof argsText === 'string' ? argsText : '');
  return isRecord(parsed) ? parsed : {};
}

/** Path a file tool named, tolerating every spelling the tools use. */
function toolPath(args) {
  return String(args?.path || args?.file_path || args?.filePath || args?.target_file || '').trim();
}

/**
 * Parse an apply_patch body into one block per file. Each update hunk keeps the
 * old and new text of that whole hunk, which is exactly the pair a reverse
 * replacement needs; add-file blocks invert to a delete, delete-file blocks
 * cannot be restored from the log.
 */
function parsePatchBlocks(patch) {
  const source = String(patch || '').replace(/\r\n/g, '\n');
  const lines = source.split('\n');
  const blocks = [];
  let block = null;
  let hunk = null;
  for (const line of lines) {
    const head = /^\*\*\* (Update|Add|Delete) File:\s*(.+?)\s*$/.exec(line);
    if (head !== null) {
      block = { path: head[2], kind: head[1].toLowerCase(), hunks: [], added: 0, removed: 0 };
      blocks.push(block);
      hunk = null;
      continue;
    }
    if (block === null) continue;
    if (line.startsWith('@@')) {
      hunk = { oldText: '', newText: '', lines: [] };
      block.hunks.push(hunk);
      continue;
    }
    if (hunk === null) {
      // A `*** Add File:` body is just the new content: no `@@` marker, every
      // line prefixed with `+`. Opening an implicit hunk here is what makes a
      // created file show up at all instead of vanishing into `hunks: []`.
      if (block.kind !== 'add' && block.kind !== 'update') continue;
      hunk = { oldText: '', newText: '', lines: [] };
      block.hunks.push(hunk);
    }
    const prefix = line[0];
    if (prefix !== '+' && prefix !== '-' && prefix !== ' ') continue;
    const text = line.slice(1);
    hunk.lines.push({ prefix, text });
    if (prefix === '+') block.added += 1;
    if (prefix === '-') block.removed += 1;
  }
  for (const item of blocks) {
    for (const itemHunk of item.hunks) {
      const oldLines = [];
      const newLines = [];
      for (const entry of itemHunk.lines) {
        if (entry.prefix !== '+') oldLines.push(entry.text);
        if (entry.prefix !== '-') newLines.push(entry.text);
      }
      itemHunk.oldText = oldLines.join('\n');
      itemHunk.newText = newLines.join('\n');
    }
  }
  return blocks;
}


/** One call's file changes as summaries (no text), for the live telemetry. */
function toolChangeSummaries(name, argsText) {
  const tool = String(name || '');
  if (!FILE_MUTATING_TOOLS.has(tool)) return [];
  const args = asToolArgs(argsText);
  const patch = String(args.patch ?? args.diff ?? args.input ?? '');
  const path = toolPath(args);
  // apply_patch names its files inside the patch body and has no path field of
  // its own, so gating on toolPath() first would report every patch as "no file
  // changed" — the whole reason a round looked empty after an apply_patch edit.
  if (path === '' && !(tool === 'apply_patch' && patch !== '')) return [];
  if (tool === 'write') {
    const content = typeof args.content === 'string' ? args.content : typeof args.text === 'string' ? args.text : '';
    if (content === '') return [];
    return [{ tool, path, kind: 'write', added: textLineCount(content), removed: 0 }];
  }
  if (tool === 'edit') {
    const before = String(args.old_string ?? args.oldText ?? args.old_str ?? '');
    const after = String(args.new_string ?? args.newText ?? args.new_str ?? '');
    return [{ tool, path, kind: 'edit', added: textLineCount(after), removed: textLineCount(before) }];
  }
  if (tool === 'str_replace_editor') {
    const command = String(args.command || '');
    if (command === 'view') return [];
    if (command === 'create') {
      const content = String(args.file_text ?? args.content ?? '');
      return content === '' ? [] : [{ tool, path, kind: 'write', added: textLineCount(content), removed: 0 }];
    }
    if (command === 'str_replace') {
      const before = String(args.old_str ?? args.old_string ?? '');
      const after = String(args.new_str ?? args.new_string ?? '');
      return [{ tool, path, kind: 'edit', added: textLineCount(after), removed: textLineCount(before) }];
    }
    if (command === 'insert') {
      const after = String(args.new_str ?? args.insert_text ?? args.text ?? '');
      return after === '' ? [] : [{ tool, path, kind: 'insert', added: textLineCount(after), removed: 0 }];
    }
    return [];
  }
  return parsePatchBlocks(patch).map(item => ({
    tool,
    path: item.path,
    kind: item.kind === 'add' ? 'add' : item.kind === 'delete' ? 'delete' : 'patch',
    added: item.added,
    removed: item.removed,
  }));
}

/** Merge one summary into a turn's change list, keeping the list bounded. */
function pushTurnChange(turn, change) {
  if (!isRecord(turn) || !isRecord(change) || typeof change.path !== 'string' || change.path === '') return;
  const list = Array.isArray(turn.changes) ? turn.changes : (turn.changes = []);
  const existing = list.find(item => item.path === change.path && item.kind === change.kind);
  if (existing !== undefined) {
    existing.added = Math.max(0, Number(existing.added) || 0) + Math.max(0, Number(change.added) || 0);
    existing.removed = Math.max(0, Number(existing.removed) || 0) + Math.max(0, Number(change.removed) || 0);
    existing.ops = (Number(existing.ops) || 1) + 1;
    return;
  }
  if (list.length >= MAX_ROUND_CHANGES) {
    turn.changesDropped = (Number(turn.changesDropped) || 0) + 1;
    return;
  }
  list.push({
    path: change.path,
    kind: change.kind,
    tool: change.tool || '',
    added: Math.max(0, Number(change.added) || 0),
    removed: Math.max(0, Number(change.removed) || 0),
    ops: 1,
  });
}

/** Whole-round totals over a summary list. */
function summarizeChanges(list) {
  const items = Array.isArray(list) ? list : [];
  const paths = [];
  let added = 0;
  let removed = 0;
  for (const item of items) {
    if (!isRecord(item)) continue;
    if (typeof item.path === 'string' && item.path !== '' && !paths.includes(item.path)) paths.push(item.path);
    added += Math.max(0, Number(item.added) || 0);
    removed += Math.max(0, Number(item.removed) || 0);
  }
  return { files: paths.length, paths: paths.slice(0, 6), added, removed };
}


/**
 * A line diff of two texts. Common prefix and suffix are trimmed first, then an
 * LCS table is built for the remaining window; very large pairs fall back to a
 * whole-block replacement so a pathological edit can never stall the panel.
 * The result is folded to the changed neighbourhoods, not the whole file.
 */
function lineDiff(oldText, newText, options = {}) {
  const before = String(oldText ?? '').replace(/\r\n/g, '\n');
  const after = String(newText ?? '').replace(/\r\n/g, '\n');
  if (before === after) return { lines: [], added: 0, removed: 0, truncated: false };
  const a = before.split('\n');
  const b = after.split('\n');
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) { endA -= 1; endB -= 1; }
  const left = a.slice(start, endA);
  const right = b.slice(start, endB);
  const rows = [];
  let added = 0;
  let removed = 0;
  if (left.length > 0 && right.length > 0 && left.length * right.length <= 40000) {
    const height = left.length;
    const width = right.length;
    const table = new Uint16Array((height + 1) * (width + 1));
    for (let i = height - 1; i >= 0; i -= 1) {
      for (let j = width - 1; j >= 0; j -= 1) {
        table[i * (width + 1) + j] = left[i] === right[j]
          ? table[(i + 1) * (width + 1) + j + 1] + 1
          : Math.max(table[(i + 1) * (width + 1) + j], table[i * (width + 1) + j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < height && j < width) {
      if (left[i] === right[j]) {
        rows.push({ type: ' ', text: left[i], oldLine: start + i + 1, newLine: start + j + 1 });
        i += 1;
        j += 1;
      } else if (table[(i + 1) * (width + 1) + j] >= table[i * (width + 1) + j + 1]) {
        rows.push({ type: '-', text: left[i], oldLine: start + i + 1 });
        removed += 1;
        i += 1;
      } else {
        rows.push({ type: '+', text: right[j], newLine: start + j + 1 });
        added += 1;
        j += 1;
      }
    }
    while (i < height) { rows.push({ type: '-', text: left[i], oldLine: start + i + 1 }); removed += 1; i += 1; }
    while (j < width) { rows.push({ type: '+', text: right[j], newLine: start + j + 1 }); added += 1; j += 1; }
  } else {
    for (let i = 0; i < left.length; i += 1) { rows.push({ type: '-', text: left[i], oldLine: start + i + 1 }); removed += 1; }
    for (let j = 0; j < right.length; j += 1) { rows.push({ type: '+', text: right[j], newLine: start + j + 1 }); added += 1; }
  }
  const context = Number(options.context) >= 0 ? Number(options.context) : 2;
  const maxLines = Number(options.maxLines) > 0 ? Number(options.maxLines) : MAX_DIFF_LINES;
  const keep = new Uint8Array(rows.length);
  for (let index = 0; index < rows.length; index += 1) {
    if (rows[index].type === ' ') continue;
    for (let around = Math.max(0, index - context); around <= Math.min(rows.length - 1, index + context); around += 1) keep[around] = 1;
  }
  const compact = [];
  let gap = false;
  let truncated = false;
  for (let index = 0; index < rows.length; index += 1) {
    if (keep[index] === 1) {
      compact.push(rows[index]);
      gap = false;
    } else if (!gap) {
      compact.push({ type: '…', text: '' });
      gap = true;
    }
  }
  if (compact.length > maxLines) {
    compact.length = maxLines;
    truncated = true;
  }
  return { lines: compact, added, removed, truncated };
}

/** Reconstruct exact file text from a complete read result. */
function readContentFromResult(resultText) {
  const source = String(resultText || '');
  const open = source.indexOf('<content>');
  const close = source.lastIndexOf('</content>');
  if (open === -1 || close === -1 || close <= open) return null;
  const body = source.slice(open + '<content>'.length, close).replace(/^\n/, '').replace(/\n$/, '');
  const lines = body.split('\n');
  const footer = lines.length > 0 ? lines[lines.length - 1] : '';
  const total = /^\(End of file - total (\d+) lines?\)$/.exec(footer.trim());
  if (total === null) return null;
  const totalLines = Number(total[1]);
  const content = [];
  for (let index = 0; index < lines.length - 1; index += 1) {
    const line = lines[index];
    if (line === '') continue;
    const match = /^(\d+): ?([\s\S]*)$/.exec(line);
    if (match === null) return null;
    if (Number(match[1]) !== content.length + 1) return null;
    if (match[2].endsWith('... (line truncated to ')) return null;
    content.push(match[2]);
  }
  if (content.length !== totalLines) return null;
  if (content.length > 5000) return null;
  return content.join('\n') + '\n';
}

/** Apply one edit to a known file body, or return null when it no longer matches. */
function applyKnownEdit(known, before, after, all) {
  if (typeof known !== 'string' || before === '' || !known.includes(before)) return null;
  if (all) return known.split(before).join(after);
  return known.replace(before, after);
}


/**
 * Build the full change log of one session from its raw records: per file, the
 * text pair that changed, a display diff, and the inverse operation a revert
 * would apply. Calls whose effect is unknowable (shells, scripts) are reported
 * separately so a rollback can say what it cannot undo.
 */
function collectRoundChanges(records, options = {}) {
  const changes = [];
  const unknown = [];
  const known = new Map();
  const calls = new Map();
  let turn = Math.max(1, Math.floor(Number(options.turn) || 1));
  let anchoredTurn = false;
  let userTurns = 0;
  let seq = 0;
  const list = Array.isArray(records) ? records.slice() : [];
  list.sort((left, right) => {
    const eventOf = record => (isRecord(record) && isRecord(record.event) ? record.event : record);
    const aEvent = eventOf(left);
    const bEvent = eventOf(right);
    return (Number(aEvent?.seq) || 0) - (Number(bEvent?.seq) || 0);
  });
  for (const record of list) {
    const event = isRecord(record) && isRecord(record.event) ? record.event : record;
    if (!isRecord(event) || typeof event.type !== 'string') continue;
    seq = Number(event.seq) || seq + 1;
    const data = isRecord(event.data) ? event.data : {};
    if (event.type === 'turn/start') {
      turn = Number(data.turn) || turn + 1;
      anchoredTurn = true;
      continue;
    }
    if (event.type === 'user/message' && data.source?.kind === 'user') {
      userTurns += 1;
      const explicit = Number(data.turn);
      if (explicit > 0) { turn = explicit; anchoredTurn = true; }
      else if (!anchoredTurn) turn = userTurns;
      continue;
    }
    if (event.type === 'tool/call' || event.type === 'tool/ptc-dispatch-start') {
      const name = String(data.name || 'tool');
      const callId = String(data.callId || data.subCallId || 'call-' + seq);
      const args = asToolArgs(data.arguments ?? data.input ?? '');
      const path = toolPath(args);
      // A nested dispatch has no turn of its own; it belongs to the run_code
      // call that fanned it out. Prefer explicit turn data when the host has it.
      const parent = calls.get(String(data.parentCallId || data.rootCallId || ''));
      const explicitTurn = Number(data.turn);
      const callTurn = explicitTurn > 0 ? explicitTurn : parent !== undefined ? parent.turn : turn;
      if (explicitTurn > 0) { turn = explicitTurn; anchoredTurn = true; }
      calls.set(callId, { id: callId, name, args, path, turn: callTurn, seq, running: true });
      if (SHELL_MUTATING_TOOLS.has(name)) unknown.push({ name, turn: callTurn, seq, path });
      continue;
    }
    const isPtcResult = event.type === 'tool/ptc-dispatch';
    if (event.type !== 'tool/result' && !isPtcResult) continue;
    let callId = '';
    let isError = false;
    let content = '';
    if (isPtcResult) {
      callId = String(data.subCallId || data.callId || '');
      isError = data.isError === true;
      content = Array.isArray(data.content)
        ? data.content.map(part => (isRecord(part) && typeof part.text === 'string' ? part.text : '')).join('')
        : '';
    } else {
      const message = isRecord(data.message) ? data.message : {};
      const source = isRecord(message.source) ? message.source : {};
      callId = String(data.callId || message.toolCallId || source.callId || '');
      isError = message.isError === true || data.error !== undefined;
      content = Array.isArray(message.content)
        ? message.content.map(part => (isRecord(part) && typeof part.text === 'string' ? part.text : '')).join('')
        : '';
    }
    const call = calls.get(callId);
    if (call === undefined) continue;
    call.running = false;
    if (isError) continue;
    if ((call.name === 'read_file' || call.name === 'read') && call.path !== '') {
      const text = readContentFromResult(content);
      if (text !== null) known.set(call.path, text);
      continue;
    }
    const patchText = String(call.args.patch ?? call.args.diff ?? call.args.input ?? '');
    // apply_patch carries its paths in the patch body: a path gate here would
    // drop every patch edit before the block parser ever saw it.
    if (call.name === 'apply_patch') {
      if (patchText === '') continue;
    } else if (!FILE_MUTATING_TOOLS.has(call.name) || call.path === '') continue;
    const before = known.get(call.path);
    const details = [];
    if (call.name === 'write') {
      const contentText = String(call.args.content ?? call.args.text ?? '');
      details.push({
        path: call.path,
        kind: 'write',
        oldText: typeof before === 'string' ? before : null,
        newText: contentText,
      });
      known.set(call.path, contentText);
    } else if (call.name === 'edit' || call.name === 'str_replace_editor') {
      const command = String(call.args.command || '');
      if (command === 'view') continue;
      if (command === 'create') {
        const contentText = String(call.args.file_text ?? call.args.content ?? '');
        details.push({ path: call.path, kind: 'write', oldText: typeof before === 'string' ? before : null, newText: contentText });
        known.set(call.path, contentText);
      } else {
        let oldStr = String(call.args.old_string ?? call.args.old_str ?? '');
        let newStr = String(call.args.new_string ?? call.args.new_str ?? '');
        let all = call.args.replace_all === true;
        if (call.args.command !== undefined) all = false;
        if (command === 'insert') { oldStr = ''; newStr = String(call.args.new_str ?? call.args.insert_text ?? ''); }
        details.push({ path: call.path, kind: 'edit', oldText: oldStr, newText: newStr, all });
        if (oldStr !== '') {
          const next = applyKnownEdit(before, oldStr, newStr, all);
          if (next !== null) known.set(call.path, next);
          else known.delete(call.path);
        } else {
          known.delete(call.path);
        }
      }
    } else if (call.name === 'apply_patch') {
      const patch = patchText;
      for (const block of parsePatchBlocks(patch)) {
        if (block.kind === 'update') {
          for (const hunk of block.hunks) {
            details.push({ path: block.path, kind: 'patch', oldText: hunk.oldText, newText: hunk.newText });
          }
        } else if (block.kind === 'add') {
          const contentText = block.hunks.flatMap(hunk => hunk.lines.filter(line => line.prefix === '+').map(line => line.text)).join('\n');
          details.push({ path: block.path, kind: 'add', oldText: null, newText: contentText });
        } else {
          details.push({ path: block.path, kind: 'delete', oldText: null, newText: null, reason: '会话日志没有保存被删除文件的内容' });
        }
        known.delete(block.path);
      }
    }
    for (const detail of details) {
      const oldCapped = capChangeText(detail.oldText === null || detail.oldText === undefined ? '' : detail.oldText);
      const newCapped = capChangeText(detail.newText === null || detail.newText === undefined ? '' : detail.newText);
      const usable = !oldCapped.truncated && !newCapped.truncated;
      const diff = lineDiff(oldCapped.text, newCapped.text);
      let invert = null;
      let reason = detail.reason || '';
      if (detail.kind === 'edit') {
        if (detail.newText === '') reason = '这一处改动删除了原文，无法安全反解';
        else if (!usable) reason = '改动文本过长，未保留完整内容';
        else invert = { kind: 'replace', path: detail.path, find: newCapped.text, replace: oldCapped.text, all: detail.all === true };
      } else if (detail.kind === 'write') {
        if (detail.oldText === null) reason = '这一轮之前没有读到过这个文件的完整内容，无法还原原文件';
        else if (!usable) reason = '改动文本过长，未保留完整内容';
        else invert = { kind: 'write', path: detail.path, content: oldCapped.text };
      } else if (detail.kind === 'add') {
        // A file this round created inverts to its removal. Writing an empty
        // file back would leave a stray path behind in the workspace.
        invert = { kind: 'delete-file', path: detail.path };
      } else if (detail.kind === 'patch') {
        if (!usable) reason = '补丁文本过长，未保留完整内容';
        else if (detail.newText === '') reason = '补丁只删除了内容，无法安全反解';
        else invert = { kind: 'replace', path: detail.path, find: newCapped.text, replace: oldCapped.text, all: false };
      } else if (detail.kind === 'delete') {
        reason = detail.reason || '会话日志没有保存被删除文件的内容';
      }
      changes.push({
        callId: call.id,
        tool: call.name,
        turn,
        seq,
        path: detail.path,
        kind: detail.kind,
        oldText: oldCapped.text,
        newText: newCapped.text,
        truncated: oldCapped.truncated || newCapped.truncated,
        diff,
        added: diff.added,
        removed: diff.removed,
        invert,
        invertible: invert !== null,
        reason,
      });
    }
  }
  const open = [...calls.values()].filter(call => call.running);
  for (const call of open) {
    if (SHELL_MUTATING_TOOLS.has(call.name)) unknown.push({ name: call.name, turn: call.turn, seq: call.seq, path: call.path });
  }
  return { changes, unknown, calls: [...calls.values()] };
}


/** Copy turn views with their own changes attached, ready for the tree. */
function attachRoundChanges(turns, changeLog) {
  const list = Array.isArray(turns) ? turns : [];
  const changes = Array.isArray(changeLog) ? changeLog : [];
  const byTurn = new Map();
  for (const change of changes) {
    const bucket = byTurn.get(change.turn);
    if (bucket === undefined) byTurn.set(change.turn, [change]);
    else bucket.push(change);
  }
  return list.map(turn => {
    const owned = (byTurn.get(turn.index) || []).map(change => ({
      callId: change.callId,
      path: change.path,
      kind: change.kind,
      tool: change.tool,
      turn: change.turn,
      seq: change.seq,
      added: change.added,
      removed: change.removed,
      diff: change.diff,
      truncated: change.truncated,
      invert: change.invert,
      invertible: change.invertible,
      reason: change.reason,
    }));
    const summary = summarizeChanges(owned);
    const chain = Array.isArray(turn.chain) ? turn.chain.map(step => {
      const match = (byTurn.get(turn.index) || []).find(change => change.callId === step.id);
      return match === undefined ? step : { ...step, change: { path: match.path, added: match.added, removed: match.removed, kind: match.kind } };
    }) : [];
    return { ...turn, chain, changes: owned, diff: summary };
  });
}

/**
 * Fold the host's per-turn workspace summaries into the tree rows. Those
 * summaries are the authoritative file list: they cover git snapshot deltas and
 * shell edits the tool-argument parser can never see. Tool changes that already
 * carry an inverse operation keep it; observed-only files stay visible but are
 * marked as not automatically revertible.
 */
function attachWorkspaceSummaries(turns, summaries) {
  const list = Array.isArray(turns) ? turns : [];
  const lookup = summaries instanceof Map ? summaries : null;
  return list.map(turn => {
    const summary = lookup !== null ? lookup.get(turn.index) : (summaries && summaries[turn.index]);
    if (!isRecord(summary)) return turn;
    const files = Array.isArray(summary.files) ? summary.files : [];
    const previous = Array.isArray(turn.changes) ? turn.changes : [];
    const known = new Map(previous.map(change => [change.path, change]));
    const changes = files.slice(0, MAX_ROUND_CHANGES).map((file, index) => {
      const match = known.get(file.path);
      return {
        callId: match ? match.callId : '',
        path: file.path,
        display: typeof file.display === 'string' ? file.display : '',
        kind: match ? match.kind : 'observed',
        tool: match ? match.tool : 'workspace',
        added: Math.max(0, Number(file.added) || 0),
        removed: Math.max(0, Number(file.deleted) || 0),
        diff: match ? match.diff : null,
        truncated: false,
        // Keep the inverse the tool call recorded: the host summary says which
        // files changed, not how to walk them back, so dropping this would make
        // every summarised round look read-only to the rewind planner.
        invert: match ? match.invert : null,
        turn: match ? match.turn : turn.index,
        seq: match ? match.seq : (Number(summary.seq) || 0),
        invertible: match ? match.invertible === true : false,
        reason: match ? (match.reason || '') : (file.oversized === true ? '文件过大，未保留行级比较' : file.binary === true ? '二进制文件，未保留行级比较' : '这一处改动来自命令或脚本，只能查看差异，不能自动反解'),
        workspaceSeq: Number(summary.seq) || 0,
        index,
      };
    });
    // A tool invocation can rewrite a file the host summary does not list (a path
    // outside the watched workspace, for example). Keep those recorded inverse
    // operations instead of silently dropping the only way to undo them.
    const listed = new Set(changes.map(change => change.path));
    for (const change of previous) {
      if (changes.length >= MAX_ROUND_CHANGES) break;
      if (listed.has(change.path)) continue;
      listed.add(change.path);
      changes.push({ ...change, workspaceSeq: Number(summary.seq) || 0, index: changes.length });
    }
    const totalAdded = Math.max(0, Number(summary.added) || 0);
    const totalRemoved = Math.max(0, Number(summary.deleted) || 0);
    const totalFiles = Math.max(changes.length, Number(summary.total) || 0);
    return {
      ...turn,
      changes,
      diff: {
        added: totalAdded,
        removed: totalRemoved,
        files: totalFiles,
        paths: files.slice(0, 6).map(file => file.path),
      },
      workspace: {
        seq: Number(summary.seq) || 0,
        total: totalFiles,
        added: totalAdded,
        removed: totalRemoved,
        cwd: typeof summary.cwd === 'string' ? summary.cwd : '',
      },
    };
  });
}

/**
 * What a revert to the end of one round would do: every invertible change made
 * after that round, newest first, plus the files involved and the calls whose
 * effect cannot be known. Ordered so applying the ops in sequence walks the
 * working tree backwards.
 */
function planRevert(turns, changeLog, cutIndex, options = {}) {
  const rounds = Array.isArray(turns) ? turns : [];
  const changes = Array.isArray(changeLog) ? changeLog : [];
  const index = Number(cutIndex) || 0;
  const target = rounds.find(turn => Number(turn.index) === index) || null;
  const cutSeq = target !== null ? Number(target.lastSeq) || 0 : 0;
  const later = changes.filter(change => Number(change.turn) > index || (Number(change.turn) === index && Number(change.seq) > cutSeq));
  const files = new Map();
  const ops = [];
  const skipped = [];
  const blocked = new Set();
  for (let position = later.length - 1; position >= 0; position -= 1) {
    const change = later[position];
    const entry = files.get(change.path) || { path: change.path, added: 0, removed: 0, ops: 0, revertible: true, reason: '' };
    entry.added += Math.max(0, Number(change.added) || 0);
    entry.removed += Math.max(0, Number(change.removed) || 0);
    entry.ops += 1;
    files.set(change.path, entry);
    if (change.invert !== null && change.invert !== undefined) {
      if (ops.length < MAX_REVERT_OPS) ops.push(change.invert);
      else {
        entry.revertible = false;
        // The inverse chain for this file is incomplete, so applying the part
        // that fit under the cap would restore a wrong intermediate state.
        blocked.add(change.path);
        skipped.push({ path: change.path, reason: '超出回退操作上限', turn: change.turn });
      }
    } else {
      entry.revertible = false;
      entry.reason = change.reason || '无法反解';
      // A file with any unknown edit cannot be restored to the exact state of
      // the chosen round. Applying only its known inverses would leave a
      // plausible-looking but wrong file, so the whole path is left untouched.
      blocked.add(change.path);
      skipped.push({ path: change.path, reason: change.reason || '无法反解', turn: change.turn });
    }
  }
  const safeOps = ops.filter(op => !blocked.has(op.path));
  for (const path of blocked) {
    const entry = files.get(path);
    if (entry !== undefined) entry.revertible = false;
  }
  const unknown = (Array.isArray(options.unknown) ? options.unknown : []).filter(call => Number(call.turn) > index || (Number(call.turn) === index && Number(call.seq) > cutSeq));
  const warnings = [];
  if (unknown.length > 0) {
    const names = [...new Set(unknown.map(call => call.name))];
    warnings.push('这一轮之后还有 ' + unknown.length + ' 次命令 / 脚本调用（' + names.join('、') + '），它们也可能改过文件，无法自动回退。');
  }
  if (ops.length >= MAX_REVERT_OPS) warnings.push('回退操作超过 ' + MAX_REVERT_OPS + ' 个，只保留了最近的这些。');
  for (const item of files.values()) {
    if (!item.revertible && item.reason === '') item.reason = '部分改动无法反解';
  }
  return {
    cutIndex: index,
    cutSeq,
    target,
    ops: safeOps,
    files: [...files.values()],
    skipped,
    unknown,
    warnings,
    revertible: safeOps.length > 0,
  };
}

/** Column count for a split grid, honouring the user's fixed choice. */
function splitColumns(count, preference = 0) {
  const total = Math.max(1, Math.min(6, Math.floor(Number(count) || 1)));
  const fixed = Number(preference);
  if (fixed === 2 || fixed === 3) return fixed;
  if (total <= 1) return 1;
  if (total === 2) return 2;
  if (total === 3) return 3;
  if (total === 4) return 2;
  return 3;
}

/**
 * Share of one axis each split track gets. The user drags the dividers, so the
 * grid stores ratios rather than pixels: the same layout then survives a resize,
 * a different pane count or a reload without measuring anything.
 *
 * A stored list that does not describe exactly `count` tracks is discarded in
 * favour of equal shares — a stale list from another pane count would otherwise
 * squeeze the new panes into the wrong columns.
 */
function normalizeSplitRatios(value, count) {
  const tracks = Math.max(1, Math.min(6, Math.floor(Number(count) || 1)));
  const list = Array.isArray(value) ? value : [];
  const equal = new Array(tracks).fill(1 / tracks);
  if (list.length !== tracks) return equal;
  const shares = list.map(item => Number(item));
  if (shares.some(share => !Number.isFinite(share) || share <= 0)) return equal;
  const total = shares.reduce((sum, share) => sum + share, 0);
  if (!(total > 0)) return equal;
  return shares.map(share => share / total);
}

/** Smallest share one track keeps while dragging; the rest of the axis floats. */
const SPLIT_TRACK_MIN = 0.12;

/**
 * Move the divider at `index` by `delta` (a fraction of the axis). Only the two
 * neighbouring tracks change, the pair keeps its combined share, and neither
 * side may shrink below the minimum, so a drag can never make a pane disappear.
 */
function resizeSplitRatios(value, count, index, delta) {
  const tracks = Math.max(1, Math.min(6, Math.floor(Number(count) || 1)));
  const ratios = normalizeSplitRatios(value, tracks);
  const at = Math.floor(Number(index));
  if (at < 0 || at >= tracks - 1) return ratios;
  const pair = ratios[at] + ratios[at + 1];
  const min = Math.min(SPLIT_TRACK_MIN, pair / 2);
  const next = Math.max(min, Math.min(pair - min, ratios[at] + (Number(delta) || 0)));
  const out = ratios.slice();
  out[at] = next;
  out[at + 1] = pair - next;
  return out;
}

/** True when every track is the same width, i.e. the user has not customised. */
function splitRatiosAreEven(value, count) {
  const tracks = Math.max(1, Math.min(6, Math.floor(Number(count) || 1)));
  const ratios = normalizeSplitRatios(value, tracks);
  return ratios.every(share => Math.abs(share - 1 / tracks) < 0.002);
}

/** Move one item to a new index, keeping the rest in order. */
function moveInList(list, id, toIndex) {
  const items = Array.isArray(list) ? list.slice() : [];
  const from = items.indexOf(id);
  if (from === -1) return items;
  const target = Math.max(0, Math.min(items.length - 1, Math.floor(Number(toIndex) || 0)));
  if (from === target) return items;
  items.splice(from, 1);
  items.splice(target, 0, id);
  return items;
}

/** Short mark for a session tab: two CJK characters or two Latin initials. */
function sessionMark(title) {
  const words = String(title || '会话').match(/[\p{L}\p{N}]+/gu) || ['会话'];
  const latin = words.filter(word => /^[a-z][a-z0-9]*$/i.test(word));
  if (latin.length > 1 && /^[a-z]/i.test(String(title || ''))) return latin.slice(0, 2).map(word => word[0]).join('').toUpperCase();
  return Array.from(words.join('')).slice(0, 2).join('');
}

function clampDays(value, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) return fallback;
  return Math.max(1, Math.min(3650, Math.round(number)));
}

/** Normalize the auto-archive policy; a month is the default both ways. */
function normalizeArchivePolicy(value) {
  const source = isRecord(value) ? value : {};
  return {
    enabled: source.enabled !== false,
    archiveAfterDays: clampDays(source.archiveAfterDays, 30),
    deleteAfterDays: clampDays(source.deleteAfterDays, 30),
    protectPinned: source.protectPinned !== false,
  };
}

/** Sessions the policy would archive right now. */
function archiveCandidates(entries, policy, now = Date.now(), options = {}) {
  const rules = normalizeArchivePolicy(policy);
  const protectedIds = new Set(Array.isArray(options.protected) ? options.protected : []);
  const cutoff = Number(now) - rules.archiveAfterDays * 24 * 60 * 60 * 1000;
  return (Array.isArray(entries) ? entries : []).filter(entry => {
    if (!isRecord(entry) || typeof entry.id !== 'string' || entry.id === '') return false;
    if (entry.archived === true || entry.running === true || entry.blank === true) return false;
    if (protectedIds.has(entry.id)) return false;
    if (rules.protectPinned && entry.pinned === true) return false;
    const updatedAt = Number(entry.updatedAt) || 0;
    return updatedAt > 0 && updatedAt < cutoff;
  });
}

/** Archived sessions whose retention window has run out. */
function deleteCandidates(entries, archivedAt, policy, now = Date.now(), options = {}) {
  const rules = normalizeArchivePolicy(policy);
  const protectedIds = new Set(Array.isArray(options.protected) ? options.protected : []);
  // The stored pin list, not only the projected flag: an archived row always
  // reads pinned:false, yet its pin record is exactly what proves the reader
  // meant to keep the session when it comes back.
  const pinnedIds = new Set(Array.isArray(options.pinned) ? options.pinned : []);
  const cutoff = Number(now) - rules.deleteAfterDays * 24 * 60 * 60 * 1000;
  const stamps = isRecord(archivedAt) ? archivedAt : {};
  return (Array.isArray(entries) ? entries : []).filter(entry => {
    if (!isRecord(entry) || typeof entry.id !== 'string' || entry.id === '') return false;
    if (protectedIds.has(entry.id)) return false;
    if (rules.protectPinned && (entry.pinned === true || pinnedIds.has(entry.id))) return false;
    const stamp = Number(stamps[entry.id]) || 0;
    return stamp > 0 && stamp < cutoff;
  });
}

/** Days between two timestamps, rounded down, for the policy labels. */
function daysBetween(from, to = Date.now()) {
  const start = Number(from) || 0;
  if (start <= 0) return null;
  return Math.max(0, Math.floor((Number(to) - start) / (24 * 60 * 60 * 1000)));
}

/** Safe JSON read from a Web Storage-like object. */
function readStoredJson(storage, key, fallback) {
  try {
    const raw = storage?.getItem(key);
    if (typeof raw !== 'string' || raw === '') return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

/** Safe JSON write; storage failures are intentionally silent. */
function writeStoredJson(storage, key, value) {
  try {
    storage?.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

/* ---- switch order, state rings and session relay -------------------------- */

/** A tool call past this window turns the light red, here and on every card. */
const RING_STALL_MS = 10 * 60 * 1000;

/** A session is live while it works, or while it waits on the reader. */
function entryIsLive(entry) {
  if (!isRecord(entry)) return false;
  if (entry.running === true) return true;
  return entry.status === 'running' || entry.status === 'tool' || entry.status === 'approval' || entry.status === 'question';
}

/** Waiting on you, or finished and still unreviewed. */
function entryNeedsAttention(entry) {
  if (!isRecord(entry)) return false;
  return entry.status === 'approval' || entry.status === 'question' || entry.unread === true;
}

/**
 * The one state a tab or a dock row paints:
 *   run     working, tool call still inside the safe window (green light)
 *   stalled a tool call that ran past the stall window (red light)
 *   wait    waiting for an approval or an answer (amber light)
 *   review  finished, nobody looked at it yet (amber ring around the card)
 *   idle    nothing to say
 */
function entryRing(entry, options = {}) {
  if (!isRecord(entry)) return 'idle';
  const stallMs = Math.max(60 * 1000, Number(options.stallMs) || RING_STALL_MS);
  const toolMs = Math.max(0, Number(entry.currentTool?.elapsedMs) || 0);
  const busy = entry.running === true || entry.status === 'running' || entry.status === 'tool';
  if (busy && (entry.stalled === true || toolMs >= stallMs)) return 'stalled';
  if (busy) return 'run';
  if (entry.status === 'approval' || entry.status === 'question') return 'wait';
  if (entry.unread === true) return 'review';
  return 'idle';
}

/**
 * The quick-switch order the keyboard gesture and the overlay share: sessions
 * doing something come first (the ones waiting on you on top), then the pinned
 * ones in tab order. Anything else stays out - a switch list is not a history.
 */
function switchOrder(entries, pinOrder) {
  const list = (Array.isArray(entries) ? entries : []).filter(entry => isRecord(entry) && entry.archived !== true);
  const byId = new Map(list.map(entry => [entry.id, entry]));
  const out = [];
  const seen = new Set();
  const active = list
    .filter(entry => entryIsLive(entry) || entryNeedsAttention(entry))
    .sort((left, right) => {
      const rankLeft = entryNeedsAttention(left) ? 0 : 1;
      const rankRight = entryNeedsAttention(right) ? 0 : 1;
      if (rankLeft !== rankRight) return rankLeft - rankRight;
      return (Number(right.updatedAt) || 0) - (Number(left.updatedAt) || 0);
    });
  for (const entry of active) {
    if (seen.has(entry.id)) continue;
    seen.add(entry.id);
    out.push({ entry: entry, pinned: false, active: true });
  }
  for (const id of Array.isArray(pinOrder) ? pinOrder : []) {
    const entry = byId.get(id);
    if (entry === undefined || seen.has(id)) continue;
    seen.add(id);
    out.push({ entry: entry, pinned: true, active: false });
  }
  return out;
}

/** Tab order: everything doing something first, then the pinned tabs as ordered. */
function tabOrderIds(entries, pinOrder) {
  return switchOrder(entries, pinOrder).map(row => row.entry.id);
}

/* ---- relay: hand one session's finished round to the next one ------------- */

const RELAY_MODES = new Set(['self', 'other']);
const RELAY_TRIGGERS = new Set(['done', 'review']);

/** One relay, normalised: what fires it, who receives it and what it carries. */
function normalizeRelay(value, index = 0) {
  const raw = isRecord(value) ? value : {};
  const text = (input, max) => (typeof input === 'string' ? input.slice(0, max) : '');
  const mode = RELAY_MODES.has(raw.mode) ? raw.mode : 'self';
  const trigger = RELAY_TRIGGERS.has(raw.trigger) ? raw.trigger : 'done';
  const model = isRecord(raw.model) && typeof raw.model.model === 'string' && raw.model.model !== ''
    ? {
      provider: text(raw.model.provider, 60),
      model: text(raw.model.model, 120),
      reasoningEffort: text(raw.model.reasoningEffort, 40),
    }
    : null;
  return {
    id: text(raw.id, 60) || 'relay-' + index,
    sourceId: text(raw.sourceId, 120),
    /** 'self' keeps the work in one conversation, 'other' hands it to another. */
    mode: mode,
    targetId: mode === 'other' ? text(raw.targetId, 120) : '',
    /** 'done' fires when a round finishes; 'review' only once you opened it. */
    trigger: trigger,
    /** Let the source model write the receiving prompt from this spec. */
    handoff: raw.handoff === true,
    /** The spec handed to the writing model, or the literal prompt when handoff is off. */
    prompt: typeof raw.prompt === 'string' ? raw.prompt.slice(0, 8000) : '',
    model: model,
    /** One shot: the relay disables itself after a successful delivery. */
    once: raw.once === true,
    enabled: raw.enabled !== false,
    createdAt: Number(raw.createdAt) || 0,
    /** Last round it already handled, so one completion never fires twice. */
    lastTurn: Number(raw.lastTurn) || 0,
    lastRunAt: Number(raw.lastRunAt) || 0,
    lastError: text(raw.lastError, 300),
    /** idle | drafting | delivering | done | error */
    phase: ['drafting', 'delivering', 'done', 'error'].includes(raw.phase) ? raw.phase : 'idle',
  };
}

/** Every relay, de-duplicated by id and stripped of the ones that cannot fire. */
function normalizeRelays(value) {
  const list = Array.isArray(value) ? value : [];
  const out = [];
  const seen = new Set();
  for (const item of list) {
    const relay = normalizeRelay(item, out.length);
    if (relay.sourceId === '' || seen.has(relay.id)) continue;
    if (relay.mode === 'other' && relay.targetId === '') continue;
    seen.add(relay.id);
    out.push(relay);
    if (out.length >= 40) break;
  }
  return out;
}

/** Fill the template slots so one relay serves every session. */
function relayPromptFor(relay, facts = {}) {
  const template = typeof relay?.prompt === 'string' ? relay.prompt : '';
  const values = {
    title: String(facts.title || '上游会话'),
    turn: String(Number(facts.turn) || 0),
    summary: String(facts.summary || ''),
    changed: String(Number(facts.changed) || 0),
    workspace: String(facts.workspace || ''),
  };
  return template.replace(/\{(title|turn|summary|changed|workspace)\}/g, function (match, key) {
    const value = values[key];
    return value === undefined ? match : value;
  }).trim();
}

/** The instruction that makes the source model write the receiver's prompt. */
function relayDraftPrompt(relay, facts = {}) {
  const spec = String(relay?.prompt || '').trim();
  const head = [
    facts.title ? '本会话：' + facts.title : '',
    facts.turn ? '刚结束第 ' + facts.turn + ' 轮' : '',
    facts.workspace ? '工作区：' + facts.workspace : '',
  ].filter(Boolean).join('；');
  const lines = [
    '你现在是接力交接人。只输出下一段可以直接发给接手者的提示词正文，不要解释、不要寒暄、不要代码块围栏。',
    '写之前先看这一轮的实际情况：完成了什么、哪些结论必须传下去、什么还没做完。',
    '规范（必须遵守）：' + (spec === '' ? '让接手者能直接继续干活：目标、已完成、待办、约束、验收方式。' : spec),
  ];
  if (head !== '') lines.unshift(head);
  return lines.join('\n');
}



    // ---- styles -----------------------------------------------------------
/**
 * Session Radar visual system.
 *
 * One CSS string for the radar panel, the overview page, the conversation tree
 * and the settings sheet: data-dense cards, restrained state colour, native
 * product type, one authored motion (the live radar sweep) and full light/dark
 * token support. The session chrome (top tabs, right dock, split board, rewind)
 * lives in workspace-css.mjs.
 */


const RADAR_CSS = `
.dsr-dock, .dsr-dock *, .dsr-page, .dsr-page * { box-sizing: border-box; } .dsr-dock, .dsr-page { font-family: var(--dsw-font-family); }
:root, body { --dsr-accent: var(--dsw-alias-brand-primary); --dsr-green: var(--dsw-alias-state-success-primary); --dsr-amber: var(--dsw-alias-state-warn-primary); /* waiting on you: amber */
  /* "done, nobody looked yet" reads pale yellow, not warning orange - it is an
     invitation, not a problem. Fixed warm gold works in both themes. */
  --dsr-review: #ecd27c; --dsr-red: var(--dsw-alias-state-error-primary); --dsr-line: var(--dsw-alias-border-l2); --dsr-line-soft: var(--dsw-alias-border-l1); --dsr-bg: var(--dsw-alias-bg-layer-1); --dsr-soft: var(--dsw-alias-bg-layer-2); --dsr-text: var(--dsw-alias-label-primary); --dsr-secondary: var(--dsw-alias-label-secondary); --dsr-muted: var(--dsw-alias-label-tertiary); --dsr-focus: var(--dsw-focus-ring-color); }
.dsr-scrim { position: fixed; inset: 0; z-index: 58; background: var(--dsw-alias-bg-mask-1); animation: dsr-fade 150ms ease-out; }
.dsr-dock { position: fixed; z-index: 59; top: max(64px, calc(var(--dsh-frame-top-clearance, 0px) + 48px)); right: 14px; bottom: 14px; width: min(430px, calc(100vw - 28px)); display: flex; flex-direction: column; overflow: hidden; border: 1px solid var(--dsr-line); border-radius: 26px; background: var(--dsr-bg); color: var(--dsr-text); box-shadow: var(--dsw-shadow-lv3); animation: dsr-slide-in 200ms cubic-bezier(.2,.8,.2,1); }
.dsr-dock__head { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; padding: 14px 14px 11px 16px; }
.dsr-brand { display: flex; align-items: center; gap: 10px; min-width: 0; }
.dsr-brand__mark { width: 32px; height: 32px; display: grid; place-items: center; border: 1px solid var(--dsr-line); border-radius: 50%; background: transparent; color: var(--dsr-accent); flex: none; }
.dsr-brand__copy { min-width: 0; }
.dsr-brand__title { margin: 0; font: var(--dsw-font-s-strong-14); letter-spacing: -.01em; }
.dsr-brand__sub { margin: 2px 0 0; font: var(--dsw-font-xxxs-11); color: var(--dsr-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dsr-header-actions { display: flex; align-items: center; gap: 2px; flex: none; }
.dsr-icon-btn { width: 28px; height: 28px; padding: 0; border: 0; border-radius: 7px; display: grid; place-items: center; background: transparent; color: var(--dsr-secondary); cursor: pointer; transition: background-color 140ms ease, color 140ms ease; }
.dsr-icon-btn:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsr-text); }
.dsr-icon-btn:active { background: var(--dsw-alias-interactive-bg-active); }
.dsr-icon-btn.is-active { color: var(--dsr-accent); background: color-mix(in srgb, var(--dsr-accent) 10%, transparent); }
.dsr-icon-btn.is-danger:hover { color: var(--dsr-red); background: color-mix(in srgb, var(--dsr-red) 10%, transparent); }
.dsr-icon-btn:disabled { opacity: .4; cursor: default; }
.dsr-stats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); border-top: 1px solid var(--dsr-line-soft); border-bottom: 1px solid var(--dsr-line); }
.dsr-stat { min-width: 0; padding: 8px 12px 9px; border-right: 1px solid var(--dsr-line-soft); background: transparent; text-align: left; }
.dsr-stat:last-child { border-right: 0; }
.dsr-stat--button { cursor: pointer; }
.dsr-stat--button:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dsr-stat__value { display: block; font: var(--dsw-font-s-strong-14); font-variant-numeric: tabular-nums; line-height: 18px; }
.dsr-stat__label { display: block; margin-top: 1px; font: var(--dsw-font-xxxs-11); color: var(--dsr-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dsr-tabs { display: flex; align-items: center; gap: 18px; padding: 0 16px; border-bottom: 1px solid var(--dsr-line); flex: none; }
.dsr-tab { position: relative; height: 35px; padding: 0; border: 0; background: transparent; color: var(--dsr-muted); font: var(--dsw-font-xs-13); cursor: pointer; }
.dsr-page__views .dsr-tab:hover { color: var(--dsr-text); }
.dsr-page__views .dsr-tab.is-active { color: var(--dsr-text); font-weight: 600; }
.dsr-tab.is-active::after { content: ""; position: absolute; left: 0; right: 0; bottom: -1px; height: 2px; border-radius: 2px 2px 0 0; background: var(--dsr-accent); }
.dsr-tab__count { margin-left: 4px; color: var(--dsr-muted); font-variant-numeric: tabular-nums; font-weight: 400; }
.dsr-searchrow { display: flex; align-items: center; gap: 6px; padding: 10px 12px 8px; flex: none; }
.dsr-search { min-width: 0; flex: 1; display: flex; align-items: center; gap: 6px; height: 31px; padding: 0 9px; border: 1px solid transparent; border-radius: 8px; background: var(--dsr-soft); color: var(--dsr-muted); transition: border-color 140ms ease, background-color 140ms ease; }
.dsr-search:focus-within { border-color: var(--dsr-focus); background: var(--dsr-bg); }
.dsr-search input { min-width: 0; flex: 1; border: 0; outline: 0; background: transparent; color: var(--dsr-text); font: var(--dsw-font-xs-13); }
.dsr-search input::placeholder { color: var(--dsr-muted); }
.dsr-search input { caret-color: var(--dsr-accent); }
.dsr-dock ::selection, .dsr-page ::selection { background: color-mix(in srgb, var(--dsr-accent) 22%, transparent); color: var(--dsr-text); }
.dsr-search button { width: 18px; height: 18px; padding: 0; border: 0; background: transparent; color: var(--dsr-muted); display: grid; place-items: center; cursor: pointer; }
.dsr-search button:hover { color: var(--dsr-text); }
.dsr-scroll { min-height: 0; flex: 1; overflow: auto; overscroll-behavior: contain; scrollbar-color: var(--dsw-alias-scrollbar-bg-l2) transparent; }
.dsr-scroll::-webkit-scrollbar { width: 8px; height: 8px; }
.dsr-scroll::-webkit-scrollbar-thumb { background: var(--dsw-alias-scrollbar-bg-l2); border-radius: 8px; border: 2px solid transparent; background-clip: padding-box; }
.dsr-scroll::-webkit-scrollbar-thumb:hover { background: var(--dsw-alias-scrollbar-hover-l2); background-clip: padding-box; }
.dsr-section { border-bottom: 1px solid var(--dsr-line); }
.dsr-section:last-child { border-bottom: 0; }
.dsr-section__head { display: flex; align-items: center; justify-content: space-between; padding: 13px 16px 7px; }
.dsr-section__title { margin: 0; font: var(--dsw-font-xxxs-strong-11); letter-spacing: .06em; color: var(--dsr-muted); }
.dsr-section__count { font: var(--dsw-font-xxxs-11); color: var(--dsr-muted); font-variant-numeric: tabular-nums; }
.dsr-session-row { position: relative; display: flex; align-items: stretch; border-top: 1px solid var(--dsr-line-soft); transition: background-color 140ms ease; }
.dsr-session-row:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dsr-session-row.is-selected { background: color-mix(in srgb, var(--dsr-accent) 7%, var(--dsr-bg)); }
.dsr-row-main { min-width: 0; flex: 1; display: flex; gap: 9px; padding: 11px 8px 10px 15px; border: 0; background: transparent; color: inherit; text-align: left; cursor: pointer; }
.dsr-dot { width: 7px; height: 7px; margin-top: 6px; flex: none; border-radius: 50%; background: var(--dsr-muted); box-shadow: 0 0 0 3px transparent; }
.dsr-session-row[data-tone="running"] .dsr-dot, .dsr-session-row[data-tone="tool"] .dsr-dot { background: var(--dsr-green); box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsr-green) 14%, transparent); animation: dsr-pulse 2s ease-out infinite; }
.dsr-session-row[data-tone="tool"] .dsr-dot { background: var(--dsr-accent); box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsr-accent) 14%, transparent); }
.dsr-session-row[data-tone="approval"] .dsr-dot, .dsr-session-row[data-tone="question"] .dsr-dot { background: var(--dsr-amber); box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsr-amber) 14%, transparent); }
.dsr-session-row[data-tone="done"] .dsr-dot { background: var(--dsr-green); }
.dsr-session-row[data-tone="migration"] .dsr-dot { background: var(--dsr-amber); }
.dsr-row-body { min-width: 0; flex: 1; }
.dsr-row-top { display: flex; align-items: center; gap: 7px; min-width: 0; }
.dsr-row-title { min-width: 0; flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: var(--dsw-font-xs-strong-13); }
.dsr-row-top .dsr-badge { flex: none; }
.dsr-row-meta { display: flex; align-items: center; gap: 5px; min-width: 0; margin-top: 2px; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); white-space: nowrap; overflow: hidden; }
.dsr-row-meta span { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.dsr-row-meta .sep { color: var(--dsr-line); flex: none; }
.dsr-row-live { display: flex; align-items: center; gap: 5px; min-width: 0; margin-top: 7px; font: var(--dsw-font-xxs-12); color: var(--dsr-secondary); }
.dsr-row-live .dsr-tool-glyph { color: var(--dsr-accent); }
.dsr-live-label { flex: none; font-weight: 550; color: var(--dsr-text); }
.dsr-live-detail { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--dsr-secondary); }
.dsr-live-elapsed { flex: none; margin-left: auto; color: var(--dsr-muted); font-variant-numeric: tabular-nums; font: var(--dsw-font-xxxs-11); }
.dsr-row-bottom { display: flex; align-items: center; gap: 9px; margin-top: 7px; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); font-variant-numeric: tabular-nums; white-space: nowrap; }
.dsr-metric { display: inline-flex; align-items: center; gap: 3px; }
.dsr-metric strong { font-weight: 600; color: var(--dsr-secondary); }
.dsr-metric .dsr-mini-bar { width: 34px; height: 3px; border-radius: 2px; background: var(--dsr-line); overflow: hidden; }
.dsr-mini-bar > i { display: block; height: 100%; background: var(--dsr-accent); border-radius: 2px; }
.dsr-progress { height: 2px; margin-top: 8px; border-radius: 2px; background: var(--dsr-line); overflow: hidden; }
.dsr-progress__fill { height: 100%; border-radius: 2px; background: var(--dsr-accent); transition: width 300ms ease; }
.dsr-progress.is-busy .dsr-progress__fill { width: 34%; animation: dsr-indeterminate 1.5s ease-in-out infinite; }
.dsr-row-actions { display: flex; align-items: flex-start; gap: 1px; padding: 8px 7px 0 0; }
.dsr-row-actions .dsr-icon-btn { width: 25px; height: 25px; }
.dsr-row-actions .dsr-icon-btn[aria-pressed="true"] { color: var(--dsr-accent); }
.dsr-session-row.is-compact .dsr-row-main { padding-top: 9px; padding-bottom: 8px; }
.dsr-session-row.is-compact .dsr-row-live, .dsr-session-row.is-compact .dsr-progress { display: none; }
.dsr-session-row.is-compact .dsr-row-bottom { margin-top: 3px; }
.dsr-empty { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 7px; padding: 30px 26px 28px; text-align: center; }
.dsr-empty__icon { width: 34px; height: 34px; display: grid; place-items: center; color: var(--dsr-muted); border: 1px solid var(--dsr-line); border-radius: 11px; }
.dsr-empty__title { margin: 3px 0 0; font: var(--dsw-font-s-strong-14); }
.dsr-empty__text { max-width: 290px; margin: 0; color: var(--dsr-muted); font: var(--dsw-font-xxs-12); line-height: 18px; }
.dsr-empty__actions { display: flex; gap: 6px; margin-top: 4px; }
.dsr-empty__actions .dsr-button { flex: 0 0 auto; }
.dsr-banner { display: flex; align-items: flex-start; gap: 7px; margin: 8px 12px 0; padding: 8px 9px; border: 1px solid var(--dsr-line); border-radius: 8px; background: var(--dsr-soft); color: var(--dsr-secondary); font: var(--dsw-font-xxxs-11); line-height: 16px; }
.dsr-banner svg { flex: none; margin-top: 1px; color: var(--dsr-amber); }
.dsr-banner.is-error svg { color: var(--dsr-red); }
.dsr-banner__action { margin-left: auto; padding: 0; border: 0; background: transparent; color: var(--dsr-accent); font: inherit; font-weight: 600; cursor: pointer; }
.dsr-footer__status { display: inline-flex; align-items: center; gap: 5px; min-width: 0; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dsr-footer__status .dsr-dot { width: 5px; height: 5px; margin: 0; }
.dsr-footer__status.is-live .dsr-dot { background: var(--dsr-green); }
.dsr-footer__status.is-reconnecting .dsr-dot { background: var(--dsr-amber); animation: dsr-pulse 1.2s ease-out infinite; }
.dsr-badge { display: inline-flex; align-items: center; height: 16px; padding: 0 5px; border: 1px solid var(--dsr-line); border-radius: 4px; color: var(--dsr-muted); font: var(--dsw-font-xxxs-strong-11); font-weight: 500; white-space: nowrap; }
.dsr-badge.is-accent { color: var(--dsr-accent); border-color: color-mix(in srgb, var(--dsr-accent) 30%, var(--dsr-line)); }
.dsr-badge.is-warn { color: var(--dsr-amber); border-color: color-mix(in srgb, var(--dsr-amber) 30%, var(--dsr-line)); }
.dsr-badge.is-green { color: var(--dsr-green); border-color: color-mix(in srgb, var(--dsr-green) 30%, var(--dsr-line)); }
.dsr-tool-glyph { width: 14px; height: 14px; display: inline-grid; place-items: center; flex: none; }
.dsr-detail { display: flex; flex-direction: column; min-height: 0; height: 100%; }
.dsr-dock > .dsr-detail { flex: 1; height: auto; }
.dsr-detail__head { display: flex; align-items: center; gap: 7px; padding: 9px 10px 8px 8px; border-bottom: 1px solid var(--dsr-line); flex: none; }
.dsr-detail__headcopy { min-width: 0; flex: 1; }
.dsr-detail__title { margin: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: var(--dsw-font-s-strong-14); }
.dsr-detail__sub { display: flex; align-items: center; gap: 5px; margin-top: 2px; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); white-space: nowrap; overflow: hidden; }
.dsr-detail__body { min-height: 0; flex: 1; overflow: auto; padding: 0 16px 24px; scrollbar-color: var(--dsw-alias-scrollbar-bg-l2) transparent; }
.dsr-detail__body::-webkit-scrollbar { width: 8px; }
.dsr-detail__body::-webkit-scrollbar-thumb { background: var(--dsw-alias-scrollbar-bg-l2); border-radius: 8px; border: 2px solid transparent; background-clip: padding-box; }
.dsr-detail__section { padding: 15px 0; border-bottom: 1px solid var(--dsr-line-soft); }
.dsr-detail__section:last-child { border-bottom: 0; }
.dsr-detail__section-head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; margin-bottom: 9px; }
.dsr-detail__section-title { margin: 0; font: var(--dsw-font-xxxs-strong-11); letter-spacing: .06em; color: var(--dsr-muted); }
.dsr-detail__section-meta { color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); font-variant-numeric: tabular-nums; }
.dsr-detail-stats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); border: 1px solid var(--dsr-line); border-radius: 9px; overflow: hidden; }
.dsr-dstat { min-width: 0; padding: 9px 10px 10px; border-right: 1px solid var(--dsr-line-soft); border-bottom: 1px solid var(--dsr-line-soft); }
.dsr-dstat:nth-child(3n) { border-right: 0; }
.dsr-dstat:nth-child(n+4) { border-bottom: 0; }
@media (max-width: 360px) {
 .dsr-detail-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); } .dsr-dstat:nth-child(3n) { border-right: 1px solid var(--dsr-line-soft); } .dsr-dstat:nth-child(2n) { border-right: 0; } .dsr-dstat:nth-child(n+4) { border-bottom: 1px solid var(--dsr-line-soft); } .dsr-dstat:nth-child(n+5) { border-bottom: 0; }
}

.dsr-dstat__value { display: flex; align-items: baseline; gap: 3px; margin-top: 3px; font: var(--dsw-font-s-strong-14); font-variant-numeric: tabular-nums; }
.dsr-dstat__value small { color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); font-weight: 400; }
.dsr-meter { height: 3px; margin-top: 6px; border-radius: 3px; background: var(--dsr-line); overflow: hidden; }
.dsr-meter > i { display: block; height: 100%; border-radius: 3px; background: var(--dsr-accent); }
.dsr-meter > i.is-warn { background: var(--dsr-amber); }
.dsr-current { border: 1px solid var(--dsr-line); border-radius: 9px; background: var(--dsr-soft); padding: 10px 11px; }
.dsr-current__label { font: var(--dsw-font-xs-strong-13); }
.dsr-current__detail { margin-top: 4px; color: var(--dsr-secondary); font: var(--dsw-font-xxs-12); line-height: 17px; overflow-wrap: anywhere; }
.dsr-current__meta { display: flex; align-items: center; gap: 8px; margin-top: 7px; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); font-variant-numeric: tabular-nums; }
.dsr-plan { display: flex; flex-direction: column; gap: 0; }
.dsr-file-row { display: flex; align-items: center; gap: 8px; width: 100%; padding: 7px 0; border: 0; border-bottom: 1px solid var(--dsr-line-soft); background: transparent; color: inherit; text-align: left; cursor: pointer; }
.dsr-file-row:last-child { border-bottom: 0; }
.dsr-file-path { display: block; margin-top: 1px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-detail__actions { display: flex; gap: 6px; align-items: center; padding: 10px 12px 12px; border-top: 1px solid var(--dsr-line); flex: none; background: var(--dsr-bg); }
.dsr-button { height: 30px; padding: 0 12px; border: 1px solid var(--dsr-line); border-radius: 7px; background: var(--dsr-bg); color: var(--dsr-text); font: var(--dsw-font-xxs-12); font-weight: 550; cursor: pointer; display: inline-flex; align-items: center; gap: 5px; white-space: nowrap; }
.dsr-button:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dsr-button--primary { background: var(--dsw-alias-button-primary-fill); border-color: var(--dsw-alias-button-primary-fill); color: var(--dsw-alias-label-primary-inverted); flex: 1; justify-content: center; }
.dsr-button--primary:hover { background: var(--dsw-alias-button-primary-hover); }
.dsr-button--danger { color: var(--dsr-red); border-color: color-mix(in srgb, var(--dsr-red) 30%, var(--dsr-line)); }
.dsr-button--danger:hover { background: color-mix(in srgb, var(--dsr-red) 9%, transparent); }
.dsr-button--ghost { border-color: transparent; background: transparent; color: var(--dsr-secondary); }
.dsr-button--ghost:hover { color: var(--dsr-text); }
.dsr-button:disabled { opacity: .45; cursor: default; }
.dsr-inline-form { display: flex; gap: 5px; align-items: center; width: 100%; }
.dsr-inline-form input { min-width: 0; flex: 1; height: 30px; padding: 0 8px; border: 1px solid var(--dsr-focus); border-radius: 6px; background: var(--dsr-bg); color: var(--dsr-text); font: var(--dsw-font-xxs-12); outline: 0; }
.dsr-prefs { position: relative; }
.dsr-prefs__menu { position: absolute; right: 0; top: 34px; bottom: auto; z-index: 4; width: 244px; padding: 6px; border: 1px solid var(--dsr-line); border-radius: 11px; background: var(--dsr-bg); box-shadow: var(--dsw-shadow-lv3); }
.dsr-page .dsr-prefs__menu { top: 34px; bottom: auto; }
.dsr-page { height: 100%; min-height: 0; display: flex; flex-direction: column; overflow: hidden; background: var(--dsw-alias-bg-base); color: var(--dsr-text); container-type: inline-size; container-name: dsr-page; }
.dsr-page__head { display: flex; align-items: flex-start; justify-content: space-between; gap: 18px; padding: 24px 28px 16px; flex: none; }
.dsr-page__heading { display: flex; align-items: center; gap: 12px; min-width: 0; }
.dsr-page__mark { width: 36px; height: 36px; display: grid; place-items: center; border: 1px solid var(--dsr-line); border-radius: 11px; background: var(--dsr-soft); color: var(--dsr-accent); flex: none; }
.dsr-page__title { margin: 0; font: var(--dsw-font-l-20); letter-spacing: -.02em; }
.dsr-page__sub { margin: 3px 0 0; color: var(--dsr-muted); font: var(--dsw-font-xxs-12); }
.dsr-page__toolbar { display: flex; align-items: center; gap: 6px; flex: none; }
.dsr-page__toolbar .dsr-search { width: 230px; }
.dsr-page__stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); border-top: 1px solid var(--dsr-line-soft); border-bottom: 1px solid var(--dsr-line); padding: 0 28px; flex: none; }
.dsr-page__stats .dsr-stat { padding: 10px 0; margin-right: 24px; border-right: 0; }
.dsr-page__stats .dsr-stat:last-child { margin-right: 0; }
.dsr-page__stats .dsr-stat__value { font-size: 17px; line-height: 21px; }
.dsr-page__views { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 0 28px; border-bottom: 1px solid var(--dsr-line); flex: none; }
.dsr-page__views .dsr-tabs { padding: 0; border-bottom: 0; gap: 22px; }
.dsr-page__body { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr) minmax(320px, 370px); }
.dsr-page__list { min-width: 0; min-height: 0; overflow: auto; border-right: 1px solid var(--dsr-line); scrollbar-color: var(--dsw-alias-scrollbar-bg-l2) transparent; }
.dsr-page__list::-webkit-scrollbar { width: 9px; }
.dsr-page__list::-webkit-scrollbar-thumb { background: var(--dsw-alias-scrollbar-bg-l2); border-radius: 9px; border: 2px solid transparent; background-clip: padding-box; }
.dsr-page__detail { min-width: 0; min-height: 0; background: var(--dsr-bg); }
.dsr-page__view { padding-bottom: 24px; }
.dsr-page__sectionhead { display: flex; align-items: baseline; justify-content: space-between; padding: 17px 20px 8px; }
.dsr-page__sectionhead h2 { margin: 0; font: var(--dsw-font-xxs-strong-12); color: var(--dsr-secondary); }
.dsr-page__sectionhead span { color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); font-variant-numeric: tabular-nums; }
.dsr-page__empty { padding: 34px 28px 26px; border-top: 1px solid var(--dsr-line-soft); }
.dsr-page .dsr-session-row .dsr-row-main { padding-top: 13px; padding-bottom: 12px; padding-left: 20px; }
.dsr-page .dsr-row-actions { padding-right: 18px; padding-top: 10px; }
.dsr-page .dsr-row-live { margin-top: 8px; }
.dsr-page .dsr-row-bottom { margin-top: 8px; }
.dsr-searchpage { padding: 20px 20px 30px; }
.dsr-searchpage__form { display: flex; align-items: center; gap: 7px; max-width: 640px; }
.dsr-searchpage__form .dsr-search { height: 35px; }
.dsr-searchpage__hint { margin: 8px 0 0; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); line-height: 16px; }
.dsr-searchpage__form .dsr-button--primary { flex: 0 0 auto; }
.dsr-result { display: block; width: 100%; padding: 10px 0; border: 0; border-bottom: 1px solid var(--dsr-line-soft); background: transparent; color: inherit; text-align: left; cursor: pointer; }
.dsr-result:hover .dsr-result__title { color: var(--dsr-accent); }
.dsr-result__title { font: var(--dsw-font-xs-strong-13); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dsr-result__snippet { margin-top: 2px; color: var(--dsr-secondary); font: var(--dsw-font-xxs-12); line-height: 17px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.dsr-result__meta { margin-top: 3px; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-skeleton { display: flex; flex-direction: column; gap: 10px; padding: 16px; }
.dsr-skeleton__row { height: 44px; border: 1px solid var(--dsr-line-soft); border-radius: 8px; background: linear-gradient(90deg, var(--dsr-soft), color-mix(in srgb, var(--dsr-soft) 60%, var(--dsr-line)), var(--dsr-soft)); background-size: 200% 100%; animation: dsr-shimmer 1.4s linear infinite; }
.dsr-sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0,0,0,0); white-space: nowrap; border: 0; }.dsr-button:focus-visible, .dsr-icon-btn:focus-visible, .dsr-tab:focus-visible, .dsr-session-row .dsr-row-main:focus-visible, .dsr-card__main:focus-visible, .dsr-workspace-card:focus-visible, .dsr-history-card__main:focus-visible, .dsr-check:focus-visible, .dsr-file-row:focus-visible, .dsr-result:focus-visible{ outline: 2px solid var(--dsr-focus); outline-offset: 2px; }
@keyframes dsr-slide-in { from { opacity: 0; transform: translateX(13px); } to { opacity: 1; transform: translateX(0); } }
@keyframes dsr-fade { from { opacity: 0; } to { opacity: 1; } }
@keyframes dsr-pulse { 0% { box-shadow: 0 0 0 0 color-mix(in srgb, currentColor 30%, transparent); } 70% { box-shadow: 0 0 0 5px transparent; } 100% { box-shadow: 0 0 0 0 transparent; } }
@keyframes dsr-dot { 0%, 100% { opacity: .3; transform: translateY(0); } 50% { opacity: 1; transform: translateY(-1px); } }
@keyframes dsr-sweep { to { transform: rotate(360deg); } }
@keyframes dsr-indeterminate { 0% { transform: translateX(-110%); } 100% { transform: translateX(330%); } }
@keyframes dsr-shimmer { from { background-position: 200% 0; } to { background-position: -200% 0; } }
.dsr-radar { display: block; overflow: visible; }
.dsr-radar__sweep { transform-origin: 8px 8px; transform: rotate(25deg); }
.dsr-radar.is-active .dsr-radar__sweep { animation: dsr-sweep 4.2s linear infinite; }
.dsr-scrim { background: transparent; animation: none; }
.dsr-page { background: var(--dsw-alias-bg-base); }
.dsr-page__head { align-items: center; padding: 25px 30px 14px; }
.dsr-page__mark { width: 38px; height: 38px; border-radius: 12px; background: color-mix(in srgb, var(--dsr-accent) 8%, var(--dsr-soft)); }
.dsr-page__title { font-size: 21px; line-height: 26px; letter-spacing: -.025em; }
.dsr-page__sub { max-width: 46ch; }
.dsr-page__toolbar { gap: 8px; }
.dsr-page__stats { border-bottom-color: var(--dsr-line-soft); }
.dsr-page__stats .dsr-stat { padding-top: 11px; padding-bottom: 11px; }
.dsr-page__stats .dsr-stat__value { font-size: 18px; line-height: 22px; }
.dsr-page__views { padding-top: 2px; }
.dsr-page__body { grid-template-columns: minmax(0, 1fr); transition: grid-template-columns 180ms ease; }
.dsr-page__body.has-selection { grid-template-columns: minmax(0, 1fr) minmax(340px, 390px); }
.dsr-page__list { border-right: 0; }
.dsr-page__detail { display: none; border-left: 1px solid var(--dsr-line); box-shadow: -10px 0 24px -24px rgba(0, 0, 0, .22); }
.dsr-page__body.has-selection .dsr-page__detail { display: block; }
.dsr-board { padding: 19px 26px 30px; }
.dsr-board__section + .dsr-board__section { margin-top: 28px; }
.dsr-board__head { display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; margin-bottom: 11px; }
.dsr-board__head h2 { margin: 0; font: var(--dsw-font-s-strong-14); font-size: 15px; letter-spacing: -.015em; }
.dsr-board__head p { margin: 3px 0 0; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-board__headmeta { display: flex; align-items: center; gap: 8px; flex: none; }
.dsr-board__count { display: inline-flex; align-items: center; height: 23px; padding: 0 8px; border: 1px solid var(--dsr-line-soft); border-radius: 999px; background: var(--dsr-soft); color: var(--dsr-muted); font: var(--dsw-font-xxxs-strong-11); font-variant-numeric: tabular-nums; white-space: nowrap; }
.dsr-card-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(282px, 1fr)); gap: 12px; align-items: stretch; }
.dsr-card-grid--live { grid-template-columns: repeat(auto-fill, minmax(330px, 1fr)); }
.dsr-card { position: relative; min-width: 0; min-height: 246px; display: flex; flex-direction: column; overflow: hidden; border: 1px solid var(--dsr-line); border-radius: 14px; background: var(--dsr-bg); box-shadow: 0 1px 2px rgba(0, 0, 0, .025), 0 14px 30px -30px rgba(0, 0, 0, .35); transition: transform 160ms ease, border-color 160ms ease, box-shadow 160ms ease; }
.dsr-card::before { content: ""; position: absolute; inset: 0; pointer-events: none; background: radial-gradient(ellipse at 100% 0, color-mix(in srgb, var(--dsr-accent) 8%, transparent), transparent 52%); opacity: .75; }
.dsr-card:hover { transform: translateY(-2px); border-color: color-mix(in srgb, var(--dsr-accent) 26%, var(--dsr-line)); box-shadow: 0 14px 32px -20px rgba(0, 0, 0, .25); }
.dsr-card.is-live { grid-column: span 2; border-color: color-mix(in srgb, var(--dsr-accent) 18%, var(--dsr-line)); }
.dsr-card.is-live::before { background: radial-gradient(ellipse at 100% 0, color-mix(in srgb, var(--dsr-accent) 13%, transparent), transparent 50%), linear-gradient(115deg, transparent 62%, color-mix(in srgb, var(--dsr-accent) 3%, transparent)); }
.dsr-card.is-compact { min-height: 220px; }
.dsr-card.is-compact .dsr-card__main { padding-top: 6px; }
.dsr-card.is-compact .dsr-card__footer { min-height: 34px; }
.dsr-card__head { position: relative; z-index: 1; display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 13px 13px 0 15px; }
.dsr-card__statusline { display: flex; align-items: center; gap: 7px; min-width: 0; }
.dsr-card__status { overflow: hidden; color: var(--dsr-secondary); font: var(--dsw-font-xxxs-strong-11); text-overflow: ellipsis; white-space: nowrap; }
.dsr-card .dsr-dot { width: 7px; height: 7px; margin-top: 0; }
.dsr-card[data-tone="running"] .dsr-dot, .dsr-card[data-tone="tool"] .dsr-dot { background: var(--dsr-green); box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsr-green) 13%, transparent); animation: dsr-pulse 2s ease-out infinite; }
.dsr-card[data-tone="tool"] .dsr-dot { background: var(--dsr-accent); box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsr-accent) 13%, transparent); }
.dsr-card[data-tone="approval"] .dsr-dot, .dsr-card[data-tone="question"] .dsr-dot { background: var(--dsr-amber); box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsr-amber) 13%, transparent); }
.dsr-card[data-tone="done"] .dsr-dot { background: var(--dsr-green); }
.dsr-card[data-tone="migration"] .dsr-dot { background: var(--dsr-amber); }
.dsr-card__headactions { display: flex; gap: 1px; flex: none; }
.dsr-card__main { position: relative; z-index: 1; flex: 1; width: 100%; min-width: 0; display: flex; flex-direction: column; padding: 8px 15px 0; border: 0; background: transparent; color: inherit; text-align: left; cursor: pointer; }
.dsr-card__title { margin: 0; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; font: var(--dsw-font-s-strong-14); line-height: 20px; letter-spacing: -.012em; }
.dsr-card__meta { display: flex; align-items: center; gap: 5px; min-width: 0; margin: 4px 0 0; overflow: hidden; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); white-space: nowrap; }
.dsr-card__meta span { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.dsr-card__meta .sep { flex: none; color: var(--dsr-line); }
.dsr-card__live { display: flex; align-items: center; gap: 6px; min-width: 0; min-height: 31px; margin-top: 10px; padding: 6px 8px; border: 1px solid transparent; border-radius: 8px; background: color-mix(in srgb, var(--dsr-soft) 78%, transparent); color: var(--dsr-secondary); font: var(--dsw-font-xxs-12); }
.dsr-card.is-live .dsr-card__live { border-color: color-mix(in srgb, var(--dsr-accent) 12%, transparent); background: color-mix(in srgb, var(--dsr-accent) 7%, transparent); }
.dsr-card__live .dsr-tool-glyph { flex: none; color: var(--dsr-accent); }
.dsr-card__live-label { flex: none; color: var(--dsr-text); font-weight: 600; }
.dsr-card__live-detail { min-width: 0; flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsr-card__live-time { flex: none; margin-left: auto; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); font-variant-numeric: tabular-nums; }
.dsr-card__progress { margin-top: 8px; }
.dsr-card__todo { display: block; margin-top: 5px; overflow: hidden; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); text-overflow: ellipsis; white-space: nowrap; }
.dsr-card__footer { position: relative; z-index: 1; display: flex; align-items: center; gap: 9px; min-height: 38px; margin-top: 10px; padding: 7px 13px 9px 15px; border-top: 1px solid var(--dsr-line-soft); }
.dsr-card__spacer { flex: 1; }
.dsr-card__enter { display: inline-flex; align-items: center; gap: 3px; padding: 3px 0; border: 0; background: transparent; color: var(--dsr-accent); font: var(--dsw-font-xxxs-strong-11); cursor: pointer; }
.dsr-card__enter:hover { text-decoration: underline; text-underline-offset: 3px; }
.dsr-card__enter:focus-visible, .dsr-workspace-card:focus-visible, .dsr-history-card__main:focus-visible, .dsr-check:focus-visible { outline: 2px solid var(--dsr-focus); outline-offset: 2px; }
.dsr-board__quiet, .dsr-board__hint { display: flex; align-items: center; gap: 9px; min-height: 54px; padding: 11px 13px; border: 1px dashed var(--dsr-line); border-radius: 11px; color: var(--dsr-muted); font: var(--dsw-font-xxs-12); }
.dsr-board__quiet .dsr-radar { color: var(--dsr-accent); flex: none; }
.dsr-board__hint { margin-top: 14px; }
.dsr-board__foot { margin-top: 22px; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-workspace-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(238px, 1fr)); gap: 10px; margin-top: 12px; }
.dsr-workspace-card { position: relative; min-height: 154px; display: flex; flex-direction: column; align-items: stretch; padding: 14px; border: 1px solid var(--dsr-card-edge); border-radius: 14px; background: var(--dsr-card-surface); color: inherit; text-align: left; cursor: pointer; transition: transform 160ms ease, border-color 160ms ease, background-color 160ms ease; }
.dsr-workspace-card:hover { transform: translateY(-2px); border-color: color-mix(in srgb, var(--dsr-accent) 25%, var(--dsr-line)); }
.dsr-workspace-card.is-selected { border-color: color-mix(in srgb, var(--dsr-accent) 42%, var(--dsr-line)); background: color-mix(in srgb, var(--dsr-accent) 5%, var(--dsr-bg)); }
.dsr-workspace-card__head { display: flex; align-items: center; gap: 8px; min-width: 0; }
.dsr-workspace-card__icon { width: 26px; height: 26px; display: grid; place-items: center; border: 1px solid var(--dsr-line-soft); border-radius: 8px; background: var(--dsr-soft); color: var(--dsr-accent); flex: none; }
.dsr-workspace-card__title { min-width: 0; flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: var(--dsw-font-xs-strong-13); }
.dsr-workspace-card__arrow { color: var(--dsr-muted); flex: none; }
.dsr-workspace-card__path { display: block; margin-top: 8px; overflow: hidden; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); text-overflow: ellipsis; white-space: nowrap; }
.dsr-workspace-card__meters { display: flex; align-items: center; gap: 9px; margin-top: 11px; color: var(--dsr-secondary); font: var(--dsw-font-xxxs-11); }
.dsr-workspace-card__meters span { display: inline-flex; align-items: center; gap: 4px; }
.dsr-workspace-card__meters .dsr-dot { width: 6px; height: 6px; margin-top: 0; background: var(--dsr-muted); }
.dsr-workspace-card__meters .dsr-dot.is-on { background: var(--dsr-green); box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsr-green) 12%, transparent); }
.dsr-workspace-card__dots { display: flex; align-items: center; gap: 3px; min-height: 12px; margin-top: auto; padding-top: 14px; }
.dsr-workspace-card__dots i { width: 6px; height: 6px; border-radius: 50%; background: var(--dsr-line); }
.dsr-workspace-card__dots i[data-tone="running"], .dsr-workspace-card__dots i[data-tone="tool"] { background: var(--dsr-green); }
.dsr-workspace-card__dots i[data-tone="tool"] { background: var(--dsr-accent); }
.dsr-workspace-card__dots i[data-tone="approval"], .dsr-workspace-card__dots i[data-tone="question"] { background: var(--dsr-amber); }
.dsr-workspace-card__foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: 6px; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-workspace-card__foot span:last-child { color: var(--dsr-accent); font-weight: 600; }
.dsr-workspaces { display: flex; flex-direction: column; }
.dsr-workspace-detail { order: -1; margin-top: 0; margin-bottom: 20px; padding-top: 0; border-top: 0; }
.dsr-history-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(290px, 1fr)); gap: 9px; margin-top: 12px; }
.dsr-history-card { display: flex; align-items: flex-start; gap: 8px; min-width: 0; padding: 11px 10px 10px; border: 1px solid var(--dsr-card-edge); border-radius: 12px; background: var(--dsr-card-surface); transition: border-color 150ms ease, background-color 150ms ease; }
.dsr-history-card:hover { border-color: var(--dsr-line); background: var(--dsw-alias-interactive-bg-hover); }
.dsr-history-card.is-checked { border-color: color-mix(in srgb, var(--dsr-accent) 40%, var(--dsr-line)); background: color-mix(in srgb, var(--dsr-accent) 6%, var(--dsr-bg)); }
.dsr-check { width: 18px; height: 18px; flex: none; display: grid; place-items: center; margin-top: 2px; padding: 0; border: 1px solid var(--dsr-line); border-radius: 5px; background: var(--dsr-bg); color: var(--dsw-alias-label-primary-inverted); cursor: pointer; }
.dsr-check.is-checked { border-color: var(--dsr-accent); background: var(--dsr-accent); }
.dsr-history-card__main { min-width: 0; flex: 1; display: flex; flex-direction: column; gap: 4px; padding: 0; border: 0; background: transparent; color: inherit; text-align: left; cursor: pointer; }
.dsr-history-card__title { overflow: hidden; color: var(--dsr-text); font: var(--dsw-font-xs-strong-13); text-overflow: ellipsis; white-space: nowrap; }
.dsr-history-card__meta { overflow: hidden; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); text-overflow: ellipsis; white-space: nowrap; }
.dsr-history-card__live { display: flex; align-items: center; gap: 5px; min-width: 0; overflow: hidden; color: var(--dsr-secondary); font: var(--dsw-font-xxxs-11); white-space: nowrap; }
.dsr-history-card__live span:last-child { overflow: hidden; text-overflow: ellipsis; color: var(--dsr-muted); }
.dsr-history-card__times { display: flex; align-items: center; gap: 9px; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); font-variant-numeric: tabular-nums; }
.dsr-history-card__times strong { color: var(--dsr-secondary); font-weight: 600; }
.dsr-archive-section { margin-top: 28px; }
.dsr-bulkbar { position: sticky; bottom: 12px; z-index: 3; display: flex; align-items: center; gap: 9px; min-height: 42px; margin-top: 14px; padding: 8px 10px 8px 12px; border: 1px solid var(--dsr-line); border-radius: 11px; background: color-mix(in srgb, var(--dsr-bg) 92%, transparent); box-shadow: 0 10px 26px -20px rgba(0, 0, 0, .35); backdrop-filter: blur(12px); }
.dsr-bulkbar.is-danger { border-color: color-mix(in srgb, var(--dsr-amber) 35%, var(--dsr-line)); }
.dsr-bulkbar__count { color: var(--dsr-text); font: var(--dsw-font-xxs-strong-12); white-space: nowrap; }
.dsr-bulkbar__message { overflow: hidden; color: var(--dsr-green); font: var(--dsw-font-xxxs-11); text-overflow: ellipsis; white-space: nowrap; }
.dsr-bulkbar__error { overflow: hidden; color: var(--dsr-red); font: var(--dsw-font-xxxs-11); text-overflow: ellipsis; white-space: nowrap; }
.dsr-bulkbar__spacer { flex: 1; }
.dsr-bulkbar__actions { display: flex; align-items: center; gap: 6px; flex: none; }
.dsr-bulkbar__confirm { display: flex; align-items: center; gap: 9px; min-width: 0; flex: 1; flex-wrap: wrap; color: var(--dsr-secondary); font: var(--dsw-font-xxxs-11); }
.dsr-bulkbar__confirm strong { color: var(--dsr-amber); font: var(--dsw-font-xxs-strong-12); }
.dsr-bulkbar__confirm .dsr-bulkbar__actions { margin-left: auto; }
.dsr-button--danger { border-color: color-mix(in srgb, var(--dsr-red) 28%, var(--dsr-line)); background: color-mix(in srgb, var(--dsr-red) 9%, var(--dsr-bg)); color: var(--dsr-red); }
.dsr-button--danger:hover { background: color-mix(in srgb, var(--dsr-red) 14%, var(--dsr-bg)); } .dsr-usage-grid{ display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 10px; margin-top: 12px; }
.dsr-usage-card { display: flex; flex-direction: column; gap: 8px; min-height: 128px; padding: 13px; border: 1px solid var(--dsr-card-edge); border-radius: 12px; background: var(--dsr-card-surface); color: inherit; text-align: left; cursor: pointer; transition: border-color 150ms ease, transform 150ms ease; }
.dsr-usage-card:hover { transform: translateY(-1px); border-color: color-mix(in srgb, var(--dsr-accent) 25%, var(--dsr-line)); }
.dsr-usage-card__title { overflow: hidden; color: var(--dsr-text); font: var(--dsw-font-xs-strong-13); text-overflow: ellipsis; white-space: nowrap; }
.dsr-usage-card__meta { overflow: hidden; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); text-overflow: ellipsis; white-space: nowrap; }
.dsr-usage-card__big { color: var(--dsr-text); font: var(--dsw-font-l-20); font-size: 22px; line-height: 26px; font-variant-numeric: tabular-nums; letter-spacing: -.03em; }
.dsr-usage-card__big small { color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); letter-spacing: 0; }
.dsr-usage-card__bar { height: 4px; border-radius: 4px; background: var(--dsr-line); overflow: hidden; }
.dsr-usage-card__bar i { display: block; height: 100%; border-radius: 4px; background: var(--dsr-accent); }
.dsr-usage-card__foot { display: flex; gap: 9px; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); font-variant-numeric: tabular-nums; }
.dsr-usage-card__foot strong { color: var(--dsr-secondary); font-weight: 600; }
@container dsr-page (max-width: 1120px) {
 .dsr-card.is-live { grid-column: auto; } .dsr-page__body.has-selection { grid-template-columns: minmax(0, 1fr) minmax(320px, 350px); }
}

@media (max-width: 980px) {
 .dsr-card.is-live { grid-column: auto; } .dsr-board { padding-left: 18px; padding-right: 18px; } .dsr-page__body.has-selection { grid-template-columns: minmax(0, 1fr); } .dsr-page__body.has-selection .dsr-page__detail { display: block; }
}

@media (max-width: 680px) {
 .dsr-page__head { padding: 18px 16px 12px; } .dsr-page__sub { max-width: none; } .dsr-board { padding: 16px 14px 24px; }.dsr-card-grid, .dsr-card-grid--live, .dsr-workspace-grid, .dsr-history-grid, .dsr-usage-grid{ grid-template-columns: minmax(0, 1fr); } .dsr-card { min-height: 220px; } .dsr-board__head { align-items: flex-start; flex-direction: column; gap: 8px; } .dsr-bulkbar { flex-wrap: wrap; } .dsr-bulkbar__spacer { display: none; } .dsr-bulkbar__actions { margin-left: auto; }
}

.dsr-dock__foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 14px; border-top: 1px solid var(--dsr-line-soft); color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-dock__foottext { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsr-detail__spacer { flex: 1; }
.dsr-files { display: flex; flex-direction: column; gap: 2px; }
.dsr-file-row__icon { width: 24px; height: 24px; display: grid; place-items: center; border-radius: 7px; background: var(--dsr-soft); color: var(--dsr-accent); flex: none; }
.dsr-file-row__name { min-width: 0; flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsr-file-row__meta { min-width: 0; max-width: 46%; overflow: hidden; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); text-overflow: ellipsis; white-space: nowrap; }
.dsr-plan__mark { width: 18px; height: 18px; display: grid; place-items: center; color: var(--dsr-muted); flex: none; }
.dsr-plan__item[data-status="completed"] .dsr-plan__mark { color: var(--dsr-green); }
.dsr-plan__item[data-status="in_progress"] .dsr-plan__mark { color: var(--dsr-accent); }
.dsr-plan__item[data-status="in_progress"] .dsr-plan__text { color: var(--dsr-text); font-weight: 600; }
.dsr-output { margin: 0; color: var(--dsr-secondary); font: var(--dsw-font-xxs-12); line-height: 19px; white-space: pre-wrap; }
.dsr-search-results { display: flex; flex-direction: column; gap: 0; padding: 4px 14px 8px; border-bottom: 1px solid var(--dsr-line-soft); }
.dsr-search-results__head { padding: 8px 0 5px; color: var(--dsr-muted); font: var(--dsw-font-xxxs-strong-11); letter-spacing: .05em; }
.dsr-search-results--empty { padding: 14px; color: var(--dsr-muted); font: var(--dsw-font-xxs-12); }
@container dsr-page (max-width: 900px) {
 .dsr-page__body { grid-template-columns: minmax(0, 1fr); } .dsr-page__detail { display: none; border-top: 1px solid var(--dsr-line); } .dsr-page__body.has-selection .dsr-page__list { display: none; } .dsr-page__body.has-selection .dsr-page__detail { display: block; } .dsr-page__toolbar .dsr-search { width: 180px; }
}

@media (max-width: 980px) {
 .dsr-page__body { grid-template-columns: minmax(0, 1fr); } .dsr-page__detail { display: none; border-top: 1px solid var(--dsr-line); } .dsr-page__body.has-selection .dsr-page__list { display: none; } .dsr-page__body.has-selection .dsr-page__detail { display: block; } .dsr-page__toolbar .dsr-search { width: 180px; }
}

@media (max-width: 680px) {
 .dsr-dock { top: 56px; right: 8px; bottom: 8px; width: calc(100vw - 16px); border-radius: 22px; }  .dsr-page__head { padding: 18px 16px 12px; gap: 10px; } .dsr-page__toolbar .dsr-search { display: none; } .dsr-page__stats { padding: 0 16px; grid-template-columns: repeat(2, minmax(0, 1fr)); } .dsr-page__stats .dsr-stat { margin-right: 12px; } .dsr-page__views { padding: 0 16px; } .dsr-page__sectionhead { padding-left: 16px; padding-right: 16px; } .dsr-page .dsr-session-row .dsr-row-main { padding-left: 16px; } .dsr-page .dsr-row-actions { padding-right: 12px; } .dsr-page__title { font-size: 18px; }
}

@media (prefers-reduced-motion: reduce) {
.dsr-dock, .dsr-scrim, .dsr-dot, .dsr-radar__sweep, .dsr-progress__fill, .dsr-skeleton__row{ animation: none !important; transition: none !important; }
}

/* ---- v2 layer system: elevation, tone, instrument tiles ---------------- */
:root, body { --dsr-elev-1: 0 1px 2px rgba(15,23,42,.04), 0 10px 24px -18px rgba(15,23,42,.34), inset 0 1px 0 rgba(255,255,255,.9); --dsr-elev-2: 0 2px 6px rgba(15,23,42,.05), 0 20px 40px -24px rgba(15,23,42,.36), inset 0 1px 0 rgba(255,255,255,.95); --dsr-elev-live: 0 2px 6px rgba(15,23,42,.05), 0 28px 48px -28px color-mix(in srgb, var(--dsr-accent) 42%, rgba(15,23,42,.45)), inset 0 1px 0 rgba(255,255,255,.85); --dsr-well: color-mix(in srgb, var(--dsw-alias-bg-layer-2) 78%, transparent); --dsr-well-line: color-mix(in srgb, var(--dsr-line) 62%, transparent); --dsr-inner-hi: rgba(255,255,255,.62); }
[data-ds-dark-theme] { --dsr-elev-1: 0 14px 30px -22px rgba(0,0,0,.9), inset 0 1px 0 rgba(255,255,255,.035); --dsr-elev-2: 0 20px 42px -24px rgba(0,0,0,.95), inset 0 1px 0 rgba(255,255,255,.055); --dsr-elev-live: 0 26px 54px -26px color-mix(in srgb, var(--dsr-accent) 30%, rgba(0,0,0,.92)), inset 0 1px 0 rgba(255,255,255,.06); --dsr-well: rgba(255,255,255,.035); --dsr-well-line: rgba(255,255,255,.07); --dsr-inner-hi: rgba(255,255,255,.04); }
/* One surface for every card in the plugin: a hairline edge, a barely-there
   vertical sheen and one elevation. Cards no longer carry their own tint or
   texture, so the whole family reads as one material in both themes. */
:root, body { --dsr-card-surface: linear-gradient(180deg, color-mix(in srgb, #fff 55%, transparent), transparent 46%), color-mix(in srgb, var(--dsr-bg) 96%, var(--dsr-accent) 4%); --dsr-card-edge: color-mix(in srgb, var(--dsr-line) 84%, var(--dsr-bg)); --dsr-card-shadow: 0 1px 2px rgba(16,24,40,.05), 0 18px 34px -30px rgba(16,24,40,.40), inset 0 1px 0 rgba(255,255,255,.72); --dsr-card-shadow-hover: 0 2px 6px rgba(16,24,40,.06), 0 26px 46px -30px rgba(16,24,40,.46), inset 0 1px 0 rgba(255,255,255,.85); }
[data-ds-dark-theme] { --dsr-card-surface: linear-gradient(180deg, rgba(255,255,255,.04), transparent 44%), color-mix(in srgb, var(--dsr-bg) 95%, #fff 5%); --dsr-card-edge: color-mix(in srgb, var(--dsr-line) 86%, #000); --dsr-card-shadow: 0 1px 2px rgba(0,0,0,.45), 0 20px 36px -30px rgba(0,0,0,.92), inset 0 1px 0 rgba(255,255,255,.05); --dsr-card-shadow-hover: 0 2px 8px rgba(0,0,0,.5), 0 26px 46px -30px rgba(0,0,0,.95), inset 0 1px 0 rgba(255,255,255,.07); }
.dsr-card { --dsr-tone: var(--dsr-muted); min-height: 252px; border-radius: 15px; border-color: var(--dsr-line); background: var(--dsr-bg); box-shadow: var(--dsr-elev-1); }
.dsr-card::after { content: ""; position: absolute; left: 0; right: 0; top: 0; height: 2px; pointer-events: none; opacity: 0; background: linear-gradient(90deg, var(--dsr-tone), color-mix(in srgb, var(--dsr-tone) 45%, transparent) 34%, transparent 76%); transition: opacity 220ms ease; }
.dsr-card[data-tone="running"] { --dsr-tone: var(--dsr-green); }
.dsr-card[data-tone="tool"] { --dsr-tone: var(--dsr-accent); }
.dsr-card[data-tone="approval"], .dsr-card[data-tone="question"] { --dsr-tone: var(--dsr-amber); }
.dsr-card[data-tone="done"] { --dsr-tone: var(--dsr-green); }
.dsr-card[data-tone="migration"] { --dsr-tone: var(--dsr-amber); }
.dsr-card.is-live { background: linear-gradient(180deg, color-mix(in srgb, var(--dsr-tone) 6%, var(--dsr-bg)), var(--dsr-bg) 48%); box-shadow: var(--dsr-elev-live); }
.dsr-card[data-tone="approval"], .dsr-card[data-tone="question"] { background: linear-gradient(180deg, color-mix(in srgb, var(--dsr-amber) 4%, var(--dsr-bg)), var(--dsr-bg) 44%); }
.dsr-card.is-live::after, .dsr-card[data-tone="approval"]::after, .dsr-card[data-tone="question"]::after { opacity: 1; }
.dsr-card:hover { transform: translateY(-3px); border-color: color-mix(in srgb, var(--dsr-tone) 30%, var(--dsr-line)); box-shadow: var(--dsr-elev-2); }
.dsr-card__head { padding: 12px 13px 0 14px; }
.dsr-card__status { display: inline-flex; align-items: center; gap: 5px; max-width: 100%; height: 20px; padding: 0 7px 0 6px; overflow: visible; border: 1px solid color-mix(in srgb, var(--dsr-tone) 22%, transparent); border-radius: 6px; background: color-mix(in srgb, var(--dsr-tone) 9%, transparent); color: var(--dsr-tone); font: var(--dsw-font-xxxs-strong-11); }
.dsr-card__status .dsr-dot { width: 6px; height: 6px; margin: 0; background: currentColor; animation: none; box-shadow: 0 0 0 3px color-mix(in srgb, currentColor 16%, transparent); }
.dsr-card__status-text { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsr-card__main { padding: 9px 14px 0; }
.dsr-card__title { font-size: 15px; line-height: 21px; font-weight: 600; letter-spacing: -.018em; }
.dsr-card__meta { margin-top: 5px; }
.dsr-card__live { min-height: 32px; padding: 6px 9px; border: 1px solid var(--dsr-well-line); border-radius: 9px; background: var(--dsr-well); box-shadow: inset 0 1px 0 var(--dsr-inner-hi); }
.dsr-card.is-live .dsr-card__live { border-color: color-mix(in srgb, var(--dsr-tone) 20%, transparent); background: color-mix(in srgb, var(--dsr-tone) 8%, transparent); }
.dsr-card .dsr-card__live .dsr-tool-glyph { color: var(--dsr-tone); }
.dsr-signals { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); margin-top: 11px; padding: 8px 0 7px; border-top: 1px solid var(--dsr-line-soft); border-bottom: 1px solid var(--dsr-line-soft); }
.dsr-signals__cell { display: flex; flex-direction: column; gap: 2px; min-width: 0; padding: 0 9px; border-right: 1px solid var(--dsr-line-soft); }
.dsr-signals__cell:first-child { padding-left: 0; }
.dsr-signals__cell:last-child { padding-right: 0; border-right: 0; }
.dsr-signals__label { display: flex; align-items: center; gap: 3px; min-width: 0; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); line-height: 14px; }
.dsr-signals__label span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsr-signals__label svg { flex: none; opacity: .78; }
.dsr-signals__value { color: var(--dsr-text); font: var(--dsw-font-s-strong-14); font-size: 14px; line-height: 18px; font-variant-numeric: tabular-nums; }
.dsr-cost { display: flex; flex-wrap: wrap; align-items: center; gap: 5px 10px; margin-top: 9px; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); font-variant-numeric: tabular-nums; }
.dsr-cost__item { display: inline-flex; align-items: center; gap: 4px; min-width: 0; white-space: nowrap; }
.dsr-cost__item svg { flex: none; opacity: .78; }
.dsr-cost__item strong { color: var(--dsr-secondary); font-weight: 600; }
.dsr-cost__label, .dsr-cost__unit { color: var(--dsr-muted); }
.dsr-cost__sep { color: var(--dsr-line); }
.dsr-cost__bar { width: 26px; height: 3px; border-radius: 2px; background: var(--dsr-line); overflow: hidden; }
.dsr-cost__bar > i { display: block; height: 100%; border-radius: 2px; background: var(--dsr-accent); }
.dsr-cost__bar.is-warn > i { background: var(--dsr-amber); }
.dsr-card__footer { margin-top: 10px; min-height: 38px; padding: 8px 13px 9px 14px; border-top: 1px solid var(--dsr-line-soft); background: color-mix(in srgb, var(--dsr-bg) 86%, transparent); }
.dsr-delivery { display: inline-flex; align-items: center; gap: 4px; height: 20px; padding: 0 7px 0 6px; border: 1px solid var(--dsr-line-soft); border-radius: 999px; color: var(--dsr-muted); font: var(--dsw-font-xxxs-strong-11); white-space: nowrap; }
.dsr-delivery.is-delivered { color: var(--dsr-green); border-color: color-mix(in srgb, var(--dsr-green) 30%, var(--dsr-line)); background: color-mix(in srgb, var(--dsr-green) 7%, transparent); }
.dsr-delivery.is-changed { color: var(--dsr-accent); border-color: color-mix(in srgb, var(--dsr-accent) 28%, var(--dsr-line)); background: color-mix(in srgb, var(--dsr-accent) 6%, transparent); }
.dsr-card.is-compact { min-height: 228px; }
.dsr-card.is-compact .dsr-signals { margin-top: 9px; padding: 6px 0 5px; }
.dsr-card.is-compact .dsr-card__title { font-size: 14px; line-height: 20px; }
.dsr-board__head { align-items: center; gap: 11px; margin-bottom: 13px; }
.dsr-board__mark { width: 30px; height: 30px; flex: none; display: grid; place-items: center; border: 1px solid var(--dsr-line-soft); border-radius: 9px; background: var(--dsr-soft); color: var(--dsr-accent); }
.dsr-board__headcopy { min-width: 0; margin-right: auto; }
.dsr-board__head h2 { font-size: 15px; }
.dsr-board__headmeta { gap: 7px; }
.dsr-stat { display: flex; align-items: center; gap: 9px; }
.dsr-stat__body { min-width: 0; display: flex; flex-direction: column; }
.dsr-stat__icon { width: 30px; height: 30px; flex: none; display: grid; place-items: center; border: 1px solid var(--dsr-line-soft); border-radius: 9px; background: var(--dsr-soft); color: var(--dsr-secondary); }
.dsr-stat[data-tone="green"] .dsr-stat__icon { color: var(--dsr-green); background: color-mix(in srgb, var(--dsr-green) 8%, var(--dsr-soft)); border-color: color-mix(in srgb, var(--dsr-green) 22%, var(--dsr-line-soft)); }
.dsr-stat[data-tone="amber"] .dsr-stat__icon { color: var(--dsr-amber); background: color-mix(in srgb, var(--dsr-amber) 8%, var(--dsr-soft)); border-color: color-mix(in srgb, var(--dsr-amber) 22%, var(--dsr-line-soft)); }
.dsr-stat[data-tone="accent"] .dsr-stat__icon { color: var(--dsr-accent); background: color-mix(in srgb, var(--dsr-accent) 8%, var(--dsr-soft)); border-color: color-mix(in srgb, var(--dsr-accent) 22%, var(--dsr-line-soft)); }
.dsr-stats .dsr-stat { gap: 7px; padding: 9px 10px; }
.dsr-stats .dsr-stat__icon { width: 24px; height: 24px; border-radius: 7px; }
.dsr-stats .dsr-stat__value { font-size: 14px; line-height: 17px; }
.dsr-page__stats { grid-template-columns: repeat(5, minmax(0, 1fr)); }
.dsr-page__stats .dsr-stat { gap: 10px; padding: 11px 0; margin-right: 18px; }
.dsr-page { background: var(--dsw-alias-bg-layer-2); } [data-ds-dark-theme] .dsr-page { background: var(--dsw-alias-bg-base); }
.dsr-page__head { background: linear-gradient(180deg, color-mix(in srgb, var(--dsr-accent) 4%, transparent), transparent 76%); }
.dsr-page__copy { min-width: 0; }
.dsr-page__titlerow { display: flex; align-items: center; gap: 9px; min-width: 0; }
.dsr-page__live { display: inline-flex; align-items: center; gap: 5px; height: 20px; padding: 0 8px; border: 1px solid var(--dsr-line-soft); border-radius: 999px; background: var(--dsr-soft); color: var(--dsr-muted); font: var(--dsw-font-xxxs-strong-11); white-space: nowrap; }
.dsr-page__live .dsr-dot { width: 5px; height: 5px; margin: 0; background: var(--dsr-muted); }
.dsr-page__live.is-on { color: var(--dsr-green); border-color: color-mix(in srgb, var(--dsr-green) 26%, var(--dsr-line-soft)); background: color-mix(in srgb, var(--dsr-green) 7%, transparent); }
.dsr-page__live.is-on .dsr-dot { background: var(--dsr-green); animation: dsr-pulse 2s ease-out infinite; }
.dsr-card__title { display: -webkit-box; } .dsr-workspace-card { box-shadow: var(--dsr-card-shadow); } .dsr-workspace-card:hover { box-shadow: var(--dsr-card-shadow-hover); } .dsr-usage-card { box-shadow: var(--dsr-card-shadow); } .dsr-usage-card:hover { box-shadow: var(--dsr-card-shadow-hover); } .dsr-history-card:hover { box-shadow: var(--dsr-card-shadow); }
/* ---- board: tracked lane ---------------------------------------------- */
.dsr-board__section--tracked { position: relative; padding: 13px 14px 16px; border: 1px solid color-mix(in srgb, var(--dsr-accent) 20%, var(--dsr-line)); border-radius: 16px; background: linear-gradient(180deg, color-mix(in srgb, var(--dsr-accent) 6%, transparent), color-mix(in srgb, var(--dsr-accent) 2%, transparent)); }
.dsr-board__section--tracked::before { content: ""; position: absolute; left: 16px; right: 16px; top: -1px; height: 2px; border-radius: 2px; background: linear-gradient(90deg, var(--dsr-accent), transparent 72%); opacity: .65; }
.dsr-board__section--tracked .dsr-board__head { padding: 0 2px; margin-bottom: 12px; }
.dsr-board__section--tracked .dsr-board__mark { color: var(--dsr-accent); background: color-mix(in srgb, var(--dsr-accent) 10%, var(--dsr-bg)); border-color: color-mix(in srgb, var(--dsr-accent) 24%, var(--dsr-line-soft)); }
.dsr-card-grid--tracked { gap: 10px; }
.dsr-board__section--tracked .dsr-card { box-shadow: var(--dsr-elev-1); }
@media (max-width: 680px) {
 .dsr-board__section--tracked { padding: 11px 10px 13px; }
}

/* ---- page: filter bar ------------------------------------------------- */
.dsr-filterbar { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin-bottom: 16px; padding: 9px 12px; border: 1px solid var(--dsr-line); border-radius: 12px; background: var(--dsr-bg); box-shadow: var(--dsr-elev-1); }
.dsr-filterbar.is-active { border-color: color-mix(in srgb, var(--dsr-accent) 26%, var(--dsr-line)); }
.dsr-filterbar__lead { display: inline-flex; align-items: center; gap: 5px; margin-right: 2px; font: var(--dsw-font-xs); color: var(--dsr-muted); }
.dsr-filter { display: inline-flex; align-items: center; gap: 6px; padding: 3px 4px 3px 9px; border: 1px solid var(--dsr-line-soft); border-radius: 9px; background: var(--dsr-well); color: var(--dsr-muted); transition: border-color .15s ease, background .15s ease; }
.dsr-filter:hover { border-color: color-mix(in srgb, var(--dsr-accent) 30%, var(--dsr-line)); }
.dsr-filter__label { font: var(--dsw-font-xs); color: var(--dsr-muted); white-space: nowrap; }
.dsr-filter__control { position: relative; display: inline-flex; align-items: center; min-width: 0; }
.dsr-filter__select { appearance: none; -webkit-appearance: none; max-width: 190px; padding: 2px 18px 2px 2px; border: 0; background: transparent; color: var(--dsr-text); font: var(--dsw-font-xs-strong-13); cursor: pointer; text-overflow: ellipsis; color-scheme: light; }
[data-ds-dark-theme] .dsr-filter__select { color-scheme: dark; }
.dsr-filter__select:focus-visible { outline: none; }
.dsr-filter__control svg { position: absolute; right: 2px; pointer-events: none; opacity: .55; }
.dsr-filterbar__clear { display: inline-flex; align-items: center; gap: 4px; height: 26px; padding: 0 9px; border: 1px solid var(--dsr-line-soft); border-radius: 8px; background: transparent; color: var(--dsr-muted); font: var(--dsw-font-xs); cursor: pointer; }
.dsr-filterbar__clear:hover { color: var(--dsr-text); border-color: var(--dsr-line); background: var(--dsr-well); }
.dsr-filterbar__count { margin-left: auto; font: var(--dsw-font-xs); color: var(--dsr-muted); font-variant-numeric: tabular-nums; white-space: nowrap; }
@media (max-width: 680px) {
 .dsr-filterbar { padding: 8px 10px; } .dsr-filterbar__count { margin-left: 0; } .dsr-filter__select { max-width: 132px; }
}

/* ---- detail: instrument stats ------------------------------------------ */
.dsr-dstat { padding: 10px 11px 11px; }
.dsr-dstat__head { display: flex; align-items: center; gap: 5px; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-dstat__icon { width: 18px; height: 18px; flex: none; display: grid; place-items: center; border: 1px solid var(--dsr-line-soft); border-radius: 5px; background: var(--dsr-soft); color: var(--dsr-accent); }
.dsr-dstat__value { margin-top: 5px; }
.dsr-detail__section-title { display: flex; align-items: center; gap: 5px; }
.dsr-detail__section-title svg { flex: none; opacity: .9; }
.dsr-current__label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsr-current__top { display: flex; align-items: center; gap: 7px; min-width: 0; }
.dsr-current__icon { width: 22px; height: 22px; flex: none; display: grid; place-items: center; border: 1px solid color-mix(in srgb, var(--dsr-accent) 24%, transparent); border-radius: 6px; background: color-mix(in srgb, var(--dsr-accent) 10%, transparent); color: var(--dsr-accent); }
.dsr-current__icon.is-warn { border-color: color-mix(in srgb, var(--dsr-amber) 26%, transparent); background: color-mix(in srgb, var(--dsr-amber) 10%, transparent); color: var(--dsr-amber); }
.dsr-file-pill { display: inline-flex; align-items: center; gap: 4px; max-width: 100%; height: 21px; padding: 0 7px 0 5px; border: 1px solid var(--dsr-line-soft); border-radius: 6px; background: color-mix(in srgb, var(--dsr-bg) 80%, transparent); color: var(--dsr-secondary); font: var(--dsw-font-xxxs-11); cursor: pointer; }
.dsr-file-pill:hover { color: var(--dsr-accent); border-color: color-mix(in srgb, var(--dsr-accent) 30%, var(--dsr-line)); }
.dsr-file-pill svg { flex: none; color: var(--dsr-accent); }
.dsr-file-pill span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
@container dsr-page (max-width: 1180px) {
 .dsr-page__stats { grid-template-columns: repeat(3, minmax(0, 1fr)); }
}

@media (max-width: 680px) {
 .dsr-signals__cell { padding: 0 6px; } .dsr-page__live { display: none; } .dsr-page__stats { grid-template-columns: repeat(2, minmax(0, 1fr)); } .dsr-board__mark { display: none; }
}

@media (prefers-reduced-motion: reduce) {
 .dsr-card, .dsr-card::after, .dsr-page__live .dsr-dot { animation: none !important; transition: none !important; }
}

.dsr-page { background: linear-gradient(180deg, color-mix(in srgb, var(--dsr-soft) 42%, var(--dsw-alias-bg-base)) 0, var(--dsw-alias-bg-base) 280px); }
.dsr-page__head { position: relative; padding: 30px 32px 14px; gap: 24px; align-items: flex-start; }
.dsr-page__head::before { content: ""; position: absolute; inset: 0 0 -20px; pointer-events: none; opacity: .5; background-image: radial-gradient(circle at 1px 1px, var(--dsr-line) 1px, transparent 0); background-size: 24px 24px; mask-image: radial-gradient(560px 190px at 82% 0%, #000 0%, transparent 78%); -webkit-mask-image: radial-gradient(560px 190px at 82% 0%, #000 0%, transparent 78%); }
.dsr-page__head > * { position: relative; z-index: 1; }
.dsr-page__heading { align-items: flex-start; gap: 14px; }
.dsr-page__mark { width: 42px; height: 42px; margin-top: 2px; border-radius: 50%; border-color: var(--dsr-line); background: color-mix(in srgb, var(--dsr-bg) 72%, transparent); color: var(--dsr-accent); }
.dsr-page__title { font-size: 27px; line-height: 33px; letter-spacing: -.025em; font-weight: 600; }
.dsr-page__sub { margin-top: 5px; color: var(--dsr-muted); font-size: 13px; line-height: 20px; letter-spacing: -.005em; }
.dsr-page__titlerow { gap: 12px; align-items: baseline; }
.dsr-page__live { height: auto; padding: 0; border: 0; background: none; color: var(--dsr-muted); font-size: 11px; letter-spacing: .01em; }
.dsr-page__live.is-on { background: none; border: 0; }
.dsr-page__live.is-on .dsr-dot { box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsr-green) 12%, transparent); }
.dsr-page__toolbar { gap: 4px; }
.dsr-page__toolbar .dsr-search { width: 248px; height: 34px; border-radius: 10px; background: var(--dsr-soft); border-color: transparent; transition: width 240ms cubic-bezier(.16,1,.3,1), border-color 160ms ease, background-color 160ms ease; }
.dsr-page__toolbar .dsr-search:focus-within { width: 288px; background: var(--dsr-bg); border-color: var(--dsr-line); box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsr-focus) 14%, transparent); }
.dsr-page__stats { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 30px; padding: 0 32px 20px; border: 0; }
.dsr-page__stats .dsr-stat { display: flex; align-items: center; flex: 0 0 auto; gap: 8px; padding: 0; margin: 0; border: 0; }
.dsr-page__stats .dsr-stat__icon { width: auto; height: auto; border: 0; background: none; color: var(--dsr-muted); }
.dsr-page__stats .dsr-stat[data-tone="green"] .dsr-stat__icon { color: var(--dsr-green); background: none; border: 0; }
.dsr-page__stats .dsr-stat[data-tone="amber"] .dsr-stat__icon { color: var(--dsr-amber); background: none; border: 0; }
.dsr-page__stats .dsr-stat[data-tone="accent"] .dsr-stat__icon { color: var(--dsr-accent); background: none; border: 0; }
.dsr-page__stats .dsr-stat__body { display: flex; align-items: baseline; gap: 6px; }
.dsr-page__stats .dsr-stat__value { font-size: 17px; line-height: 21px; font-weight: 600; letter-spacing: -.02em; }
.dsr-page__stats .dsr-stat__label { margin: 0; font-size: 12px; line-height: 18px; color: var(--dsr-muted); }
.dsr-page__views { height: 47px; padding: 0 32px; border-top: 1px solid var(--dsr-line-soft); border-bottom: 1px solid var(--dsr-line); }
.dsr-page__views .dsr-tabs { height: 100%; gap: 26px; }
.dsr-page__views .dsr-tab { height: 100%; font-size: 13px; font-weight: 500; color: var(--dsr-muted); transition: color 160ms ease; }
.dsr-tab:hover { color: var(--dsr-text); }
.dsr-tab.is-active { color: var(--dsr-text); font-weight: 600; }
.dsr-page__views .dsr-tab::after { content: ""; position: absolute; left: 0; right: 0; bottom: -1px; height: 2px; border-radius: 2px 2px 0 0; background: var(--dsr-accent); transform: scaleX(0); transform-origin: 50% 100%; transition: transform 260ms cubic-bezier(.16,1,.3,1); }
.dsr-page__views .dsr-tab.is-active::after { transform: scaleX(1); }
.dsr-page__views .dsr-tab__count { margin-left: 6px; font-size: 11px; font-weight: 500; }
.dsr-footer__status { flex: none; font-size: 11px; }
.dsr-board { padding: 26px 32px 44px; }
.dsr-board__section + .dsr-board__section { margin-top: 38px; }
.dsr-board__head { align-items: flex-start; margin-bottom: 14px; gap: 10px; }
.dsr-board__head h2 { font-size: 17px; line-height: 23px; letter-spacing: -.025em; font-weight: 600; }
.dsr-board__head p { margin-top: 3px; font-size: 12px; line-height: 18px; }
.dsr-board__mark { width: 20px; height: 20px; margin-top: 2px; border: 0; border-radius: 0; background: none; color: var(--dsr-muted); }
.dsr-board__count { height: auto; padding: 0; border: 0; background: none; color: var(--dsr-muted); font-size: 12px; font-weight: 500; letter-spacing: .01em; }
.dsr-board__headmeta { gap: 12px; }
.dsr-board__quiet { min-height: 0; padding: 14px 0; border: 0; border-radius: 0; background: transparent; }
.dsr-card-grid { grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 16px; }
.dsr-card { min-height: 0; cursor: pointer; border-radius: 16px; border-color: var(--dsr-card-edge); background: var(--dsr-card-surface); box-shadow: var(--dsr-card-shadow); transition: transform 260ms cubic-bezier(.16,1,.3,1), border-color 200ms ease, box-shadow 260ms cubic-bezier(.16,1,.3,1); }
.dsr-card::before, .dsr-card::after { display: none; }
.dsr-card:hover { transform: translateY(-3px); border-color: color-mix(in srgb, var(--dsr-accent) 30%, var(--dsr-card-edge)); box-shadow: var(--dsr-card-shadow-hover); }
.dsr-card:active { transform: translateY(-1px); }
.dsr-card.is-live { grid-column: span 2; border-color: color-mix(in srgb, var(--dsr-accent) 20%, var(--dsr-card-edge)); }
.dsr-card-grid--live .dsr-card:first-child .dsr-card__title { font-size: 17px; line-height: 24px; letter-spacing: -.02em; }
.dsr-card-grid--live .dsr-card:first-child .dsr-signals__value { font-size: 16px; }
.dsr-card__head { padding: 15px 16px 0 18px; }
.dsr-card__statusline { gap: 8px; }
.dsr-card__status { height: auto; padding: 0; border: 0; background: none; color: var(--dsr-secondary); font-size: 11px; font-weight: 500; letter-spacing: .01em; }
.dsr-card__status .dsr-dot { width: 6px; height: 6px; box-shadow: 0 0 0 3px color-mix(in srgb, currentColor 10%, transparent); }
.dsr-card__main { padding: 11px 18px 16px; }
.dsr-card__title { font-size: 15px; line-height: 22px; letter-spacing: -.015em; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.dsr-card__meta { margin-top: 5px; font-size: 12px; line-height: 18px; }
.dsr-card__live { margin-top: 12px; min-height: 22px; padding: 0; gap: 6px; border: 0; border-radius: 0; background: none; box-shadow: none; font-size: 12px; line-height: 18px; }
.dsr-card.is-live .dsr-card__live { margin: 12px -18px 0; padding: 8px 18px; border-radius: 0; background: color-mix(in srgb, var(--dsr-accent) 5.5%, transparent); }
.dsr-card__live-label { font-weight: 600; }
.dsr-card__live-time { font-size: 11px; }
.dsr-card__progress { margin-top: 10px; }
.dsr-signals { grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; margin-top: 15px; padding: 12px 0 0; border-top: 1px solid var(--dsr-line-soft); border-bottom: 0; }
.dsr-signals__cell { padding: 0; border: 0; gap: 3px; }
.dsr-signals__label { font-size: 10.5px; line-height: 14px; letter-spacing: .02em; }
.dsr-signals__value { font-size: 15px; line-height: 19px; letter-spacing: -.015em; }
.dsr-cost { margin-top: 11px; gap: 6px 12px; font-size: 11px; }
.dsr-cost__bar { width: 22px; height: 2px; }
.dsr-card__footer { margin-top: 0; padding: 0 18px; min-height: 44px; border-top: 1px solid var(--dsr-line-soft); background: transparent; }
.dsr-delivery { height: auto; padding: 0; border: 0; background: none; font-size: 11px; }
.dsr-delivery.is-delivered { background: none; border: 0; }
.dsr-delivery.is-changed { background: none; border: 0; }
.dsr-card__enter { height: 26px; padding: 0; border: 0; background: none; color: var(--dsr-muted); font-size: 11px; gap: 3px; }
.dsr-card__enter:hover { color: var(--dsr-accent); background: none; }
.dsr-card__enter svg { transition: transform 200ms cubic-bezier(.16,1,.3,1); }
.dsr-card__enter:hover svg { transform: translateX(2px); }
.dsr-card__headactions .dsr-icon-btn { opacity: 0; transition: opacity 160ms ease, background-color 140ms ease, color 140ms ease; }
.dsr-card:hover .dsr-card__headactions .dsr-icon-btn, .dsr-card:focus-within .dsr-card__headactions .dsr-icon-btn, .dsr-card__headactions .dsr-icon-btn.is-active { opacity: 1; }
@media (hover: none) {
 .dsr-card__headactions .dsr-icon-btn { opacity: 1; }
}

.dsr-filterbar { margin: 0 0 22px; padding: 0; border: 0; background: transparent; box-shadow: none; gap: 8px; }
.dsr-filterbar.is-active { border: 0; }
.dsr-filterbar__lead { font-size: 11px; gap: 5px; margin-right: 4px; }
.dsr-filter { height: 30px; padding: 0 6px 0 12px; border-color: transparent; border-radius: 999px; background: var(--dsr-soft); }
.dsr-filter:hover { border-color: transparent; background: color-mix(in srgb, var(--dsr-soft) 40%, var(--dsr-line-soft)); }
.dsr-filter__label { font-size: 11px; }
.dsr-filter__select { font-size: 12px; font-weight: 500; }
.dsr-filterbar__clear { height: 28px; border-radius: 999px; padding: 0 11px; font-size: 11px; }
.dsr-filterbar__count { font-size: 11px; }
.dsr-detail--page .dsr-detail__head { padding: 22px 22px 16px; gap: 6px; align-items: flex-start; }
.dsr-detail--page .dsr-detail__title { font-size: 19px; line-height: 25px; letter-spacing: -.02em; font-weight: 600; white-space: normal; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
.dsr-detail--page .dsr-detail__sub { margin-top: 6px; font-size: 12px; line-height: 18px; white-space: normal; }
.dsr-detail--page .dsr-detail__body { padding: 0 22px 32px; }
.dsr-detail--page .dsr-detail__section { padding: 19px 0; }
.dsr-detail--page .dsr-detail__section-head { margin-bottom: 11px; }
.dsr-detail--page .dsr-detail__section-title { font-size: 11px; font-weight: 600; letter-spacing: .04em; }
.dsr-detail--page .dsr-detail__section-meta { font-size: 11px; }
.dsr-detail--page .dsr-dstat { padding: 12px 13px 13px; }
.dsr-detail--page .dsr-dstat__value { font-size: 17px; }
.dsr-board__foot { margin-top: 34px; padding-top: 14px; border-top: 1px solid var(--dsr-line-soft); font-size: 11px; }
@keyframes dsr-rise { from { opacity: 0; transform: translateY(9px); } to { opacity: 1; transform: none; } }
.dsr-page__head, .dsr-page__stats, .dsr-page__views { animation: dsr-rise 460ms cubic-bezier(.16,1,.3,1) both; }
.dsr-page__stats { animation-delay: 50ms; }
.dsr-page__views { animation-delay: 100ms; }
.dsr-board__section { animation: dsr-rise 540ms cubic-bezier(.16,1,.3,1) both; animation-delay: 120ms; }
.dsr-board__section:nth-child(2) { animation-delay: 170ms; }
.dsr-board__section:nth-child(3) { animation-delay: 220ms; }
.dsr-board__section:nth-child(4) { animation-delay: 270ms; }
.dsr-card { animation: dsr-rise 520ms cubic-bezier(.16,1,.3,1) backwards; }
.dsr-card:nth-child(2) { animation-delay: 30ms; }
.dsr-card:nth-child(3) { animation-delay: 60ms; }
.dsr-card:nth-child(4) { animation-delay: 90ms; }
.dsr-card:nth-child(5) { animation-delay: 120ms; }
.dsr-card:nth-child(6) { animation-delay: 150ms; }
[data-ds-dark-theme] .dsr-card { border-color: var(--dsr-card-edge); }
[data-ds-dark-theme] .dsr-card:hover { box-shadow: 0 24px 48px -30px rgba(0, 0, 0, .9); }
[data-ds-dark-theme] .dsr-page__head::before { opacity: .3; }
@container dsr-page (max-width: 900px) {
 .dsr-page__head { padding: 24px 22px 12px; } .dsr-page__stats { padding: 0 22px 16px; gap: 8px 20px; } .dsr-page__views { padding: 0 22px; } .dsr-board { padding: 22px 22px 36px; } .dsr-page__toolbar .dsr-search { width: 200px; } .dsr-page__toolbar .dsr-search:focus-within { width: 240px; }
}

@container dsr-page (max-width: 700px) {
 .dsr-page__head { flex-wrap: wrap; } .dsr-page__title { font-size: 23px; line-height: 29px; } .dsr-page__mark { width: 36px; height: 36px; } .dsr-page__toolbar { width: 100%; } .dsr-page__toolbar .dsr-search { flex: 1 1 auto; width: auto; } .dsr-page__toolbar .dsr-search:focus-within { width: auto; }
}

@media (max-width: 680px) {
 .dsr-page__head { padding: 20px 16px 10px; flex-wrap: wrap; } .dsr-page__toolbar { width: 100%; } .dsr-page__toolbar .dsr-search { flex: 1; width: auto; } .dsr-page__stats { padding: 0 16px 14px; gap: 7px 16px; } .dsr-page__views { padding: 0 16px; } .dsr-page__views .dsr-tabs { gap: 18px; } .dsr-board { padding: 20px 16px 32px; } .dsr-card.is-live { grid-column: auto; } .dsr-card-grid { grid-template-columns: minmax(0, 1fr); }
}

@media (prefers-reduced-motion: reduce) {
 .dsr-page__head, .dsr-page__stats, .dsr-page__views, .dsr-board__section, .dsr-card { animation: none !important; }
}

.dsr-card.is-selected { border-color: color-mix(in srgb, var(--dsr-accent) 42%, var(--dsr-line)); box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsr-accent) 9%, transparent), 0 18px 40px -30px rgba(16, 24, 40, .3); }
.dsr-card:focus-within { border-color: color-mix(in srgb, var(--dsr-accent) 30%, var(--dsr-line)); }
.dsr-filter.is-set { border-color: color-mix(in srgb, var(--dsr-accent) 26%, transparent); background: color-mix(in srgb, var(--dsr-accent) 7%, var(--dsr-soft)); }
.dsr-filter.is-set .dsr-filter__label, .dsr-filter.is-set .dsr-filter__select { color: var(--dsr-accent); }
.dsr-icon-btn.is-active svg { animation: dsr-pop 280ms cubic-bezier(.2, 1.5, .4, 1); }
@keyframes dsr-pop { 0% { transform: scale(.72); } 60% { transform: scale(1.08); } 100% { transform: scale(1); } }
@media (prefers-reduced-motion: reduce) {
 .dsr-icon-btn.is-active svg { animation: none !important; }
}

.dsr-page__toolbar .dsr-icon-btn { width: 32px; height: 32px; border-radius: 9px; }
.dsr-button { transition: transform 120ms ease, background-color 140ms ease, border-color 140ms ease, color 140ms ease; }
.dsr-button:active, .dsr-icon-btn:active { transform: scale(.96); }
.dsr-page__views .dsr-tabs { min-width: 0; flex: 1 1 auto; overflow-x: auto; scrollbar-width: none; }
.dsr-page__views .dsr-tabs::-webkit-scrollbar { display: none; }
.dsr-board__section--tracked .dsr-board__mark { color: var(--dsr-accent); background: none; border: 0; }
.dsr-board__section--active .dsr-board__mark { color: var(--dsr-green); }
.dsr-board__section--recent .dsr-board__mark { color: var(--dsr-muted); }
.dsr-board__section--tracked { padding: 0; border: 0; border-radius: 0; background: none; }
.dsr-board__section--tracked::before { display: none; }
.dsr-board__section--tracked .dsr-board__head { padding: 0; }
.dsr-board__section--tracked .dsr-card { box-shadow: 0 1px 2px rgba(16, 24, 40, .035); }
.dsr-empty { gap: 9px; padding: 54px 26px 50px; }
.dsr-empty__icon { width: 44px; height: 44px; border-radius: 50%; color: var(--dsr-accent); }
.dsr-empty__title { font-size: 16px; line-height: 23px; letter-spacing: -.015em; }
.dsr-empty__text { max-width: 320px; font-size: 13px; line-height: 20px; }
.dsr-page__body.has-selection .dsr-page__detail { animation: dsr-panel-in 280ms cubic-bezier(.16,1,.3,1); }
@keyframes dsr-panel-in { from { opacity: 0; transform: translateX(10px); } to { opacity: 1; transform: none; } }
@media (prefers-reduced-motion: reduce) {
 .dsr-page__body.has-selection .dsr-page__detail { animation: none !important; }
}

.dsr-filter:focus-within { border-color: var(--dsr-focus); box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsr-focus) 14%, transparent); }
.dsr-page__head > * { position: relative; z-index: 1; }
.dsr-review-dot { position: absolute; z-index: 3; top: 8px; left: 8px; width: 6px; height: 6px; border-radius: 50%; background: var(--dsr-green); box-shadow: 0 0 0 2px var(--dsr-bg), 0 0 0 4px color-mix(in srgb, var(--dsr-green) 14%, transparent); animation: dsr-review-in 380ms cubic-bezier(.16,1,.3,1) both; }
.dsr-session-row > .dsr-review-dot { top: 7px; left: 6px; width: 6px; height: 6px; box-shadow: 0 0 0 1.5px var(--dsr-bg); pointer-events: none; }
@keyframes dsr-review-in { from { opacity: 0; transform: scale(.45); } 65% { opacity: 1; transform: scale(1.08); } to { opacity: 1; transform: none; } }
@media (prefers-reduced-motion: reduce) {
 .dsr-review-dot { animation: none !important; }
}

.dsr-review-dot.is-inline { position: static; top: auto; left: auto; display: inline-block; width: 6px; height: 6px; margin-right: 6px; vertical-align: 1px; box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsr-green) 12%, transparent); animation: none; }
.dsr-prefs__menu { max-height: min(560px, calc(100vh - 88px)); overflow-y: auto; }
.dsr-dock { background: var(--dsr-bg); background: color-mix(in srgb, var(--dsr-bg) 78%, transparent); background-image: linear-gradient(135deg, rgba(255,255,255,.14), transparent 38%, rgba(255,255,255,.035) 68%, rgba(0,0,0,.025)); -webkit-backdrop-filter: blur(24px) saturate(1.35); backdrop-filter: blur(24px) saturate(1.35); box-shadow: var(--dsw-shadow-lv3), inset 0 1px 0 color-mix(in srgb, #fff 52%, transparent); }
.dsr-dock .dsr-prefs { position: static; }
.dsr-dock .dsr-prefs__menu { position: absolute; inset: 0; width: auto; max-height: none; border-radius: inherit; padding: 10px 12px 14px; background: var(--dsr-bg); box-shadow: none; z-index: 20; overflow-y: auto; overscroll-behavior: contain; }
.dsr-prefs__menu { background: var(--dsr-bg); -webkit-backdrop-filter: blur(18px) saturate(1.2); backdrop-filter: blur(18px) saturate(1.2); }
@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
 .dsr-dock, .dsr-prefs__menu { background: var(--dsr-bg); }
}

html[data-omd-layout="glyph-motion"] .dsr-dock.dsr-dock { background-color: color-mix(in srgb, var(--dsr-bg) 78%, transparent) !important; background-image: linear-gradient(135deg, rgba(255,255,255,.14), transparent 38%, rgba(255,255,255,.035) 68%, rgba(0,0,0,.025)) !important; border-color: var(--dsr-line) !important; border-radius: 26px !important; box-shadow: var(--dsw-shadow-lv3) !important; -webkit-backdrop-filter: blur(24px) saturate(1.35) !important; backdrop-filter: blur(24px) saturate(1.35) !important; }
html[data-omd-layout="glyph-motion"] .dsr-dock.dsr-dock .dsr-prefs__menu { background: var(--dsr-bg) !important; border-color: var(--dsr-line) !important; border-radius: 11px !important; box-shadow: var(--dsw-shadow-lv3) !important; }
html[data-omd-layout="glyph-motion"] .dsr-dock.dsr-dock button, html[data-omd-layout="glyph-motion"] .dsr-page.dsr-page button { border-radius: 7px !important; }
.dsr-inline-note { display: flex; align-items: center; gap: 7px; margin: 9px 0 0; padding: 8px 10px; border: 1px solid color-mix(in srgb, var(--dsr-green) 24%, var(--dsr-line-soft)); border-radius: 8px; background: color-mix(in srgb, var(--dsr-green) 6%, var(--dsr-bg)); color: var(--dsr-secondary); font: var(--dsw-font-xxxs-11); }
.dsr-inline-note.is-error { border-color: color-mix(in srgb, var(--dsr-red) 26%, var(--dsr-line-soft)); background: color-mix(in srgb, var(--dsr-red) 6%, var(--dsr-bg)); color: var(--dsr-red); }
.dsr-modal__scrim { position: fixed; inset: 0; z-index: 90; display: grid; place-items: center; padding: 22px; background: color-mix(in srgb, #101828 38%, transparent); backdrop-filter: blur(6px); animation: dsr-fade 140ms ease-out; }
.dsr-modal { width: min(430px, 100%); padding: 19px 20px 17px; border: 1px solid var(--dsr-line); border-radius: 15px; background: var(--dsr-bg); color: var(--dsr-text); box-shadow: 0 24px 70px -24px rgba(16, 24, 40, .5); animation: dsr-modal-in 180ms cubic-bezier(.2,.8,.2,1); }
.dsr-modal__head { display: flex; align-items: center; gap: 9px; }
.dsr-modal__icon { width: 30px; height: 30px; display: grid; place-items: center; flex: none; border-radius: 9px; background: color-mix(in srgb, var(--dsr-red) 9%, var(--dsr-soft)); color: var(--dsr-red); }
.dsr-modal__title { margin: 0; font: var(--dsw-font-s-strong-15); font-size: 16px; letter-spacing: -.015em; }
.dsr-modal__text { margin: 12px 0 0; color: var(--dsr-secondary); font: var(--dsw-font-xxs-12); line-height: 19px; }
.dsr-modal__list { display: flex; flex-direction: column; gap: 4px; margin-top: 10px; padding: 8px 9px; border-radius: 8px; background: var(--dsr-soft); }
.dsr-modal__item { overflow: hidden; color: var(--dsr-secondary); font: var(--dsw-font-xxxs-11); text-overflow: ellipsis; white-space: nowrap; }
.dsr-modal__item::before { content: "·"; margin-right: 6px; color: var(--dsr-red); }
.dsr-modal__more { margin: 7px 0 0; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-modal__actions { display: flex; justify-content: flex-end; gap: 7px; margin-top: 18px; }
.dsr-modal__actions .dsr-button--danger { min-width: 92px; }
@keyframes dsr-modal-in { from { opacity: 0; transform: translateY(8px) scale(.985); } to { opacity: 1; transform: none; } }
.dsr-activity { padding-bottom: 36px; }
.dsr-activity__summary { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 0; margin: 3px 0 14px; border: 1px solid var(--dsr-line-soft); border-radius: 12px; background: color-mix(in srgb, var(--dsr-bg) 84%, var(--dsr-soft)); overflow: hidden; }
.dsr-activity__metric { min-width: 0; display: flex; align-items: center; gap: 9px; padding: 12px 14px; border: 0; border-left: 1px solid var(--dsr-line-soft); border-radius: 0; background: transparent; transition: background-color 140ms ease; }
.dsr-activity__metric:first-child { border-left: 0; }
.dsr-activity__metric:hover { background: color-mix(in srgb, var(--dsr-accent) 3%, transparent); }
.dsr-activity__metric-icon { width: 28px; height: 28px; display: grid; place-items: center; flex: none; border-radius: 8px; background: var(--dsr-soft); color: var(--dsr-muted); }
.dsr-activity__metric--tokens .dsr-activity__metric-icon { background: color-mix(in srgb, var(--dsr-accent) 9%, var(--dsr-soft)); color: var(--dsr-accent); }
.dsr-activity__metric--time .dsr-activity__metric-icon { background: color-mix(in srgb, var(--dsr-green) 9%, var(--dsr-soft)); color: var(--dsr-green); }
.dsr-activity__metric--sessions .dsr-activity__metric-icon { background: color-mix(in srgb, var(--dsr-amber) 10%, var(--dsr-soft)); color: var(--dsr-amber); }
.dsr-activity__metric-copy { min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.dsr-activity__metric-label { color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); white-space: nowrap; }
.dsr-activity__metric-value { color: var(--dsr-text); font: var(--dsw-font-s-strong-14); font-size: 16px; letter-spacing: -.02em; font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dsr-activity__panel { margin-top: 10px; padding: 14px 15px 13px; border: 1px solid var(--dsr-line-soft); border-radius: 13px; background: var(--dsr-bg); box-shadow: 0 1px 2px rgba(16, 24, 40, .025); }
.dsr-activity__panel-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 25px; }
.dsr-activity__panel-title { display: flex; align-items: center; gap: 6px; color: var(--dsr-text); font: var(--dsw-font-xxs-strong-12); }
.dsr-activity__panel-title .dsr-icon { color: var(--dsr-muted); }
.dsr-activity__modes { display: flex; align-items: center; gap: 2px; padding: 2px; border: 1px solid var(--dsr-line-soft); border-radius: 8px; background: var(--dsr-soft); }
.dsr-activity__mode { min-width: 45px; display: flex; align-items: baseline; justify-content: center; gap: 4px; height: 25px; padding: 0 8px; border: 0; border-radius: 6px; background: transparent; color: var(--dsr-muted); font: var(--dsw-font-xs-13); cursor: pointer; transition: background-color 140ms ease, color 140ms ease, box-shadow 140ms ease; }
.dsr-activity__mode small { color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); font-weight: 400; }
.dsr-activity__mode:hover { color: var(--dsr-text); }
.dsr-activity__mode.is-active { background: var(--dsr-bg); color: var(--dsr-text); box-shadow: 0 1px 2px rgba(16, 24, 40, .08); }
.dsr-activity__mode.is-active small { color: var(--dsr-secondary); }
.dsr-activity__quiet { margin-top: 12px; padding: 17px 12px; border-radius: 9px; background: var(--dsr-soft); color: var(--dsr-muted); font: var(--dsw-font-xxs-12); text-align: center; }
.dsr-wall-panel { overflow: hidden; }
.dsr-activity__wall-meta { color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-wall__scroll { margin-top: 11px; overflow-x: auto; padding-bottom: 2px; scrollbar-color: var(--dsw-alias-scrollbar-bg-l2) transparent; }
.dsr-wall__inner { min-width: 666px; padding: 1px 0 2px; }
.dsr-wall__months { position: relative; height: 14px; margin-left: 21px; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-wall__month { position: absolute; top: 0; white-space: nowrap; transform: translateX(0); }
.dsr-wall__body { display: flex; align-items: flex-start; gap: 6px; }
.dsr-wall__days { display: grid; grid-template-rows: repeat(7, 10px); gap: 2px; width: 16px; padding-top: 1px; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); line-height: 10px; text-align: right; }
.dsr-wall__weeks { display: flex; gap: 2px; }
.dsr-wall__week { display: grid; grid-template-rows: repeat(7, 10px); gap: 2px; }
.dsr-wall__cell { width: 10px; height: 10px; display: block; border: 1px solid transparent; border-radius: 2px; background: color-mix(in srgb, var(--dsr-line-soft) 60%, var(--dsr-bg)); }
.dsr-wall__cell.is-level-1 { background: color-mix(in srgb, var(--dsr-accent) 16%, var(--dsr-soft)); }
.dsr-wall__cell.is-level-2 { background: color-mix(in srgb, var(--dsr-accent) 34%, var(--dsr-soft)); }
.dsr-wall__cell.is-level-3 { background: color-mix(in srgb, var(--dsr-accent) 58%, var(--dsr-soft)); }
.dsr-wall__cell.is-level-4 { background: var(--dsr-accent); }
.dsr-wall__cell.is-future { background: transparent; border-color: var(--dsr-line-soft); opacity: .5; }
[data-ds-dark-theme] .dsr-wall__cell { background: color-mix(in srgb, var(--dsr-line-soft) 48%, var(--dsr-bg)); }
[data-ds-dark-theme] .dsr-wall__cell.is-level-1 { background: color-mix(in srgb, var(--dsr-accent) 22%, var(--dsr-bg)); }
[data-ds-dark-theme] .dsr-wall__cell.is-level-2 { background: color-mix(in srgb, var(--dsr-accent) 40%, var(--dsr-bg)); }
.dsr-wall__legend { display: flex; align-items: center; justify-content: flex-end; gap: 4px; margin-top: 8px; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-wall__legend .dsr-wall__cell { width: 8px; height: 8px; }
.dsr-activity__detail-meta { color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); font-variant-numeric: tabular-nums; }
.dsr-activity__session-list { display: flex; flex-direction: column; margin-top: 9px; }
.dsr-activity__session { min-width: 0; display: grid; grid-template-columns: minmax(0, 1fr) auto auto auto; align-items: center; gap: 13px; padding: 9px 7px; border: 0; border-top: 1px solid var(--dsr-line-soft); background: transparent; color: var(--dsr-secondary); text-align: left; cursor: pointer; transition: background-color 130ms ease; }
.dsr-activity__session:first-child { border-top: 0; }
.dsr-activity__session:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dsr-activity__session-name { overflow: hidden; color: var(--dsr-text); font: var(--dsw-font-xxs-strong-12); text-overflow: ellipsis; white-space: nowrap; }
.dsr-activity__session-turns { color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); white-space: nowrap; }
.dsr-activity__session-value { color: var(--dsr-green); font: var(--dsw-font-xxxs-strong-11); font-variant-numeric: tabular-nums; white-space: nowrap; }
.dsr-activity__session-tokens { min-width: 64px; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); font-variant-numeric: tabular-nums; text-align: right; white-space: nowrap; }
.dsr-history-card .dsr-icon-btn.is-danger { flex: none; opacity: .55; }
.dsr-history-card:hover .dsr-icon-btn.is-danger, .dsr-history-card .dsr-icon-btn.is-danger:focus-visible { opacity: 1; }
@media (max-width: 860px) {
 .dsr-activity__summary { grid-template-columns: repeat(2, minmax(0, 1fr)); } .dsr-activity__metric:nth-child(3) { border-left: 0; border-top: 1px solid var(--dsr-line-soft); } .dsr-activity__metric:nth-child(4) { border-top: 1px solid var(--dsr-line-soft); }
}

@media (max-width: 560px) {
 .dsr-activity { padding-left: 16px; padding-right: 16px; } .dsr-activity__panel { padding: 12px 11px 11px; } .dsr-activity__panel-head { align-items: flex-start; flex-direction: column; gap: 8px; } .dsr-activity__modes { align-self: stretch; justify-content: flex-start; } .dsr-activity__session { grid-template-columns: minmax(0, 1fr) auto; row-gap: 3px; } .dsr-activity__session-value { text-align: right; } .dsr-activity__session-tokens { grid-column: 2; text-align: right; } .dsr-modal { padding: 16px; }
}

@media (prefers-reduced-motion: reduce) {
.dsr-modal, .dsr-modal__scrim{ animation: none !important; transition: none !important; }
}

.dsr-activity__summary { grid-template-columns: repeat(5, minmax(0, 1fr)); }
.dsr-activity__metric--calls .dsr-activity__metric-icon { background: color-mix(in srgb, #8b5cf6 12%, var(--dsr-soft)); color: #7c3aed; }
[data-ds-dark-theme] .dsr-activity__metric--calls .dsr-activity__metric-icon { background: color-mix(in srgb, #a78bfa 16%, var(--dsr-bg)); color: #c4b5fd; }
.dsr-activity__controls { display: flex; align-items: center; justify-content: flex-end; gap: 7px; flex-wrap: wrap; min-width: 0; }
.dsr-activity__chart-sub { margin: 5px 0 0; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
@media (max-width: 860px) {
 .dsr-activity__summary { grid-template-columns: repeat(2, minmax(0, 1fr)); } .dsr-activity__metric:nth-child(3) { border-left: 0; border-top: 1px solid var(--dsr-line-soft); } .dsr-activity__metric:nth-child(4) { border-top: 1px solid var(--dsr-line-soft); } .dsr-activity__metric:nth-child(5) { grid-column: 1 / -1; border-left: 0; border-top: 1px solid var(--dsr-line-soft); } .dsr-activity__controls { width: 100%; justify-content: space-between; }
}

@media (max-width: 560px) {
 .dsr-activity__controls { align-items: flex-start; flex-wrap: wrap; } .dsr-activity__modes { flex: 1 1 100%; justify-content: space-between; }
}

.dsr-settings { min-width: 0; height: 100%; display: flex; flex-direction: column; background: var(--dsr-bg); color: var(--dsr-text); }
.dsr-settings__head { display: flex; align-items: center; gap: 9px; padding: 16px 14px 12px; border-bottom: 1px solid var(--dsr-line-soft); flex: none; }
.dsr-settings__mark { width: 30px; height: 30px; display: grid; place-items: center; border: 1px solid var(--dsr-line); border-radius: 9px; background: var(--dsr-soft); color: var(--dsr-accent); flex: none; }
.dsr-settings__headcopy { min-width: 0; flex: 1; }
.dsr-settings__title { margin: 0; color: var(--dsr-text); font: var(--dsw-font-s-strong-14); letter-spacing: -.02em; }
.dsr-settings__sub { margin: 2px 0 0; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-settings__tabs { display: flex; gap: 3px; padding: 9px 12px; border-bottom: 1px solid var(--dsr-line-soft); flex: none; overflow-x: auto; scrollbar-width: none; }
.dsr-settings__tabs::-webkit-scrollbar { display: none; }
.dsr-settings__tab { flex: 1 0 auto; display: inline-flex; align-items: center; justify-content: center; gap: 5px; height: 28px; padding: 0 9px; border: 0; border-radius: 7px; background: transparent; color: var(--dsr-muted); font: var(--dsw-font-xxs-strong-12); white-space: nowrap; cursor: pointer; transition: background-color 140ms ease, color 140ms ease; }
.dsr-settings__tab .dsr-icon { opacity: .75; }
.dsr-settings__tab:hover { color: var(--dsr-text); background: var(--dsw-alias-interactive-bg-hover); }
.dsr-settings__tab.is-active { background: var(--dsr-soft); color: var(--dsr-text); box-shadow: 0 1px 2px rgba(16, 24, 40, .06); }
.dsr-settings__tab.is-active .dsr-icon { opacity: 1; color: var(--dsr-accent); }
.dsr-settings__tab:focus-visible, .dsr-settings__range-btn:focus-visible { outline: 2px solid var(--dsr-focus); outline-offset: 1px; }
.dsr-settings__body { flex: 1; min-height: 0; overflow: auto; padding: 13px 14px 18px; scrollbar-color: var(--dsw-alias-scrollbar-bg-l2) transparent; }
.dsr-settings__section { display: flex; flex-direction: column; gap: 8px; animation: dsr-settings-in 180ms ease both; }
.dsr-settings__section-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.dsr-settings__section-title { color: var(--dsr-text); font: var(--dsw-font-xxs-strong-12); }
.dsr-settings__badge { padding: 2px 6px; border: 1px solid var(--dsr-line-soft); border-radius: 999px; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-settings__note { margin: 0; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); line-height: 17px; }
.dsr-settings__range { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 5px; margin-top: 2px; }
.dsr-settings__range-btn { height: 32px; border: 1px solid var(--dsr-line-soft); border-radius: 8px; background: var(--dsr-bg); color: var(--dsr-secondary); font: var(--dsw-font-xxs-12); cursor: pointer; transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease; }
.dsr-settings__range-btn:hover { border-color: var(--dsr-line); color: var(--dsr-text); background: var(--dsw-alias-interactive-bg-hover); }
.dsr-settings__range-btn.is-active { border-color: color-mix(in srgb, var(--dsr-accent) 36%, var(--dsr-line)); background: color-mix(in srgb, var(--dsr-accent) 8%, var(--dsr-soft)); color: var(--dsr-text); }
.dsr-settings__hint { margin: 2px 0 0; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); line-height: 16px; }
.dsr-settings__foot { display: flex; align-items: center; gap: 5px; padding: 10px 14px; border-top: 1px solid var(--dsr-line-soft); color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); flex: none; }
.dsr-page__settings { display: none; min-width: 0; min-height: 0; overflow: hidden; border-left: 1px solid var(--dsr-line); background: var(--dsr-bg); }
.dsr-page__body.has-settings { grid-template-columns: minmax(0, 1fr) minmax(320px, 380px); }
.dsr-page__body.has-settings .dsr-page__settings { display: block; }
.dsr-dock .dsr-prefs__menu--dock { inset: 0; width: auto; max-height: none; padding: 0; overflow: hidden; border-radius: inherit; background: var(--dsr-bg); box-shadow: none; }
.dsr-dock .dsr-settings { height: 100%; }
.dsr-dock .dsr-settings__head { padding: 13px 12px 10px; }
.dsr-dock .dsr-settings__body { padding: 10px 12px 14px; }
.dsr-dock .dsr-settings__note { display: block; }
@keyframes dsr-settings-in { from { opacity: 0; transform: translateX(5px); } to { opacity: 1; transform: none; } }
@media (prefers-reduced-motion: reduce) {
 .dsr-settings__section { animation: none; }
}

@container dsr-page (max-width: 1120px) {
 .dsr-page__body.has-settings { grid-template-columns: minmax(0, 1fr) minmax(300px, 350px); }
}

@container dsr-page (max-width: 900px) {
 .dsr-page__body.has-settings { grid-template-columns: minmax(0, 1fr); } .dsr-page__body.has-settings .dsr-page__list { display: none; } .dsr-page__body.has-settings .dsr-page__settings { display: block; border-left: 0; border-top: 1px solid var(--dsr-line); }
}

@media (max-width: 980px) {
 .dsr-page__body.has-settings { grid-template-columns: minmax(0, 1fr); } .dsr-page__body.has-settings .dsr-page__list { display: none; } .dsr-page__body.has-settings .dsr-page__settings { display: block; border-left: 0; border-top: 1px solid var(--dsr-line); }
}

@media (max-width: 680px) {
 .dsr-board__headmeta { width: 100%; min-width: 0; }
}

@media (max-width: 560px) {
 .dsr-settings__range { grid-template-columns: minmax(0, 1fr); } .dsr-settings__tabs { padding-left: 10px; padding-right: 10px; }
}

.dsr-token__group-switch { display: inline-flex; align-items: center; gap: 2px; padding: 2px; border: 1px solid var(--dsr-line-soft); border-radius: 8px; background: var(--dsr-soft); }
.dsr-token__group-btn { display: inline-flex; align-items: center; justify-content: center; gap: 4px; height: 25px; padding: 0 8px; border: 0; border-radius: 6px; background: transparent; color: var(--dsr-muted); font: var(--dsw-font-xxxs-strong-11); cursor: pointer; transition: background-color 140ms ease, color 140ms ease, box-shadow 140ms ease; }
.dsr-token__group-btn:hover { color: var(--dsr-text); }
.dsr-token__group-btn.is-active { background: var(--dsr-bg); color: var(--dsr-text); box-shadow: 0 1px 2px rgba(16, 24, 40, .08); }
.dsr-token__group-btn:focus-visible { outline: 2px solid color-mix(in srgb, var(--dsr-accent) 48%, transparent); outline-offset: 1px; }
.dsr-token__layout { display: grid; grid-template-columns: minmax(255px, .78fr) minmax(0, 1.3fr); align-items: stretch; gap: 20px; margin-top: 12px; }
.dsr-token__pie-col { min-width: 0; display: flex; flex-direction: column; align-items: center; gap: 10px; padding: 7px 20px 4px 4px; border-right: 1px solid var(--dsr-line-soft); }
.dsr-token__pie { position: relative; width: 172px; height: 172px; flex: none; }
.dsr-token__pie svg { display: block; width: 100%; height: 100%; }
.dsr-token__pie-center { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 1px; pointer-events: none; text-align: center; }
.dsr-token__pie-center strong { color: var(--dsr-text); font: var(--dsw-font-s-strong-14); font-size: 20px; letter-spacing: -.03em; font-variant-numeric: tabular-nums; }
.dsr-token__pie-center small { color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-token__legend { width: 100%; max-height: 132px; overflow-y: auto; scrollbar-color: var(--dsw-alias-scrollbar-bg-l2) transparent; }
.dsr-token__legend-row { min-width: 0; min-height: 26px; display: grid; grid-template-columns: 8px minmax(0, 1fr) auto 31px; align-items: center; gap: 8px; border-top: 1px solid var(--dsr-line-soft); }
.dsr-token__legend-row:first-child { border-top: 0; }
.dsr-token__dot { width: 8px; height: 8px; display: block; border-radius: 50%; }
.dsr-token__legend-name { min-width: 0; overflow: hidden; color: var(--dsr-text); font: var(--dsw-font-xxs-strong-12); font-size: 11px; text-overflow: ellipsis; white-space: nowrap; }
.dsr-token__legend-value { color: var(--dsr-secondary); font: var(--dsw-font-xxxs-strong-11); font-variant-numeric: tabular-nums; white-space: nowrap; }
.dsr-token__legend-share { min-width: 31px; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); font-variant-numeric: tabular-nums; text-align: right; }
.dsr-token__bar-col { min-width: 0; display: flex; flex-direction: column; padding: 2px 2px 0 0; }
.dsr-token__bar-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; min-height: 19px; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-token__bar-head > span:first-child { color: var(--dsr-secondary); font-weight: 600; }
.dsr-token__bar-total { font-variant-numeric: tabular-nums; white-space: nowrap; }
.dsr-token__bars { position: relative; flex: 1; min-height: 202px; display: flex; align-items: stretch; padding: 16px 0 0; border-bottom: 1px solid var(--dsr-line-soft); }
.dsr-token__grid { position: absolute; inset: 16px 0 0; display: flex; flex-direction: column; justify-content: space-between; pointer-events: none; }
.dsr-token__grid i { display: block; border-top: 1px dashed color-mix(in srgb, var(--dsr-line-soft) 82%, transparent); }
.dsr-token__bar-list { position: relative; z-index: 1; width: 100%; display: flex; align-items: stretch; gap: 9px; padding: 0 3px; }
.dsr-token__bar { min-width: 0; flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: flex-end; gap: 8px; padding: 0; border: 0; background: transparent; color: var(--dsr-muted); outline: none; }
.dsr-token__bar-plot { width: 100%; flex: 1; display: flex; align-items: flex-end; justify-content: center; min-height: 0; }
.dsr-token__bar-fill { display: block; width: min(31px, 74%); min-height: 3px; border-radius: 4px 4px 2px 2px; box-shadow: inset 0 1px rgba(255, 255, 255, .2); transition: height 280ms cubic-bezier(.2,.8,.2,1), filter 140ms ease; }
.dsr-token__bar:hover .dsr-token__bar-fill, .dsr-token__bar:focus-visible .dsr-token__bar-fill { filter: saturate(1.15) brightness(1.05); }
.dsr-token__bar:focus-visible .dsr-token__bar-plot { outline: 2px solid color-mix(in srgb, var(--dsr-accent) 46%, transparent); outline-offset: 3px; border-radius: 4px; }
.dsr-token__bar-label { width: 100%; min-height: 28px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; padding: 0 2px; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); line-height: 1.35; text-align: center; overflow-wrap: anywhere; }
.dsr-token__bar.is-other .dsr-token__bar-label { color: var(--dsr-muted); }
.dsr-token__axis { display: flex; align-items: center; gap: 8px; padding: 5px 3px 0; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); font-variant-numeric: tabular-nums; }
.dsr-token__axis span:last-child { margin-left: auto; }
@media (max-width: 860px) {
 .dsr-token__layout { grid-template-columns: minmax(0, 1fr); gap: 14px; } .dsr-token__pie-col { flex-direction: row; justify-content: center; align-items: center; gap: 18px; padding: 2px 0 12px; border-right: 0; border-bottom: 1px solid var(--dsr-line-soft); } .dsr-token__pie { width: 150px; height: 150px; } .dsr-token__legend { flex: 1; min-width: 0; max-height: 112px; } .dsr-token__bar-col { padding: 0; } .dsr-token__bars { min-height: 180px; }
}

@media (max-width: 560px) {
 .dsr-token__pie-col { flex-direction: column; gap: 8px; padding: 0 0 10px; } .dsr-token__pie { width: 142px; height: 142px; } .dsr-token__legend { width: 100%; max-height: none; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 12px; } .dsr-token__legend-row { min-height: 25px; } .dsr-token__bar-list { gap: 5px; padding: 0 1px; } .dsr-token__bars { min-height: 160px; } .dsr-token__bar-label { font-size: 10px; } .dsr-token__group-switch { width: 100%; } .dsr-token__group-btn { flex: 1; }
}
 .dsr-workspace-card__pin:focus-visible{ outline: 2px solid var(--dsr-accent); outline-offset: 2px; }
.dsr-workspace-card-slot { position: relative; display: flex; min-width: 0; }
.dsr-workspace-card-slot > .dsr-workspace-card { width: 100%; flex: 1; }
.dsr-workspace-card-slot .dsr-workspace-card__title { padding-right: 24px; }
.dsr-workspace-card-slot .dsr-workspace-card__arrow { display: none; }
.dsr-workspace-card__pin { position: absolute; top: 9px; right: 9px; z-index: 2; width: 26px !important; height: 26px !important; border: 1px solid var(--dsr-line-soft); border-radius: 8px; background: color-mix(in srgb, var(--dsr-bg) 84%, transparent); opacity: .72; }
.dsr-workspace-card__pin:hover, .dsr-workspace-card__pin.is-active { opacity: 1; }
.dsr-workspace-card__pin.is-active { border-color: color-mix(in srgb, var(--dsr-accent) 34%, var(--dsr-line)); }

.dsr-rangebar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 11px; padding: 9px 10px; border: 1px solid var(--dsr-line-soft); border-radius: 10px; background: color-mix(in srgb, var(--dsr-soft) 58%, transparent); }
.dsr-rangebar__field { display: inline-flex; align-items: center; gap: 5px; height: 27px; padding: 0 8px 0 9px; border: 1px solid var(--dsr-line); border-radius: 7px; background: var(--dsr-bg); color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-rangebar__field:focus-within { border-color: color-mix(in srgb, var(--dsr-accent) 46%, var(--dsr-line)); box-shadow: 0 0 0 2px color-mix(in srgb, var(--dsr-accent) 12%, transparent); }
.dsr-rangebar__label { color: var(--dsr-muted); }
.dsr-rangebar__field input { height: 25px; min-width: 118px; border: 0; background: transparent; color: var(--dsr-text); font: var(--dsw-font-xxxs-strong-11); font-variant-numeric: tabular-nums; outline: none; color-scheme: light dark; }
.dsr-rangebar__grains, .dsr-rangebar__quick { display: inline-flex; align-items: center; gap: 2px; padding: 2px; border: 1px solid var(--dsr-line-soft); border-radius: 8px; background: var(--dsr-bg); }
.dsr-rangebar__grain, .dsr-rangebar__preset { height: 23px; min-width: 30px; padding: 0 7px; border: 0; border-radius: 6px; background: transparent; color: var(--dsr-muted); font: var(--dsw-font-xxxs-strong-11); cursor: pointer; transition: background-color 130ms ease, color 130ms ease; }
.dsr-rangebar__grain:hover, .dsr-rangebar__preset:hover { color: var(--dsr-text); background: color-mix(in srgb, var(--dsr-text) 6%, transparent); }
.dsr-rangebar__grain.is-active { background: var(--dsr-accent); color: var(--dsw-alias-label-primary-inverted); }
.dsr-rangebar__grain:focus-visible, .dsr-rangebar__preset:focus-visible { outline: 2px solid color-mix(in srgb, var(--dsr-accent) 52%, transparent); outline-offset: 1px; }
.dsr-rangebar__resolved { margin-left: auto; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); font-variant-numeric: tabular-nums; white-space: nowrap; }
.dsr-wall__cell.is-outside { opacity: .26; }

.dsr-file-pill.is-change { gap: 5px; }
.dsr-file-pill__tool { flex: none; padding: 0 4px; border-radius: 4px; background: color-mix(in srgb, var(--dsr-accent) 10%, transparent); color: var(--dsr-accent); font: var(--dsw-font-xxxs-11); }
@media (max-width: 560px) {
 .dsr-rangebar__resolved { margin-left: 0; white-space: normal; } .dsr-rangebar__field input { min-width: 104px; }
}

/* ---- monitoring: stall, wait, throughput, tool cost ---------------------- */
.dsr-badge.is-alert { color: var(--dsr-red); border-color: color-mix(in srgb, var(--dsr-red) 32%, var(--dsr-line)); background: color-mix(in srgb, var(--dsr-red) 7%, var(--dsr-bg)); }
.dsr-session-row.is-stalled .dsr-dot { background: var(--dsr-red); box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsr-red) 14%, transparent); animation: none; }
.dsr-card.is-stalled { --dsr-tone: var(--dsr-red); }
.dsr-card.is-stalled .dsr-card__live { border-color: color-mix(in srgb, var(--dsr-red) 24%, transparent); background: color-mix(in srgb, var(--dsr-red) 7%, transparent); }
.dsr-card.is-stalled .dsr-card__live .dsr-icon, .dsr-card.is-stalled .dsr-card__live .dsr-tool-glyph { color: var(--dsr-red); }
.dsr-stat[data-tone="red"] .dsr-stat__icon { color: var(--dsr-red); background: color-mix(in srgb, var(--dsr-red) 8%, var(--dsr-soft)); border-color: color-mix(in srgb, var(--dsr-red) 22%, var(--dsr-line-soft)); }
.dsr-page__stats .dsr-stat[data-tone="red"] .dsr-stat__icon { color: var(--dsr-red); background: none; border: 0; }

/* sort switch on the recent board */
.dsr-sort { display: inline-flex; align-items: center; gap: 4px; height: 24px; padding: 0 6px 0 7px; border: 1px solid var(--dsr-line-soft); border-radius: 7px; background: var(--dsr-bg); color: var(--dsr-muted); cursor: pointer; }
.dsr-sort:hover { border-color: color-mix(in srgb, var(--dsr-accent) 26%, var(--dsr-line-soft)); color: var(--dsr-secondary); }
.dsr-sort .dsr-icon { flex: none; }
.dsr-sort__select { appearance: none; border: 0; background: transparent; color: inherit; font: var(--dsw-font-xxxs-11); padding: 0 1px; cursor: pointer; outline: none; }
.dsr-sort__select:focus-visible { outline: 2px solid var(--dsr-focus); outline-offset: 1px; border-radius: 4px; }

/* statistics: session time cost — wall-clock (merged) vs summed */
.dsr-time__summary { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 14px; margin: 0 0 10px; }
.dsr-time__total { display: inline-flex; align-items: baseline; gap: 5px; padding: 2px 9px; border: 1px solid transparent; border-radius: 999px; color: var(--dsr-muted); font-variant-numeric: tabular-nums; }
.dsr-time__total strong { color: var(--dsr-secondary); font: var(--dsw-font-s-strong-14); }
.dsr-time__total small { font: var(--dsw-font-xxxs-11); }
.dsr-time__total.is-active { border-color: color-mix(in srgb, var(--dsr-accent) 30%, var(--dsr-line)); background: color-mix(in srgb, var(--dsr-accent) 8%, var(--dsr-soft)); }
.dsr-time__total.is-active strong { color: var(--dsr-text); }
.dsr-time__total.is-muted strong { color: var(--dsr-muted); }
.dsr-time__hint { margin-left: auto; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-time__rows { display: flex; flex-direction: column; gap: 4px; }
.dsr-time__row { display: grid; grid-template-columns: minmax(72px, 176px) minmax(0, 1fr) 62px; align-items: center; gap: 10px; padding: 3px 6px; border-radius: 7px; }
.dsr-time__row:hover { background: color-mix(in srgb, var(--dsr-text) 4%, transparent); }
.dsr-time__name { min-width: 0; overflow: hidden; color: var(--dsr-text); font: var(--dsw-font-xs); text-overflow: ellipsis; white-space: nowrap; }
.dsr-time__track { position: relative; height: 10px; border-radius: 5px; background: color-mix(in srgb, var(--dsr-text) 7%, transparent); overflow: hidden; }
.dsr-time__seg { position: absolute; top: 1px; bottom: 1px; border-radius: 3px; background: color-mix(in srgb, var(--dsr-accent) 72%, transparent); }
.dsr-time__row:hover .dsr-time__seg { background: var(--dsr-accent); }
.dsr-time__track.is-bar .dsr-time__seg { top: 2px; bottom: 2px; }
.dsr-time__value { color: var(--dsr-secondary); text-align: right; font: var(--dsw-font-xxxs-11); font-variant-numeric: tabular-nums; white-space: nowrap; }
@media (max-width: 560px) {
  .dsr-time__row { grid-template-columns: minmax(0, 1fr) 58px; }
  .dsr-time__track { grid-column: 1 / -1; order: 3; margin-top: 3px; }
  .dsr-time__hint { margin-left: 0; flex-basis: 100%; }
}

/* ---- fullscreen session detail ------------------------------------------- */
.dsr-detail__scrim { position: fixed; inset: 0; z-index: 900; background: color-mix(in srgb, #05070d 60%, transparent); animation: dsr-fade 140ms ease-out; }
.dsr-detail.is-fullscreen { position: fixed; inset: 22px; z-index: 901; width: auto; max-width: none; height: auto; max-height: none; overflow: hidden; border: 1px solid var(--dsr-line); border-radius: 18px; background: var(--dsr-bg); box-shadow: 0 34px 90px -34px rgba(0, 0, 0, .55); animation: dsr-detail-in 170ms cubic-bezier(.2,.8,.2,1); }
.dsr-detail.is-fullscreen .dsr-detail__body { max-height: none; }
.dsr-dock:has(.dsr-detail.is-fullscreen) { -webkit-backdrop-filter: none; backdrop-filter: none; }
.dsr-detail.is-fullscreen .dsr-detail-stats { grid-template-columns: repeat(6, minmax(0, 1fr)); }
@keyframes dsr-detail-in { from { opacity: 0; transform: translateY(7px) scale(.996); } to { opacity: 1; transform: none; } }
@media (max-width: 760px) {
  .dsr-detail.is-fullscreen { inset: 8px; border-radius: 13px; }
  .dsr-detail.is-fullscreen .dsr-detail-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}

/* ---- branch relations --------------------------------------------------- */

/* ---- summarised rounds -------------------------------------------------- */

/* statistics: scope picker (workspaces / sessions) + collapsible time panel */
.dsr-scope__chips { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; margin-top: 11px; }
.dsr-scope__chip { display: inline-flex; align-items: center; gap: 5px; height: 25px; padding: 0 9px; border: 1px solid var(--dsr-line-soft); border-radius: 999px; background: var(--dsr-bg); color: var(--dsr-secondary); font: var(--dsw-font-xxxs-11); cursor: pointer; }
.dsr-scope__chip small { color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-scope__chip:hover { border-color: color-mix(in srgb, var(--dsr-accent) 28%, var(--dsr-line)); color: var(--dsr-text); }
.dsr-scope__chip.is-active { border-color: color-mix(in srgb, var(--dsr-accent) 46%, var(--dsr-line)); background: color-mix(in srgb, var(--dsr-accent) 12%, var(--dsr-bg)); color: var(--dsr-text); font-weight: 600; }
.dsr-scope__note { margin: 8px 0 0; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-scope__picker { margin-top: 9px; padding: 9px; border: 1px solid var(--dsr-line-soft); border-radius: 10px; background: var(--dsr-soft); }
.dsr-scope__search { width: 100%; height: 28px; padding: 0 9px; border: 1px solid var(--dsr-line-soft); border-radius: 8px; background: var(--dsr-bg); color: var(--dsr-text); font: var(--dsw-font-xxs-12); }
.dsr-scope__search:focus-visible { outline: 2px solid color-mix(in srgb, var(--dsr-accent) 45%, transparent); outline-offset: 1px; }
.dsr-scope__list { display: flex; flex-direction: column; gap: 2px; max-height: 232px; margin-top: 7px; overflow-y: auto; }
.dsr-scope__row { display: grid; grid-template-columns: 14px minmax(0, 1fr) auto; align-items: center; gap: 8px; padding: 5px 7px; border: 1px solid transparent; border-radius: 7px; background: transparent; color: var(--dsr-secondary); font: var(--dsw-font-xxs-12); text-align: left; cursor: pointer; }
.dsr-scope__row:hover { background: color-mix(in srgb, var(--dsr-text) 5%, transparent); }
.dsr-scope__row.is-on { border-color: color-mix(in srgb, var(--dsr-accent) 34%, var(--dsr-line)); background: color-mix(in srgb, var(--dsr-accent) 10%, var(--dsr-bg)); color: var(--dsr-text); }
.dsr-scope__row .dsr-icon { color: var(--dsr-muted); }
.dsr-scope__row.is-on .dsr-icon { color: var(--dsr-accent); }
.dsr-scope__row-title { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsr-scope__row-meta { color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); white-space: nowrap; }
.dsr-time__toggle { border: 0; padding: 0; background: transparent; cursor: pointer; }
.dsr-time__toggle:hover { color: var(--dsr-accent); }
.dsr-time__toggle small { color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); font-variant-numeric: tabular-nums; }
.dsr-activity__panel.is-collapsed { padding-bottom: 11px; }
.dsr-workspace-card-slot .dsr-workspace-card__stats { position: absolute; top: 9px; right: 41px; z-index: 2; width: 26px !important; height: 26px !important; border: 1px solid var(--dsr-line-soft); border-radius: 8px; background: color-mix(in srgb, var(--dsr-bg) 84%, transparent); opacity: .72; }
.dsr-workspace-card-slot .dsr-workspace-card__stats:hover { opacity: 1; }
/* Settings: the stall safety window is a number field, not a preset list. */
.dsr-settings__unit { display: flex; align-items: center; gap: 5px; }
.dsr-settings__num { width: 54px; height: 26px; padding: 0 7px; border: 1px solid var(--dsr-line-soft); border-radius: 7px; background: var(--dsr-bg); color: var(--dsr-text); font: var(--dsw-font-xxs-12); font-variant-numeric: tabular-nums; text-align: right; }
.dsr-settings__num:focus-visible { outline: 2px solid color-mix(in srgb, var(--dsr-accent) 45%, transparent); outline-offset: 1px; }
.dsr-settings__suffix { color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-settings__reset { height: 22px; padding: 0 7px; border: 1px solid var(--dsr-line-soft); border-radius: 6px; background: transparent; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); cursor: pointer; }
.dsr-settings__reset:hover { color: var(--dsr-accent); border-color: color-mix(in srgb, var(--dsr-accent) 34%, var(--dsr-line)); }
@keyframes dsr-ws-flash { from { background: color-mix(in srgb, var(--dsr-accent) 20%, transparent); } to { background: transparent; } }
/* One click opens the side panel, two clicks blow it up: both get a small, cheap motion. */
@keyframes dsr-panel-in { from { opacity: 0; transform: translateY(4px) scale(.995); } to { opacity: 1; transform: none; } }
@keyframes dsr-full-in { from { opacity: 0; transform: scale(.985); } to { opacity: 1; transform: none; } }
@keyframes dsr-scrim-in { from { opacity: 0; } to { opacity: 1; } }
.dsr-detail { animation: dsr-panel-in .16s cubic-bezier(.2,.7,.2,1) both; transition: box-shadow .18s ease; }
.dsr-detail.is-fullscreen { animation: dsr-full-in .19s cubic-bezier(.2,.8,.2,1) both; will-change: transform, opacity; }
.dsr-detail__scrim { animation: dsr-scrim-in .16s ease-out both; }.dsr-card{ transition: background-color .13s ease, transform .13s ease, border-color .13s ease; }
.dsr-card:active { transform: scale(.995); }
@media (prefers-reduced-motion: reduce) {
.dsr-detail, .dsr-detail.is-fullscreen, .dsr-detail__scrim, .dsr-card{ animation: none !important; transition: none !important; }
}

@media (max-width: 560px) {
 .dsr-scope__row-meta { display: none; }
}

/* Conversation tree: the right-Sidebar surface that carries a session's rounds,
   the branches cut from them, and the one small floating button that opens it. */
.dsr-cv { display: flex; flex-direction: column; gap: 16px; height: 100%; min-height: 0; overflow: auto; padding: 0 12px 24px; color: var(--dsr-text); font-family: var(--dsw-font-family); scrollbar-gutter: stable; scrollbar-color: var(--dsw-alias-scrollbar-bg-l2) transparent; overscroll-behavior: contain; container-type: inline-size; }
.dsr-cv, .dsr-cv * { box-sizing: border-box; }
.dsr-cv__head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
.dsr-cv__headcopy { min-width: 0; }
.dsr-cv__title { display: flex; align-items: center; gap: 6px; margin: 0; color: var(--dsr-text); font: var(--dsw-font-s-strong-14); }
.dsr-cv__sub { margin: 3px 0 0; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-cv__actions { display: flex; align-items: center; gap: 2px; flex: none; }
.dsr-cv__path { display: flex; flex-wrap: wrap; align-items: center; gap: 1px; }
.dsr-cv__crumb { max-width: 132px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: 1px 5px; border: 0; border-radius: 5px; background: transparent; color: var(--dsr-secondary); font: var(--dsw-font-xxxs-11); cursor: pointer; }
.dsr-cv__crumb:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsr-text); }
.dsr-cv__crumb.is-current { background: color-mix(in srgb, var(--dsr-accent) 10%, transparent); color: var(--dsr-text); font-weight: 600; cursor: default; }
.dsr-cv__crumbsep { color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-cv__notice { display: flex; align-items: center; gap: 6px; padding: 6px 8px; border: 1px solid var(--dsr-line-soft); border-radius: 8px; background: var(--dsr-soft); color: var(--dsr-secondary); font: var(--dsw-font-xxxs-11); }
.dsr-cv__notice.is-error { border-color: color-mix(in srgb, var(--dsr-red) 34%, var(--dsr-line)); color: var(--dsr-red); }
.dsr-cv__notice.is-done { border-color: color-mix(in srgb, var(--dsr-green) 34%, var(--dsr-line)); color: var(--dsr-green); }
.dsr-cv__noticetext { flex: 1 1 auto; min-width: 0; }
.dsr-cv__link { flex: none; padding: 0; border: 0; background: transparent; color: var(--dsr-accent); font: var(--dsw-font-xxxs-11); cursor: pointer; }
.dsr-cv__link:hover { text-decoration: underline; }
.dsr-cv__body { flex: none; display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.dsr-cv__empty { display: flex; flex-direction: column; gap: 8px; padding: 10px; border: 1px dashed color-mix(in oklab, currentColor 20%, transparent); border-radius: 10px; }
.dsr-cv__hint { display: flex; align-items: center; gap: 8px; margin: 0; padding: 4px 8px; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); line-height: 1.6; }
.dsr-cv__hint.is-error { color: var(--dsr-red); }
.dsr-cv__node { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.dsr-cv__noderow { display: flex; align-items: flex-start; gap: 4px; padding: 8px 4px; border-radius: 8px; min-width: 0; }
.dsr-cv__noderow:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dsr-cv__node.is-current > .dsr-cv__noderow { background: color-mix(in srgb, var(--dsr-accent) 9%, transparent); }
.dsr-cv__chev { flex: none; width: 24px; height: 28px; display: grid; place-items: center; border: 0; border-radius: 4px; background: transparent; color: var(--dsr-secondary); cursor: pointer; }
.dsr-cv__chev:hover { color: var(--dsr-text); background: color-mix(in srgb, var(--dsr-text) 8%, transparent); }
.dsr-cv__nodetitle { display: flex; align-items: flex-start; gap: 6px; flex: 1 1 auto; min-width: 0; min-height: 28px; padding: 4px 0; border: 0; border-radius: 4px; background: transparent; text-align: left; cursor: pointer; }
.dsr-cv__nodetitle:focus-visible { outline: 2px solid color-mix(in srgb, var(--dsr-accent) 45%, transparent); outline-offset: -1px; }
.dsr-cv__kind { flex: none; width: 17px; height: 17px; display: grid; place-items: center; border-radius: 5px; background: color-mix(in srgb, var(--dsr-text) 7%, transparent); color: var(--dsr-muted); }
.dsr-cv__kind.is-fork { background: color-mix(in srgb, var(--dsr-accent) 14%, transparent); color: var(--dsr-accent); }
.dsr-cv__kind.is-subagent { background: color-mix(in srgb, var(--dsr-accent) 12%, transparent); color: var(--dsr-accent); }
.dsr-cv__kind.is-root { background: color-mix(in srgb, var(--dsr-text) 10%, transparent); color: var(--dsr-secondary); }
.dsr-cv__name { min-width: 0; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow-wrap: anywhere; color: var(--dsr-text); font: var(--dsw-font-xs-strong-13); line-height: 20px; }
.dsr-cv__node.is-current > .dsr-cv__noderow .dsr-cv__name { font-weight: 600; }
.dsr-cv__current { flex: none; height: 14px; padding: 0 4px; border-radius: 4px; background: color-mix(in srgb, var(--dsr-accent) 16%, transparent); color: var(--dsr-accent); font: var(--dsw-font-xxxs-11); line-height: 14px; }
.dsr-cv__nodemeta { margin: -4px 0 4px 32px; color: var(--dsr-secondary); font: var(--dsw-font-xxxs-11); line-height: 18px; }
.dsr-cv__nodeact { flex: none; width: 28px; height: 28px; display: grid; place-items: center; border: 0; border-radius: 4px; background: transparent; color: var(--dsr-muted); opacity: .5; cursor: pointer; }
.dsr-cv__noderow:hover .dsr-cv__nodeact, .dsr-cv__nodeact:focus-visible { opacity: .9; }
.dsr-cv__nodeact:hover { color: var(--dsr-red); background: color-mix(in srgb, var(--dsr-red) 12%, transparent); }
.dsr-cv__confirm { display: flex; flex-direction: column; gap: 7px; margin: 2px 0 4px 20px; padding: 8px 10px; border: 1px solid color-mix(in srgb, var(--dsr-red) 32%, var(--dsr-line)); border-radius: 8px; background: color-mix(in srgb, var(--dsr-red) 7%, transparent); }
.dsr-cv__confirmtext { margin: 0; color: var(--dsr-secondary); font: var(--dsw-font-xxxs-11); line-height: 1.6; }
.dsr-cv__confirmrow { display: flex; gap: 6px; }
.dsr-cv__rounds { display: flex; flex-direction: column; gap: 12px; margin: 0 0 8px 12px; padding-left: 12px; border-left: 1px solid var(--dsr-line-soft); min-width: 0; }
.dsr-cv__round { display: flex; flex-direction: column; gap: 6px; min-width: 0; padding: 0 0 12px; border-bottom: 1px solid var(--dsr-line-soft); }
.dsr-cv__roundrow { display: flex; align-items: center; gap: 4px; min-height: 28px; border-radius: 4px; }
.dsr-cv__roundrow:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dsr-cv__dot { flex: none; width: 6px; height: 6px; margin-left: 4px; border-radius: 50%; background: var(--dsr-muted); }
.dsr-cv__dot.is-done { background: var(--dsr-green); }
.dsr-cv__dot.is-running { background: var(--dsr-accent); animation: dsr-pulse 1.6s ease-in-out infinite; }
.dsr-cv__dot.is-error { background: var(--dsr-red); }
.dsr-cv__dot.is-open { background: var(--dsr-amber); }
.dsr-cv__roundmain { display: flex; align-items: center; gap: 8px; flex: 1 1 auto; min-width: 0; min-height: 28px; padding: 0 4px; border: 0; border-radius: 4px; background: transparent; text-align: left; cursor: pointer; }
.dsr-cv__roundmain:focus-visible { outline: 2px solid color-mix(in srgb, var(--dsr-accent) 45%, transparent); outline-offset: -1px; }
.dsr-cv__idx { flex: none; color: var(--dsr-text); font: var(--dsw-font-xxs-strong-12); font-variant-numeric: tabular-nums; }
.dsr-cv__digest { margin: 0 0 0 18px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--dsr-secondary); font: var(--dsw-font-xxxs-11); line-height: 18px; }
.dsr-cv__forkbtn { flex: none; display: grid; place-items: center; width: 28px; height: 28px; padding: 0; border: 0; border-radius: 4px; background: transparent; color: var(--dsr-secondary); opacity: .6; cursor: pointer; transition: background-color 130ms ease, color 130ms ease; }
.dsr-cv__roundrow:hover .dsr-cv__forkbtn, .dsr-cv__forkbtn.is-busy, .dsr-cv__forkbtn:focus-visible { opacity: 1; background: color-mix(in srgb, var(--dsr-accent) 11%, transparent); color: var(--dsr-accent); }
@media (hover: none) { .dsr-cv__forkbtn { opacity: .7; } }
.dsr-cv__legend { margin: 12px 0 0; padding: 9px 2px 0; border-top: 1px solid var(--dsr-line-soft); color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); line-height: 1.65; }
/* Sub-agent traces: their own collapsible section, never mixed into the rounds
   they were spawned from. The checkbox is the section's own switch. */
.dsr-cv__traces { margin-top: 4px; border: 1px solid var(--dsr-line-soft); border-radius: 10px; background: color-mix(in srgb, var(--dsr-soft) 46%, transparent); overflow: hidden; }
.dsr-cv__traces.is-open { background: color-mix(in srgb, var(--dsr-soft) 22%, transparent); }
.dsr-cv__traceshead { display: flex; align-items: center; gap: 8px; min-height: 34px; padding: 3px 8px 3px 3px; }
.dsr-cv__tracestoggle { flex: 1; min-width: 0; display: flex; align-items: center; gap: 6px; padding: 6px; border: 0; border-radius: 7px; background: transparent; color: var(--dsr-secondary); font: var(--dsw-font-xxxs-strong-11); text-align: left; cursor: pointer; transition: background-color 140ms ease, color 140ms ease; }
.dsr-cv__tracestoggle:hover { color: var(--dsr-text); background: color-mix(in srgb, var(--dsr-text) 4%, transparent); }
.dsr-cv__tracestoggle:focus-visible { outline: 2px solid var(--dsr-focus); outline-offset: 1px; }
.dsr-cv__tracecount { flex: none; min-width: 18px; height: 16px; padding: 0 5px; border-radius: 8px; background: color-mix(in srgb, var(--dsr-accent) 12%, transparent); color: var(--dsr-accent); font: var(--dsw-font-xxxs-strong-11); line-height: 16px; text-align: center; }
.dsr-cv__traceshow { flex: none; display: inline-flex; align-items: center; gap: 5px; padding: 4px 6px; border-radius: 6px; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); cursor: pointer; }
.dsr-cv__traceshow:hover { color: var(--dsr-text); background: color-mix(in srgb, var(--dsr-text) 4%, transparent); }
.dsr-cv__traceshow input { width: 12px; height: 12px; margin: 0; accent-color: var(--dsr-accent); cursor: pointer; }
.dsr-cv__tracebody { display: flex; flex-direction: column; gap: 10px; padding: 6px 10px 12px; border-top: 1px dashed var(--dsr-line-soft); }
.dsr-cv__tracebody .dsr-cv__nodemeta { margin-top: 2px; }
.dsr-cv__traces > .dsr-cv__hint { margin: 0; padding: 2px 12px 11px; }
.dsr-cv__forkbtn:hover { background: color-mix(in srgb, var(--dsr-accent) 18%, transparent); color: var(--dsr-accent); }
.dsr-cv__forkbtn:disabled { opacity: .3; cursor: not-allowed; }
.dsr-cv__branchcount { display: inline-flex; align-items: center; gap: 4px; align-self: flex-start; margin: 6px 0 0 8px; color: var(--dsr-accent); font: var(--dsw-font-xxxs-11); line-height: 20px; }
.dsr-cv__rounddetail { margin: 0 0 4px 8px; padding: 8px; border: 1px solid var(--dsr-line-soft); border-radius: 4px; background: var(--dsr-soft); }
.dsr-cv__request { margin-left: 18px; min-width: 0; color: var(--dsr-text); }
.dsr-cv__request .dsr-prose__text { color: var(--dsr-text); font: var(--dsw-font-xxs-12); line-height: 20px; }
.dsr-cv__request .dsr-prose:not(.is-open) .dsr-prose__text { max-height: 80px; overflow: hidden; }
.dsr-cv__execution { display: flex; flex-wrap: wrap; gap: 4px 12px; margin-left: 18px; color: var(--dsr-secondary); font: var(--dsw-font-xxxs-11); overflow-wrap: anywhere; }
.dsr-cv__changesbutton { display: flex; align-items: center; align-self: flex-start; flex-wrap: wrap; gap: 6px; margin-left: 18px; min-height: 28px; padding: 4px 8px; border: 1px solid var(--dsr-line-soft); border-radius: 4px; background: transparent; color: var(--dsr-secondary); font: var(--dsw-font-xxxs-11); cursor: pointer; text-align: left; }
.dsr-cv__changesbutton:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsr-accent); }
.dsr-cv__metrics { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 12px; margin-left: 18px; color: var(--dsr-secondary); font: var(--dsw-font-xxs-12); font-variant-numeric: tabular-nums; }
.dsr-cv__jump { display: inline-flex; align-items: center; gap: 4px; margin-left: auto; min-height: 28px; padding: 4px 6px; border: 0; border-radius: 4px; background: transparent; color: var(--dsr-accent); font: inherit; cursor: pointer; }
.dsr-cv__jump:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dsr-cv__jump:disabled { opacity: .4; cursor: default; }
.dsr-cv__roundmeta { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 5px; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-cv__roundmeta .is-error { color: var(--dsr-red); }
.dsr-cv__forknote { display: flex; align-items: center; gap: 5px; margin: 0 0 3px 22px; padding: 4px 7px; border-radius: 6px; background: var(--dsr-soft); color: var(--dsr-secondary); font: var(--dsw-font-xxxs-11); }
.dsr-cv__forknote.is-done { background: color-mix(in srgb, var(--dsr-green) 10%, transparent); color: var(--dsr-green); }
.dsr-cv__forknote.is-error { background: color-mix(in srgb, var(--dsr-red) 10%, transparent); color: var(--dsr-red); }
.dsr-cv__kids { display: flex; flex-direction: column; gap: 12px; margin: 0 0 0 8px; padding-left: 8px; border-left: 1px dashed color-mix(in srgb, var(--dsr-accent) 42%, transparent); min-width: 0; }
.dsr-cv__loose { display: flex; flex-direction: column; gap: 1px; margin-top: 4px; }
.dsr-cv__loosehead { padding: 2px 6px; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
/* The tree's single entry: an icon button in the conversation's corner. */
/* A round's own words: the instruction that opened it and the reply it drew,
   kept on screen so a branch reads as a conversation and not as a list. */
.dsr-cv__said { display: flex; flex-direction: column; gap: 6px; margin: 0 0 0 18px; min-width: 0; }
.dsr-cv__say { display: flex; align-items: flex-start; gap: 6px; margin: 0; min-width: 0; color: var(--dsr-secondary); font: var(--dsw-font-xxs-12); line-height: 20px; }
.dsr-cv__who { flex: none; margin-top: 1px; color: var(--dsr-secondary); font: var(--dsw-font-xxxs-11); line-height: 18px; }
.dsr-cv__say.is-user .dsr-cv__who { color: var(--dsr-accent); }
.dsr-cv__words { min-width: 0; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow-wrap: anywhere; }
.dsr-cv__say.is-empty .dsr-cv__words { color: var(--dsr-muted); font-style: italic; }
.dsr-cv__state { flex: none; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-cv__state.is-running { color: var(--dsr-accent); }
.dsr-cv__state.is-error { color: var(--dsr-red); }
.dsr-cv__block { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.dsr-cv__blocktitle { color: var(--dsr-muted); font: var(--dsw-font-xxxs-strong-11); letter-spacing: .02em; }
.dsr-cv__files { display: flex; flex-wrap: wrap; gap: 4px; }
.dsr-cv__tool { flex: none; height: 20px; padding: 0 8px; border: 1px solid var(--dsr-line-soft); border-radius: 6px; background: var(--dsr-bg); color: var(--dsr-secondary); font: var(--dsw-font-xxxs-11); cursor: pointer; }
.dsr-cv__tool:hover { color: var(--dsr-accent); border-color: color-mix(in srgb, var(--dsr-accent) 32%, var(--dsr-line)); }
.dsr-cv__tool:focus-visible { outline: 2px solid color-mix(in srgb, var(--dsr-accent) 45%, transparent); outline-offset: 1px; }
/* Card seat: the same forest, tightened for a section instead of a panel. */
.dsr-cv__body.is-card { gap: 1px; }
.dsr-cv__body.is-card .dsr-cv__rounds { margin-left: 8px; }
.dsr-cv__body.is-card .dsr-cv__said { margin-left: 19px; }
.dsr-cv__body.is-card .dsr-cv__rounddetail { margin-left: 19px; }
.dsr-cv__body.is-card .dsr-cv__kids { margin-left: 8px; }
.dsr-cv__body.is-card .dsr-cv__legend { margin-top: 8px; }
/* Tree navigation stays available while reading a long branch. */
.dsr-cv__chrome { flex: none; position: sticky; top: 0; z-index: 2; display: flex; flex-direction: column; gap: 8px; padding: 12px 0; border-bottom: 1px solid var(--dsr-line-soft); background: var(--dsr-bg); }
.dsr-cv__earlier { min-height: 32px; padding: 4px 8px; border: 1px dashed var(--dsr-line); border-radius: 4px; background: transparent; color: var(--dsr-accent); font: var(--dsw-font-xxxs-11); cursor: pointer; }
.dsr-cv__earlier:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dsr-cv__roundrow:focus-within .dsr-cv__forkbtn { opacity: 1; }
.dsr-cv button:focus-visible { outline: 2px solid var(--dsr-focus); outline-offset: 2px; }
.dsr-cv ::selection { background: color-mix(in srgb, var(--dsr-accent) 25%, transparent); color: var(--dsr-text); }
.dsr-cv__say.is-user .dsr-cv__words { color: var(--dsr-text); }
.dsr-cv__say.is-agent .dsr-cv__words { -webkit-line-clamp: 1; }
.dsr-cv__node[data-depth="2"] .dsr-cv__rounds, .dsr-cv__node[data-depth="2"] .dsr-cv__kids { margin-left: 0; padding-left: 4px; }
.dsr-cv__node[data-depth="2"] .dsr-cv__nodemeta { margin-left: 4px; }
@container (max-width: 240px) {
  .dsr-cv__mark, .dsr-cv__kind { display: none; }
  .dsr-cv__rounds { margin-left: 4px; padding-left: 6px; }
  .dsr-cv__said, .dsr-cv__digest { margin-left: 4px; }
  .dsr-cv__nodetitle { gap: 4px; }
}
@media (hover: none) { .dsr-cv__forkbtn, .dsr-cv__chev, .dsr-cv__nodeact { min-width: 32px; min-height: 32px; opacity: 1; } }
/* The split board's entry: one icon in the session header's utility row. */
.dsr-splittoggle { display: grid; place-items: center; width: 28px; height: 28px; padding: 0; border: 1px solid transparent; border-radius: 8px; background: transparent; color: var(--dsr-muted); cursor: pointer; transition: color 130ms ease, background-color 130ms ease, border-color 130ms ease; }
.dsr-splittoggle:hover { color: var(--dsr-accent); background: color-mix(in srgb, var(--dsr-accent) 10%, transparent); }
.dsr-splittoggle.is-active { color: var(--dsr-accent); border-color: color-mix(in srgb, var(--dsr-accent) 34%, var(--dsr-line)); background: color-mix(in srgb, var(--dsr-accent) 10%, transparent); }
.dsr-splittoggle:focus-visible { outline: 2px solid color-mix(in srgb, var(--dsr-accent) 45%, transparent); outline-offset: 1px; }

/* Long bodies fold to a readable slice and unfold on demand. */
.dsr-prose { display: flex; flex-direction: column; align-items: flex-start; gap: 4px; max-width: 100%; }
.dsr-prose__text { margin: 0; max-height: 148px; overflow: auto; color: var(--dsr-secondary); font: var(--dsw-font-xxxs-11); line-height: 17px; white-space: pre-wrap; overflow-wrap: anywhere; }
.dsr-prose.is-open .dsr-prose__text { max-height: none; }
.dsr-prose__more { padding: 0; border: 0; background: transparent; color: var(--dsr-accent); font: var(--dsw-font-xxxs-11); cursor: pointer; }
.dsr-prose__more:hover { text-decoration: underline; }
@media (prefers-reduced-motion: reduce) {
  .dsr-cv__forkbtn { transition: none; }
  .dsr-cv__dot.is-running { animation: none; }
}
/* ---- hit areas: icon-sized controls that are comfortable to click ---------
   The board is a wall of small controls; none of them should be a 24px target.
   Sizes live here so every surface (page, dock, split board, palette) agrees. */
.dsr-icon-btn { width: 34px; height: 34px; border-radius: 9px; }
.dsr-card__headactions .dsr-icon-btn { width: 30px; height: 30px; border-radius: 8px; }
.dsr-tab { height: 38px; display: inline-flex; align-items: center; gap: 7px; padding: 0 2px; }
.dsr-tab .dsr-icon { opacity: .75; }
.dsr-tab.is-active .dsr-icon { opacity: 1; color: var(--dsr-accent); }
.dsr-tab__count { margin-left: 1px; }
.dsr-row-main { padding: 13px 10px 12px 16px; gap: 11px; }
.dsr-row-actions { gap: 2px; padding-right: 8px; }
.dsr-card__enter { width: 32px; height: 32px; padding: 0; display: grid; place-items: center; border-radius: 9px; }
.dsr-mrelay__head { align-items: center; }
/* Five dock pages in a 340px panel: counts belong to the active tab only. */
/* Live cards keep their emphasis without breaking the grid into ragged rows. */
.dsr-card.is-live { grid-column: auto; }

@media (max-width: 760px) {
  .dsr-icon-btn { width: 36px; height: 36px; }
}

`;

const WORKSPACE_CSS = `
/* =====================================================================
   Session chrome: top tabs, right dock, split board, rewind, archive
   ===================================================================== */

body.dsr-has-tabs [class*="centerCol"],
body.dsr-has-tabs [class*="rightbarCol"] {
  padding-top: var(--dsr-tabbar-h, 38px);
}

/* Session marks are two glyphs, never two lines. */
.dsr-tabbar__mark, .dsr-tabbar__pickmark, .dsr-ws-row__mark, .dsr-ws-archive-row__mark,
.dsr-split-pane__mark, .dsr-split__pickmark, .dsr-split-empty__pickmark, .dsr-cv__mark {
  white-space: nowrap;
  letter-spacing: -.04em;
  line-height: 1;
}

/* ---- top tab bar ---------------------------------------------------- */

.dsr-tabbar {
  position: fixed;
  top: var(--dsh-frame-top-clearance, 0px);
  left: var(--dsr-sidebar-w, 0px);
  right: 0;
  z-index: 62;
  height: var(--dsr-tabbar-h, 38px);
  display: flex;
  align-items: stretch;
  gap: 6px;
  padding: 0 8px 0 10px;
  color: var(--dsr-text);
  background:
    linear-gradient(to bottom, color-mix(in srgb, var(--dsr-bg) 92%, transparent), color-mix(in srgb, var(--dsr-bg) 78%, transparent));
  border-bottom: 1px solid var(--dsr-line-soft);
  backdrop-filter: blur(22px) saturate(1.15);
  -webkit-backdrop-filter: blur(22px) saturate(1.15);
  -webkit-app-region: drag;
  user-select: none;
}
.dsr-tabbar button, .dsr-tabbar input, .dsr-tabbar [role="tab"] { -webkit-app-region: no-drag; }
.dsr-tabbar__brand {
  flex: none;
  width: 28px;
  height: 28px;
  align-self: center;
  display: grid;
  place-items: center;
  padding: 0;
  border: 1px solid var(--dsr-line-soft);
  border-radius: 8px;
  background: transparent;
  color: var(--dsr-accent);
  cursor: pointer;
  transition: background-color 140ms ease, border-color 140ms ease, transform 140ms ease;
}
.dsr-tabbar__brand:hover { background: color-mix(in srgb, var(--dsr-accent) 9%, transparent); border-color: color-mix(in srgb, var(--dsr-accent) 30%, var(--dsr-line)); transform: translateY(-1px); }
.dsr-tabbar__list { flex: 1; min-width: 0; display: flex; align-items: flex-end; gap: 2px; overflow-x: auto; overflow-y: hidden; scrollbar-width: none; position: relative; }
.dsr-tabbar__list::-webkit-scrollbar { display: none; }
.dsr-tabbar__empty { align-self: center; padding: 0 10px; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dsr-tabbar__tab {
  position: relative;
  flex: 0 1 208px;
  min-width: 96px;
  max-width: 226px;
  height: 30px;
  margin-bottom: 0;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 0 6px 0 8px;
  border: 1px solid transparent;
  border-bottom: 0;
  border-radius: 9px 9px 0 0;
  color: var(--dsr-secondary);
  cursor: pointer;
  outline: none;
  transition: background-color 130ms ease, color 130ms ease, border-color 130ms ease;
}
.dsr-tabbar__tab::after {
  content: "";
  position: absolute;
  right: -1px;
  top: 10px;
  bottom: 9px;
  width: 1px;
  background: var(--dsr-line-soft);
}
.dsr-tabbar__tab:hover { background: color-mix(in srgb, var(--dsr-text) 5%, transparent); color: var(--dsr-text); }
.dsr-tabbar__tab.is-active {
  background: var(--dsr-bg);
  border-color: var(--dsr-line);
  color: var(--dsr-text);
  box-shadow: inset 0 2px 0 var(--dsr-accent), 0 -6px 18px color-mix(in srgb, var(--dsr-bg) 55%, transparent);
}
.dsr-tabbar__tab.is-active::after { display: none; }
.dsr-tabbar__tab.is-split .dsr-tabbar__label { color: var(--dsr-text); }
.dsr-tabbar__tab.is-over { box-shadow: inset 2px 0 0 var(--dsr-accent); background: color-mix(in srgb, var(--dsr-accent) 7%, transparent); }
.dsr-tabbar__tab.is-dragging { opacity: 0.45; }
.dsr-tabbar__tab:focus-visible { box-shadow: 0 0 0 2px color-mix(in srgb, var(--dsr-accent) 45%, transparent); }
.dsr-tabbar__dot { flex: none; width: 6px; height: 6px; border-radius: 50%; background: var(--dsr-muted); }
.dsr-tabbar__dot[data-tone="running"], .dsr-tabbar__dot[data-tone="unread"] { background: var(--dsr-green); box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsr-green) 12%, transparent); }
.dsr-tabbar__dot[data-tone="tool"] { background: var(--dsr-accent); box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsr-accent) 12%, transparent); }
.dsr-tabbar__dot[data-tone="approval"], .dsr-tabbar__dot[data-tone="question"] { background: var(--dsr-amber); box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsr-amber) 13%, transparent); }
.dsr-tabbar__dot[data-tone="stalled"] { background: var(--dsr-red); }
.dsr-tabbar__live { flex: none; width: 7px; height: 7px; border-radius: 50%; background: var(--dsr-green); box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsr-green) 12%, transparent); animation: dsr-pulse 1.6s ease-out infinite; }
.dsr-tabbar__mark {
  flex: none;
  width: 19px;
  height: 19px;
  display: grid;
  place-items: center;
  border-radius: 6px;
  background: color-mix(in srgb, var(--dsr-text) 6%, transparent);
  color: var(--dsr-secondary);
  font: var(--dsw-font-xxxs-strong-11);
  letter-spacing: -0.02em;
}
.dsr-tabbar__tab.is-active .dsr-tabbar__mark { background: color-mix(in srgb, var(--dsr-accent) 12%, transparent); color: var(--dsr-accent); }
.dsr-tabbar__label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: var(--dsw-font-xxs-12); }
.dsr-tabbar__badge { flex: none; color: var(--dsr-accent); font: var(--dsw-font-s-strong-14); line-height: 1; }
.dsr-tabbar__splitmark { flex: none; display: grid; place-items: center; color: var(--dsr-accent); opacity: 0.8; }
.dsr-tabbar__close {
  flex: none;
  width: 17px;
  height: 17px;
  display: grid;
  place-items: center;
  padding: 0;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: var(--dsr-muted);
  cursor: pointer;
  opacity: 0;
  transition: opacity 120ms ease, background-color 120ms ease, color 120ms ease;
}
.dsr-tabbar__tab:hover .dsr-tabbar__close, .dsr-tabbar__tab.is-active .dsr-tabbar__close { opacity: 1; }
.dsr-tabbar__close:hover { background: color-mix(in srgb, var(--dsr-red) 12%, transparent); color: var(--dsr-red); }
.dsr-tabbar__add {
  flex: none;
  align-self: center;
  width: 24px;
  height: 24px;
  margin-left: 3px;
  display: grid;
  place-items: center;
  padding: 0;
  border: 1px dashed var(--dsr-line);
  border-radius: 7px;
  background: transparent;
  color: var(--dsr-muted);
  cursor: pointer;
  transition: color 130ms ease, border-color 130ms ease, background-color 130ms ease;
}
.dsr-tabbar__add:hover, .dsr-tabbar__add.is-open { color: var(--dsr-accent); border-color: color-mix(in srgb, var(--dsr-accent) 40%, var(--dsr-line)); background: color-mix(in srgb, var(--dsr-accent) 7%, transparent); }
.dsr-tabbar__right { flex: none; display: flex; align-items: center; gap: 4px; padding-left: 4px; }
.dsr-tabbar__working { display: flex; align-items: center; gap: 5px; height: 24px; padding: 0 7px; border-radius: 6px; background: var(--dsr-soft); color: var(--dsr-secondary); font: var(--dsw-font-xxxs-strong-11); font-variant-numeric: tabular-nums; }
.dsr-tabbar__pulse { width: 5px; height: 5px; border-radius: 50%; background: var(--dsr-green); animation: dsr-pulse 1.4s ease-out infinite; }
.dsr-tabbar__tool {
  display: flex;
  align-items: center;
  gap: 4px;
  height: 26px;
  min-width: 28px;
  padding: 0 6px;
  border: 1px solid transparent;
  border-radius: 7px;
  background: transparent;
  color: var(--dsr-secondary);
  cursor: pointer;
  transition: background-color 130ms ease, color 130ms ease, border-color 130ms ease;
}
.dsr-tabbar__tool:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsr-text); }
.dsr-tabbar__tool.is-active { color: var(--dsr-accent); border-color: color-mix(in srgb, var(--dsr-accent) 30%, var(--dsr-line)); background: color-mix(in srgb, var(--dsr-accent) 8%, transparent); }
.dsr-tabbar__count { font: var(--dsw-font-xxxs-strong-11); font-variant-numeric: tabular-nums; }

/* tab picker */
.dsr-tabbar__picker {
  position: absolute;
  top: calc(100% + 6px);
  left: 34px;
  z-index: 70;
  width: min(340px, calc(100vw - 40px));
  max-height: 440px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border: 1px solid var(--dsr-line);
  border-radius: 14px;
  background: color-mix(in srgb, var(--dsr-bg) 94%, transparent);
  backdrop-filter: blur(24px) saturate(1.2);
  box-shadow: var(--dsw-shadow-lv3);
  animation: dsr-pop 140ms cubic-bezier(.2,.8,.2,1);
}
.dsr-tabbar__pickhead { display: flex; align-items: center; gap: 7px; padding: 9px 11px; border-bottom: 1px solid var(--dsr-line-soft); color: var(--dsr-muted); }
.dsr-tabbar__picksearch { flex: 1; min-width: 0; height: 24px; padding: 0; border: 0; background: transparent; color: var(--dsr-text); font: var(--dsw-font-xxs-12); outline: none; }
.dsr-tabbar__picksearch::placeholder { color: var(--dsr-muted); }
.dsr-tabbar__picklist { flex: 1; min-height: 0; overflow: auto; padding: 5px; }
.dsr-tabbar__pickempty { margin: 0; padding: 22px 14px; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); text-align: center; }
.dsr-tabbar__pickrow { width: 100%; display: flex; align-items: center; gap: 8px; padding: 7px 8px; border: 0; border-radius: 9px; background: transparent; color: var(--dsr-text); text-align: left; cursor: pointer; }
.dsr-tabbar__pickrow:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dsr-tabbar__pickmark { flex: none; width: 23px; height: 23px; display: grid; place-items: center; border-radius: 7px; background: color-mix(in srgb, var(--dsr-text) 6%, transparent); color: var(--dsr-secondary); font: var(--dsw-font-xxxs-strong-11); }
.dsr-tabbar__pickcopy { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.dsr-tabbar__picktitle { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: var(--dsw-font-xxs-12); }
.dsr-tabbar__pickmeta { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-tabbar__pickdot { flex: none; width: 6px; height: 6px; border-radius: 50%; background: var(--dsr-muted); }
.dsr-tabbar__pickdot[data-tone="running"], .dsr-tabbar__pickdot[data-tone="unread"] { background: var(--dsr-green); }
.dsr-tabbar__pickdot[data-tone="tool"] { background: var(--dsr-accent); }
.dsr-tabbar__pickdot[data-tone="approval"], .dsr-tabbar__pickdot[data-tone="question"] { background: var(--dsr-amber); }
.dsr-tabbar__pickdot[data-tone="stalled"] { background: var(--dsr-red); }
.dsr-tabbar__pickfoot { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 11px; border-top: 1px solid var(--dsr-line-soft); color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-tabbar__picklink { padding: 0; border: 0; background: transparent; color: var(--dsr-accent); font: var(--dsw-font-xxxs-strong-11); cursor: pointer; }
.dsr-tabbar__picklink:hover { text-decoration: underline; }

/* Pinned-session button: the conversation area's top-left corner, just under the
   tab strip and to the right of the host Sidebar, so it follows you into a
   full-screen conversation without sitting on top of anything you read. */
.dsr-pinfab-wrap {
  position: fixed;
  left: calc(var(--dsr-center-left, var(--dsr-sidebar-w, 0px)) + 14px);
  top: calc(var(--dsh-frame-top-clearance, 0px) + var(--dsr-tabbar-h, 0px) + 14px);
  z-index: 63;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
}
.dsr-pinfab {
  position: relative;
  width: 40px;
  height: 40px;
  display: grid;
  place-items: center;
  padding: 0;
  border: 1px solid color-mix(in srgb, var(--dsr-line) 90%, transparent);
  border-radius: 14px;
  background: color-mix(in srgb, var(--dsr-bg) 88%, transparent);
  color: var(--dsr-secondary);
  backdrop-filter: blur(18px) saturate(1.1);
  -webkit-backdrop-filter: blur(18px) saturate(1.1);
  box-shadow: 0 12px 28px rgba(0, 0, 0, .18), inset 0 1px 0 rgba(255, 255, 255, .06);
  cursor: pointer;
  transition: transform 150ms cubic-bezier(.2, .8, .3, 1), color 150ms ease, border-color 150ms ease;
}
.dsr-pinfab:hover { transform: translateY(-2px); color: var(--dsr-accent); border-color: color-mix(in srgb, var(--dsr-accent) 34%, var(--dsr-line)); }
/* Pinned right now: the button itself says so, filled and accent-tinted. */
.dsr-pinfab.is-pinned { color: var(--dsr-accent); border-color: color-mix(in srgb, var(--dsr-accent) 46%, var(--dsr-line)); background: color-mix(in srgb, var(--dsr-accent) 12%, var(--dsr-bg)); }
.dsr-pinfab.is-pinned:hover { background: color-mix(in srgb, var(--dsr-accent) 18%, var(--dsr-bg)); }
.dsr-pinfab__glyph { display: grid; place-items: center; }
.dsr-pinfab__badge {
  position: absolute;
  top: -4px;
  right: -4px;
  min-width: 17px;
  height: 17px;
  padding: 0 4px;
  display: grid;
  place-items: center;
  border-radius: 9px;
  background: var(--dsr-accent);
  color: var(--dsw-alias-label-primary-inverted);
  font: var(--dsw-font-xxxs-strong-11);
  font-variant-numeric: tabular-nums;
  box-shadow: 0 2px 6px rgba(0, 0, 0, .22);
}
.dsr-pinfab__pulse { position: absolute; left: -3px; bottom: -3px; width: 9px; height: 9px; border-radius: 50%; border: 2px solid var(--dsr-bg); }
.dsr-pinfab__pulse[data-tone="run"] { background: var(--dsr-green); animation: dsr-pulse 1.5s ease-out infinite; }
.dsr-pinfab__pulse[data-tone="review"] { background: var(--dsr-review); }

/* ---- right dock ----------------------------------------------------- */

.dsr-ws-dock {
  position: fixed;
  top: calc(var(--dsh-frame-top-clearance, 0px) + var(--dsr-tabbar-h, 0px) + 6px);
  right: 10px;
  bottom: 12px;
  z-index: 60;
  width: var(--dsr-dock-w, 352px);
  max-width: calc(100vw - 20px);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border: 1px solid var(--dsr-line);
  border-radius: 18px;
  background: color-mix(in srgb, var(--dsr-bg) 90%, transparent);
  color: var(--dsr-text);
  backdrop-filter: blur(26px) saturate(1.2);
  -webkit-backdrop-filter: blur(26px) saturate(1.2);
  box-shadow: var(--dsw-shadow-lv3);
  animation: dsr-dock-in 190ms cubic-bezier(.2,.8,.2,1);
}
body:not(.dsr-has-tabs) .dsr-ws-dock { top: calc(var(--dsh-frame-top-clearance, 0px) + 6px); }
.dsr-ws-dock__resize { position: absolute; left: 0; top: 12px; bottom: 12px; width: 7px; z-index: 2; cursor: col-resize; }
.dsr-ws-dock__resize::after { content: ""; position: absolute; left: 2px; top: 40%; bottom: 40%; width: 3px; border-radius: 2px; background: var(--dsr-line); opacity: 0; transition: opacity 140ms ease; }
.dsr-ws-dock:hover .dsr-ws-dock__resize::after { opacity: 1; }
.dsr-ws-dock__head { display: flex; align-items: center; gap: 9px; padding: 13px 12px 10px 15px; }
.dsr-ws-dock__mark { flex: none; width: 30px; height: 30px; display: grid; place-items: center; border: 1px solid var(--dsr-line); border-radius: 9px; color: var(--dsr-accent); }
.dsr-ws-dock__copy { flex: 1; min-width: 0; }
.dsr-ws-dock__title { margin: 0; font: var(--dsw-font-s-strong-14); letter-spacing: -.01em; }
.dsr-ws-dock__sub { margin: 2px 0 0; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dsr-ws-dock__acts { flex: none; display: flex; align-items: center; gap: 2px; }
.dsr-ws-dock__tabs {
  display: flex; gap: 2px; padding: 0 12px; border-bottom: 1px solid var(--dsr-line-soft);
  overflow-x: auto; scrollbar-width: none; -ms-overflow-style: none;
}
.dsr-ws-dock__tabs::-webkit-scrollbar { display: none; }
.dsr-ws-dock__tab > span:first-child { white-space: nowrap; }
.dsr-ws-dock__tab {
  display: flex; flex: none; align-items: center; gap: 6px; height: 30px; padding: 0 9px; white-space: nowrap;
  border: 0; border-bottom: 2px solid transparent; background: transparent;
  color: var(--dsr-muted); font: var(--dsw-font-xxxs-strong-11); cursor: pointer;
}
.dsr-ws-dock__tab:hover { color: var(--dsr-text); }
.dsr-ws-dock__tab.is-active { color: var(--dsr-text); border-bottom-color: var(--dsr-accent); }
.dsr-ws-dock__tabcount { min-width: 16px; height: 15px; padding: 0 4px; display: grid; place-items: center; border-radius: 5px; background: color-mix(in srgb, var(--dsr-text) 6%, transparent); color: var(--dsr-secondary); font: var(--dsw-font-xxxs-11); font-variant-numeric: tabular-nums; }
.dsr-ws-dock__body { flex: 1; min-height: 0; overflow: auto; padding: 10px 10px 16px; }
.dsr-ws-dock__foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 14px; border-top: 1px solid var(--dsr-line-soft); color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-ws-dock__foottext { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.dsr-ws-sectionhead { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; padding: 4px 4px 7px; }
.dsr-ws-sectionhead__title { color: var(--dsr-secondary); font: var(--dsw-font-xxxs-strong-11); letter-spacing: .03em; }
.dsr-ws-sectionhead__hint { color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.dsr-ws-row {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 7px 7px 7px 2px;
  border: 1px solid transparent;
  border-radius: 10px;
  transition: background-color 130ms ease, border-color 130ms ease;
}
.dsr-ws-row:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dsr-ws-row.is-current { background: color-mix(in srgb, var(--dsr-accent) 5%, transparent); border-color: color-mix(in srgb, var(--dsr-accent) 14%, transparent); }
.dsr-ws-row.is-dragging { opacity: .45; }
.dsr-ws-row.is-over { box-shadow: inset 0 2px 0 var(--dsr-accent); }
.dsr-ws-row__handle { flex: none; width: 12px; display: grid; place-items: center; color: var(--dsr-muted); opacity: 0; cursor: grab; }
.dsr-ws-row:hover .dsr-ws-row__handle { opacity: .7; }
.dsr-ws-row__mark { flex: none; width: 26px; height: 26px; display: grid; place-items: center; border-radius: 8px; background: color-mix(in srgb, var(--dsr-text) 6%, transparent); color: var(--dsr-secondary); font: var(--dsw-font-xxxs-strong-11); }
.dsr-ws-row__mark[data-tone="running"], .dsr-ws-row__mark[data-tone="tool"] { color: var(--dsr-accent); background: color-mix(in srgb, var(--dsr-accent) 10%, transparent); }
.dsr-ws-row__mark[data-tone="approval"], .dsr-ws-row__mark[data-tone="question"] { color: var(--dsr-amber); background: color-mix(in srgb, var(--dsr-amber) 10%, transparent); }
.dsr-ws-row__mark[data-tone="stalled"] { color: var(--dsr-red); background: color-mix(in srgb, var(--dsr-red) 10%, transparent); }
.dsr-ws-row__main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; padding: 0; border: 0; background: transparent; text-align: left; color: inherit; cursor: pointer; }
.dsr-ws-row__line { display: flex; align-items: center; gap: 5px; min-width: 0; }
.dsr-ws-row__title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--dsr-text); font: var(--dsw-font-xxs-12); }
.dsr-ws-row__tag { flex: none; padding: 0 4px; border-radius: 4px; background: color-mix(in srgb, var(--dsr-text) 7%, transparent); color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-ws-row__tag.is-split { color: var(--dsr-accent); background: color-mix(in srgb, var(--dsr-accent) 10%, transparent); }
.dsr-ws-row__meta { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-ws-row__acts { flex: none; display: flex; align-items: center; gap: 1px; opacity: 0; transition: opacity 120ms ease; }
.dsr-ws-row:hover .dsr-ws-row__acts, .dsr-ws-row.is-current .dsr-ws-row__acts { opacity: 1; }
@media (hover: none) {
 .dsr-ws-row__acts { opacity: 1; } .dsr-ws-row__handle { display: none; }
}

.dsr-ws-icon {
  width: 24px; height: 24px; display: grid; place-items: center; padding: 0;
  border: 0; border-radius: 6px; background: transparent; color: var(--dsr-muted); cursor: pointer;
  transition: color 130ms ease, background-color 130ms ease;
}
.dsr-ws-icon:hover { background: color-mix(in srgb, var(--dsr-text) 7%, transparent); color: var(--dsr-text); }
.dsr-ws-icon.is-active { color: var(--dsr-accent); background: color-mix(in srgb, var(--dsr-accent) 10%, transparent); }
.dsr-ws-icon.is-danger:hover { color: var(--dsr-red); background: color-mix(in srgb, var(--dsr-red) 10%, transparent); }
.dsr-ws-icon.is-lg { width: 28px; height: 28px; }
.dsr-ws-icon:disabled { opacity: .35; cursor: default; }

.dsr-ws-primary, .dsr-ws-ghost {
  display: inline-flex; align-items: center; justify-content: center; gap: 5px;
  height: 28px; padding: 0 11px; border-radius: 7px; font: var(--dsw-font-xxxs-strong-11);
  cursor: pointer; transition: background-color 130ms ease, color 130ms ease, border-color 130ms ease, transform 130ms ease;
}
.dsr-ws-primary { border: 1px solid var(--dsr-accent); background: var(--dsr-accent); color: var(--dsw-alias-label-primary-inverted); }
.dsr-ws-primary:hover { filter: brightness(1.06); transform: translateY(-1px); }
.dsr-ws-primary.is-danger { border-color: var(--dsr-red); background: var(--dsr-red); color: #fff; }
.dsr-ws-ghost { border: 1px solid var(--dsr-line); background: transparent; color: var(--dsr-secondary); }
.dsr-ws-ghost:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsr-text); }
.dsr-ws-ghost.is-active { border-color: color-mix(in srgb, var(--dsr-accent) 35%, var(--dsr-line)); color: var(--dsr-accent); background: color-mix(in srgb, var(--dsr-accent) 7%, transparent); }
.dsr-ws-ghost:disabled { opacity: .4; cursor: default; transform: none; }
.dsr-ws-ghost.is-icon { width: 28px; height: 28px; padding: 0; }
.dsr-ws-link { padding: 0; border: 0; background: transparent; color: var(--dsr-accent); font: var(--dsw-font-xxxs-11); cursor: pointer; }
.dsr-ws-link:hover { text-decoration: underline; }
.dsr-ws-link.is-danger { color: var(--dsr-red); }

.dsr-ws-empty { display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 34px 18px 28px; text-align: center; }
.dsr-ws-empty__glyph { width: 40px; height: 40px; display: grid; place-items: center; border: 1px dashed var(--dsr-line); border-radius: 50%; color: var(--dsr-muted); }
.dsr-ws-empty__title { margin: 2px 0 0; color: var(--dsr-text); font: var(--dsw-font-xxs-strong-12, var(--dsw-font-xxs-12)); }
.dsr-ws-empty__text { margin: 0; max-width: 260px; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); line-height: 17px; }

.dsr-ws-splitctl { padding: 0 4px 8px; display: flex; flex-direction: column; gap: 7px; }
.dsr-ws-splitctl__row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.dsr-ws-splitctl__label { color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-ws-seg { display: inline-flex; padding: 2px; border: 1px solid var(--dsr-line-soft); border-radius: 7px; background: color-mix(in srgb, var(--dsr-text) 3%, transparent); }
.dsr-ws-seg__item { height: 21px; padding: 0 8px; border: 0; border-radius: 5px; background: transparent; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); cursor: pointer; }
.dsr-ws-seg__item:hover { color: var(--dsr-text); }
.dsr-ws-seg__item.is-active { background: var(--dsr-bg); color: var(--dsr-text); box-shadow: 0 1px 2px rgba(0,0,0,.08); }

.dsr-ws-pane-row { display: flex; align-items: center; gap: 7px; padding: 6px 5px 6px 2px; border: 1px solid transparent; border-radius: 9px; }
.dsr-ws-pane-row:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dsr-ws-pane-row.is-focus { border-color: color-mix(in srgb, var(--dsr-accent) 24%, transparent); background: color-mix(in srgb, var(--dsr-accent) 5%, transparent); }
.dsr-ws-pane-row__index { flex: none; width: 18px; height: 18px; display: grid; place-items: center; border-radius: 5px; background: var(--dsr-soft); color: var(--dsr-muted); font: var(--dsw-font-xxxs-strong-11); }
.dsr-ws-pane-row__dot { flex: none; width: 5px; height: 5px; border-radius: 50%; background: var(--dsr-muted); }
.dsr-ws-pane-row__dot[data-tone="running"], .dsr-ws-pane-row__dot[data-tone="unread"] { background: var(--dsr-green); }
.dsr-ws-pane-row__dot[data-tone="tool"] { background: var(--dsr-accent); }
.dsr-ws-pane-row__dot[data-tone="approval"], .dsr-ws-pane-row__dot[data-tone="question"] { background: var(--dsr-amber); }
.dsr-ws-pane-row__dot[data-tone="stalled"] { background: var(--dsr-red); }
.dsr-ws-pane-row__main { flex: 1; min-width: 0; display: flex; flex-direction: column; padding: 0; border: 0; background: transparent; text-align: left; color: inherit; cursor: pointer; }
.dsr-ws-pane-row__title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: var(--dsw-font-xxs-12); }
.dsr-ws-pane-row__meta { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-ws-splitfoot { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 10px 4px 2px; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }

/* archive policy */
.dsr-ws-policy { margin: 0 4px 10px; padding: 11px; border: 1px solid var(--dsr-line-soft); border-radius: 12px; background: color-mix(in srgb, var(--dsr-text) 2.5%, transparent); }
.dsr-ws-policy.is-compact { margin: 0 0 10px; }
.dsr-ws-policy.is-off { opacity: .82; }
.dsr-ws-policy__head { display: flex; align-items: center; gap: 8px; }
.dsr-ws-policy__mark { flex: none; width: 26px; height: 26px; display: grid; place-items: center; border-radius: 8px; background: color-mix(in srgb, var(--dsr-accent) 10%, transparent); color: var(--dsr-accent); }
.dsr-ws-policy__copy { flex: 1; min-width: 0; }
.dsr-ws-policy__title { display: flex; align-items: center; gap: 5px; color: var(--dsr-text); font: var(--dsw-font-xxxs-strong-11); }
.dsr-ws-policy__sub { display: block; margin-top: 2px; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); line-height: 15px; }
.dsr-ws-policy__grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 10px; }
.dsr-ws-policy__row { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: 9px; }
.dsr-ws-policy__due { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: 9px; padding-top: 9px; border-top: 1px dashed var(--dsr-line-soft); color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-ws-policy__due > span { display: inline-flex; align-items: center; gap: 3px; font-variant-numeric: tabular-nums; }
.dsr-ws-policy__due .is-warn { color: var(--dsr-amber); }
.dsr-ws-policy__due .is-danger { color: var(--dsr-red); }
.dsr-ws-policy__protect { display: inline-flex; align-items: center; gap: 3px; height: 18px; padding: 0 6px; border-radius: 5px; background: color-mix(in srgb, var(--dsr-amber) 12%, transparent); color: var(--dsr-amber); font: var(--dsw-font-xxxs-strong-11); font-variant-numeric: tabular-nums; }
.dsr-ws-policy__last { margin-left: auto; }
.dsr-ws-policy__running { display: flex; align-items: center; gap: 6px; margin-top: 8px; color: var(--dsr-accent); font: var(--dsw-font-xxxs-11); }
.dsr-ws-policy__spinner { width: 9px; height: 9px; border: 1.5px solid color-mix(in srgb, var(--dsr-accent) 26%, transparent); border-top-color: var(--dsr-accent); border-radius: 50%; animation: dsr-spin .8s linear infinite; }
.dsr-ws-scan { flex: none; display: inline-grid; place-items: center; min-width: 26px; height: 24px; padding: 0 7px; border: 1px solid var(--dsr-line); border-radius: 6px; background: var(--dsr-bg); color: var(--dsr-secondary); font: var(--dsw-font-xxxs-strong-11); cursor: pointer; transition: color 130ms ease, border-color 130ms ease, background-color 130ms ease; }
.dsr-ws-scan:hover { color: var(--dsr-accent); border-color: color-mix(in srgb, var(--dsr-accent) 30%, var(--dsr-line)); }
.dsr-ws-scan.is-busy { opacity: .6; cursor: default; }
.dsr-ws-scan.is-busy .dsr-icon { animation: dsr-spin .9s linear infinite; }
.dsr-ws-scan.is-armed { border-color: var(--dsr-red); background: var(--dsr-red); color: #fff; }

.dsr-ws-field { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.dsr-ws-field__label { display: flex; align-items: center; gap: 4px; color: var(--dsr-secondary); font: var(--dsw-font-xxxs-11); }
.dsr-ws-field__label .dsr-icon { color: var(--dsr-muted); }
.dsr-ws-field__box { display: flex; align-items: center; gap: 5px; height: 27px; padding: 0 8px; border: 1px solid var(--dsr-line); border-radius: 6px; background: var(--dsr-bg); }
.dsr-ws-field__box:focus-within { border-color: color-mix(in srgb, var(--dsr-accent) 46%, var(--dsr-line)); box-shadow: 0 0 0 2px color-mix(in srgb, var(--dsr-accent) 10%, transparent); }
.dsr-ws-field__input { flex: 1; width: 100%; min-width: 0; padding: 0; border: 0; background: transparent; color: var(--dsr-text); font: var(--dsw-font-xxs-12); font-variant-numeric: tabular-nums; outline: none; }
.dsr-ws-field__suffix { color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-ws-field__hint { color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); line-height: 14px; }

.dsr-ws-switch { display: inline-flex; align-items: center; gap: 7px; cursor: pointer; user-select: none; }
.dsr-ws-switch input { position: absolute; opacity: 0; width: 0; height: 0; }
.dsr-ws-switch__track { position: relative; width: 28px; height: 16px; border-radius: 9px; background: color-mix(in srgb, var(--dsr-text) 14%, transparent); transition: background-color 160ms ease; }
.dsr-ws-switch__thumb { position: absolute; top: 2px; left: 2px; width: 12px; height: 12px; border-radius: 50%; background: var(--dsr-bg); box-shadow: 0 1px 2px rgba(0,0,0,.2); transition: transform 160ms cubic-bezier(.2,.8,.2,1); }
.dsr-ws-switch.is-on .dsr-ws-switch__track { background: var(--dsr-accent); }
.dsr-ws-switch.is-on .dsr-ws-switch__thumb { transform: translateX(12px); }
.dsr-ws-switch__label { color: var(--dsr-secondary); font: var(--dsw-font-xxxs-11); white-space: nowrap; }
.dsr-ws-switch.is-disabled { opacity: .5; cursor: default; }

.dsr-ws-archive-row { display: flex; align-items: center; gap: 8px; padding: 7px 5px; border-radius: 9px; }
.dsr-ws-archive-row:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dsr-ws-archive-row.is-protected { background: color-mix(in srgb, var(--dsr-amber) 5%, transparent); }
.dsr-ws-archive-row__mark { flex: none; width: 25px; height: 25px; display: grid; place-items: center; border-radius: 7px; background: color-mix(in srgb, var(--dsr-text) 5%, transparent); color: var(--dsr-muted); font: var(--dsw-font-xxxs-strong-11); }
.dsr-ws-archive-row__copy { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.dsr-ws-archive-row__title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: var(--dsw-font-xxs-12); }
.dsr-ws-archive-row__meta { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-ws-archive-row__acts { flex: none; display: flex; gap: 1px; }
.dsr-ws-archive-row__left { flex: none; display: inline-flex; align-items: center; gap: 2px; height: 18px; padding: 0 6px; border-radius: 5px; background: color-mix(in srgb, var(--dsr-text) 5%, transparent); color: var(--dsr-muted); font: var(--dsw-font-xxxs-strong-11); font-variant-numeric: tabular-nums; }
.dsr-ws-archive-row__left.is-due { background: color-mix(in srgb, var(--dsr-red) 12%, transparent); color: var(--dsr-red); }

/* ---- split board ---------------------------------------------------- */

/* The board is not a new shell: it is the session area, cut by dividers. Every
   surface stays transparent on purpose, so whatever the host paints behind the
   conversation - a wallpaper, a gradient, a texture - runs unbroken behind all
   the panes instead of restarting inside each one. */
.dsr-split { height: 100%; min-height: 0; display: flex; flex-direction: column; background: transparent; color: var(--dsr-text); --dsr-split-avoid: 0px; }
.dsr-split--empty { align-items: center; justify-content: center; }
/* The dock floats over the main area; the board keeps clear of it, but only as
   far as a third of its own width, past which the panes would be slivers. */
body.dsr-dock-open .dsr-split { --dsr-split-avoid: min(calc(var(--dsr-dock-w, 352px) + 22px), 30%); }

.dsr-split__grid {
  flex: 1; min-height: 0; display: grid;
  grid-template-columns: var(--dsr-track-cols, repeat(2, minmax(0, 1fr)));
  grid-template-rows: var(--dsr-track-rows, minmax(0, 1fr));
  gap: 0;
  padding: 8px calc(8px + var(--dsr-split-avoid)) 6px 8px;
  overflow: auto;
  background: transparent;
}
.dsr-split__grid.is-solo { grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 1fr); }

/* The dividers are the only thing the board adds: a hairline living in a
   draggable track, plain at rest and accent while hovered, focused or dragged. */
.dsr-split__divider { position: relative; min-width: 0; min-height: 0; z-index: 2; cursor: col-resize; touch-action: none; outline: none; }
.dsr-split__divider.is-h { cursor: row-resize; }
.dsr-split__divider::before { content: ""; position: absolute; border-radius: 999px; background: color-mix(in srgb, var(--dsr-text) 16%, transparent); transition: background-color 130ms ease; }
.dsr-split__divider:not(.is-h)::before { top: 4px; bottom: 4px; left: 50%; width: 1px; transform: translateX(-.5px); }
.dsr-split__divider.is-h::before { left: 4px; right: 4px; top: 50%; height: 1px; transform: translateY(-.5px); }
.dsr-split__divider:hover::before, .dsr-split__divider:focus-visible::before { background: color-mix(in srgb, var(--dsr-accent) 62%, transparent); }
.dsr-split__divider:not(.is-h):hover::before, .dsr-split__divider:not(.is-h):focus-visible::before { width: 2px; margin-left: -.5px; }
.dsr-split__divider.is-h:hover::before, .dsr-split__divider.is-h:focus-visible::before { height: 2px; margin-top: -.5px; }
.dsr-split__grid.is-resizing .dsr-split__divider::before { background: var(--dsr-accent); }
.dsr-split__grid.is-resizing, .dsr-split__grid.is-resizing * { cursor: col-resize; user-select: none; }
.dsr-split__grid.is-solo .dsr-split__divider { display: none; }

/* A pane is the host conversation and nothing else: no frame, no header, no
   status strip. Focus and the four state tones are drawn on the pane's own edges
   with pseudo elements, so the conversation keeps every pixel it would have. */
.dsr-split-pane { position: relative; min-width: 0; min-height: 0; display: flex; flex-direction: column; overflow: hidden; background: transparent; outline: none; }
.dsr-split-pane.is-focused { box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--dsr-accent) 32%, transparent); }
.dsr-split-pane::after { content: ""; position: absolute; inset: 0 0 auto; height: 2px; pointer-events: none; background: transparent; transition: background-color 160ms ease; }
.dsr-split-pane.is-focused::after { background: linear-gradient(90deg, color-mix(in srgb, var(--dsr-accent) 60%, transparent), transparent 70%); }
.dsr-split-pane[data-ring="stalled"]::after { background: var(--dsr-red); }
.dsr-split-pane[data-ring="review"]::after { background: var(--dsr-review); }
.dsr-split-pane[data-ring="wait"]::after { background: var(--dsr-amber); }
.dsr-split-pane__body { flex: 1; min-height: 0; position: relative; overflow: hidden; }
/* Every column keeps the host's own composer: nothing is shared, so a pane can
   approve, attach a file or pick a model exactly like the real conversation. */
.dsr-split-pane__slot { height: 100%; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
.dsr-split-pane__slot > * { flex: 1 1 auto; min-height: 0; min-width: 0; }
.dsr-split-pane__feed { height: 100%; overflow: auto; padding: 10px 12px 12px 14px; display: flex; flex-direction: column; gap: 8px; }
.dsr-split-pane__loading, .dsr-split-pane__livefail { height: 100%; min-height: 140px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; padding: 24px; color: var(--dsr-muted); text-align: center; font: var(--dsw-font-xxxs-11); }
.dsr-split-pane__livefail svg { color: var(--dsr-amber); }
.dsr-split-pane__livefail p { margin: 0; color: var(--dsr-secondary); font: var(--dsw-font-xxs-12); }
.dsr-split-pane__livefail code { max-width: 100%; overflow-wrap: anywhere; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-split-pane__spinner { width: 18px; height: 18px; border: 2px solid color-mix(in srgb, var(--dsr-accent) 18%, transparent); border-top-color: var(--dsr-accent); border-radius: 50%; animation: dsr-spin .8s linear infinite; }
.dsr-split-pane__empty { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; padding: 18px; color: var(--dsr-muted); text-align: center; }
.dsr-split-pane__empty p { margin: 0; font: var(--dsw-font-xxxs-11); line-height: 17px; }
.dsr-split-turn { padding: 6px 7px; border: 1px solid var(--dsr-line-soft); border-radius: 8px; background: color-mix(in srgb, var(--dsr-text) 1.6%, transparent); }
.dsr-split-turn.is-running { border-color: color-mix(in srgb, var(--dsr-accent) 22%, var(--dsr-line-soft)); }
.dsr-split-turn__head { display: flex; align-items: center; gap: 6px; margin-bottom: 3px; }
.dsr-split-turn__idx { color: var(--dsr-muted); font: var(--dsw-font-xxxs-strong-11); }
.dsr-split-turn__state { color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-split-turn__state.is-running { color: var(--dsr-accent); }
.dsr-split-turn__state.is-error { color: var(--dsr-red); }
.dsr-split-turn__time { margin-left: auto; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); font-variant-numeric: tabular-nums; }
.dsr-split-turn__say { display: flex; gap: 5px; margin: 0 0 2px; color: var(--dsr-secondary); font: var(--dsw-font-xxxs-11); line-height: 15px; }
.dsr-split-turn__say.is-user { color: var(--dsr-text); }
.dsr-split-turn__say.is-live { color: var(--dsr-muted); font-style: italic; }
.dsr-split-turn__who { flex: none; width: 20px; height: 14px; display: grid; place-items: center; border-radius: 3px; background: color-mix(in srgb, var(--dsr-text) 7%, transparent); color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-split-turn__say.is-user .dsr-split-turn__who { color: var(--dsr-accent); background: color-mix(in srgb, var(--dsr-accent) 10%, transparent); }
.dsr-split-turn__diff { display: flex; align-items: center; gap: 6px; margin-top: 4px; padding-top: 4px; border-top: 1px dashed var(--dsr-line-soft); font: var(--dsw-font-xxxs-11); }
.dsr-split-turn__plus { color: var(--dsr-green); }
.dsr-split-turn__minus { color: var(--dsr-red); }
.dsr-split-turn__files { color: var(--dsr-muted); }
/* No panes yet: the one place the board still explains itself. */
.dsr-split-empty { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; padding: 40px 24px; text-align: center; }
.dsr-split-empty__glyph { width: 62px; height: 62px; display: grid; place-items: center; border: 1px dashed var(--dsr-line); border-radius: 50%; color: var(--dsr-accent); background: color-mix(in srgb, var(--dsr-accent) 5%, transparent); }
.dsr-split-empty__title { margin: 4px 0 0; font: var(--dsw-font-l-strong-16, var(--dsw-font-s-strong-14)); }
.dsr-split-empty__text { margin: 0; max-width: 440px; color: var(--dsr-muted); font: var(--dsw-font-xxs-12); line-height: 20px; }
.dsr-split-empty__acts { display: flex; gap: 8px; margin-top: 8px; }
.dsr-split-empty__picks { display: flex; flex-wrap: wrap; justify-content: center; gap: 6px; margin-top: 14px; max-width: 560px; }
.dsr-split-empty__pick { display: flex; align-items: center; gap: 6px; height: 28px; padding: 0 9px; border: 1px solid var(--dsr-line); border-radius: 7px; background: var(--dsr-bg); color: var(--dsr-secondary); font: var(--dsw-font-xxxs-11); cursor: pointer; }
.dsr-split-empty__pick:hover { color: var(--dsr-accent); border-color: color-mix(in srgb, var(--dsr-accent) 30%, var(--dsr-line)); }
.dsr-split-empty__pickmark { width: 18px; height: 18px; display: grid; place-items: center; border-radius: 5px; background: var(--dsr-soft); font: var(--dsw-font-xxxs-strong-11); }

@keyframes dsr-pop-in { from { opacity: 0; transform: translateY(10px) scale(.975); } to { opacity: 1; transform: none; } }
@keyframes dsr-veil-in { from { opacity: 0; } to { opacity: 1; } }
@keyframes dsr-card-in { from { opacity: 0; transform: translateY(8px) scale(.985); } to { opacity: 1; transform: none; } }

/* Pane picker inside the dock's split tab. */
.dsr-ws-pane-wrap { display: flex; flex-direction: column; }
.dsr-ws-pane-row.is-picking { border-color: color-mix(in srgb, var(--dsr-accent) 26%, transparent); }
.dsr-ws-pane-pick { display: flex; flex-direction: column; gap: 1px; margin: 2px 0 6px 22px; padding: 6px; border: 1px solid var(--dsr-line-soft); border-radius: 9px; background: color-mix(in srgb, var(--dsr-text) 2%, transparent); }
.dsr-ws-pane-pick__label { padding: 2px 4px 4px; color: var(--dsr-muted); font: var(--dsw-font-xxxs-strong-11); }
.dsr-ws-pane-pick__empty { margin: 0; padding: 8px 4px; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-ws-pane-pick__row { display: flex; align-items: center; gap: 7px; padding: 5px 6px; border: 0; border-radius: 7px; background: transparent; color: var(--dsr-text); text-align: left; cursor: pointer; }
.dsr-ws-pane-pick__row:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dsr-ws-pane-pick__row.is-board { color: var(--dsr-accent); }
.dsr-ws-pane-pick__mark { flex: none; width: 21px; height: 21px; display: grid; place-items: center; border-radius: 6px; background: color-mix(in srgb, var(--dsr-text) 6%, transparent); color: var(--dsr-secondary); font: var(--dsw-font-xxxs-strong-11); white-space: nowrap; letter-spacing: -.04em; }
.dsr-ws-pane-pick__name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: var(--dsw-font-xxs-12); }

/* ---- rewind dialog -------------------------------------------------- */

.dsr-rollback { position: fixed; inset: 0; z-index: 90; display: grid; place-items: center; padding: 20px; background: rgba(10, 12, 16, .42); backdrop-filter: blur(7px); animation: dsr-fade 150ms ease-out; }
.dsr-rollback__panel { width: min(580px, calc(100vw - 32px)); max-height: min(86vh, 780px); display: flex; flex-direction: column; overflow: hidden; border: 1px solid var(--dsr-line); border-radius: 20px; background: var(--dsr-bg); color: var(--dsr-text); box-shadow: 0 24px 80px rgba(0,0,0,.28), var(--dsw-shadow-lv3); animation: dsr-rollback-in 200ms cubic-bezier(.2,.8,.2,1); }
.dsr-rollback__head { flex: none; display: flex; align-items: flex-start; gap: 11px; padding: 17px 17px 12px 19px; }
.dsr-rollback__mark { flex: none; width: 34px; height: 34px; display: grid; place-items: center; border-radius: 10px; background: color-mix(in srgb, var(--dsr-accent) 10%, transparent); color: var(--dsr-accent); }
.dsr-rollback__mark.is-done { background: color-mix(in srgb, var(--dsr-green) 12%, transparent); color: var(--dsr-green); }
.dsr-rollback__mark.is-error { background: color-mix(in srgb, var(--dsr-red) 12%, transparent); color: var(--dsr-red); }
.dsr-rollback__copy { flex: 1; min-width: 0; }
.dsr-rollback__title { margin: 0; font: var(--dsw-font-m-strong-15, var(--dsw-font-s-strong-14)); letter-spacing: -.01em; }
.dsr-rollback__sub { margin: 3px 0 0; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); line-height: 16px; }
.dsr-rollback__body { flex: 1; min-height: 0; overflow: auto; padding: 4px 19px 16px; display: flex; flex-direction: column; gap: 12px; }
.dsr-rollback__flow { display: flex; align-items: center; gap: 8px; padding: 10px 12px; border: 1px solid var(--dsr-line-soft); border-radius: 10px; background: color-mix(in srgb, var(--dsr-text) 2%, transparent); }
.dsr-rollback__stop { display: flex; align-items: center; gap: 7px; color: var(--dsr-secondary); font: var(--dsw-font-xxxs-11); }
.dsr-rollback__stopmark { width: 22px; height: 22px; display: grid; place-items: center; border-radius: 6px; background: var(--dsr-soft); color: var(--dsr-secondary); font: var(--dsw-font-xxxs-strong-11); }
.dsr-rollback__stop.is-new .dsr-rollback__stopmark { background: color-mix(in srgb, var(--dsr-accent) 12%, transparent); color: var(--dsr-accent); }
.dsr-rollback__arrow { color: var(--dsr-muted); }
.dsr-rollback__check { display: flex; align-items: flex-start; gap: 9px; padding: 10px 11px; border: 1px solid var(--dsr-line); border-radius: 10px; cursor: pointer; transition: border-color 140ms ease, background-color 140ms ease; }
.dsr-rollback__check:hover { border-color: color-mix(in srgb, var(--dsr-accent) 30%, var(--dsr-line)); }
.dsr-rollback__check.is-disabled { cursor: default; opacity: .75; }
.dsr-rollback__check input { position: absolute; opacity: 0; }
.dsr-rollback__checkbox { flex: none; width: 16px; height: 16px; margin-top: 1px; display: grid; place-items: center; border: 1px solid var(--dsr-line); border-radius: 4px; background: var(--dsr-bg); color: transparent; }
.dsr-rollback__check input:checked + .dsr-rollback__checkbox { background: var(--dsr-accent); border-color: var(--dsr-accent); color: var(--dsw-alias-label-primary-inverted); }
.dsr-rollback__check input:focus-visible + .dsr-rollback__checkbox { box-shadow: 0 0 0 2px color-mix(in srgb, var(--dsr-accent) 30%, transparent); }
.dsr-rollback__checkcopy { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.dsr-rollback__checkcopy strong { font: var(--dsw-font-xxs-strong-12, var(--dsw-font-xxs-12)); }
.dsr-rollback__checkcopy span { color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); line-height: 15px; }
.dsr-rollback__files { border: 1px solid var(--dsr-line-soft); border-radius: 10px; overflow: hidden; }
.dsr-rollback__fileshead { width: 100%; display: flex; align-items: center; gap: 6px; padding: 8px 10px; border: 0; background: color-mix(in srgb, var(--dsr-text) 2.5%, transparent); color: var(--dsr-secondary); font: var(--dsw-font-xxxs-11); cursor: pointer; text-align: left; }
.dsr-rollback__plus { margin-left: auto; color: var(--dsr-green); }
.dsr-rollback__minus { color: var(--dsr-red); }
.dsr-rollback__filelist { max-height: 190px; overflow: auto; padding: 4px 6px 6px; }
.dsr-rollback__file { display: flex; align-items: center; gap: 6px; padding: 4px 4px; color: var(--dsr-secondary); font: var(--dsw-font-xxxs-11); }
.dsr-rollback__filepath { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsr-rollback__filemeta { flex: none; color: var(--dsr-muted); }
.dsr-rollback__warnings { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 5px; }
.dsr-rollback__warnings li { display: flex; gap: 6px; padding: 7px 9px; border-radius: 7px; background: color-mix(in srgb, var(--dsr-amber) 8%, transparent); color: var(--dsr-amber); font: var(--dsw-font-xxxs-11); line-height: 15px; }
.dsr-rollback__warnings svg { flex: none; margin-top: 2px; }
.dsr-rollback__skipped { padding: 8px 10px; border: 1px dashed var(--dsr-line); border-radius: 8px; display: flex; flex-direction: column; gap: 4px; }
.dsr-rollback__skippedtitle { color: var(--dsr-muted); font: var(--dsw-font-xxxs-strong-11); }
.dsr-rollback__skiprow { display: flex; gap: 6px; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-rollback__skiprow code { color: var(--dsr-secondary); font-family: var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, monospace); }
.dsr-rollback__notice { display: flex; gap: 6px; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); line-height: 16px; }
.dsr-rollback__notice svg { flex: none; margin-top: 2px; }
.dsr-rollback__foot { flex: none; display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 11px 19px 15px; border-top: 1px solid var(--dsr-line-soft); }
.dsr-rollback__foothint { color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-rollback__footacts { display: flex; align-items: center; gap: 7px; }
.dsr-rollback__running { display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 34px 24px 40px; text-align: center; }
.dsr-rollback__spinner { width: 26px; height: 26px; border: 2px solid color-mix(in srgb, var(--dsr-accent) 20%, transparent); border-top-color: var(--dsr-accent); border-radius: 50%; animation: dsr-spin .8s linear infinite; }
.dsr-rollback__running p { margin: 0; font: var(--dsw-font-xxs-12); }
.dsr-rollback__runninghint { color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-rollback__result { display: flex; align-items: flex-start; gap: 10px; padding: 12px; border: 1px solid color-mix(in srgb, var(--dsr-green) 24%, var(--dsr-line-soft)); border-radius: 10px; background: color-mix(in srgb, var(--dsr-green) 5%, transparent); }
.dsr-rollback__resulticon { flex: none; width: 30px; height: 30px; display: grid; place-items: center; border-radius: 8px; background: color-mix(in srgb, var(--dsr-green) 12%, transparent); color: var(--dsr-green); }
.dsr-rollback__result strong { display: block; font: var(--dsw-font-xxs-strong-12, var(--dsw-font-xxs-12)); }
.dsr-rollback__result span { display: block; margin-top: 2px; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); line-height: 16px; }
.dsr-rollback__path { display: flex; align-items: center; gap: 6px; margin: 0; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); overflow-wrap: anywhere; }
.dsr-rollback__failed { padding: 8px 10px; border-radius: 8px; background: color-mix(in srgb, var(--dsr-red) 6%, transparent); }
.dsr-rollback__failed p { display: flex; gap: 6px; margin: 2px 0; color: var(--dsr-red); font: var(--dsw-font-xxxs-11); }
.dsr-rollback__child { display: flex; align-items: center; gap: 8px; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-rollback__child code { padding: 2px 6px; border-radius: 4px; background: var(--dsr-soft); color: var(--dsr-secondary); font-family: var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, monospace); }
.dsr-rollback__acts { display: flex; justify-content: flex-end; gap: 7px; padding-top: 4px; }
.dsr-rollback__errorbox { display: flex; align-items: flex-start; gap: 7px; padding: 10px 12px; border-radius: 9px; background: color-mix(in srgb, var(--dsr-red) 7%, transparent); color: var(--dsr-red); font: var(--dsw-font-xxxs-11); line-height: 16px; }

/* ---- settings ------------------------------------------------------- */

.dsr-ws-settings { display: flex; flex-direction: column; gap: 12px; }
.dsr-ws-group__title { display: flex; align-items: center; gap: 5px; padding-bottom: 2px; color: var(--dsr-secondary); font: var(--dsw-font-xxxs-strong-11); letter-spacing: .02em; }
.dsr-ws-group__title .dsr-icon { color: var(--dsr-muted); }
.dsr-ws-group__count { margin-left: auto; min-width: 16px; height: 15px; padding: 0 4px; display: grid; place-items: center; border-radius: 5px; background: color-mix(in srgb, var(--dsr-text) 6%, transparent); color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); font-variant-numeric: tabular-nums; }
.dsr-ws-settingrow { display: flex; align-items: center; gap: 10px; padding: 8px 0; border-top: 1px solid var(--dsr-line-soft); }
.dsr-ws-settingrow__icon { flex: none; width: 24px; height: 24px; display: grid; place-items: center; border-radius: 7px; background: color-mix(in srgb, var(--dsr-text) 5%, transparent); color: var(--dsr-secondary); }
.dsr-ws-settingrow__copy { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.dsr-ws-settingrow__ctl { flex: none; display: flex; align-items: center; gap: 6px; }
.dsr-ws-settingrow strong { font: var(--dsw-font-xxxs-strong-11); color: var(--dsr-text); }
.dsr-ws-settingrow__copy span { color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); line-height: 15px; }
.dsr-ws-range { flex: none; width: 132px; accent-color: var(--dsr-accent); }
.dsr-ws-archivelist { display: flex; flex-direction: column; }
.dsr-ws-hint { margin: 0; padding: 8px 0; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); line-height: 16px; }
.dsr-ws-keys { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin: 4px 0 0; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-ws-keys__group { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }
.dsr-ws-keys kbd { min-width: 17px; height: 17px; padding: 0 4px; display: inline-grid; place-items: center; border: 1px solid var(--dsr-line-soft); border-bottom-width: 2px; border-radius: 4px; background: var(--dsr-bg); color: var(--dsr-secondary); font: var(--dsw-font-xxxs-11); }

/* ---- tree diff ------------------------------------------------------ */

.dsr-diff { margin: 0 0 0 18px; }
.dsr-diff__strip { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; }
.dsr-diff__totals { border: 0; cursor: pointer; display: inline-flex; align-items: center; gap: 4px; height: 18px; padding: 0 6px; border-radius: 5px; background: color-mix(in srgb, var(--dsr-text) 4%, transparent); color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-diff__plus { color: var(--dsr-green); font-variant-numeric: tabular-nums; }
.dsr-diff__minus { color: var(--dsr-red); font-variant-numeric: tabular-nums; }
.dsr-diff__chip { display: inline-flex; align-items: center; gap: 3px; height: 18px; max-width: 150px; padding: 0 6px; border: 1px solid var(--dsr-line-soft); border-radius: 5px; background: var(--dsr-bg); color: var(--dsr-secondary); font: var(--dsw-font-xxxs-11); cursor: pointer; }
.dsr-diff__chip:hover { border-color: color-mix(in srgb, var(--dsr-accent) 28%, var(--dsr-line)); color: var(--dsr-accent); }
.dsr-diff__chipname { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsr-diff__count { color: var(--dsr-muted); font-variant-numeric: tabular-nums; }
.dsr-diff__more { padding: 0 2px; border: 0; background: transparent; color: var(--dsr-accent); font: var(--dsw-font-xxxs-11); cursor: pointer; }
.dsr-diff__more:hover { text-decoration: underline; }
.dsr-diff__files { display: flex; flex-direction: column; gap: 6px; margin-top: 8px; min-width: 0; }
.dsr-diff__toolbar { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; min-width: 0; }
.dsr-diff__search { display: flex; align-items: center; flex: 1 1 160px; min-width: 0; gap: 6px; padding: 4px 8px; border: 1px solid var(--dsr-line); border-radius: 4px; background: var(--dsr-bg); color: var(--dsr-secondary); }
.dsr-diff__search:focus-within { border-color: var(--dsr-focus); }
.dsr-diff__search input { width: 100%; min-width: 0; min-height: 24px; border: 0; outline: none; background: transparent; color: var(--dsr-text); caret-color: var(--dsr-accent); font: var(--dsw-font-xxs-12); }
.dsr-diff__search input::placeholder { color: var(--dsr-secondary); }
.dsr-diff__resultcount { color: var(--dsr-secondary); font: var(--dsw-font-xxxs-11); font-variant-numeric: tabular-nums; }
.dsr-diff__fold, .dsr-diff__loadmore { min-height: 28px; padding: 4px 8px; border: 0; border-radius: 4px; background: transparent; color: var(--dsr-accent); font: var(--dsw-font-xxxs-11); cursor: pointer; }
.dsr-diff__fold:hover, .dsr-diff__loadmore:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dsr-diff__loadmore { border: 1px dashed var(--dsr-line); }
.dsr-diff__file { border: 1px solid var(--dsr-line-soft); border-radius: 7px; overflow: hidden; background: var(--dsr-bg); }
.dsr-diff__filehead { width: 100%; display: flex; align-items: center; gap: 6px; padding: 5px 7px; border: 0; background: color-mix(in srgb, var(--dsr-text) 2%, transparent); color: var(--dsr-secondary); font: var(--dsw-font-xxxs-11); cursor: pointer; text-align: left; }
.dsr-diff__filehead:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dsr-diff__filepath { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, monospace); }
.dsr-diff__filemeta { flex: none; color: var(--dsr-muted); font-variant-numeric: tabular-nums; }
.dsr-diff__kind { flex: none; padding: 0 4px; border-radius: 3px; background: color-mix(in srgb, var(--dsr-text) 6%, transparent); color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-diff__code { max-height: 260px; overflow: auto; border-top: 1px solid var(--dsr-line-soft); background: var(--dsr-bg); }
.dsr-diff__line { display: grid; grid-template-columns: 34px 34px 13px minmax(0, 1fr); align-items: baseline; min-height: 17px; font-family: var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, monospace); font-size: 11px; line-height: 17px; color: var(--dsr-secondary); }
.dsr-diff__line.is-add { background: color-mix(in srgb, var(--dsr-green) 9%, transparent); }
.dsr-diff__line.is-del { background: color-mix(in srgb, var(--dsr-red) 8%, transparent); }
.dsr-diff__line.is-gap { color: var(--dsr-muted); background: color-mix(in srgb, var(--dsr-text) 3%, transparent); }
.dsr-diff__ln { padding-right: 6px; text-align: right; color: var(--dsr-muted); font-variant-numeric: tabular-nums; user-select: none; opacity: .75; }
.dsr-diff__sign { text-align: center; color: var(--dsr-muted); user-select: none; }
.dsr-diff__line.is-add .dsr-diff__sign { color: var(--dsr-green); }
.dsr-diff__line.is-del .dsr-diff__sign { color: var(--dsr-red); }
.dsr-diff__text { padding-right: 8px; white-space: pre-wrap; overflow-wrap: anywhere; }
.dsr-diff__empty { padding: 8px; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-diff__note { margin: 3px 0 0; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }

/* tree polish */
.dsr-cv__noderow:hover { background: color-mix(in srgb, var(--dsr-text) 3.5%, transparent); }
.dsr-cv__round:hover { background: color-mix(in srgb, var(--dsr-text) 2.6%, transparent); }

/* ---- motion --------------------------------------------------------- */

@keyframes dsr-dock-in { from { opacity: 0; transform: translateX(10px) scale(.99); } to { opacity: 1; transform: none; } }
@keyframes dsr-pop { from { opacity: 0; transform: translateY(-4px) scale(.98); } to { opacity: 1; transform: none; } }
@keyframes dsr-rollback-in { from { opacity: 0; transform: translateY(8px) scale(.985); } to { opacity: 1; transform: none; } }
@keyframes dsr-spin { to { transform: rotate(360deg); } }
@keyframes dsr-split-sweep { from { background-position: -60% 0; } to { background-position: 160% 0; } }

/* ---- responsive ----------------------------------------------------- */

@media (max-width: 1080px) {
  .dsr-tabbar__tab { flex-basis: 168px; }
  .dsr-tabbar__working { display: none; }
}
@media (max-width: 860px) {
  .dsr-tabbar { padding-right: 10px; }
  .dsr-tabbar__tab { flex-basis: 132px; min-width: 92px; }
  .dsr-tabbar__mark { display: none; }
  .dsr-tabbar__empty { max-width: 45vw; }
  .dsr-ws-dock { width: min(var(--dsr-dock-w, 352px), calc(100vw - 20px)); }
  .dsr-ws-policy__grid { grid-template-columns: 1fr; }
}
@media (max-width: 620px) {
  .dsr-tabbar__label { font-size: 11px; }
  .dsr-tabbar__tab { flex-basis: 112px; }
  .dsr-tabbar__right .dsr-tabbar__tool:first-child { display: none; }
  .dsr-ws-dock { right: 6px; bottom: 6px; border-radius: 14px; }
  .dsr-split__grid { padding: 6px; }
  .dsr-rollback { padding: 10px; }
  .dsr-rollback__panel { max-height: 92vh; }
}
@media (prefers-reduced-motion: reduce) {
  .dsr-tabbar__live, .dsr-tabbar__pulse, .dsr-ws-policy__spinner, .dsr-rollback__spinner { animation: none !important; }
  .dsr-ws-dock, .dsr-tabbar__picker, .dsr-rollback__panel { animation: none !important; }
  .dsr-tabbar__tab, .dsr-ws-row, .dsr-split-pane, .dsr-ws-switch__thumb { transition: none !important; }
}


/* ---- tab bar: rings, review badge ------------------------------------ */

/* The light on a tab is the same language the dock speaks: green while the
   session works, red once a tool call runs past ten minutes, an amber outline
   for a finished round nobody has opened yet. */
.dsr-tabbar__tab[data-ring="review"] { box-shadow: inset 0 0 0 1.5px var(--dsr-review); border-color: transparent; }
.dsr-tabbar__tab[data-ring="review"].is-active { box-shadow: inset 0 2px 0 var(--dsr-accent), inset 0 0 0 1.5px var(--dsr-review); }
.dsr-tabbar__tab[data-ring="stalled"] { box-shadow: inset 0 2px 0 var(--dsr-red); }
.dsr-tabbar__tab[data-ring="stalled"] .dsr-tabbar__label { color: color-mix(in srgb, var(--dsr-red) 72%, var(--dsr-text)); }
.dsr-tabbar__tab.is-auto { background: color-mix(in srgb, var(--dsr-text) 2.6%, transparent); }
.dsr-tabbar__tab.is-auto .dsr-tabbar__mark { background: color-mix(in srgb, var(--dsr-accent) 9%, transparent); color: color-mix(in srgb, var(--dsr-accent) 80%, var(--dsr-secondary)); }
.dsr-tabbar__live[data-ring="stalled"] { background: var(--dsr-red); animation: dsr-pulse 1.1s ease-out infinite; }
.dsr-tabbar__review { display: flex; align-items: center; gap: 5px; height: 24px; padding: 0 7px; border-radius: 6px; background: color-mix(in srgb, var(--dsr-review) 22%, transparent); color: color-mix(in srgb, var(--dsr-review) 46%, var(--dsr-text)); font: var(--dsw-font-xxxs-strong-11); font-variant-numeric: tabular-nums; }
.dsr-tabbar__reviewdot { width: 5px; height: 5px; border-radius: 50%; background: var(--dsr-review); }

/* ---- session relay: editor, rows, journal ---------------------------- */

.dsr-relay-overlay { position: fixed; inset: 0; z-index: 92; display: grid; place-items: center; padding: 24px; }
.dsr-relay-overlay__veil { position: absolute; inset: 0; background: color-mix(in srgb, #05070b 34%, transparent); backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px); animation: dsr-veil-in 150ms ease-out; }
.dsr-relay {
  position: relative;
  width: min(640px, calc(100vw - 36px));
  max-height: min(88vh, 820px);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border: 1px solid var(--dsr-line);
  border-radius: 20px;
  background: color-mix(in srgb, var(--dsr-bg) 96%, transparent);
  backdrop-filter: blur(26px) saturate(1.14);
  -webkit-backdrop-filter: blur(26px) saturate(1.14);
  box-shadow: 0 30px 84px rgba(0, 0, 0, .36);
  animation: dsr-pop-in 180ms cubic-bezier(.16, .9, .24, 1);
}
.dsr-relay__head { flex: none; display: flex; align-items: flex-start; gap: 10px; padding: 15px 15px 12px; border-bottom: 1px solid var(--dsr-line-soft); }
.dsr-relay__glyph { flex: none; width: 30px; height: 30px; display: grid; place-items: center; border-radius: 10px; background: color-mix(in srgb, var(--dsr-accent) 12%, transparent); color: var(--dsr-accent); }
.dsr-relay__headcopy { flex: 1; min-width: 0; }
.dsr-relay__title { margin: 0; font: var(--dsw-font-s-strong-14); letter-spacing: -.01em; }
.dsr-relay__sub { margin: 3px 0 0; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); line-height: 16px; }
.dsr-relay__body { flex: 1; min-height: 0; overflow: auto; display: flex; flex-direction: column; gap: 12px; padding: 14px 15px 16px; }
.dsr-relay__row { display: flex; flex-direction: column; gap: 6px; }
.dsr-relay__row:first-child { flex-direction: row; align-items: center; gap: 10px; }
.dsr-relay__label { color: var(--dsr-muted); font: var(--dsw-font-xxxs-strong-11); letter-spacing: .03em; }
.dsr-relay__select {
  height: 30px;
  min-width: 0;
  padding: 0 8px;
  border: 1px solid var(--dsr-line);
  border-radius: 8px;
  background: color-mix(in srgb, var(--dsr-text) 2.4%, transparent);
  color: var(--dsr-text);
  font: var(--dsw-font-xxs-12);
  cursor: pointer;
}
.dsr-relay__select:hover { border-color: color-mix(in srgb, var(--dsr-accent) 32%, var(--dsr-line)); }
.dsr-relay__row:first-child .dsr-relay__select { flex: 1; }
.dsr-relay__targets { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.dsr-relay__targets .dsr-relay__select { flex: 1 1 180px; }
.dsr-relay__check { display: flex; align-items: flex-start; gap: 9px; padding: 10px 11px; border: 1px dashed var(--dsr-line); border-radius: 11px; background: color-mix(in srgb, var(--dsr-accent) 4%, transparent); cursor: pointer; }
.dsr-relay__check input { margin: 2px 0 0; accent-color: var(--dsr-accent); }
.dsr-relay__checkcopy { display: flex; flex-direction: column; gap: 2px; }
.dsr-relay__checkcopy strong { font: var(--dsw-font-xxs-strong-12, var(--dsw-font-xxs-12)); color: var(--dsr-text); }
.dsr-relay__checkcopy span { color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); line-height: 16px; }
.dsr-relay__field { display: flex; flex-direction: column; gap: 6px; }
.dsr-relay__textarea {
  width: 100%;
  padding: 9px 10px;
  border: 1px solid var(--dsr-line);
  border-radius: 10px;
  background: color-mix(in srgb, var(--dsr-text) 2.4%, transparent);
  color: var(--dsr-text);
  font: var(--dsw-font-xxs-12);
  line-height: 19px;
  resize: vertical;
  outline: none;
}
.dsr-relay__textarea:focus { border-color: color-mix(in srgb, var(--dsr-accent) 48%, var(--dsr-line)); box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsr-accent) 10%, transparent); }
.dsr-relay__hint { color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-relay__models { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.dsr-relay__models .dsr-relay__select { flex: 1 1 140px; }
.dsr-relay__row:last-of-type { flex-direction: row; align-items: center; gap: 18px; }
.dsr-relay__preview { display: flex; align-items: center; gap: 7px; margin: 0; padding: 8px 10px; border-radius: 9px; background: color-mix(in srgb, var(--dsr-text) 3%, transparent); color: var(--dsr-secondary); font: var(--dsw-font-xxxs-11); }
.dsr-relay__preview svg { color: var(--dsr-accent); }
.dsr-relay__foot { flex: none; display: flex; align-items: center; gap: 10px; padding: 11px 15px; border-top: 1px solid var(--dsr-line-soft); }
.dsr-relay__grow { flex: 1; }

.dsr-relayrow { display: flex; flex-direction: column; gap: 5px; padding: 9px 10px; border: 1px solid var(--dsr-line-soft); border-radius: 11px; background: color-mix(in srgb, var(--dsr-text) 1.8%, transparent); }
.dsr-relayrow.is-off { opacity: .62; }
.dsr-relayrow[data-phase="error"] { border-color: color-mix(in srgb, var(--dsr-red) 40%, var(--dsr-line)); }
.dsr-relayrow[data-phase="drafting"], .dsr-relayrow[data-phase="delivering"] { border-color: color-mix(in srgb, var(--dsr-accent) 34%, var(--dsr-line)); }
.dsr-relayrow__head { display: flex; align-items: center; gap: 7px; }
.dsr-relayrow__badge { flex: none; width: 20px; height: 20px; display: grid; place-items: center; border-radius: 6px; background: color-mix(in srgb, var(--dsr-accent) 12%, transparent); color: var(--dsr-accent); }
.dsr-relayrow__path { flex: 1; min-width: 0; display: flex; align-items: center; gap: 5px; font: var(--dsw-font-xxxs-strong-11); }
.dsr-relayrow__path svg { flex: none; color: var(--dsr-muted); }
.dsr-relayrow__name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--dsr-text); }
.dsr-relayrow__meta { margin: 0; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); line-height: 15px; }
.dsr-relayrow__error { margin: 0; color: var(--dsr-red); font: var(--dsw-font-xxxs-11); line-height: 15px; overflow-wrap: anywhere; }
.dsr-relayrow__acts { display: flex; align-items: center; gap: 12px; padding-top: 2px; }
.dsr-ws-relaylog { display: flex; flex-direction: column; gap: 4px; margin-top: 12px; padding-top: 10px; border-top: 1px solid var(--dsr-line-soft); }
.dsr-ws-relaylog__row { display: flex; align-items: baseline; gap: 7px; font: var(--dsw-font-xxxs-11); color: var(--dsr-muted); }
.dsr-ws-relaylog__row[data-error="true"] { color: var(--dsr-red); }
.dsr-ws-relaylog__at { flex: none; width: 52px; color: var(--dsr-muted); }
.dsr-mrelay { display: flex; flex-direction: column; gap: 14px; max-width: 920px; padding: 20px 28px 40px; }
.dsr-mrelay__head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; }
.dsr-mrelay__copy { min-width: 0; }
.dsr-mrelay__title { margin: 0; color: var(--dsr-text); font: var(--dsw-font-s-strong-13); }
.dsr-mrelay__sub { margin: 3px 0 0; max-width: 78ch; color: var(--dsr-muted); font: var(--dsw-font-xxs-12); line-height: 18px; }
.dsr-mrelay__list { display: flex; flex-direction: column; gap: 8px; }
.dsr-mrelay__empty { display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 32px 16px; border: 1px dashed var(--dsr-line); border-radius: 14px; color: var(--dsr-muted); text-align: center; }
.dsr-mrelay__empty .dsr-icon { color: color-mix(in srgb, var(--dsr-accent) 70%, var(--dsr-muted)); }
.dsr-mrelay__empty p { margin: 0; max-width: 42ch; font: var(--dsw-font-xxs-12); line-height: 18px; }
.dsr-mrelay__tips { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 10px; }
.dsr-mrelay__tip { display: flex; flex-direction: column; gap: 3px; padding: 11px 13px; border: 1px solid var(--dsr-line-soft); border-radius: 12px; background: color-mix(in srgb, var(--dsr-text) 1.8%, transparent); }
.dsr-mrelay__tip strong { color: var(--dsr-secondary); font: var(--dsw-font-xxxs-strong-11); letter-spacing: .02em; }
.dsr-mrelay__tip span { color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); line-height: 17px; }
.dsr-mrelay__log { display: flex; flex-direction: column; gap: 5px; padding-top: 12px; border-top: 1px solid var(--dsr-line-soft); }
.dsr-mrelay__logtitle { margin: 0 0 3px; color: var(--dsr-secondary); font: var(--dsw-font-xxxs-strong-11); letter-spacing: .03em; }
.dsr-mrelay__logrow { display: flex; align-items: baseline; gap: 8px; font: var(--dsw-font-xxxs-11); }
.dsr-mrelay__logrow.is-error { color: var(--dsr-red); }
.dsr-mrelay__logtime { flex: none; width: 56px; color: var(--dsr-muted); font-variant-numeric: tabular-nums; }
.dsr-mrelay__logtext { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsr-mrelay__logerr { color: var(--dsr-red); }
.dsr-ws-relaylog__text { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

@media (max-width: 760px) {
  .dsr-relay { width: calc(100vw - 20px); max-height: 92vh; }
  .dsr-pinfab-wrap { left: calc(var(--dsr-center-left, var(--dsr-sidebar-w, 0px)) + 10px); top: calc(var(--dsh-frame-top-clearance, 0px) + var(--dsr-tabbar-h, 0px) + 10px); }
}
@media (prefers-reduced-motion: reduce) {
  .dsr-palette__panel, .dsr-palette__veil, .dsr-relay, .dsr-relay-overlay__veil { animation: none !important; }
  .dsr-pinfab__pulse, .dsr-tabbar__live { animation: none !important; }
  .dsr-palette__row, .dsr-pinfab { transition: none !important; }
}

@media (max-width: 760px) {
  .dsr-mrelay { padding: 16px 14px 28px; }
  .dsr-mrelay__head { flex-direction: column; align-items: stretch; }
}

/* ---- tree header / round actions ------------------------------------ */

.dsr-cv__roundacts { flex: none; display: flex; align-items: center; gap: 1px; }
.dsr-cv__roundrow:hover .dsr-cv__rewindbtn, .dsr-cv__rewindbtn:focus-visible { opacity: 1; }
.dsr-cv__roundrow:hover .dsr-cv__rewindbtn:hover { color: var(--dsr-amber); background: color-mix(in srgb, var(--dsr-amber) 12%, transparent); }
@media (hover: none) { .dsr-cv__rewindbtn { opacity: .7; } }
.dsr-cv__mark {
  flex: none;
  width: 20px;
  height: 20px;
  display: grid;
  place-items: center;
  border-radius: 6px;
  background: color-mix(in srgb, var(--dsr-text) 6%, transparent);
  color: var(--dsr-secondary);
  font: var(--dsw-font-xxxs-strong-11);
  letter-spacing: -.02em;
}
.dsr-cv__mark[data-kind="fork"] { background: color-mix(in srgb, var(--dsr-accent) 11%, transparent); color: var(--dsr-accent); }
.dsr-cv__mark[data-kind="subagent"] { background: color-mix(in srgb, var(--dsr-accent) 12%, transparent); color: var(--dsr-accent); }
.dsr-cv__statrow { display: flex; flex-wrap: wrap; gap: 5px; padding: 0; }
.dsr-cv__statchip { display: inline-flex; align-items: baseline; gap: 3px; height: 19px; padding: 0 6px; border-radius: 5px; background: color-mix(in srgb, var(--dsr-text) 4%, transparent); color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-cv__statchip strong { color: var(--dsr-secondary); font-weight: 600; font-variant-numeric: tabular-nums; }

/* ---- chrome sizes -------------------------------------------------------
   This sheet ships after the page sheet, so the dock, the rail and the pin
   button keep their comfortable targets here: 30px icon buttons, one-line
   compact tabs whose counts belong to the active page only, and a 3px state
   rail on every row so a list of eight rows still reads at a glance. */
.dsr-ws-icon { width: 28px; height: 28px; border-radius: 8px; }
.dsr-ws-icon.is-lg { width: 32px; height: 32px; }
.dsr-ws-row { position: relative; }
.dsr-ws-row::before {
  content: ""; position: absolute; left: 0; top: 50%; width: 3px; height: 17px;
  transform: translateY(-50%); border-radius: 0 2px 2px 0; background: transparent;
  transition: background-color 160ms ease;
}
.dsr-ws-row[data-ring="run"]::before { background: var(--dsr-green); }
.dsr-ws-row[data-ring="stalled"]::before { background: var(--dsr-red); }
.dsr-ws-row[data-ring="review"]::before { background: var(--dsr-review); }
.dsr-ws-row[data-ring="wait"]::before { background: var(--dsr-amber); }
.dsr-ws-row { padding: 5px 7px 5px 2px; }
.dsr-ws-row__main { padding: 5px 6px 5px 2px; }
.dsr-ws-row__acts { gap: 2px; padding-right: 4px; opacity: .5; transition: opacity 130ms ease; }
.dsr-ws-row:hover .dsr-ws-row__acts, .dsr-ws-row.is-current .dsr-ws-row__acts, .dsr-ws-row__acts:focus-within { opacity: 1; }
.dsr-ws-dock__tab { height: 34px; display: inline-flex; align-items: center; gap: 5px; padding: 0 8px; }
.dsr-ws-dock__tabcount { display: none; }
.dsr-ws-dock__tab.is-active .dsr-ws-dock__tabcount { display: grid; }
.dsr-relayrow__acts { gap: 6px; }
.dsr-pinfab { width: 46px; height: 46px; border-radius: 16px; }
@media (max-width: 760px) {
  .dsr-ws-icon, .dsr-ws-icon.is-lg { width: 32px; height: 32px; }
}

/* ---- dock: one list, two blocks -----------------------------------------
   Live and pinned sessions share a page, so the page opens with the controls
   that make a long list readable (a filter and four state chips) and then two
   blocks under one scroll: whoever is live on top, the rest of the pin order
   below the rule. The rule is a group header as well as a divider, so it can be
   clicked away when the reader only cares about what is running. */
.dsr-ws-dock { width: min(var(--dsr-dock-w, 352px), calc(100vw - 20px)); }

.dsr-ws-dock__filter { display: flex; align-items: center; gap: 6px; padding: 0 2px 8px; }
.dsr-ws-search {
  flex: 1; min-width: 0; display: flex; align-items: center; gap: 5px; height: 27px; padding: 0 7px;
  border: 1px solid transparent; border-radius: 8px;
  background: color-mix(in srgb, var(--dsr-text) 5%, transparent); color: var(--dsr-muted);
  transition: border-color 140ms ease, background-color 140ms ease, color 140ms ease;
}
.dsr-ws-search:hover { color: var(--dsr-secondary); }
.dsr-ws-search:focus-within {
  border-color: color-mix(in srgb, var(--dsr-accent) 45%, transparent);
  background: color-mix(in srgb, var(--dsr-bg) 80%, transparent);
  color: var(--dsr-secondary);
}
.dsr-ws-search input {
  flex: 1; min-width: 0; height: 100%; padding: 0; border: 0; outline: 0; background: transparent;
  color: var(--dsr-text); font: var(--dsw-font-xxxs-11); caret-color: var(--dsr-accent);
}
.dsr-ws-search input::placeholder { color: var(--dsr-muted); }
.dsr-ws-search__clear {
  flex: none; width: 16px; height: 16px; display: grid; place-items: center; padding: 0;
  border: 0; border-radius: 5px; background: color-mix(in srgb, var(--dsr-text) 8%, transparent);
  color: var(--dsr-secondary); cursor: pointer;
}
.dsr-ws-search__clear:hover { color: var(--dsr-text); background: color-mix(in srgb, var(--dsr-text) 14%, transparent); }

.dsr-ws-scopes { flex: none; display: flex; align-items: center; gap: 2px; }
.dsr-ws-scope {
  height: 24px; padding: 0 6px; border: 1px solid transparent; border-radius: 7px;
  background: transparent; color: var(--dsr-muted);
  font: var(--dsw-font-xxxs-strong-11); cursor: pointer;
  transition: color 130ms ease, background-color 130ms ease, border-color 130ms ease;
}
.dsr-ws-scope:hover { color: var(--dsr-text); background: var(--dsw-alias-interactive-bg-hover); }
.dsr-ws-scope.is-active {
  color: var(--dsr-accent);
  border-color: color-mix(in srgb, var(--dsr-accent) 26%, transparent);
  background: color-mix(in srgb, var(--dsr-accent) 9%, transparent);
}

.dsr-ws-grouphead { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 2px 4px 4px; }
.dsr-ws-grouphead__btn {
  min-width: 0; display: inline-flex; align-items: center; gap: 3px; padding: 2px 4px 2px 0;
  border: 0; border-radius: 6px; background: transparent; color: var(--dsr-secondary);
  font: var(--dsw-font-xxxs-strong-11); letter-spacing: .03em; cursor: pointer;
}
.dsr-ws-grouphead__btn:hover { color: var(--dsr-text); }
.dsr-ws-grouphead__btn .dsr-icon { color: var(--dsr-muted); }
.dsr-ws-grouphead__count {
  min-width: 15px; height: 14px; padding: 0 4px; display: grid; place-items: center; border-radius: 5px;
  background: color-mix(in srgb, var(--dsr-text) 6%, transparent); color: var(--dsr-muted);
  font: var(--dsw-font-xxxs-11); font-variant-numeric: tabular-nums;
}
.dsr-ws-grouphead__hint { flex: none; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
/* The rule between the two blocks: the hairline runs the full width, the label
   sits on it, so one gesture both separates and folds the pinned block. */
.dsr-ws-grouphead.is-divider {
  margin: 12px 0 4px; padding: 8px 4px 4px;
  border-top: 1px solid var(--dsr-line);
}
.dsr-ws-grouphead.is-divider .dsr-ws-grouphead__btn { color: var(--dsr-text); }
.dsr-ws-grouphead.is-divider .dsr-ws-grouphead__count {
  background: color-mix(in srgb, var(--dsr-accent) 10%, transparent);
  color: var(--dsr-accent);
}
.dsr-ws-groupnote {
  margin: 2px 4px 8px; padding: 8px 9px; border-radius: 8px;
  background: color-mix(in srgb, var(--dsr-text) 3%, transparent);
  color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); line-height: 16px;
}

/* Counts fit on four tabs, so they stay visible instead of only on the open one. */
.dsr-ws-dock__tabcount { display: grid; }
.dsr-ws-dock__tab.is-active .dsr-ws-dock__tabcount {
  background: color-mix(in srgb, var(--dsr-accent) 12%, transparent);
  color: var(--dsr-accent);
}
.dsr-ws-empty { padding: 26px 18px 22px; }

/* ---- quick open (Alt+K) -------------------------------------------------
   One field, one list: it floats above the dock and the tab strip but below
   every dialog, so a rewind or relay panel opened over it still wins. The veil
   blurs the page the reader came from, which is what makes it read as a layer
   rather than another panel inside the layout. */
.dsr-palette {
  position: fixed; inset: 0; z-index: 88;
  display: flex; align-items: flex-start; justify-content: center;
  padding: 14vh 16px 24px;
  contain: layout paint;
}
.dsr-palette__veil {
  position: absolute; inset: 0;
  background: color-mix(in srgb, #101828 30%, transparent);
  backdrop-filter: blur(6px) saturate(1.05);
  -webkit-backdrop-filter: blur(6px) saturate(1.05);
  animation: dsr-fade 130ms ease-out;
}
.dsr-palette__panel {
  position: relative;
  width: min(560px, 100%);
  max-height: min(62vh, 560px);
  display: flex; flex-direction: column; overflow: hidden;
  border: 1px solid var(--dsr-line);
  border-radius: 16px;
  background: color-mix(in srgb, var(--dsr-bg) 97%, transparent);
  color: var(--dsr-text);
  box-shadow: var(--dsw-shadow-lv3);
  animation: dsr-dock-in 150ms cubic-bezier(.2,.8,.2,1);
}
.dsr-palette__field {
  flex: none; display: flex; align-items: center; gap: 9px;
  padding: 12px 14px; border-bottom: 1px solid var(--dsr-line-soft);
  color: var(--dsr-muted);
}
.dsr-palette__field:focus-within { color: var(--dsr-accent); }
.dsr-palette__field input {
  flex: 1; min-width: 0; height: 24px; padding: 0; border: 0; outline: 0;
  background: transparent; color: var(--dsr-text);
  font: var(--dsw-font-s-14, var(--dsw-font-xs-13));
  caret-color: var(--dsr-accent);
}
.dsr-palette__field input::placeholder { color: var(--dsr-muted); }
.dsr-palette__hint {
  flex: none; padding: 1px 5px; border: 1px solid var(--dsr-line); border-radius: 5px;
  color: var(--dsr-muted); font: var(--dsw-font-xxxs-11);
}
.dsr-palette__list { flex: 1; min-height: 0; overflow: auto; padding: 6px; }
.dsr-palette__empty { margin: 0; padding: 26px 12px; text-align: center; color: var(--dsr-muted); font: var(--dsw-font-xxs-12); }
.dsr-palette__row {
  position: relative; width: 100%;
  display: flex; align-items: center; gap: 9px;
  padding: 7px 9px 7px 11px;
  border: 1px solid transparent; border-radius: 9px;
  background: transparent; color: inherit; text-align: left; cursor: pointer;
  transition: background-color 110ms ease, border-color 110ms ease;
}
.dsr-palette__row:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dsr-palette__row.is-active {
  border-color: color-mix(in srgb, var(--dsr-accent) 22%, transparent);
  background: color-mix(in srgb, var(--dsr-accent) 8%, transparent);
}
.dsr-palette__row::before {
  content: ""; position: absolute; left: 0; top: 50%; width: 3px; height: 18px;
  transform: translateY(-50%); border-radius: 0 2px 2px 0; background: transparent;
}
.dsr-palette__row[data-ring="run"]::before { background: var(--dsr-green); }
.dsr-palette__row[data-ring="stalled"]::before { background: var(--dsr-red); }
.dsr-palette__row[data-ring="review"]::before { background: var(--dsr-review); }
.dsr-palette__row[data-ring="wait"]::before { background: var(--dsr-amber); }
.dsr-palette__mark {
  flex: none; width: 24px; height: 24px; display: grid; place-items: center; border-radius: 7px;
  background: color-mix(in srgb, var(--dsr-text) 6%, transparent); color: var(--dsr-secondary);
  font: var(--dsw-font-xxxs-strong-11);
}
.dsr-palette__mark[data-tone="running"], .dsr-palette__mark[data-tone="tool"] { color: var(--dsr-accent); background: color-mix(in srgb, var(--dsr-accent) 10%, transparent); }
.dsr-palette__mark[data-tone="approval"], .dsr-palette__mark[data-tone="question"] { color: var(--dsr-amber); background: color-mix(in srgb, var(--dsr-amber) 12%, transparent); }
.dsr-palette__mark[data-tone="stalled"] { color: var(--dsr-red); background: color-mix(in srgb, var(--dsr-red) 12%, transparent); }
.dsr-palette__body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.dsr-palette__title { display: flex; align-items: center; gap: 6px; min-width: 0; color: var(--dsr-text); font: var(--dsw-font-xxs-12); }
.dsr-palette__title > span:first-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsr-palette__tag {
  flex: none; display: inline-flex; align-items: center; gap: 2px; padding: 0 4px; border-radius: 4px;
  background: color-mix(in srgb, var(--dsr-text) 7%, transparent); color: var(--dsr-muted);
  font: var(--dsw-font-xxxs-11);
}
.dsr-palette__tag.is-current { color: var(--dsr-accent); background: color-mix(in srgb, var(--dsr-accent) 12%, transparent); }
.dsr-palette__meta { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--dsr-muted); font: var(--dsw-font-xxxs-11); }
.dsr-palette__enter { flex: none; width: 14px; text-align: right; color: var(--dsr-accent); font: var(--dsw-font-xxxs-strong-11); }
.dsr-palette__foot {
  flex: none; display: flex; align-items: center; justify-content: space-between; gap: 10px;
  padding: 8px 14px; border-top: 1px solid var(--dsr-line-soft);
  color: var(--dsr-muted); font: var(--dsw-font-xxxs-11);
}
.dsr-palette__keys { display: inline-flex; align-items: center; gap: 3px; white-space: nowrap; }
.dsr-palette__keys kbd, .dsr-palette__hint kbd {
  padding: 0 4px; border: 1px solid var(--dsr-line); border-radius: 4px;
  background: color-mix(in srgb, var(--dsr-text) 4%, transparent); font: inherit;
}
.dsr-palette__footleft { display: inline-flex; align-items: center; gap: 6px; min-width: 0; }
.dsr-palette__footscope {
  flex: none; max-width: 160px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  height: 17px; padding: 0 5px; border-radius: 5px;
  background: color-mix(in srgb, var(--dsr-accent) 12%, transparent);
  color: var(--dsr-accent); font: var(--dsw-font-xxxs-strong-11);
}

/* The @ picker: workspaces that still hold sessions, offered above the rows. */
.dsr-palette__scopes {
  flex: none; display: flex; align-items: center; gap: 5px; padding: 8px 14px;
  border-bottom: 1px solid var(--dsr-line-soft);
  overflow-x: auto; scrollbar-width: none;
}
.dsr-palette__scopes::-webkit-scrollbar { display: none; }
.dsr-palette__scopeslabel { flex: none; color: var(--dsr-muted); font: var(--dsw-font-xxxs-strong-11); letter-spacing: .04em; }
.dsr-palette__scope {
  flex: none; display: inline-flex; align-items: center; gap: 5px; height: 23px; padding: 0 8px;
  border: 1px solid var(--dsr-line); border-radius: 7px; background: transparent;
  color: var(--dsr-secondary); font: var(--dsw-font-xxxs-11); cursor: pointer;
  transition: color 120ms ease, border-color 120ms ease, background-color 120ms ease;
}
.dsr-palette__scope:hover {
  color: var(--dsr-accent);
  border-color: color-mix(in srgb, var(--dsr-accent) 34%, var(--dsr-line));
  background: color-mix(in srgb, var(--dsr-accent) 8%, transparent);
}
.dsr-palette__scopename { max-width: 160px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsr-palette__scopecount { color: var(--dsr-muted); font-variant-numeric: tabular-nums; }
@media (max-width: 760px) {
  .dsr-palette { padding: 8vh 10px 16px; }
  .dsr-palette__panel { max-height: 74vh; }
}
`;


    // ---- controller -------------------------------------------------------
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
  archive: 'dsh.sessionRadar.v1.archive',
  split: 'dsh.sessionRadar.v1.split',
  relay: 'dsh.sessionRadar.v1.relay',
};

/** Most panes one split may carry; six is the widest grid that still reads. */
const SPLIT_MAX = 6;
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
  /** Split grid columns: 0 follows the pane count, 2 and 3 are fixed. */
  splitColumns: 0,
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
  prefs.splitColumns = columns === 2 || columns === 3 ? columns : 0;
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
    };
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

class RadarController {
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
    this.archiveState = loadArchiveState();
    this.protected = new Set(this.archiveState.protected);
    this.split = loadSplitState();
    const relayState = loadRelayState();
    this.relays = relayState.relays;
    this.relayJournal = relayState.journal;
    // Relays mid-flight: the writer turn a handoff relay is waiting on, keyed by relay id.
    this.relayDrafts = new Map();
    this.relayCatalog = null;
    this.relayCatalogAt = 0;
    this.relayBusy = false;
        this.archiveRunning = false;
    this.rollbackPlan = null;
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
    this.treeNotice = null;
    this.activityLastPersist = 0;
    this.activityDirty = false;
    this.historyLoaded = new Set();
    this.historyLoading = new Map();
    this.historyQueue = [];
    this.historyActive = 0;
    this.activityScanAt = 0;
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
      tree: { sessionId: '', waiting: [] },
      bulk: { status: 'idle', action: null, message: '', error: '', ids: [] },
      rollback: { status: 'idle', sessionId: '', turnIndex: 0, revertFiles: false, childId: '', error: '', report: null, summary: null },
      // The relay editor holds a seed, not the live draft: typing stays local to
      // the dialog so a keystroke never republishes the whole radar.
      relayEditor: { open: false, seed: null },
      dockTab: 'sessions',
      // The quick-open palette (Alt+K): one floating search field over the page.
      paletteOpen: false,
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
    this.workspaceArchived = new Set(Array.isArray(snapshot?.archivedSessionIds) ? snapshot.archivedSessionIds : []);
    // Both the archive ledger and the pane cleanup ask "is this session still
    // archived?" — a question an unloaded workspace list cannot answer. A host
    // that has no workspace service at all never claims to know.
    this.workspacePhase = snapshot !== undefined && (snapshot.phase === undefined || snapshot.phase === 'ready')
      ? 'ready'
      : 'pending';
  }

  workspaceFor(row) {
    if (!row) return '';
    const item = this.workspaceItems.find(workspace => Array.isArray(workspace.sessionIds) && workspace.sessionIds.includes(row.id));
    if (item) return item.title || basename(item.path) || '工作区';
    if (typeof row.cwd === 'string' && row.cwd !== '') return basename(row.cwd) || row.cwd;
    if (row.parentId !== undefined) {
      const parent = this.rows.get(row.parentId);
      if (parent !== undefined && parent.id !== row.id) return this.workspaceFor(parent);
    }
    return '未分组';
  }

  workspaceKeyFor(row) {
    const seen = new Set();
    while (row && !seen.has(row.id)) {
      seen.add(row.id);
      const workspace = this.workspaceItems.find(item => Array.isArray(item.sessionIds) && item.sessionIds.includes(row.id));
      if (workspace) return workspace.id || workspace.path || this.workspaceFor(row);
      if (row.cwd) return row.cwd;
      row = this.rows.get(row.parentId);
    }
    return 'ungrouped';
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
    const rosterIds = snapshot.ids.concat(Object.keys(snapshot.byId).filter(id => !snapshot.ids.includes(id)));
    for (const id of rosterIds) {
      const row = snapshot.byId[id];
      if (row === undefined) continue;
      nextRows.set(id, row);
      this.ensureTelemetry(row);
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

  /** Drop pins whose session the loaded catalog no longer carries; true on change. */
  retireMissingPins(roster) {
    const next = this.pinOrder.filter(id => roster.has(id));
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
    });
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

  /** Ensure a session a pane watches has its metadata and one page of rounds queued. */
  prepareSession(id) {
    const row = this.rows.get(id);
    if (row === undefined) return;
    this.ensureTelemetry(row);
    if (row.running === true) this.ensureWatch(id);
    else this.queueMeta(id);
    if (!this.historyLoaded.has(id) && !this.historyLoading.has(id)) this.queueHistory(id);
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
      const ids = this.split.ids.filter(id => this.rows.has(id) && !this.workspaceArchived.has(id));
      if (ids.length !== this.split.ids.length) {
        this.split.ids = ids;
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
    const rows = [...this.rows.values()]
      .filter(row => row.blank !== true)
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
      .slice(0, 16);
    for (const row of rows) {
      if (!this.telemetry.has(row.id)) this.ensureTelemetry(row);
      if (!this.metaAt.has(row.id) && !this.metaInFlight.has(row.id)) this.queueMeta(row.id);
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
    for (const id of this.pins) ids.add(id);
    for (const id of ids) {
      const row = this.rows.get(id);
      if (row === undefined) continue;
      const telemetry = this.telemetry.get(id);
      const should = row.running === true || this.ui.selectedId === id || this.pins.has(id);
      if (should && telemetry !== undefined) {
        const age = Date.now() - (this.metaAt.get(id) || 0);
        const cadence = row.running === true || this.ui.selectedId === id ? 3000 : 15000;
        if (age >= cadence) this.queueMeta(id);
      }
    }
    this.pumpRelays();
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

  toggleDetailFull() {
    this.setDetailFull(!this.ui.detailFull);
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
    if (row === undefined || this.workspaceArchived.has(id)) return false;
    if (this.pins.has(id)) {
      this.pins.delete(id);
      this.pinOrder = this.pinOrder.filter(item => item !== id);
    } else {
      this.pins.add(id);
      if (!this.pinOrder.includes(id)) this.pinOrder.push(id);
      this.queueMeta(id);
    }
    this.persistPins();
    this.publish();
    return this.pins.has(id);
  }

  pinSession(id, on = true) {
    if (typeof id !== 'string' || id === '') return false;
    if (on === this.pins.has(id)) return this.pins.has(id);
    return this.togglePin(id);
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
    const rows = switchOrder(this.snapshot !== null && Array.isArray(this.snapshot.entries) ? this.snapshot.entries : [], this.pinOrder);
    if (rows.length === 0) return false;
    const currentId = this.currentMainId();
    const at = rows.findIndex(row => row.entry.id === currentId);
    const step = Number(direction) < 0 ? -1 : 1;
    const next = at < 0 ? (step < 0 ? rows.length - 1 : 0) : (at + step + rows.length) % rows.length;
    const nextId = rows[next].entry.id;
    if (nextId === currentId) return false;
    this.openSession(nextId);
    return true;
  }

  togglePinnedCurrent() {
    const id = this.currentMainId();
    if (!id) return false;
    this.togglePin(id);
    return true;
  }

  /* ---- session relay ----------------------------------------------------- */

  /** Every relay that watches this session, newest configuration first. */
  relaysFor(sourceId) {
    return this.relays.filter(relay => relay.sourceId === sourceId);
  }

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
    if (relay.sourceId === '') return null;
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
    relay.enabled = enabled === undefined ? relay.enabled !== true : enabled === true;
    relay.phase = 'idle';
    relay.lastError = '';
    this.persistRelays();
    return true;
  }

  /** Fire a relay by hand, ignoring the round guard. */
  runRelayNow(id) {
    const relay = this.relays.find(item => item.id === id);
    if (relay === undefined) return false;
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
  async sendPrompt(sessionId, text, label) {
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
   * Float the quick-open palette (Alt+K). Only the open flag lives here — the
   * query and the highlighted row stay in the component, so typing never
   * republishes the whole radar.
   */
  openPalette() {
    if (this.ui.paletteOpen === true) return false;
    this.ui.paletteOpen = true;
    this.publish();
    return true;
  }

  closePalette() {
    if (this.ui.paletteOpen !== true) return false;
    this.ui.paletteOpen = false;
    this.publish();
    return true;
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
    const wanted = Array.isArray(ids)
      ? [...new Set(ids.filter(id => typeof id === 'string' && this.rows.has(id) && !this.workspaceArchived.has(id)))]
      : [];
    let list = wanted;
    if (list.length === 0) list = this.pinOrder.filter(id => this.rows.has(id) && !this.workspaceArchived.has(id)).slice(0, 3);
    if (list.length === 0) {
      const current = this.currentMainId();
      if (current !== undefined) list = [current];
    }
    if (list.length === 0) {
      // Nothing pinned and no retained main view (an app just opened, or the
      // conversation released): seed with the most recent session so the board
      // always has something to show instead of silently refusing to open.
      const recent = [...this.rows.values()]
        .filter(row => !this.workspaceArchived.has(row.id))
        .sort((left, right) => (Number(right.updatedAt) || 0) - (Number(left.updatedAt) || 0));
      if (recent.length > 0) list = [recent[0].id];
    }
    if (list.length === 0) return false;
    this.split.ids = list.slice(0, SPLIT_MAX);
    this.split.open = true;
    this.split.solo = '';
    const current = this.currentMainId();
    this.split.focusId = current !== undefined && this.split.ids.includes(current) ? current : this.split.ids[0];
    this.persistSplit();
    for (const id of this.split.ids) this.prepareSession(id);
    this.publish();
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
    if (this.split.open !== true && this.openSplit(ids) !== true) {
      // No session at all to monitor: say so where the radar shows errors,
      // rather than making the entry look broken.
      if (this.rows.size === 0) {
        this.error = '还没有可以分屏的会话，先在左侧打开一个会话';
        this.publish();
      }
      return false;
    }
    this.split.view = true;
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
    if (existing >= 0) {
      // Already on the board: swap the two panes instead of duplicating it.
      ids[existing] = paneId;
      ids[at] = sessionId;
      if (this.split.focusId === paneId) this.split.focusId = sessionId;
      else if (this.split.focusId === sessionId) this.split.focusId = paneId;
      if (this.split.solo === paneId) this.split.solo = sessionId;
      else if (this.split.solo === sessionId) this.split.solo = paneId;
    } else {
      ids[at] = sessionId;
      if (this.split.focusId === paneId) this.split.focusId = sessionId;
      if (this.split.solo === paneId) this.split.solo = sessionId;
      this.prepareSession(sessionId);
    }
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
    this.split.open = true;
    this.split.focusId = id;
    if (this.split.solo !== '' && this.split.solo !== id) this.split.solo = '';
    this.persistSplit();
    this.prepareSession(id);
    this.publish();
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
    this.prefs.splitColumns = columns === 2 || columns === 3 ? columns : 0;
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
    this.persistSplit();
    this.publish();
    return true;
  }

  /** Back to equal panes. */
  resetSplitLayout() {
    const had = this.split.colRatios.length > 0 || this.split.rowRatios.length > 0 || Object.keys(this.split.spans || {}).length > 0;
    this.split.colRatios = [];
    this.split.rowRatios = [];
    this.split.spans = {};
    this.persistSplit();
    this.publish();
    return had;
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

  focusWorkspace(id) {
    if (typeof id !== 'string' || id === '') return;
    this.ui.workspaceFocus = id;
    this.ui.workspaceFocusAt = Date.now();
    this.ui.query = '';
    this.ui.prefsOpen = false;
    this.ui.open = false;
    this.publish();
    try { this.ctx.layout.selectPanel('session-manager'); } catch (error) {
      this.error = error instanceof Error ? error.message : String(error);
      this.publish();
    }
  }

  /** Narrow the statistics page to picked workspaces and/or sessions. */
  setActivityScope(scope) {
    this.setPref('activityScope', normalizeActivityScope(scope));
  }

  clearActivityScope() {
    this.setActivityScope({ workspaces: [], sessions: [] });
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

  isProtected(id) {
    return this.protected.has(id);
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

  /* ---- rewind to a round -------------------------------------------------- */

  /** A compact copy of a revert plan that is safe to hand to the dialog. */
  rollbackSummary(plan) {
    return {
      cutIndex: plan.cutIndex,
      cutSeq: plan.cutSeq,
      opCount: plan.ops.length,
      revertible: plan.revertible,
      files: plan.files.slice(0, 60),
      skipped: plan.skipped.slice(0, 20),
      warnings: plan.warnings,
      observed: Array.isArray(plan.observed) ? plan.observed.slice(0, 20) : [],
      unknown: plan.unknown.length,
    };
  }

  /**
   * Build the plan first and show it: what would be cut, which files would be
   * written back, and which calls are too opaque to undo. Nothing is forked or
   * written until the dialog is confirmed.
   */
  async previewRollback(sessionId, turnIndex) {
    if (typeof sessionId !== 'string' || sessionId === '' || this.ui.rollback.status === 'running') return null;
    const index = Math.max(1, Math.floor(Number(turnIndex) || 0));
    const request = Symbol('rollback-preview');
    this.rollbackRequest = request;
    this.ui.rollback = { status: 'loading', sessionId, turnIndex: index, revertFiles: false, summary: null };
    this.publish();
    let view = null;
    try {
      view = await this.refreshRounds(sessionId);
      // A tail-only write may depend on a read baseline outside that page.
      // Recover it before deciding whether the dialog can offer file rollback.
      if (view?.changes?.some(change => Number(change.turn) > index && change.kind === 'write' && change.invertible !== true && String(change.reason || '').includes('没有读到过'))) {
        view = await this.ensureRounds(sessionId, { force: true });
      }
    } catch { view = this.treeRounds.get(sessionId) || null; }
    if (view !== null && view.status === 'ready') {
      // The plan needs the host's file list to name what cannot be undone.
      try { await this.hydrateWorkspaceChanges(sessionId, view); } catch { /* fall back to tool changes */ }
    }
    if (this.rollbackRequest !== request) return null;
    if (view === null || view.status !== 'ready') {
      this.ui.rollback = { status: 'error', sessionId, turnIndex: index, revertFiles: false, childId: '', error: '还没有读到这一轮的记录，等会话树展开后再试。', report: null, summary: null };
      this.publish();
      return null;
    }
    const plan = planRevert(view.turns, view.changes || [], index, { unknown: view.unknown || [] });
    if (view.changeTruncated === true || view.truncated === true) plan.warnings.push('改动记录超过缓存上限，较早的文件内容没有全部保留；这次回退可能漏掉更早的改动。');
    this.annotateObservedPlan(view, plan, index);
    if (plan.target === null || plan.cutSeq <= 0) {
      this.ui.rollback = { status: 'error', sessionId, turnIndex: index, revertFiles: false, childId: '', error: '这一轮还没有可用的日志位置，等它结束后再回退。', report: null, summary: null };
      this.publish();
      return null;
    }
    this.rollbackPlan = plan;
    const summary = this.rollbackSummary(plan);
    this.ui.rollback = {
      status: 'confirm', sessionId, turnIndex: index, revertFiles: false,
      childId: '', error: '', report: null, summary,
    };
    this.publish();
    return summary;
  }

  async rollbackToRound(sessionId, turnIndex, options = {}) {
    if (typeof sessionId !== 'string' || sessionId === '' || this.ui.rollback.status === 'running') return null;
    const index = Math.max(1, Math.floor(Number(turnIndex) || 0));
    this.ui.rollback = { ...this.ui.rollback, status: 'running', sessionId, turnIndex: index, revertFiles: options.revertFiles === true, error: '' };
    this.publish();
    let view = null;
    try {
      // File inverses need read/call pairs across page boundaries; validate a
      // complete fresh log once when files will actually be written.
      view = options.revertFiles === true
        ? await this.ensureRounds(sessionId, { force: true })
        : await this.refreshRounds(sessionId);
    } catch { view = null; }
    if (view !== null && view.status === 'ready') {
      // The plan needs the host's file list to name what cannot be undone.
      try { await this.hydrateWorkspaceChanges(sessionId, view); } catch { /* fall back to tool changes */ }
    }
    if (view === null || view.status !== 'ready') {
      this.ui.rollback = { status: 'error', sessionId, turnIndex: index, revertFiles: false, childId: '', error: '还没有读到这一轮的记录，等会话树展开后再试。', report: null, summary: null };
      this.publish();
      return null;
    }
    const plan = planRevert(view.turns, view.changes || [], index, { unknown: view.unknown || [] });
    if (view.changeTruncated === true || view.truncated === true) plan.warnings.push('改动记录超过缓存上限，较早的文件内容没有全部保留；这次回退可能漏掉更早的改动。');
    this.annotateObservedPlan(view, plan, index);
    if (plan.target === null || plan.cutSeq <= 0) {
      this.ui.rollback = { status: 'error', sessionId, turnIndex: index, revertFiles: false, childId: '', error: '这一轮还没有可用的日志位置。', report: null, summary: null };
      this.publish();
      return null;
    }
    const revertFiles = options.revertFiles === true;
    this.rollbackPlan = plan;
    this.ui.rollback = {
      status: 'running', sessionId, turnIndex: index, revertFiles, childId: '', error: '',
      report: null, summary: this.rollbackSummary(plan),
    };
    this.publish();
    try {
      const childId = await this.sessions.fork({ sessionId, atSeq: plan.cutSeq, increaseTitle: true });
      if (typeof childId !== 'string' || childId === '') throw new Error('宿主没有返回分叉会话');
      this.noteBranch(childId, sessionId, plan.cutSeq, index);
      let report = null;
      if (revertFiles) {
        if (plan.ops.length === 0) report = { ok: true, results: [], note: '这一轮之后没有可以自动回退的文件改动。', backupDir: '' };
        else report = await this.requestRevert({ sessionId, ops: plan.ops });
      }
      const failed = report !== null && report.ok !== true;
      this.ui.rollback = {
        status: failed ? 'error' : 'done', sessionId, turnIndex: index, revertFiles, childId,
        error: failed ? (report.error || '文件回退失败') : '', report, summary: this.rollbackSummary(plan),
      };
      this.publish();
      this.openTreeIn(childId);
      return { childId, report };
    } catch (error) {
      this.ui.rollback = {
        status: 'error', sessionId, turnIndex: index, revertFiles, childId: '', error: error instanceof Error ? error.message : String(error),
        report: null, summary: this.rollbackSummary(plan),
      };
      this.publish();
      return null;
    }
  }

  /**
   * The host's workspace summaries see files changed by shells and scripts the
   * inverse planner cannot rewrite. Name them in the confirmation so "同时回退
   * 文件" is never mistaken for a complete restore.
   */
  annotateObservedPlan(view, plan, index) {
    const planned = new Set((Array.isArray(plan.files) ? plan.files : []).map(file => file.path));
    const observed = [];
    for (const turn of Array.isArray(view.turns) ? view.turns : []) {
      if (Number(turn.index) <= index) continue;
      for (const change of Array.isArray(turn.changes) ? turn.changes : []) {
        if (change.kind !== 'observed' || planned.has(change.path)) continue;
        if (!observed.some(item => item.path === change.path)) observed.push({ path: change.path, turn: turn.index });
      }
    }
    plan.observed = observed;
    if (observed.length > 0) {
      plan.warnings.push('另有 ' + observed.length + ' 个文件由命令或脚本改动，能显示差异但不能自动反解；需要你手动处理。');
    }
  }

  clearRollback() {
    this.rollbackRequest = null;
    this.rollbackPlan = null;
    this.ui.rollback = { status: 'idle', sessionId: '', turnIndex: 0, revertFiles: false, childId: '', error: '', report: null, summary: null };
    this.publish();
  }

  /** Ask the host half to apply the inverse edits, newest first. */
  async requestRevert({ sessionId, ops }) {
    if (typeof globalThis.fetch !== 'function') throw new Error('当前环境没有可用的网络接口');
    const row = this.rows.get(sessionId);
    const response = await globalThis.fetch('/api/session-manager.revert', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        sessionId,
        cwd: typeof row?.cwd === 'string' ? row.cwd : '',
        ops: Array.isArray(ops) ? ops : [],
      }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload && typeof payload.error === 'string' ? payload.error : '文件回退失败（HTTP ' + response.status + '）');
    const results = Array.isArray(payload.results) ? payload.results : [];
    const failed = results.find(item => item && item.ok === false) || null;
    return {
      ok: payload.ok !== false && failed === null,
      results,
      backupDir: typeof payload.backupDir === 'string' ? payload.backupDir : '',
      note: typeof payload.note === 'string' ? payload.note : '',
      error: failed !== null && typeof failed.reason === 'string' ? failed.reason : '',
    };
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
    let changed = false;
    let completed = false;
    for (const entry of entries) {
      if (!entry || typeof entry.id !== 'string' || !Array.isArray(entry.turns)) continue;
      for (const turn of entry.turns) {
        const startedAt = Number(turn && turn.startedAt) || 0;
        if (startedAt <= 0) continue;
        const index = Number(turn.index) || 0;
        const key = entry.id + ':' + index + ':' + startedAt;
        const previous = this.activity.turns[key];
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
    for (const day of wanted) byDay.set(day, new Map());
    for (const state of Object.values(this.activity.turns)) {
      if (!isRecord(state)) continue;
      const sessions = byDay.get(state.day);
      if (sessions === undefined) continue;
      const start = Math.max(0, Number(state.startedAt) || 0);
      const length = Math.max(0, Number(state.durationMs) || 0);
      if (start <= 0 || length <= 0) continue;
      const id = String(state.sessionId || '');
      const list = sessions.get(id) || [];
      list.push([start, start + length]);
      sessions.set(id, list);
    }
    for (const [day, sessions] of byDay) {
      const bucket = this.activity.days[day];
      if (!isRecord(bucket)) continue;
      const bounds = activityDayBounds(day);
      const all = [];
      for (const list of sessions.values()) for (const span of list) all.push(span);
      bucket.spans = mergeSpans(all, bounds.start, bounds.end);
      if (!isRecord(bucket.sessions)) continue;
      for (const [id, session] of Object.entries(bucket.sessions)) {
        if (!isRecord(session)) continue;
        const list = sessions.get(id) || [];
        session.spans = list.length === 0 ? [] : mergeSpans(list, bounds.start, bounds.end);
      }
    }
  }

  removeActivityFor(ids) {
    const removed = new Set(Array.isArray(ids) ? ids : []);
    if (removed.size === 0) return;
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
      try {
        const result = await this.remote.session.events({
          address: this.addressFor(id),
          maxMessages: 180,
        }, this.lifetime.signal);
        if (result?.ok) {
          reduceEvents(telemetry, result.value?.records || []);
          this.lastSyncAt = Date.now();
        }
      } catch (error) {
        if (!this.lifetime.signal.aborted) telemetry.error = telemetry.error || (error instanceof Error ? error.message : String(error));
      } finally {
        this.historyLoading.delete(id);
        this.historyLoaded.add(id);
        this.publishSoon();
      }
    })();
    this.historyLoading.set(id, job);
    return job;
  }

  /** Re-read one session's history when the panel came up empty. */
  reloadHistory(id) {
    if (this.disposed) return;
    const key = typeof id === 'string' ? id : '';
    if (key === '') return;
    this.historyLoaded.delete(key);
    this.historyLoading.delete(key);
    this.queueHistory(key);
    this.publishSoon();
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
        this.treeRounds.delete(id);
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
    if (key === 'splitColumns') value = [0, 2, 3].includes(Number(value)) ? Number(value) : 0;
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

  clearForkNotice() {
    this.ui.fork = { status: 'idle', sessionId: '', atSeq: 0, childId: '', error: '' };
    this.publish();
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

  /** Whether this session is showing the tree right now. */
  treePanelOpen(sessionId) {
    const sidebar = this.treeSidebar();
    if (sidebar === undefined) return false;
    const tab = this.treeTab(sessionId);
    if (tab === undefined) return false;
    if (typeof sidebar.isExpanded === 'function' && sidebar.isExpanded() !== true) return false;
    const active = typeof sidebar.active === 'function' ? sidebar.active() : undefined;
    return active === undefined || active.id === tab.id;
  }

  /**
   * Open the tree in a session, or hide it when it is already in front. The tab
   * type is registered by the browser half; a host without the right Sidebar
   * simply reports that nothing happened.
   */
  toggleTreeSidebar(sessionId) {
    const id = typeof sessionId === 'string' && sessionId !== '' ? sessionId : this.treeFocusedSession();
    const sidebar = this.treeSidebar();
    if (sidebar === undefined) {
      // Without the right Sidebar there is no seat for the panel; say so where
      // the radar can be read instead of failing silently.
      this.error = '当前宿主没有右侧栏服务，会话树面板打不开';
      this.setTreeNotice('error', this.error);
      return false;
    }
    if (id === '') {
      this.setTreeNotice('error', '还没有选中的会话，先打开一个会话再开会话树');
      return false;
    }
    try {
      const tab = this.treeTab(id);
      if (tab !== undefined) {
        if (this.treePanelOpen(id)) { sidebar.hide(tab.id); return false; }
        sidebar.focus(tab.id);
        if (typeof sidebar.isExpanded === 'function' && sidebar.isExpanded() !== true) sidebar.toggleExpanded();
        return true;
      }
      sidebar.openTabIn(id, TREE_TAB_KIND);
      return true;
    } catch (error) {
      this.error = '打开会话树失败：' + (error instanceof Error ? error.message : String(error));
      this.publish();
      return false;
    }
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

  /** Remember which session and round a branch was cut from. */
  noteBranch(childId, parentId, atSeq, turnIndex) {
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

  setTreeNotice(kind, text) {
    this.treeNotice = kind === null ? null : { kind, text: String(text || ''), at: Date.now() };
    this.publish();
  }

  clearTreeNotice() {
    if (this.treeNotice === null) return;
    this.treeNotice = null;
    this.publish();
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
    this.treeRounds.set(id, {
      ...existing,
      status: 'loading',
      turns: existing !== undefined && Array.isArray(existing.turns) ? existing.turns : [],
      error: '',
      telemetry: existing !== undefined ? existing.telemetry || null : null,
      at: Date.now(),
    });
    this.publishSoon();
    const job = this.readRounds(id).catch(error => {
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
    }).then(result => {
      this.treeLoading.delete(id);
      this.publishSoon();
      return result;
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
  async readRounds(id) {
    const row = this.rows.get(id);
    if (row === undefined) throw new Error('这个会话不在当前列表里');
    const records = [];
    let beforeSeq;
    while (!this.disposed) {
      const request = { address: this.addressFor(id), maxMessages: ROUND_PAGE_SIZE };
      if (beforeSeq !== undefined) request.beforeSeq = beforeSeq;
      const result = await this.remote.session.events(request, this.lifetime.signal);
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
    const view = {
      status: 'ready',
      turns: attachRoundChanges(buildTurnViews(telemetry, Date.now()), trimmed.changes),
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
      while (cursor < candidates.length && !this.disposed) {
        const turn = candidates[cursor];
        cursor += 1;
        const summary = await this.fetchWorkspaceSummary(id, turn.workspaceSeq);
        if (summary === null) failed.push(turn.index);
        else summaries.set(turn.index, summary);
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, candidates.length) }, worker));
    if (this.disposed || summaries.size === 0) {
      if (failed.length > 0) view.workspaceMiss = [...new Set([...misses, ...failed])];
      return;
    }
    const current = this.treeRounds.get(id);
    if (current !== view) return;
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
      this.treeRounds.delete(id);
      this.treeAccess.delete(id);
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
      if (this.treeRounds.get(id) !== cached) return this.treeLoading.get(id) || this.treeRounds.get(id) || cached;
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
      const next = {
        status: 'ready',
        turns: attachRoundChanges(buildTurnViews(cached.telemetry, Date.now()), merged.changes),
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
      if (options.strict === true) throw error;
      if (this.treeRounds.get(id) !== cached) return this.treeLoading.get(id) || this.treeRounds.get(id) || cached;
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
        this.treeRounds.delete(key);
        this.treeLoading.delete(key);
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
      const entry = deriveEntry(row, telemetry, { now, workspace: this.workspaceFor(row), stallAfterMs: this.stallAfterMs() });
      entry.workspaceId = this.workspaceKeyFor(row);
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
      return entry !== undefined && entry.archived !== true;
    });
    // Everything doing something rides the tab strip automatically, then the
    // reader's own pins in their order. `autoTabIds` marks the unpinned ones so
    // a tab knows whether its close affordance means anything.
    const tabIds = tabOrderIds(entries, this.pinOrder);
    const autoTabIds = tabIds.filter(id => !this.pins.has(id));
    return {
      entries,
      workspaces: workspaceGroups,
      archivedEntries,
      pinnedIds,
      tabIds,
      autoTabIds,
      relays: this.relays.map(relay => ({ ...relay })),
      relayJournal: this.relayJournal.slice(),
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
      ui: { ...this.ui, filters: { ...this.ui.filters }, searchResults: this.ui.searchResults.slice(), bulk: { ...this.ui.bulk } },
      currentId: this.currentMainId() || null,
      prefs: { ...this.prefs },
      fork: { ...this.ui.fork },
      branches: { ...this.branches },
      tree: {
        sessionId: this.ui.tree.sessionId,
        busy: this.treeBusy === true,
        notice: this.treeNotice === null || this.treeNotice === undefined ? null : { ...this.treeNotice },
        rounds: treeRounds,
      },
      detailFull: this.ui.detailFull === true,
      canFork: this.canFork(),
      stallAfterMs: this.stallAfterMs(),
      phase: this.rosterPhase,
      streaming: [...this.watches.values()].some(watch => watch.stream === 'reconnecting') ? 'reconnecting' : [...this.watches.values()].some(watch => watch.stream === 'live') ? 'live' : 'idle',
      error: this.error,
      lastSyncAt: this.lastSyncAt,
      now,
    };
  }
}


    // ---- React surfaces ---------------------------------------------------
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
 * In-page fallbacks for the plugin's own shortcuts.
 *
 * The host registry owns the gestures whenever it accepted every command. When
 * it refused one (an older Web build, a browser that dislikes Alt-only
 * bindings), these listeners keep the same keys alive. They run in the bubble
 * phase and skip anything the host already handled.
 */
function useShortcutFallback(controller) {
  useEffect(function () {
    if (controller.hasShortcut === true) return undefined;
    const onKey = function (event) {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey) return;
      if (event.altKey && event.shiftKey) {
        if (event.code === 'KeyS') {
          event.preventDefault();
          controller.toggleSplit();
        }
        return;
      }
      if (!event.altKey) return;
      const digit = /^Digit([1-6])$/.exec(event.code);
      if (digit !== null) {
        const id = typeof controller.splitIds === 'function' ? controller.splitIds()[Number(digit[1]) - 1] : undefined;
        if (id !== undefined) {
          event.preventDefault();
          controller.focusPane(id);
        }
        return;
      }
      if (event.code === 'BracketRight') {
        event.preventDefault();
        controller.cyclePinned(1);
        return;
      }
      if (event.code === 'BracketLeft') {
        event.preventDefault();
        controller.cyclePinned(-1);
        return;
      }
      if (event.code === 'KeyP') {
        event.preventDefault();
        controller.togglePinnedCurrent();
        return;
      }
      if (event.code === 'KeyR') {
        event.preventDefault();
        controller.toggle();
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

const TURN_STATE_LABEL = { done: '已完成', running: '进行中', open: '已中断', error: '有失败' };

/** Short verb for a per-turn file record, shown on its change pill. */
const FILE_TOOL_LABEL = { write: '写入', edit: '编辑', apply_patch: '补丁', str_replace_editor: '编辑', present: '交付' };

function fileToolLabel(item) {
  if (item.kind === 'presented') return '交付';
  return FILE_TOOL_LABEL[item.tool] || '改动';
}

/** One file the round touched, kept as the smallest unit of "what changed". */
function TurnFilePill(props) {
  const item = props.item;
  const label = item.name || basename(item.path);
  const title = item.path + ' · ' + fileToolLabel(item) + (item.description ? ' · ' + item.description : '');
  const inner = [
    h(Icon, { name: item.kind === 'presented' ? 'deliver' : 'code', size: 11, key: 'icon' }),
    h('span', { className: 'dsr-file-pill__tool', key: 'tool' }, fileToolLabel(item)),
    h('span', { key: 'name' }, label),
  ];
  return props.onPreview
    ? h('button', { type: 'button', className: 'dsr-file-pill is-change', key: item.path, title: title, onClick: function () { props.onPreview(item); } }, inner)
    : h('span', { className: 'dsr-file-pill is-change', key: item.path, title: title }, inner);
}

/** One round as a scannable row: state, one-line digest of what it did, tokens. */
/**
 * A block of text that shows a readable slice and unfolds to the whole thing.
 * Prompts, replies and reasoning are kept verbatim by the ledger, so a long
 * message is only ever one click away from its full body.
 */
function ExpandableText(props) {
  const text = typeof props.text === 'string' ? props.text : '';
  const limit = Number(props.limit) > 0 ? Number(props.limit) : 640;
  const [open, setOpen] = useState(false);
  if (text === '') return null;
  const long = text.length > limit;
  const shown = long && !open ? text.slice(0, limit).replace(/\s+$/, '') + '…' : text;
  return h('div', { className: cx('dsr-prose', open && 'is-open') }, [
    h('p', { className: 'dsr-prose__text', key: 'text' }, shown),
    long ? h('button', {
      type: 'button',
      className: 'dsr-prose__more',
      key: 'more',
      'aria-expanded': open ? 'true' : 'false',
      onClick: function () { setOpen(!open); },
    }, open ? '收起' : '展开全文 · ' + text.length + ' 字') : null,
  ]);
}

/* ---- conversation tree ---------------------------------------------------
   One tree, two seats. The radar's detail panel and the right-Sidebar panel
   draw the same forest from the same snapshot, so a branch reads the same
   wherever the reader meets it: every round shows what was asked and what came
   back, a fork hangs under the round it was cut from, and any session in the
   forest is one click away from being the current one.
   ------------------------------------------------------------------------ */

/** Whether a session node sits on the path from the root down to this one. */
function onTreePath(forest, id) {
  return Array.isArray(forest.path) && forest.path.indexOf(id) >= 0;
}

/** The child branches of one session, keyed by the round they were cut from. */
function treeChildIndex(node, turns, hiddenSubagents) {
  const byTurn = new Map();
  const loose = [];
  const turnIds = new Set(turns.map(turn => Number(turn.index)));
  for (const kid of Array.isArray(node.children) ? node.children : []) {
    // Sub-agent traces live in their own section below the tree, not among the
    // rounds they were spawned from.
    if (kid.kind === 'subagent' && hiddenSubagents && hiddenSubagents.has(kid.id)) continue;
    const index = Number(kid.turnIndex) > 0 ? Number(kid.turnIndex) : roundIndexForSeq(turns, kid.atSeq);
    if (!turnIds.has(index)) { loose.push(kid); continue; }
    const bucket = byTurn.get(index);
    if (bucket === undefined) byTurn.set(index, [kid]);
    else bucket.push(kid);
  }
  return { byTurn, loose };
}

/**
 * Every sub-agent trace in the forest, each with the session that spawned it.
 * Nested ones are listed too: their own children are hidden from the main tree,
 * so the flat list is the only place they can appear.
 */
function treeSubagentTraces(root) {
  const out = [];
  const walk = function (node) {
    for (const kid of Array.isArray(node.children) ? node.children : []) {
      if (kid.kind === 'subagent') out.push({ node: kid, parent: node });
      walk(kid);
    }
  };
  if (root) walk(root);
  return out;
}

/** Every session the radar knows about, live and archived. */
function sessionPool(state) {
  const live = Array.isArray(state.entries) ? state.entries : [];
  const archived = Array.isArray(state.archivedEntries) ? state.archivedEntries : [];
  return live.concat(archived);
}

/**
 * One session's rounds. The full read the tree asked for wins once it lands,
 * otherwise the live tail the telemetry already carries stands in — so a round
 * is on screen the moment the session is, in both seats.
 */
function roundsOf(state, id) {
  const reads = state.tree !== undefined && state.tree !== null && state.tree.rounds !== undefined && state.tree.rounds !== null
    ? state.tree.rounds
    : {};
  const read = reads[id] !== undefined && reads[id] !== null ? reads[id] : null;
  const readTurns = read !== null && Array.isArray(read.turns) ? read.turns : [];
  if (read !== null && read.status === 'ready') {
    return { turns: readTurns, status: read.refreshError ? 'error' : 'ready', error: read.error || '', truncated: read.truncated === true };
  }
  const live = sessionPool(state).find(function (entry) { return entry.id === id; }) || null;
  const liveTurns = live !== null && Array.isArray(live.turns) ? live.turns : [];
  if (read !== null) {
    return {
      turns: readTurns.length > 0 ? readTurns : liveTurns,
      status: read.status === undefined ? 'idle' : read.status,
      error: read.error || '',
      truncated: read.truncated === true,
    };
  }
  return { turns: liveTurns, status: 'idle', error: '', truncated: false };
}

/** One titled block inside a round's unfolded body. */
function roundBlock(title, body, key) {
  return h('div', { className: 'dsr-cv__block', key: key }, [
    h('span', { className: 'dsr-cv__blocktitle', key: 'title' }, title),
    body,
  ]);
}

/** One round of one session: its words, its work, and the branch action off it. */
function TreeRoundRow(props) {
  const turn = props.turn;
  const node = props.node;
  const controller = props.controller;
  const state = props.state;
  const fileCount = Math.max(Number(turn.diff?.files) || 0, new Set((turn.changes || []).map(item => item.path).filter(Boolean)).size);
  const changes = Array.isArray(turn.changes) ? turn.changes : [];
  const diff = turn.diff && typeof turn.diff === 'object' ? turn.diff : { added: 0, removed: 0, files: changes.length };
  const kids = Array.isArray(props.children) ? props.children : [];
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const forkState = state !== undefined && state !== null ? state.fork : null;
  const fork = forkState !== undefined && forkState !== null && forkState.sessionId === node.id && Number(forkState.turn) === Number(turn.index)
    ? forkState
    : null;
  const seq = Number(turn.lastSeq) || 0;
  const canFork = (state === undefined || state === null || state.canFork !== false) && typeof controller.forkFromTurn === 'function';
  const forking = busy || (fork !== null && fork.status === 'running');
  const label = '第 ' + turn.index + ' 轮';
  const runFork = function () {
    if (forking || seq <= 0) return;
    setBusy(true);
    Promise.resolve(controller.forkFromTurn(node.id, seq, turn.index)).finally(function () { setBusy(false); });
  };
  const canRollback = seq > 0 && typeof controller.previewRollback === 'function';
  const runRollback = function () {
    if (!canRollback) return;
    Promise.resolve(controller.previewRollback(node.id, turn.index));
  };
  const head = h('div', { className: 'dsr-cv__roundrow', key: 'row' }, [
    h('span', { className: cx('dsr-cv__dot', 'is-' + turn.state), key: 'dot', 'aria-hidden': 'true' }),
    h('button', {
      type: 'button', className: 'dsr-cv__roundmain', key: 'main',
      'aria-expanded': open ? 'true' : 'false',
      title: label + ' · ' + (TURN_STATE_LABEL[turn.state] || turn.state) + ' · ' + formatDuration(turn.durationMs) + (open ? ' · 收起' : ' · 展开改动'),
      onClick: function () { setOpen(!open); },
    }, [
      h('span', { className: 'dsr-cv__idx', key: 'idx' }, label),
      h('span', { className: cx('dsr-cv__state', 'is-' + turn.state), key: 'state' }, TURN_STATE_LABEL[turn.state] || turn.state),
      h(Icon, { name: open ? 'chevron-down' : 'chevron-right', size: 11, key: 'expand' }),
    ]),
    h('div', { className: 'dsr-cv__roundacts', key: 'acts' }, [
      h('button', {
        type: 'button',
        className: 'dsr-cv__forkbtn dsr-cv__rewindbtn',
        key: 'rewind',
        disabled: !canRollback,
        title: canRollback
          ? '回到' + label + '：从这一轮末尾切出一条新分支，并可以选择是否同时把文件改回这一轮结束时的状态'
          : '这一轮还没有记到日志位置，等它结束后才能回退',
        'aria-label': '回退到' + label,
        onClick: runRollback,
      }, h(Icon, { name: 'undo', size: 11, key: 'i' })),
      h('button', {
        type: 'button',
        className: cx('dsr-cv__forkbtn', forking && 'is-busy'),
        key: 'fork',
        disabled: !canFork || seq <= 0 || forking,
        title: seq > 0
          ? '从' + label + '分叉：新分支继承到这里为止的对话，可以接着换一条路往下走'
          : '这一轮还没有记到日志位置，等宿主补上事件后才能分叉',
        'aria-label': '从' + label + '分叉一条新分支',
        onClick: runFork,
      }, h(Icon, { name: 'branch', size: 11, key: 'i' })),
    ]),
  ]);
  const detail = open ? h('div', { className: 'dsr-cv__rounddetail', key: 'detail' }, [
    changes.length > 0 ? roundBlock('这一轮的改动 · ' + changes.length + ' 处 · +' + (Number(diff.added) || 0) + ' / −' + (Number(diff.removed) || 0), h(WsDiffFiles, { key: 'diff', changes: changes, sessionId: node.id, controller: controller }), 'diff') : null,
  ]) : null;
  const notice = fork === null || fork.status === 'idle' ? null : h('div', {
    className: cx('dsr-cv__forknote', fork.status === 'done' && 'is-done', fork.status === 'error' && 'is-error'),
    key: 'note', role: 'status',
  }, [
    h(Icon, { name: fork.status === 'error' ? 'warning' : fork.status === 'done' ? 'check' : 'branch', size: 11, key: 'i' }),
    h('span', { key: 't' }, fork.status === 'running'
      ? '正在从这一轮分叉…'
      : fork.status === 'done'
        ? '新分支已挂到这一轮下面'
        : (fork.error || '分叉失败')),
    fork.status === 'done' && fork.childId && typeof controller.openTreeIn === 'function'
      ? h('button', {
        type: 'button', className: 'dsr-cv__link', key: 'open',
        onClick: function () { controller.openTreeIn(fork.childId); },
      }, '进去看看')
      : null,
  ]);
  const branchCount = kids.length;
  return h('div', {
    className: 'dsr-cv__round',
    key: 'round-' + node.id + '-' + turn.index,
    'data-state': turn.state,
    role: 'listitem',
  }, [
    head,
    h('div', { className: 'dsr-cv__request', key: 'request' }, turn.prompt
      ? h(ExpandableText, { text: turn.prompt, limit: 180 })
      : h('span', { className: 'dsr-cv__hint' }, '未记录用户要求')),
    h('div', { className: 'dsr-cv__execution', key: 'execution' }, [
      h('span', { key: 'model', title: '本轮使用的模型' }, Object.keys(turn.models || {}).filter(name => name !== '未标注模型').join(' / ') || turn.model || '模型未记录'),
      h('span', { key: 'effort', title: '本轮日志记录的思考强度' }, '思考：' + (Array.isArray(turn.reasoningEfforts) && turn.reasoningEfforts.length > 0 ? turn.reasoningEfforts.map(value => ({ default: '模型默认', none: '无', minimal: '最低', low: '低', medium: '中', high: '高', xhigh: '极高', max: '最高', enabled: '开启', disabled: '关闭', auto: '自动' }[value] || value)).join(' / ') : '未记录')),
    ]),
    h('div', { className: 'dsr-cv__metrics', key: 'metrics' }, [
      h('span', { key: 'tokens', title: '本轮 token 消耗' }, formatTokens(Number(turn.tokens) || 0) + ' tok'),
      h('span', { key: 'duration', title: '本轮耗时' }, formatDuration(turn.durationMs)),
      h('span', { key: 'files', title: '本轮修改的不同文件数' }, fileCount + ' 个文件'),
      h('button', {
        type: 'button', className: 'dsr-cv__jump', key: 'jump',
        'aria-label': '跳转到第 ' + turn.index + ' 轮对话',
        disabled: typeof controller.jumpToRound !== 'function',
        onClick: () => controller.jumpToRound(node.id, turn.index, turn.firstSeq),
      }, [h(Icon, { name: 'arrow-right', size: 11, key: 'icon' }), '跳转']),
    ]),
    changes.length > 0 ? h('button', {
      type: 'button', className: 'dsr-cv__changesbutton', key: 'diffstrip', 'aria-expanded': open,
      onClick: function () { setOpen(value => !value); },
    }, [
      h(Icon, { name: open ? 'chevron-down' : 'chevron-right', size: 11, key: 'icon' }),
      h('span', { key: 'label' }, (open ? '收起文件改动' : '查看文件改动') + ' · ' + fileCount + ' 个文件'),
      h('span', { className: 'dsr-diff__plus', key: 'plus' }, '+' + (Number(diff.added) || 0)),
      h('span', { className: 'dsr-diff__minus', key: 'minus' }, '−' + (Number(diff.removed) || 0)),
    ]) : null,
    detail,
    notice,
    branchCount > 0
      ? h('span', { className: 'dsr-cv__branchcount', key: 'count', title: '这一轮下面有 ' + branchCount + ' 条分支' }, [
        h(Icon, { name: 'branch', size: 9, key: 'i' }),
        h('span', { key: 't' }, branchCount + ' 条分支 · 从第 ' + turn.index + ' 轮分出'),
      ])
      : null,
    branchCount > 0 ? h('div', { className: 'dsr-cv__kids', key: 'kids', role: 'list', 'aria-label': '第 ' + turn.index + ' 轮的分支' }, kids.map(props.renderKid)) : null,
  ]);
}

/** One session in the forest: its rounds, the branches cut from them, its actions. */
function TreeSessionNode(props) {
  const node = props.node;
  const controller = props.controller;
  const state = props.state;
  const entry = node.entry || {};
  const view = roundsOf(state, node.id);
  const turns = view.turns;
  const savedView = controller.treeViews?.get(node.id);
  const [openState, setOpenState] = useState(savedView?.open ?? null);
  const visible = 40;
  const [revealed, setRevealed] = useState(savedView?.revealed || []);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const open = openState === null ? props.defaultOpen === true : openState;
  const running = entry.running === true;
  useEffect(function () {
    if (!open || typeof controller.refreshRounds !== 'function') return undefined;
    controller.refreshRounds(node.id);
    if (!running) return undefined;
    const timer = setInterval(function () {
      if (typeof document !== 'undefined' && document.hidden === true) return;
      controller.refreshRounds(node.id);
    }, 6000);
    return function () { clearInterval(timer); };
  }, [open, running, node.id, controller]);
  useEffect(function () { setConfirming(false); }, [node.id]);
  useEffect(function () {
    if (node.current || props.defaultOpen) setOpenState(true);
  }, [node.current, props.defaultOpen]);
  useEffect(function () {
    if (!controller.treeViews) return;
    controller.treeViews.set(node.id, { open: open, revealed: revealed });
    if (controller.treeViews.size > 100) controller.treeViews.delete(controller.treeViews.keys().next().value);
  }, [open, revealed, node.id, controller]);
  const toggle = function () { setOpenState(!open); };
  const index = useMemo(function () { return treeChildIndex(node, turns, props.hiddenSubagents); }, [node, turns, props.hiddenSubagents]);
  const title = node.title || entry.title || node.id;
  const roundCount = turns.length > 0 ? turns.length : Number(entry.turn) || 0;
  const meta = [
    props.originLabel ? '来自 ' + props.originLabel : '',
    entry.running === true ? '运行中' : (entry.statusLabel || ''),
    roundCount > 0 ? roundCount + ' 轮' : '',
  ].filter(Boolean).join(' · ');
  // Only the confirmation needs the subtree's weight, and only once it opens.
  const size = confirming
    ? branchSubtreeSize(node, function (id) {
      const value = roundsOf(state, id);
      return value.turns.length > 0 ? value.turns : null;
    })
    : null;
  const jump = function () { if (!node.current && typeof props.onJump === 'function') props.onJump(node.id); };
  const confirmDelete = function () {
    if (busy) return;
    setBusy(true);
    Promise.resolve(controller.deleteBranch(node.id)).finally(function () { setBusy(false); setConfirming(false); });
  };
  const renderKid = function (kid) {
    return h(TreeSessionNode, {
      key: 'kid-' + kid.id,
      node: kid,
      depth: props.depth + 1,
      controller: controller,
      state: state,
      forest: props.forest,
      onJump: props.onJump,
      hiddenSubagents: props.hiddenSubagents,
      defaultOpen: onTreePath(props.forest, kid.id),
    });
  };
  return h('div', {
    className: cx('dsr-cv__node', node.current && 'is-current', node.kind === 'subagent' && 'is-subagent'),
    key: 'node-' + node.id,
    'data-depth': String(props.depth),
    role: 'listitem',
  }, [
    h('div', { className: 'dsr-cv__noderow', key: 'row' }, [
      h('button', {
        type: 'button', key: 'chev', className: cx('dsr-cv__chev', open && 'is-open'),
        'aria-expanded': open ? 'true' : 'false',
        title: open ? '收起这个会话的轮次' : '展开这个会话的轮次',
        'aria-label': (open ? '收起' : '展开') + title + '的轮次',
        onClick: toggle,
      }, h(Icon, { name: open ? 'chevron-down' : 'chevron-right', size: 11 })),
      h('button', {
        type: 'button', key: 'title', className: 'dsr-cv__nodetitle',
        title: (node.current ? '当前会话 · ' : '跳到这一支 · ') + title,
        onClick: jump,
      }, [
        h('span', { className: 'dsr-cv__mark', key: 'mark', 'data-kind': node.kind }, wsMark(entry, node.id)),
        node.kind === 'root' ? null : h('span', {
          className: cx('dsr-cv__kind', 'is-' + node.kind), key: 'kind',
          title: node.kind === 'subagent' ? '子代理会话' : '从某一轮分叉出来的分支',
        }, h(Icon, { name: node.kind === 'subagent' ? 'agent' : 'branch', size: 10 })),
        h('span', { className: 'dsr-cv__name', key: 'name' }, title),
        node.current ? h('span', { className: 'dsr-cv__current', key: 'cur' }, '当前') : null,
      ]),

      node.kind === 'root' || typeof controller.deleteBranch !== 'function' ? null : h('button', {
        type: 'button', key: 'del', className: 'dsr-cv__nodeact',
        title: '删除这一支：连同它下面所有分支一起永久删除',
        'aria-label': '删除分支 ' + title,
        onClick: function () { setConfirming(!confirming); },
      }, h(Icon, { name: 'trash', size: 11 })),
    ]),
    meta !== '' ? h('p', { className: 'dsr-cv__nodemeta', key: 'meta' }, [node.current ? '当前会话 · ' : node.kind === 'root' ? '根会话 · ' : node.kind === 'subagent' ? '子代理 · ' : '分支 · ', meta]) : null,
    confirming ? h('div', { className: 'dsr-cv__confirm', key: 'confirm', role: 'group', 'aria-label': '删除分支确认' }, [
      h('p', { className: 'dsr-cv__confirmtext', key: 'text' },
        '删除「' + title + '」这一支？含 ' + size.sessions + ' 个会话 · 已加载 ' + size.rounds + ' 轮，日志会被永久删除，不能恢复。'),
      h('div', { className: 'dsr-cv__confirmrow', key: 'row' }, [
        h('button', { type: 'button', className: 'dsr-button dsr-button--danger', key: 'ok', disabled: busy, onClick: confirmDelete }, busy ? '正在删除…' : '确认删除'),
        h('button', { type: 'button', className: 'dsr-button', key: 'no', onClick: function () { setConfirming(false); } }, '取消'),
      ]),
    ]) : null,
    open ? h('div', { className: 'dsr-cv__rounds', key: 'rounds', role: 'list', 'aria-label': title + '的轮次' }, (function () {
      if (view.status === 'loading' && turns.length === 0) {
        return [h('p', { className: 'dsr-cv__hint', key: 'loading' }, '正在读取轮次…')];
      }
      if (view.status === 'error' && turns.length === 0) {
        return [h('div', { className: 'dsr-cv__hint is-error', key: 'error' }, [
          h('span', { key: 'text' }, view.error || '读取轮次失败'),
          h('button', { type: 'button', className: 'dsr-cv__link', key: 'retry', onClick: function () { controller.ensureRounds(node.id, { force: true }); } }, '重新读取'),
        ])];
      }
      if (turns.length === 0) {
        return [h('p', { className: 'dsr-cv__hint', key: 'empty' }, '这个会话还没有记录到轮次。')];
      }
      const rows = [];
      let gapStart = -1;
      const start = Math.max(0, turns.length - visible);
      const revealedIds = new Set(revealed);
      const flushGap = function (end) {
        if (gapStart < 0) return;
        const count = end - gapStart;
        const from = gapStart;
        rows.push(h('button', {
          type: 'button', className: 'dsr-cv__earlier', key: 'gap-' + turns[from].index,
          onClick: function () {
            const page = turns.slice(Math.max(from, end - 40), end).map(turn => turn.index);
            setRevealed(previous => [...new Set(previous.concat(page))]);
          },
        }, '显示更早 ' + Math.min(40, count) + ' 轮 · 第 ' + turns[from].index + '–' + turns[end - 1].index + ' 轮'));
        gapStart = -1;
      };
      turns.forEach(function (turn, position) {
        // Branch anchors remain reachable even outside the mounted recent window.
        if (position < start && !revealedIds.has(turn.index) && !index.byTurn.has(Number(turn.index))) {
          if (gapStart < 0) gapStart = position;
          return;
        }
        flushGap(position);
        rows.push(h(TreeRoundRow, {
          key: 'turn-' + turn.index,
          turn: turn,
          node: node,
          state: state,
          controller: controller,
          children: index.byTurn.get(Number(turn.index)) || [],
          renderKid: renderKid,
        }));
      });
      flushGap(turns.length);
      if (view.status === 'loading' || view.status === 'error') rows.unshift(h('p', { className: 'dsr-cv__hint', role: 'status', key: 'refresh-status' }, [
        view.status === 'loading' ? '正在更新，已加载内容仍可查看…' : '更新失败，当前为已加载内容。',
        view.status === 'error' ? h('button', { type: 'button', className: 'dsr-cv__link', key: 'retry', onClick: () => controller.ensureRounds(node.id, { force: true }) }, '重试') : null,
      ]));
      if (index.loose.length > 0) {
        rows.push(h('div', { className: 'dsr-cv__loose', key: 'loose' }, [
          h('span', { className: 'dsr-cv__loosehead', key: 'head' }, '没有记到具体轮次的分支'),
          index.loose.map(renderKid),
        ]));
      }
      if (view.truncated === true) {
        rows.push(h('p', { className: 'dsr-cv__hint', key: 'truncated' }, '轮次太多，这里只保留最近的 ' + MAX_TURNS + ' 轮。'));
      }
      return rows;
    })()) : null,
  ]);
}

/**
 * The forest itself. Both seats mount this, so what a round says and how a
 * branch hangs never depends on where it is read.
 */
function SessionTree(props) {
  const controller = props.controller;
  const state = props.state;
  const forest = props.forest;
  const sessionId = typeof props.sessionId === 'string' ? props.sessionId : '';
  const card = props.variant === 'card';
  const prefs = state.prefs || {};
  const [tracesOpen, setTracesOpen] = useState(false);
  const traces = useMemo(function () {
    return forest ? treeSubagentTraces(forest.root) : [];
  }, [forest]);
  const pathIds = useMemo(function () {
    return new Set(forest && Array.isArray(forest.path) ? forest.path : []);
  }, [forest]);
  // A sub-agent on the current branch stays inline: reading its own trace means
  // its place in the lineage has to stay visible. Every other trace moves to the
  // section below, whether or not that section is expanded.
  const hiddenSubagents = useMemo(function () {
    return new Set(traces.map(function (item) { return item.node.id; }).filter(function (id) { return !pathIds.has(id); }));
  }, [traces, pathIds]);
  const showTraces = prefs.treeSubagents !== false;
  const listed = traces.filter(function (item) { return !pathIds.has(item.node.id); });

  if (forest === null || forest === undefined || forest.root === null) {
    return h('div', { className: cx('dsr-cv__body', card && 'is-card'), key: 'body' }, [
      h('div', { className: 'dsr-cv__empty', key: 'empty' }, [
        h('p', { className: 'dsr-cv__hint', key: 'text' }, '还没读到这个会话的轮次，等它在列表里出现后再打开这里。'),
        typeof controller.ensureRounds === 'function' ? h('button', {
          type: 'button', className: 'dsr-button', key: 'reload',
          onClick: function () { controller.ensureRounds(sessionId, { force: true }); },
        }, '重新读取') : null,
      ]),
    ]);
  }
  const traceSection = traces.length === 0 ? null : h('section', {
    className: cx('dsr-cv__traces', tracesOpen && 'is-open'),
    key: 'traces',
    'data-dsr-subagents': String(traces.length),
  }, [
    h('header', { className: 'dsr-cv__traceshead', key: 'head' }, [
      h('button', {
        type: 'button', className: 'dsr-cv__tracestoggle', key: 'toggle',
        'aria-expanded': tracesOpen ? 'true' : 'false',
        title: tracesOpen ? '收起子代理的工作轨迹' : '展开子代理的工作轨迹',
        onClick: function () { setTracesOpen(!tracesOpen); },
      }, [
        h(Icon, { name: tracesOpen ? 'chevron-down' : 'chevron-right', size: 11, key: 'i' }),
        h('span', { key: 't' }, '子代理工作轨迹'),
        h('span', { className: 'dsr-cv__tracecount', key: 'c' }, String(traces.length)),
      ]),
      h('label', {
        className: 'dsr-cv__traceshow', key: 'show',
        title: '勾选：在会话树里列出子代理的轮次与改动；取消勾选则完全不显示',
      }, [
        h('input', {
          type: 'checkbox', checked: showTraces, key: 'input',
          onChange: function (event) {
            if (typeof controller.setPref === 'function') controller.setPref('treeSubagents', event.target.checked === true);
          },
        }),
        h('span', { key: 't' }, '显示'),
      ]),
    ]),
    !showTraces
      ? h('p', { className: 'dsr-cv__hint', key: 'off' }, '子代理轨迹已隐藏；勾选「显示」可以重新列出。')
      : tracesOpen
        ? h('div', { className: 'dsr-cv__tracebody', key: 'body', role: 'list', 'aria-label': '子代理工作轨迹' },
          listed.length === 0
            ? [h('p', { className: 'dsr-cv__hint', key: 'none' }, '这一支的子代理都在当前路径上，已经在上面的树里。')]
            : listed.map(function (item) {
              const parentTitle = item.parent.title || item.parent.id || '上一级会话';
              return h(TreeSessionNode, {
                key: 'trace-' + item.node.id,
                node: item.node,
                depth: 0,
                controller: controller,
                state: state,
                forest: forest,
                onJump: props.onJump,
                hiddenSubagents: hiddenSubagents,
                originLabel: parentTitle + (item.node.turnIndex > 0 ? ' 第 ' + item.node.turnIndex + ' 轮派发' : ''),
                defaultOpen: false,
              });
            }))
        : null,
  ]);
  return h('div', {
    className: cx('dsr-cv__body', card && 'is-card'),
    key: 'body',
    role: 'list',
    'aria-label': '会话树',
  }, [
    h(TreeSessionNode, {
      key: 'root-' + forest.root.id,
      node: forest.root,
      depth: 0,
      controller: controller,
      state: state,
      forest: forest,
      onJump: props.onJump,
      hiddenSubagents: hiddenSubagents,
      defaultOpen: true,
    }),
    traceSection,
    h('p', { className: 'dsr-cv__legend', key: 'legend' }, card
      ? '「分叉」从这一轮切出新分支，点会话名就切到那一支。'
      : '「分叉」从这一轮切出新分支，点会话名跳到那一支。'),
  ]);
}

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
    rounds.turns.length + ' 轮',
    forest.total > 1 ? forest.forks + ' 个分叉' : '',
    forest.subagents > 0 ? forest.subagents + ' 个子代理' : '',
  ].filter(Boolean).join(' · ');
  return h('section', { className: 'dsr-detail__section dsr-cv-section', key: 'tree' }, [
    h('div', { className: 'dsr-detail__section-head', key: 'head' }, [
      h('h3', { className: 'dsr-detail__section-title', key: 'title' }, [
        h(Icon, { name: 'branch', size: 12, key: 'i' }),
        h('span', { key: 't' }, '对话树'),
      ]),
      h('button', {
        type: 'button', className: 'dsr-cv__tool', key: 'reload',
        title: '重新读取这一会话的轮次',
        onClick: function () { if (typeof controller.ensureRounds === 'function') controller.ensureRounds(entry.id, { force: true }); },
      }, '重新读取'),
      h('span', { className: 'dsr-detail__section-meta', key: 'meta' }, meta),
    ]),
    h(SessionTree, {
      key: 'tree',
      controller: controller,
      state: state,
      forest: forest,
      sessionId: entry.id,
      onJump: onJump,
      variant: 'card',
    }),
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
  const wall = activityWall(state.activity || {}, props.now, 53, windowRange, scopeIds);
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
  const controller = props.controller;
  const state = props.state;
  const now = props.now;
  const relays = Array.isArray(state.relays) ? state.relays : [];
  const journal = Array.isArray(state.relayJournal) ? state.relayJournal : [];
  const titleOf = function (id) {
    const entry = wsEntry(state, id);
    return entry === null ? (id || '未知会话') : wsTitle(entry, id);
  };
  return h('div', { className: 'dsr-mrelay' }, [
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
        h('button', { type: 'button', className: cx('dsr-tab', view === 'relay' && 'is-active'), key: 'relay', onClick: function () { setView('relay'); } }, [h(Icon, { name: 'relay', size: 13, key: 'i' }), '接力', (state.relays || []).length > 0 ? h('span', { className: 'dsr-tab__count' }, String(state.relays.length)) : null]),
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
        view === 'relay' ? h(ManagerRelayView, { key: 'relay', state: state, controller: controller, now: now }) : null,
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

/** The tree panel: the shared forest with the panel's own chrome around it. */
function TreePanel(props) {
  const controller = props.controller;
  const sessionId = typeof props.sessionId === 'string' ? props.sessionId : '';
  const state = useRadar(controller);
  const forest = useMemo(function () {
    return branchForest(sessionPool(state), state.branches || {}, sessionId);
  }, [state.entries, state.archivedEntries, state.branches, sessionId]);
  const paths = Array.isArray(forest.path) ? forest.path : [];
  const notice = state.tree ? state.tree.notice : null;
  const rounds = state.tree && state.tree.rounds ? state.tree.rounds : {};
  const totalRounds = branchSubtreeIds(forest.root).reduce(function (sum, id) {
    const value = rounds[id];
    return sum + (value !== null && value !== undefined && Array.isArray(value.turns) ? value.turns.length : 0);
  }, 0);
  const head = h('header', { className: 'dsr-cv__head', key: 'head' }, [
    h('div', { className: 'dsr-cv__headcopy', key: 'copy' }, [
      h('h2', { className: 'dsr-cv__title', key: 'title' }, [
        h(Icon, { name: 'branch', size: 13, key: 'i' }),
        h('span', { key: 't' }, '会话树'),
      ]),
      h('p', { className: 'dsr-cv__sub', key: 'sub' }, [
        forest.total > 1 ? forest.total + ' 个会话' : '1 个会话',
        totalRounds > 0 ? '已加载 ' + totalRounds + ' 轮' : '还没有轮次',
      ].join(' · ')),
    ]),
    h('div', { className: 'dsr-cv__actions', key: 'actions' }, [
      h(IconButton, {
        key: 'reload', name: 'refresh', label: '重新读取轮次',
        onClick: function () { controller.ensureRounds(sessionId, { force: true }); },
      }),
    ]),
  ]);
  const pool = sessionPool(state);
  const statChips = [
    { key: 'forks', label: '分叉', value: forest.forks },
    { key: 'subagents', label: '子代理', value: forest.subagents },
  ].filter(item => item.value > 0);
  const statrow = h('div', { className: 'dsr-cv__statrow', key: 'stats' }, statChips.map(function (item) {
    return h('span', { className: 'dsr-cv__statchip', key: item.key }, [
      h('strong', { key: 'v' }, String(item.value)),
      h('span', { key: 'l' }, item.label),
    ]);
  }));
  const crumbs = paths.length > 1
    ? h('nav', { className: 'dsr-cv__path', key: 'path', 'aria-label': '分支路径' }, paths.map(function (id, position) {
      const node = pool.find(function (entry) { return entry.id === id; }) || null;
      const label = node !== null ? (node.title || id) : id;
      const last = position === paths.length - 1;
      return h(Fragment, { key: 'crumb-' + id }, [
        position > 0 ? h('span', { className: 'dsr-cv__crumbsep', key: 'sep', 'aria-hidden': 'true' }, '›') : null,
        h('button', {
          type: 'button',
          className: cx('dsr-cv__crumb', last && 'is-current'),
          key: 'crumb',
          title: last ? '当前会话' : '跳回这一支：' + label,
          'aria-current': last ? 'true' : undefined,
          onClick: function () { if (!last) controller.openTreeIn(id); },
        }, label),
      ]);
    }))
    : null;
  const noticeRow = notice === null || notice === undefined ? null : h('div', {
    className: cx('dsr-cv__notice', notice.kind === 'error' && 'is-error', notice.kind === 'done' && 'is-done', notice.kind === 'busy' && 'is-busy'),
    key: 'notice', role: 'status',
  }, [
    h(Icon, { name: notice.kind === 'error' ? 'warning' : notice.kind === 'done' ? 'check' : 'refresh', size: 12, key: 'i' }),
    h('span', { className: 'dsr-cv__noticetext', key: 'text' }, notice.text),
    h('button', {
      type: 'button', className: 'dsr-cv__link', key: 'close',
      title: '收起这条提示', 'aria-label': '收起提示',
      onClick: function () { controller.clearTreeNotice(); },
    }, '知道了'),
  ]);
  const panelRef = useRef(null);
  const scrollPositions = useRef(controller.treeScroll || (controller.treeScroll = new Map()));
  React.useLayoutEffect(function () {
    const panel = panelRef.current;
    if (!panel) return;
    panel.scrollTop = scrollPositions.current.get(sessionId) || 0;
    return function () { scrollPositions.current.set(sessionId, panel.scrollTop); };
  }, [sessionId]);
  return h('section', { className: 'dsr-cv', ref: panelRef }, [
    h('div', { className: 'dsr-cv__chrome', key: 'chrome' }, [head, statChips.length > 0 ? statrow : null, crumbs, noticeRow]),
    h(SessionTree, {
      key: 'tree',
      controller: controller,
      state: state,
      forest: forest,
      sessionId: sessionId,
      onJump: function (id) { controller.openTreeIn(id); },
      variant: 'panel',
    }),
  ]);
}

  /**
 * Guide glyph for the sidebar's own "what can I open here" page. The floating
 * tree button is gone on purpose: the tree is reachable from the right Sidebar
 * tab, the split pane's own branch icon and the radar's detail panel.
 */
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
  let updated = false;
  for (const style of existing) {
    if (!style) continue;
    updated = true;
    if (!style.hasAttribute('data-plugin')) style.setAttribute('data-plugin', id);
    if (!style.hasAttribute('data-plugin-css')) style.setAttribute('data-plugin-css', id);
    if (style.textContent !== RADAR_CSS + WORKSPACE_CSS) style.textContent = RADAR_CSS + WORKSPACE_CSS;
  }
  if (updated) return;
  const style = document.createElement('style');
  style.dataset.plugin = id;
  style.dataset.pluginCss = id;
  style.textContent = RADAR_CSS + WORKSPACE_CSS;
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
  // The split board gets its own seat, which is what makes the host hand this
  // entry a SessionProvider: each column binds a retained session to the host's
  // reusable `conversation.content` factory through it, so every column keeps
  // its own composer, approvals and attachments.
  register('main', {
    name: 'main',
    key: 'session-manager.split',
  }, function (props) {
    // Keep the live seat object stable: a new one on every render would defeat
    // the pane memo and re-render the conversations on each telemetry publish.
    const live = useMemo(function () {
      return {
        renderFactory: props.renderFactorySlot,
        renderSlot: props.renderSlot,
        SessionProvider: props.SessionProvider,
      };
    }, [props.renderFactorySlot, props.renderSlot, props.SessionProvider]);
    return h(SplitWorkspace, { controller: controller, live: live });
  });
  register('shell.overlay', { name: 'shell.overlay', id: 'session-manager.dock' }, Dock, function () { return { controller: controller }; });
  // The browser chrome: a fixed tab strip, the right dock, its collapsed
  // handle, and the rewind dialog. They are separate occupants so the tab bar
  // can exist even when the dock is closed.
  register('shell.overlay', { name: 'shell.overlay', id: 'session-manager.sessiondock' }, SessionDock, function () { return { controller: controller }; });
  register('shell.overlay', { name: 'shell.overlay', id: 'session-manager.dockfab' }, PinCurrentButton, function () { return { controller: controller }; });
  register('shell.overlay', { name: 'shell.overlay', id: 'session-manager.tabs' }, WorkspaceTabs, function () { return { controller: controller }; });
  register('shell.overlay', { name: 'shell.overlay', id: 'session-manager.rollback' }, RollbackDialog, function () { return { controller: controller }; });
  // Ctrl+F: one floating search field over every session that is not archived.
  // Always mounted so the shortcut has somewhere to land; it renders nothing at
  // rest.
  register('shell.overlay', { name: 'shell.overlay', id: 'session-manager.palette' }, SessionPalette, function () { return { controller: controller }; });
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
      return {
        id: spec.id,
        label: function () { return spec.label; },
        aliases: spec.aliases,
        defaults: altDefaults(spec.code, spec.desktopModifiers || ['alt'], withWeb ? spec.webModifiers : null),
        regions: spec.regions || ['page', 'editable'],
        modals: [],
        resolve: spec.resolve,
      };
    };
    register(function (withWeb) {
      return asCommand({
        id: 'sessionRadar.toggle', code: 'KeyR', webModifiers: ['primary', 'alt', 'shift'],
        label: '切换会话雷达', aliases: ['open session radar', 'toggle session radar'],
        regions: ['page', 'editable', 'terminal'],
        resolve: function () { return { status: 'handled', run: function () { controller.toggle(); } }; },
      }, withWeb);
    }, 'radar');

    for (const spec of [
      {
        id: 'sessionRadar.pinnedNext', code: 'BracketRight', webModifiers: ['primary', 'alt'],
        label: '切换到下一个固定会话', aliases: ['next pinned session'],
        resolve: function () { return { status: 'handled', run: function () { return controller.cyclePinned(1); } }; },
      },
      {
        id: 'sessionRadar.pinnedPrev', code: 'BracketLeft', webModifiers: ['primary', 'alt'],
        label: '切换到上一个固定会话', aliases: ['previous pinned session'],
        resolve: function () { return { status: 'handled', run: function () { return controller.cyclePinned(-1); } }; },
      },
      {
        id: 'sessionRadar.pinCurrent', code: 'KeyP', webModifiers: ['primary', 'alt'],
        label: '固定或取消固定当前会话', aliases: ['pin current session', 'unpin current session'],
        resolve: function () { return { status: 'handled', run: function () { return controller.togglePinnedCurrent(); } }; },
      },
      {
        // Ctrl+F, the find gesture the reader already knows. The Web build's
        // host refuses a bare primary binding, so the registered web default
        // keeps Alt as well; the palette also listens for plain Ctrl+F itself,
        // which is what the desktop app and the browser tab both deliver.
        id: 'sessionRadar.palette', code: 'KeyF', desktopModifiers: ['primary'], webModifiers: ['primary', 'alt'],
        label: '搜索并跳转到会话（Ctrl+F）', aliases: ['quick open session', 'search sessions', 'jump to session'],
        regions: ['page', 'editable'],
        resolve: function () { return { status: 'handled', run: function () { return controller.openPalette(); } }; },
      },
    ]) {
      register(function (withWeb) { return asCommand(spec, withWeb); }, spec.id);
    }
    // Alt+1…6 jumps straight to the Nth split pane. The number is the pane's own
    // position on the board, so the gesture matches what the board shows.
    for (let slot = 1; slot <= 6; slot += 1) {
      const index = slot - 1;
      register(function (withWeb) {
        return asCommand({
          id: 'sessionRadar.pane' + slot, code: 'Digit' + slot, webModifiers: ['primary', 'alt'],
          label: '聚焦第 ' + slot + ' 个分屏窗格', aliases: ['focus split pane ' + slot],
          resolve: function () {
            const id = controller.splitIds()[index];
            if (id === undefined) return { status: 'ignored' };
            return { status: 'handled', run: function () { controller.focusPane(id); } };
          },
        }, withWeb);
      }, 'pane ' + slot);
    }
    register(function (withWeb) {
      return asCommand({
        id: 'sessionRadar.split', code: 'KeyS',
        desktopModifiers: ['alt', 'shift'], webModifiers: ['primary', 'alt', 'shift'],
        label: '打开或收起分屏监控', aliases: ['toggle split monitor', 'split sessions'],
        regions: ['page', 'editable', 'terminal'],
        resolve: function () { return { status: 'handled', run: function () { controller.toggleSplit(); } }; },
      }, withWeb);
    }, 'split');
    // Only claim host coverage when every command really registered: the in-page fallback
    // in Dock must stay armed while any of them is missing.
    controller.hasShortcut = allRegistered;
  } else {
    controller.hasShortcut = false;
  }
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
        && document.querySelector('.dsr-tabbar__picker, .dsr-mrelay, .dsr-rollback__panel') !== null) return;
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
          return [waiting > 0 ? waiting + ' 个等你处理' : '', working > 0 ? working + ' 个在跑' : '', relays.length > 0 ? relays.length + ' 条接力' : ''].filter(Boolean).join(' · ')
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
      { value: 'relay', label: '接力', icon: 'relay', count: relays.length },
      { value: 'archive', label: '归档', icon: 'archive', count: archived.length },
    ].map(function (item) {
      return h('button', {
        type: 'button', key: item.value, role: 'tab', 'aria-selected': tab === item.value,
        className: cx('dsr-ws-dock__tab', tab === item.value && 'is-active'),
        onClick: function () { setTab(item.value); },
      }, [h(Icon, { key: 'i', name: item.icon, size: 12 }), h('span', { key: 'l' }, item.label), h('span', { className: 'dsr-ws-dock__tabcount', key: 'c' }, String(item.count))]);
    })),
    h('div', { className: 'dsr-ws-dock__body', key: 'body' }, (function () {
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
        return [
          h('div', { className: 'dsr-ws-sectionhead', key: 'head' }, [
            h('span', { className: 'dsr-ws-sectionhead__title', key: 't' }, '分屏'),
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
              }, split.open ? '进入分屏面板' : '打开分屏监控'),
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
                    onClick: function () { controller.focusPane(id); controller.showSplit(); },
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
            h('button', {
              type: 'button', className: 'dsr-ws-link', key: 'new',
              onClick: function () { controller.openRelayEditor({ sourceId: state.currentId || '' }); },
            }, '新建接力'),
          ]),
          relays.length === 0
            ? h(WsEmpty, {
              key: 'empty', icon: 'relay', title: '还没有接力',
              text: '一个会话跑完，可以自动把下一棒交给它自己，也可以交给另一个会话，并指定模型与思考强度。',
              label: '新建一条', onAction: function () { controller.openRelayEditor({ sourceId: state.currentId || '' }); },
            })
            : relays.map(function (relay) {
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
    })()),
    h('footer', { className: 'dsr-ws-dock__foot', key: 'foot' }, [
      h('span', { className: 'dsr-ws-dock__foottext', key: 't' }, 'Esc 收起 · 30 分钟检查一次归档'),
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
 * The real conversation, not a telemetry copy: the host's reusable
 * `conversation.content` factory is rendered behind an explicit SessionProvider,
 * so every pane has the composer, tool cards, approvals and message stream of a
 * normal session. The factory owns the conversation's own child slots, so a pane
 * never has to (and must not) redeclare them.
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
  // The conversation factory owns its own child slots and its own composer; the
  // pane supplies nothing but the session it is bound to.
  return h(props.SessionProvider, { session: sessionState.reference }, h('div', { className: 'dsr-split-pane__slot' }, [
    props.renderFactory('conversation.content', { variant: 'split', phase: 'active', hero: false }, { key: 'content' }),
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
  const live = props.live;
  const canLive = live && typeof live.renderFactory === 'function' && typeof live.SessionProvider === 'function';
  const fallbackFeed = h('div', { className: 'dsr-split-pane__feed', key: 'feed' }, turns.length === 0
    ? h('div', { className: 'dsr-split-pane__empty', key: 'empty' }, [
      h(Icon, { name: 'turn', size: 15, key: 'i' }),
      h('p', { key: 't' }, entry.running === true ? '这一轮还没有记录到完整轮次，先看上面的实时动作。' : '还没有读到这个会话的轮次。'),
      h('button', { type: 'button', className: 'dsr-ws-link', key: 'b', onClick: function (event) { event.stopPropagation(); controller.ensureRounds(id, { force: true }); } }, '重新读取'),
    ])
    : turns.slice(-4).reverse().map(function (turn) { return h(WsTurnPreview, { key: 'turn-' + turn.index, turn: turn }); }));
  // A pane is the session area and nothing else: the host draws its own header,
  // status bar and composer, so the board adds no frame of its own. The only
  // chrome left is the focus hairline and the status rule, both drawn with a
  // pseudo element so the conversation keeps every pixel of the pane.
  return h('article', {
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
    onMouseDown: function () { if (!focused) controller.focusPane(id); },
    onKeyDown: function (event) {
      if (event.key === 'Escape' && focused && event.target === event.currentTarget) { event.preventDefault(); controller.hideSplit(); }
    },
  }, canLive
    ? h(WsLiveBoundary, { key: 'live-boundary' }, h(WsLiveConversation, {
      controller: controller,
      id: id,
      renderFactory: live.renderFactory,
      SessionProvider: live.SessionProvider,
    }))
    : fallbackFeed);
}, function (a, b) {
  return a.id === b.id && a.entry === b.entry && a.turns === b.turns
    && a.focused === b.focused && a.live === b.live
    && a.column === b.column && a.row === b.row && a.spanC === b.spanC && a.spanR === b.spanR
    && a.base === b.base && a.stallMs === b.stallMs;
});

/** How many columns of a readable width fit the board's track area right now. */
function useBoardFit(columns) {
  const [width, setWidth] = useState(0);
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
      setWidth(Math.round(entries[0].contentRect.width));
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
  const count = Math.max(1, Math.floor((width - (columns - 1) * SPLIT_DIVIDER_SIZE) / SPLIT_MIN_COL));
  return { ref: ref, columns: width > 0 ? count : columns };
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

  // ---- custom layout -------------------------------------------------------
  // The grid is described by track ratios rather than pixels, so a resize, a
  // reload or another pane count keeps the proportions the reader dragged. The
  // in-flight drag lives in local state: the store is written once, on release,
  // so a pointermove never re-publishes the whole radar.
  // Per-pane size: {id: {c, r}} lets one session claim two columns or two rows.
  const spans = split.spans !== null && typeof split.spans === 'object' ? split.spans : {};
  const layout = splitPaneLayout(visible.map(function (pane) { return pane.id; }), boardColumns, spans);
  const slotOf = function (id) {
    return layout.panes.find(function (pane) { return pane.id === id; }) || { row: 0, col: 0, spanC: 1, spanR: 1 };
  };
  const rows = layout.rows;
  // A divider that a spanning pane covers cannot be dragged: it is hidden so the
  // big pane stays whole, and the 等宽 button still resets everything.
  const coveredCols = new Set();
  const coveredRows = new Set();
  for (const pane of layout.panes) {
    for (let c = pane.col; c < pane.col + pane.spanC - 1; c += 1) coveredCols.add(c);
    for (let rr = pane.row; rr < pane.row + pane.spanR - 1; rr += 1) coveredRows.add(rr);
  }
  const [dragLayout, setDragLayout] = useState(null);
  const dividerDrag = useRef(null);
  const colRatios = dragLayout !== null && dragLayout.axis === 'cols'
    ? dragLayout.ratios
    : normalizeSplitRatios(split.colRatios, boardColumns);
  const rowRatios = dragLayout !== null && dragLayout.axis === 'rows'
    ? dragLayout.ratios
    : normalizeSplitRatios(split.rowRatios, rows);
  const customised = !splitRatiosAreEven(colRatios, boardColumns) || !splitRatiosAreEven(rowRatios, rows);
  const trackTemplate = function (ratios, minimum) {
    return ratios.map(function (share) { return 'minmax(' + minimum + ', ' + share.toFixed(4) + 'fr)'; }).join(' ' + SPLIT_DIVIDER_SIZE + 'px ');
  };
  const startDivider = function (axis, index) {
    return function (event) {
      if (event.button !== undefined && event.button !== 0) return;
      const grid = event.currentTarget.closest('.dsr-split__grid');
      if (grid === null) return;
      const rect = grid.getBoundingClientRect();
      const ratios = axis === 'cols' ? colRatios : rowRatios;
      const size = axis === 'cols' ? rect.width : rect.height;
      const usable = Math.max(1, size - (ratios.length - 1) * SPLIT_DIVIDER_SIZE);
      dividerDrag.current = { axis: axis, index: index, base: ratios, latest: ratios, moved: false, usable: usable, start: axis === 'cols' ? event.clientX : event.clientY };
      try { event.currentTarget.setPointerCapture(event.pointerId); } catch (error) { /* best-effort */ }
      event.preventDefault();
    };
  };
  const moveDivider = function (event) {
    const drag = dividerDrag.current;
    if (drag === null) return;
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
    if (drag === null) return;
    dividerDrag.current = null;
    try { event.currentTarget.releasePointerCapture(event.pointerId); } catch (error) { /* best-effort */ }
    setDragLayout(null);
    // The last frame lives on the drag record: a state update may not have
    // flushed yet when the pointer goes up within one frame.
    if (!drag.moved) return;
    if (typeof controller.setSplitRatios === 'function') controller.setSplitRatios(drag.axis, drag.latest);
  };
  const dividerProps = function (axis, index) {
    return {
      key: 'divider-' + axis + '-' + index,
      className: cx('dsr-split__divider', axis === 'rows' && 'is-h'),
      role: 'separator',
      tabIndex: 0,
      'aria-orientation': axis === 'cols' ? 'vertical' : 'horizontal',
      title: axis === 'cols' ? '拖动调整列宽，双击恢复等宽' : '拖动调整行高，双击恢复等高',
      style: axis === 'cols'
        ? { gridColumn: String(index * 2 + 2), gridRow: '1 / -1' }
        : { gridColumn: '1 / -1', gridRow: String(index * 2 + 2) },
      onPointerDown: startDivider(axis, index),
      onPointerMove: moveDivider,
      onPointerUp: endDivider,
      onPointerCancel: endDivider,
      onDoubleClick: function () { if (typeof controller.resetSplitLayout === 'function') controller.resetSplitLayout(); },
      onKeyDown: function (event) {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight' && event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
        event.preventDefault();
        const positive = event.key === 'ArrowRight' || event.key === 'ArrowDown';
        const current = axis === 'cols' ? colRatios : rowRatios;
        const next = resizeSplitRatios(current, current.length, index, (positive ? 1 : -1) * 0.04);
        if (typeof controller.setSplitRatios === 'function') controller.setSplitRatios(axis, next);
      },
    };
  };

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
      style: { '--dsr-track-cols': trackTemplate(colRatios, '0px'), '--dsr-track-rows': trackTemplate(rowRatios, '300px') },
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
        base: pane.id === state.currentId,
        stallMs: state.ringStallMs,
        controller: controller,
        live: props.live,
      });
    }), (function () {
      // One divider between each pair of tracks, in both directions. Solo mode
      // has a single track, so there is nothing to drag.
      const dividers = [];
      for (let index = 0; index < colRatios.length - 1; index += 1) {
        if (!coveredCols.has(index)) dividers.push(h('div', dividerProps('cols', index)));
      }
      for (let index = 0; index < rowRatios.length - 1; index += 1) {
        if (!coveredRows.has(index)) dividers.push(h('div', dividerProps('rows', index)));
      }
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
  const rows = useMemo(function () { return paletteMatches(entries, query); }, [entries, query]);
  const workspaces = useMemo(function () { return paletteWorkspaces(entries); }, [entries]);
  const parts = paletteQueryOf(query);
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
          h('h2', { className: 'dsr-rollback__title', key: 't' }, status === 'done' ? '已经切到新的分支' : status === 'confirm' ? '回退到第 ' + rollback.turnIndex + ' 轮' : status === 'running' ? '正在回退…' : status === 'loading' ? '正在准备回退…' : '回退没有完成'),
          h('p', { className: 'dsr-rollback__sub', key: 's', title: title }, status === 'confirm' ? '会话：' + title + ' · 原会话不会被改写，会从这一轮末尾切出一条新分支。' : status === 'done' ? '原会话保持原样，新的分支已经打开。' : status === 'running' ? '正在校验记录并创建新分支。' : status === 'loading' ? '正在准备这一轮的回退计划，可以随时取消。' : '看看下面的原因，再决定怎么处理。'),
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
      status === 'loading' ? h('div', { className: 'dsr-rollback__running', key: 'loading', role: 'status' }, [
        h('span', { className: 'dsr-rollback__spinner', key: 'spinner' }),
        h('p', { key: 't' }, '正在读取轮次与文件改动…'),
        h('button', { type: 'button', className: 'dsr-ws-ghost', key: 'cancel', onClick: () => controller.clearRollback() }, '取消'),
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


    exports.apply = apply;
    exports.inject = inject;
    if (globalThis.__DSR_TEST__ === true) exports.__components = { Dock, RadarPage, DetailPanel, SessionRow, PrefsMenu, EmptyRadar, UsageView, ActivityView, PageSearchView, SearchResultsPanel, SessionCard, WorkspaceBoard, HistorySessionCard, BulkBar, SessionTreeSection, SessionTree, TreeSessionNode, TreeRoundRow, TreePanel, PrefsSidebar, WorkspaceTabs, SessionDock, PinCurrentButton, SplitWorkspace, SplitPane, SplitEntryButton, SessionPalette, RelayDialog, WsRelayRow, WsPinRow, WsGroupHead, WsEmpty, RollbackDialog, SplitSettings, ArchiveSettings, WsRoundDiff, WsDiffFiles, RadarController };
    if (globalThis.__DSR_TEST__ === true) exports.__treeHelpers = { treeChildIndex, treeSubagentTraces, splitPaneLayout };
    if (globalThis.__DSR_TEST__ === true) exports.__paletteHelpers = { paletteMatches, paletteScore, paletteQueryOf, paletteWorkspaces, fuzzyHit };
    return module.exports;
  },
});
