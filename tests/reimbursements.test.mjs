import test from 'node:test';
import assert from 'node:assert/strict';
import {
  emptyState,upsert,saveTaskStep,removeTaskStep,saveBoardTask,validateState,moveToTrash,restoreRecord
} from '../src/domain.js';
import {
  saveReimbursement,validateReimbursement,batchReimbursementStatus,relatedReimbursements,
  reimbursementSummary,reimbursementProjectId,dueReimbursementReminders,nextReimbursementStatus
} from '../src/reimbursements.js';
import { desktopReminderPlan } from '../src/desktop-reminders.js';
import { inboxNotifications } from '../src/workspace-enhancements.js';
import {syncSnapshot,checkSyncSnapshot,applySyncSnapshot,mergeSyncSnapshots} from '../src/workspace-sync.js';

const today='2026-12-02',instant='2026-12-02T10:30:00Z';
function setup(){
  let s=emptyState();
  upsert(s,{id:'project-one',title:'山羊研究',kind:'project'},today);
  upsert(s,{id:'project-two',title:'论文研究',kind:'project'},today);
  s=saveTaskStep(s,'project-one',{title:'实验设备'});
  const step=s.entities.find(x=>x.id==='project-one').steps[0].id;
  upsert(s,{id:'day-one',title:'购买设备',kind:'day',period:today,projectId:'project-one',
    projectStepId:step},today);
  upsert(s,{id:'week-two',title:'修改论文',kind:'week',period:today,projectId:'project-two'},today);
  s=saveBoardTask(s,{id:'board-one',title:'发票准备',period:today,dailyTaskId:'day-one'},today);
  return {s,step};
}
test('reimbursement records are optional in existing v2 states and stored in backups',()=>{
  const state=setup().s;
  delete state.reimbursements;
  assert.deepEqual(validateState(state).reimbursements,[]);
  const newer=saveReimbursement(state,{id:'expense-one',title:'  仪器配件 ',currency:'JPY',
    amount:'1299',projectId:'project-one',entityId:'day-one',
    expenseDate:today,notes:'等待发票',folderName:'采购发票',folderPath:'D:/科研/报销'},
    today,instant);
  assert.equal(newer.reimbursements[0].title,'仪器配件');
  assert.equal(newer.reimbursements[0].amount,1299);
  assert.equal(newer.reimbursements[0].status,'pending');
  assert.equal(newer.reimbursements[0].history.length,1);
  assert.equal(newer.reimbursements[0].projectId,'project-one');
  assert.equal(newer.reimbursements[0].folderName,'采购发票');
  assert.equal(validateState(JSON.parse(JSON.stringify(newer))).reimbursements.length,1);
});
test('reimbursement links to a project, project step, planning task and board card',()=>{
  let {s,step}=setup();
  s=saveReimbursement(s,{id:'expense-one',title:'会议差旅',projectId:'project-one',
    projectStepId:step,boardTaskId:'board-one',amount:'398.5',currency:'CNY'},today,instant);
  assert.equal(relatedReimbursements(s,{projectId:'project-one'}).length,1);
  assert.equal(relatedReimbursements(s,{boardTaskId:'board-one'}).length,1);
  assert.equal(reimbursementProjectId(s,s.reimbursements[0]),'project-one');
  assert.throws(()=>saveReimbursement(s,{id:'wrong-project',title:'错误关联',
    projectId:'project-two',entityId:'day-one'},today,instant),/不一致/);
  assert.throws(()=>saveReimbursement(s,{id:'wrong-step',title:'错误子分类',
    projectId:'project-two',projectStepId:step},today,instant),/子分类/);
  assert.throws(()=>saveReimbursement(s,{id:'duplicate-link',title:'关联冲突',
    entityId:'day-one',boardTaskId:'board-one'},today,instant),/一条任务/);
  const inferred=saveReimbursement(s,{id:'inferred',title:'设备附件',
    entityId:'day-one',amount:null},today,instant).reimbursements.at(-1);
  assert.equal(inferred.projectId,'project-one');
});
test('status timeline and material preparation are independent and undoable via state',()=>{
  let s=setup().s;
  s=saveReimbursement(s,{id:'expense-one',title:'设备材料',amount:'0',
    reminders:['2026-12-02T09:30'],deadline:'2026-12-10'},today,instant);
  const original=structuredClone(s);
  s=saveReimbursement(s,{id:'expense-one',status:'submitted'},'2026-12-03','2026-12-03T07:00:00Z');
  assert.equal(s.reimbursements[0].submittedAt,'2026-12-03');
  s=saveReimbursement(s,{id:'expense-one',status:'reimbursed',materialsPrepared:true},
    '2026-12-05','2026-12-05T08:00:00Z');
  assert.equal(s.reimbursements[0].reimbursedAt,'2026-12-05');
  assert.equal(s.reimbursements[0].materialsPrepared,true);
  assert.deepEqual(s.reimbursements[0].history.map(e=>e.status),['pending','submitted','reimbursed']);
  assert.equal(reimbursementSummary(s).reimbursed,1);
  assert.equal(dueReimbursementReminders(s,new Date('2026-12-11T10:00:00')).length,0);
  s=saveReimbursement(s,{id:'expense-one',status:'pending'},'2026-12-07','2026-12-07T08:00:00Z');
  assert.equal(s.reimbursements[0].submittedAt,'');
  assert.equal(s.reimbursements[0].reimbursedAt,'');
  assert.equal(s.reimbursements[0].amount,0);
  assert.equal(original.reimbursements[0].status,'pending');
  assert.equal(validateState(s).reimbursements.length,1);
});
test('bulk status updates, amounts and optional values are validated',()=>{
  let s=setup().s;
  s=saveReimbursement(s,{id:'first',title:'电脑配件',currency:'USD',amount:'250.99'},today,instant);
  s=saveReimbursement(s,{id:'second',title:'实验耗材',amount:''},today,instant);
  s=batchReimbursementStatus(s,['first','second'],'submitted',today,instant);
  assert.deepEqual(s.reimbursements.map(e=>e.status),['submitted','submitted']);
  assert.equal(s.reimbursements[1].amount,null);
  assert.throws(()=>saveReimbursement(s,{id:'bad',title:'金额错误',amount:'1.999'},today,instant),/两位小数/);
  assert.throws(()=>saveReimbursement(s,{id:'bad',title:'金额错误',currency:'BTC'},today,instant),/币种/);
  assert.throws(()=>saveReimbursement(s,{id:'bad',title:'日期错误',expenseDate:'2026-02-30'},today,instant),/日期/);
  assert.throws(()=>saveReimbursement(s,{id:'bad',title:'时间错误',reminders:['2026-12-02T25:00']},today,instant),/提醒/);
  assert.throws(()=>batchReimbursementStatus(s,['first','first'],'reimbursed',today,instant),/无效/);
});
test('task and project deletion preserves expenses and restores their relationships',()=>{
  let {s,step}=setup();
  s=saveReimbursement(s,{id:'expense-one',title:'采购耗材',entityId:'day-one',projectId:'project-one',
    projectStepId:step,amount:'128'},today,instant);
  s=moveToTrash(s,'entities',['project-one']);
  assert.equal(s.reimbursements[0].projectId,'');
  assert.equal(s.reimbursements[0].projectStepId,'');
  assert.equal(s.reimbursements[0].entityId,'day-one');
  s=restoreRecord(s,'entities:project-one');
  assert.equal(s.reimbursements[0].projectId,'project-one');
  assert.equal(s.reimbursements[0].projectStepId,step);
  s=moveToTrash(s,'entities',['day-one']);
  assert.equal(s.reimbursements[0].entityId,'');
  s=restoreRecord(s,'entities:day-one');
  assert.equal(s.reimbursements[0].entityId,'day-one');
  assert.equal(validateState(s).reimbursements.length,1);
});
test('board task deletion and restoration preserves the reimbursement association',()=>{
  let s=setup().s;
  s=saveReimbursement(s,{id:'expense-board',title:'材料整理',boardTaskId:'board-one'},today,instant);
  s=moveToTrash(s,'boardTasks',['board-one']);
  assert.equal(s.reimbursements[0].boardTaskId,'');
  s=restoreRecord(s,'boardTasks:board-one');
  assert.equal(s.reimbursements[0].boardTaskId,'board-one');
  assert.equal(validateState(s).reimbursements.length,1);
});
test('reimbursement moves to trash and can be restored with its history',()=>{
  let s=setup().s;
  s=saveReimbursement(s,{id:'expense-one',title:'实验耗材',folderName:'发票',folderPath:'D:/报销'},today,instant);
  s=moveToTrash(s,'reimbursements',['expense-one']);
  assert.equal(s.reimbursements.length,0);
  assert.equal(s.trash[0].record.folderName,'发票');
  assert.equal(validateState(s).trash.length,1);
  s=restoreRecord(s,'reimbursements:expense-one');
  assert.equal(s.reimbursements[0].folderPath,'D:/报销');
  assert.equal(s.reimbursements[0].history.length,1);
});

