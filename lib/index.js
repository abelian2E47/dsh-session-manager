/**
 * Host entry for dsh-session-manager.
 *
 * Exposes authenticated maintenance routes for deleting archived session logs
 * and for the isolated per-workspace git snapshots. Snapshot repositories live
 * outside the user's workspace; enabling a workspace records a baseline and
 * every finished turn with file changes is committed once. Restores create a
 * backup commit first and never change the conversation.
 */
import { rm } from 'node:fs/promises';
import { basename, dirname } from 'node:path';
import { GitSnapshotError, GitSnapshots } from './git-snapshots.js';

const DELETE_PATH = '/api/session-manager.delete';
const GIT_PATH = '/api/session-manager.git';
const MAX_DELETE = 50;

export const name = 'session-manager';
export const inject = ['connection'];

function connectionOf(ctx) {
  return Reflect.get(ctx, 'connection');
}

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}

function uniqueIds(value) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter(id => typeof id === 'string' && id.length > 0 && id.length < 256))].slice(0, MAX_DELETE);
}

function service(ctx, key) {
  // Cordis rc.4 checks declared injections on direct property access.
  // These services are optional: use its context-scoped optional lookup
  // without making host activation depend on all maintenance services.
  const reflect = ctx.reflect;
  if (typeof reflect?.get === 'function') return reflect.get(key);
  try {
    const direct = Reflect.get(ctx, key);
    if (direct !== undefined && direct !== null) return direct;
  } catch (error) {
    if (error?.message !== 'cannot get property "' + key + '" without inject'
        && error?.message !== 'cannot get required service "' + key + '" in inactive context') throw error;
  }
  return typeof ctx.get === 'function' ? ctx.get(key) : undefined;
}

async function deleteOne(ctx, id, archived) {
  if (!archived.has(id)) throw new Error('只能删除已归档的会话');
  const persistence = service(ctx, 'sessionPersistence');
  if (persistence === undefined || typeof persistence.list !== 'function') throw new Error('宿主未提供会话持久化服务');
  const snapshots = await persistence.list();
  const snapshot = (Array.isArray(snapshots) ? snapshots : []).find(item => item?.header?.id === id);
  if (snapshot === undefined) throw new Error('找不到会话日志');
  const logPath = snapshot.location?.path;
  if (typeof logPath !== 'string' || logPath === '') throw new Error('会话没有可删除的文件路径');
  const directory = dirname(logPath);
  const folder = basename(directory);
  const normalized = id.startsWith('session-') ? id.slice('session-'.length) : id;
  if (!folder.includes(id) && !folder.includes(normalized)) throw new Error('无法确认会话目录，已拒绝删除');
  if (basename(logPath).includes('session') !== true) throw new Error('会话日志文件名不符合预期，已拒绝删除');
  const registry = service(ctx, 'workspaceRegistry');
  let unarchived = false;
  if (registry !== undefined && typeof registry.unarchiveSession === 'function') {
    await registry.unarchiveSession(id);
    unarchived = true;
  }
  try {
    await rm(directory, { recursive: true, force: true, maxRetries: 2, retryDelay: 100 });
  } catch (error) {
    if (unarchived && registry !== undefined && typeof registry.archiveSession === 'function') {
      await registry.archiveSession(id, { stopActivity: true }).catch(() => {});
    }
    throw error;
  }
  return id;
}

async function handleDelete(ctx, request) {
  let payload;
  try {
    payload = await request.json();
  } catch {
    return json(400, { error: '请求体不是有效 JSON' });
  }
  const ids = uniqueIds(payload?.ids);
  if (ids.length === 0) return json(400, { error: '没有要删除的会话' });
  const deletion = await deleteArchivedSessions(ctx, ids);
  return json(200, deletion);
}

async function deleteArchivedSessions(ctx, ids) {
  const registry = service(ctx, 'workspaceRegistry');
  const archived = new Set(Array.isArray(registry?.archivedSessionIds) ? registry.archivedSessionIds : []);
  const deleted = [];
  const failed = [];
  for (const id of ids) {
    try {
      await deleteOne(ctx, id, archived);
      deleted.push(id);
    } catch (error) {
      failed.push({ id, error: error instanceof Error ? error.message : String(error) });
    }
  }
  return { deleted, failed };
}

/**
 * Resolve a workspace only through host-owned records. The browser names a
 * registered workspace id or a session id; it never supplies a filesystem path
 * to check out snapshots into.
 */
