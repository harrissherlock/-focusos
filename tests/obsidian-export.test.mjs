import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, upsert, saveTaskStep, saveBoardTask } from '../src/domain.js';
import { obsidianTaskDocuments, obsidianSyncSettings, writeObsidianTasks } from '../src/obsidian-export.js';
import { saveTaskProgress } from '../src/task-progress.js';
import { monthlyNote, parseMonthlyTasks } from '../src/obsidian-tasks.js';

class MockFile {
  constructor(name) { this.kind='file'; this.name=name; this.data=''; }
  async getFile() { return { text:async()=>this.data }; }
  async createWritable() {
    let content='';
    return {write:async text=>{content+=text;},close:async()=>{this.data=content;},
      abort:async()=>{}};
  }
}
class MockDirectory {
  constructor(name='Vault') { this.kind='directory'; this.name=name; this.folders=new Map(); this.files=new Map(); }
  async getDirectoryHandle(name,{create=false}={}) {
    if(!this.folders.has(name)) {
      if(!create)throw Object.assign(Error('Not found'),{name:'NotFoundError'});
      this.folders.set(name,new MockDirectory(name));
    }
    return this.folders.get(name);
  }
  async getFileHandle(name,{create=false}={}) {
    if(!this.files.has(name)) {
      if(!create)throw Object.assign(Error('Not found'),{name:'NotFoundError'});
      this.files.set(name,new MockFile(name));
    }
    return this.files.get(name);
  }
  async *entries(){for(const file of this.files)yield file;}
  async removeEntry(name){this.files.delete(name);}
}
function sample() {
  let s=emptyState();
  upsert(s,{id:'p',kind:'project',title:'科研项目',deadline:'2026-12-30'});
  upsert(s,{id:'m',kind:'month',title:'月度任务',projectId:'p',period:'2026-11-01'});
  upsert(s,{id:'w',kind:'week',title:'每周任务',projectId:'p',period:'2026-11-30'});
  upsert(s,{id:'d',kind:'day',title:'每日任务',projectId:'p',period:'2026-11-30',deadline:'2026-12-03',
    reminders:['2026-12-01T09:00','2026-12-02T10:00']});
  s=saveTaskStep(s,'d',{title:'模型训练',deadline:'2026-12-01'});
  const phase1=s.entities.find(item=>item.id==='d').steps[0].id;
  s=saveTaskStep(s,'d',{title:'训练对照',parentId:phase1});
  s=saveBoardTask(s,{id:'b',title:'完成结果分析',period:'2026-11-30',dailyTaskId:'d'});
  return s;
}
test('Obsidian export keeps projects and boards separate and groups planning tasks by month',()=>{
  const state=sample();
  upsert(state,{id:'d2',kind:'day',title:'十二月每日任务',period:'2026-12-01'});
  const documents=obsidianTaskDocuments(state);
  assert.deepEqual([...documents.keys()],['项目任务.md','看板任务.md','2026-11.md','2026-12.md']);
  assert.match(documents.get('项目任务.md'),/科研项目/);
  assert.match(documents.get('看板任务.md'),/完成结果分析/);
  const november=documents.get('2026-11.md');
  for(const title of ['## 月度目标','## 每周计划','## 每日任务','月度任务','每周任务',
    '每日任务','模型训练','训练对照','提醒: 2026-12-01T09:00','截止: 2026-12-03'])
    assert.ok(november.includes(title),title);
  assert.match(november,/focusos-step:[a-zA-Z0-9-]+/);
  assert.doesNotMatch(november,/十二月每日任务/);
  assert.match(documents.get('2026-12.md'),/十二月每日任务/);
  assert.doesNotMatch(documents.get('2026-12.md'),/模型训练/);
});
test('monthly export groups daily checkboxes under chronological weekday headings',()=>{
  const state=emptyState();
  upsert(state,{id:'first',kind:'day',title:'继续修改论文',period:'2025-11-01',status:'active'},'2025-11-01');
  upsert(state,{id:'second',kind:'day',title:'回到学校',period:'2025-11-03',status:'done',completedAt:'2025-11-03'},'2025-11-03');
  upsert(state,{id:'third',kind:'day',title:'整理资料',period:'2025-11-01',status:'done',completedAt:'2025-11-01'},'2025-11-01');
  const doc=obsidianTaskDocuments(state).get('2025-11.md');
  assert.match(doc,/^# 2025-11\n/m);
  assert.match(doc,/### • 周六（1\/11）\n\n- \[ \] 继续修改论文/);
  assert.match(doc,/### • 周一（3\/11）\n\n- \[x\] 回到学校/);
  assert.ok(doc.indexOf('### • 周六')<doc.indexOf('### • 周一'));
  assert.match(doc,/^- \[x\] 整理资料/m);
  assert.doesNotMatch(doc,/^- \[[ x]\] .+ · 优先级:/m);
  assert.match(doc,/<!-- focusos-id:first -->/);
  const imported=parseMonthlyTasks(doc,monthlyNote('2025-11.md'));
  assert.deepEqual(imported.tasks.map(row=>[row.title,row.start,row.done]),[
    ['继续修改论文','2025-11-01',false],['整理资料','2025-11-01',true],
    ['回到学校','2025-11-03',true]
  ]);
  assert.ok(imported.tasks.every(row=>!row.notes.includes('focusos-id')));

});
test('manual Obsidian changes can be backed up only with explicit confirmation',async()=>{
  const vault=new MockDirectory(),config=obsidianSyncSettings(),state=sample();
  await writeObsidianTasks(vault,config,state);
  const folder=await(await vault.getDirectoryHandle('FocusOS')).getDirectoryHandle('Tasks');
  const modified=await folder.getFileHandle('2026-11.md');
  modified.data+='\n用户在 Obsidian 中增加的内容';
  const original=modified.data;
  let error;
  try{await writeObsidianTasks(vault,config,state);}
  catch(e){error=e;}
  assert.equal(error?.code,'OBSIDIAN_SYNC_CONFLICT');
  assert.deepEqual(error.files,['2026-11.md']);
  assert.equal(modified.data,original);
  const result=await writeObsidianTasks(vault,config,state,{backupConflicts:true});
  assert.equal(result.backups,1);
  assert.doesNotMatch(modified.data,/用户在 Obsidian 中增加的内容/);
  const backups=await folder.getDirectoryHandle('FocusOS同步备份');
  assert.equal(backups.files.size,1);
  assert.equal([...backups.files.values()][0].data,original);
  const next=await writeObsidianTasks(vault,config,state);
  assert.equal(next.changed,0);
  assert.equal(next.backups,0);
});
test('Obsidian automatic export defaults on and path/cadence are configurable',()=>{
  assert.deepEqual(obsidianSyncSettings(),{
    enabled:true,intervalMinutes:15,relativePath:'FocusOS/Tasks',lastAt:'',vaultName:''
  });
  assert.equal(obsidianSyncSettings({enabled:false,intervalMinutes:120,
    relativePath:'科研/任务同步'}).relativePath,'科研/任务同步');
  assert.throws(()=>obsidianSyncSettings({relativePath:'../../private'}),/目录无效/);
  assert.throws(()=>obsidianSyncSettings({relativePath:'FocusOS\\Tasks'}),/目录无效/);
});
test('writes only dedicated generated files, skips unchanged files, and refuses overwriting manual edits',async()=>{
  const vault=new MockDirectory();
  const state=sample();
  const config=obsidianSyncSettings();
  const first=await writeObsidianTasks(vault,config,state);
  assert.deepEqual(first,{path:'FocusOS/Tasks',files:3,changed:3,removed:0,backups:0});
  const output=await(await vault.getDirectoryHandle('FocusOS')).getDirectoryHandle('Tasks');
  assert.equal(output.files.size,3);
  const contents=(await(await output.getFileHandle('2026-11.md')).getFile()).text();
  assert.match(await contents,/^<!-- FocusOS automated task export; sha256:/);
  const second=await writeObsidianTasks(vault,config,state);
  assert.equal(second.changed,0);
  const file=await output.getFileHandle('2026-11.md');
  file.data+='用户编辑内容';
  await assert.rejects(writeObsidianTasks(vault,config,state),/手动修改/);
  assert.ok(file.data.includes('用户编辑内容'));
  const fresh=new MockDirectory();
  const target=await(await fresh.getDirectoryHandle('FocusOS',{create:true}))
    .getDirectoryHandle('Tasks',{create:true});
  (await target.getFileHandle('项目任务.md',{create:true})).data='个人的重要笔记';
  await assert.rejects(writeObsidianTasks(fresh,config,state),/无法识别的文件/);
  assert.equal((await target.getFileHandle('项目任务.md')).data,'个人的重要笔记');
});

test('obsolete generated monthly and legacy planning files are cleaned safely',async()=>{
  const vault=new MockDirectory();
  const state=sample(),config=obsidianSyncSettings();
  await writeObsidianTasks(vault,config,state);
  const folder=await(await vault.getDirectoryHandle('FocusOS')).getDirectoryHandle('Tasks');
  const nov=(await folder.getFileHandle('2026-11.md')).data;
  const legacy=await folder.getFileHandle('每日任务.md',{create:true});
  legacy.data=nov;
  upsert(state,{id:'newday',kind:'day',title:'十二月任务',period:'2026-12-02'});
  let result=await writeObsidianTasks(vault,config,state);
  assert.equal(result.removed,1);
  assert.ok(folder.files.has('2026-12.md'));
  assert.ok(!folder.files.has('每日任务.md'));
  state.entities=state.entities.filter(e=>e.kind==='project');
  result=await writeObsidianTasks(vault,config,state);
  assert.equal(result.removed,2);
  assert.ok(!folder.files.has('2026-11.md'));
  assert.ok(!folder.files.has('2026-12.md'));
  assert.equal(folder.files.size,2);
});
test('edited obsolete generated files block synchronization without changes',async()=>{
  const vault=new MockDirectory(),config=obsidianSyncSettings();
  await writeObsidianTasks(vault,config,sample());
  const folder=await(await vault.getDirectoryHandle('FocusOS')).getDirectoryHandle('Tasks');
  (await folder.getFileHandle('月度任务.md',{create:true})).data='私人内容';
  const before=(await folder.getFileHandle('2026-11.md')).data;
  await assert.rejects(writeObsidianTasks(vault,config,sample()),/手动修改/);
  assert.equal((await folder.getFileHandle('2026-11.md')).data,before);
  assert.equal((await folder.getFileHandle('月度任务.md')).data,'私人内容');
});

test('Obsidian monthly and board notes contain dated progress without an estimated percentage',()=>{
  let s=sample();
  s=saveTaskProgress(s,'entity','d','',{date:'2026-11-30',text:'完成五十轮训练',nextSteps:'继续训练',percent:''});
  s=saveTaskProgress(s,'board','b','',{date:'2026-11-30',text:'模型评估',nextSteps:'',percent:45});
  const docs=obsidianTaskDocuments(s);
  assert.match(docs.get('2026-11.md'),/进展 2026-11-30 · 完成五十轮训练 · 下一步 继续训练/);
  assert.doesNotMatch(docs.get('2026-11.md'),/整体进度/);
  assert.match(docs.get('看板任务.md'),/进展 2026-11-30 · 整体进度 45% · 模型评估/);
});

test('Obsidian export includes linked project subcategories, notes and step progress',()=>{
  let state=sample();
  state=saveTaskStep(state,'p',{title:'数据处理',notes:'数据清洗与初步分析'});
  const stepId=state.entities.find(e=>e.id==='p').steps[0].id;
  const daily=state.entities.find(e=>e.id==='d');
  upsert(state,{...daily,projectStepId:stepId},'2026-11-30');
  state=saveBoardTask(state,{id:'b',projectId:'p',projectStepId:stepId},'2026-11-30');
  state=saveTaskProgress(state,'step','p',stepId,{date:'2026-11-30',
    text:'完成数据清洗',nextSteps:'进行质量检查',percent:''});
  const docs=obsidianTaskDocuments(state);
  assert.match(docs.get('项目任务.md'),/数据处理/);
  assert.match(docs.get('项目任务.md'),/数据清洗与初步分析/);
  assert.match(docs.get('项目任务.md'),/完成数据清洗/);
  assert.match(docs.get('2026-11.md'),/项目子分类: 数据处理/);
  assert.match(docs.get('看板任务.md'),/项目子分类: 数据处理/);
});