test('removing a project subcategory reassigns reimbursement to the retained parent',()=>{
  let {s,step}=setup();
  s=saveReimbursement(s,{id:'expense-one',title:'仪器配件',projectId:'project-one',
    projectStepId:step,entityId:'day-one'},today,instant);
  s=removeTaskStep(s,'project-one',step);
  assert.equal(s.reimbursements[0].projectId,'project-one');
  assert.equal(s.reimbursements[0].projectStepId,'');
  assert.equal(s.reimbursements[0].entityId,'day-one');
  assert.equal(validateState(s).reimbursements.length,1);
});
test('moving a task between projects does not silently reassign an existing expense',()=>{
  let {s}=setup();
  s=saveReimbursement(s,{id:'expense-one',title:'旧项目实验配件',
    entityId:'day-one',projectId:'project-one'},today,instant);
  const day=s.entities.find(e=>e.id==='day-one');
  upsert(s,{...day,projectId:'project-two',projectStepId:''},today);
  assert.equal(s.reimbursements[0].projectId,'project-one');
  assert.equal(s.reimbursements[0].entityId,'');
  assert.equal(validateState(s).reimbursements.length,1);
});
test('changing a linked board task project retains expense origin and removes inconsistent task link',()=>{
  let {s}=setup();
  s=saveReimbursement(s,{id:'expense-one',title:'实验材料',
    boardTaskId:'board-one',projectId:'project-one'},today,instant);
  s=saveBoardTask(s,{id:'board-one',dailyTaskId:'',projectId:'project-two'},today);
  assert.equal(s.reimbursements[0].projectId,'project-one');
  assert.equal(s.reimbursements[0].boardTaskId,'');
  assert.equal(validateState(s).reimbursements.length,1);
});

