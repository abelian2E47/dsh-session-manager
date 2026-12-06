/**
 * Host entry for dsh-session-manager.
 *
 * The browser owns the radar view; this half exposes two authenticated
 * maintenance routes. One permanently deletes an archived session's own log
 * directory: DSH's persistence seam intentionally has no delete API, so the
 * route performs the external removal that the seam documents as the caller's
 * responsibility. It accepts archived ids only and refuses to recurse outside a
 * directory that is visibly named after the session. The other applies the
 * inverse file edits of a rewind, because the host has no rewind primitive at
 * all; it backs every touched file up first and refuses prose that no longer
 * matches exactly one place.
 */
import { copyFile, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';

const DELETE_PATH = '/api/session-manager.delete';
const REVERT_PATH = '/api/session-manager.revert';
const MAX_DELETE = 50;
const MAX_REVERT_OPS = 300;
const MAX_REVERT_TEXT = 96 * 1024;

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

async function deleteOne(ctx, id, archived) {
  if (!archived.has(id)) throw new Error('只能删除已归档的会话');
  const persistence = ctx.get?.('sessionPersistence');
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
  const registry = ctx.get?.('workspaceRegistry');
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
  // Partial success is still a handled maintenance result; the client reads
  // both arrays and reports the per-session failures.
  return json(200, deletion);
}

async function deleteArchivedSessions(ctx, ids) {
  const registry = ctx.get?.('workspaceRegistry');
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


/** Reject paths no rewind should ever write: OS trees, drive roots, .git. */
function guardRevertPath(target) {
  const roots = [process.env.SystemRoot, process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.ProgramData]
    .filter(value => typeof value === 'string' && value !== '')
    .map(value => resolve(value).toLowerCase());
  const lowered = target.toLowerCase();
  for (const root of roots) {
    if (lowered === root || lowered.startsWith(root + '\\')) throw new Error('拒绝写入系统目录：' + target);
  }
  if (dirname(target) === target) throw new Error('拒绝写入磁盘根目录');
  const parts = lowered.split(/[\\/]+/);
  if (parts.includes('.git')) throw new Error('拒绝写入 .git 目录：' + target);
}

/** Read a file as UTF-8, treating a missing file as an empty baseline. */
async function readRevertFile(target) {
  try {
    const info = await stat(target);
    if (!info.isFile()) return { exists: false, text: null, reason: '目标不是普通文件' };
    if (info.size > MAX_REVERT_TEXT * 2) return { exists: true, text: null, reason: '文件过大，未自动回退' };
    return { exists: true, text: await readFile(target, 'utf8') };
  } catch (error) {
    if (error && error.code === 'ENOENT') return { exists: false, text: null };
    throw error;
  }
}

/** Write through a sibling temp file so a failed revert never truncates a file. */
async function writeRevertFile(target, text) {
  await mkdir(dirname(target), { recursive: true });
  let mode;
  try {
    const before = await stat(target);
    if (before.isFile()) mode = before.mode & 0o777;
  } catch { /* a new file keeps the default mode */ }
  const temp = target + '.smrevert-' + process.pid + '-' + Date.now();
  try {
    await writeFile(temp, text, { encoding: 'utf8', mode });
    await rename(temp, target);
  } catch (error) {
    await rm(temp, { force: true }).catch(() => {});
    throw error;
  }
}

function safeBackupName(index, target) {
  const base = basename(target).replace(/[^\w.\-]+/g, '_').slice(0, 60) || 'file';
  return String(index).padStart(3, '0') + '-' + base;
}

async function backupRevertFile(target, backupDir, index, results) {
  try {
    const info = await stat(target);
    if (!info.isFile()) return '';
    await mkdir(backupDir, { recursive: true });
    const copy = join(backupDir, safeBackupName(index, target));
    await copyFile(target, copy);
    return copy;
  } catch (error) {
    if (error && error.code === 'ENOENT') return '';
    throw error;
  }
}

/**
 * Apply one inverse operation. Ops arrive newest-first from the client, so the
 * file is walked backwards one edit at a time. A replacement that no longer
 * matches exactly one place is refused rather than guessed at.
 */
async function applyRevertOp(op, root, backupDir, index, results) {
  const rawPath = typeof op?.path === 'string' ? op.path.trim() : '';
  const result = { path: rawPath, ok: false, action: typeof op?.kind === 'string' ? op.kind : '', backup: '', reason: '', bytes: 0, unchanged: false };
  results.push(result);
  try {
    if (rawPath === '' || rawPath.includes('\u0000')) throw new Error('路径为空');
    const target = isAbsolute(rawPath) ? resolve(rawPath) : resolve(root, rawPath);
    // A rewind may only write inside the session's working directory; a
    // relative path that escapes it, or an absolute path elsewhere, is refused
    // before anything is read or backed up.
    const inside = relative(resolve(root), target);
    if (inside === '' || inside.startsWith('..') || isAbsolute(inside)) throw new Error('拒绝写入会话工作目录之外：' + target);
    guardRevertPath(target);
    result.path = target;
    const before = await readRevertFile(target);
    if (before.reason) throw new Error(before.reason);
    let next;
    if (op.kind === 'write') {
      if (typeof op.content !== 'string' || op.content.length > MAX_REVERT_TEXT) throw new Error('回退内容缺失或过长');
      next = op.content;
    } else if (op.kind === 'replace') {
      if (typeof op.find !== 'string' || op.find === '' || typeof op.replace !== 'string') throw new Error('回退片段缺失');
      if (op.find.length > MAX_REVERT_TEXT) throw new Error('回退片段过长');
      if (before.text === null) throw new Error('文件不存在，无法撤销片段');
      const count = before.text.split(op.find).length - 1;
      if (count === 0) throw new Error('文件内容已经变化，找不到要撤销的片段');
      if (op.all !== true && count > 1) throw new Error('文件里有 ' + count + ' 处相同的片段，无法确定撤销哪一处');
      next = op.all === true ? before.text.split(op.find).join(op.replace) : before.text.replace(op.find, op.replace);
    } else if (op.kind === 'delete-file') {
      // Undoing an "add file" block: the path did not exist before the round,
      // so its absence is the restored state. Anything already gone is fine.
      if (before.text === null) {
        result.ok = true;
        result.unchanged = true;
        return result;
      }
      result.action = 'delete-file';
      result.backup = await backupRevertFile(target, backupDir, index, results);
      await rm(target, { force: true });
      result.ok = true;
      result.bytes = 0;
      return result;
    } else {
      throw new Error('未知的回退操作');
    }
    result.action = op.kind;
    if (before.text === next) {
      result.ok = true;
      result.unchanged = true;
      return result;
    }
    result.backup = await backupRevertFile(target, backupDir, index, results);
    await writeRevertFile(target, next);
    result.ok = true;
    result.bytes = Buffer.byteLength(next, 'utf8');
    return result;
  } catch (error) {
    result.reason = error instanceof Error ? error.message : String(error);
    return result;
  }
}

async function handleRevert(ctx, request) {
  let payload;
  try {
    payload = await request.json();
  } catch {
    return json(400, { error: '请求体不是有效 JSON' });
  }
  const sessionId = typeof payload?.sessionId === 'string' ? payload.sessionId : '';
  const ops = Array.isArray(payload?.ops) ? payload.ops.slice(0, MAX_REVERT_OPS) : [];
  if (sessionId === '') return json(400, { error: '缺少会话 id' });
  if (ops.length === 0) return json(200, { ok: true, sessionId, results: [], note: '没有需要回退的文件改动', backupDir: '' });
  const persistence = ctx.get?.('sessionPersistence');
  if (persistence === undefined || typeof persistence.list !== 'function') return json(503, { error: '宿主未提供会话持久化服务' });
  const snapshots = await persistence.list();
  const snapshot = (Array.isArray(snapshots) ? snapshots : []).find(item => item?.header?.id === sessionId);
  if (snapshot === undefined) return json(404, { error: '找不到会话日志' });
  // Only the persisted session header may define the root: accepting a path
  // from the request would turn an authenticated maintenance route into an
  // arbitrary file writer.
  const headerCwd = snapshot.header?.cwd;
  const root = typeof headerCwd === 'string' && headerCwd !== '' ? headerCwd : '';
  if (root === '') return json(400, { error: '会话没有记录工作目录，无法安全回退文件' });
  const backupDir = join(tmpdir(), 'dsh-session-manager-reverts', Date.now() + '-' + sessionId.replace(/[^\w\-]+/g, '_').slice(0, 40));
  const results = [];
  for (let index = 0; index < ops.length; index += 1) {
    await applyRevertOp(ops[index], root, backupDir, index, results);
  }
  const failed = results.filter(item => item.ok !== true);
  const backups = results.filter(item => item.backup !== '');
  if (backups.length > 0) {
    try {
      await writeFile(join(backupDir, 'manifest.json'), JSON.stringify({
        sessionId,
        at: new Date().toISOString(),
        root,
        results,
      }, null, 2), 'utf8');
    } catch { /* the manifest is a courtesy; the backups themselves remain */ }
  }
  return json(200, {
    ok: failed.length === 0,
    sessionId,
    backupDir: backups.length > 0 ? backupDir : '',
    results,
    note: failed.length === 0
      ? '已回退 ' + results.length + ' 处文件改动' + (backups.length > 0 ? '，原文件备份在 ' + backupDir : '')
      : '有 ' + failed.length + ' 处改动未能回退',
  });
}

export function apply(ctx) {
  const connection = connectionOf(ctx);
  if (connection === undefined || connection.fetch === undefined || typeof connection.fetch.register !== 'function') return;
  const registerDelete = () => connection.fetch.register({
    path: DELETE_PATH,
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: request => handleDelete(ctx, request),
  });
  const registerRevert = () => connection.fetch.register({
    path: REVERT_PATH,
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: request => handleRevert(ctx, request),
  });
  const disposeDelete = registerDelete();
  const disposeRevert = registerRevert();
  if (typeof ctx.effect === 'function') {
    try {
      ctx.effect(() => () => {
        if (typeof disposeDelete === 'function') disposeDelete();
        if (typeof disposeRevert === 'function') disposeRevert();
      }, 'session-manager: maintenance routes');
    } catch { /* older host: routes live with plugin lifetime */ }
  }
}
