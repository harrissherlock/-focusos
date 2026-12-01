import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyState,upsert,saveTaskStep,saveBoardTask,rollForward,validateState} from '../src/domain.js';
import {manualTaskProgress,saveTaskProgress,deleteTaskProgress,progressSummary} from '../src/task-progress.js';
const sample=()=>{
  let state=emptyState();
  upsert(state,{id:'p',kind:'project',title:'研究项目'});
  for(const kind of ['month','week','day'])upsert(state,{
    id:kind,kind,title:kind+' 工作',period:'2026-11-30',projectId:'p'
  },'2026-11-30');
  state=saveTaskStep(state,'day',{title:'训练环节'});
  state=saveBoardTask(state,{id:'board',title:'训练看板',period:'2026-11-30'},'2026-11-30');
  return state;
};
const fields=(date,text,percent='',nextSteps='')=>({date,text,nextSteps,percent});
test('progress is hidden by default and text notes preserve completion status and rollover',()=>{
  let s=sample();
  assert.ok(s.entities.every(row=>manualTaskProgress(row)===null));
  s=saveTaskProgress(s,'entity','day','',fields('2026-11-30','完成模型构建'));
  assert.equal(s.entities.find(x=>x.id==='day').progressPercent,null);
  assert.equal(s.entities.find(x=>x.id==='day').status,'active');
  rollForward(s,'2026-12-01');
  const day=s.entities.find(x=>x.id==='day');
  assert.equal(day.period,'2026-12-01');
  assert.equal(day.progressEntries[0].date,'2026-11-30');
  assert.equal(day.progressEntries[0].text,'完成模型构建');
  assert.equal(day.status,'active');
  assert.equal(validateState(s).entities.length,4);
});
test('all task levels, steps and board cards accept optional manual percentages and edits',()=>{
  let s=sample();
  for(const id of ['p','month','week','day']){
    s=saveTaskProgress(s,'entity',id,'',fields('2026-11-30','完成部分工作',60));
    assert.equal(manualTaskProgress(s.entities.find(x=>x.id===id)),60);
  }
  const step=s.entities.find(x=>x.id==='day').steps[0];
  s=saveTaskProgress(s,'step','day',step.id,fields('2026-11-30','训练50轮',35));
  s=saveTaskProgress(s,'board','board','',fields('2026-11-30','完成前处理',75));
  assert.equal(s.boardTasks[0].stage,'todo');
  assert.equal(s.entities.find(x=>x.id==='day').steps[0].progressPercent,35);
  const entry=s.boardTasks[0].progressEntries[0];
  s=saveTaskProgress(s,'board','board','',fields('2026-11-30','修订说明',0),entry.id);
  assert.equal(manualTaskProgress(s.boardTasks[0]),0);
  s=deleteTaskProgress(s,'board','board','',entry.id);
  assert.equal(manualTaskProgress(s.boardTasks[0]),null);
  assert.equal(validateState(s).boardTasks.length,1);
  assert.equal(progressSummary(s,'2026-11-30','2026-11-30').taskCount,5);
});
test('progress records remain intact after editing a nested task step',()=>{
  let s=sample(),id=s.entities.find(x=>x.id==='day').steps[0].id;
  s=saveTaskProgress(s,'step','day',id,fields('2026-11-30','实验记录','', '开展对照测试'));
  s=saveTaskStep(s,'day',{id,title:'训练环节更新'});
  assert.equal(s.entities.find(x=>x.id==='day').steps[0].progressEntries[0].text,'实验记录');
  assert.equal(validateState(s).entities.length,4);
});
test('invalid percentages, dates and records are rejected',()=>{
  let s=sample();
  assert.throws(()=>saveTaskProgress(s,'entity','day','',fields('2026-11-30','',101)),/进度/);
  assert.throws(()=>saveTaskProgress(s,'entity','day','',fields('2026-02-30','记录')),/日期/);
  assert.throws(()=>saveTaskProgress(s,'entity','day','',fields('2026-11-30','')),/请填写/);
  s.entities[0].progressPercent=-2;
  assert.throws(()=>validateState(s),/进度/);
});

test('clearing a manually entered percentage hides it without removing dated notes',()=>{
  let s=sample();
  s=saveTaskProgress(s,'entity','day','',fields('2026-11-30','阶段进展',60));
  s=saveTaskProgress(s,'entity','day','',fields('2026-12-01','新的文字说明'));
  const day=s.entities.find(x=>x.id==='day');
  assert.equal(day.progressPercent,null);
  assert.equal(day.progressEntries.length,2);
  s=saveTaskProgress(s,'entity','day','',fields('2026-12-01','',75));
  assert.equal(manualTaskProgress(s.entities.find(x=>x.id==='day')),75);
  s=saveTaskProgress(s,'entity','day','',fields('2026-12-01',''));
  assert.equal(manualTaskProgress(s.entities.find(x=>x.id==='day')),null);
  assert.equal(s.entities.find(x=>x.id==='day').progressEntries.length,3);
});
