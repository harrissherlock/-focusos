import test from 'node:test';
import assert from 'node:assert/strict';
import {
  emptyState, upsert, saveTaskStep, removeTaskStep, taskStep, progress,
  saveInbox, saveInspiration, inboxConversionLink, moveToTrash,
  restoreRecord, validateState
} from '../src/domain.js';

const date = '2026-11-22';
function fixture() {
  let s = emptyState();
  upsert(s, { id: 'project', kind: 'project', title: '科研项目' }, date);
  upsert(s, { id: 'month', kind: 'month', title: '数据标注', parentId: 'project' }, date);
  upsert(s, { id: 'week', kind: 'week', title: '标注方案', parentId: 'month' }, date);
  upsert(s, { id: 'day', kind: 'day', title: '试用标注软件', parentId: 'week' }, date);
  return s;
}
function addPhase(s, entityId, title) {
  const next = saveTaskStep(s, entityId, { title });
  const phases = next.entities.find(e => e.id === entityId).steps;
  return { next, stepId: phases.at(-1).id };
}

test('monthly, weekly and daily tasks can have individually tracked phases', () => {
  let s = fixture();
  const month = addPhase(s, 'month', '数据标注调研'); s = month.next;
  const week = addPhase(s, 'week', '数据集规范讨论'); s = week.next;
  const day = addPhase(s, 'day', '标注软件制作'); s = day.next;
  assert.equal(taskStep(s, 'month', month.stepId).title, '数据标注调研');
  assert.equal(taskStep(s, 'week', week.stepId).title, '数据集规范讨论');
  assert.equal(taskStep(s, 'day', day.stepId).title, '标注软件制作');
  const owner = s.entities.find(e => e.id === 'day');
  assert.equal(progress(s, owner).percent, 0);
  owner.steps[0].done = true;
  assert.equal(progress(s, owner).percent, 100);
  s = saveTaskStep(s, 'day', { id: day.stepId, title: '制作数据标注系统' });
  assert.equal(taskStep(s, 'day', day.stepId).done, true);
  assert.equal(taskStep(s, 'day', day.stepId).title, '制作数据标注系统');
  assert.equal(validateState(JSON.parse(JSON.stringify(s))).entities.length, 4);
});
test('inbox and ideas can link individual phases and survive backup', () => {
  let s = fixture();
  const a = addPhase(s, 'month', '数据标注调研'); s = a.next;
  const b = addPhase(s, 'month', '数据标注软件制作'); s = b.next;
  s = saveInbox(s, { id: 'capture', title: '研究现有工具', entityId: 'month', stepId: a.stepId }, date);
  s = saveInspiration(s, { id: 'idea', title: '半自动标注策略', category: '科研',
    entityId: 'month', stepId: b.stepId }, '2026-11-22T12:00:00Z');
  assert.equal(s.inbox[0].stepId, a.stepId);
  assert.equal(s.inspirations[0].stepId, b.stepId);
  assert.deepEqual(inboxConversionLink(s, 'capture', 'week'), {
    sourceEntityId: 'month', sourceStepId: a.stepId, parentId: 'month'
  });
  const restored = validateState(JSON.parse(JSON.stringify(s)));
  assert.equal(restored.inbox[0].stepId, a.stepId);
  assert.equal(restored.inspirations[0].stepId, b.stepId);
  assert.throws(() => saveInbox(s, { title: '错误', entityId: 'week', stepId: b.stepId }), /关联任务环节不存在/);
  assert.throws(() => saveInspiration(s, { title: '错误', entityId: 'month', stepId: 'missing' }), /关联任务环节不存在/);
});
test('deleting a phase retains collected records under the original task', () => {
  let s = fixture();
  const added = addPhase(s, 'day', '制作软件'); s = added.next;
  s = saveInbox(s, { id: 'note', title: '待处理', entityId: 'day', stepId: added.stepId }, date);
  s = saveInspiration(s, { id: 'thought', title: '新方法', entityId: 'day', stepId: added.stepId });
  upsert(s, { id: 'converted', kind: 'day', title: '已转换事项', sourceEntityId: 'day',
    sourceStepId: added.stepId }, date);
  s = removeTaskStep(s, 'day', added.stepId);
  assert.equal(s.inbox[0].entityId, 'day');
  assert.equal(s.inbox[0].stepId, '');
  assert.equal(s.inspirations[0].stepId, '');
  assert.equal(s.entities.find(e => e.id === 'converted').sourceStepId, '');
  assert.equal(validateState(s).entities.length, 5);
});
test('task deletion and recovery restore phase-specific links', () => {
  let s = fixture();
  const added = addPhase(s, 'month', '调研'); s = added.next;
  s = saveInbox(s, { id: 'capture', title: '记录', entityId: 'month', stepId: added.stepId }, date);
  s = saveInspiration(s, { id: 'idea', title: '想法', entityId: 'month', stepId: added.stepId });
  upsert(s, { id: 'converted', kind: 'day', title: '来源记录', sourceEntityId: 'month',
    sourceStepId: added.stepId }, date);
  s = moveToTrash(s, 'entities', ['month']);
  assert.equal(s.inbox[0].stepId, '');
  assert.equal(s.inspirations[0].stepId, '');
  assert.equal(s.entities.find(e => e.id === 'converted').sourceStepId, '');
  s = restoreRecord(s, 'entities:month');
  assert.equal(s.inbox[0].stepId, added.stepId);
  assert.equal(s.inspirations[0].stepId, added.stepId);
  assert.equal(s.entities.find(e => e.id === 'converted').sourceStepId, added.stepId);
  assert.equal(validateState(s).entities.length, 5);
});
test('phase links respect validation and do not discard old task records', () => {
  let s = fixture();
  assert.throws(() => saveTaskStep(s, 'project', { title: '测试' }), /任务/);
  assert.throws(() => saveTaskStep(s, 'day', { title: '  ' }), /环节名称/);
  const added = addPhase(s, 'day', '准备数据'); s = added.next;
  s.entities.find(e => e.id === 'day').steps.push({ id: added.stepId, title: '重复', done: false });
  assert.throws(() => validateState(s), /任务环节无效/);
  s.entities.find(e => e.id === 'day').steps.pop();
  assert.equal(validateState(s).entities.find(e => e.id === 'day').steps[0].title, '准备数据');
});
