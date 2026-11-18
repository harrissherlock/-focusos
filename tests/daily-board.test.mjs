import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, upsert, dailyStage, moveDailyTask, rollForward, validateState, suspend, setDone } from '../src/domain.js';

const today = '2026-11-18';
const tomorrow = '2026-11-19';
const add = (state, id, extra = {}) => upsert(state, { kind: 'day', id, title: id, ...extra }, today);

test('existing tasks get a default column while multiple tasks can advance independently', () => {
  const state = emptyState();
  const first = add(state, 'first');
  const second = add(state, 'second');
  const waiting = add(state, 'waiting');
  assert.equal(dailyStage(first), 'todo');
  moveDailyTask(state, first.id, 'doing', today);
  moveDailyTask(state, second.id, 'doing', today);
  moveDailyTask(state, waiting.id, 'waiting', today);
  const restored = validateState(JSON.parse(JSON.stringify(state)));
  assert.deepEqual(restored.entities.map(dailyStage), ['doing', 'doing', 'waiting']);
  assert.equal(rollForward(restored, tomorrow), 3);
  assert.deepEqual(restored.entities.map(dailyStage), ['doing', 'doing', 'waiting']);
  assert.ok(restored.entities.every(e => e.period === tomorrow && e.originalPeriod === today && e.status === 'active'));
});

test('completing and reopening a card shares task completion with the list and reports', () => {
  const state = emptyState();
  const item = add(state, 'draft');
  moveDailyTask(state, item.id, 'doing', today);
  moveDailyTask(state, item.id, 'done', today);
  assert.equal(item.completedAt, today);
  assert.equal(item.status, 'done');
  assert.equal(moveDailyTask(state, item.id, 'done', today), false);
  assert.equal(item.history.filter(entry => entry.action === 'complete').length, 1);
  setDone(state, item.id, false, today);
  assert.equal(dailyStage(item), 'doing');
  setDone(state, item.id, true, today);
  moveDailyTask(state, item.id, 'waiting', today);
  assert.equal(item.completedAt, '');
  assert.equal(item.status, 'active');
  assert.equal(dailyStage(item), 'waiting');
  assert.equal(item.history.at(-1).toStage, 'waiting');
});

test('moving a board card cannot resume backlog tasks or change tasks from a different day', () => {
  const state = emptyState();
  const paused = add(state, 'paused');
  suspend(state, paused.id, [], today);
  const future = add(state, 'future', { period: tomorrow });
  const old = add(state, 'old', { period: '2026-11-17', status: 'done', completedAt: '2026-11-17' });
  for (const item of [paused, future, old]) {
    assert.throws(() => moveDailyTask(state, item.id, 'doing', today), /只有今日任务/);
  }
  assert.equal(paused.status, 'paused');
  assert.equal(old.completedAt, '2026-11-17');
  assert.equal(dailyStage(future), 'todo');
  assert.throws(() => moveDailyTask(state, add(state, 'invalid').id, 'paused', today), /看板状态无效/);
});
