import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyState,upsert,validateState,moveToTrash,restoreRecord} from '../src/domain.js';
import {saveInsight,insightsForEntity,insightOverview,validateInsights} from '../src/insights.js';
import {insightEditorHtml,insightsPageHtml,insightPanelHtml} from '../src/insights-ui.js';
import {syncSnapshot,checkSyncSnapshot,applySyncSnapshot} from '../src/workspace-sync.js';

const now='2026-12-13T10:00:00.000Z';
function sample() {
  const s=emptyState();
  upsert(s,{id:'pa',kind:'project',title:'项目 A'},'2026-12-13');
  upsert(s,{id:'pb',kind:'project',title:'项目 B'},'2026-12-13');
  upsert(s,{id:'ma',kind:'month',title:'十二月目标',period:'2026-12-01',projectId:'pa'},'2026-12-13');
  upsert(s,{id:'wa',kind:'week',title:'本周计划',period:'2026-12-07',parentId:'ma'},'2026-12-13');
  upsert(s,{id:'da',kind:'day',title:'模型测试',period:'2026-12-13',parentId:'wa'},'2026-12-13');
  return s;
}
test('insight records validate, edit and preserve Markdown and multiple associations',()=>{
  let s=sample();
  s=saveInsight(s,{id:'thought-one',title:'实验设计感悟',body:'**不同视角** 有差异',category:'科研/技术思考',
    date:'2026-12-13',tags:['数据处理','方法改进'],important:true,entityId:'da',relatedIds:['ma']},now);
  assert.equal(s.insightEntries.length,1);
  assert.equal(s.insightEntries[0].entityId,'da');
  assert.ok(s.settings.categories.includes('科研/技术思考'));
  assert.equal(validateState(s).insightEntries.length,1);
  s=saveInsight(s,{id:'thought-one',body:'## 新认识'},now);
  assert.equal(s.insightEntries.length,1);
  assert.equal(s.insightEntries[0].body,'## 新认识');
  assert.deepEqual(s.insightEntries[0].tags,['数据处理','方法改进']);
  assert.equal(insightOverview(s).projects,1);
  assert.equal(insightOverview(s).tasks,2);
  assert.match(insightsPageHtml(s,{metric:'total',search:'',category:'全部',source:'',important:false,
    from:'',to:'',view:'cards'}),/实验设计感悟/);
  assert.match(insightEditorHtml(s,s.insightEntries[0]),/name="relatedIds"/);
});
test('insights aggregate through project, month, week and daily task without duplication',()=>{
  let s=sample();
  s=saveInsight(s,{id:'i1',title:'分析结果',body:'发现数据分布规律',
    category:'科研',date:'2026-12-13',entityId:'da',relatedIds:['ma']},now);
  s=saveInsight(s,{id:'i2',title:'直接记录',body:'来自项目',
    date:'2026-12-12',entityId:'pa'},now);
  for(const id of ['da','wa','ma'])assert.deepEqual(insightsForEntity(s,id).map(x=>x.id),['i1']);
  assert.deepEqual(insightsForEntity(s,'pa').map(x=>x.id),['i1','i2']);
  assert.deepEqual(insightsForEntity(s,'pb'),[]);
  assert.match(insightPanelHtml(s,s.entities.find(x=>x.id==='pa')),/关联下级任务/);
});
test('changing task assignment recalculates insight visibility',()=>{
  let s=sample();
  s=saveInsight(s,{id:'i1',title:'实践经验',body:'整理数据',date:'2026-12-13',entityId:'da'},now);
  assert.equal(insightsForEntity(s,'pa').length,1);
  upsert(s,{...s.entities.find(x=>x.id==='ma'),projectId:'pb'},'2026-12-13');
  assert.equal(insightsForEntity(s,'pa').length,0);
  assert.equal(insightsForEntity(s,'pb').length,1);
  assert.equal(s.insightEntries.length,1);
  assert.equal(s.insightEntries[0].entityId,'da');
});
test('insights remain available after source deletion and support recovery',()=>{
  let s=sample();
  s=saveInsight(s,{id:'i1',title:'开发感悟',body:'改善代码结构',date:'2026-12-13',
    entityId:'da',relatedIds:['ma']},now);
  s=moveToTrash(s,'entities',['da']);
  assert.equal(s.insightEntries[0].entityId,'');
  assert.deepEqual(s.insightEntries[0].relatedIds,['ma']);
  assert.equal(validateState(s).insightEntries.length,1);
  s=restoreRecord(s,'entities:da');
  assert.equal(s.insightEntries[0].entityId,'da');
  s=moveToTrash(s,'insightEntries',['i1']);
  assert.equal(s.insightEntries.length,0);
  assert.equal(validateState(s).trash.length,1);
  s=restoreRecord(s,'insightEntries:i1');
  assert.equal(s.insightEntries[0].body,'改善代码结构');
});
test('insight validation prevents broken source IDs and malicious data',()=>{
  const s=sample();
  assert.throws(()=>saveInsight(s,{id:'i',title:'记录',body:'正文',date:'2026-12-13',entityId:'missing'},now),/感悟/);
  assert.throws(()=>saveInsight(s,{id:'i',title:'记录',body:'正文',date:'2026-02-30'},now),/感悟/);
  assert.throws(()=>saveInsight(s,{id:'i',title:'记录',body:'正文',date:'2026-12-13',tags:['重复','重复']},now),/感悟/);
});
test('insight records synchronize and older snapshots remain readable',()=>{
  const s=saveInsight(sample(),{id:'i1',title:'科研感悟',body:'下一步提高效率',
    date:'2026-12-13',entityId:'ma'},now);
  const snap=syncSnapshot(s);
  assert.equal(checkSyncSnapshot(snap).insightEntries.length,1);
  assert.equal(applySyncSnapshot(sample(),snap).insightEntries[0].title,'科研感悟');
  const old=structuredClone(snap);
  delete old.insightEntries;
  assert.deepEqual(checkSyncSnapshot(old).insightEntries,[]);
});
