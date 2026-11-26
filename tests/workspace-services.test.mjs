import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { emptyState, saveInspiration, upsert, validateState, withoutEntities } from '../src/domain.js';
import { desktopReminderPlan } from '../src/desktop-reminders.js';
import { applySyncSnapshot, mergeSyncSnapshots, syncSnapshot } from '../src/workspace-sync.js';
import { workspaceStore, workspaceSyncRequest } from '../server/workspace-sync.js';
import { windowsReminderRequest, windowsReminderStore } from '../server/windows-reminders.js';

function example() {
  const state = emptyState();
  upsert(state, { id: 'p', kind: 'project', title: '论文', folderPath: 'D:\\private' });
  upsert(state, { id: 'd', kind: 'day', title: '修改图表', projectId: 'p' });
  return state;
}
async function temporary(t) {
  const root = await mkdtemp(join(tmpdir(), 'focusos-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

test('ideas can be standalone or linked and remain after deleting the associated item', () => {
  const old = example();
  delete old.inspirations;
  assert.deepEqual(validateState(old).inspirations, []);
  const now = '2026-11-19T12:00:00.000Z';
  let state = saveInspiration(old, { id: 'i', title: ' 比较方法 ', body: '记录', entityId: 'd' }, now);
  state = saveInspiration(state, { id: 'i', title: '比较模型', body: '记录', entityId: 'p' }, '2026-11-20T12:00:00.000Z');
  state = saveInspiration(state, { id: 'j', title: '新的灵感' }, now);
  assert.equal(state.inspirations[0].createdAt, now);
  assert.equal(state.inspirations[0].entityId, 'p');
  assert.equal(state.inspirations[1].entityId, '');
  const deleted = validateState(withoutEntities(state, ['p']));
  assert.equal(deleted.inspirations[0].entityId, '');
  assert.equal(deleted.inspirations[0].title, '比较模型');
});

test('synchronization preserves independent changes and identifies competing edits', () => {
  const state = example();
  state.settings.name = 'Local display name';
  state.vaults.push({ id: 'vault-a', name: 'Private' });
  const base = syncSnapshot(state), local = structuredClone(base), remote = structuredClone(base);
  local.entities[0].title = '论文进度';
  remote.entities[1].title = '修改新图表';
  remote.inspirations = saveInspiration(state, { id: 'i', title: '新的分析方法', entityId: 'p' }).inspirations;
  const merged = mergeSyncSnapshots(base, local, remote);
  assert.deepEqual(merged.conflicts, []);
  assert.equal(merged.structural, false);
  assert.equal(merged.snapshot.settings.name, 'Local display name');
  assert.equal(merged.snapshot.vaults, undefined);
  assert.equal(merged.snapshot.entities[0].folderPath, undefined);
  const updated = applySyncSnapshot(state, merged.snapshot);
  assert.equal(updated.settings.name, 'Local display name');
  assert.equal(updated.vaults[0].name, 'Private');
  assert.equal(updated.entities[0].folderPath, 'D:\\private');
  assert.equal(updated.entities[0].title, '论文进度');
  assert.equal(updated.entities[1].title, '修改新图表');
  assert.equal(updated.inspirations[0].entityId, 'p');
  const changedSettings = structuredClone(remote);
  changedSettings.settings.categories = ['科研', '科研/论文研究'];
  const shared = mergeSyncSnapshots(base, local, changedSettings);
  assert.deepEqual(shared.snapshot.settings.categories, ['科研', '科研/论文研究']);
  assert.deepEqual(applySyncSnapshot(state, shared.snapshot).settings.categories, ['科研', '科研/论文研究']);
  assert.equal(applySyncSnapshot(state, shared.snapshot).vaults[0].name, 'Private');
  remote.entities[0].title = '论文计划';
  assert.equal(mergeSyncSnapshots(base, local, remote).conflicts[0].id, 'p');
  assert.equal(mergeSyncSnapshots(base, local, remote, 'remote').snapshot.entities[0].title, '论文计划');
  assert.equal(mergeSyncSnapshots(base, local, remote, 'local').snapshot.inspirations.length, 1);
});

test('server authenticates requests, publishes a single concurrent update, and restores older revisions', async t => {
  const store = workspaceStore(await temporary(t));
  const request = (path = '', body, token = 'test-token') => workspaceSyncRequest(new Request('http://localhost/api/workspace-sync' + path, {
    method: body ? 'PUT' : 'GET',
    headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {})
  }), { store, token: 'test-token' });
  const snapshot = syncSnapshot(example());
  assert.equal((await request('', null, 'incorrect')).status, 401);
  assert.equal((await request()).status, 200);
  const result = await Promise.all([request('', { revision: 0, snapshot }), request('', { revision: 0, snapshot })]);
  assert.deepEqual(result.map(response => response.status).sort(), [200, 409]);
  const update = structuredClone(snapshot);
  update.entities[0].title = '项目更新';
  assert.equal((await request('', { revision: 1, snapshot: update })).status, 200);
  const previous = await (await request('?revision=1')).json();
  const restored = await (await request('', { revision: 2, snapshot: previous.snapshot })).json();
  assert.equal(restored.revision, 3);
  assert.equal(restored.snapshot.entities[0].title, '论文');
  assert.deepEqual((await (await request('?history')).json()).versions.map(row => row.revision), [3, 2, 1]);
});

test('desktop reminder conversion respects lead time, completion, and overdue window', () => {
  const state = example();
  state.entities[1].remindAt = '2026-11-19T09:00:00.000Z';
  state.events.push(
    { id: 'live', title: '汇报', date: '2026-11-20', time: '09:00', minutes: 30 },
    { id: 'done', title: '已完成', date: '2026-11-20', done: true },
    { id: 'past', title: '旧日程', date: '2026-10-10' });
  const plan = desktopReminderPlan(state, new Date('2026-11-19T12:00:00Z'));
  assert.deepEqual(plan.map(row => row.id).sort(), ['event:live', 'task:d']);
  assert.equal(plan.find(row => row.id === 'event:live').at, new Date('2026-11-20T08:30').toISOString());
});

test('desktop registration persists the plan, rejects remote writes, and preserves a plan if registration fails', async t => {
  const plans = [];
  const store = windowsReminderStore(await temporary(t), async (registration, path) => {
    assert.ok(registration.endsWith('register.ps1'));
    const plan = JSON.parse(await readFile(path, 'utf8'));
    plans.push(plan);
    if (plan.reminders[0]?.title === 'error') throw new Error('registration failed');
  });
  const url = 'http://localhost:3000/api/windows-reminders';
  const run = (plan, options = {}) => windowsReminderRequest(new Request(url, {
    method: plan ? 'PUT' : 'GET',
    headers: { origin: options.origin || new URL(url).origin, 'content-type': 'application/json' },
    ...(plan ? { body: JSON.stringify(plan) } : {})
  }), { store, direct: options.direct ?? true, supported: true });
  const reminders = [{ id: 'task:d', title: '修改图表', at: '2026-11-20T12:00:00.000Z' }];
  const enabled = { enabled: true, reminders };
  assert.deepEqual(await (await run(enabled, { direct: false })).json(), { supported: false, enabled: false });
  assert.equal((await run(enabled, { origin: 'https://other.example' })).status, 403);
  assert.equal((await run(enabled)).status, 200);
  assert.equal((await run(enabled)).status, 200);
  assert.deepEqual(plans, [enabled]);
  assert.equal((await run({ enabled: true, reminders: [{ ...reminders[0], title: 'error' }] })).status, 500);
  assert.deepEqual(await store.read(), enabled);
  assert.equal((await run({ enabled: false, reminders })).status, 200);
  assert.deepEqual(await store.read(), { enabled: false, reminders: [] });
});
