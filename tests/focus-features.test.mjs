import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, upsert, saveTaskStep, validateState, saveBoardTask,
  moveToTrash, restoreRecord, dueTaskReminders } from '../src/domain.js';
import { saveDeadlineReminders, saveExperiment, projectTimeline,
  validateDeadlineReminders, scheduledReminders } from '../src/focus-features.js';
import { defaultExperimentTemplates, saveCustomTemplate, deleteCustomTemplate,
  experimentFromTemplate, templateById } from '../src/experiment-templates.js';
import { desktopReminderPlan } from '../src/desktop-reminders.js';
import { syncSnapshot, checkSyncSnapshot, applySyncSnapshot } from '../src/workspace-sync.js';

function sample() {
  const state=emptyState();
  upsert(state,{id:'research',kind:'project',title:'科研项目',deadline:'2026-12-30'});
  upsert(state,{id:'month',kind:'month',title:'月度实验',projectId:'research',deadline:'2026-12-20',period:'2026-11-01'});
  upsert(state,{id:'week',kind:'week',title:'每周实验',projectId:'research',deadline:'2026-12-15',period:'2026-11-30'});
  upsert(state,{id:'day',kind:'day',title:'今日实验',projectId:'research',deadline:'2026-12-05',period:'2026-11-30'});
  return state;
}
test('all four planning levels and nested task phases support empty or multiple reminders',()=>{
  let state=sample();
  assert.ok(state.entities.every(item=>item.reminders===undefined));
  const values=['2026-12-01T09:00','2026-12-03T16:30'];
  for(const item of state.entities)
    state=saveDeadlineReminders(state,'entity',item.id,'',{deadline:item.deadline,reminders:values});
  state=saveTaskStep(state,'day',{title:'模型训练',deadline:'2026-12-07'});
  const phaseId=state.entities.find(item=>item.id==='day').steps[0].id;
  state=saveDeadlineReminders(state,'step','day',phaseId,{
    deadline:'2026-12-08',reminders:['2026-12-02T10:00','2026-12-04T11:00']});
  state=saveBoardTask(state,{id:'board',title:'实验看板',period:'2026-11-30'});
  state=saveDeadlineReminders(state,'board','board','',{
    deadline:'2026-12-12',reminders:['2026-12-02T09:00','2026-12-08T09:00']});
  assert.equal(state.entities.find(x=>x.id==='day').steps[0].deadline,'2026-12-08');
  assert.equal(state.boardTasks[0].reminders.length,2);
  assert.equal(validateState(state).entities.length,4);
  const due=dueTaskReminders(state,new Date('2026-12-03T17:00:00'));
  assert.equal(due.length,10);
  assert.equal(due.some(x=>x.title==='今日实验 / 模型训练'),true);
  const desktop=desktopReminderPlan(state,new Date('2026-11-30T12:00:00'));
  assert.equal(desktop.filter(item=>item.id.startsWith('task:')).length,8);
  assert.equal(desktop.filter(item=>item.id.startsWith('step:')).length,2);
  assert.equal(desktop.filter(item=>item.id.startsWith('board:')).length,2);
  assert.deepEqual(saveDeadlineReminders(state,'entity','day','',{deadline:'',reminders:[]})
    .entities.find(item=>item.id==='day').reminders,[]);
});
test('invalid or duplicate reminder values are rejected and never generated automatically',()=>{
  assert.deepEqual(validateDeadlineReminders({deadline:'',reminders:[]}),
    {deadline:'',reminders:[]});
  assert.throws(()=>validateDeadlineReminders({deadline:'2026-02-30',reminders:[]}),/截止日期/);
  assert.throws(()=>validateDeadlineReminders({deadline:'',reminders:['2026-12-01T09:00','2026-12-01T09:00']}),/重复/);
  assert.throws(()=>validateDeadlineReminders({deadline:'',reminders:['bad']}),/提醒日期/);
  assert.throws(()=>validateDeadlineReminders({deadline:'',reminders:new Array(21).fill('2026-12-01T09:00')}),/最多/);
});
test('default research experiment templates contain reusable structured fields',()=>{
  assert.equal(defaultExperimentTemplates.length,4);
  for(const t of defaultExperimentTemplates){
    assert.ok(t.name);
    const experiment=experimentFromTemplate(t);
    assert.equal(experiment.templateId,t.id);
    assert.equal(experiment.extraFields.length,t.customFields.length);
  }
});
test('custom research templates are editable, recoverable in backups and removable without deleting experiments',()=>{
  let state=sample();
  state=saveCustomTemplate(state,{id:'custom-1',name:'定制实验',description:'模型评估',
    defaults:{objective:'对比新模型',parameters:'固定随机种子'},customFields:['设备','日志路径']});
  assert.equal(templateById(state,'custom-1').customFields[0],'设备');
  let fields=experimentFromTemplate(templateById(state,'custom-1'));
  fields.extraFields[0].value='A100';
  state=saveExperiment(state,{id:'experiment-1',title:'第一轮训练',
    projectId:'research',taskId:'day',status:'completed',completedAt:'2026-11-29',
    ...fields,objective:'对比新模型',parameters:'固定随机种子'});
  assert.equal(validateState(state).experiments[0].extraFields[0].value,'A100');
  assert.equal(projectTimeline(state,'research','2026-11-30').events.some(x=>x.kind==='experiment'),true);
  const snap=checkSyncSnapshot(syncSnapshot(state));
  const restored=applySyncSnapshot(emptyState(),snap);
  assert.equal(restored.experimentTemplates[0].name,'定制实验');
  assert.equal(restored.experiments[0].extraFields[0].value,'A100');
  state=saveCustomTemplate(state,{id:'custom-1',name:'评估模板',description:'',
    defaults:{},customFields:['日志路径']});
  assert.equal(state.experimentTemplates[0].name,'评估模板');
  state=deleteCustomTemplate(state,'custom-1');
  assert.equal(state.experimentTemplates.length,0);
  assert.equal(state.experiments[0].extraFields[0].value,'A100');
  assert.throws(()=>deleteCustomTemplate(state,'standard'),/不存在/);
});
test('project timeline combines project, plans, deadlines, phases, milestones and experiments',()=>{
  let state=sample();
  state.entities[0].milestones=[{id:'milestone',title:'模型结果',date:'2026-12-04',weight:1,done:false}];
  state=saveTaskStep(state,'day',{title:'训练阶段',deadline:'2026-11-29'});
  state=saveExperiment(state,{id:'experiment',projectId:'research',title:'实验甲',
    plannedAt:'2026-12-01',status:'running'});
  const data=projectTimeline(state,'research','2026-11-30');
  assert.equal(data.tasks,3);
  assert.equal(data.overdue,1);
  assert.equal(data.events.length,7);
  assert.equal(data.events[0].kind,'step');
  assert.equal(data.events.some(x=>x.kind==='milestone'),true);
  assert.equal(data.events.some(x=>x.kind==='experiment'),true);
});
test('deleting and restoring an experiment preserves its custom field values',()=>{
  let state=sample();
  state=saveExperiment(state,{id:'experiment',projectId:'research',title:'训练配置',
    extraFields:[{id:'device',label:'运行设备',value:'A100'}]});
  state=moveToTrash(state,'experiments',['experiment']);
  assert.equal(state.experiments.length,0);
  state=restoreRecord(state,'experiments:experiment');
  assert.equal(state.experiments[0].extraFields[0].value,'A100');
});
