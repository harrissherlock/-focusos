import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { emptyState, moveToTrash, restoreRecord, saveBoardTask, saveInspiration, upsert, validateState } from '../src/domain.js';
import { applySyncSnapshot, mergeSyncSnapshots, syncSnapshot } from '../src/workspace-sync.js';
import { workspaceStore, workspaceSyncRequest } from '../server/workspace-sync.js';

const day = '2026-11-20';
function example() {
  let state = emptyState();
  upsert(state, { id: 'project', kind: 'project', title: 'Paper', folderPath: 'D:\\Paper' }, day);
  upsert(state, { id: 'other', kind: 'project', title: 'Other project' }, day);
  upsert(state, { id: 'month', kind: 'month', title: 'Analysis', parentId: 'project' }, day);
  upsert(state, { id: 'week', kind: 'week', title: 'Experiments', parentId: 'month' }, day);
  upsert(state, { id: 'task', kind: 'day', title: 'Check results', parentId: 'week', projectId: 'project' }, day);
  state = saveBoardTask(state, { id: 'card', title: 'Check labels', dailyTaskId: 'task', stage: 'doing' }, day);
  state = saveInspiration(state, { id: 'idea', title: 'Record background errors', entityId: 'project' });
  state.links.push({ id: 'link', entityId: 'project', noteId: 'note', vaultId: 'vault', path: 'Experiment.md' });
  state.logs.push({ id: 'log', entityId: 'project', text: 'Run complete', at: day });
  return state;
}
const item = (state, id) => state.entities.find(row => row.id === id);

test('recovering a deleted project restores its details and eligible associations', () => {
  const original = example();
  let state = moveToTrash(original, 'entities', ['project']);
  assert.equal(item(state, 'project'), undefined);
  assert.equal(item(state, 'month').parentId, '');
  assert.equal(state.inspirations[0].entityId, '');
  assert.equal(state.logs.length, 0);
  assert.equal(state.links.length, 0);
  item(state, 'task').projectId = 'other';
  upsert(state, { id: 'new', kind: 'day', title: 'New item' }, day);
  state = restoreRecord(validateState(JSON.parse(JSON.stringify(state))), 'entities:project');
  assert.equal(item(state, 'project').folderPath, 'D:\\Paper');
  assert.equal(item(state, 'month').parentId, 'project');
  assert.equal(item(state, 'task').projectId, 'other');
  assert.equal(state.inspirations[0].entityId, 'project');
  assert.equal(state.logs[0].id, 'log');
  assert.equal(state.links[0].path, 'Experiment.md');
  assert.equal(item(state, 'new').title, 'New item');
  assert.equal(state.trash.length, 0);
  assert.throws(() => restoreRecord(state, 'entities:project'), /不在回收站/);
});

test('records deleted in the same batch can be recovered independently in either order', () => {
  for (const [first, second] of [['week', 'task'], ['task', 'week']]) {
    let state = moveToTrash(example(), 'entities', ['week', 'task']);
    assert.equal(state.boardTasks[0].dailyTaskId, '');
    state = restoreRecord(state, 'entities:' + first);
    assert.ok(item(state, first));
    assert.equal(item(state, second), undefined);
    assert.equal(state.trash.length, 1);
    state = restoreRecord(state, 'entities:' + second);
    assert.equal(item(state, 'task').parentId, 'week');
    assert.equal(state.boardTasks[0].dailyTaskId, 'task');
    assert.equal(state.boardTasks[0].stage, 'doing');
  }
});

test('a dependent removed after its parent regains its association when both are recovered', () => {
  let state = moveToTrash(example(), 'entities', ['project']);
  state = moveToTrash(state, 'inspirations', ['idea']);
  state = restoreRecord(state, 'entities:project');
  assert.deepEqual(state.inspirations, []);
  state = restoreRecord(state, 'inspirations:idea');
  assert.equal(state.inspirations[0].entityId, 'project');
});

