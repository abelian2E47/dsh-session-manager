import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MUTATING_TOOLS,
  applyProjectionValues,
  applyState,
  activityBuckets,
  mergeSpans,
  spanTotalMs,
  activityRange,
  activityRangeBounds,
  activityRangeGrain,
  activityWall,
  basename,
  computeCounts,
  contextRatio,
  createTelemetry,
  deriveEntry,
  deriveStatus,
  describeToolCall,
  fileAddress,
  filterEntries,
  filterOptions,
  formatDuration,
  formatRate,
  formatTokens,
  isStalledEntry,
  matchesStatus,
  normalizeStallMinutes,
  normalizeStallMs,
  STALL_MINUTES_DEFAULT,
  sessionReportMarkdown,
  branchForest,
  branchFindNode,
  branchSubtreeIds,
  MAX_TURNS,
  MAX_TURN_PROMPT,
  MAX_TURN_TEXT,
  turnDigest,
  STALL_AFTER_MS,
  toolBreakdown,
  localDayKey,
  localHourKey,
  normalizeTodos,
  reduceEvent,
  sortEntries,
  tokenTotal,
  toolCategory,
  truncate,
  upsertDeliverable,
  collectConversationNodes,
  mergeConversationNodes,
  rewindNeighbor,
  buildConversationTree,
  flattenPiTree,
  collectRoundChanges,
  toolChangeSummaries,
  splitColumns,
  normalizeSplitPreset,
  normalizeSplitRatios,
  resizeSplitRatios,
  splitRatiosAreEven,
  moveInList,
  sessionMark,
  normalizeArchivePolicy,
  archiveCandidates,
  deleteCandidates,
  daysBetween,
} from '../src/core.mjs';

function row(patch = {}) {
  return {
    id: 'session-a',
    displayTitle: '测试会话',
    title: '测试会话',
    running: true,
    blank: false,
    updatedAt: 1_000,
    cwd: 'E:\\repo',
    ...patch,
  };
}

function event(type, seq, data = {}, time = Date.now() + seq * 10) {
  return { type, seq, time, data };
}

test('turn model and reasoning effort follow historical request headers, not pending selection', () => {
  const telemetry = createTelemetry(row());
  reduceEvent(telemetry, event('turn/start', 1, { turn: 1 }));
  reduceEvent(telemetry, event('request/header', 2, { header: { config: { provider: 'p', model: 'model-a', reasoningEffort: 'high' } } }));
  reduceEvent(telemetry, event('assistant/message', 3, { message: { source: { provider: 'p', model: 'model-a' }, content: [] } }));
  reduceEvent(telemetry, event('turn/end', 4));
  reduceEvent(telemetry, event('model/selection', 5, { provider: 'p', model: 'future-model', reasoningEffort: 'low' }));
  reduceEvent(telemetry, event('turn/start', 6, { turn: 2 }));
  reduceEvent(telemetry, event('assistant/message', 7, { message: { source: { provider: 'p', model: 'model-a' }, content: [] } }));
  reduceEvent(telemetry, event('request/header', 8, { header: { config: { provider: 'p', model: 'model-b', reasoningEffort: 'low' } } }));
  reduceEvent(telemetry, event('assistant/message', 9, { message: { source: { provider: 'p', model: 'model-b' }, content: [] } }));
  const turns = deriveEntry(row(), telemetry).turns;
  assert.deepEqual(turns[0].reasoningEfforts, ['high']);
  assert.deepEqual(turns[1].reasoningEfforts, ['high', 'low']);
  assert.deepEqual(Object.keys(turns[1].models), ['model-a', 'model-b']);
  const old = createTelemetry(row());
  reduceEvent(old, event('turn/start', 1, { turn: 1 }));
  reduceEvent(old, event('assistant/message', 2, { message: { source: { model: 'legacy' }, content: [] } }));
  assert.deepEqual(deriveEntry(row(), old).turns[0].reasoningEfforts, []);
});

test('formats counts and durations without noise', () => {
  assert.equal(formatTokens(999), '999');
  assert.equal(formatTokens(1234), '1.2k');
  assert.equal(formatTokens(12_345), '12k');
  assert.equal(formatTokens(1_234_567), '1.23M');
  assert.equal(formatTokens(999_400_000), '999M');
  assert.equal(formatTokens(1_000_000_000), '1B');
  assert.equal(formatTokens(1_234_000_000), '1.23B');
  assert.equal(formatTokens(12_500_000_000), '12.5B');
  assert.equal(formatTokens(123_000_000_000), '123B');
  assert.equal(formatRate(2617), '2.6k/min');
  assert.equal(formatRate(0), '—');
  assert.equal(formatDuration(0), '0s');
  assert.equal(formatDuration(450), '450ms');
  assert.equal(formatDuration(12_400), '12s');
  assert.equal(formatDuration(64_000), '1m 4s');
  assert.equal(formatDuration(3_900_000), '1h 5m');
});

test('deriveEntry separates current turn time from cumulative work time', () => {
  const telemetry = createTelemetry(row({ running: false }));
  telemetry.turnStartedAt = 1_000;
  telemetry.completedAt = 61_000;
  telemetry.stats = { llmMs: 120_000, toolMs: 30_000 };
  const entry = deriveEntry(row({ running: false }), telemetry, { now: 100_000 });
  assert.equal(entry.turnTimeMs, 60_000);
  assert.equal(entry.totalTimeMs, 150_000);
});

test('token total includes all four buckets and context ratio is bounded', () => {
  const tokens = { uncachedInputTokens: 100, outputTokens: 50, cacheReadTokens: 20, cacheWriteTokens: 5 };
  assert.equal(tokenTotal(tokens), 175);
  assert.equal(contextRatio({ pressureTokens: 250, contextWindow: 1000 }), 0.25);
  assert.equal(contextRatio({ pressureTokens: 2000, contextWindow: 1000 }), 1);
  assert.equal(contextRatio({ pressureTokens: 10 }), null);
});

test('normalizes todos and computes progress', () => {
  const todos = normalizeTodos([
    { content: ' one ', status: 'completed' },
    { content: 'two', status: 'in_progress' },
    { content: '', status: 'pending' },
    { content: 'three', status: 'bogus' },
  ]);
  assert.deepEqual(todos, [
    { content: 'one', status: 'completed' },
    { content: 'two', status: 'in_progress' },
    { content: 'three', status: 'pending' },
  ]);
});

test('reduces a tool call lifecycle and captures a changed file', () => {
  const t = createTelemetry(row());
  reduceEvent(t, event('turn/start', 1, { turn: 1 }));
  reduceEvent(t, event('step/start', 2, { step: 1 }));
  const args = JSON.stringify({ path: 'E:\\repo\\out.md', content: 'hello' });
  reduceEvent(t, event('tool/call', 3, { turn: 1, step: 1, callId: 'call-1', name: 'write', arguments: args }));
  assert.equal(Object.keys(t.pendingCalls).length, 1);
  assert.equal(t.actions[0].label, '写入文件');
  assert.equal(t.actions[0].path, 'E:\\repo\\out.md');
  reduceEvent(t, event('tool/result', 4, {
    turn: 1,
    step: 1,
    message: { source: { kind: 'tool', callId: 'call-1' }, toolCallId: 'call-1', isError: false, content: [{ type: 'text', text: 'ok' }] },
  }));
  assert.equal(Object.keys(t.pendingCalls).length, 0);
  assert.equal(t.actions[0].status, 'done');
  assert.equal(t.deliverables.length, 1);
  assert.equal(t.deliverables[0].name, 'out.md');
  assert.equal(t.deliverables[0].kind, 'changed');
});

test('does not record failed or view-only edits', () => {
  const t = createTelemetry(row());
  reduceEvent(t, event('tool/call', 1, { callId: 'a', name: 'edit', arguments: JSON.stringify({ path: 'x.js' }) }));
  reduceEvent(t, event('tool/result', 2, { message: { toolCallId: 'a', isError: true, content: [] } }));
  reduceEvent(t, event('tool/call', 3, { callId: 'b', name: 'str_replace_editor', arguments: JSON.stringify({ command: 'view', path: 'y.js' }) }));
  reduceEvent(t, event('tool/result', 4, { message: { toolCallId: 'b', isError: false, content: [] } }));
  assert.equal(t.deliverables.length, 0);
});

test('reads presented files and keeps one row per path', () => {
  const t = createTelemetry(row());
  reduceEvent(t, event('deliverables/presented', 1, {
    turn: 1,
    files: [{ path: 'E:\\repo\\report.docx', description: '最终报告' }],
  }));
  upsertDeliverable(t, { path: 'E:\\repo\\report.docx', kind: 'changed', tool: 'write', at: 5000 });
  assert.equal(t.deliverables.length, 1);
  assert.equal(t.deliverables[0].kind, 'presented');
  assert.equal(t.deliverables[0].description, '最终报告');
});

test('tracks thinking, current tool, pending input, and completion', () => {
  const t = createTelemetry(row());
  reduceEvent(t, event('turn/start', 1, { turn: 2 }));
  reduceEvent(t, event('step/start', 2, { step: 4 }));
  assert.equal(deriveStatus(t, row()), 'running');
  reduceEvent(t, event('tool/call', 3, { callId: 'z', name: 'run_code', arguments: JSON.stringify({ description: '检查文件结构' }) }));
  assert.equal(deriveStatus(t, row()), 'tool');
  assert.equal(t.pendingCalls.z.detail, '检查文件结构');
  applyState(t, { pendingInput: ['approval'], queue: [{ id: 1 }] });
  assert.equal(deriveStatus(t, row()), 'approval');
  reduceEvent(t, event('approval/decided', 4));
  reduceEvent(t, event('turn/end', 5));
  assert.equal(deriveStatus(t, row({ running: false })), 'done');
  assert.equal(t.queueLength, 1);
});

