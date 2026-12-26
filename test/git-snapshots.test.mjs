import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readdir, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GitSnapshots } from '../lib/git-snapshots.js';
import { apply } from '../lib/index.js';

function git(cwd, args, env = process.env) {
  return execFileSync('git', args, { cwd, env, encoding: 'utf8' }).trim();
}

async function treeDigest(directory) {
  const hash = createHash('sha256');
  const walk = async path => {
    for (const item of (await readdir(path, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
      const target = join(path, item.name);
      hash.update(target.slice(directory.length));
      if (item.isDirectory()) await walk(target);
      else hash.update(await readFile(target));
    }
  };
  await walk(directory);
  return hash.digest('hex');
}

test('opt-in private snapshots commit changed turns once and stay isolated from user git', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-snapshots-'));
  const ws = join(root, 'workspace');
  const home = join(root, 'private');
  await mkdir(ws);
  try {
    git(ws, ['init', '-q']);
    git(ws, ['config', 'user.name', 'User']);
    git(ws, ['config', 'user.email', 'user@example.com']);
    await writeFile(join(ws, 'tracked.txt'), 'user committed\n');
    await writeFile(join(ws, '.gitignore'), 'ignored.log\n');
    git(ws, ['add', 'tracked.txt', '.gitignore']);
    git(ws, ['commit', '-qm', 'user commit']);
    await writeFile(join(ws, 'ignored.log'), 'ignored-1\n');
    await writeFile(join(ws, 'tracked.txt'), 'user uncommitted\n');
    const userGit = join(ws, '.git');
    const before = await treeDigest(userGit);
    const userHead = git(ws, ['rev-parse', 'HEAD']);

    // Hostile/inherited git environment from a caller must not redirect snapshots.
    const env = { ...process.env, GIT_DIR: userGit, GIT_WORK_TREE: ws, GIT_INDEX_FILE: join(userGit, 'index') };
    const snapshots = new GitSnapshots({ baseDir: home, env });
    const off = await snapshots.status(ws);
    assert.equal(off.enabled, false);
    assert.equal(off.commitCount, 0);
    assert.equal(await snapshots.recordTurn({ cwd: ws, sessionId: 's1', turn: 1 }).then(r => r.reason), 'disabled');

    const on = await snapshots.enable(ws);
    assert.equal(on.enabled, true);
    assert.equal(on.commitCount, 1);
    assert.equal(on.branch, 'main');
    assert.ok(on.repoDir.startsWith(await realpath(home)), 'repo lives under the plugin data directory');
    assert.ok(!on.repoDir.startsWith(await realpath(ws)), 'repo never lives inside the workspace');
    assert.equal(await treeDigest(userGit), before, 'enabling does not touch user .git');
    let list = await snapshots.listCommits(ws);
    assert.equal(list.commits[0].kind, 'baseline');
    const baseline = list.commits[0].hash;
    const baselineFiles = await snapshots.getCommit(ws, baseline);
    assert.deepEqual(baselineFiles.files.map(file => file.path).sort(), ['.gitignore', 'ignored.log', 'tracked.txt']);
    assert.equal(await readFile(join(ws, 'tracked.txt'), 'utf8'), 'user uncommitted\n', 'enabling does not modify worktree files');

    await writeFile(join(ws, 'tracked.txt'), 'agent edit\n');
    await writeFile(join(ws, 'ignored.log'), 'ignored-2\n');
    await writeFile(join(ws, 'created.txt'), 'new file\n');
    const first = await snapshots.recordTurn({ cwd: ws, sessionId: 's1', turn: 1 });
    assert.equal(first.committed, true);
    assert.equal((await snapshots.recordTurn({ cwd: ws, sessionId: 's1', turn: 1 })).reason, 'already-recorded');
    const clean = await snapshots.recordTurn({ cwd: ws, sessionId: 's1', turn: 2 });
    assert.equal(clean.committed, false);
    assert.equal(clean.reason, 'clean');
    list = await snapshots.listCommits(ws);
    assert.equal(list.total, 2, 'one baseline + exactly one commit for the changed turn');
    assert.equal(list.commits[0].kind, 'turn');
    assert.equal(list.commits[0].sessionId, 's1');
    assert.equal(list.commits[0].turn, 1);
    const detail = await snapshots.getCommit(ws, first.commit);
    assert.deepEqual(detail.files.map(file => file.path).sort(), ['created.txt', 'ignored.log', 'tracked.txt']);
    assert.match(detail.diff, /\+agent edit/);
    assert.match(detail.diff, /\+ignored-2/);

    // Restoring first backs up work made after the last turn commit.
    await writeFile(join(ws, 'manual.txt'), 'manual work not yet in a turn\n');
    const restored = await snapshots.restore(ws, baseline);
    assert.equal(restored.ok, true);
    assert.equal(restored.changed, true);
    assert.equal(await readFile(join(ws, 'tracked.txt'), 'utf8'), 'user uncommitted\n');
    assert.equal(await readFile(join(ws, 'ignored.log'), 'utf8'), 'ignored-1\n');
    await assert.rejects(() => readFile(join(ws, 'created.txt'), 'utf8'), { code: 'ENOENT' });
    await assert.rejects(() => readFile(join(ws, 'manual.txt'), 'utf8'), { code: 'ENOENT' });
    list = await snapshots.listCommits(ws);
    assert.equal(list.commits[0].kind, 'restore');
    assert.equal(list.commits[0].target, baseline);
    assert.equal(list.commits[1].kind, 'safety');
    assert.equal(list.commits[1].hash, restored.backup);
    const recovered = await snapshots.restore(ws, restored.backup);
    assert.equal(recovered.ok, true);
    assert.equal(await readFile(join(ws, 'manual.txt'), 'utf8'), 'manual work not yet in a turn\n');
    assert.equal(await readFile(join(ws, 'ignored.log'), 'utf8'), 'ignored-2\n');

    assert.equal(await treeDigest(userGit), before, 'no snapshot or restore operation modifies the user git directory');
    assert.equal(git(ws, ['rev-parse', 'HEAD']), userHead);

    await assert.rejects(() => snapshots.restore(ws, '--force'), /提交 ID 无效/);
    const disabled = await snapshots.disable(ws);
    assert.equal(disabled.enabled, false);
    assert.equal(disabled.hasHistory, true);
    await writeFile(join(ws, 'tracked.txt'), 'after disable\n');
    assert.equal((await snapshots.recordTurn({ cwd: ws, sessionId: 's1', turn: 3 })).reason, 'disabled');
    const reenabled = await snapshots.enable(ws);
    assert.equal(reenabled.enabled, true);
    const after = await snapshots.listCommits(ws);
    assert.equal(after.commits[0].kind, 'baseline');
    assert.equal(after.commits[0].hash, reenabled.baseline);
    assert.equal(await treeDigest(userGit), before, 'disable/re-enable still leaves user git untouched');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('private data nested inside a workspace is never included or broken by restore', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-snapshots-nested-'));
  const ws = join(root, 'workspace');
  await mkdir(ws);
  try {
    await writeFile(join(ws, 'a.txt'), 'one\n');
    await writeFile(join(ws, '.gitignore'), 'ignored.txt\n');
    await writeFile(join(ws, 'ignored.txt'), 'ignored-before\n');
    const home = join(ws, '.dsh-private');
    const snapshots = new GitSnapshots({ baseDir: home });
    const enabled = await snapshots.enable(ws);
    assert.ok(enabled.repoDir.startsWith(await realpath(ws)), 'test exercises the nested private directory case');
    let files = (await snapshots.getCommit(ws, enabled.baseline)).files.map(file => file.path).sort();
    assert.deepEqual(files, ['.gitignore', 'a.txt', 'ignored.txt']);
    await writeFile(join(ws, 'a.txt'), 'two\n');
    await writeFile(join(ws, 'ignored.txt'), 'ignored-after\n');
    const turn = await snapshots.recordTurn({ cwd: ws, sessionId: 's', turn: 1 });
    assert.equal(turn.committed, true);
    files = (await snapshots.getCommit(ws, turn.commit)).files.map(file => file.path).sort();
    assert.deepEqual(files, ['a.txt', 'ignored.txt'], 'private repo objects are not snapshot content');
    const restored = await snapshots.restore(ws, enabled.baseline);
    assert.equal(restored.ok, true);
    assert.equal(await readFile(join(ws, 'a.txt'), 'utf8'), 'one\n');
    assert.equal(await readFile(join(ws, 'ignored.txt'), 'utf8'), 'ignored-before\n');
    const after = await snapshots.listCommits(ws);
    assert.equal(after.commits[0].kind, 'restore');
    assert.ok((await stat(home)).isDirectory());
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('host routes resolve workspaces from host records and commit on turn/end', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-snapshots-host-'));
  const ws = join(root, 'workspace');
  const home = join(root, 'private');
  await mkdir(ws);
  try {
    await writeFile(join(ws, 'file.txt'), 'v1\n');
    const routes = new Map();
    const listeners = new Map();
    let cleanup = null;
    const registry = {
      get: id => (id === 'ws-1' ? { id, path: ws, title: 'Demo', sessionIds: ['session-1'] } : undefined),
      list: () => [{ id: 'ws-1', path: ws, title: 'Demo', sessionIds: ['session-1'] }],
      archivedSessionIds: [],
    };
    const ctx = {
      connection: { fetch: { register(route) { routes.set(route.path, route); return async () => { routes.delete(route.path); }; } } },
      on(name, fn) { listeners.set(name, fn); return () => listeners.delete(name); },
      effect(fn) { cleanup = fn(); },
      get(key) { return key === 'workspaceRegistry' ? registry : undefined; },
      logger: { info() {}, warn() {} },
    };
    apply(ctx, { gitBaseDir: home });
    assert.ok(routes.has('/api/session-manager.delete'));
    const route = routes.get('/api/session-manager.git');
    assert.ok(route);
    const call = async body => {
      const response = await route.fetch(new Request('http://local/api/session-manager.git', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }));
      return { status: response.status, body: await response.json() };
    };
    assert.equal((await call({ action: 'status', workspaceId: 'ws-1' })).body.enabled, false);
    assert.equal((await call({ action: 'enable', workspaceId: 'missing' })).status, 404);
    assert.equal((await call({ action: 'status', workspaceId: 'ws-1', workspacePath: root })).status, 200, 'client-supplied paths are ignored');
    const enabled = await call({ action: 'enable', workspaceId: 'ws-1' });
    assert.equal(enabled.status, 200);
    assert.equal(enabled.body.enabled, true);
    assert.equal(enabled.body.commitCount, 1);
    const handler = listeners.get('session/event');
    assert.equal(typeof handler, 'function');
    await writeFile(join(ws, 'file.txt'), 'v2\n');
    handler({ id: 'session-1', header: { cwd: ws } }, { type: 'turn/end', data: { turn: 4 } });
    let tree = null;
    for (let attempt = 0; attempt < 200; attempt += 1) {
      tree = (await call({ action: 'tree', workspaceId: 'ws-1' })).body;
      if (tree.commits.length >= 2) break;
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    assert.equal(tree.commits.length, 2);
    assert.equal(tree.commits[0].kind, 'turn');
    assert.equal(tree.commits[0].turn, 4);
    assert.equal(tree.commits[0].sessionId, 'session-1');
    handler({ id: 'session-1', header: { cwd: ws } }, { type: 'turn/end', data: { turn: 5 } });
    await new Promise(resolve => setTimeout(resolve, 100));
    tree = (await call({ action: 'tree', workspaceId: 'ws-1' })).body;
    assert.equal(tree.commits.length, 2, 'a turn with no file changes creates no empty commit');
    const stopping = listeners.get('agent/turn-stopping');
    assert.equal(typeof stopping, 'function');
    await writeFile(join(ws, 'file.txt'), 'v3\n');
    await stopping({ agent: { session: { id: 'session-1', header: { cwd: ws } } }, turn: 6 });
    handler({ id: 'session-1', header: { cwd: ws } }, { type: 'turn/end', data: { turn: 6 } });
    await new Promise(resolve => setTimeout(resolve, 80));
    tree = (await call({ action: 'tree', workspaceId: 'ws-1' })).body;
    assert.equal(tree.commits.length, 3);
    assert.equal(tree.commits[0].turn, 6, 'stopping captures before turn/end and the fallback does not duplicate it');
    const detail = await call({ action: 'commit', workspaceId: 'ws-1', commit: tree.commits[0].hash.slice(0, 7) });
    assert.equal(detail.status, 200);
    assert.equal(detail.body.files[0].path, 'file.txt');
    const restored = await call({ action: 'restore', workspaceId: 'ws-1', commit: enabled.body.baseline });
    assert.equal(restored.status, 200);
    assert.equal(await readFile(join(ws, 'file.txt'), 'utf8'), 'v1\n');
    assert.equal((await call({ action: 'tree', sessionId: 'session-1' })).body.commits[0].kind, 'restore');
    if (cleanup) await cleanup();
    assert.equal(routes.size, 0);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('rc.4 strict Cordis service lookup and turn observers are safe', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-rc4-snapshot-'));
  const ws = join(root, 'workspace');
  const home = join(root, 'private');
  await mkdir(ws);
  const routes = new Map();
  const listeners = new Map();
  let cleanup;
  let provider;
  const registry = { get: id => id === 'w' ? {path: ws} : undefined };
  const ctx = new Proxy({
    connection: { fetch: { register(route) {
      routes.set(route.path, route);
      return () => routes.delete(route.path);
    } } },
    reflect: { get(key) {
      if (key === 'workspaceRegistry') return registry;
      if (key === 'workingDirectory') return provider;
    } },
    on(event, cb) {
      listeners.set(event, cb);
      return () => listeners.delete(event);
    },
    effect(register) { cleanup = register(); },
  }, { get(target, key, receiver) {
    if (key === 'workingDirectory' || key === 'workspaceRegistry' || key === 'sessionPersistence')
      throw new Error('cannot get property "' + key + '" without inject');
    return Reflect.get(target, key, receiver);
  } });
  async function call(action) {
    const result = await routes.get('/api/session-manager.git').fetch(new Request('http://local/fixture', {
      method: 'POST', body: JSON.stringify({action, workspaceId: 'w'}),
    }));
    assert.equal(result.status, 200);
    return result.json();
  }
  try {
    apply(ctx, { gitBaseDir: home });
    await writeFile(join(ws, 'a.txt'), 'baseline');
    await call('enable');
    const end = listeners.get('session/event');
    const stop = listeners.get('agent/turn-stopping');
    const session = {id: 'strict', header: {cwd: ws}};
    await writeFile(join(ws, 'a.txt'), 'fallback header');
    await end(session, {type: 'turn/end', data: {turn: 1}});
    assert.equal((await call('tree')).commits[0].turn,1);
    await end({id: 'missing', header: {}}, {type: 'turn/end', data: {turn: 2}});
    await end({ get id() { throw new Error('closed context'); } }, {type: 'turn/end', data: {turn: 2}});
    provider = {get() { throw new Error('provider not ready'); }};
    await writeFile(join(ws, 'a.txt'), 'provider not ready');
    await stop({agent: {session}, turn: 2});
    assert.equal((await call('tree')).commits[0].turn,2);
    provider = {get: () => ws};
    await writeFile(join(ws, 'a.txt'), 'provider ready');
    await end({id: 'strict', header: {}}, {type: 'turn/end', data: {turn: 3}});
    assert.equal((await call('tree')).commits[0].turn,3);
    assert.equal((await call('tree')).commits.length,4);
  } finally {
    await cleanup?.();
    await rm(root, { recursive: true, force: true });
  }
});
