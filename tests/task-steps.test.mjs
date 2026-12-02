import test from 'node:test';
import assert from 'node:assert/strict';
import {
  emptyState, upsert, saveTaskStep, removeTaskStep, taskStep, progress,
  saveInbox, saveInspiration, inboxConversionLink, taskStepRows, taskStepPath, moveToTrash,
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
function addPhase(s, entityId, title, parentId = '') {
  const next = saveTaskStep(s, entityId, { title, parentId });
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
  const projectPhase = addPhase(s, 'project', '资料整理'); s = projectPhase.next;
  assert.equal(taskStep(s, 'project', projectPhase.stepId).title, '资料整理');
  assert.throws(() => saveTaskStep(s, 'day', { title: '  ' }), /环节名称/);
  const added = addPhase(s, 'day', '准备数据'); s = added.next;
  s.entities.find(e => e.id === 'day').steps.push({ id: added.stepId, title: '重复', done: false });
  assert.throws(() => validateState(s), /任务环节无效/);
  s.entities.find(e => e.id === 'day').steps.pop();
  assert.equal(validateState(s).entities.find(e => e.id === 'day').steps[0].title, '准备数据');
});

test('nested task explorer supports multiple levels, ordered traversal and breadcrumb paths', () => {
  let s = fixture();
  const a = addPhase(s, 'month', '数据标注调研'); s = a.next;
  const b = addPhase(s, 'month', '软件产品比较', a.stepId); s = b.next;
  const c = addPhase(s, 'month', '评估现有标注工具', b.stepId); s = c.next;
  const d = addPhase(s, 'month', '数据标注软件制作'); s = d.next;
  assert.equal(taskStep(s, 'month', b.stepId).parentId, a.stepId);
  assert.deepEqual(taskStepPath(s, 'month', c.stepId), ['数据标注调研', '软件产品比较', '评估现有标注工具']);
  assert.deepEqual(taskStepRows(s.entities.find(e => e.id === 'month')).map(row => row.depth), [0, 1, 2, 0]);
  assert.throws(() => saveTaskStep(s, 'month', { id: a.stepId, title: '调研', parentId: c.stepId }), /不能关联自身或其下级/);
  assert.throws(() => saveTaskStep(s, 'month', { title: '无效关联', parentId: 'unknown' }), /上级环节/);
  s = saveTaskStep(s, 'month', { id: d.stepId, title: '标注系统研发', parentId: b.stepId });
  assert.deepEqual(taskStepPath(s, 'month', d.stepId), ['数据标注调研', '软件产品比较', '标注系统研发']);
  assert.equal(validateState(s).entities.length, 4);
});
test('subtree removal safely retains the closest surviving parent for all linked records', () => {
  let s = fixture();
  const a = addPhase(s, 'month', '调研'); s = a.next;
  const b = addPhase(s, 'month', '调研已有工具', a.stepId); s = b.next;
  const c = addPhase(s, 'month', '评估界面', b.stepId); s = c.next;
  const d = addPhase(s, 'month', '独立实验'); s = d.next;
  s = saveInbox(s, { id: 'inbox-linked', title: '素材', entityId: 'month', stepId: c.stepId }, date);
  s = saveInspiration(s, { id: 'idea-linked', title: '改进方案', entityId: 'month', stepId: b.stepId });
  upsert(s, { id: 'converted', kind: 'day', title: '执行计划', sourceEntityId: 'month', sourceStepId: c.stepId }, date);
  s = removeTaskStep(s, 'month', b.stepId);
  assert.equal(taskStep(s, 'month', c.stepId), null);
  assert.equal(taskStep(s, 'month', a.stepId).title, '调研');
  assert.equal(taskStep(s, 'month', d.stepId).title, '独立实验');
  assert.equal(s.inbox[0].stepId, a.stepId);
  assert.equal(s.inspirations[0].stepId, a.stepId);
  assert.equal(s.entities.find(e => e.id === 'converted').sourceStepId, a.stepId);
  assert.equal(validateState(s).inbox[0].stepId, a.stepId);
});
test('nested phases from older backups remain readable without explicit parentId', () => {
  let s = fixture();
  const a = addPhase(s, 'day', '旧步骤'); s = a.next;
  delete s.entities.find(e => e.id === 'day').steps[0].parentId;
  const restored = validateState(JSON.parse(JSON.stringify(s)));
  assert.equal(taskStepRows(restored.entities.find(e => e.id === 'day'))[0].depth, 0);
  const b = addPhase(restored, 'day', '新增下级步骤', a.stepId);
  assert.equal(taskStepPath(b.next, 'day', b.stepId).join(' / '), '旧步骤 / 新增下级步骤');
  const invalid = structuredClone(b.next);
  invalid.entities.find(e => e.id === 'day').steps.find(step => step.id === a.stepId).parentId = b.stepId;
  assert.throws(() => validateState(invalid), /任务环节不能循环关联/);
});

test('project hierarchy can be organized with folder-like nested categories', () => {
  let s = fixture();
  const research = addPhase(s, 'project', '科研'); s = research.next;
  const annotation = addPhase(s, 'project', '数据标注', research.stepId); s = annotation.next;
  const prototype = addPhase(s, 'project', '标注软件制作', annotation.stepId); s = prototype.next;
  const owner = s.entities.find(e => e.id === 'project');
  assert.deepEqual(taskStepPath(s, owner.id, prototype.stepId), ['科研', '数据标注', '标注软件制作']);
  s = saveInbox(s, { id: 'idea-source', title: '任务', entityId: 'project', stepId: prototype.stepId }, date);
  assert.equal(s.inbox[0].stepId, prototype.stepId);
  assert.equal(validateState(s).inbox[0].entityId, owner.id);
  s = removeTaskStep(s, owner.id, annotation.stepId);
  assert.equal(s.inbox[0].stepId, research.stepId);
  assert.equal(taskStep(s, owner.id, prototype.stepId), null);
});
