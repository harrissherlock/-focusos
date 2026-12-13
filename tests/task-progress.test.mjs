import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyState,upsert,saveTaskStep,saveBoardTask,rollForward,validateState} from '../src/domain.js';
import {manualTaskProgress,saveTaskProgress,deleteTaskProgress,progressSummary,relatedProgressScope} from '../src/task-progress.js';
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

test('linked progress follows nested parents, project references and boards',()=>{
  let s=emptyState();
  upsert(s,{id:'projA',kind:'project',title:'项目 A'});
  upsert(s,{id:'projB',kind:'project',title:'项目 B'});
  upsert(s,{id:'monthA',kind:'month',title:'月度',projectId:'projA',period:'2026-11-01'});
  upsert(s,{id:'weekA',kind:'week',title:'周计划',parentId:'monthA',period:'2026-11-30'});
  upsert(s,{id:'dayA',kind:'day',title:'训练',parentId:'weekA',period:'2026-11-30'});
  upsert(s,{id:'directDay',kind:'day',title:'直属项目',projectId:'projA',period:'2026-11-30'});
  s=saveTaskProgress(s,'entity','dayA','',fields('2026-11-30','训练完成50轮',70));
  s=saveTaskProgress(s,'entity','directDay','',fields('2026-11-30','数据准备',40));
  s=saveBoardTask(s,{id:'boardA',title:'看板训练',period:'2026-11-30',dailyTaskId:'dayA',projectId:'projA'},'2026-11-30');
  let project=relatedProgressScope(s,'projA'),month=relatedProgressScope(s,'monthA'),week=relatedProgressScope(s,'weekA');
  assert.deepEqual(new Set(project.tasks.map(t=>t.id)),new Set(['monthA','weekA','dayA','directDay']));
  assert.deepEqual(new Set(month.tasks.map(t=>t.id)),new Set(['weekA','dayA']));
  assert.deepEqual(week.tasks.map(t=>t.id),['dayA']);
  assert.deepEqual(project.boards.map(t=>t.id),['boardA']);
  assert.deepEqual(month.boards.map(t=>t.id),['boardA']);
  assert.deepEqual(week.boards.map(t=>t.id),['boardA']);
  assert.equal(project.latest.find(t=>t.row.id==='dayA').latestRecord.text,'训练完成50轮');
  s=saveTaskProgress(s,'entity','dayA','',fields('2026-12-01','更新结果',85));
  assert.equal(relatedProgressScope(s,'monthA').latest.find(t=>t.row.id==='dayA').latestRecord.text,'更新结果');
  s.entities.find(t=>t.id==='dayA').status='done';
  assert.equal(relatedProgressScope(s,'monthA').counts.done,1);
  assert.equal(manualTaskProgress(s.entities.find(t=>t.id==='monthA')),null);
  assert.equal(relatedProgressScope(s,'monthA').boards.length,1);
  assert.equal(validateState(s).entities.length,6);
});
test('changing the parent or project changes progress membership without copying history',()=>{
  let s=emptyState();
  upsert(s,{id:'pa',kind:'project',title:'A'});
  upsert(s,{id:'pb',kind:'project',title:'B'});
  upsert(s,{id:'ma',kind:'month',title:'A 的月度',projectId:'pa',period:'2026-11-01'});
  upsert(s,{id:'mb',kind:'month',title:'B 的月度',projectId:'pb',period:'2026-11-01'});
  upsert(s,{id:'w',kind:'week',title:'调研',parentId:'ma',period:'2026-11-30'});
  s=saveTaskProgress(s,'entity','w','',fields('2026-11-30','调研阶段记录'));
  assert.equal(relatedProgressScope(s,'ma').tasks.length,1);
  upsert(s,{...s.entities.find(e=>e.id==='w'),parentId:'mb'},'2026-11-30');
  assert.equal(relatedProgressScope(s,'ma').tasks.length,0);
  assert.equal(relatedProgressScope(s,'mb').latest[0].latestRecord.text,'调研阶段记录');
  assert.equal(relatedProgressScope(s,'pa').tasks.some(x=>x.id==='w'),false);
  assert.equal(relatedProgressScope(s,'pb').tasks.some(x=>x.id==='w'),true);
  assert.equal(s.entities.find(e=>e.id==='w').progressEntries.length,1);
});
test('project scope deduplicates tasks with both parent and project links',()=>{
  const s=emptyState();
  upsert(s,{id:'p',kind:'project',title:'P'});
  upsert(s,{id:'m',kind:'month',title:'M',projectId:'p',period:'2026-11-01'});
  upsert(s,{id:'w',kind:'week',title:'W',parentId:'m',projectId:'p',period:'2026-11-30'});
  const scope=relatedProgressScope(s,'p');
  assert.deepEqual(scope.tasks.map(x=>x.id),['m','w']);
  assert.equal(scope.counts.total,2);
});
