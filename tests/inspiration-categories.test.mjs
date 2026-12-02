import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyState,upsert,saveInspiration,ideaCategories,ideaCategoryOf,moveToTrash,restoreRecord,validateState} from '../src/domain.js';
import {syncSnapshot,applySyncSnapshot,checkSyncSnapshot} from '../src/workspace-sync.js';

function fixture(){
 const state=emptyState();
 upsert(state,{id:'research',kind:'project',title:'研究项目'},'2026-11-22');
 return state;
}
test('ideas support life, research and user-defined categories',()=>{
 let s=fixture();
 s=saveInspiration(s,{id:'life',title:'整理房间',body:'家庭整理',category:'生活'},'2026-11-22T00:00:00Z');
 s=saveInspiration(s,{id:'lab',title:'新的实验思路',body:'下次组会',category:'科研',entityId:'research'},'2026-11-22T01:00:00Z');
 s=saveInspiration(s,{id:'travel',title:'周末徒步',category:'旅行'},'2026-11-22T02:00:00Z');
 assert.deepEqual(s.inspirations.map(x=>x.category),['生活','科研','旅行']);
 assert.equal(s.inspirations[1].entityId,'research');
 assert.ok(ideaCategories(s).includes('生活'));
 assert.ok(ideaCategories(s).includes('科研'));
 assert.ok(ideaCategories(s).includes('旅行'));
 assert.equal(ideaCategories(s).filter(x=>x==='科研').length,1);
 assert.equal(ideaCategoryOf(s.inspirations[2]),'旅行');
 assert.equal(validateState(JSON.parse(JSON.stringify(s))).inspirations.length,3);
});
test('editing ideas preserves their category and existing entity link',()=>{
 let s=fixture();
 const t1='2026-11-22T00:00:00Z',t2='2026-11-22T12:00:00Z';
 s=saveInspiration(s,{id:'idea',title:'实验计划',body:'原说明',category:'科研',entityId:'research'},t1);
 s=saveInspiration(s,{id:'idea',title:'重新整理实验',body:'修改说明',entityId:'research'},t2);
 assert.equal(s.inspirations.length,1);
 assert.equal(s.inspirations[0].category,'科研');
 assert.equal(s.inspirations[0].createdAt,t1);
 s=saveInspiration(s,{id:'idea',title:'个人安排',body:'新版',category:'生活',entityId:'research'},t2);
 assert.equal(s.inspirations[0].category,'生活');
 assert.equal(s.inspirations[0].entityId,'research');
});
test('old uncategorized ideas are valid and appear in uncategorized filter',()=>{
 let s=fixture();
 s.inspirations=[{id:'original',title:'老灵感',body:'笔记',entityId:'research',createdAt:'2026-10-01T00:00:00Z',updatedAt:'2026-10-01T00:00:00Z'}];
 assert.equal(ideaCategoryOf(s.inspirations[0]),'未分类');
 assert.ok(ideaCategories(s).includes('未分类'));
 assert.equal(validateState(s).inspirations.length,1);
});
test('categories reject oversized and malformed values',()=>{
 let s=fixture();
 assert.throws(()=>saveInspiration(s,{id:'invalid',title:'标题',category:'测'.repeat(25)}),/分类/);
 assert.throws(()=>saveInspiration(s,{id:'invalid',title:'标题',category:'科研\\n笔记'.replace('\\n','\n')}),/分类/);
 s=saveInspiration(s,{id:'idea',title:'合法',category:'科研'},'2026-11-22T00:00:00Z');
 s.inspirations[0].category={label:'科研'};
 assert.throws(()=>validateState(s),/灵感记录无效/);
});
test('idea categories survive sync, deletion, recovery and backup',()=>{
 let s=fixture();
 s=saveInspiration(s,{id:'idea',title:'新实验',body:'计划',category:'科研',entityId:'research'},'2026-11-22T00:00:00Z');
 const snapshot=checkSyncSnapshot(syncSnapshot(s));
 const another=applySyncSnapshot(emptyState(),snapshot);
 assert.equal(another.inspirations[0].category,'科研');
 s=moveToTrash(s,'inspirations',['idea']);
 assert.equal(s.trash[0].record.category,'科研');
 s=restoreRecord(s,'inspirations:idea');
 assert.equal(s.inspirations[0].category,'科研');
 const restored=validateState(JSON.parse(JSON.stringify(s)));
 assert.equal(restored.inspirations[0].category,'科研');
});