test('calendar, capture, and board records retain their original values', () => {
  const state = example();
  state.events.push({ id: 'event', title: 'Meeting', date: day, time: '09:30', minutes: 10, done: true });
  state.inbox.push({ id: 'inbox', title: 'Read paper', notes: 'Check the appendix' });
  for (const collection of ['boardTasks', 'events', 'inbox', 'inspirations']) {
    const original = state[collection][0];
    const deleted = moveToTrash(state, collection, [original.id]);
    assert.deepEqual(deleted[collection], []);
    assert.deepEqual(restoreRecord(deleted, collection + ':' + original.id)[collection], [original]);
  }
  const old = structuredClone(state);
  delete old.trash;
  assert.deepEqual(validateState(old).trash, []);
  const invalid = moveToTrash(state, 'entities', ['project']);
  invalid.trash[0].references[0].field = 'title';
  assert.throws(() => validateState(invalid), /回收站关联记录无效/);
});

test('sync redacts private paths and retains them on the device across remote deletion and restore', () => {
  const local = example();
  const removed = syncSnapshot(moveToTrash(local, 'entities', ['project']));
  assert.equal(removed.trash[0].record.folderPath, undefined);
  assert.equal(removed.trash[0].links, undefined);
  const synced = applySyncSnapshot(local, removed);
  assert.equal(synced.trash[0].record.folderPath, 'D:\\Paper');
  assert.equal(synced.trash[0].links[0].path, 'Experiment.md');
  const remote = restoreRecord(applySyncSnapshot(emptyState(), removed), 'entities:project');
  assert.equal(item(remote, 'project').folderPath, undefined);
  const regained = applySyncSnapshot(synced, syncSnapshot(remote));
  assert.equal(item(regained, 'project').folderPath, 'D:\\Paper');
  assert.equal(regained.links[0].path, 'Experiment.md');
  assert.equal(regained.trash.length, 0);
});

test('sync merges unrelated edits and resolves an edit versus deletion as one record', () => {
  const state = example();
  const base = syncSnapshot(state);
  const removed = syncSnapshot(moveToTrash(state, 'entities', ['task']));
  const remote = structuredClone(base);
  remote.entities.find(row => row.id === 'other').title = 'Other edits';
  const merged = mergeSyncSnapshots(base, removed, remote);
  assert.deepEqual(merged.conflicts, []);
  assert.equal(merged.snapshot.trash.length, 1);
  assert.equal(item(merged.snapshot, 'other').title, 'Other edits');
  item(remote, 'task').title = 'Edited title';
  const preferred = mergeSyncSnapshots(base, removed, remote, 'remote');
  assert.equal(preferred.structural, false);
  assert.equal(item(preferred.snapshot, 'task').title, 'Edited title');
  assert.equal(preferred.snapshot.trash.length, 0);
});

test('server retains recycle bin records when an older client writes a revision', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'focusos-recycle-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const store = workspaceStore(dir);
  async function request(query, payload) {
    return workspaceSyncRequest(new Request('http://localhost/api/workspace-sync' + query, {
      method: payload ? 'PUT' : 'GET', headers: { Authorization: 'Bearer test-token', 'Content-Type': 'application/json' },
      body: payload && JSON.stringify(payload)
    }), { store, token: 'test-token' });
  }
  const snapshot = syncSnapshot(moveToTrash(example(), 'inspirations', ['idea']));
  assert.equal((await request('?recycle=1', { revision: 0, snapshot })).status, 200);
  const old = (await (await request('')).json()).snapshot;
  assert.equal(old.trash, undefined);
  old.entities[0].title = 'Updated by an older device';
  assert.equal((await request('', { revision: 1, snapshot: old })).status, 200);
  const latest = await (await request('?recycle=1')).json();
  assert.equal(latest.snapshot.trash[0].record.title, 'Record background errors');
  assert.equal(latest.snapshot.entities[0].title, 'Updated by an older device');
});
