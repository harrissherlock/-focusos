import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {emptyState,upsert,dateKey} from '../src/domain.js';
import {dashboardConfig,updateDashboard,reorderDashboard,defaultDashboard,recordVisit,recentRecords,globalBoardItems,setDependencies,dependencies,blockedTasks,bulkChange,saveView,removeView,inboxNotifications,visibleNotifications,setNotificationStatus,applyAssistantOperations} from '../src/workspace-enhancements.js';

function fixture(){
 const s=emptyState();
 upsert(s,{id:'project-a',kind:'project',title:'Research'},'2026-11-20');
 upsert(s,{id:'project-b',kind:'project',title:'Software'},'2026-11-20');
 upsert(s,{id:'month-a',kind:'month',title:'Monthly',projectId:'project-a',period:'2026-11-01'},'2026-11-20');
 upsert(s,{id:'week-a',kind:'week',title:'Weekly',parentId:'month-a',period:'2026-11-16'},'2026-11-20');
 upsert(s,{id:'daily-a',kind:'day',title:'Write chapter',parentId:'week-a',period:'2026-11-20'},'2026-11-20');
 upsert(s,{id:'daily-b',kind:'day',title:'Run experiment',projectId:'project-b',period:'2026-11-20'},'2026-11-20');
 s.boardTasks=[{id:'card-a',title:'Fix chart',notes:'',dailyTaskId:'daily-a',stage:'doing',priority:'重要',period:'2026-11-20',completedAt:''},{id:'card-b',title:'Verify model',notes:'',dailyTaskId:'daily-b',stage:'waiting',priority:'一般',period:'2026-11-20',completedAt:'',followUpDate:'2026-11-20'}];
 return s;
}

test('inbox is part of the configurable dashboard and preserved when preferences are saved',()=>{
 const s=fixture();
 assert.ok(defaultDashboard.includes('inbox'));
 const initial=dashboardConfig(s);
 assert.ok(initial.order.includes('inbox'));
 const changed=updateDashboard(s,{widths:{inbox:8},pinned:['inbox']});
 assert.equal(dashboardConfig(JSON.parse(JSON.stringify(changed))).widths.inbox,8);
 assert.ok(dashboardConfig(changed).pinned.includes('inbox'));
 const hidden=updateDashboard(changed,{hidden:['inbox'],pinned:[]});
 assert.ok(dashboardConfig(hidden).hidden.includes('inbox'));
 assert.ok(!dashboardConfig(s).hidden.includes('inbox'));
});

