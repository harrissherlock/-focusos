import test from 'node:test';
import assert from 'node:assert/strict';
import {
  emptyState, upsert, saveInbox, saveInspiration, saveBoardTask, validateState,
  registerCategory, normalizeCategory, categoryOf, categoryPaths,
  categoryMatches, categoryGroups, ideaCategories
} from '../src/domain.js';

const date='2026-11-23';
function example() {
  const state=emptyState();
  upsert(state,{id:'p',kind:'project',title:'科研项目',category:'科研/数据标注'},date);
  upsert(state,{id:'m',kind:'month',title:'数据集准备',projectId:'p'},date);
  upsert(state,{id:'w',kind:'week',title:'标注工作',parentId:'m'},date);
  upsert(state,{id:'d',kind:'day',title:'制作标注工具',parentId:'w'},date);
  upsert(state,{id:'l',kind:'day',title:'散步',category:'生活'},date);
  upsert(state,{id:'u',kind:'day',title:'独立事项'},date);
  return state;
}
test('shared categories inherit from projects through monthly, weekly and daily relationships',()=>{
  const state=example();
  for(const id of ['p','m','w','d']) {
    const item=state.entities.find(e=>e.id===id);
    assert.equal(categoryOf(state,item),'科研/数据标注');
  }
  assert.equal(categoryOf(state,state.entities.find(e=>e.id==='u')),'未分类');
  assert.equal(categoryOf(state,state.entities.find(e=>e.id==='l')),'生活');
  assert.deepEqual(categoryPaths(state).slice(0,2),['生活','科研']);
  assert.ok(categoryPaths(state).includes('科研/数据标注'));
});
test('task overrides do not change the linked project or other task classifications',()=>{
  const s=example();
  upsert(s,{...s.entities.find(e=>e.id==='d'),category:'工作/软件开发'},date);
  assert.equal(categoryOf(s,s.entities.find(e=>e.id==='d')),'工作/软件开发');
  assert.equal(categoryOf(s,s.entities.find(e=>e.id==='w')),'科研/数据标注');
  assert.equal(categoryOf(s,s.entities.find(e=>e.id==='p')),'科研/数据标注');
  upsert(s,{...s.entities.find(e=>e.id==='d'),category:''},date);
  assert.equal(categoryOf(s,s.entities.find(e=>e.id==='d')),'科研/数据标注');
  upsert(s,{...s.entities.find(e=>e.id==='d'),category:'未分类'},date);
  assert.equal(categoryOf(s,s.entities.find(e=>e.id==='d')),'未分类');
});
test('inbox and ideas share category inheritance and support independent overrides',()=>{
  let s=example();
  s=saveInbox(s,{id:'in',title:'查找标注软件',entityId:'p'},date);
  s=saveInspiration(s,{id:'idea',title:'改进数据标注流程',body:'设计新工具',entityId:'p'},'2026-11-23T09:00:00.000Z');
  assert.equal(categoryOf(s,s.inbox[0]),'科研/数据标注');
  assert.equal(categoryOf(s,s.inspirations[0]),'科研/数据标注');
  s=saveInbox(s,{...s.inbox[0],category:'生活/整理'},date);
  s=saveInspiration(s,{...s.inspirations[0],category:'学习/课程'},'2026-11-23T10:00:00.000Z');
  assert.equal(categoryOf(s,s.inbox[0]),'生活/整理');
  assert.equal(categoryOf(s,s.inspirations[0]),'学习/课程');
  assert.ok(ideaCategories(s).includes('生活/整理'));
  assert.ok(ideaCategories(s).includes('学习/课程'));
});
test('subcategories and daily display grouping retain their order and totals',()=>{
  const s=example();
  upsert(s,{id:'d2',kind:'day',title:'文献调研',category:'科研/论文研究'},date);
  const tasks=s.entities.filter(e=>e.kind==='day');
  const groups=categoryGroups(s,tasks);
  assert.deepEqual(groups.map(g=>g.root),['生活','科研','未分类']);
  assert.equal(groups.reduce((a,g)=>a+g.count,0),tasks.length);
  const research=groups.find(g=>g.root==='科研');
  assert.deepEqual(new Set(research.sections.map(g=>g.path)),new Set(['科研/数据标注','科研/论文研究']));
  assert.equal(research.count,2);
  assert.equal(categoryMatches('科研/数据标注','科研'),true);
  assert.equal(categoryMatches('科研/数据标注','科研/论文研究'),false);
  assert.equal(categoryMatches('生活',''),true);
});
test('independent board cards can be classified while linked cards inherit their daily category',()=>{
  let s=example();
  s=saveBoardTask(s,{id:'ind',title:'准备组会材料',period:date,category:'科研/学术交流'},date);
  s=saveBoardTask(s,{id:'linked',title:'编写标注工具',period:date,dailyTaskId:'d'},date);
  assert.equal(categoryOf(s,s.boardTasks[0]),'科研/学术交流');
  assert.equal(categoryOf(s,s.boardTasks[1]),'科研/数据标注');
  assert.ok(categoryPaths(s).includes('科研/学术交流'));
  s=saveBoardTask(s,{id:'linked',category:'未分类'},date);
  assert.equal(categoryOf(s,s.boardTasks[1]),'未分类');
});
test('custom categories survive JSON backup validation and restoration',()=>{
  const s=example();
  registerCategory(s,'科研/论文研究/文献整理');
  assert.ok(categoryPaths(s).includes('科研/论文研究'));
  assert.ok(categoryPaths(s).includes('科研/论文研究/文献整理'));
  const restored=validateState(JSON.parse(JSON.stringify(s)));
  assert.equal(categoryOf(restored,restored.entities.find(e=>e.id==='d')),'科研/数据标注');
  assert.ok(categoryPaths(restored).includes('科研/论文研究/文献整理'));
  const legacy=JSON.parse(JSON.stringify(s));delete legacy.settings.categories;
  assert.equal(categoryOf(validateState(legacy),legacy.entities.find(e=>e.id==='d')),'科研/数据标注');
});
test('category paths validate hierarchy and forbid malformed data',()=>{
  assert.equal(normalizeCategory(' 科研 / 论文研究 '),'科研/论文研究');
  for(const path of ['科研//论文研究','科研/','/科研','科研/工具\\项目','科研/'.repeat(7)+'记录','X'.repeat(121)]) {
    assert.throws(()=>normalizeCategory(path),/分类/);
  }
  const s=example();
  assert.throws(()=>upsert(s,{id:'bad',title:'错误分类',kind:'day',category:'科研//论文研究'},date),/分类/);
  const damaged=JSON.parse(JSON.stringify(s));
  damaged.settings.categories=['科研/错误//结构'];
  assert.throws(()=>validateState(damaged),/分类/);
  assert.equal(categoryOf(s,{id:'cycle',parentId:'cycle'}),'未分类');
});