test('projection values carry title, tokens, pressure, stats and todos', () => {
  const t = createTelemetry(row());
  applyProjectionValues(t, {
    title: '实时标题',
    tokenUsage: { totals: { uncachedInputTokens: 10, outputTokens: 20, cacheReadTokens: 30, cacheWriteTokens: 40 }, last: { buckets: { uncachedInputTokens: 1, outputTokens: 2, cacheReadTokens: 3, cacheWriteTokens: 0 } } },
    contextPressure: { pressureTokens: 600, contextWindow: 1000, projectedTokens: 610 },
    sessionStats: { steps: 7, turns: 2 },
    todos: [{ content: '写测试', status: 'completed' }, { content: '做 UI', status: 'in_progress' }],
    agentPreset: 'omd-ptc',
    modelSelection: { lastUsed: { provider: 'rain-wb', model: 'deepseek-v4.1-flash' } },
    turnOutline: { turns: [{ prompt: '计划', response: '交付完成' }] },
  });
  const entry = deriveEntry(row(), t, { now: 2000, workspace: 'dsh-dev' });
  assert.equal(entry.title, '实时标题');
  assert.equal(entry.tokenTotal, 100);
  assert.equal(entry.contextPercent, 60);
  assert.equal(entry.stats.steps, 7);
  assert.equal(entry.progress.percent, 50);
  assert.equal(entry.currentTodo.content, '做 UI');
  assert.equal(entry.workspace, 'dsh-dev');
  assert.equal(entry.preset, 'omd-ptc');
  assert.equal(entry.model, 'deepseek-v4.1-flash');
  assert.equal(t.lastUsage.inputTokens, 1);
  assert.equal(entry.lastText, '交付完成');
});

test('falls back to assistant usage and context window when projections are unavailable', () => {
  const t = createTelemetry(row());
  reduceEvent(t, event('request/context', 1, { contextWindow: 1000 }));
  reduceEvent(t, event('assistant/message', 2, {
    turn: 1,
    step: 1,
    message: { role: 'assistant', content: [{ type: 'text', text: 'done' }], source: { provider: 'rain-wb', model: 'm' } },
    usage: { inputTokens: 100, outputTokens: 20, cacheReadTokens: 300, cacheWriteTokens: 0 },
  }));
  const entry = deriveEntry(row(), t, { now: Date.now() });
  assert.equal(entry.tokenTotal, 420);
  assert.equal(entry.contextPercent, 40);
});

test('filters and sorts without mutating input', () => {
  const entries = [
    { title: 'Alpha', status: 'idle', pinned: false, updatedAt: 10, actions: [], deliverables: [] },
    { title: 'Beta', status: 'running', pinned: true, updatedAt: 20, actions: [], deliverables: [] },
    { title: 'Gamma', status: 'approval', pinned: false, updatedAt: 30, actions: [], deliverables: [] },
  ];
  assert.deepEqual(sortEntries(entries).map(entry => entry.title), ['Beta', 'Gamma', 'Alpha']);
  assert.deepEqual(filterEntries(entries, 'beta').map(entry => entry.title), ['Beta']);
  assert.equal(entries[0].title, 'Alpha');
});


test('describes tool calls and builds file addresses', () => {
  assert.deepEqual(describeToolCall('run_code', JSON.stringify({ description: '生成报表' })), { label: '执行代码', detail: '生成报表', path: '' });
  assert.equal(describeToolCall('bash', JSON.stringify({ command: 'git status' })).detail, 'git status');
  assert.equal(toolCategory('run_code'), 'code');
  assert.equal(toolCategory('write'), 'file');
  assert.equal(toolCategory('present'), 'deliver');
  assert.equal(basename('C:\\a\\b.txt'), 'b.txt');
  assert.equal(fileAddress('session x', 'E:\\repo\\a b.txt'), 'dsh-resource://file/session/session%20x/E:/repo/a%20b.txt');
});

test('rejects stale event sequences and truncates strings', () => {
  const t = createTelemetry(row());
  assert.equal(reduceEvent(t, event('step/start', 5, { step: 1 })), true);
  assert.equal(reduceEvent(t, event('step/start', 4, { step: 2 })), false);
  assert.equal(truncate('a   b\nc', 20), 'a b c');
  assert.equal(truncate('abcdefghij', 5), 'abcd…');
});

test('mutation set covers the first-party file tools', () => {
  assert.ok(MUTATING_TOOLS.has('write'));
  assert.ok(MUTATING_TOOLS.has('edit'));
  assert.ok(MUTATING_TOOLS.has('apply_patch'));
  assert.ok(MUTATING_TOOLS.has('str_replace_editor'));
});


test('records one flow row per turn with its tool chain and deliverables', () => {
  const t = createTelemetry(row());
  reduceEvent(t, event('turn/start', 1, { turn: 1 }, 1_000));
  reduceEvent(t, event('user/message', 2, { source: { kind: 'user' }, content: [{ type: 'text', text: '先把页面做得更有层次' }] }, 1_100));
  reduceEvent(t, event('step/start', 3, { step: 1 }, 1_200));
  reduceEvent(t, event('tool/call', 4, { callId: 'w1', name: 'write', arguments: JSON.stringify({ path: 'E:\\repo\\a.md' }) }, 1_300));
  reduceEvent(t, event('tool/result', 5, { message: { toolCallId: 'w1', isError: false, content: [] } }, 1_800));
  reduceEvent(t, event('deliverables/presented', 6, { turn: 1, files: [{ path: 'E:\\repo\\report.docx' }] }, 1_900));
  reduceEvent(t, event('turn/end', 7, {}, 2_400));
  reduceEvent(t, event('turn/start', 8, { turn: 2 }, 2_500));
  reduceEvent(t, event('tool/call', 9, { callId: 'r1', name: 'run_code', arguments: JSON.stringify({ description: '核对布局' }) }, 2_600));

  const entry = deriveEntry(row(), t, { now: 3_000 });
  assert.equal(entry.toolCount, 2);
  assert.equal(entry.turns.length, 2);
  assert.equal(entry.turns[0].state, 'done');
  assert.equal(entry.turns[0].prompt, '先把页面做得更有层次');
  assert.equal(entry.turns[0].steps, 1);
  assert.equal(entry.turns[0].tools, 1);
  assert.equal(entry.turns[0].durationMs, 1_400);
  assert.equal(entry.turns[0].chain[0].status, 'done');
  assert.deepEqual(entry.turns[0].deliverables.map(item => item.name), ['a.md', 'report.docx']);
  assert.equal(entry.turns[1].state, 'running');
  assert.equal(entry.turns[1].chain[0].label, '执行代码');
  assert.deepEqual(entry.turns[1].deliverables, []);
});

test('creates a turn row when the tail read starts mid-turn', () => {
  const t = createTelemetry(row());
  reduceEvent(t, event('tool/call', 1, { callId: 'x', name: 'read_file', arguments: JSON.stringify({ path: 'a.txt' }) }));
  const entry = deriveEntry(row(), t, { now: 5_000 });
  assert.equal(entry.turns.length, 1);
  assert.equal(entry.turns[0].tools, 1);
  assert.equal(entry.turns[0].state, 'running');
});

test('filters sessions by time window, workspace and model', () => {
  const now = new Date(2026, 0, 10, 12, 0, 0).getTime();
  const day = 24 * 60 * 60 * 1000;
  const entries = [
    { id: 'a', workspace: 'alpha', model: 'm-one', updatedAt: now - 1000, title: 'a', cwd: '', actions: [] },
    { id: 'b', workspace: 'beta', model: 'm-one', updatedAt: now - 8 * day, title: 'b', cwd: '', actions: [] },
    { id: 'c', workspace: 'alpha', model: 'm-two', updatedAt: now - 2 * day, title: 'c', cwd: '', actions: [] },
  ];
  assert.deepEqual(filterEntries(entries, '', { workspace: 'alpha' }).map(entry => entry.id), ['a', 'c']);
  assert.deepEqual(filterEntries(entries, '', { model: 'm-one' }).map(entry => entry.id), ['a', 'b']);
  assert.deepEqual(filterEntries(entries, '', { range: '7d', now }).map(entry => entry.id), ['a', 'c']);
  assert.deepEqual(filterEntries(entries, '', { range: 'today', now }).map(entry => entry.id), ['a']);
  assert.deepEqual(filterEntries(entries, '', { workspace: 'alpha', model: 'm-two', range: '7d', now }).map(entry => entry.id), ['c']);
});


test('collects filter options for workspaces and models', () => {
  const options = filterOptions([
    { id: 'a', workspace: 'beta', model: 'm2' },
    { id: 'b', workspace: 'alpha', model: 'm1' },
    { id: 'c', workspace: 'alpha', model: '' },
  ]);
  assert.deepEqual(options.workspaces, [{ value: 'alpha', label: 'alpha', count: 2 }, { value: 'beta', label: 'beta', count: 1 }]);
  assert.deepEqual(options.models, [{ value: 'm1', label: 'm1', count: 1 }, { value: 'm2', label: 'm2', count: 1 }]);
});

test('activity buckets roll daily sessions into day, week and month windows', () => {
  const now = new Date(2026, 10, 7, 12).getTime();
  const days = {
    '2026-11-07': { tokens: 120, durationMs: 60_000, turns: 2, sessions: { s1: { title: '会话一', tokens: 120, durationMs: 60_000, turns: 2 } } },
    '2026-11-06': { tokens: 80, durationMs: 30_000, turns: 1, sessions: { s2: { title: '会话二', tokens: 80, durationMs: 30_000, turns: 1 } } },
    '2026-10-30': { tokens: 50, durationMs: 10_000, turns: 1, sessions: { s1: { title: '会话一', tokens: 50, durationMs: 10_000, turns: 1 } } },
  };
  const day = activityBuckets(days, 'day', now);
  assert.equal(day.buckets.length, 14);
  assert.equal(day.totalTokens, 250);
  assert.equal(day.buckets[day.buckets.length - 1].tokens, 120);
  const week = activityBuckets(days, 'week', now);
  assert.equal(week.buckets.length, 12);
  assert.equal(week.totalTokens, 250);
  const month = activityBuckets(days, 'month', now);
  assert.equal(month.buckets.length, 12);
  assert.equal(month.totalTokens, 250);
  assert.equal(month.sessionTotals.find(item => item.id === 's1').tokens, 170);
  assert.equal(localDayKey(new Date(2026, 10, 7, 23, 30).getTime()), '2026-11-07');
});

