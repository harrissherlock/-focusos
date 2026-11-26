import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { emptyState, upsert } from '../src/domain.js';
import { syncSnapshot, applySyncSnapshot } from '../src/workspace-sync.js';
import { sqliteWorkspaceStore, importLegacyWorkspace } from '../server/sqlite-workspace.js';
import { workspaceStore, workspaceSyncRequest, workspaceStorageStatus } from '../server/workspace-sync.js';

async function temporary(t) {
  const root = await mkdtemp(join(tmpdir(), 'focusos-sqlite-'));
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 80 }));
  return root;
}
function workspace() {
  const state = emptyState();
  upsert(state, { id: 'project', kind: 'project', title: '数据标注', category: '科研/标注',
    folderPath: 'D:\\private-data' }, '2026-11-26');
  upsert(state, { id: 'task', kind: 'day', title: '制作标注软件', projectId: 'project' }, '2026-11-26');
  state.settings.name = '用户';
  state.settings.categories = ['科研/标注'];
  state.settings.dashboard = { order: ['today', 'projects'], hidden: [], pinned: [],
    widths: { today: 8 }, heights: { today: 300 }, showEmpty: false, limit: 5 };
  state.vaults = [{ id: 'local-vault', name: '仅在此设备' }];
  return state;
}
test('SQLite retains authoritative revisions and shared settings across process restarts', async t => {
  const root = await temporary(t), filename = join(root, 'data', 'focusos.sqlite');
  const store = sqliteWorkspaceStore(filename);
  const snapshot = syncSnapshot(workspace());
  assert.equal(store.latest().revision, 0);
  assert.equal(store.write(0, snapshot).revision, 1);
  assert.equal(store.write(0, snapshot), null);
  assert.equal(store.latest().snapshot.settings.dashboard.widths.today, 8);
  assert.equal(store.latest().snapshot.entities[0].folderPath, undefined);
  store.close();

  const reopened = sqliteWorkspaceStore(filename);
  t.after(() => reopened.close());
  assert.equal(reopened.get(1).snapshot.entities[1].title, '制作标注软件');
  assert.equal(reopened.latest().snapshot.settings.name, '用户');
  const emptyBrowser = emptyState();
  const loaded = applySyncSnapshot(emptyBrowser, reopened.latest().snapshot);
  assert.equal(loaded.entities.length, 2);
  assert.equal(loaded.entities[0].title, '数据标注');
  assert.equal(loaded.settings.dashboard.heights.today, 300);
  assert.deepEqual(loaded.settings.categories, ['科研/标注']);
  assert.equal(loaded.vaults.length, 0);
  assert.ok((await stat(filename)).size > 0);
});
test('SQLite revisions are concurrency-safe and retain the latest thirty restorations', async t => {
  const filename = join(await temporary(t), 'focusos.sqlite');
  const first = sqliteWorkspaceStore(filename), second = sqliteWorkspaceStore(filename);
  t.after(() => { first.close(); second.close(); });
  const base = syncSnapshot(workspace());
  const updated = structuredClone(base);
  updated.entities[0].title = '已修改的项目';
  assert.equal(first.write(0, base).revision, 1);
  assert.equal(second.write(0, updated), null);
  assert.equal(second.write(1, updated).revision, 2);
  assert.equal(first.get(1).snapshot.entities[0].title, '数据标注');
  for (let revision = 2; revision < 36; revision++) first.write(revision, updated);
  assert.equal(second.latest().revision, 36);
  assert.equal(first.history().length, 30);
  assert.equal(first.history()[0].revision, 36);
  assert.equal(first.get(6), null);
  assert.equal(first.get(7).revision, 7);
});
test('SQLite safely migrates existing JSON synchronization history without reimporting', async t => {
  const root = await temporary(t), old = workspaceStore(join(root, 'workspace'));
  const original = syncSnapshot(workspace());
  const row1 = await old.write(0, original);
  const changed = structuredClone(original);
  changed.entities[1].title = '阶段总结';
  await old.write(row1.revision, changed);
  const store = sqliteWorkspaceStore(join(root, 'sqlite', 'focusos.sqlite'));
  t.after(() => store.close());
  assert.equal(await importLegacyWorkspace(store, old), 2);
  assert.equal(store.latest().revision, 2);
  assert.equal(store.get(1).snapshot.entities[1].title, '制作标注软件');
  assert.equal(store.get(2).snapshot.entities[1].title, '阶段总结');
  assert.equal(await importLegacyWorkspace(store, old), 0);
});
test('SQLite creates a consistent standalone backup that can be opened independently', async t => {
  const root = await temporary(t), store = sqliteWorkspaceStore(join(root, 'main.sqlite'));
  t.after(() => store.close());
  const snapshot = syncSnapshot(workspace());
  store.write(0, snapshot);
  const saved = await store.backup(join(root, 'backups', 'copy.sqlite'));
  assert.ok((await stat(saved)).size > 0);
  const backup = sqliteWorkspaceStore(saved);
  t.after(() => backup.close());
  assert.equal(backup.latest().revision, 1);
  assert.equal(backup.latest().snapshot.entities[0].title, '数据标注');
  assert.rejects(store.backup(saved), /已存在/);
});
test('local browsers can access SQLite without a token, while remote and cross-site requests cannot', async t => {
  const store = sqliteWorkspaceStore(join(await temporary(t), 'focusos.sqlite'));
  t.after(() => store.close());
  const origin = 'http://localhost:3000';
  const request = (method, { local = true, auth = '', requestOrigin = origin, site = 'same-origin', data } = {}) => {
    const headers = { 'sec-fetch-site': site, referer: origin + '/' };
    if (requestOrigin) headers.origin = requestOrigin;
    if (auth) headers.authorization = 'Bearer ' + auth;
    if (data) headers['content-type'] = 'application/json';
    return workspaceSyncRequest(new Request(origin + '/api/workspace-sync?recycle=1', {
      method, headers, ...(data ? { body: JSON.stringify(data) } : {})
    }), { store, token: 'private-secret', direct: local });
  };
  const snapshot = syncSnapshot(workspace());
  assert.equal((await request('GET', { local: false })).status, 401);
  assert.equal((await request('GET', { local: true, requestOrigin: 'https://malicious.example' })).status, 401);
  assert.equal((await request('GET', { local: true, site: 'cross-site' })).status, 401);
  assert.equal((await request('GET', { local: true })).status, 200);
  assert.equal((await request('GET', { local: false, auth: 'private-secret' })).status, 200);
  assert.equal((await request('PUT', { local: false, data: { revision: 0, snapshot } })).status, 401);
  const saved = await request('PUT', { local: true, data: { revision: 0, snapshot } });
  assert.equal(saved.status, 200);
  assert.equal((await saved.json()).revision, 1);
  const storageInfo = workspaceStorageStatus(new Request(origin + '/api/workspace-storage', {
    headers: { 'sec-fetch-site': 'same-origin', referer: origin + '/' }
  }), { direct: true });
  assert.deepEqual(await storageInfo.json(), {
    backend: 'sqlite', automatic: true, manualConnection: true
  });
  const remoteInfo = workspaceStorageStatus(new Request(origin + '/api/workspace-storage'), { direct: false });
  assert.equal((await remoteInfo.json()).automatic, false);
});