async function workspacePathFor(ctx, payload) {
  const registry = service(ctx, 'workspaceRegistry');
  if (typeof payload.workspaceId === 'string' && payload.workspaceId !== '') {
    if (registry === undefined || typeof registry.get !== 'function') {
      throw new GitSnapshotError('宿主没有提供工作区登记表', 'no-workspace-registry', 503);
    }
    const workspace = registry.get(payload.workspaceId);
    if (!workspace || typeof workspace.path !== 'string' || workspace.path === '') {
      throw new GitSnapshotError('找不到这个工作区', 'unknown-workspace', 404);
    }
    return workspace.path;
  }
  if (typeof payload.sessionId === 'string' && payload.sessionId !== '') {
    if (registry !== undefined && typeof registry.list === 'function') {
      try {
        for (const workspace of registry.list()) {
          if (Array.isArray(workspace.sessionIds) && workspace.sessionIds.includes(payload.sessionId)) return workspace.path;
        }
      } catch { /* fall through to the persisted session header */ }
    }
    const persistence = service(ctx, 'sessionPersistence');
    if (persistence !== undefined && typeof persistence.list === 'function') {
      const snapshots = await persistence.list();
      const snapshot = (Array.isArray(snapshots) ? snapshots : []).find(item => item?.header?.id === payload.sessionId);
      const cwd = snapshot?.header?.cwd;
      if (typeof cwd === 'string' && cwd !== '') return cwd;
    }
    throw new GitSnapshotError('找不到这个会话所在的工作区', 'unknown-workspace', 404);
  }
  throw new GitSnapshotError('缺少工作区或会话标识', 'bad-request', 400);
}

async function handleGit(ctx, snapshots, request) {
  let payload;
  try {
    payload = await request.json();
  } catch {
    return json(400, { error: '请求体不是有效 JSON' });
  }
  if (!payload || typeof payload !== 'object') return json(400, { error: '请求体不是有效 JSON' });
  try {
    const workspacePath = await workspacePathFor(ctx, payload);
    switch (payload.action) {
      case 'status':
        return json(200, await snapshots.status(workspacePath));
      case 'enable':
        return json(200, await snapshots.enable(workspacePath));
      case 'disable':
        return json(200, await snapshots.disable(workspacePath));
      case 'tree':
        return json(200, await snapshots.listCommits(workspacePath, { limit: payload.limit }));
      case 'commit':
        return json(200, await snapshots.getCommit(workspacePath, payload.commit));
      case 'restore':
        return json(200, await snapshots.restore(workspacePath, payload.commit));
      default:
        return json(400, { error: '未知的 Git 快照操作' });
    }
  } catch (error) {
    const status = error instanceof GitSnapshotError ? error.statusCode : 500;
    const message = error instanceof Error ? error.message : String(error);
    return json(status, { error: message, code: error instanceof GitSnapshotError ? error.code : 'git-error' });
  }
}

export function apply(ctx, config = {}) {
  const options = config && typeof config === 'object' ? config : {};
  const snapshots = new GitSnapshots({
    baseDir: typeof options.gitBaseDir === 'string' ? options.gitBaseDir : undefined,
    git: typeof options.gitPath === 'string' ? options.gitPath : undefined,
  });
  const connection = connectionOf(ctx);
  const disposers = [];
  if (connection !== undefined && connection.fetch !== undefined && typeof connection.fetch.register === 'function') {
    disposers.push(connection.fetch.register({
      path: DELETE_PATH,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: request => handleDelete(ctx, request),
    }));
    disposers.push(connection.fetch.register({
      path: GIT_PATH,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: request => handleGit(ctx, snapshots, request),
    }));
  }
  const offs = [];
  const recordSessionTurn = async (session, rawTurn) => {
    try {
      const turn = Math.floor(Number(rawTurn));
      if (!Number.isSafeInteger(turn) || turn <= 0) return;
      const sessionId = String(session?.id || '');
      if (sessionId === '') return;
      let cwd = session?.header?.cwd;
      try {
        const current = service(ctx, 'workingDirectory')?.get?.(session);
        if (typeof current === 'string' && current !== '') cwd = current;
      } catch {
        // The persisted header still identifies the workspace on hosts where
        // the optional current-directory provider is absent or not ready.
      }
      if (typeof cwd !== 'string' || cwd === '') return;
      const result = await snapshots.recordTurn({ cwd, sessionId, turn });
      if (result?.committed === true) ctx.logger?.info?.('session-manager: private snapshot ' + result.short + ' for turn ' + turn);
    } catch (error) {
      // A secondary snapshot must never take down a live session or its host.
      try { ctx.logger?.warn?.('session-manager: private snapshot failed: ' + (error instanceof Error ? error.message : String(error))); } catch {}
    }
  };
  if (typeof ctx.on === 'function') {
    // Capture before the agent loop can start another turn, and keep turn/end
    // as a fallback for hosts/flows that do not emit the stopping hook.
    offs.push(ctx.on('agent/turn-stopping', async payload => {
      await recordSessionTurn(payload?.agent?.session, payload?.turn);
    }));
    offs.push(ctx.on('session/event', (session, event) => {
      if (!event || event.type !== 'turn/end') return;
      return recordSessionTurn(session, event.data?.turn);
    }));
  }
  if (typeof ctx.effect === 'function') {
    try {
      ctx.effect(() => async () => {
        for (const off of offs) {
          try { if (typeof off === 'function') off(); } catch { /* listener already released */ }
        }
        for (const dispose of disposers) {
          try { await dispose?.(); } catch { /* route already released with its context */ }
        }
        await snapshots.flush().catch(() => {});
      }, 'session-manager: maintenance routes and snapshots');
    } catch { /* older host: routes live with plugin lifetime */ }
  }
}