test('tracks model calls per turn and model mix for intraday activity', () => {
  const t = createTelemetry(row());
  reduceEvent(t, event('turn/start', 1, { turn: 1 }, 1_000));
  reduceEvent(t, event('assistant/message', 2, {
    message: { source: { provider: 'deepseek', model: 'deepseek-v4.1-flash' }, content: [{ type: 'text', text: '第一段' }] },
    usage: { inputTokens: 100, outputTokens: 20 },
  }, 1_200));
  reduceEvent(t, event('assistant/message', 3, {
    message: { source: { provider: 'deepseek', model: 'deepseek-v4.1' }, content: [{ type: 'text', text: '第二段' }] },
    usage: { inputTokens: 60, outputTokens: 10 },
  }, 1_400));
  const entry = deriveEntry(row(), t, { now: 2_000 });
  assert.equal(entry.turns[0].calls, 2);
  assert.deepEqual(entry.turns[0].models, { 'deepseek-v4.1-flash': 1, 'deepseek-v4.1': 1 });
  assert.equal(entry.turns[0].model, 'deepseek-v4.1-flash');
  assert.deepEqual(entry.turns[0].modelTokens, { 'deepseek-v4.1-flash': 120, 'deepseek-v4.1': 70 });
  assert.equal(localHourKey(new Date(2026, 10, 7, 9, 30).getTime()), '09');

  const now = new Date(2026, 10, 7, 12).getTime();
  const today = activityBuckets({
    '2026-11-07': {
      tokens: 120, durationMs: 60_000, turns: 2, calls: 3,
      models: { 'deepseek-v4.1-flash': 2, 'deepseek-v4.1': 1 },
      modelTokens: { 'deepseek-v4.1-flash': 80, 'deepseek-v4.1': 40 },
      sessions: { s1: { title: '会话一', tokens: 120, durationMs: 60_000, turns: 2, calls: 3, models: { 'deepseek-v4.1-flash': 2, 'deepseek-v4.1': 1 } } },
      hours: {
        '09': { tokens: 80, durationMs: 40_000, turns: 1, calls: 2, models: { 'deepseek-v4.1-flash': 2 }, sessions: { s1: { title: '会话一', tokens: 80, durationMs: 40_000, turns: 1, calls: 2, models: { 'deepseek-v4.1-flash': 2 } } } },
        '14': { tokens: 40, durationMs: 20_000, turns: 1, calls: 1, models: { 'deepseek-v4.1': 1 }, sessions: { s1: { title: '会话一', tokens: 40, durationMs: 20_000, turns: 1, calls: 1, models: { 'deepseek-v4.1': 1 } } } },
      },
    },
  }, 'today', now);
  assert.equal(today.buckets.length, 24);
  assert.equal(today.totalTokens, 120);
  assert.equal(today.totalCalls, 3);
  assert.equal(today.buckets[9].tokens, 80);
  assert.equal(today.buckets[14].calls, 1);
  assert.equal(today.modelTotals[0].name, 'deepseek-v4.1-flash');
  assert.equal(today.modelTotals[0].calls, 2);
  assert.equal(today.totalModelTokens, 120);
  assert.equal(today.modelTotals[0].tokens, 80);
});

test('activity wall builds 53 seven-day columns and marks future cells', () => {
  const now = new Date(2026, 10, 7, 12).getTime();
  const wall = activityWall({ '2026-11-07': { tokens: 120, durationMs: 60_000, turns: 1, sessions: {} } }, now, 53);
  assert.equal(wall.weeks.length, 53);
  for (const week of wall.weeks) assert.equal(week.length, 7);
  assert.equal(wall.activeDays, 1);
  assert.equal(wall.totalTokens, 120);
  const todayCell = wall.weeks[wall.weeks.length - 1].find(cell => cell.key === '2026-11-07');
  assert.equal(todayCell.level, 4);
  assert.equal(wall.weeks[wall.weeks.length - 1].some(cell => cell.future), true);
});

test('custom activity windows aggregate any start and end day', () => {
  const now = new Date(2026, 10, 7, 12).getTime();
  const days = {
    '2026-11-07': {
      tokens: 120, durationMs: 60_000, turns: 2,
      sessions: { s1: { title: '会话一', tokens: 120, durationMs: 60_000, turns: 2 } },
      hours: {
        '09': { tokens: 70, durationMs: 40_000, turns: 1, sessions: { s1: { title: '会话一', tokens: 70, durationMs: 40_000, turns: 1 } } },
        '15': { tokens: 50, durationMs: 20_000, turns: 1, sessions: { s1: { title: '会话一', tokens: 50, durationMs: 20_000, turns: 1 } } },
      },
    },
    '2026-11-06': { tokens: 80, durationMs: 30_000, turns: 1, sessions: { s2: { title: '会话二', tokens: 80, durationMs: 30_000, turns: 1 } } },
    '2026-10-30': { tokens: 50, durationMs: 10_000, turns: 1, sessions: { s1: { title: '会话一', tokens: 50, durationMs: 10_000, turns: 1 } } },
  };
  const twoDays = activityRange(days, { from: '2026-11-06', to: '2026-11-07', grain: 'day' }, now);
  assert.equal(twoDays.mode, 'custom');
  assert.equal(twoDays.grain, 'day');
  assert.equal(twoDays.days, 2);
  assert.equal(twoDays.buckets.length, 2);
  assert.equal(twoDays.totalTokens, 200);
  assert.deepEqual(twoDays.sessionTotals.map(item => item.id).sort(), ['s1', 's2']);
  assert.equal(twoDays.buckets[1].tokens, 120);

  const hourly = activityRange(days, { from: '2026-11-07', to: '2026-11-07', grain: 'hour' }, now);
  assert.equal(hourly.buckets.length, 24);
  assert.equal(hourly.totalTokens, 120);
  assert.equal(hourly.buckets[9].tokens, 70);
  assert.equal(hourly.buckets[15].tokens, 50);

  const months = activityRange(days, { from: '2026-01-01', to: '2026-11-07', grain: 'month' }, now);
  assert.equal(months.buckets.length, 11);
  assert.equal(months.totalTokens, 250);
});

test('custom activity windows normalise reversed, missing and oversized ranges', () => {
  const now = new Date(2026, 10, 7, 12).getTime();
  const reversed = activityRangeBounds('2026-11-07', '2026-11-01', now);
  assert.equal(localDayKey(reversed.start), '2026-11-01');
  assert.equal(localDayKey(reversed.end - 1), '2026-11-07');
  const missing = activityRangeBounds('', 'nonsense', now);
  assert.equal(localDayKey(missing.start), '2026-11-07');
  assert.equal(localDayKey(missing.end - 1), '2026-11-07');
  assert.equal(activityRangeGrain('hour', new Date(2026, 10, 7).getTime(), new Date(2026, 10, 8).getTime()), 'hour');
  assert.equal(activityRangeGrain('hour', new Date(2020, 0, 1).getTime(), new Date(2026, 0, 1).getTime()), 'month');
});

test('activity wall dims the days outside a chosen window', () => {
  const now = new Date(2026, 10, 7, 12).getTime();
  const days = {
    '2026-11-07': { tokens: 120, durationMs: 60_000, turns: 2, sessions: {} },
    '2026-11-06': { tokens: 80, durationMs: 30_000, turns: 1, sessions: {} },
    '2026-10-30': { tokens: 50, durationMs: 10_000, turns: 1, sessions: {} },
  };
  const bounds = activityRangeBounds('2026-11-06', '2026-11-07', now);
  const wall = activityWall(days, now, 53, bounds);
  assert.equal(wall.activeDays, 2);
  assert.equal(wall.totalTokens, 200);
  assert.equal(wall.weeks.flat().filter(cell => cell.outside === true).length > 300, true);
  const plain = activityWall(days, now, 53);
  assert.equal(plain.totalTokens, 250);
  assert.equal(plain.activeDays, 3);
  assert.equal(plain.weeks.flat().some(cell => cell.outside === true), false);
});

test('every turn keeps its whole tool chain, its files and what the model said', () => {
  const t = createTelemetry(row());
  reduceEvent(t, event('turn/start', 1, { turn: 1 }, 1_000));
  reduceEvent(t, event('user/message', 2, { source: { kind: 'user' }, content: [{ text: '上半年的统计也给你' }] }, 1_050));
  reduceEvent(t, event('assistant/message', 3, {
    message: { source: { model: 'deepseek-v4.1' }, content: [{ type: 'reasoning', text: '先看聚合模块' }, { type: 'text', text: '我先读 core.mjs' }] },
  }, 1_100));
  for (let index = 0; index < 12; index += 1) {
    reduceEvent(t, event('tool/call', 10 + index * 2, {
      callId: 'c' + index, name: 'write', arguments: JSON.stringify({ path: 'E:\\repo\\f' + (index % 2) + '.mjs' }),
    }, 1_200 + index * 10));
    reduceEvent(t, event('tool/result', 11 + index * 2, { callId: 'c' + index, message: { content: [{ text: 'ok' }] } }, 1_205 + index * 10));
  }
  reduceEvent(t, event('turn/end', 40, {}, 1_500));
  const entry = deriveEntry(row({ running: false }), t, { now: 2_000 });
  const turn = entry.turns[0];
  assert.equal(turn.chain.length, 12);
  assert.equal(turn.chainTotal, 12);
  assert.equal(turn.chain[0].path, 'E:\\repo\\f0.mjs');
  assert.equal(turn.text, '我先读 core.mjs');
  assert.equal(turn.reasoning, '先看聚合模块');
  assert.deepEqual(turn.deliverables.map(item => item.name).sort(), ['f0.mjs', 'f1.mjs']);
  assert.deepEqual(turn.deliverables.map(item => item.kind), ['changed', 'changed']);
});

test('waiting, stall and throughput signals come from the event log', () => {
  const t = createTelemetry(row());
  reduceEvent(t, event('turn/start', 1, {}, 1_000));
  reduceEvent(t, event('assistant/message', 2, {
    message: { content: [{ type: 'text', text: '先跑一遍测试' }] },
    usage: { inputTokens: 4_000, outputTokens: 1_000 },
  }, 2_000));
  reduceEvent(t, event('approval/asked', 3, {}, 3_000));
  assert.equal(t.pendingSince, 3_000);

  const waiting = deriveEntry(row(), t, { now: 63_000 });
  assert.equal(waiting.status, 'approval');
  assert.equal(waiting.waitingMs, 60_000);
  assert.equal(waiting.stalled, false);
  assert.ok(waiting.tokensPerMinute > 0);

  reduceEvent(t, event('approval/decided', 4, {}, 64_000));
  assert.equal(t.pendingSince, 0);
  assert.equal(deriveEntry(row(), t, { now: 65_000 }).waitingMs, 0);
});

