import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyState,upsert,dateKey} from '../src/domain.js';
import {dashboardConfig,updateDashboard,recordVisit,recentRecords,globalBoardItems,setDependencies,dependencies,blockedTasks,bulkChange,saveView,removeView,inboxNotifications,visibleNotifications,setNotificationStatus,parseCsvImport,parseIcsImport,importEntries,applyAssistantOperations} from '../src/workspace-enhancements.js';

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

test('dashboard preferences keep stable order and validate visibility',()=>{
 const s=fixture(),config=dashboardConfig(s);
 assert.ok(config.order.includes('followups'));
 const modified=updateDashboard(s,{order:config.order.slice().reverse(),hidden:['today'],limit:8});
 assert.equal(dashboardConfig(modified).order[0],config.order.at(-1));
 assert.deepEqual(dashboardConfig(modified).hidden,['today']);
 assert.throws(()=>updateDashboard(s,{limit:0}),/展示数量/);
});
test('recent work resumes an existing project and ignores removed records',()=>{
 const s=fixture();
 const next=recordVisit(s,'entities','daily-a','2026-11-20T00:00:00Z');
 assert.equal(recentRecords(next)[0].record.title,'Write chapter');
 assert.equal(s.settings.recent,undefined);
 assert.equal(recentRecords({...next,entities:[]}).length,0);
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
test('CSV import understands quoted commas and ignores duplicates',()=>{
 const rows=parseCsvImport('title,date,notes\\n"Edit, analyze",2026-11-20,"alpha, beta"\\nNext,2026-11-21,done'.replace(/\\n/g,'\n'),'sample.csv');
 assert.equal(rows.length,2);
 assert.equal(rows[0].title,'Edit, analyze');
 const s=fixture();
 const imported=importEntries(s,rows,rows.map(x=>x.key));
 assert.equal(imported.count,2);
 assert.equal(importEntries(imported.state,rows,rows.map(x=>x.key)).count,0);
 assert.equal(s.entities.length,6);
});
test('ICS import extracts meeting dates and avoids repeated UID',()=>{
 const rows=parseIcsImport('BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:meeting-1\nSUMMARY:Research meeting\nDTSTART;VALUE=DATE:20261120\nEND:VEVENT\nEND:VCALENDAR','meetings.ics');
 assert.equal(rows[0].date,'2026-11-20');
 assert.equal(importEntries(fixture(),rows,[rows[0].key]).count,1);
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
