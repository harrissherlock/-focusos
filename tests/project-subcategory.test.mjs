import test from 'node:test';
import assert from 'node:assert/strict';
import {
  emptyState, upsert, saveTaskStep, taskStepPath, projectTasksInStep,
  removeTaskStep, validateState, saveBoardTask, moveToTrash, restoreRecord,
  archive, projectOf
} from '../src/domain.js';
import { saveTaskProgress, manualTaskProgress } from '../src/task-progress.js';
import { bulkChange } from '../src/workspace-enhancements.js';

function setup() {
  let s=emptyState();
  upsert(s,{id:'p',kind:'project',title:'科学研究项目'});
  upsert(s,{id:'other',kind:'project',title:'其他项目'});
  s=saveTaskStep(s,'p',{title:'算法研发',notes:'包括模型设计和训练',
    deadline:'2026-12-18',reminders:['2026-12-07T09:00']});
  const root=s.entities.find(e=>e.id==='p').steps[0].id;
  s=saveTaskStep(s,'p',{title:'模型训练',parentId:root,notes:'训练与参数调优'});
  const leaf=s.entities.find(e=>e.id==='p').steps[1].id;
  return {s,root,leaf};
}
test('project subcategories support nested structures, descriptions and dates',()=>{
  const {s,root,leaf}=setup();
  const project=s.entities.find(e=>e.id==='p');
  assert.deepEqual(taskStepPath(s,'p',leaf),['算法研发','模型训练']);
  assert.equal(project.steps[0].notes,'包括模型设计和训练');
  assert.equal(project.steps[0].deadline,'2026-12-18');
  assert.deepEqual(project.steps[0].reminders,['2026-12-07T09:00']);
  assert.equal(project.steps[1].parentId,root);
  assert.equal(validateState(s).entities.length,2);
});
test('tasks of every planning level and board cards link to an existing project subcategory',()=>{
  let {s,leaf}=setup();
  for(const kind of ['month','week','day'])
    upsert(s,{id:kind,kind,title:kind,projectId:'p',projectStepId:leaf,period:'2026-12-01'},'2026-12-01');
  s=saveBoardTask(s,{id:'board',title:'开发看板',period:'2026-12-01',projectId:'p',
    projectStepId:leaf, dailyTaskId:'day'},'2026-12-01');
  assert.equal(projectTasksInStep(s,'p',leaf).length,3);
  assert.equal(s.boardTasks[0].projectStepId,leaf);
  assert.equal(validateState(s).boardTasks.length,1);
  assert.throws(()=>upsert(s,{id:'invalid',kind:'day',title:'跨项目关联',period:'2026-12-01',
    projectId:'other',projectStepId:leaf},'2026-12-01'),/任务子分类/);
  assert.throws(()=>saveBoardTask(s,{id:'invalid-board',title:'错误关联',period:'2026-12-01',
    projectId:'other',projectStepId:leaf},'2026-12-01'),/任务子分类/);
});
test('project subcategory keeps progress and reminders after editing',()=>{
  let {s,leaf}=setup();
  s=saveTaskProgress(s,'step','p',leaf,{date:'2026-12-01',
    text:'已经完成模型训练的初步配置',nextSteps:'开展对照实验',percent:55});
  s=saveTaskStep(s,'p',{id:leaf,title:'模型训练和对照测试',notes:'详细的执行说明',
    parentId:s.entities.find(e=>e.id==='p').steps[0].id,deadline:'2026-12-24',
    reminders:['2026-12-09T10:00']});
  const step=s.entities.find(e=>e.id==='p').steps.find(e=>e.id===leaf);
  assert.equal(step.progressEntries[0].text,'已经完成模型训练的初步配置');
  assert.equal(manualTaskProgress(step),55);
  assert.equal(step.notes,'详细的执行说明');
  assert.equal(step.deadline,'2026-12-24');
  assert.equal(step.reminders[0],'2026-12-09T10:00');
  assert.equal(validateState(s).entities.length,2);
});
test('removing a subcategory reassigns linked tasks and board cards to its parent',()=>{
  let {s,root,leaf}=setup();
  upsert(s,{id:'day',kind:'day',title:'模型训练',period:'2026-12-01',
    projectId:'p',projectStepId:leaf},'2026-12-01');
  s=saveBoardTask(s,{id:'board',title:'开发看板',period:'2026-12-01',
    projectId:'p',projectStepId:leaf},'2026-12-01');
  s=removeTaskStep(s,'p',leaf);
  assert.equal(s.entities.find(e=>e.id==='day').projectStepId,root);
  assert.equal(s.boardTasks[0].projectStepId,root);
  assert.equal(validateState(s).entities.length,3);
});
test('project deletion and recovery preserves task associations with subcategories',()=>{
  let {s,leaf}=setup();
  upsert(s,{id:'day',kind:'day',title:'模型训练',period:'2026-12-01',
    projectId:'p',projectStepId:leaf},'2026-12-01');
  s=saveBoardTask(s,{id:'board',title:'开发看板',period:'2026-12-01',
    projectId:'p',projectStepId:leaf},'2026-12-01');
  s=moveToTrash(s,'entities',['p']);
  assert.equal(s.entities.find(e=>e.id==='day').projectStepId,'');
  assert.equal(s.boardTasks[0].projectStepId,'');
  assert.equal(validateState(s).entities.length,2);
  s=restoreRecord(s,'entities:p');
  assert.equal(s.entities.find(e=>e.id==='day').projectId,'p');
  assert.equal(s.entities.find(e=>e.id==='day').projectStepId,leaf);
  assert.equal(s.boardTasks[0].projectId,'p');
  assert.equal(s.boardTasks[0].projectStepId,leaf);
  assert.equal(projectOf(s,s.entities.find(e=>e.id==='day')).id,'p');
  assert.equal(validateState(s).entities.length,3);
});
test('archiving a project produces readable activity history while preserving associations',()=>{
  let {s,leaf}=setup();
  upsert(s,{id:'day',kind:'day',title:'模型训练',period:'2026-12-01',
    projectId:'p',projectStepId:leaf},'2026-12-01');
  archive(s,'p',true);
  assert.equal(s.entities.find(e=>e.id==='p').history.at(-1).action,'archive');
  archive(s,'p',false);
  assert.equal(s.entities.find(e=>e.id==='p').history.at(-1).action,'unarchive');
  assert.equal(s.entities.find(e=>e.id==='day').projectStepId,leaf);
  assert.equal(validateState(s).entities.length,3);
});

test('bulk reassignment clears subcategories from the former project',()=>{
  let {s,leaf}=setup();
  upsert(s,{id:'day',kind:'day',title:'模型训练',period:'2026-12-01',
    projectId:'p',projectStepId:leaf},'2026-12-01');
  s=bulkChange(s,['day'],{field:'projectId',value:'other'});
  const day=s.entities.find(e=>e.id==='day');
  assert.equal(day.projectId,'other');
  assert.equal(day.projectStepId,'');
  assert.equal(validateState(s).entities.length,3);
});
test('removing an entire category hierarchy unlinks descendants without deleting tasks',()=>{
  let {s,root,leaf}=setup();
  upsert(s,{id:'day',kind:'day',title:'模型训练',period:'2026-12-01',
    projectId:'p',projectStepId:leaf},'2026-12-01');
  s=removeTaskStep(s,'p',root);
  assert.equal(s.entities.find(e=>e.id==='day').projectStepId,'');
  assert.equal(s.entities.find(e=>e.id==='day').title,'模型训练');
  assert.equal(s.entities.find(e=>e.id==='p').steps.length,0);
  assert.equal(validateState(s).entities.length,3);
});
