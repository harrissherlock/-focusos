import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, upsert, saveTaskStep, saveBoardTask } from '../src/domain.js';
import { obsidianTaskDocuments, obsidianSyncSettings, writeObsidianTasks } from '../src/obsidian-export.js';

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
test('Obsidian reverse export includes every planning level and nested phases in one operation',()=>{
  const documents=obsidianTaskDocuments(sample());
  assert.deepEqual([...documents.keys()],['项目任务.md','月度任务.md','每周任务.md','每日任务.md','看板任务.md']);
  assert.ok(documents.get('项目任务.md').includes('科研项目'));
  assert.ok(documents.get('月度任务.md').includes('月度任务'));
  assert.ok(documents.get('每周任务.md').includes('每周任务'));
  const day=documents.get('每日任务.md');
  assert.match(day,/每日任务/);
  assert.match(day,/模型训练/);
  assert.match(day,/训练对照/);
  assert.match(day,/提醒: 2026-12-01T09:00/);
  assert.match(day,/截止: 2026-12-03/);
  assert.match(day,/focusos-step:[a-zA-Z0-9-]+/);
  assert.ok(documents.get('看板任务.md').includes('完成结果分析'));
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
  assert.deepEqual(first,{path:'FocusOS/Tasks',files:5,changed:5});
  const output=await(await vault.getDirectoryHandle('FocusOS')).getDirectoryHandle('Tasks');
  assert.equal(output.files.size,5);
  const contents=(await(await output.getFileHandle('每日任务.md')).getFile()).text();
  assert.match(await contents,/^<!-- FocusOS automated task export; sha256:/);
  const second=await writeObsidianTasks(vault,config,state);
  assert.equal(second.changed,0);
  const file=await output.getFileHandle('每日任务.md');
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