test('reimbursement deadlines and reminders appear in notification center and Windows schedule',()=>{
  let s=setup().s;
  s=saveReimbursement(s,{id:'expense-one',title:'材料报销',
    deadline:'2026-12-07',reminders:['2026-12-05T09:00','2026-12-06T18:30']},today,instant);
  const early=new Date('2026-12-02T12:00:00');
  const scheduled=desktopReminderPlan(s,early).filter(x=>x.id.includes('reimbursement'));
  assert.equal(scheduled.length,3);
  assert.deepEqual(scheduled.map(x=>x.id).sort(),[
    'reimbursement-deadline:expense-one',
    'reimbursement:expense-one:2026-12-05T09:00',
    'reimbursement:expense-one:2026-12-06T18:30'
  ].sort());
  const due=inboxNotifications(s,new Date('2026-12-07T12:00:00'));
  assert.ok(due.some(x=>x.kind==='reimbursement'&&x.title==='材料报销'));
  s=saveReimbursement(s,{id:'expense-one',status:'reimbursed'},
    '2026-12-07','2026-12-07T13:00:00Z');
  assert.equal(desktopReminderPlan(s,early).filter(x=>x.id.includes('reimbursement')).length,0);
  assert.equal(inboxNotifications(s,new Date('2026-12-07T14:00:00')).filter(x=>x.kind==='reimbursement').length,0);
});

