/**
 * Private, per-workspace git snapshots for opt-in file rollback.
 *
 * Repositories live under the DSH home, never in the workspace. Every command
 * passes its own --git-dir/--work-tree, strips inherited GIT_* variables and
 * disables system/global config and hooks, so a workspace's own .git, config,
 * index and hooks cannot observe or influence snapshot operations.
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

const AUTHOR_NAME = 'DSH Session Manager';
const AUTHOR_EMAIL = 'dsh-snapshot@localhost';
const MAX_DIFF_CHARS = 160 * 1024;
const MAX_OUTPUT_BYTES = 16 * 1024 * 1024;
const OID = /^[0-9a-fA-F]{4,64}$/;

export class GitSnapshotError extends Error {
  constructor(message, code = 'git-error', statusCode = 400) {
    super(message);
    this.name = 'GitSnapshotError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

export function defaultGitHome(env = process.env) {
  const configured = typeof env.DSH_SESSION_MANAGER_GIT_HOME === 'string' && env.DSH_SESSION_MANAGER_GIT_HOME.trim() !== ''
    ? env.DSH_SESSION_MANAGER_GIT_HOME
    : '';
  if (configured !== '') return resolve(configured);
  const dshHome = typeof env.DSH_HOME === 'string' && env.DSH_HOME.trim() !== ''
    ? resolve(env.DSH_HOME)
    : join(homedir(), '.dsh');
  return join(dshHome, 'session-manager', 'git');
}

function oneLine(value, max = 300) {
  return String(value ?? '').replace(/[\r\n\u0000]+/g, ' ').trim().slice(0, max);
}

function normalPathKey(path) {
  const resolved = resolve(path);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function slash(path) {
  return path.split(sep).join('/');
}

export class GitSnapshots {
  constructor(options = {}) {
    this.env = options.env || process.env;
    this.git = options.git || 'git';
    this.home = resolve(options.baseDir || defaultGitHome(this.env));
    this.registryPath = join(this.home, 'registry.json');
    this._registry = null;
    this._registryLoad = null;
    this._tail = Promise.resolve();
    this._seenTurns = new Sets();
    this._tempId = 0;
  }

  _enqueue(task) {
    const run = this._tail.then(task, task);
    this._tail = run.catch(() => {});
    return run;
  }

  async flush() {
    await this._tail;
  }

  async _loadRegistry() {
    if (this._registry !== null) return this._registry;
    if (this._registryLoad !== null) return this._registryLoad;
    this._registryLoad = (async () => {
      let source;
      try {
        source = JSON.parse(await readFile(this.registryPath, 'utf8'));
      } catch (error) {
        if (!error || error.code !== 'ENOENT') {
          // A corrupt registry is not silently overwritten: keeping the old
          // file makes recovery possible and avoids orphaning private repos.
          if (error instanceof SyntaxError) throw new GitSnapshotError('Git 快照登记文件已损坏：' + this.registryPath, 'registry-corrupt', 500);
        }
        source = null;
      }
      const workspaces = {};
      if (source && typeof source === 'object' && source.workspaces && typeof source.workspaces === 'object') {
        for (const [key, value] of Object.entries(source.workspaces)) {
          if (!value || typeof value !== 'object' || typeof value.workspacePath !== 'string') continue;
          workspaces[key] = {
            workspacePath: value.workspacePath,
            enabled: value.enabled === true,
            enabledAt: typeof value.enabledAt === 'string' ? value.enabledAt : '',
            disabledAt: typeof value.disabledAt === 'string' ? value.disabledAt : '',
            baseline: typeof value.baseline === 'string' ? value.baseline : '',
            lastError: typeof value.lastError === 'string' ? value.lastError : '',
          };
        }
      }
      this._registry = { version: 1, workspaces };
      return this._registry;
    })();
    try {
      return await this._registryLoad;
    } finally {
      this._registryLoad = null;
    }
  }

  async _saveRegistry() {
    const registry = await this._loadRegistry();
    await mkdir(this.home, { recursive: true });
    const temp = join(this.home, 'registry.' + process.pid + '.' + (++this._tempId) + '.tmp');
    try {
      await writeFile(temp, JSON.stringify(registry, null, 2), 'utf8');
      await rename(temp, this.registryPath);
    } catch (error) {
      await rm(temp, { force: true }).catch(() => {});
      throw error;
    }
  }

  _fingerprint(key) {
    return createHash('sha256').update(key).digest('hex').slice(0, 32);
  }

  async _canonical(input) {
    const raw = typeof input === 'string' ? input.trim() : '';
    if (raw === '' || raw.includes('\u0000') || !isAbsolute(raw)) {
      throw new GitSnapshotError('工作区路径必须是绝对路径', 'bad-workspace');
    }
    let path;
    try {
      path = await realpath(resolve(raw));
      const info = await stat(path);
      if (!info.isDirectory()) throw new Error('not a directory');
    } catch {
      throw new GitSnapshotError('工作区目录不存在或不可访问', 'bad-workspace');
    }
    const base = await realpath(this.home).catch(() => this.home);
    if (normalPathKey(path) === normalPathKey(base)) {
      throw new GitSnapshotError('工作区不能与插件的 Git 快照目录相同', 'unsafe-location');
    }
    return { key: normalPathKey(path), path, home: base };
  }

  _paths(key, workspacePath, home) {
    const repoDir = join(home, 'repos', this._fingerprint(key));
    return {
      workspacePath,
      home,
      repoDir,
      hooksDir: join(repoDir, 'dsh-hooks'),
      excludePattern: slash(relative(workspacePath, home)),
    };
  }

  _cleanEnv() {
    const env = {};
    for (const [key, value] of Object.entries(this.env)) {
      if (key.toUpperCase().startsWith('GIT_')) continue;
      env[key] = value;
    }
    env.GIT_CONFIG_NOSYSTEM = '1';
    env.GIT_CONFIG_GLOBAL = process.platform === 'win32' ? 'NUL' : '/dev/null';
    env.GIT_TERMINAL_PROMPT = '0';
    env.GIT_AUTHOR_NAME = AUTHOR_NAME;
    env.GIT_AUTHOR_EMAIL = AUTHOR_EMAIL;
    env.GIT_COMMITTER_NAME = AUTHOR_NAME;
    env.GIT_COMMITTER_EMAIL = AUTHOR_EMAIL;
    env.GIT_PAGER = 'cat';
    env.LC_ALL = 'C';
    return env;
  }

  _spawn(args, options = {}) {
    const maxBytes = Number(options.maxBytes) || MAX_OUTPUT_BYTES;
    return new Promise((resolvePromise, rejectPromise) => {
      let child;
      try {
        child = spawn(this.git, args, {
          cwd: options.cwd || this.home,
          env: options.env || this._cleanEnv(),
          windowsHide: true,
          stdio: ['pipe', 'pipe', 'pipe'],
        });
      } catch (error) {
        rejectPromise(new GitSnapshotError('Git 无法启动：' + error.message, 'git-unavailable', 503));
        return;
      }
      const out = [];
      const err = [];
      let size = 0;
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        try { child.kill(); } catch { /* already gone */ }
        rejectPromise(new GitSnapshotError('Git 命令超时', 'git-timeout', 500));
      }, Number(options.timeoutMs) || 30_000);
      const collect = bucket => chunk => {
        size += chunk.length;
        if (size > maxBytes) {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            try { child.kill(); } catch { /* already gone */ }
            rejectPromise(new GitSnapshotError('Git 输出超过上限', 'git-output-limit', 500));
          }
          return;
        }
        bucket.push(chunk);
      };
      child.stdout.on('data', collect(out));
      child.stderr.on('data', collect(err));
      child.on('error', error => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        const absent = error && error.code === 'ENOENT';
        rejectPromise(new GitSnapshotError(absent ? '找不到 Git，请确认电脑上已安装 Git 并在 PATH 中' : 'Git 无法启动：' + error.message, absent ? 'git-unavailable' : 'git-error', absent ? 503 : 500));
      });
      child.on('close', (code, signal) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolvePromise({
          code: code === null ? -1 : code,
          signal,
          stdout: Buffer.concat(out).toString('utf8'),
          stderr: Buffer.concat(err).toString('utf8'),
        });
      });
      if (options.input !== undefined) child.stdin.end(options.input);
      else child.stdin.end();
    });
  }

  async _git(entry, args, options = {}) {
    const fullArgs = [
      '--git-dir=' + entry.repoDir,
      '--work-tree=' + entry.workspacePath,
      '-c', 'core.hooksPath=' + entry.hooksDir,
      '-c', 'core.fsmonitor=false',
      '-c', 'gc.auto=0',
      '-c', 'commit.gpgsign=false',
      '-c', 'core.quotepath=false',
      ...args,
    ];
    const result = await this._spawn(fullArgs, { ...options, cwd: this.home });
    const allowed = Array.isArray(options.allowCodes) ? options.allowCodes : [0];
    if (!allowed.includes(result.code)) {
      const detail = oneLine(result.stderr || result.stdout || ('exit ' + result.code), 500);
      throw new GitSnapshotError('Git 快照操作失败：' + detail, options.code || 'git-command-failed', options.statusCode || 500);
    }
    return result;
  }

  async _ensureRepo(entry) {
    await mkdir(entry.repoDir, { recursive: true });
    await mkdir(entry.hooksDir, { recursive: true });
    let headExists = true;
    try { await stat(join(entry.repoDir, 'HEAD')); } catch { headExists = false; }
    // Configuration and excludes are written once with the repo; per-turn calls
    // only need to prove the private git dir is still there.
    if (headExists) return;
    {
      const template = join(entry.home, 'empty-template');
      await mkdir(template, { recursive: true });
      const init = await this._spawn(['init', '--bare', '--quiet', '--initial-branch=main', '--template=' + template, entry.repoDir], { cwd: entry.home });
      if (init.code !== 0) throw new GitSnapshotError('无法创建私有 Git 仓库：' + oneLine(init.stderr || init.stdout, 400), 'git-init-failed', 500);
    }
    const configs = [
      ['user.name', AUTHOR_NAME], ['user.email', AUTHOR_EMAIL], ['commit.gpgsign', 'false'],
      ['core.bare', 'false'], ['core.worktree', entry.workspacePath], ['core.hooksPath', entry.hooksDir],
      ['core.autocrlf', 'false'], ['core.safecrlf', 'false'], ['core.filemode', 'false'],
      ['core.quotepath', 'false'], ['core.fsmonitor', 'false'], ['core.longpaths', 'true'],
      ['gc.auto', '0'], ['commit.status', 'false'], ['advice.addEmbeddedRepo', 'false'],
    ];
    for (const [name, value] of configs) await this._git(entry, ['config', '--local', name, value]);
    const exclude = ['# Managed by DSH Session Manager: never follow or snapshot workspace git metadata.', '.git'];
    const rel = entry.excludePattern;
    if (rel !== '' && rel !== '.' && !rel.startsWith('..') && !isAbsolute(rel)) {
      exclude.push('/' + rel.replace(/^\/+|\/+$/g, '') + '/');
    }
    await mkdir(join(entry.repoDir, 'info'), { recursive: true });
    await writeFile(join(entry.repoDir, 'info', 'exclude'), exclude.join('\n') + '\n', 'utf8');
  }

  _message(meta) {
    const kind = ['baseline', 'turn', 'safety', 'restore'].includes(meta.kind) ? meta.kind : 'turn';
    const sid = oneLine(meta.sessionId, 160);
    const turn = Math.max(0, Math.floor(Number(meta.turn) || 0));
    let subject = 'snapshot: ' + kind;
    if (kind === 'turn') subject = 'snapshot: turn ' + turn + (sid ? ' · ' + sid : '');
    if (kind === 'restore') subject = 'snapshot: restore to ' + oneLine(meta.target, 16);
    const lines = [subject, '', 'DSH-Snapshot-Kind: ' + kind];
    if (sid !== '') lines.push('DSH-Session: ' + sid);
    if (turn > 0) lines.push('DSH-Turn: ' + turn);
    if (meta.title) lines.push('DSH-Title: ' + oneLine(meta.title, 200));
    if (meta.target) lines.push('DSH-Target: ' + oneLine(meta.target, 80));
    if (meta.source) lines.push('DSH-Source: ' + oneLine(meta.source, 80));
    return lines.join('\n') + '\n';
  }

  _parseCommit(hash, parents, authoredAt, committedAt, body) {
    const clean = String(body || '').replace(/\r\n/g, '\n');
    const first = clean.split('\n')[0] || '';
    const trailers = {};
    for (const line of clean.split('\n')) {
      const match = /^DSH-([A-Za-z-]+):\s*(.*)$/.exec(line.trim());
      if (match) trailers[match[1].toLowerCase()] = match[2].trim();
    }
    return {
      hash,
      short: hash.slice(0, 7),
      parents: String(parents || '').split(/\s+/).filter(Boolean),
      authoredAt,
      committedAt,
      subject: first,
      kind: trailers['snapshot-kind'] || 'unknown',
      sessionId: trailers.session || '',
      turn: Math.max(0, Number(trailers.turn) || 0),
      title: trailers.title || '',
      target: trailers.target || '',
      source: trailers.source || '',
      body: clean,
    };
  }

  async _head(entry) {
    const result = await this._git(entry, ['rev-parse', '--verify', '--quiet', 'HEAD'], { allowCodes: [0, 1] });
    return result.code === 0 ? result.stdout.trim() : null;
  }

  /** Top-level worktree entries outside the private data directory's ancestor chain. */
  async _coverage(workspacePath, rel) {
    const parts = rel.split(/[\\/]+/).filter(Boolean);
    if (parts.length === 0) return [];
    const out = [];
    let current = workspacePath;
    let prefix = '';
    for (let index = 0; index < parts.length; index += 1) {
      let entries;
      try { entries = await readdir(current, { withFileTypes: true }); } catch { break; }
      let descended = false;
      for (const item of entries) {
        if (item.name === parts[index]) {
          if (index < parts.length - 1) {
            current = join(current, item.name);
            prefix += item.name + '/';
            descended = true;
          }
          // The final matching component is the private data directory itself;
          // including it, even with a forced add, would snapshot our own git.
          continue;
        }
        if (item.name === '.git') continue;
        out.push(prefix + item.name);
      }
      if (!descended) break;
    }
    return out;
  }

  async _addAll(entry) {
    const rel = entry.excludePattern.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    if (rel === '' || rel === '.' || rel.startsWith('..') || isAbsolute(rel)) {
      return await this._git(entry, ['add', '--all', '--force', '--ignore-errors', '--', '.'], { allowCodes: [0, 1], timeoutMs: 120_000 });
    }
    // `--force` overrides exclude pathspecs too. When the private git lives
    // inside this workspace (for example workspace == home), stage explicit
    // literal paths that cover the worktree except the private directory, plus
    // every tracked path so deletions are recorded.
    const paths = new Set(await this._coverage(entry.workspacePath, rel));
    const tracked = await this._git(entry, ['ls-files', '-z'], { allowCodes: [0, 0] });
    for (const path of tracked.stdout.split('\0')) {
      if (path === '' || path === rel || path.startsWith(rel + '/')) continue;
      paths.add(path);
    }
    if (paths.size === 0) return { code: 0, stdout: '', stderr: '' };
    const input = [...paths].map(path => ':(top,literal)' + path).join('\0') + '\0';
    return await this._git(entry, ['add', '--all', '--force', '--ignore-errors', '--pathspec-from-file=-', '--pathspec-file-nul'], { input, allowCodes: [0, 1], timeoutMs: 120_000 });
  }

  async _staged(entry) {
    const result = await this._git(entry, ['diff', '--cached', '--quiet', '--exit-code'], { allowCodes: [0, 1] });
    if (result.code === 0) return false;
    if (result.code === 1) return true;
    throw new GitSnapshotError('无法检查 Git 暂存区', 'git-error', 500);
  }

  async _commit(entry, meta, options = {}) {
    if (!options.staged) await this._addAll(entry);
    const changed = await this._staged(entry);
    if (!changed && options.allowEmpty !== true) return null;
    const message = this._message(meta);
    const args = ['commit', '--quiet', '--no-verify'];
    if (!changed) args.push('--allow-empty');
    args.push('-m', message);
    await this._git(entry, args, { timeoutMs: 120_000 });
    const hash = await this._head(entry);
    if (!hash) throw new GitSnapshotError('Git 提交没有生成 HEAD', 'git-error', 500);
    return { ...this._parseCommit(hash, '', '', '', message), hash, short: hash.slice(0, 7) };
  }

  async _commitCurrent(entry, meta) {
    return await this._commit(entry, meta);
  }

  async _entryFor(key, workspacePath, home, allowMissing = false) {
    const registry = await this._loadRegistry();
    let record = registry.workspaces[key];
    if (!record) {
      if (allowMissing) return null;
      throw new GitSnapshotError('这个工作区还没有启用文件快照', 'disabled', 409);
    }
    if (!allowMissing && record.enabled !== true) throw new GitSnapshotError('这个工作区已停用文件快照', 'disabled', 409);
    return { record, ...this._paths(key, workspacePath, home) };
  }

  async status(workspacePath) {
    const { key, path, home } = await this._canonical(workspacePath);
    const registry = await this._loadRegistry();
    const record = registry.workspaces[key];
    if (!record) return { enabled: false, hasHistory: false, workspacePath: path, branch: 'main', head: '', commitCount: 0, baseline: '', lastError: '' };
    const entry = this._paths(key, path, home);
    const info = registry.workspaces[key] || record;
    let head = '';
    let commitCount = 0;
    try {
      const result = await this._git(entry, ['rev-list', '--count', 'main'], { allowCodes: [0, 1, 128] });
      if (result.code === 0) {
        commitCount = Math.max(0, Number(result.stdout.trim()) || 0);
        head = (await this._head(entry)) || '';
      }
    } catch { /* a missing or uninitialized private repo simply has no commits */ }
    return {
      enabled: info.enabled === true,
      hasHistory: commitCount > 0,
      workspacePath: path,
      branch: 'main',
      head,
      commitCount,
      baseline: info.baseline || '',
      enabledAt: info.enabledAt || '',
      disabledAt: info.disabledAt || '',
      lastError: info.lastError || '',
      repoDir: info.enabled === true || commitCount > 0 ? entry.repoDir : '',
    };
  }

  async enable(workspacePath) {
    const { key, path, home } = await this._canonical(workspacePath);
    return await this._enqueue(async () => {
      await mkdir(home, { recursive: true });
      const canonicalHome = await realpath(home).catch(() => home);
      const registry = await this._loadRegistry();
      const prior = registry.workspaces[key];
      const wasEnabled = prior?.enabled === true;
      const record = prior || { workspacePath: path, enabled: false, enabledAt: '', disabledAt: '', baseline: '', lastError: '' };
      const entry = { record, ...this._paths(key, path, canonicalHome) };
      const fresh = !prior;
      try {
        await this._ensureRepo(entry);
        let head = await this._head(entry);
        let baseline = head || '';
        if (!head) {
          const made = await this._commit(entry, { kind: 'baseline', title: 'workspace baseline' }, { allowEmpty: true });
          head = made.hash;
          baseline = head;
        } else if (!wasEnabled) {
          const made = await this._commit(entry, { kind: 'baseline', title: 'workspace baseline' });
          if (made !== null) baseline = made.hash;
        }
        const now = new Date().toISOString();
        registry.workspaces[key] = {
          ...record, workspacePath: path, enabled: true,
          enabledAt: wasEnabled && record.enabledAt ? record.enabledAt : now,
          disabledAt: '', baseline, lastError: '',
        };
        await this._saveRegistry();
        return await this.status(path);
      } catch (error) {
        if (fresh) await rm(entry.repoDir, { recursive: true, force: true }).catch(() => {});
        throw error;
      }
    });
  }

  async disable(workspacePath) {
    const { key, path } = await this._canonical(workspacePath);
    return await this._enqueue(async () => {
      const registry = await this._loadRegistry();
      const record = registry.workspaces[key];
      if (record) {
        registry.workspaces[key] = { ...record, enabled: false, disabledAt: new Date().toISOString() };
        await this._saveRegistry();
      }
      return await this.status(path);
    });
  }

  async recordTurn(input = {}) {
    let canonical;
    try { canonical = await this._canonical(input.cwd); } catch { return { committed: false, reason: 'bad-workspace' }; }
    const sessionId = oneLine(input.sessionId, 160);
    const turn = Math.max(0, Math.floor(Number(input.turn) || 0));
    if (sessionId === '' || turn <= 0) return { committed: false, reason: 'invalid-turn' };
    const seenKey = canonical.key + '|' + sessionId + '|' + turn;
    return await this._enqueue(async () => {
      const registry = await this._loadRegistry();
      const record = registry.workspaces[canonical.key];
      if (!record || record.enabled !== true) return { committed: false, reason: 'disabled' };
      if (this._seenTurns.has(seenKey)) return { committed: false, reason: 'already-recorded' };
      const entry = { record, ...this._paths(canonical.key, canonical.path, canonical.home) };
      try {
        await this._ensureRepo(entry);
        const made = await this._commitCurrent(entry, { kind: 'turn', sessionId, turn, title: input.title || '' });
        this._seenTurns.add(seenKey);
        if (made === null) return { committed: false, reason: 'clean', workspacePath: canonical.path, sessionId, turn };
        return { committed: true, workspacePath: canonical.path, sessionId, turn, commit: made.hash, short: made.short };
      } catch (error) {
        registry.workspaces[canonical.key] = { ...record, lastError: error instanceof Error ? error.message : String(error) };
        await this._saveRegistry().catch(() => {});
        throw error;
      }
    });
  }

  async _resolveCommit(entry, oid) {
    const raw = typeof oid === 'string' ? oid.trim() : '';
    if (!OID.test(raw)) throw new GitSnapshotError('提交 ID 无效', 'bad-commit');
    const resolved = await this._git(entry, ['rev-parse', '--verify', '--quiet', raw + '^{commit}'], { allowCodes: [0, 1] });
    if (resolved.code !== 0) throw new GitSnapshotError('找不到这个快照提交', 'bad-commit', 404);
    const full = resolved.stdout.trim();
    if (!/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/.test(full)) throw new GitSnapshotError('提交 ID 无效', 'bad-commit');
    const reachable = await this._git(entry, ['merge-base', '--is-ancestor', full, 'main'], { allowCodes: [0, 1] });
    if (reachable.code !== 0) throw new GitSnapshotError('这个提交不在此工作区的快照历史中', 'bad-commit', 404);
    return full;
  }

  async listCommits(workspacePath, options = {}) {
    const { key, path, home } = await this._canonical(workspacePath);
    const registry = await this._loadRegistry();
    const record = registry.workspaces[key];
    if (!record) return { enabled: false, hasHistory: false, branch: 'main', head: '', commits: [], total: 0, workspacePath: path };
    const entry = this._paths(key, path, home);
    const limit = Math.max(1, Math.min(500, Math.floor(Number(options.limit) || 100)));
    const format = '%H%x1f%P%x1f%aI%x1f%cI%x1f%B%x1e';
    const log = await this._git(entry, ['log', '-n', String(limit), '--format=' + format, 'main'], { allowCodes: record.enabled === true ? [0] : [0, 128] });
    const commits = [];
    for (const chunk of log.stdout.split('\x1e')) {
      const text = chunk.replace(/^\r?\n/, '');
      if (text.trim() === '') continue;
      const fields = text.split('\x1f');
      if (fields.length < 5) continue;
      commits.push(this._parseCommit(fields[0].trim(), fields[1], fields[2], fields[3], fields.slice(4).join('\x1f')));
    }
    const count = await this._git(entry, ['rev-list', '--count', 'main'], { allowCodes: [0, 128] });
    return {
      enabled: record.enabled === true, hasHistory: commits.length > 0, workspacePath: path,
      branch: 'main', head: commits[0]?.hash || '', commits, total: Math.max(0, Number(count.stdout.trim()) || 0),
      baseline: record.baseline || '', lastError: record.lastError || '',
    };
  }

  async getCommit(workspacePath, oid) {
    const { key, path, home } = await this._canonical(workspacePath);
    return await this._enqueue(async () => {
      const registry = await this._loadRegistry();
      const record = registry.workspaces[key];
      if (!record || record.enabled !== true) throw new GitSnapshotError('这个工作区还没有启用文件快照', 'disabled', 409);
      const entry = this._paths(key, path, home);
      const full = await this._resolveCommit(entry, oid);
      const meta = await this._git(entry, ['show', '-s', '--format=%H%x1f%P%x1f%aI%x1f%cI%x1f%B', full]);
      const fields = meta.stdout.split('\x1f');
      const commit = this._parseCommit(fields[0]?.trim() || full, fields[1] || '', fields[2] || '', fields[3] || '', fields.slice(4).join('\x1f'));
      const stats = await this._git(entry, ['diff-tree', '--root', '--no-commit-id', '-r', '--no-renames', '--numstat', full]);
      const names = await this._git(entry, ['diff-tree', '--root', '--no-commit-id', '-r', '--no-renames', '--name-status', full]);
      const statusByPath = new Map();
      for (const line of names.stdout.split('\n')) {
        if (line.trim() === '') continue;
        const tab = line.indexOf('\t');
        if (tab < 0) continue;
        const code = line.slice(0, tab).trim()[0];
        statusByPath.set(line.slice(tab + 1), code === 'A' ? 'added' : code === 'D' ? 'deleted' : code === 'T' ? 'modified' : 'modified');
      }
      const files = [];
      for (const line of stats.stdout.split('\n')) {
        if (line.trim() === '') continue;
        const first = line.indexOf('\t');
        const second = line.indexOf('\t', first + 1);
        if (first < 0 || second < 0) continue;
        const addedRaw = line.slice(0, first);
        const deletedRaw = line.slice(first + 1, second);
        const filePath = line.slice(second + 1);
        const binary = addedRaw === '-' || deletedRaw === '-';
        files.push({
          path: filePath,
          status: statusByPath.get(filePath) || 'modified',
          added: binary ? null : Math.max(0, Number(addedRaw) || 0),
          removed: binary ? null : Math.max(0, Number(deletedRaw) || 0),
          binary,
        });
      }
      const patch = await this._git(entry, ['show', '--format=', '--no-color', '--no-ext-diff', '--no-textconv', '--unified=3', full], { maxBytes: MAX_OUTPUT_BYTES });
      const rawDiff = patch.stdout;
      const truncated = rawDiff.length > MAX_DIFF_CHARS;
      return {
        workspacePath: path, branch: 'main', commit, files: files.slice(0, 1000), totalFiles: files.length,
        diff: truncated ? rawDiff.slice(0, MAX_DIFF_CHARS) : rawDiff, truncated,
      };
    });
  }

  async restore(workspacePath, oid) {
    const canonical = await this._canonical(workspacePath);
    return await this._enqueue(async () => {
      const registry = await this._loadRegistry();
      const record = registry.workspaces[canonical.key];
      if (!record || record.enabled !== true) throw new GitSnapshotError('请先为这个工作区启用文件快照', 'disabled', 409);
      const entry = { record, ...this._paths(canonical.key, canonical.path, canonical.home) };
      await this._ensureRepo(entry);
      const target = await this._resolveCommit(entry, oid);
      let backup = null;
      try {
        const safety = await this._commit(entry, { kind: 'safety', target, title: 'automatic backup before restore' });
        backup = safety ? safety.hash : await this._head(entry);
        const unchanged = await this._git(entry, ['diff', '--quiet', '--exit-code', target, 'HEAD', '--'], { allowCodes: [0, 1] });
        if (unchanged.code === 0) {
          return { ok: true, changed: false, workspacePath: canonical.path, target, backup, commit: null, message: '工作区已经是这个快照的内容' };
        }
        await this._git(entry, ['read-tree', '--reset', '-u', target], { timeoutMs: 120_000 });
        const restored = await this._commit(entry, { kind: 'restore', target, source: backup || '' }, { staged: true });
        if (restored === null) throw new Error('恢复后没有可提交的快照');
        return {
          ok: true, changed: true, workspacePath: canonical.path, target, backup, commit: restored.hash, short: restored.short,
          message: '工作区文件已恢复到 ' + target.slice(0, 7) + '，当前状态已先备份',
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        registry.workspaces[canonical.key] = { ...record, lastError: message };
        await this._saveRegistry().catch(() => {});
        throw new GitSnapshotError(message + (backup ? '；恢复前状态已备份在 ' + backup.slice(0, 7) : ''), 'restore-failed', 500);
      }
    });
  }
}

// Small set wrapper is used only for per-turn deduplication.
class Sets {
  constructor() { this._set = new Set(); }
  has(value) { return this._set.has(value); }
  add(value) { this._set.add(value); if (this._set.size > 20000) this._set.delete(this._set.values().next().value); return this; }
}
