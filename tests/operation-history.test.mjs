import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, upsert } from '../src/domain.js';
import { operationJournal } from '../src/operation-history.js';

function memoryStorage() {
  const data=new Map();
  return {
    getItem:key=>data.get(key)||null,
    setItem:(key,value)=>data.set(key,String(value)),
    keys:()=>[...data.keys()],
    size:()=>[...data.values()].reduce((n,s)=>n+s.length,0)
  };
}
test('undo and redo completion, move and batch edits preserve data relationships',()=>{
  const storage=memoryStorage();
  const log=operationJournal(storage,12);
  const first=emptyState();
  upsert(first,{id:'p',kind:'project',title:'Project'});
  upsert(first,{id:'a',kind:'day',title:'Task A',projectId:'p'});
  upsert(first,{id:'b',kind:'day',title:'Task B',projectId:'p'});
  const completed=structuredClone(first);
  completed.entities.find(x=>x.id==='a').status='done';
  const moved=structuredClone(completed);
  moved.entities.find(x=>x.id==='b').projectId='';
  const batch=structuredClone(moved);
  for(const row of batch.entities.filter(x=>x.kind==='day'))row.archived=true;
  assert.equal(log.record(first,completed,'完成任务'),true);
  assert.equal(log.record(completed,moved,'移动任务'),true);
  assert.equal(log.record(moved,batch,'批量归档'),true);
  assert.equal(log.entries().length,3);
  assert.equal(log.canUndo,true);
  assert.equal(log.canRedo,false);
  assert.deepEqual(log.peek('undo',batch).state,moved);
  log.complete('undo');
  assert.deepEqual(log.peek('undo',moved).state,completed);
  log.complete('undo');
  assert.deepEqual(log.peek('undo',completed).state,first);
  log.complete('undo');
  assert.equal(log.canUndo,false);
  const restored=log.peek('redo',first);
  assert.deepEqual(restored.state,completed);
  log.complete('redo');
  const reopened=operationJournal(storage,12);
  assert.equal(reopened.entries().length,3);
  assert.equal(reopened.canUndo,true);
  assert.equal(reopened.canRedo,true);
  assert.throws(()=>reopened.peek('undo',first),/已发生变化/);
});
test('undo correctly restores deleted records, appended records and array order',()=>{
  const storage=memoryStorage(),history=operationJournal(storage);
  const first=emptyState();
  first.inbox=[{id:'a',title:'Alpha'},{id:'b',title:'Beta'}];
  const last=structuredClone(first);
  last.inbox=[{id:'b',title:'Modified'},{id:'c',title:'Gamma'}];
  history.record(first,last,'批量修改');
  const before=history.peek('undo',last).state;
  assert.deepEqual(before.inbox,first.inbox);
  history.complete('undo');
  assert.deepEqual(history.peek('redo',first).state,last);
});
test('stores compact operation differences instead of repeating unchanged workspace records',()=>{
  const storage=memoryStorage(),history=operationJournal(storage,3);
  const before=emptyState();
  for(let i=0;i<200;i++)before.inbox.push({id:'row-'+i,title:'记录 '+i,notes:'X'.repeat(500)});
  const after=structuredClone(before);
  after.inbox[7].title='已完成';
  history.record(before,after,'调整记录');
  assert.ok(storage.size()<20000,'操作历史重复保存了未更改的大量记录。');
  assert.equal(history.record(after,after,'没有变化'),false);
  assert.equal(history.entries().length,1);
});
