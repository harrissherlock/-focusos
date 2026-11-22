import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyState,upsert,validateState} from '../src/domain.js';
import {associationTrail,associationOptions,associationSelection,associationTarget,associationBreadcrumb} from '../src/entity-associations.js';

function fixture(){
 const s=emptyState(),today='2026-11-22';
 upsert(s,{id:'a',kind:'project',title:'科研项目'},today);
 upsert(s,{id:'b',kind:'project',title:'个人项目'},today);
 upsert(s,{id:'am',kind:'month',title:'论文月度目标',parentId:'a'},today);
 upsert(s,{id:'bm',kind:'month',title:'生活月度目标',parentId:'b'},today);
 upsert(s,{id:'aw',kind:'week',title:'论文每周任务',parentId:'am'},today);
 upsert(s,{id:'bw',kind:'week',title:'生活每周任务',parentId:'bm'},today);
 upsert(s,{id:'ad',kind:'day',title:'论文每日实验',parentId:'aw'},today);
 upsert(s,{id:'bd',kind:'day',title:'生活每日行动',parentId:'bw'},today);
 upsert(s,{id:'direct-week',kind:'week',title:'项目独立每周任务',projectId:'a'},today);
 upsert(s,{id:'direct-day',kind:'day',title:'项目独立每日任务',projectId:'a'},today);
 upsert(s,{id:'free-month',kind:'month',title:'无项目月度目标'},today);
 upsert(s,{id:'free-week',kind:'week',title:'独立每周计划'},today);
 upsert(s,{id:'free-day',kind:'day',title:'独立每日事项'},today);
 validateState(s);return s;
}
test('an existing association expands into project, month, week, daily hierarchy',()=>{
 const s=fixture(),trail=associationTrail(s,'ad');
 assert.deepEqual(trail,{project:'a',month:'am',week:'aw',day:'ad'});
 assert.equal(associationTarget(trail),'ad');
 assert.deepEqual(associationBreadcrumb(s,'ad'),[
 '项目 · 科研项目','月度目标 · 论文月度目标','每周计划 · 论文每周任务','每日任务 · 论文每日实验'
 ]);
 assert.equal(associationTarget(associationTrail(s,'a')),'a');
 assert.equal(associationTarget(associationTrail(s,'')),'');
 assert.deepEqual(associationBreadcrumb(s,''),[]);
});
test('choosing a project filters monthly, weekly and daily items by hierarchy',()=>{
 const s=fixture();
 let path=associationSelection(s,associationTrail(s,''),'project','a');
 assert.equal(associationTarget(path),'a');
 const top=associationOptions(s,path);
 assert.deepEqual(top.month.map(x=>x.id),['am']);
 assert.deepEqual(top.week.map(x=>x.id),['direct-week']);
 assert.deepEqual(top.day.map(x=>x.id),['direct-day']);
 path=associationSelection(s,path,'month','am');
 assert.deepEqual(associationOptions(s,path).week.map(x=>x.id),['aw']);
 assert.equal(associationOptions(s,path).day.length,0);
 path=associationSelection(s,path,'week','aw');
 assert.deepEqual(associationOptions(s,path).day.map(x=>x.id),['ad']);
 path=associationSelection(s,path,'day','ad');
 assert.equal(associationTarget(path),'ad');
 path=associationSelection(s,path,'month','');
 assert.equal(associationTarget(path),'a');
 assert.equal(path.week,'');
 assert.equal(path.day,'');
 assert.throws(()=>associationSelection(s,path,'month','bm'),/关联事项不在/);
});
test('switching project resets lower selections, including repeated task titles',()=>{
 const s=fixture();
 const original=associationTrail(s,'ad');
 const chosen=associationSelection(s,original,'project','b');
 assert.deepEqual(chosen,{project:'b',month:'',week:'',day:''});
 assert.deepEqual(associationOptions(s,chosen).month.map(x=>x.id),['bm']);
 assert.throws(()=>associationSelection(s,chosen,'day','ad'),/关联事项不在/);
 const other=associationSelection(s,chosen,'month','bm');
 assert.deepEqual(associationOptions(s,other).week.map(x=>x.id),['bw']);
});
test('standalone planning items remain accessible without project',()=>{
 const s=fixture();
 const empty=associationTrail(s,'');
 assert.deepEqual(associationOptions(s,empty).month.map(x=>x.id),['free-month']);
 assert.deepEqual(associationOptions(s,empty).week.map(x=>x.id),['free-week']);
 assert.deepEqual(associationOptions(s,empty).day.map(x=>x.id),['free-day']);
 const month=associationSelection(s,empty,'month','free-month');
 assert.equal(associationTarget(month),'free-month');
 const day=associationSelection(s,empty,'day','free-day');
 assert.equal(associationTarget(day),'free-day');
});
test('project links on independent daily tasks are correctly restored',()=>{
 const s=fixture();
 assert.deepEqual(associationTrail(s,'direct-day'),{project:'a',month:'',week:'',day:'direct-day'});
 assert.equal(associationTarget(associationTrail(s,'direct-week')),'direct-week');
});
test('archived currently-linked item remains available during editing',()=>{
 const s=fixture();
 s.entities.find(e=>e.id==='ad').archived=true;
 const t=associationTrail(s,'ad');
 assert.deepEqual(associationOptions(s,t,'ad').day.map(e=>e.id),['ad']);
 assert.equal(associationOptions(s,t,'').day.length,0);
});
