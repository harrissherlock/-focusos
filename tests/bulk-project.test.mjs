import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyState, upsert, projectOf, withoutEntities, boardTaskContext, validateState} from '../src/domain.js';

test('month, week and day can independently select a project', () => {
 const s=emptyState();
 upsert(s,{id:'p1',kind:'project',title:'Project A'});
 upsert(s,{id:'p2',kind:'project',title:'Project B'});
 upsert(s,{id:'m',kind:'month',title:'Month',projectId:'p1'},'2026-11-18');
 upsert(s,{id:'w',kind:'week',title:'Week',parentId:'m',projectId:'p2'},'2026-11-18');
 upsert(s,{id:'d',kind:'day',title:'Today',parentId:'w'},'2026-11-18');
 assert.equal(projectOf(s,s.entities.find(e=>e.id==='m')).id,'p1');
 assert.equal(projectOf(s,s.entities.find(e=>e.id==='w')).id,'p2');
 assert.equal(projectOf(s,s.entities.find(e=>e.id==='d')).id,'p2');
 assert.equal(boardTaskContext(s,'d').project.id,'p2');
 assert.equal(validateState(s).entities.length,5);
 assert.throws(()=>upsert(s,{id:'bad',kind:'day',title:'Bad',projectId:'missing'}),/关联项目/);
});

test('deleting a project detaches links and retains the rest of the plan',()=>{
 const s=emptyState();
 upsert(s,{id:'p1',kind:'project',title:'One'});
 upsert(s,{id:'p2',kind:'project',title:'Two'});
 upsert(s,{id:'m1',kind:'month',title:'Goal',parentId:'p1'},'2026-11-18');
 upsert(s,{id:'w1',kind:'week',title:'Plan',parentId:'m1'},'2026-11-18');
 upsert(s,{id:'d1',kind:'day',title:'Daily',parentId:'w1'},'2026-11-18');
 upsert(s,{id:'d2',kind:'day',title:'Other',projectId:'p1'},'2026-11-18');
 s.boardTasks=[{id:'b1',title:'Card',dailyTaskId:'d1',stage:'todo',period:'2026-11-18'}];
 s.links=[{id:'l1',entityId:'d1',noteId:'n1',vaultId:'v1',path:'note.md'}];
 s.logs=[{id:'log1',entityId:'w1',text:'Progress',at:'2026-11-18'}];
 const next=withoutEntities(s,['p1']);
 assert.deepEqual(next.entities.map(e=>e.id),['p2','m1','w1','d1','d2']);
 assert.equal(next.entities.find(e=>e.id==='m1').parentId,'');
 assert.equal(next.entities.find(e=>e.id==='w1').parentId,'m1');
 assert.equal(next.entities.find(e=>e.id==='d2').projectId,'');
 assert.equal(next.boardTasks[0].dailyTaskId,'d1');
 assert.equal(next.links.length,1);
 assert.equal(next.logs.length,1);
 assert.equal(s.entities.length,6);
 assert.equal(validateState(next).entities.length,5);
});

test('bulk deletion removes overlapping parent and child exactly once',()=>{
 const s=emptyState();
 upsert(s,{id:'p',kind:'project',title:'Project'});
 upsert(s,{id:'m',kind:'month',title:'Goal',parentId:'p'},'2026-11-18');
 upsert(s,{id:'w',kind:'week',title:'Plan',parentId:'m'},'2026-11-18');
 const next = withoutEntities(s,['p','m']);
 assert.deepEqual(next.entities.map(e=>[e.id,e.parentId]), [['w','']]);
 assert.equal(validateState(next).entities.length,1);
 assert.throws(()=>withoutEntities(s,['missing']),/无效事项/);
});