test('a running tool call is only flagged once it passes the safety window', () => {
  const t = createTelemetry(row());
  reduceEvent(t, event('turn/start', 1, {}, 10_000));
  reduceEvent(t, event('tool/call', 2, { name: 'run_bash', callId: 'c1', arguments: { command: 'npm test' } }, 11_000));
  const at = ms => deriveEntry(row(), t, { now: 11_000 + ms });
  assert.equal(at(60_000).stalled, false);
  assert.equal(at(4 * 60_000).stalled, false);
  const quiet = at(STALL_AFTER_MS + 1);
  assert.equal(quiet.stalled, true);
  assert.ok(quiet.stalledMs >= STALL_AFTER_MS);
  assert.equal(quiet.stallAfterMs, STALL_AFTER_MS);
  assert.equal(isStalledEntry(quiet, 11_000 + STALL_AFTER_MS + 1), true);
  assert.equal(matchesStatus(quiet, 'stalled', 11_000 + STALL_AFTER_MS + 1), true);
  assert.equal(matchesStatus(quiet, 'live', 11_000 + STALL_AFTER_MS + 1), true);
  // the user's own window beats the default in both directions
  const impatient = deriveEntry(row(), t, { now: 11_000 + 2 * 60_000, stallAfterMs: 60_000 });
  assert.equal(impatient.stalled, true);
  assert.equal(impatient.stallAfterMs, 60_000);
  const relaxed = deriveEntry(row(), t, { now: 11_000 + 4 * 60_000, stallAfterMs: 30 * 60_000 });
  assert.equal(relaxed.stalled, false);
  assert.equal(deriveEntry(row(), t, { now: 11_000 + 31 * 60_000, stallAfterMs: 30 * 60_000 }).stalled, true);
});

test('the safety window clamps, and silence still reports once it runs out', () => {
  assert.equal(STALL_AFTER_MS, 5 * 60_000);
  assert.equal(STALL_MINUTES_DEFAULT, 5);
  assert.equal(normalizeStallMinutes(0), 5);
  assert.equal(normalizeStallMinutes(0.2), 1);
  assert.equal(normalizeStallMinutes(12.5), 12.5);
  assert.equal(normalizeStallMinutes(999), 120);
  assert.equal(normalizeStallMs(0), 5 * 60_000);
  assert.equal(normalizeStallMs(90_000), 90_000);
  assert.equal(normalizeStallMs(10 * 60 * 60 * 1000), 120 * 60_000);
  const t = createTelemetry(row());
  reduceEvent(t, event('turn/start', 1, {}, 10_000));
  reduceEvent(t, event('assistant/message', 2, { message: { content: [{ type: 'text', text: '想一下' }] } }, 10_500));
  assert.equal(deriveEntry(row(), t, { now: 10_500 + 4 * 60_000 }).stalled, false);
  const late = deriveEntry(row(), t, { now: 10_500 + 6 * 60_000 });
  assert.equal(late.stalled, true);
  // a derived record's own verdict wins over a fresh recomputation
  assert.equal(isStalledEntry({ status: 'tool', stalled: false, currentTool: { startedAt: 0 } }, 10 * 60_000), false);
  assert.equal(isStalledEntry({ status: 'tool', stalled: true }, 0), true);
});


test('status filters and sort orders narrow the board', () => {
  const entries = [
    { id: 'a', status: 'running', stalled: false, updatedAt: 300, turnTimeMs: 5_000, tokenTotal: 100, pinned: false },
    { id: 'b', status: 'approval', stalled: false, updatedAt: 200, turnTimeMs: 90_000, tokenTotal: 900, pinned: false },
    { id: 'c', status: 'done', stalled: false, updatedAt: 100, turnTimeMs: 1_000, tokenTotal: 500, pinned: false },
    { id: 'd', status: 'tool', stalled: true, updatedAt: 400, turnTimeMs: 1_000, tokenTotal: 50, pinned: false },
  ];
  const ids = list => list.map(entry => entry.id);
  assert.deepEqual(ids(filterEntries(entries, '', { status: 'live' })), ['a', 'd']);
  assert.deepEqual(ids(filterEntries(entries, '', { status: 'waiting' })), ['b']);
  assert.deepEqual(ids(filterEntries(entries, '', { status: 'stalled' })), ['d']);
  assert.deepEqual(ids(filterEntries(entries, '', { status: 'finished' })), ['c']);
  assert.deepEqual(ids(filterEntries(entries, '', { status: 'all' })), ['a', 'b', 'c', 'd']);
  assert.deepEqual(ids(sortEntries(entries, 'longest')), ['b', 'a', 'd', 'c']);
  assert.deepEqual(ids(sortEntries(entries, 'tokens')), ['b', 'c', 'a', 'd']);
  const options = filterOptions(entries, 1_000);
  assert.equal(options.statuses.find(option => option.value === 'all').count, 4);
  assert.equal(options.statuses.find(option => option.value === 'live').count, 2);
  assert.equal(options.statuses.find(option => option.value === 'stalled').count, 1);
});

test('every round keeps the event seq window a fork can cut at', () => {
  const t = createTelemetry(row());
  reduceEvent(t, event('turn/start', 0, { turn: 1 }, 1_000));
  reduceEvent(t, event('user/message', 1, { source: { kind: 'user' }, content: [{ text: '先跑测试' }] }, 1_100));
  reduceEvent(t, event('tool/call', 2, { name: 'run_code', callId: 'c1', arguments: { description: '跑一遍' } }, 1_200));
  reduceEvent(t, event('tool/result', 3, { callId: 'c1', ok: true }, 1_300));
  reduceEvent(t, event('turn/end', 4, {}, 1_400));
  reduceEvent(t, event('turn/start', 5, { turn: 2 }, 1_500));
  const entry = deriveEntry(row(), t, { now: 2_000 });
  assert.equal(entry.turns.length, 2);
  assert.equal(entry.turns[0].firstSeq, 1);
  assert.equal(entry.turns[0].lastSeq, 4);
  assert.equal(entry.turns[0].state, 'done');
  assert.equal(entry.turns[1].firstSeq, 5);
  assert.equal(entry.turns[1].lastSeq, 5);
  assert.equal(entry.turns[1].state, 'running');
});

test('a long session keeps every round it needs, with the round text intact', () => {
  const t = createTelemetry(row());
  const longPrompt = 'x'.repeat(5000);
  const longReply = 'y'.repeat(7000);
  for (let round = 1; round <= 120; round += 1) {
    reduceEvent(t, event('turn/start', round * 10, { turn: round }, round * 10_000));
    reduceEvent(t, event('user/message', round * 10 + 1, { source: { kind: 'user' }, content: [{ text: round === 1 ? longPrompt : '第 ' + round + ' 轮' }] }, round * 10_000 + 100));
    reduceEvent(t, event('assistant/message', round * 10 + 2, {
      message: {
        role: 'assistant',
        source: { provider: 'rain-wb', model: 'deepseek-v4.1-flash' },
        content: [{ type: 'reasoning', text: 'think ' + round }, { type: 'text', text: round === 1 ? longReply : '好，第 ' + round + ' 轮做完了' }],
      },
    }, round * 10_000 + 200));
    reduceEvent(t, event('turn/end', round * 10 + 3, {}, round * 10_000 + 300));
  }
  const entry = deriveEntry(row(), t, { now: 2_000_000 });
  assert.equal(MAX_TURNS, 200);
  assert.equal(entry.turns.length, 120);
  assert.equal(entry.turns[0].index, 1);
  assert.equal(entry.turns[119].index, 120);
  assert.equal(entry.turns[0].prompt.length, MAX_TURN_PROMPT);
  assert.equal(entry.turns[0].text.length, MAX_TURN_TEXT);
  assert.equal(entry.turns[1].text, '好，第 2 轮做完了');
  assert.match(entry.turns[0].reasoning, /^think 1/);
});

test('the branch forest nests forks and subagents under their rounds', () => {
  const entries = [
    { id: 'a', title: '根', updatedAt: 10 },
    { id: 'b', title: '分叉一', updatedAt: 30 },
    { id: 'c', title: '子代理', updatedAt: 20, parentId: 'a', origin: 'subagent' },
    { id: 'd', title: '再分叉', updatedAt: 40 },
    { id: 'e', title: '无关会话', updatedAt: 5 },
  ];
  const branches = {
    b: { parentId: 'a', atSeq: 10, turnIndex: 1 },
    d: { parentId: 'b', atSeq: 20, turnIndex: 2 },
  };
  const forest = branchForest(entries, branches, 'd');
  assert.equal(forest.rootId, 'a');
  assert.deepEqual(forest.path, ['a', 'b', 'd']);
  assert.deepEqual(forest.root.children.map(node => node.id), ['b', 'c']);
  assert.equal(branchFindNode(forest.root, 'd').depth, 2);
  assert.equal(branchFindNode(forest.root, 'c').kind, 'subagent');
  assert.deepEqual(branchSubtreeIds(forest.root), ['a', 'b', 'd', 'c']);
  assert.equal(forest.forks, 2);
  assert.equal(forest.subagents, 1);
  assert.equal(branchForest(entries, branches, 'e').rootId, 'e');
  assert.equal(branchForest(entries, branches, 'missing').root, null);
  // cycles degrade to a walkable chain instead of looping forever
  const cyclic = branchForest([{ id: 'x', updatedAt: 1 }, { id: 'y', updatedAt: 2 }], { x: { parentId: 'y' }, y: { parentId: 'x' } }, 'x');
  assert.deepEqual(branchSubtreeIds(cyclic.root), ['x', 'y']);
});

