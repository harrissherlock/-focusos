import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, upsert, rollForward, suspend, setDone, migrate, validateState, planningOverview, finishPlanning, reviewOverview, savePeriodReview } from '../src/domain.js';

test('weekly planning reads existing carried tasks and due daily backlog', () => {
  const s = emptyState();
  upsert(s, { id: 'w1', kind: 'week', title: 'Research', period: '2026-11-02' }, '2026-11-02');
  upsert(s, { id: 'd1', kind: 'day', title: 'Write report' }, '2026-11-09');
  suspend(s, 'd1', [], '2026-11-09');
  rollForward(s, '2026-11-16');
  const overview = planningOverview(s, 'week', '2026-11-16');
  assert.equal(overview.active.length, 1);
  assert.equal(overview.carried[0].id, 'w1');
  assert.equal(overview.reminders[0].id, 'd1');
  assert.equal(s.entities.filter(e => e.id === 'w1').length, 1);
});

test('monthly planner includes monthly backlog and preserves suspended records', () => {
  const s = emptyState();
  upsert(s, { id: 'm1', kind: 'month', title: 'Paper', period: '2026-11-01' }, '2026-11-02');
  upsert(s, { id: 'w1', kind: 'week', title: 'Review' }, '2026-11-10');
  suspend(s, 'w1', [], '2026-11-10');
  rollForward(s, '2026-12-01');
  const overview = planningOverview(s, 'month', '2026-12-01');
  assert.deepEqual(overview.carried.map(e => e.id), ['m1']);
  assert.deepEqual(overview.reminders.map(e => e.id), ['w1']);
  assert.equal(s.entities.find(e => e.id === 'w1').status, 'paused');
});

test('completed planning is stored once for the same period and survives export and restore', () => {
  const s = emptyState();
  const first = finishPlanning(s, 'week', '2026-11-10');
  const second = finishPlanning(s, 'week', '2026-11-11');
  assert.equal(first.id, second.id);
  assert.equal(s.planningSessions.length, 1);
  const restored = validateState(JSON.parse(JSON.stringify(s)));
  assert.equal(planningOverview(restored, 'week', '2026-11-10').session.id, first.id);
});

test('reviews derive current completion and rollover numbers from shared task records', () => {
  const s = emptyState();
  upsert(s, { id: 'd1', kind: 'day', title: 'Edit', period: '2026-11-09' }, '2026-11-09');
  rollForward(s, '2026-11-10');
  let result = reviewOverview(s, 'week', '2026-11-11');
  assert.equal(result.rollovers.length, 1);
  assert.equal(result.completed.length, 0);
  setDone(s, 'd1', true, '2026-11-11');
  result = reviewOverview(s, 'week', '2026-11-11');
  assert.equal(result.completed.length, 1);
  assert.equal(result.rollovers.length, 1);
  assert.equal(reviewOverview(s, 'month', '2026-11-11').completed.length, 1);
  assert.equal(reviewOverview(s, 'week', '2026-11-16').completed.length, 0);
});

test('notes for weekly and monthly reviews remain editable and independent', () => {
  const s = emptyState();
  const a = savePeriodReview(s, 'week', '2026-11-10', { summary: 'A', challenges: '', nextSteps: '' });
  const b = savePeriodReview(s, 'month', '2026-11-10', { summary: 'Month', challenges: '', nextSteps: '' });
  const updated = savePeriodReview(s, 'week', '2026-11-13', { summary: 'Updated', challenges: 'Issue', nextSteps: 'Improve' });
  assert.equal(a.id, updated.id);
  assert.equal(b.id === a.id, false);
  assert.equal(s.periodReviews.length, 2);
  const restored = validateState(JSON.parse(JSON.stringify(s)));
  assert.equal(reviewOverview(restored, 'week', '2026-11-09').review.summary, 'Updated');
  assert.equal(reviewOverview(restored, 'month', '2026-11-01').review.summary, 'Month');
});

test('older version 2 backups gain optional planning collections without altering tasks', () => {
  const s = emptyState();
  upsert(s, { id: 'd1', kind: 'day', title: 'Existing task' }, '2026-11-10');
  delete s.periodReviews;
  delete s.planningSessions;
  const imported = migrate(s);
  assert.deepEqual(imported.periodReviews, []);
  assert.deepEqual(imported.planningSessions, []);
  assert.equal(imported.entities[0].id, 'd1');
});

test('import rejects duplicate review periods and malformed planning records', () => {
  const s = emptyState();
  savePeriodReview(s, 'week', '2026-11-10', { summary: '', challenges: '', nextSteps: '' });
  const extra = structuredClone(s.periodReviews[0]);
  extra.id = 'second';
  s.periodReviews.push(extra);
  assert.throws(() => validateState(s), /周期重复/);
  s.periodReviews.pop();
  s.planningSessions.push({ id: 'bad', kind: 'week', period: '2026-11-10', completedAt: 'now' });
  assert.throws(() => validateState(s), /规划记录无效/);
});

test('review input length and unsupported periods are rejected', () => {
  const s = emptyState();
  assert.throws(() => savePeriodReview(s, 'week', '2026-11-10', { summary: 'x'.repeat(5001) }), /5000/);
  assert.throws(() => planningOverview(s, 'day', '2026-11-10'), /周期无效/);
});