test('reimbursement data syncs while local folder paths remain on the original device',()=>{
  let {s}=setup();
  s=saveReimbursement(s,{id:'expense-one',title:'待报销仪器',projectId:'project-one',
    amount:'123',currency:'CNY',folderName:'发票原件',
    folderPath:'D:/private/发票原件'},today,instant);
  const outgoing=syncSnapshot(s);
  assert.equal(outgoing.reimbursements.length,1);
  assert.equal(outgoing.reimbursements[0].amount,123);
  assert.equal(Object.hasOwn(outgoing.reimbursements[0],'folderPath'),false);
  assert.equal(Object.hasOwn(outgoing.reimbursements[0],'folderName'),false);
  const remote=structuredClone(outgoing);
  remote.reimbursements[0].status='submitted';
  remote.reimbursements[0].submittedAt='2026-12-03';
  const merged=applySyncSnapshot(s,checkSyncSnapshot(remote));
  assert.equal(merged.reimbursements[0].status,'submitted');
  assert.equal(merged.reimbursements[0].folderPath,'D:/private/发票原件');
  assert.equal(merged.reimbursements[0].folderName,'发票原件');
  const otherDevice=applySyncSnapshot(setup().s,checkSyncSnapshot(remote));
  assert.equal(otherDevice.reimbursements[0].title,'待报销仪器');
  assert.equal(otherDevice.reimbursements[0].folderPath,'');
  assert.equal(otherDevice.reimbursements[0].folderName,'');
  const older=structuredClone(outgoing);delete older.reimbursements;
  assert.deepEqual(checkSyncSnapshot(older).reimbursements,[]);
  assert.equal(mergeSyncSnapshots(older,outgoing,older).snapshot.reimbursements.length,1);
});
test('reimbursement local material paths remain private when deleted records are synced',()=>{
  let s=setup().s;
  s=saveReimbursement(s,{id:'expense-one',title:'报销材料',
    folderName:'私人发票',folderPath:'C:/private'},today,instant);
  s=moveToTrash(s,'reimbursements',['expense-one']);
  const outgoing=syncSnapshot(s);
  const deleted=outgoing.trash.find(row=>row.collection==='reimbursements');
  assert.equal(Object.hasOwn(deleted.record,'folderPath'),false);
  assert.equal(Object.hasOwn(deleted.record,'folderName'),false);
  const restored=applySyncSnapshot(s,checkSyncSnapshot(outgoing));
  assert.equal(restored.trash[0].record.folderPath,'C:/private');
  const otherDevice=applySyncSnapshot(setup().s,checkSyncSnapshot(outgoing));
  assert.equal(otherDevice.trash[0].record.folderName,'');
});

test('checkbox reimbursement status progression advances exactly one stage with history',()=>{
  assert.equal(nextReimbursementStatus('pending'),'submitted');
  assert.equal(nextReimbursementStatus('submitted'),'reimbursed');
  assert.equal(nextReimbursementStatus('reimbursed'),null);
  assert.throws(()=>nextReimbursementStatus('invalid'),/无效/);
  let state=saveReimbursement(setup().s,{id:'check-progress',title:'直接勾选报销'},today,instant);
  state=saveReimbursement(state,{id:'check-progress',status:nextReimbursementStatus(state.reimbursements[0].status)},'2026-12-03','2026-12-03T08:00:00Z');
  assert.equal(state.reimbursements[0].status,'submitted');
  assert.equal(state.reimbursements[0].submittedAt,'2026-12-03');
  assert.equal(state.reimbursements[0].reimbursedAt,'');
  state=saveReimbursement(state,{id:'check-progress',status:nextReimbursementStatus(state.reimbursements[0].status)},'2026-12-04','2026-12-04T08:00:00Z');
  assert.equal(state.reimbursements[0].status,'reimbursed');
  assert.equal(state.reimbursements[0].reimbursedAt,'2026-12-04');
  assert.deepEqual(state.reimbursements[0].history.map(entry=>entry.status),['pending','submitted','reimbursed']);
  assert.equal(validateState(state).reimbursements[0].status,'reimbursed');
});