test('tool breakdown and the markdown report describe a whole turn', () => {
  const t = createTelemetry(row());
  reduceEvent(t, event('turn/start', 1, { turn: 1 }, 1_000));
  reduceEvent(t, event('user/message', 2, { source: { kind: 'user' }, content: [{ text: '把统计区间做成可自定义' }] }, 1_100));
  reduceEvent(t, event('assistant/message', 3, {
    message: { source: { model: 'deepseek-v4.1' }, content: [{ type: 'reasoning', text: '先看聚合' }, { type: 'text', text: '我改一下 core' }] },
  }, 1_200));
  reduceEvent(t, event('tool/call', 4, { callId: 'c1', name: 'read_file', arguments: JSON.stringify({ path: 'E:\\repo\\core.mjs' }) }, 1_300));
  reduceEvent(t, event('tool/result', 5, { callId: 'c1', message: { content: [{ text: 'ok' }] } }, 2_300));
  reduceEvent(t, event('tool/call', 6, { callId: 'c2', name: 'write', arguments: JSON.stringify({ path: 'E:\\repo\\core.mjs' }) }, 2_400));
  reduceEvent(t, event('tool/result', 7, { callId: 'c2', message: { content: [{ text: 'ok' }] } }, 3_000));
  reduceEvent(t, event('turn/end', 8, {}, 3_600));
  const entry = deriveEntry(row({ running: false }), t, { now: 4_000 });
  const breakdown = toolBreakdown(entry.turns, 5);
  assert.equal(breakdown.length, 2);
  assert.ok(breakdown[0].totalMs >= breakdown[1].totalMs);
  const md = sessionReportMarkdown(entry, { now: 5_000 });
  assert.ok(md.startsWith('# 测试会话'));
  assert.ok(md.includes('**用户指令**'));
  assert.ok(md.includes('把统计区间做成可自定义'));
  assert.ok(md.includes('我改一下 core'));
  assert.ok(md.includes('**工具链**'));
  assert.ok(md.includes('core.mjs'));
  assert.ok(md.includes('**文件改动**'));
  assert.ok(md.includes('deepseek-v4.1'));
});


test('overlapping sessions count wall-clock time once', () => {
  const at = (hour, minute = 0) => new Date(2026, 10, 7, hour, minute).getTime();
  const hour = 60 * 60 * 1000;
  const days = {
    '2026-11-07': {
      tokens: 200, durationMs: 4 * hour, turns: 2,
      spans: [[at(13), at(15)], [at(14), at(16)]],
      sessions: {
        a: { title: '会话 A', tokens: 100, durationMs: 2 * hour, turns: 1, spans: [[at(13), at(15)]] },
        b: { title: '会话 B', tokens: 100, durationMs: 2 * hour, turns: 1, spans: [[at(14), at(16)]] },
      },
    },
  };
  const view = activityRange(days, { from: '2026-11-07', to: '2026-11-07', grain: 'day' }, at(20));
  assert.equal(view.totalDurationMs, 4 * hour);
  assert.equal(view.totalBusyMs, 3 * hour);
  assert.equal(view.overlapMs, hour);
  assert.equal(view.busyEstimated, false);
  assert.equal(view.buckets[0].busyMs, 3 * hour);
  const totals = Object.fromEntries(view.sessionTotals.map(item => [item.id, item.busyMs]));
  assert.deepEqual(totals, { a: 2 * hour, b: 2 * hour });
  assert.equal(view.spans.length, 1);
});

test('span merging coalesces, clips and ignores noise', () => {
  const at = (hour, minute = 0) => new Date(2026, 10, 7, hour, minute).getTime();
  assert.deepEqual(mergeSpans([[at(14), at(16)], [at(13), at(15)]]), [[at(13), at(16)]]);
  assert.deepEqual(mergeSpans([[at(13), at(14)], [at(14), at(15)]]), [[at(13), at(15)]]);
  assert.deepEqual(mergeSpans([[at(13), at(14)], [at(15), at(16)]]).length, 2);
  assert.deepEqual(mergeSpans([[at(13), at(15)]], at(14), at(14, 30)), [[at(14), at(14, 30)]]);
  assert.deepEqual(mergeSpans([[at(15), at(13)], ['x', 3], null]), []);
  assert.equal(spanTotalMs([[at(13), at(15)], [at(14), at(16)]]), 4 * 60 * 60 * 1000);
  assert.equal(spanTotalMs(mergeSpans([[at(13), at(15)], [at(14), at(16)]])), 3 * 60 * 60 * 1000);
});

test('hour windows keep the union and legacy ledgers fall back to the sum', () => {
  const at = (hour, minute = 0) => new Date(2026, 10, 7, hour, minute).getTime();
  const hour = 60 * 60 * 1000;
  const days = {
    '2026-11-07': {
      tokens: 200, durationMs: 4 * hour, turns: 2,
      spans: [[at(13), at(15)], [at(14), at(16)]],
      hours: {
        '13': { tokens: 100, durationMs: hour, turns: 1, sessions: { a: { title: '会话 A', tokens: 100, durationMs: hour, turns: 1 } } },
        '14': { tokens: 100, durationMs: 2 * hour, turns: 1, sessions: { a: { title: '会话 A', tokens: 0, durationMs: hour, turns: 0 }, b: { title: '会话 B', tokens: 100, durationMs: hour, turns: 1 } } },
        '15': { tokens: 0, durationMs: hour, turns: 0, sessions: { b: { title: '会话 B', tokens: 0, durationMs: hour, turns: 0 } } },
      },
      sessions: {
        a: { title: '会话 A', tokens: 100, durationMs: 2 * hour, turns: 1, spans: [[at(13), at(15)]] },
        b: { title: '会话 B', tokens: 100, durationMs: 2 * hour, turns: 1, spans: [[at(14), at(16)]] },
      },
    },
  };
  const hourly = activityRange(days, { from: '2026-11-07', to: '2026-11-07', grain: 'hour' }, at(20));
  const busyHours = hourly.buckets.filter(bucket => bucket.busyMs > 0).map(bucket => bucket.label);
  assert.deepEqual(busyHours, ['13:00', '14:00', '15:00']);
  assert.equal(hourly.totalBusyMs, 3 * hour);
  // Per-session spans survive the hourly cut so the panel can draw tracks.
  assert.equal(Math.round(hourly.sessionTotals.find(item => item.id === 'a').busyMs / hour), 2);

  const legacy = { '2026-11-07': { tokens: 10, durationMs: 2 * hour, turns: 1, sessions: { a: { title: 'A', tokens: 10, durationMs: 2 * hour, turns: 1 } } } };
  const fallback = activityRange(legacy, { from: '2026-11-07', to: '2026-11-07', grain: 'day' }, at(20));
  assert.equal(fallback.totalBusyMs, 2 * hour);
  assert.equal(fallback.busyEstimated, true);
  assert.equal(fallback.overlapMs, 0);
});

test('turnDigest summarises a round without exposing the tool chain', () => {
  const turn = {
    chain: [
      { name: 'read_file', category: 'file' },
      { name: 'read_file', category: 'file' },
      { name: 'edit_file', category: 'file' },
      { name: 'run_code', category: 'code' },
      { name: 'todo_write', category: 'plan' },
    ],
    deliverables: [{ path: 'a.js' }, { path: 'b.js' }, { path: 'c.js' }],
    errors: 1,
  };
  const digest = turnDigest(turn);
  assert.equal(digest.read, undefined);
  assert.equal(digest.counts.read, 2);
  assert.equal(digest.counts.run, 1);
  assert.equal(digest.counts.plan, 1);
  // File edits and recorded changes describe the same work; take the larger.
  assert.equal(digest.counts.write, 3);
  assert.equal(digest.files, 3);
  assert.equal(digest.steps, 5);
  assert.equal(digest.summary, '改代码 3 处 · 执行 1 次 · 读文件 2 次 · 更新计划 1 次 · 失败 1 次');

  const empty = turnDigest({ chain: [], deliverables: [] });
  assert.equal(empty.summary, '');
  assert.equal(empty.counts.write, 0);
  assert.equal(turnDigest(null).summary, '');
});

test('branchSubtreeIds walks the branch a delete would take', () => {
  const entries = [
    { id: 'p', title: 'root' },
    { id: 'c1', title: 'child one', updatedAt: 2, parentId: 'p' },
    { id: 'c2', title: 'child two', updatedAt: 1, parentId: 'p' },
  ];
  const forest = branchForest(entries, { c1: { parentId: 'p' } }, 'p');
  assert.equal(forest.root.children.length, 2);
  const c1 = branchFindNode(forest.root, 'c1');
  assert.deepEqual(branchSubtreeIds(c1), ['c1']);
  assert.deepEqual(branchSubtreeIds(forest.root), ['p', 'c1', 'c2']);
  assert.deepEqual(branchSubtreeIds(null), []);
});

test('activity tokens are clipped to the picked window instead of the session total', () => {
  const started = new Date(2026, 10, 7, 22, 0, 0, 0).getTime();
  const turn = { sessionId: 'a', title: '会话A', startedAt: started, durationMs: 4 * 60 * 60 * 1000, tokens: 1000, modelTokens: { 'model-x': 1000 }, day: '2026-11-07' };
  const turns = {};
  turns['a:1:' + started] = turn;
  const session = { title: '会话A', tokens: 1000, durationMs: 0, turns: 1, calls: 1, models: { 'model-x': 1 }, modelTokens: { 'model-x': 1000 }, spans: [[started, started + 4 * 60 * 60 * 1000]] };
  const dayRecord = { tokens: 1000, durationMs: 0, turns: 1, calls: 1, models: { 'model-x': 1 }, modelTokens: { 'model-x': 1000 }, spans: session.spans, sessions: { a: session } };
  const days = { '2026-11-07': dayRecord };

  // Without the turn ledger the whole turn sits on the day it started.
  assert.equal(activityRange(days, { from: '2026-11-07', to: '2026-11-07' }).totalTokens, 1000);
  assert.equal(activityRange(days, { from: '2026-11-08', to: '2026-11-08' }).totalTokens, 0);
  // With it, each day only reports the hours that actually ran inside it.
  assert.equal(activityRange(days, { from: '2026-11-07', to: '2026-11-07', turns }).totalTokens, 500);
  assert.equal(activityRange(days, { from: '2026-11-08', to: '2026-11-08', turns }).totalTokens, 500);
  assert.equal(activityRange(days, { from: '2026-11-07', to: '2026-11-08', turns }).totalTokens, 1000);
});