test('dashboard preferences keep stable order and validate visibility',()=>{
 const s=fixture(),config=dashboardConfig(s);
 assert.ok(config.order.includes('followups'));
 const modified=updateDashboard(s,{order:config.order.slice().reverse(),hidden:['today'],limit:8});
 assert.equal(dashboardConfig(modified).order[0],config.order.at(-1));
 assert.deepEqual(dashboardConfig(modified).hidden,['today']);
 assert.equal(dashboardConfig(s).showEmpty,false);
 assert.equal(dashboardConfig(updateDashboard(s,{showEmpty:true})).showEmpty,true);
 assert.throws(()=>updateDashboard(s,{showEmpty:1}),/空模块显示设置/);
 assert.throws(()=>updateDashboard(s,{limit:0}),/展示数量/);
});
test('recent work resumes an existing project and ignores removed records',()=>{
 const s=fixture();
 const next=recordVisit(s,'entities','daily-a','2026-11-20T00:00:00Z');
 assert.equal(recentRecords(next)[0].record.title,'Write chapter');
 assert.equal(s.settings.recent,undefined);
 assert.equal(recentRecords({...next,entities:[]}).length,0);
});
test('recent dashboard work displays only unfinished tasks and excludes projects',()=>{
  let s=fixture();
  s.inspirations=[{id:'idea-a',title:'Idea',category:''}];
  for(const [kind,id] of [
    ['entities','project-a'],['entities','daily-a'],['entities','daily-b'],
    ['entities','month-a'],['entities','week-a'],
    ['boardTasks','card-a'],['boardTasks','card-b'],['inspirations','idea-a']
  ])s=recordVisit(s,kind,id);
  const titles=()=>recentRecords(s).map(x=>x.record.title);
  assert.ok(titles().includes('Write chapter'));
  assert.ok(!titles().includes('Research'));
  assert.ok(!titles().includes('Software'));
  assert.ok(titles().includes('Monthly'));
  assert.ok(titles().includes('Weekly'));
  assert.ok(titles().includes('Fix chart'));
  assert.ok(titles().includes('Verify model'));
  assert.ok(!titles().includes('Idea'));
  s.entities.find(e=>e.id==='daily-a').status='done';
  s.entities.find(e=>e.id==='project-a').status='done';
  s.entities.find(e=>e.id==='daily-b').status='paused';
  s.entities.find(e=>e.id==='month-a').archived=true;
  s.boardTasks.find(e=>e.id==='card-a').stage='done';
  assert.deepEqual(titles(),['Verify model','Weekly']);
  s.boardTasks.find(e=>e.id==='card-b').stage='done';
  s.entities.find(e=>e.id==='week-a').status='done';
  assert.deepEqual(titles(),[]);
  s.entities.find(e=>e.id==='daily-a').status='active';
  assert.deepEqual(titles(),['Write chapter']);
});
test('cross project board is deduplicated and uses inherited project',()=>{
 const s=fixture();
 assert.deepEqual(globalBoardItems(s,{projectId:'project-a'}).map(x=>x.id),['card-a']);
 assert.deepEqual(globalBoardItems(s,{status:'waiting'}).map(x=>x.id),['card-b']);
 assert.equal(globalBoardItems(s,{search:'Research'}).length,1);
});
test('dependencies reject cycles, report blockers, and resolve after completion',()=>{
 let s=fixture();
 s=setDependencies(s,'daily-a',['daily-b']);
 assert.equal(dependencies(s,'daily-a')[0].id,'daily-b');
 assert.ok(blockedTasks(s).some(x=>x.id==='daily-a'));
 assert.throws(()=>setDependencies(s,'daily-b',['daily-a']),/循环/);
 s.entities.find(x=>x.id==='daily-b').status='done';
 assert.ok(!blockedTasks(s).some(x=>x.id==='daily-a'));
});
test('bulk editing reassociates tasks without changing unrelated records',()=>{
 const s=fixture();
 const next=bulkChange(s,['daily-a','daily-b'],{field:'projectId',value:'project-b'});
 assert.equal(next.entities.find(x=>x.id==='daily-a').projectId,'project-b');
 assert.equal(next.entities.find(x=>x.id==='daily-b').projectId,'project-b');
 assert.equal(s.entities.find(x=>x.id==='daily-a').projectId,undefined);
 assert.throws(()=>bulkChange(s,['project-a'],{field:'priority',value:'重要'}),/规划任务/);
});
test('saved views can be created and deleted independently',()=>{
 const s=fixture(),saved=saveView(s,{name:'科研',page:'day',filters:{project:'project-a',query:'chapter'}});
 assert.equal(saved.settings.views[0].filters.project,'project-a');
 assert.deepEqual(removeView(saved,saved.settings.views[0].id).settings.views,[]);
});
test('notifications cover deadlines, followups and allow read/snooze',()=>{
 const s=fixture();s.entities.find(x=>x.id==='daily-a').deadline='2026-11-20';
 const now=new Date('2026-11-20T12:00:00');
 const entries=inboxNotifications(s,now);
 assert.ok(entries.some(x=>x.kind==='deadline'));
 assert.ok(entries.some(x=>x.kind==='followup'));
 const id=entries.find(x=>x.kind==='deadline').id;
 const read=setNotificationStatus(s,id,'read','2026-11-20');
 assert.ok(!visibleNotifications(read,now).some(x=>x.id===id));
 const postponed=setNotificationStatus(s,id,'snooze','2026-11-20');
 assert.ok(!visibleNotifications(postponed,now).some(x=>x.id===id));
});
test('AI operation proposals apply only valid supported modifications',()=>{
 const s=fixture();
 const modified=applyAssistantOperations(s,[{id:'daily-a',action:'priority',value:'重要'},{id:'daily-b',action:'pause'}]);
 assert.equal(modified.entities.find(x=>x.id==='daily-a').priority,'重要');
 assert.equal(modified.entities.find(x=>x.id==='daily-b').status,'paused');
 assert.equal(s.entities.find(x=>x.id==='daily-b').status,'active');
 assert.throws(()=>applyAssistantOperations(s,[{id:'daily-a',action:'delete'}]),/无效/);
 assert.throws(()=>applyAssistantOperations(s,[{id:'daily-a',action:'project',value:'fake'}]),/无效/);
});

