import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyState,upsert,saveInbox,inboxConversionLink,moveToTrash,restoreRecord,validateState} from '../src/domain.js';
import {syncSnapshot,checkSyncSnapshot,applySyncSnapshot} from '../src/workspace-sync.js';

const date='2026-11-22';
function fixture(){
  const s=emptyState();
  upsert(s,{id:'project',kind:'project',title:'科研项目'},date);
  upsert(s,{id:'month',kind:'month',title:'月度实验',parentId:'project'},date);
  upsert(s,{id:'week',kind:'week',title:'每周实验',parentId:'month'},date);
  upsert(s,{id:'day',kind:'day',title:'今天执行',parentId:'week'},date);
  return s;
}

test('new and existing collection entries can link any planning level',()=>{
  let s=fixture();
  for(const target of ['project','month','week','day']){
    s=saveInbox(s,{id:'capture-'+target,title:'任务线索',notes:'重要内容',entityId:target},date);
    assert.equal(s.inbox.at(-1).entityId,target);
    s=saveInbox(s,{id:'capture-'+target,title:'已修订',notes:'修改内容',entityId:target},'2026-11-23');
    assert.equal(s.inbox.at(-1).createdAt,date);
    assert.equal(s.inbox.filter(x=>x.id==='capture-'+target).length,1);
  }
  assert.equal(validateState(JSON.parse(JSON.stringify(s))).inbox.length,4);
  assert.throws(()=>saveInbox(s,{title:'无效关联',notes:'',entityId:'missing'}),/关联事项不存在/);
  assert.throws(()=>saveInbox(s,{title:'无效关联',notes:'',entityId:123}),/关联事项不存在/);
  s=saveInbox(s,{id:'capture-project',title:'独立记录',notes:'',entityId:''},date);
  assert.equal(s.inbox[0].entityId,'');
});

test('old collection entries without links remain loadable',()=>{
 const s=fixture();s.inbox=[{id:'legacy',title:'旧记录',notes:'旧内容',createdAt:date}];
 assert.equal(validateState(s).inbox[0].title,'旧记录');
 assert.deepEqual(inboxConversionLink(s,'legacy','day'),{});
});

test('conversion chooses matching hierarchical parent and always retains origin reference',()=>{
 let s=fixture();
 for(const target of ['project','month','week','day']){
   s=saveInbox(s,{id:'capture-'+target,title:'任务',notes:'内容',entityId:target},date);
 }
 assert.deepEqual(inboxConversionLink(s,'capture-project','month'),{sourceEntityId:'project',projectId:'project'});
 assert.deepEqual(inboxConversionLink(s,'capture-month','week'),{sourceEntityId:'month',parentId:'month'});
 assert.deepEqual(inboxConversionLink(s,'capture-week','day'),{sourceEntityId:'week',parentId:'week'});
 assert.deepEqual(inboxConversionLink(s,'capture-month','day'),{sourceEntityId:'month',projectId:'project'});
 assert.deepEqual(inboxConversionLink(s,'capture-day','month'),{sourceEntityId:'day',projectId:'project'});
 assert.deepEqual(inboxConversionLink(s,'capture-day','project'),{sourceEntityId:'day'});
 assert.throws(()=>inboxConversionLink(s,'missing','day'),/收集记录不存在/);
 const copy=inboxConversionLink(s,'capture-week','day');
 upsert(s,{id:'converted',kind:'day',title:'转换后的任务',...copy},date);
 s.inbox=s.inbox.filter(x=>x.id!=='capture-week');
 assert.equal(s.entities.find(x=>x.id==='converted').parentId,'week');
 assert.equal(s.entities.find(x=>x.id==='converted').sourceEntityId,'week');
 assert.doesNotThrow(()=>validateState(s));
});

test('linked entity deletion and restore clears and reattaches inbox reference',()=>{
 let s=fixture();
 s=saveInbox(s,{id:'capture',title:'收集记录',notes:'内容',entityId:'week'},date);
 s=moveToTrash(s,'entities',['week']);
 assert.equal(s.inbox[0].entityId,'');
 assert.doesNotThrow(()=>validateState(s));
 s=restoreRecord(s,'entities:week');
 assert.equal(s.inbox[0].entityId,'week');
 assert.doesNotThrow(()=>validateState(s));
});

test('collection entry restoration preserves link and works after related entity is restored',()=>{
 let s=fixture();
 s=saveInbox(s,{id:'capture',title:'收集记录',notes:'内容',entityId:'month'},date);
 s=moveToTrash(s,'inbox',['capture']);
 s=moveToTrash(s,'entities',['month']);
 s=restoreRecord(s,'inbox:capture');
 assert.equal(s.inbox[0].entityId,'');
 s=restoreRecord(s,'entities:month');
 assert.equal(s.inbox[0].entityId,'month');
 assert.doesNotThrow(()=>validateState(s));
});

test('collection association survives sync, and generated records can retain source link',()=>{
 let s=fixture();
 s=saveInbox(s,{id:'capture',title:'收集记录',notes:'内容',entityId:'project'},date);
 const snapshot=checkSyncSnapshot(syncSnapshot(s));
 assert.equal(snapshot.inbox[0].entityId,'project');
 const restored=applySyncSnapshot(emptyState(),snapshot);
 assert.equal(restored.inbox[0].entityId,'project');
 upsert(s,{id:'converted',kind:'project',title:'新项目',sourceEntityId:'project'},date);
 assert.equal(validateState(s).entities.at(-1).sourceEntityId,'project');
 s=moveToTrash(s,'entities',['project']);
 assert.equal(s.entities.find(e=>e.id==='converted').sourceEntityId,'');
 s=restoreRecord(s,'entities:project');
 assert.equal(s.entities.find(e=>e.id==='converted').sourceEntityId,'project');
});

test('invalid or unavailable collection links are rejected on state validation',()=>{
 const s=fixture();
 s.inbox.push({id:'collection',title:'记录',notes:'内容',entityId:'missing',createdAt:date});
 assert.throws(()=>validateState(s),/收集记录无效/);
 s.inbox[0].entityId={id:'project'};
 assert.throws(()=>validateState(s),/收集记录无效/);
});
