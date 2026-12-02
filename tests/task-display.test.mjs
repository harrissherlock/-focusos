import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyState,validateState,saveBoardTask} from '../src/domain.js';
import {taskColor,taskView,periodTaskSummary,filterPlanMetric,saveTaskDisplay,
  defaultTaskTypeColors} from '../src/task-display.js';

test('daily weekly monthly completion summaries include active and paused unfinished tasks',()=>{
  const rows=[{status:'active'},{status:'done'},{status:'paused'},{status:'done'}];
  assert.deepEqual(periodTaskSummary(rows),{total:4,done:2,open:2});
  assert.equal(filterPlanMetric(rows,'done').length,2);
  assert.equal(filterPlanMetric(rows,'open').length,2);
  assert.equal(filterPlanMetric(rows,'all').length,4);
});
test('board summary counts all finished and unfinished board statuses',()=>{
  const rows=[{stage:'todo'},{stage:'in-progress'},{stage:'waiting'},{stage:'done'}];
  assert.deepEqual(periodTaskSummary(rows,row=>row.stage==='done'),{total:4,done:1,open:3});
  assert.equal(filterPlanMetric(rows,'open',row=>row.stage==='done').length,3);
});
test('task views persist independently for projects, monthly, weekly, daily and boards',()=>{
  let state=emptyState();
  for(const key of ['project','month','week','day','board','global-board','backlog']){
    state=saveTaskDisplay(state,{kind:'view',key,value:'rows'});
    assert.equal(taskView(state.settings,key),'rows');
  }
  state=saveTaskDisplay(state,{kind:'view',key:'month',value:'cards'});
  assert.equal(taskView(state.settings,'month'),'cards');
  assert.equal(taskView(state.settings,'day'),'rows');
  assert.equal(validateState(state).softwareProjects.length,0);
});
test('category-specific colors take precedence over task type defaults and inherit to subcategories',()=>{
  let s=emptyState();
  assert.equal(taskColor(s.settings,'day','科研/模型训练'),defaultTaskTypeColors.day);
  s=saveTaskDisplay(s,{kind:'type-color',key:'day',value:'#112233'});
  assert.equal(taskColor(s.settings,'day','科研/模型训练'),'#112233');
  s=saveTaskDisplay(s,{kind:'category-color',key:'科研',value:'#abcdef'});
  assert.equal(taskColor(s.settings,'day','科研/模型训练'),'#abcdef');
  s=saveTaskDisplay(s,{kind:'category-color',key:'科研/模型训练',value:'#123456'});
  assert.equal(taskColor(s.settings,'day','科研/模型训练'),'#123456');
  s=saveTaskDisplay(s,{kind:'reset-colors'});
  assert.equal(taskColor(s.settings,'day','科研/模型训练'),defaultTaskTypeColors.day);
});
test('invalid task modes and invalid colors do not modify saved settings',()=>{
  const s=emptyState();
  assert.throws(()=>saveTaskDisplay(s,{kind:'view',key:'day',value:'abc'}),/无效/);
  assert.throws(()=>saveTaskDisplay(s,{kind:'type-color',key:'board',value:'red'}),/无效/);
  assert.throws(()=>saveTaskDisplay(s,{kind:'category-color',key:'科研',value:'javascript:foo'}),/无效/);
  assert.deepEqual(s.settings.taskViews,undefined);
});

test('an old daily Kanban preference is retired while independent board records remain',()=>{
  let s=emptyState();
  s.settings.dailyLayout='board';
  s=saveBoardTask(s,{id:'board-existing',title:'测试任务',period:'2026-12-02'},'2026-12-02');
  const restored=validateState(JSON.parse(JSON.stringify(s)));
  assert.equal(Object.hasOwn(restored.settings,'dailyLayout'),false);
  assert.equal(restored.boardTasks.length,1);
  assert.equal(restored.boardTasks[0].title,'测试任务');
});