test('activity statistics honour a workspace or session scope', () => {
  const started = new Date(2026, 10, 7, 9, 0, 0, 0).getTime();
  const sessionA = { title: '会话A', tokens: 700, durationMs: 1000, turns: 2, calls: 3, models: { 'model-x': 3 }, modelTokens: { 'model-x': 700 }, spans: [[started, started + 1000]] };
  const sessionB = { title: '会话B', tokens: 300, durationMs: 500, turns: 1, calls: 1, models: { 'model-y': 1 }, modelTokens: { 'model-y': 300 }, spans: [[started, started + 500]] };
  const dayRecord = {
    tokens: 1000, durationMs: 1500, turns: 3, calls: 4,
    models: { 'model-x': 3, 'model-y': 1 }, modelTokens: { 'model-x': 700, 'model-y': 300 },
    spans: [[started, started + 1000]], sessions: { a: sessionA, b: sessionB },
  };
  const days = { '2026-11-07': dayRecord };
  const all = activityRange(days, { from: '2026-11-07', to: '2026-11-07' });
  assert.equal(all.totalTokens, 1000);
  assert.equal(all.sessionTotals.length, 2);

  const onlyB = activityRange(days, { from: '2026-11-07', to: '2026-11-07', scope: new Set(['b']) });
  assert.equal(onlyB.totalTokens, 300);
  assert.equal(onlyB.totalTurns, 1);
  assert.equal(onlyB.sessionTotals.length, 1);
  assert.equal(onlyB.sessionTotals[0].title, '会话B');
  assert.deepEqual(onlyB.modelTotals.map(item => item.name), ['model-y']);

  const wallAll = activityWall(days, started + 5_000, 8);
  const wallB = activityWall(days, started + 5_000, 8, null, new Set(['b']));
  assert.equal(wallAll.totalTokens, 1000);
  assert.equal(wallB.totalTokens, 300);

  const buckets = activityBuckets(days, 'day', started + 5_000, { scope: new Set(['a']) });
  assert.equal(buckets.totalTokens, 700);
});

test('a turn that crosses midnight spreads tokens and time over both days', () => {
  const at = (day, hour) => new Date(2026, 10, day, hour).getTime();
  const hour = 60 * 60 * 1000;
  const started = at(7, 22);
  const midnight = at(8, 0);
  const ended = at(8, 2);
  const turn = { sessionId: 's1', title: '跨午夜', startedAt: started, durationMs: 4 * hour, tokens: 1000, calls: 1, models: { 'model-x': 1 }, modelTokens: { 'model-x': 1000 }, day: '2026-11-07' };
  const turns = { ['s1:1:' + started]: turn };
  const days = {
    '2026-11-07': {
      tokens: 1000, durationMs: 4 * hour, turns: 1, calls: 1, models: { 'model-x': 1 }, modelTokens: { 'model-x': 1000 },
      spans: [[started, midnight]],
      sessions: { s1: { title: '跨午夜', tokens: 1000, durationMs: 4 * hour, turns: 1, calls: 1, models: { 'model-x': 1 }, modelTokens: { 'model-x': 1000 }, spans: [[started, midnight]] } },
      hours: {
        '22': {
          tokens: 1000, durationMs: 4 * hour, turns: 1, calls: 1, models: { 'model-x': 1 }, modelTokens: { 'model-x': 1000 },
          sessions: { s1: { title: '跨午夜', tokens: 1000, durationMs: 4 * hour, turns: 1, calls: 1, models: { 'model-x': 1 }, modelTokens: { 'model-x': 1000 } } },
        },
      },
    },
    '2026-11-08': {
      tokens: 0, durationMs: 0, turns: 0, calls: 0, models: {}, modelTokens: {},
      spans: [[midnight, ended]],
      sessions: { s1: { title: '跨午夜', tokens: 0, durationMs: 0, turns: 0, calls: 0, models: {}, modelTokens: {}, spans: [[midnight, ended]] } },
    },
  };
  const now = at(8, 12);
  const first = activityRange(days, { from: '2026-11-07', to: '2026-11-07', grain: 'hour', turns }, now);
  const second = activityRange(days, { from: '2026-11-08', to: '2026-11-08', grain: 'hour', turns }, now);
  for (const view of [first, second]) {
    assert.equal(view.totalTokens, 500);
    assert.equal(view.totalDurationMs, 2 * hour);
    assert.equal(view.totalBusyMs, 2 * hour);
    assert.equal(view.overlapMs, 0);
    assert.equal(view.totalModelTokens, 500);
    const session = view.sessionTotals.find(item => item.id === 's1');
    assert.equal(session.tokens, 500);
    assert.equal(session.durationMs, 2 * hour);
    assert.equal(session.busyMs, 2 * hour);
  }
  assert.deepEqual(first.buckets.filter(bucket => bucket.tokens > 0).map(bucket => [bucket.label, bucket.tokens, bucket.durationMs, bucket.busyMs]), [
    ['22:00', 250, hour, hour],
    ['23:00', 250, hour, hour],
  ]);
  assert.deepEqual(second.buckets.filter(bucket => bucket.tokens > 0).map(bucket => [bucket.label, bucket.tokens, bucket.durationMs, bucket.busyMs]), [
    ['00:00', 250, hour, hour],
    ['01:00', 250, hour, hour],
  ]);

  const both = activityRange(days, { from: '2026-11-07', to: '2026-11-08', grain: 'day', turns }, now);
  assert.equal(both.totalTokens, 1000);
  assert.equal(both.totalDurationMs, 4 * hour);
  assert.equal(both.totalBusyMs, 4 * hour);
  assert.equal(both.overlapMs, 0);
  assert.equal(both.totalTurns, 1);

  const today = activityBuckets(days, 'today', now, { turns });
  assert.equal(today.totalTokens, 500);
  assert.equal(today.totalDurationMs, 2 * hour);
  assert.equal(today.totalBusyMs, 2 * hour);
  assert.equal(today.overlapMs, 0);

  const wall = activityWall(days, now, 8, null, null, turns);
  const cells = wall.weeks.flat().filter(cell => cell.key === '2026-11-07' || cell.key === '2026-11-08');
  assert.deepEqual(cells.map(cell => [cell.key, cell.tokens, cell.durationMs, cell.busyMs]), [
    ['2026-11-07', 500, 2 * hour, 2 * hour],
    ['2026-11-08', 500, 2 * hour, 2 * hour],
  ]);
  assert.equal(wall.activeDays, 2);
  assert.equal(wall.totalTokens, 1000);
});

test('custom week and month ranges clip turn shares to the requested dates', () => {
  const at = (day, hour) => new Date(2026, 10, day, hour).getTime();
  const hour = 60 * 60 * 1000;
  const days = {};
  const turns = {};
  const dayBucket = key => {
    if (days[key] === undefined) days[key] = { tokens: 0, durationMs: 0, turns: 0, calls: 0, models: {}, modelTokens: {}, spans: [], sessions: {} };
    return days[key];
  };
  const sessionOf = (bucket, id) => {
    if (bucket.sessions[id] === undefined) bucket.sessions[id] = { title: id, tokens: 0, durationMs: 0, turns: 0, calls: 0, models: {}, modelTokens: {}, spans: [] };
    return bucket.sessions[id];
  };
  const addTurn = (id, startedAt, durationMs, tokens) => {
    turns[id + ':1:' + startedAt] = { sessionId: id, title: id, startedAt, durationMs, tokens, calls: 1, models: { m: 1 }, modelTokens: { m: tokens }, day: localDayKey(startedAt) };
    const origin = dayBucket(localDayKey(startedAt));
    const session = sessionOf(origin, id);
    for (const target of [origin, session]) {
      target.tokens += tokens;
      target.durationMs += durationMs;
      target.turns += 1;
      target.calls += 1;
      target.models.m = (target.models.m || 0) + 1;
      target.modelTokens.m = (target.modelTokens.m || 0) + tokens;
    }
    const end = startedAt + durationMs;
    let cursor = new Date(startedAt);
    cursor.setHours(0, 0, 0, 0);
    for (let guard = 0; guard < 10 && cursor.getTime() < end; guard += 1) {
      const next = new Date(cursor);
      next.setDate(next.getDate() + 1);
      const from = Math.max(startedAt, cursor.getTime());
      const to = Math.min(end, next.getTime());
      if (to > from) {
        const bucket = dayBucket(localDayKey(cursor.getTime()));
        bucket.spans.push([from, to]);
        sessionOf(bucket, id).spans.push([from, to]);
      }
      cursor = next;
    }
  };

  addTurn('a', at(2, 23), 4 * hour, 1000);  // ends Tuesday 03:00, entirely before the range
  addTurn('b', at(3, 23), 4 * hour, 1000);  // Tuesday 23:00 → Wednesday 03:00
  addTurn('c', at(6, 22), 4 * hour, 1000);  // Friday 22:00 → Saturday 02:00
  addTurn('d', at(4, 12), hour, 400);       // inside Wednesday
  const week = activityRange(days, { from: '2026-11-04', to: '2026-11-06', grain: 'week', turns }, at(9, 12));
  assert.equal(week.grain, 'week');
  assert.equal(week.totalTokens, 750 + 500 + 400);
  assert.equal(week.totalModelTokens, 750 + 500 + 400);
  assert.equal(week.totalDurationMs, 3 * hour + 2 * hour + hour);
  assert.equal(week.totalBusyMs, 3 * hour + 2 * hour + hour);
  assert.equal(week.overlapMs, 0);
  assert.equal(week.totalTurns, 2);
  assert.deepEqual(week.sessionTotals.map(item => item.id).sort(), ['b', 'c', 'd']);
  assert.equal(week.sessionTotals.find(item => item.id === 'b').tokens, 750);
  assert.equal(week.sessionTotals.find(item => item.id === 'c').tokens, 500);

  addTurn('e', at(2, 10), hour, 500);       // earlier in the same month, outside the chosen day
  addTurn('f', at(11, 23), 4 * hour, 2600); // Wednesday 23:00 → Thursday 03:00
  addTurn('g', at(12, 23), 4 * hour, 1000); // Thursday 23:00 → Friday 03:00
  const month = activityRange(days, { from: '2026-11-12', to: '2026-11-12', grain: 'month', turns }, at(9, 12));
  assert.equal(month.grain, 'month');
  assert.equal(month.totalTokens, 1950 + 250);
  assert.equal(month.totalDurationMs, 3 * hour + hour);
  assert.equal(month.totalBusyMs, 3 * hour + hour);
  assert.equal(month.overlapMs, 0);
  assert.deepEqual(month.sessionTotals.map(item => item.id).sort(), ['f', 'g']);
});

