/**
 * Pure telemetry and presentation helpers for dsh-session-manager.
 *
 * The module deliberately has no imports and no React: the browser entry is
 * produced by concatenating it into a single DSH client bundle, while the unit
 * tests import this file directly. Everything here is deterministic and
 * side-effect free except for the tiny JSON-storage helpers at the bottom.
 */

/** Tool names that mutate files and therefore produce a deliverable record. */
export const MUTATING_TOOLS = new Set([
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
export const STATUS_LABELS = {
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
export const STALL_AFTER_MS = 5 * 60 * 1000;
/** Bounds for the user-chosen safety window, in minutes. */
export const STALL_MINUTES_MIN = 1;
export const STALL_MINUTES_MAX = 120;
export const STALL_MINUTES_DEFAULT = STALL_AFTER_MS / 60000;

/** Clamp a user-supplied safety window (milliseconds) into the supported range. */
export function normalizeStallMs(value) {
  const ms = Number(value);
  const fallback = STALL_AFTER_MS;
  if (!Number.isFinite(ms) || ms <= 0) return fallback;
  return Math.min(STALL_MINUTES_MAX * 60000, Math.max(STALL_MINUTES_MIN * 60000, Math.round(ms)));
}

/** Clamp the settings value (minutes) into the supported range. */
export function normalizeStallMinutes(value) {
  const minutes = Number(value);
  if (!Number.isFinite(minutes) || minutes <= 0) return STALL_MINUTES_DEFAULT;
  return Math.min(STALL_MINUTES_MAX, Math.max(STALL_MINUTES_MIN, Math.round(minutes * 10) / 10));
}

/** Status filter vocabulary shared by the filter bar and the core predicate. */
export const STATUS_FILTERS = [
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
export function isStalledEntry(entry, now = Date.now(), stallAfterMs = STALL_AFTER_MS) {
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
export function toolCategory(name) {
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
export function toolLabel(name) {
  return TOOL_LABELS[name] || String(name || '工具');
}

/** Whether a value is a plain record. */
export function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Parse JSON without throwing. */
export function safeParseJson(value) {
  if (typeof value !== 'string' || value.trim() === '') return undefined;
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
}

/** Collapse whitespace and cap a string for a single-line UI slot. */
export function truncate(value, max = 120) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (text.length <= max) return text;
  return text.slice(0, Math.max(0, max - 1)).trimEnd() + '…';
}

/** Basename accepting both Windows and POSIX separators. */
export function basename(value) {
  const trimmed = String(value ?? '').replace(/[\\/]+$/, '');
  const at = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
  return at === -1 ? trimmed : trimmed.slice(at + 1);
}

/** Lowercase file extension without the dot, or an empty string. */
export function fileExtension(name) {
  const base = basename(name);
  const at = base.lastIndexOf('.');
  return at <= 0 ? '' : base.slice(at + 1).toLowerCase();
}

/** Compact token count: 923, 12.4k, 3.08M, 1.2B. */
export function formatTokens(value) {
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
export function formatRate(value) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) return '—';
  return formatTokens(number) + '/min';
}

/** Exact token count with grouping separators. */
export function formatTokensExact(value) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) return '0';
  return Math.round(number).toLocaleString('zh-CN');
}

/** Short elapsed duration. */
export function formatDuration(ms) {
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
export function formatRelative(timestamp, now = Date.now()) {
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
export function tokenTotal(tokens) {
  if (!isRecord(tokens)) return 0;
  return (
    (Number(tokens.uncachedInputTokens) || 0) +
    (Number(tokens.cacheReadTokens) || 0) +
    (Number(tokens.cacheWriteTokens) || 0) +
    (Number(tokens.outputTokens) || 0)
  );
}

/** Prompt-side token count from one provider usage sample. */
export function promptTokens(usage) {
  if (!isRecord(usage)) return 0;
  return (
    (Number(usage.inputTokens ?? usage.uncachedInputTokens) || 0) +
    (Number(usage.cacheReadTokens) || 0) +
    (Number(usage.cacheWriteTokens) || 0)
  );
}

/** Context utilization as a 0..1 ratio, or null when not measurable. */
export function contextRatio(pressure) {
  if (!isRecord(pressure)) return null;
  const used = Number(pressure.pressureTokens ?? pressure.projectedTokens);
  const capacity = Number(pressure.contextWindow);
  if (!Number.isFinite(used) || used <= 0 || !Number.isFinite(capacity) || capacity <= 0) return null;
  return Math.min(1, used / capacity);
}

/** Normalize the todo projection/event payload. */
export function normalizeTodos(value) {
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
export function todoProgress(todos) {
  if (!Array.isArray(todos) || todos.length === 0) return null;
  const done = todos.filter(item => item.status === 'completed').length;
  return { done, total: todos.length, percent: Math.round((done / todos.length) * 100) };
}

/** Create the mutable per-session telemetry accumulator. */
export function createTelemetry(row) {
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
export function applyProjectionValues(telemetry, values) {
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
export function applyState(telemetry, state) {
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
export const MAX_TURNS = 200;

/** How much of a round's own words are kept, so a whole round reads back verbatim. */
export const MAX_TURN_PROMPT = 4000;
export const MAX_TURN_TEXT = 6000;
export const MAX_TURN_REASONING = 2500;
/** The reply preview is also what a relay handoff forwards, so it is not one line. */
const LAST_TEXT_MAX = 6000;

/** Tool calls kept per turn: enough to read one whole round of work. */
export const MAX_TURN_CHAIN = 40;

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

// Full tree logs are append-only, unlike the rolling radar. An announcement
// can refer to any earlier turn; index each one once, preserving the first
// match even for repeated turn numbers. Eviction releases the index too.
const historyTurnIndexes = new WeakMap();
function workspaceTurn(telemetry, index) {
  const turns = telemetry.turns;
  if (telemetry.fullHistory !== true) return turns.find(turn => Number(turn.index) === index);
  let lookup = historyTurnIndexes.get(turns);
  if (!lookup) {
    lookup = { count: 0, byIndex: new Map() };
    historyTurnIndexes.set(turns, lookup);
  }
  while (lookup.count < turns.length) {
    const turn = turns[lookup.count++];
    const key = Number(turn.index);
    if (!lookup.byIndex.has(key)) lookup.byIndex.set(key, turn);
  }
  return lookup.byIndex.get(index);
}

/** Turn an event belongs to; the tail read can start mid-turn, so create one. */
function ensureTurn(telemetry, at) {
  return currentTurn(telemetry) || openTurn(telemetry, telemetry.turn || 1, at);
}

/** Build the human description of one tool call. */
export function describeToolCall(name, argumentsText) {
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
export function upsertDeliverable(telemetry, item) {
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
export function reduceEvent(telemetry, input) {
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
      const changedTurn = workspaceTurn(telemetry, changedTurnIndex);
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
export function syncPendingSince(telemetry, time) {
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
export function reduceEvents(telemetry, records) {
  if (!Array.isArray(records)) return 0;
  let changed = 0;
  for (const record of records) if (reduceEvent(telemetry, record)) changed += 1;
  return changed;
}

/** Current status, combining roster, passive state, and telemetry. */
export function deriveStatus(telemetry, row) {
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
export function phaseLabel(telemetry) {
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
export function activeTool(telemetry) {
  const calls = Object.values(telemetry.pendingCalls || {});
  if (calls.length === 0) return null;
  return calls.sort((a, b) => b.startedAt - a.startedAt)[0];
}

/**
 * Presentation rows for the session flow: one per turn, oldest first.
 * Every row carries the tool chain and the files that turn delivered.
 */
export function buildTurnViews(telemetry, now = Date.now()) {
  const turns = Array.isArray(telemetry.turns) ? telemetry.turns : [];
  const deliverables = Array.isArray(telemetry.deliverables) ? telemetry.deliverables : [];
  // A snapshot build walks every session, and most of them changed nothing
  // since the last one. The view array is rebuilt only when the log or the
  // deliverable set moved; a live round still gets a fresh duration each time.
  // The roster can stop or resume an open turn before its next wire event.
  const stamp = [telemetry.lastSeq, turns.length, deliverables.length, telemetry.running === true].join(':');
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
export function deriveEntry(row, telemetry, options = {}) {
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
export function sortEntries(entries, mode = 'live') {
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
export function localDayKey(value) {
  const date = new Date(Number(value) || Date.now());
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return date.getFullYear() + '-' + month + '-' + day;
}

/** Local two-digit hour key (00–23) for intraday activity buckets. */
export function localHourKey(value) {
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
export function mergeSpans(list, start = 0, end = Infinity) {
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
export function spanTotalMs(spans) {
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
    entry = { tokens: 0, durationMs: 0, sessions: new Map(), models: {}, modelTokens: {}, spans: [] };
    map.set(index, entry);
  }
  return entry;
}

function activitySessionDeltaFor(entry, id) {
  let session = entry.sessions.get(id);
  if (session === undefined) {
    session = { title: '', tokens: 0, durationMs: 0, models: {}, modelTokens: {}, spans: [] };
    entry.sessions.set(id, session);
  }
  return session;
}

/**
 * Turns are credited to the bucket their start fell in, which is wrong for a
 * turn that ran across midnight or past the edge of the picked window: the
 * whole spend shows up on one side. Here each turn's tokens, model tokens and
 * running time are spread over the buckets its wall-clock span covers, and the
 * part that happened outside the window is dropped, so the page reports "what
 * was spent inside the range" rather than "what the session spent in total".
 *
 * The window can be narrower than the bucket grid (a custom range that starts
 * mid-week and is grouped by week), so the overlap is clipped to both. Only a
 * turn whose start day was actually folded into these buckets is taken back
 * from its origin bucket; one that started before the window was never
 * credited there in the first place.
 *
 * Returns true when at least one turn needed correction.
 */
function spreadTurnTokens(buckets, turns, scope = null, windowStart = null, windowEnd = null) {
  if (buckets.length === 0 || !isRecord(turns)) return false;
  const firstStart = buckets[0].start;
  const lastEnd = buckets[buckets.length - 1].end;
  const lower = windowStart !== null && Number.isFinite(Number(windowStart)) ? Math.max(firstStart, Number(windowStart)) : firstStart;
  const upper = windowEnd !== null && Number.isFinite(Number(windowEnd)) ? Math.min(lastEnd, Number(windowEnd)) : lastEnd;
  if (!(upper > lower)) return false;
  const delta = new Map();
  let touched = false;
  for (const state of Object.values(turns)) {
    if (!isRecord(state)) continue;
    const id = String(state.sessionId || '');
    if (id === '') continue;
    if (scope instanceof Set && !scope.has(id)) continue;
    const total = Math.max(0, Number(state.tokens) || 0);
    const modelTokens = isRecord(state.modelTokens) ? state.modelTokens : {};
    const start = Math.max(0, Number(state.startedAt) || 0);
    if (start <= 0) continue;
    const length = Math.max(0, Number(state.durationMs) || 0);
    // Without a duration there is no time axis to spread along; the ledger's
    // start-bucket credit (if any) already is the whole answer.
    if (length <= 0) continue;
    const end = start + length;
    if (end <= lower || start >= upper) continue;
    const startIndex = bucketIndexAt(buckets, start);
    // A turn that starts and ends inside one bucket, inside the window, is
    // already fully credited where it belongs.
    const originCredited = start >= lower && start < upper;
    if (originCredited && startIndex >= 0 && end <= buckets[startIndex].end && end <= upper) continue;
    touched = true;
    const title = String(state.title || id);
    // Add the in-window portion to every bucket the turn covers.
    for (let index = Math.max(0, startIndex); index < buckets.length && buckets[index].start < end; index += 1) {
      const bucket = buckets[index];
      const from = Math.max(start, bucket.start, lower);
      const to = Math.min(end, bucket.end, upper);
      if (to <= from) continue;
      const share = Math.min(1, (to - from) / length);
      const entry = activityDeltaFor(delta, index);
      const session = activitySessionDeltaFor(entry, id);
      session.title = session.title || title;
      entry.tokens += total * share;
      session.tokens += total * share;
      entry.durationMs += length * share;
      session.durationMs += length * share;
      entry.spans.push([from, to]);
      session.spans.push([from, to]);
      for (const [name, value] of Object.entries(modelTokens)) {
        const amount = Math.max(0, Number(value) || 0) * share;
        if (amount <= 0) continue;
        entry.modelTokens[name] = (entry.modelTokens[name] || 0) + amount;
        session.modelTokens[name] = (session.modelTokens[name] || 0) + amount;
      }
    }
    // Take back what the start bucket was credited with, but only when the
    // turn's start day was inside this window and therefore folded in.
    if (!originCredited || startIndex < 0) continue;
    const origin = activityDeltaFor(delta, startIndex);
    origin.tokens -= total;
    origin.durationMs -= length;
    const originSession = activitySessionDeltaFor(origin, id);
    originSession.title = originSession.title || title;
    originSession.tokens -= total;
    originSession.durationMs -= length;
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
    bucket.durationMs = Math.max(0, Math.round(bucket.durationMs + entry.durationMs));
    if (entry.spans.length > 0) bucket.spans = mergeSpans(bucket.spans.concat(entry.spans), bucket.start, bucket.end);
    for (const [id, session] of entry.sessions) {
      const item = bucket.sessions[id] || (bucket.sessions[id] = { ...emptySessionEntry(), title: session.title || id });
      if (!item.title) item.title = session.title || id;
      item.tokens = Math.max(0, Math.round(item.tokens + session.tokens));
      item.durationMs = Math.max(0, Math.round((Number(item.durationMs) || 0) + session.durationMs));
      if (session.spans.length > 0) item.spans = mergeSpans(item.spans.concat(session.spans), bucket.start, bucket.end);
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
export function activityBuckets(days, mode = 'day', now = Date.now(), options = {}) {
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
export const ACTIVITY_GRAINS = ['hour', 'day', 'week', 'month'];

/** Bucket ceiling for one custom window; coarser grains keep the page fast. */
const MAX_RANGE_BUCKETS = 240;

/**
 * Inclusive local-day bounds for a custom window given two YYYY-MM-DD keys.
 * Missing or unusable keys fall back to today and reversed keys are swapped,
 * so the UI can hand over whatever the date inputs currently hold.
 */
export function activityRangeBounds(from, to, now = Date.now()) {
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
export function activityRangeGrain(grain, start, end) {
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
export function activityRange(days, options = {}, now = Date.now()) {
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
  if (turns !== null) spreadTurnTokens(buckets, turns, scope, bounds.start, bounds.end);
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
 * them while keeping the long-range rhythm readable. With the turn ledger at
 * hand, a run that crosses midnight is credited to both days by the time it
 * actually covered, matching the range totals above the wall.
 */
export function activityWall(days, now = Date.now(), weeks = 53, range = null, scope = null, turns = null) {
  const source = isRecord(days) ? days : {};
  const count = Math.max(4, Math.min(60, Math.floor(Number(weeks) || 53)));
  const bounds = isRecord(range) && Number(range.start) > 0 && Number(range.end) > Number(range.start)
    ? { start: Number(range.start), end: Number(range.end) }
    : null;
  const today = startOfLocalDay(now);
  const first = addLocalDays(startOfLocalWeek(now), -(count - 1) * 7);
  const rawWeeks = [];
  const byKey = new Map();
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
      const cell = { key, time, tokens, durationMs, busyMs, future, outside, level: 0 };
      cells.push(cell);
      byKey.set(key, cell);
    }
    rawWeeks.push(cells);
  }
  if (isRecord(turns)) {
    for (const state of Object.values(turns)) {
      if (!isRecord(state)) continue;
      const id = String(state.sessionId || '');
      if (id === '' || (scope instanceof Set && !scope.has(id))) continue;
      const total = Math.max(0, Number(state.tokens) || 0);
      const start = Math.max(0, Number(state.startedAt) || 0);
      const length = Math.max(0, Number(state.durationMs) || 0);
      if (start <= 0 || length <= 0) continue;
      const end = start + length;
      // The ledger credited the whole run to its start day; take that back
      // and hand every overlapped day only its own share.
      const origin = byKey.get(localDayKey(start));
      if (origin !== undefined) {
        origin.tokens -= total;
        origin.durationMs -= length;
      }
      let cursor = startOfLocalDay(start);
      for (let guard = 0; guard < 400 && cursor < end; guard += 1) {
        const next = addLocalDays(cursor, 1);
        const from = Math.max(start, cursor);
        const to = Math.min(end, next);
        if (to > from) {
          const share = (to - from) / length;
          const cell = byKey.get(localDayKey(cursor));
          if (cell !== undefined) {
            cell.tokens += total * share;
            cell.durationMs += length * share;
          }
        }
        cursor = next;
      }
    }
  }
  let maxTokens = 0;
  let activeDays = 0;
  let totalTokens = 0;
  for (const cells of rawWeeks) {
    for (const cell of cells) {
      cell.tokens = Math.max(0, Math.round(cell.tokens));
      cell.durationMs = Math.max(0, Math.round(cell.durationMs));
      if (cell.future) continue;
      if (!cell.outside && (cell.tokens > 0 || cell.durationMs > 0)) activeDays += 1;
      // Inside a chosen window only that window decides the colour scale.
      totalTokens += cell.outside ? 0 : cell.tokens;
      maxTokens = Math.max(maxTokens, cell.outside ? 0 : cell.tokens);
    }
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
export const TIME_FILTERS = [
  { value: 'all', label: '全部时间' },
  { value: 'today', label: '今天' },
  { value: '7d', label: '近 7 天' },
  { value: '30d', label: '近 30 天' },
];

/** Local timestamp floor for a time filter, or 0 when unbounded. */
export function timeFilterFloor(range, now = Date.now()) {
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
export function matchesStatus(entry, status, now = Date.now(), stallAfterMs = STALL_AFTER_MS) {
  if (!status || status === 'all') return true;
  if (status === 'live') return entry.status === 'running' || entry.status === 'tool';
  if (status === 'waiting') return entry.status === 'approval' || entry.status === 'question';
  if (status === 'stalled') return isStalledEntry(entry, now, stallAfterMs);
  if (status === 'finished') return entry.status === 'done' || entry.status === 'migration';
  if (status === 'idle') return entry.status === 'idle';
  return true;
}

/** Case-insensitive local filter across visible fields, narrowed by time, workspace, model and status. */
export function filterEntries(entries, query, filters) {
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
export function filterOptions(entries, now = Date.now(), options = {}) {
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
export function computeCounts(entries) {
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
export function toolBreakdown(turns, limit = 6) {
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
export function turnDigest(turn) {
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
 * One session's place in the branch forest, nested.
 *
 * The link a branch was cut from is not in DSH's own session summary: an
 * ordinary fork records no source session, only an inherited event prefix. The
 * records this plugin keeps when it cuts a branch carry that link, subagents
 * keep DSH's parentage, and older rows may still carry a lineage projection, so
 * every one of those is consulted before a row is treated as its own root.
 */
export function branchForest(entries, branches, currentId) {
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
export function branchSubtreeIds(node, out = []) {
  if (!isRecord(node) || typeof node.id !== 'string') return out;
  out.push(node.id);
  for (const kid of Array.isArray(node.children) ? node.children : []) branchSubtreeIds(kid, out);
  return out;
}

/** The node with this id anywhere in the forest, or null. */
export function branchFindNode(node, id) {
  if (!isRecord(node)) return null;
  if (node.id === id) return node;
  for (const kid of Array.isArray(node.children) ? node.children : []) {
    const found = branchFindNode(kid, id);
    if (found !== null) return found;
  }
  return null;
}

/** How much a subtree holds, in the words the delete confirmation uses. */
export function branchSubtreeSize(node, roundsOf) {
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

/* ---- pi-style append-only conversation tree -----------------------------
   DSH persists each session as an append-only event log and forks by copying
   a prefix into a child session. Pi's session tree works the same way, but
   exposes entries in one unified tree: shared prefix once, branches as sibling
   children of the entry they were cut from, and a leaf pointer per session.
   These pure helpers derive that view from raw events + fork records; the
   private git snapshots are deliberately a separate tree from this one.
   ------------------------------------------------------------------------ */

function eventText(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.map(part => (isRecord(part) && part.type === 'text' && typeof part.text === 'string' ? part.text : '')).join('');
}

/**
 * Extract the entries the conversation tree displays: every human prompt and
 * the final text-bearing assistant reply of each completed turn.
 *
 * DSH's own turn outline uses the same rule: the newest text-bearing
 * `assistant/message` of a turn is buffered as a draft and only committed when
 * that turn reaches `turn/end`. Tool calls, tool results, reasoning blocks and
 * intermediate progress messages therefore never become tree rows, and a turn
 * still in flight shows its prompt without a half-written reply.
 */
export function collectConversationNodes(records, options = {}) {
  const sessionId = String(options.sessionId || '');
  const list = (Array.isArray(records) ? records.slice() : []).map(record => (isRecord(record) && isRecord(record.event) ? record.event : record));
  list.sort((left, right) => (Number(left?.seq) || 0) - (Number(right?.seq) || 0));
  const nodes = [];
  const drafts = new Map();
  let turn = Math.max(1, Math.floor(Number(options.turn) || 1));
  for (const event of list) {
    if (!isRecord(event) || typeof event.type !== 'string') continue;
    const seq = Number(event.seq);
    if (!Number.isFinite(seq)) continue;
    const data = isRecord(event.data) ? event.data : {};
    const time = Number(event.time) || 0;
    if (event.type === 'turn/start') {
      const explicit = Number(data.turn);
      if (Number.isFinite(explicit) && explicit > 0) turn = explicit;
      continue;
    }
    if (event.type === 'user/message') {
      const explicit = Number(data.turn);
      if (Number.isFinite(explicit) && explicit > 0) turn = explicit;
      if (data.source?.kind !== 'user') continue;
      const text = eventText(data.content).trim();
      if (text === '') continue;
      nodes.push({ id: sessionId + ':' + seq, sessionId, seq, turn, time, role: 'user', text, preview: truncate(text.replace(/\s+/g, ' '), 200) });
      continue;
    }
    if (event.type === 'assistant/message') {
      const explicit = Number(data.turn);
      if (Number.isFinite(explicit) && explicit > 0) turn = explicit;
      const message = isRecord(data.message) ? data.message : {};
      const text = eventText(message.content).trim();
      if (text === '') continue;
      const source = isRecord(message.source) ? message.source : {};
      drafts.set(turn, {
        id: sessionId + ':' + seq, sessionId, seq, turn, time, role: 'assistant', text,
        preview: truncate(text.replace(/\s+/g, ' '), 200), model: typeof source.model === 'string' ? source.model : '',
      });
      continue;
    }
    if (event.type === 'turn/end') {
      const explicit = Number(data.turn);
      const ended = Number.isFinite(explicit) && explicit > 0 ? explicit : turn;
      const final = drafts.get(ended);
      if (final !== undefined) {
        nodes.push(final);
        drafts.delete(ended);
      }
    }
  }
  nodes.sort((left, right) => (Number(left.seq) || 0) - (Number(right.seq) || 0));
  return nodes;
}

/**
 * Merge a tail refresh into the cached conversation entries. A completed
 * assistant reply is unique per turn, so a newer final reply for the same turn
 * replaces the old cached one instead of leaving two replies in the tree.
 */
export function mergeConversationNodes(existing, incoming) {
  const map = new Map((Array.isArray(existing) ? existing : [])
    .filter(node => isRecord(node) && typeof node.id === 'string')
    .map(node => [node.id, node]));
  const next = (Array.isArray(incoming) ? incoming : []).filter(node => isRecord(node) && typeof node.id === 'string');
  const latestIncoming = new Map();
  for (const node of next) {
    if (node.role === 'assistant') latestIncoming.set(Number(node.turn) || 0, node.id);
  }
  const replacedTurns = new Set(latestIncoming.keys());
  if (replacedTurns.size > 0) {
    for (const [id, node] of map) {
      if (node.role === 'assistant' && replacedTurns.has(Number(node.turn) || 0)) map.delete(id);
    }
  }
  for (const node of next) {
    if (node.role === 'assistant' && latestIncoming.get(Number(node.turn) || 0) !== node.id) continue;
    map.set(node.id, node);
  }
  return [...map.values()].sort((left, right) => (Number(left.seq) || 0) - (Number(right.seq) || 0));
}

function sessionNodeList(sessions) {
  if (Array.isArray(sessions)) return sessions.filter(item => isRecord(item) && typeof item.id === 'string' && item.id !== '');
  if (isRecord(sessions)) return Object.entries(sessions).filter(([, item]) => isRecord(item)).map(([id, item]) => ({ ...item, id: item.id || id }));
  return [];
}

/**
 * Build one unified pi-style tree across a DSH fork lineage. Inherited child
 * prefix entries are not repeated: they resolve to the parent's entries. Only
 * events after a fork boundary become children of the cut entry.
 */
export function buildConversationTree(input = {}) {
  const list = sessionNodeList(input.sessions);
  const branches = isRecord(input.branches) ? input.branches : {};
  const labels = isRecord(input.labels) ? input.labels : {};
  const currentId = typeof input.currentId === 'string' ? input.currentId : '';
  const forest = branchForest(list.map(item => ({
    ...(isRecord(item.entry) ? item.entry : {}), id: item.id, title: item.title || item.entry?.title || item.id,
    updatedAt: item.updatedAt || item.entry?.updatedAt || 0, origin: item.origin || item.entry?.origin,
    parentId: item.parentId || item.entry?.parentId, forkSource: item.forkSource || item.entry?.forkSource,
  })), branches, currentId);
  const empty = { roots: [], activePath: [], leafId: '', totalNodes: 0, forks: forest.forks || 0, subagents: forest.subagents || 0, rootId: forest.rootId || '', currentId, totalSessions: forest.total || 0 };
  if (forest.root === null) return empty;
  const byId = new Map(list.map(item => [item.id, item]));
  const infos = new Map();
  const visited = new Set();
  const indexBranch = function (node, parentId) {
    if (!isRecord(node) || visited.has(node.id)) return;
    visited.add(node.id);
    if (node.kind === 'subagent') return;
    const record = isRecord(node.record) ? node.record : null;
    const item = byId.get(node.id);
    const own = Array.isArray(item?.nodes)
      ? item.nodes.filter(entry => entry?.role === 'user' || entry?.role === 'assistant' || entry?.role === 'pending').sort((a, b) => Number(a.seq) - Number(b.seq))
      : [];
    const parentSid = parentId || '';
    const cut = parentSid === '' ? -1 : Math.max(0, Number(record?.atSeq) || 0);
    infos.set(node.id, { id: node.id, parentSid, cut, title: node.title || item?.title || node.id, item, nodes: own.filter(entry => entry.sessionId === undefined || entry.sessionId === node.id) });
    for (const kid of Array.isArray(node.children) ? node.children : []) indexBranch(kid, node.id);
    infos.get(node.id).children = (Array.isArray(node.children) ? node.children : []).filter(kid => kid.kind !== 'subagent' && infos.has(kid.id)).map(kid => kid.id);
  };
  indexBranch(forest.root, '');
  const ownBySession = new Map();
  for (const [id, info] of infos) {
    ownBySession.set(id, info.parentSid === '' ? info.nodes : info.nodes.filter(node => Number(node.seq) > info.cut));
  }
  const ownMap = new Map();
  const roots = [];
  const parentById = new Map();
  const attach = function (node, parentId) {
    node.children = [];
    if (typeof parentId === 'string' && parentId !== '' && ownMap.has(parentId)) ownMap.get(parentId).children.push(node);
    else roots.push(node);
    parentById.set(node.id, typeof parentId === 'string' ? parentId : '');
    ownMap.set(node.id, node);
  };
  const findAt = function (sid, atSeq, depth = 0) {
    if (depth > 64 || !infos.has(sid)) return '';
    const info = infos.get(sid);
    const own = ownBySession.get(sid) || [];
    for (let index = own.length - 1; index >= 0; index -= 1) {
      if (Number(own[index].seq) <= atSeq) return own[index].id;
    }
    if (info.parentSid !== '') return findAt(info.parentSid, Math.min(atSeq, info.cut), depth + 1);
    return '';
  };
  const placeholders = new Map();
  const processed = new Set();
  const process = function (sid) {
    if (processed.has(sid) || !infos.has(sid)) return;
    processed.add(sid);
    const info = infos.get(sid);
    const own = ownBySession.get(sid) || [];
    let previous = info.parentSid === '' ? '' : findAt(info.parentSid, info.cut);
    for (const source of own) {
      if (!isRecord(source) || typeof source.id !== 'string' || source.id === '') continue;
      const node = { ...source, id: source.id, sessionId: sid, sessionTitle: info.title, children: [], label: typeof labels[source.id] === 'string' ? labels[source.id] : '' };
      attach(node, previous);
      previous = node.id;
    }
    if (info.parentSid !== '' && own.length === 0) {
      const placeholder = {
        id: 'branch:' + sid, sessionId: sid, sessionTitle: info.title, role: 'pending', kind: 'branch', pending: true,
        seq: info.cut + 1, turn: 0, time: 0, text: '新分支', preview: '还没有新消息，点此打开这一支',
        label: typeof labels['branch:' + sid] === 'string' ? labels['branch:' + sid] : '', children: [],
      };
      attach(placeholder, previous);
      placeholders.set(sid, placeholder.id);
    }
    for (const childId of info.children || []) process(childId);
  };
  process(forest.rootId);
  let leafId = '';
  const ownCurrent = ownBySession.get(currentId);
  if (Array.isArray(ownCurrent) && ownCurrent.length > 0) leafId = ownCurrent[ownCurrent.length - 1].id;
  else if (placeholders.has(currentId)) leafId = placeholders.get(currentId);
  else if (currentId === forest.rootId && roots.length > 0) {
    let cursor = roots[0];
    while (cursor.children.length === 1) cursor = cursor.children[0].children.length > 0 ? cursor.children[0] : cursor;
    leafId = cursor.id;
  }
  const activePath = [];
  const seen = new Set();
  let cursorId = leafId;
  while (cursorId && !seen.has(cursorId) && ownMap.has(cursorId)) {
    seen.add(cursorId);
    activePath.push(cursorId);
    cursorId = parentById.get(cursorId) || '';
  }
  activePath.reverse();
  const activeSet = new Set(activePath);
  let totalNodes = 0;
  const decorate = function (node) {
    totalNodes += 1;
    node.label = typeof labels[node.id] === 'string' ? labels[node.id] : (node.label || '');
    node.currentLeaf = node.id === leafId;
    node.active = activeSet.has(node.id);
    node.currentSession = node.sessionId === currentId;
    for (const child of node.children) decorate(child);
  };
  for (const root of roots) decorate(root);
  return { roots, activePath, leafId, totalNodes, forks: forest.forks || 0, subagents: forest.subagents || 0, rootId: forest.rootId || '', currentId, totalSessions: forest.total || 0 };
}

export const PI_TREE_FILTERS = [
  { value: 'default', label: '默认' },
  { value: 'user-only', label: '仅提问' },
  { value: 'labeled-only', label: '仅书签' },
];

function piNodeMatches(node, mode, tokens) {
  const role = node.role;
  // Tool calls and intermediate reasoning never belong in the conversation
  // tree, including nodes cached by an older build of the plugin.
  let shown = role === 'user' || role === 'assistant' || role === 'pending';
  if (mode === 'user-only' && role !== 'user') shown = false;
  if (mode === 'labeled-only') shown = typeof node.label === 'string' && node.label.trim() !== '';
  if (!shown) return false;
  if (tokens.length === 0) return true;
  const haystack = [node.label, node.role, node.text, node.sessionTitle].filter(Boolean).join(' ').toLowerCase();
  return tokens.every(token => haystack.includes(token));
}

/**
 * The nearest rewind-related branch for a session: a session this one was
 * rewound from, or the session that was rewound away from it. Ordinary forks
 * are ignored because they keep both branches visible in the sidebar.
 */
export function rewindNeighbor(branches, currentId) {
  const records = isRecord(branches) ? branches : {};
  const current = typeof currentId === 'string' ? currentId : '';
  if (current === '') return null;
  for (const [childId, record] of Object.entries(records)) {
    if (!isRecord(record) || record.kind !== 'rewind') continue;
    if (record.parentId !== current || childId === current) continue;
    return {
      role: 'parent',
      currentId: current,
      otherId: childId,
      record: { ...record },
      title: typeof record.title === 'string' ? record.title : '',
    };
  }
  const own = records[current];
  if (isRecord(own) && own.kind === 'rewind' && typeof own.parentId === 'string' && own.parentId !== '' && own.parentId !== current) {
    return {
      role: 'child',
      currentId: current,
      otherId: own.parentId,
      record: { ...own },
      title: typeof own.title === 'string' ? own.title : '',
    };
  }
  return null;
}

/** Flatten the pi tree into connector/gutter rows with filters, search and folds. */
export function flattenPiTree(tree, options = {}) {
  const rootsIn = Array.isArray(tree?.roots) ? tree.roots : [];
  const mode = PI_TREE_FILTERS.some(item => item.value === options.filter) ? options.filter : 'default';
  const tokens = String(options.query || '').toLowerCase().split(/\s+/).filter(Boolean);
  const folded = options.folded instanceof Set ? options.folded : new Set(Array.isArray(options.folded) ? options.folded : []);
  const active = new Set(Array.isArray(tree?.activePath) ? tree.activePath : []);
  const containsActive = new Map();
  const mark = function (node) {
    let has = active.has(node.id) || node.id === tree?.leafId;
    for (const raw of Array.isArray(node.children) ? node.children : []) if (mark(raw)) has = true;
    containsActive.set(node.id, has);
    return has;
  };
  for (const root of rootsIn) mark(root);
  const ordered = node => (Array.isArray(node.children) ? node.children.slice().sort((a, b) => Number(containsActive.get(b.id)) - Number(containsActive.get(a.id)) || Number(a.seq) - Number(b.seq)) : []);
  const visibilityOrder = function (node, parent, bucket) {
    const shown = piNodeMatches(node, mode, tokens);
    let next = parent;
    if (shown) {
      bucket.push(node);
      next = node.id;
    }
    for (const child of ordered(node)) visibilityOrder(child, next, bucket);
  };
  const all = [];
  const sortedRoots = rootsIn.slice().sort((a, b) => Number(containsActive.get(b.id)) - Number(containsActive.get(a.id)));
  for (const root of sortedRoots) visibilityOrder(root, null, all);
  const visible = new Map(all.map(node => [node.id, node]));
  const childMap = new Map();
  childMap.set(null, []);
  const nearestVisibleParent = new Map();
  for (const node of all) nearestVisibleParent.set(node.id, null);
  // Recompute the nearest visible ancestor for each visible node; hidden
  // intermediate entries reattach their visible descendants to the closest
  // visible branch point, as pi's tree selector does.
  const walkVisible = function (node, parentVisible) {
    const visibleHere = visible.has(node.id);
    const next = visibleHere ? node.id : parentVisible;
    if (visibleHere) {
      if (!childMap.has(node.id)) childMap.set(node.id, []);
      if (!childMap.has(parentVisible)) childMap.set(parentVisible, []);
      nearestVisibleParent.set(node.id, parentVisible);
      if (!childMap.get(parentVisible).includes(node)) childMap.get(parentVisible).push(node);
    }
    for (const child of ordered(node)) walkVisible(child, next);
  };
  for (const root of sortedRoots) walkVisible(root, null);
  const rows = [];
  const emit = function (node, ancestorLast, isLast, isRoot) {
    const children = childMap.get(node.id) || [];
    const hasChildren = children.length > 0;
    const isFolded = folded.has(node.id);
    const multipleRoots = (childMap.get(null) || []).length > 1;
    let prefix = '';
    if (!isRoot || multipleRoots) {
      prefix = ancestorLast.map(last => (last ? '   ' : '│  ')).join('') + (isLast ? '└─ ' : '├─ ');
    }
    rows.push({
      id: node.id, node, depth: isRoot ? 0 : ancestorLast.length, prefix, isRoot: isRoot && !multipleRoots,
      isLast, hasChildren, folded: isFolded && hasChildren, active: active.has(node.id), leaf: node.id === tree?.leafId,
      role: node.role,
    });
    if (!hasChildren || isFolded) return;
    children.forEach((child, index) => emit(child, [...ancestorLast, isLast], index === children.length - 1, false));
  };
  const top = childMap.get(null) || [];
  top.forEach((root, index) => emit(root, [], index === top.length - 1, true));
  return { rows, total: all.length, shown: rows.length };
}

const TURN_STATE_TEXT = { done: '已完成', running: '进行中', open: '已中断', error: '有失败' };

const FILE_TOOL_TEXT = { write: '写入', edit: '编辑', apply_patch: '补丁', str_replace_editor: '编辑', present: '交付' };

/**
 * Markdown report of one session: what each round asked for, what the agent
 * replied, which tools it ran and which files it touched. Built for the
 * "导出报告" button so a run can be pasted into a note or a PR.
 */
export function sessionReportMarkdown(entry, options = {}) {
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
export function fileAddress(sessionId, path) {
  const normalized = String(path || '').replace(/\\/g, '/').replace(/^(?:\.\/)+/, '');
  const encode = segment => encodeURIComponent(segment).replace(/%3A/gi, ':');
  return 'dsh-resource://file/session/' + encode(String(sessionId)) + '/' + normalized.split('/').map(encode).join('/');
}

/** Last two path segments, enough to identify a file in a dense row. */
export function shortPath(path) {
  const normalized = String(path || '').replace(/\\/g, '/');
  const parts = normalized.split('/').filter(Boolean);
  if (parts.length <= 2) return normalized;
  return '…/' + parts.slice(-2).join('/');
}

/* ---- per-round changes and diffs ----------------------------------------
   A round's diff is derived from the tool calls it made, because the host's
   event log carries no file-patch events of its own. The live telemetry only
   keeps a cheap summary (path + line counts) so a hundred monitored sessions
   cost nothing extra; the tree asks for the full change log when it reads a
   session's rounds. File recovery belongs to the isolated git snapshots, not
   to reverse-applying these tool arguments.
   ------------------------------------------------------------------------ */

/** Tools whose arguments name a file and the exact text they wrote. */
const FILE_MUTATING_TOOLS = new Set(['write', 'edit', 'apply_patch', 'str_replace_editor']);
/** Tools that can change files without saying which: listed as unknown impact. */
const SHELL_MUTATING_TOOLS = new Set(['run_code', 'bash', 'pwsh', 'terminal', 'computer_use']);

/** Longest side of one recorded change text that is kept for display. */
export const MAX_CHANGE_TEXT = 96 * 1024;
/** Changes kept per round in the live summary. */
export const MAX_ROUND_CHANGES = 24;
/** Lines a rendered diff may carry before it is folded. */
export const MAX_DIFF_LINES = 140;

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
export function parsePatchBlocks(patch) {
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
export function toolChangeSummaries(name, argsText) {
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
export function pushTurnChange(turn, change) {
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
export function summarizeChanges(list) {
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
export function lineDiff(oldText, newText, options = {}) {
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
export function readContentFromResult(resultText) {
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
export function collectRoundChanges(records, options = {}) {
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
      const diff = lineDiff(oldCapped.text, newCapped.text);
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
export function attachRoundChanges(turns, changeLog) {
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
 * shell edits the tool-argument parser can never see. Observed-only files stay
 * visible; durable file recovery is handled separately by the workspace's
 * private git snapshot history.
 */
export function attachWorkspaceSummaries(turns, summaries) {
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
        turn: match ? match.turn : turn.index,
        seq: match ? match.seq : (Number(summary.seq) || 0),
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

/** Column count for a split grid, honouring the user's fixed choice. */
export function splitColumns(count, preference = 0) {
  const total = Math.max(1, Math.min(6, Math.floor(Number(count) || 1)));
  const fixed = Number(preference);
  if (Number.isInteger(fixed) && fixed >= 1 && fixed <= 6) return fixed;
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
export function normalizeSplitRatios(value, count) {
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
export const SPLIT_TRACK_MIN = 0.12;

/**
 * Move the divider at `index` by `delta` (a fraction of the axis). Only the two
 * neighbouring tracks change, the pair keeps its combined share, and neither
 * side may shrink below the minimum, so a drag can never make a pane disappear.
 */
export function resizeSplitRatios(value, count, index, delta) {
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
export function splitRatiosAreEven(value, count) {
  const tracks = Math.max(1, Math.min(6, Math.floor(Number(count) || 1)));
  const ratios = normalizeSplitRatios(value, tracks);
  return ratios.every(share => Math.abs(share - 1 / tracks) < 0.002);
}

/**
 * Split layout presets: a whole board arrangement in one value — how many
 * columns, how each track is shared and which panes take two of them.
 *
 * A preset is stored as tracks and spans, never as pane ids: the pane list moves
 * around all day (a session finishes, another joins), while "one big pane on the
 * left, two stacked on the right" is the thing the reader actually picked. It is
 * applied by fitting the spans onto whichever panes are on the board now.
 */
export const SPLIT_PRESETS_MAX = 12;
/** The grid never holds more than six panes, so no preset may describe more. */
const SPLIT_MAX_PRESET_TRACKS = 6;
const SPLIT_PRESET_NAME_MAX = 24;

export const SPLIT_PRESET_BUILTIN = [
  { id: 'builtin-grid', name: '等分平铺', columns: 2, tracks: [], spans: [] },
  { id: 'builtin-three', name: '三栏并排', columns: 3, tracks: [], spans: [] },
  {
    id: 'builtin-main', name: '主次分明', columns: 3, tracks: [0.56, 0.22, 0.22],
    spans: [{ index: 0, c: 2, r: 1 }, { index: 1, c: 1, r: 2 }],
  },
  { id: 'builtin-focus', name: '单栏大图', columns: 1, tracks: [], spans: [] },
  { id: 'builtin-stack', name: '上下两行', columns: 2, tracks: [], rows: [0.5, 0.5], spans: [] },
];

function splitPresetTracks(value, count) {
  const list = Array.isArray(value) ? value : [];
  if (list.length === 0) return [];
  if (list.length > SPLIT_MAX_PRESET_TRACKS) return [];
  // Columns know their exact count; rows do not carry one, so count 0 accepts
  // any valid non-empty row list (for example the two rows of a stacked preset).
  if (count > 0 && list.length !== count) return [];
  const shares = list.map(Number);
  if (shares.some(share => !Number.isFinite(share) || share <= 0)) return [];
  return shares;
}

/** A stored or hand-written preset, or null when it describes nothing usable. */
export function normalizeSplitPreset(value) {
  if (!isRecord(value)) return null;
  const id = typeof value.id === 'string' && value.id !== '' ? value.id.slice(0, 64) : '';
  if (id === '') return null;
  const name = String(value.name || '').trim().slice(0, SPLIT_PRESET_NAME_MAX);
  if (name === '') return null;
  const columns = Math.max(1, Math.min(SPLIT_MAX_PRESET_TRACKS, Math.floor(Number(value.columns) || 1)));
  const spans = [];
  const seen = new Set();
  for (const span of Array.isArray(value.spans) ? value.spans : []) {
    if (!isRecord(span)) continue;
    const index = Math.floor(Number(span.index));
    if (!Number.isFinite(index) || index < 0 || index > SPLIT_MAX_PRESET_TRACKS || seen.has(index)) continue;
    seen.add(index);
    spans.push({ index: index, c: Math.max(1, Math.min(columns, Number(span.c) || 1)), r: Math.max(1, Math.min(SPLIT_MAX_PRESET_TRACKS, Number(span.r) || 1)) });
  }
  spans.sort((left, right) => left.index - right.index);
  return {
    id: id,
    name: name,
    columns: columns,
    tracks: splitPresetTracks(value.tracks, columns),
    rows: splitPresetTracks(value.rows, 0),
    spans: spans,
  };
}

/** Every stored preset, in order, with anything unusable dropped. */
export function normalizeSplitPresets(value) {
  const list = Array.isArray(value) ? value : [];
  const out = [];
  const seen = new Set();
  for (const item of list) {
    const preset = normalizeSplitPreset(item);
    if (preset === null || seen.has(preset.id)) continue;
    seen.add(preset.id);
    out.push(preset);
    if (out.length >= SPLIT_PRESETS_MAX) break;
  }
  return out;
}

/** The board as it stands, captured as a preset the reader can name and apply. */
export function splitPresetFromLayout(layout, name, id) {
  const source = isRecord(layout) ? layout : {};
  const spans = [];
  for (const [index, span] of (Array.isArray(source.spans) ? source.spans : []).entries()) {
    if (!isRecord(span)) continue;
    const c = Math.max(1, Number(span.c) || 1);
    const r = Math.max(1, Number(span.r) || 1);
    if (c === 1 && r === 1) continue;
    spans.push({ index: index, c: c, r: r });
  }
  return normalizeSplitPreset({
    id: typeof id === 'string' && id !== '' ? id : 'preset-' + Date.now().toString(36),
    name: name,
    columns: Number(source.columns) || 1,
    tracks: Array.isArray(source.tracks) ? source.tracks : [],
    rows: Array.isArray(source.rows) ? source.rows : [],
    spans: spans,
  });
}

/**
 * The per-pane spans a preset means for the panes on the board right now.
 *
 * A stored span is positional ("the first pane is wide"), so the panes are
 * re-sorted the way the grid would have placed them when the preset was saved:
 * by the cell they occupied. A preset saved from a bigger board then still reads
 * as the same picture on a smaller one, and left-over panes simply stay the
 * size they always were.
 */
export function splitPresetSpans(preset, paneIds) {
  const ids = Array.isArray(paneIds) ? paneIds.filter(id => typeof id === 'string') : [];
  const normalized = normalizeSplitPreset(preset);
  if (normalized === null || ids.length === 0) return { spans: {}, order: ids };
  const cells = splitPaneLayout(ids, normalized.columns, {}).panes;
  const order = cells.slice().sort(function (left, right) {
    if (left.row !== right.row) return left.row - right.row;
    return left.col - right.col;
  }).map(cell => cell.id);
  const spans = {};
  for (const span of normalized.spans) {
    const id = order[span.index];
    if (id === undefined) continue;
    spans[id] = { c: span.c, r: span.r };
  }
  return { spans: spans, order: order };
}

/** Move one item to a new index, keeping the rest in order. */
export function moveInList(list, id, toIndex) {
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
export function sessionMark(title) {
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
export function normalizeArchivePolicy(value) {
  const source = isRecord(value) ? value : {};
  return {
    enabled: source.enabled !== false,
    archiveAfterDays: clampDays(source.archiveAfterDays, 30),
    deleteAfterDays: clampDays(source.deleteAfterDays, 30),
    protectPinned: source.protectPinned !== false,
  };
}

/** Sessions the policy would archive right now. */
export function archiveCandidates(entries, policy, now = Date.now(), options = {}) {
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
export function deleteCandidates(entries, archivedAt, policy, now = Date.now(), options = {}) {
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
export function daysBetween(from, to = Date.now()) {
  const start = Number(from) || 0;
  if (start <= 0) return null;
  return Math.max(0, Math.floor((Number(to) - start) / (24 * 60 * 60 * 1000)));
}

/** Safe JSON read from a Web Storage-like object. */
export function readStoredJson(storage, key, fallback) {
  try {
    const raw = storage?.getItem(key);
    if (typeof raw !== 'string' || raw === '') return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

/** Safe JSON write; storage failures are intentionally silent. */
export function writeStoredJson(storage, key, value) {
  try {
    storage?.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

/* ---- switch order, state rings and session relay -------------------------- */

/** A tool call past this window turns the light red, here and on every card. */
export const RING_STALL_MS = 10 * 60 * 1000;

/** A session is live while it works, or while it waits on the reader. */
export function entryIsLive(entry) {
  if (!isRecord(entry)) return false;
  if (entry.running === true) return true;
  return entry.status === 'running' || entry.status === 'tool' || entry.status === 'approval' || entry.status === 'question';
}

/** Waiting on you, or finished and still unreviewed. */
export function entryNeedsAttention(entry) {
  if (!isRecord(entry)) return false;
  return entry.status === 'approval' || entry.status === 'question' || entry.unread === true;
}

/**
 * Whether a session belongs to the active layer of the tab strip and dock.
 * Pinning never moves a session out of this layer, and sub-agent traces never
 * enter the session chrome even while they are running or were pinned before.
 */
export function entryIsTabActive(entry) {
  if (!isRecord(entry) || entry.origin === 'subagent') return false;
  return entryIsLive(entry) || entryNeedsAttention(entry);
}

/**
 * The one state a tab or a dock row paints:
 *   run     working, tool call still inside the safe window (green light)
 *   stalled a tool call that ran past the stall window (red light)
 *   wait    waiting for an approval or an answer (amber light)
 *   review  finished, nobody looked at it yet (amber ring around the card)
 *   idle    nothing to say
 */
export function entryRing(entry, options = {}) {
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
export function switchOrder(entries, pinOrder) {
  const list = (Array.isArray(entries) ? entries : [])
    .filter(entry => isRecord(entry) && entry.archived !== true && entry.origin !== 'subagent');
  const byId = new Map(list.map(entry => [entry.id, entry]));
  const pins = new Set(Array.isArray(pinOrder) ? pinOrder : []);
  const out = [];
  const seen = new Set();
  const active = list
    .filter(entryIsTabActive)
    .sort((left, right) => {
      const rankLeft = entryNeedsAttention(left) ? 0 : 1;
      const rankRight = entryNeedsAttention(right) ? 0 : 1;
      if (rankLeft !== rankRight) return rankLeft - rankRight;
      return (Number(right.updatedAt) || 0) - (Number(left.updatedAt) || 0);
    });
  for (const entry of active) {
    if (seen.has(entry.id)) continue;
    seen.add(entry.id);
    out.push({ entry: entry, pinned: pins.has(entry.id), active: true });
  }
  for (const id of Array.isArray(pinOrder) ? pinOrder : []) {
    const entry = byId.get(id);
    if (entry === undefined || seen.has(id)) continue;
    seen.add(id);
    out.push({ entry: entry, pinned: true, active: false });
  }
  return out;
}

/* ---- relay: hand one session's finished round to the next one ------------- */

export const RELAY_MODES = new Set(['self', 'other']);
export const RELAY_TRIGGERS = new Set(['done', 'review']);

/** One relay, normalised: what fires it, who receives it and what it carries. */
export function normalizeRelay(value, index = 0) {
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
export function normalizeRelays(value) {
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
export function relayPromptFor(relay, facts = {}) {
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
export function relayDraftPrompt(relay, facts = {}) {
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