test('standalone data import interface is absent and Obsidian import remains available',async()=>{
  const app=await readFile(new URL('../src/app.js',import.meta.url),'utf8');
  assert.doesNotMatch(app,/import-center|importCenterPage|external-file|parseCsvImport|parseIcsImport/);
  assert.match(app,/\['obsidian',\s*'◇',\s*'Obsidian'\]/);
  assert.match(app,/action === 'obsidian-import'/);
  assert.match(app,/function openTaskImport\(/);
});

test('dashboard controls persist order, visibility, width and row count',()=>{
  const original=fixture();
  let modified=updateDashboard(original,{order:[...defaultDashboard].reverse(),hidden:['today'],widths:{projects:8},heights:{projects:320},limit:9});
  const stored=JSON.parse(JSON.stringify(modified));
  const prefs=dashboardConfig(stored);
  assert.equal(prefs.order[0],defaultDashboard.at(-1));
  assert.ok(prefs.hidden.includes('today'));
  assert.equal(prefs.widths.projects,8);
  assert.equal(prefs.heights.projects,320);
  assert.equal(prefs.limit,9);
  assert.deepEqual(dashboardConfig(original).hidden,[]);
  assert.throws(()=>updateDashboard(original,{widths:{home:'wide'}}),/模块宽度/);
  assert.throws(()=>updateDashboard(original,{widths:{projects:'invalid'}}),/模块宽度/);
  assert.throws(()=>updateDashboard(original,{widths:{projects:2}}),/模块宽度/);
  assert.throws(()=>updateDashboard(original,{widths:{projects:13}}),/模块宽度/);
  assert.throws(()=>updateDashboard(original,{heights:{projects:100}}),/模块高度/);
  assert.throws(()=>updateDashboard(original,{heights:{projects:1000}}),/模块高度/);
  const legacy=JSON.parse(JSON.stringify(original));
  legacy.settings.dashboard={widths:{projects:'wide'}};
  assert.equal(dashboardConfig(legacy).widths.projects,12);
  modified=reorderDashboard(modified,'today','projects');
  assert.ok(dashboardConfig(modified).order.indexOf('today')<dashboardConfig(modified).order.indexOf('projects'));
  assert.throws(()=>reorderDashboard(original,'invalid','today'),/模块不存在/);
});

test('a manually displayed empty module stays visible after reload and can be hidden again',()=>{
 const base=fixture();
 assert.deepEqual(dashboardConfig(base).pinned,[]);
 const visible=updateDashboard(base,{pinned:['projects']});
 assert.deepEqual(dashboardConfig(JSON.parse(JSON.stringify(visible))).pinned,['projects']);
 assert.deepEqual(dashboardConfig(base).pinned,[]);
 const hidden=updateDashboard(visible,{pinned:[],hidden:['projects']});
 assert.deepEqual(dashboardConfig(hidden).pinned,[]);
 assert.deepEqual(dashboardConfig(hidden).hidden,['projects']);
 assert.throws(()=>updateDashboard(base,{pinned:['unknown']}),/固定显示模块/);
 assert.throws(()=>updateDashboard(base,{pinned:['projects'],hidden:['projects']}),/固定显示模块/);
 assert.throws(()=>updateDashboard(base,{pinned:['projects','projects']}),/固定显示模块/);
});

test('dashboard customization has visible and reachable controls',async()=>{
  const app=await readFile(new URL('../src/app.js',import.meta.url),'utf8');
  assert.match(app,/function dashboardPage\(\)/);
  assert.match(app,/\$\{settings\}/);
  assert.match(app,/wb-dashboard-overlay/);
  assert.match(app,/wb-smart-grid/);
  assert.match(app,/data-dashboard-resize/);
  assert.match(app,/data-dashboard-width/);
  assert.match(app,/data-dashboard-height/);
  assert.match(app,/wb-welcome-panel/);
  assert.match(app,/data-dashboard-drag/);
  assert.match(app,/data-dashboard-drop/);
  assert.match(app,/action === 'dashboard-toggle'/);
  assert.match(app,/pointermove/);
  assert.match(app,/action === 'dashboard-move'/);
  assert.match(app,/action === 'dashboard-reset'/);
  assert.match(app,/id === 'dashboard-limit'/);
  assert.match(app,/dashboardEditing = !dashboardEditing/);
});