test('links ordinary forks through the forkLineage projection, not parentId', () => {
  // DSH keeps ordinary forks out of parentId; the branch facts arrive in the row's
  // projection values. The tree has to follow that link or the panel shows nothing.
  const root = row({ id: 'a', title: '根会话', updatedAt: 3_000 });
  const fork = row({
    id: 'b',
    title: '分叉副本',
    origin: 'fork',
    parentId: undefined,
    projectionValues: { forkLineage: { origin: 'fork', sourceSessionId: 'a' } },
    updatedAt: 2_000,
  });
  const child = row({ id: 'c', title: '子代理', origin: 'subagent', parentId: 'a', updatedAt: 1_000 });
  const entries = [root, fork, child];

  const forest = branchForest(entries, {}, 'a');
  assert.equal(forest.rootId, 'a');
  // Children of the root are ordered newest first: the fork, then the subagent.
  assert.deepEqual(branchSubtreeIds(forest.root), ['a', 'b', 'c']);
  assert.equal(branchFindNode(forest.root, 'b').kind, 'fork');
  assert.equal(branchFindNode(forest.root, 'c').kind, 'subagent');

  const fromFork = branchForest(entries, {}, 'b');
  assert.equal(fromFork.rootId, 'a');
  assert.equal(branchFindNode(fromFork.root, 'b').depth, 1);
  assert.equal(branchFindNode(fromFork.root, 'b').current, true);

  const standalone = branchForest([row({ id: 'solo' })], {}, 'solo');
  assert.equal(standalone.total, 1);
  assert.equal(standalone.root.kind, 'root');
  assert.equal(forest.total, 3);
});

test('a derived entry carries the session its fork was cut from', () => {
  const telemetry = createTelemetry();
  const plain = deriveEntry(row({ id: 'p' }), telemetry, { now: Date.now() });
  assert.equal(plain.forkSource, '');

  const forked = deriveEntry(row({
    id: 'f',
    origin: 'fork',
    projectionValues: { forkLineage: { origin: 'fork', sourceSessionId: 'p' } },
  }), createTelemetry(), { now: Date.now() });
  assert.equal(forked.forkSource, 'p');
  assert.equal(forked.origin, 'fork');
});


test('split grids choose a readable column count and can be fixed', () => {
  assert.equal(splitColumns(1), 1);
  assert.equal(splitColumns(2), 2);
  assert.equal(splitColumns(3), 3);
  assert.equal(splitColumns(4), 2);
  assert.equal(splitColumns(5), 3);
  assert.equal(splitColumns(6, 2), 2);
  assert.equal(splitColumns(6, 3), 3);
  assert.equal(splitColumns(0), 1);
});

test('split presets keep their custom row ratios', () => {
  const twoRows = normalizeSplitPreset({ id: 'two', name: '两行', columns: 2, rows: [0.65, 0.35] });
  assert.deepEqual(twoRows.rows, [0.65, 0.35]);
  const stack = normalizeSplitPreset({ id: 'builtin-stack', name: '上下两行', columns: 2, rows: [0.5, 0.5] });
  assert.deepEqual(stack.rows, [0.5, 0.5]);
  assert.deepEqual(normalizeSplitPreset({ id: 'empty', name: '空', columns: 2, rows: [] }).rows, []);
  assert.deepEqual(normalizeSplitPreset({ id: 'bad', name: '坏', columns: 2, rows: [0, 1] }).rows, [], 'zero shares stay rejected');
  assert.deepEqual(normalizeSplitPreset({ id: 'long', name: '过长', columns: 2, rows: [1, 1, 1, 1, 1, 1, 1] }).rows, [], 'more than six rows stay rejected');
});

test('pinned order moves one item without disturbing the rest', () => {
  assert.deepEqual(moveInList(['a', 'b', 'c'], 'c', 0), ['c', 'a', 'b']);
  assert.deepEqual(moveInList(['a', 'b', 'c'], 'b', 2), ['a', 'c', 'b']);
  assert.deepEqual(moveInList(['a', 'b'], 'x', 1), ['a', 'b']);
});

test('session marks use two CJK characters or two Latin initials', () => {
  assert.equal(sessionMark('登录页改造'), '登录');
  assert.equal(sessionMark('Payment retries'), 'PR');
  assert.equal(sessionMark(''), '会话');
});

test('archive policy defaults to a protected month both ways and clamps bad input', () => {
  assert.deepEqual(normalizeArchivePolicy(undefined), { enabled: true, archiveAfterDays: 30, deleteAfterDays: 30, protectPinned: true });
  assert.deepEqual(normalizeArchivePolicy({ archiveAfterDays: 0, deleteAfterDays: 9999, enabled: false, protectPinned: false }), {
    enabled: false, archiveAfterDays: 30, deleteAfterDays: 3650, protectPinned: false,
  });
  assert.equal(normalizeArchivePolicy({ archiveAfterDays: 2.6 }).archiveAfterDays, 3);
});

test('archive candidates skip running, blank, archived, protected and pinned sessions', () => {
  const now = 90 * 24 * 60 * 60 * 1000;
  const old = now - 40 * 24 * 60 * 60 * 1000;
  const entries = [
    { id: 'old', updatedAt: old },
    { id: 'fresh', updatedAt: now - 1000 },
    { id: 'running', updatedAt: old, running: true },
    { id: 'blank', updatedAt: old, blank: true },
    { id: 'archived', updatedAt: old, archived: true },
    { id: 'protected', updatedAt: old },
    { id: 'pinned', updatedAt: old, pinned: true },
  ];
  assert.deepEqual(archiveCandidates(entries, { archiveAfterDays: 30 }, now, { protected: ['protected'] }).map(entry => entry.id), ['old']);
  assert.deepEqual(archiveCandidates(entries, { archiveAfterDays: 30, protectPinned: false }, now, { protected: ['protected'] }).map(entry => entry.id), ['old', 'pinned']);
});

test('delete candidates need an archive stamp older than the retention window', () => {
  const now = 90 * 24 * 60 * 60 * 1000;
  const old = now - 40 * 24 * 60 * 60 * 1000;
  const entries = [{ id: 'old' }, { id: 'new' }, { id: 'protected' }];
  const stamps = { old, new: now - 1000, protected: old };
  assert.deepEqual(deleteCandidates(entries, stamps, { deleteAfterDays: 30 }, now, { protected: ['protected'] }).map(entry => entry.id), ['old']);
  // An archived row always projects pinned:false, so the purge rule has to read
  // the stored pin list to honour "固定会话自动受保护".
  const pinnedRows = [{ id: 'pinned-away' }, { id: 'plain' }];
  const pinnedStamps = { 'pinned-away': old, plain: old };
  assert.deepEqual(deleteCandidates(pinnedRows, pinnedStamps, { deleteAfterDays: 30 }, now, { pinned: ['pinned-away'] }).map(entry => entry.id), ['plain']);
});

test('an apply_patch round shows its files and line diff without inverse edits', () => {
  // apply_patch carries its paths inside the patch body, so the round's file
  // diff must parse the blocks. File restoration itself belongs to private git.
  const update = [
    '*** Begin Patch',
    '*** Update File: src/a.txt',
    '@@ -1 +1 @@',
    '-old line',
    '+new line',
    '*** End Patch',
  ].join('\n');
  const args = JSON.stringify({ patch: update });
  assert.deepEqual(toolChangeSummaries('apply_patch', args), [
    { tool: 'apply_patch', path: 'src/a.txt', kind: 'patch', added: 1, removed: 1 },
  ]);
  const records = [
    { type: 'tool/call', seq: 1, data: { name: 'read_file', callId: 'c0', arguments: JSON.stringify({ path: 'src/a.txt' }) } },
    { type: 'tool/result', seq: 2, data: { callId: 'c0', message: { content: [{ type: 'text', text: '<content>\n1: old line\n(End of file - total 1 lines)\n</content>' }] } } },
    { type: 'tool/call', seq: 3, data: { name: 'apply_patch', callId: 'c1', arguments: args } },
    { type: 'tool/result', seq: 4, data: { callId: 'c1', message: { content: [{ type: 'text', text: 'Done!' }] } } },
  ];
  const log = collectRoundChanges(records, { turn: 1 });
  assert.equal(log.changes.length, 1);
  const change = log.changes[0];
  assert.equal(change.path, 'src/a.txt');
  assert.equal(change.kind, 'patch');
  assert.equal(change.added, 1);
  assert.equal(change.removed, 1);
  assert.equal(Object.hasOwn(change, 'invert'), false, 'display diffs no longer carry reverse-edit instructions');
  assert.equal(Object.hasOwn(change, 'invertible'), false);

  // A created file still shows its content even though an add block has no `@@`.
  const add = ['*** Begin Patch', '*** Add File: src/new.txt', '+first', '+second', '*** End Patch'].join('\n');
  assert.deepEqual(toolChangeSummaries('apply_patch', JSON.stringify({ patch: add })), [
    { tool: 'apply_patch', path: 'src/new.txt', kind: 'add', added: 2, removed: 0 },
  ]);
  const created = collectRoundChanges([
    { type: 'tool/call', seq: 1, data: { name: 'apply_patch', callId: 'c1', arguments: JSON.stringify({ patch: add }) } },
    { type: 'tool/result', seq: 2, data: { callId: 'c1', message: { content: [{ type: 'text', text: 'Done!' }] } } },
  ], { turn: 1 });
  assert.equal(created.changes.length, 1);
  assert.equal(created.changes[0].newText, 'first\nsecond');
  assert.equal(Object.hasOwn(created.changes[0], 'invert'), false);
});

test('a token count just under a million does not read as 1000k', () => {
  assert.equal(formatTokens(999_499), '999k');
  assert.equal(formatTokens(999_500), '1M');
  assert.equal(formatTokens(999_999), '1M');
  assert.equal(formatTokens(1_000_000), '1M');
});

