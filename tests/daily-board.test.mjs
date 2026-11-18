import test from 'node:test';
import assert from 'node:assert/strict';
import {
  emptyState, upsert, rollForward, validateState, setDone, withoutDailyTask,
  boardTaskContext, moveBoardTask, saveBoardTask, withoutBoardTask
} from '../src/domain.js';

const today = '2026-11-18';
const tomorrow = '2026-11-19';
const add = (state, id, extra = {}) => upsert(state, { kind: 'day', id, title: id, ...extra }, today);
const board = (state, id, extra = {}) => saveBoardTask(state, { id, title: id, ...extra }, today);

test('board tasks have their own dates and completion, without changing a linked daily task', () => {
  let state = emptyState();
  add(state, 'parent');
  state = board(state, 'first', { dailyTaskId: 'parent' });
  state = board(state, 'second', { dailyTaskId: 'parent' });
  state = moveBoardTask(state, 'first', 'doing', today);
  state = moveBoardTask(state, 'second', 'waiting', today);
  state = moveBoardTask(state, 'first', 'done', today);
  assert.equal(state.boardTasks[0].completedAt, today);
  assert.equal(state.entities[0].status, 'active');
  assert.equal(state.entities[0].completedAt, undefined);
  setDone(state, 'parent', true, today);
  assert.equal(state.boardTasks[1].stage, 'waiting');
  rollForward(state, tomorrow);
  assert.deepEqual(state.boardTasks.map(row => [row.stage, row.period]), [['done', today], ['waiting', tomorrow]]);
  assert.deepEqual(state.entities[0].history, []);
  assert.deepEqual(state.logs, []);
  assert.throws(() => moveBoardTask(state, 'first', 'doing', tomorrow), /只有今日看板/);
});

test('board tasks inherit the current weekly and monthly associations and can also be independent', () => {
  let state = emptyState();
  upsert(state, { id: 'project', kind: 'project', title: '论文项目' }, today);
  upsert(state, { id: 'month', kind: 'month', title: '准备投稿', parentId: 'project' }, today);
  upsert(state, { id: 'week', kind: 'week', title: '完成修改', parentId: 'month' }, today);
  const otherWeek = upsert(state, { id: 'other-week', kind: 'week', title: '完成回复' }, today);
  const daily = add(state, 'parent', { parentId: 'week' });
  state = board(state, 'linked', { dailyTaskId: daily.id });
  state = board(state, 'independent');
  assert.deepEqual(Object.values(boardTaskContext(state, state.boardTasks[0].dailyTaskId)).map(row => row?.id),
    ['parent', 'week', 'month', 'project']);
  assert.ok(Object.values(boardTaskContext(state, '')).every(row => !row));
  upsert(state, { ...daily, parentId: otherWeek.id }, today);
  const restored = validateState(JSON.parse(JSON.stringify(state)));
  assert.deepEqual(Object.values(boardTaskContext(restored, restored.boardTasks[0].dailyTaskId)).map(row => row?.id),
    ['parent', 'other-week', undefined, undefined]);
  assert.throws(() => board(state, 'invalid', { dailyTaskId: 'month' }), /请选择一条每日任务/);
  assert.equal(withoutBoardTask(state, 'linked').entities.length, state.entities.length);
});

test('existing backups preserve explicit board progress without creating a card for every daily task', () => {
  const old = emptyState();
  delete old.boardTasks;
  add(old, 'board-user', { dayStage: 'waiting' });
  add(old, 'list-user');
  const migrated = validateState(old);
  assert.deepEqual(migrated.boardTasks.map(row => [row.id, row.dailyTaskId, row.stage]), [
    ['board-board-user', 'board-user', 'waiting']
  ]);
  assert.equal(migrated.entities.length, 2);
  const deleted = withoutBoardTask(migrated, 'board-board-user');
  assert.deepEqual(validateState(deleted).boardTasks, []);
});

test('deleting a daily task preserves its parent, sibling and linked board tasks', () => {
  let state = emptyState();
  const week = upsert(state, { id: 'week-parent', kind: 'week', title: '完成论文修改' }, today);
  const task = add(state, 'edit-figures', {
    parentId: week.id, status: 'done', completedAt: today,
    steps: [{ id: 'draft', title: '检查图注', done: true }]
  });
  const sibling = add(state, 'edit-text', { parentId: week.id });
  state = board(state, 'work-card', { dailyTaskId: task.id });
  state.logs.push({ id: 'log-task', entityId: task.id, text: '已修改', at: today });
  state.logs.push({ id: 'log-week', entityId: week.id, text: '本周重点', at: today });
  state.links.push({ id: 'link-task', entityId: task.id, noteId: 'note', vaultId: 'vault', path: '论文.md' });
  state.links.push({ id: 'link-sibling', entityId: sibling.id, noteId: 'note', vaultId: 'vault', path: '论文.md' });
  const next = validateState(withoutDailyTask(state, task.id));
  assert.deepEqual(next.entities.map(item => item.id), [week.id, sibling.id]);
  assert.equal(next.entities.find(item => item.id === sibling.id).parentId, week.id);
  assert.deepEqual(next.links.map(link => link.id), ['link-sibling']);
  assert.deepEqual(next.logs.map(entry => entry.id), ['log-week']);
  assert.deepEqual(next.boardTasks.map(card => [card.id, card.dailyTaskId]), [['work-card', '']]);
  assert.equal(state.entities.length, 3);
  assert.throws(() => withoutDailyTask(state, week.id), /每日任务不存在/);
});