test('conversation tree keeps only human prompts and each completed turn\'s final reply', () => {
  const records = [
    { type: 'turn/start', seq: 1, data: { turn: 1 } },
    { type: 'user/message', seq: 2, data: { source: { kind: 'user' }, content: [{ type: 'text', text: 'first question' }] } },
    { type: 'assistant/message', seq: 3, data: { message: { source: { model: 'm' }, content: [{ type: 'reasoning', text: 'hidden thought' }, { type: 'text', text: 'working on it' }] } } },
    { type: 'tool/call', seq: 4, data: { name: 'read', arguments: { path: 'src/a.js' } } },
    { type: 'tool/result', seq: 5, data: { callId: 'x', message: { content: [] } } },
    { type: 'assistant/message', seq: 6, data: { message: { content: [{ type: 'text', text: '' }] } } },
    { type: 'assistant/message', seq: 7, data: { message: { source: { model: 'm' }, content: [{ type: 'reasoning', text: 'still private' }, { type: 'text', text: 'final answer' }] } } },
    { type: 'tool/call', seq: 8, data: { name: 'run_bash', arguments: { command: 'echo done' } } },
    { type: 'turn/end', seq: 9, data: { turn: 1 } },
    // A second human prompt in the same turn (steering) is still a user message.
    { type: 'user/message', seq: 10, data: { source: { kind: 'user' }, content: [{ type: 'text', text: 'also check this' }] } },
    { type: 'turn/end', seq: 11, data: { turn: 1 } },
    // An unfinished turn buffers its assistant text until turn/end.
    { type: 'turn/start', seq: 12, data: { turn: 2 } },
    { type: 'user/message', seq: 13, data: { source: { kind: 'user' }, content: [{ type: 'text', text: 'second question' }] } },
    { type: 'assistant/message', seq: 14, data: { message: { content: [{ type: 'text', text: 'draft not final' }] } } },
  ];
  const nodes = collectConversationNodes(records, { sessionId: 'a' });
  assert.deepEqual(nodes.map(node => [node.id, node.role, node.preview]), [
    ['a:2', 'user', 'first question'],
    ['a:7', 'assistant', 'final answer'],
    ['a:10', 'user', 'also check this'],
    ['a:13', 'user', 'second question'],
  ]);
  assert.equal(nodes[1].model, 'm');
  assert.equal(nodes[1].turn, 1);
  assert.ok(nodes.every(node => node.role !== 'tool'));
  assert.ok(nodes.every(node => !node.text.includes('private') && !node.text.includes('hidden thought') && !node.text.includes('working on it')));
  // Once committed, the next turn/end for the same turn cannot duplicate it.
  const ended = collectConversationNodes(records.concat([
    { type: 'assistant/message', seq: 15, data: { message: { content: [{ type: 'text', text: 'second answer' }] } } },
    { type: 'turn/end', seq: 16, data: { turn: 2 } },
  ]), { sessionId: 'a' });
  assert.deepEqual(ended.slice(-2).map(node => [node.role, node.preview]), [['user', 'second question'], ['assistant', 'second answer']]);
});

test('a tail refresh replaces the cached final reply for a turn instead of adding a second one', () => {
  const old = [
    { id: 'a:2', sessionId: 'a', seq: 2, turn: 1, role: 'user', text: 'q', preview: 'q' },
    { id: 'a:3', sessionId: 'a', seq: 3, turn: 1, role: 'assistant', text: 'old cached reply', preview: 'old cached reply' },
    { id: 'a:4', sessionId: 'a', seq: 4, turn: 2, role: 'user', text: 'q2', preview: 'q2' },
  ];
  const merged = mergeConversationNodes(old, [
    { id: 'a:3', sessionId: 'a', seq: 3, turn: 1, role: 'assistant', text: 'corrected reply', preview: 'corrected reply' },
    { id: 'a:5', sessionId: 'a', seq: 5, turn: 1, role: 'assistant', text: 'newest reply', preview: 'newest reply' },
    { id: 'a:6', sessionId: 'a', seq: 6, turn: 2, role: 'user', text: 'steer', preview: 'steer' },
  ]);
  assert.deepEqual(merged.map(node => node.id), ['a:2', 'a:4', 'a:5', 'a:6']);
  assert.equal(merged.find(node => node.id === 'a:5').text, 'newest reply');
});

test('only rewind links participate in returning to the old branch', () => {
  const branches = {
    child: { parentId: 'old', atSeq: 7, turnIndex: 2, kind: 'rewind' },
    forked: { parentId: 'old', atSeq: 7, turnIndex: 2 },
  };
  assert.equal(rewindNeighbor(branches, 'child').role, 'child');
  assert.equal(rewindNeighbor(branches, 'child').otherId, 'old');
  assert.equal(rewindNeighbor(branches, 'old').role, 'parent');
  assert.equal(rewindNeighbor(branches, 'old').otherId, 'child');
  assert.equal(rewindNeighbor(branches, 'forked'), null);
  assert.equal(rewindNeighbor(branches, 'missing'), null);
});

test('forked DSH sessions share one ancestry and split at the cut entry', () => {
  const base = [
    { id: 'root:2', sessionId: 'root', seq: 2, turn: 1, role: 'user', text: 'q1', preview: 'q1' },
    { id: 'root:3', sessionId: 'root', seq: 3, turn: 1, role: 'assistant', text: 'a1', preview: 'a1' },
    { id: 'root:4', sessionId: 'root', seq: 4, turn: 2, role: 'user', text: 'q2 old', preview: 'q2 old' },
    { id: 'root:5', sessionId: 'root', seq: 5, turn: 2, role: 'assistant', text: 'a2 old', preview: 'a2 old' },
  ];
  const childInherited = base.slice(0, 2).map(node => ({ ...node, id: 'child:' + node.seq, sessionId: 'child' }));
  const childNew = [
    ...childInherited,
    { id: 'child:4', sessionId: 'child', seq: 4, turn: 2, role: 'user', text: 'q2 new', preview: 'q2 new' },
    { id: 'child:5', sessionId: 'child', seq: 5, turn: 2, role: 'assistant', text: 'a2 new', preview: 'a2 new' },
  ];
  const tree = buildConversationTree({
    sessions: [{ id: 'root', title: 'Root', nodes: base }, { id: 'child', title: 'Child', nodes: childNew }],
    branches: { child: { parentId: 'root', atSeq: 3, turnIndex: 1 } }, currentId: 'child', labels: { 'root:2': 'start' },
  });
  assert.equal(tree.roots.length, 1);
  const first = tree.roots[0];
  assert.equal(first.text, 'q1');
  assert.equal(first.label, 'start');
  assert.equal(first.children.length, 1);
  const cut = first.children[0];
  assert.equal(cut.id, 'root:3');
  assert.deepEqual(cut.children.map(node => node.text).sort(), ['q2 new', 'q2 old']);
  assert.ok(!tree.activePath.includes('root:4') && tree.activePath.includes('child:4') && tree.activePath.includes('child:5'));
  assert.deepEqual(tree.activePath, ['root:2', 'root:3', 'child:4', 'child:5']);
  assert.equal(tree.totalNodes, 6, 'inherited child prefix is not duplicated: 4 root entries + 2 child entries');
  assert.equal(tree.leafId, 'child:5');

  const flat = flattenPiTree(tree, {});
  assert.equal(flat.rows.length, 6);
  assert.ok(flat.rows.find(row => row.id === 'child:4').prefix.includes('├─'));
  assert.ok(flat.rows.find(row => row.id === 'child:5').prefix.includes('└─'));
  const ids = flat.rows.map(row => row.id);
  assert.ok(ids.indexOf('child:4') < ids.indexOf('root:4'), 'active branch is displayed before the abandoned branch');
  const noTools = flattenPiTree(tree, { filter: 'user-only', query: 'q2' });
  assert.deepEqual(noTools.rows.map(row => row.node.text), ['q2 new', 'q2 old']);
  const labeled = flattenPiTree(tree, { filter: 'labeled-only' });
  assert.deepEqual(labeled.rows.map(row => row.id), ['root:2']);
  assert.equal(flattenPiTree(tree, { folded: ['root:3'] }).rows.some(row => row.id === 'child:4'), false);
  // A child fork with no new entries still appears as an explicit branch marker.
  const empty = buildConversationTree({
    sessions: [{ id: 'root', nodes: base }, { id: 'fresh', nodes: [] }],
    branches: { fresh: { parentId: 'root', atSeq: 3, turnIndex: 1 } }, currentId: 'fresh',
  });
  assert.ok(flattenPiTree(empty).rows.some(row => row.node.role === 'pending' && row.node.sessionId === 'fresh'));
});

test('split track ratios survive a pane-count change and never collapse a pane', () => {
  // A list for another pane count is discarded, not squeezed into the new grid.
  assert.deepEqual(normalizeSplitRatios([0.5, 0.5, 0.5], 2), [0.5, 0.5]);
  assert.deepEqual(normalizeSplitRatios([], 3), [1 / 3, 1 / 3, 1 / 3]);
  assert.deepEqual(normalizeSplitRatios([2, 6], 2), [0.25, 0.75]);
  assert.deepEqual(normalizeSplitRatios([0, 1], 2), [0.5, 0.5]);
  assert.deepEqual(normalizeSplitRatios([1], 1), [1]);

  const dragged = resizeSplitRatios([0.4, 0.3, 0.3], 3, 0, 0.1);
  assert.equal(Math.round(dragged[0] * 100) / 100, 0.5);
  assert.equal(Math.round(dragged[1] * 100) / 100, 0.2);
  assert.equal(dragged[2], 0.3);
  // The pair keeps its combined share, and neither side can reach zero.
  const squeezed = resizeSplitRatios([0.5, 0.5], 2, 0, 5);
  assert.equal(squeezed[1], 0.12);
  assert.equal(squeezed[0], 0.88);
  assert.equal(squeezed[0] + squeezed[1], 1);
  // A divider at the edge, or a stale index, changes nothing.
  assert.deepEqual(resizeSplitRatios([0.5, 0.5], 2, 1, 0.2), [0.5, 0.5]);
  assert.deepEqual(resizeSplitRatios([0.5, 0.5], 2, -1, 0.2), [0.5, 0.5]);
  assert.equal(splitRatiosAreEven([], 2), true);
  assert.equal(splitRatiosAreEven([0.5, 0.5], 2), true);
  assert.equal(splitRatiosAreEven([0.7, 0.3], 2), false);
});
