import { boardTaskContext, dateKey, period, projectOf, uid, validDate, suspend, validateEntity } from './domain.js';

export const dashboardWidgets = [
  ['today','今日任务'],['followups','待跟进'],['projects','项目进度'],
  ['week','本周计划'],['events','近期日程'],['inspirations','最近灵感'],
  ['notifications','通知中心'],['recent','继续上次工作']
];
export const defaultDashboard = dashboardWidgets.map(([id])=>id);
const validWidgets = new Set(defaultDashboard);
export function dashboardConfig(state) {
  const settings=state.settings?.dashboard || {};
  const ordered=[...new Set([...(Array.isArray(settings.order)?settings.order:[]),...defaultDashboard])]
    .filter(id=>validWidgets.has(id));
  const hidden=Array.isArray(settings.hidden)?settings.hidden.filter(id=>validWidgets.has(id)):[];
  return {order:ordered,hidden,limit:Number.isInteger(settings.limit)&&settings.limit>=2&&settings.limit<=20?settings.limit:5};
}
export function updateDashboard(state,patch) {
  const previous=dashboardConfig(state);
  const next={...previous,...patch};
  if(!Array.isArray(next.order)||new Set(next.order).size!==next.order.length||next.order.some(id=>!validWidgets.has(id)))throw Error('模块顺序无效');
  if(!Array.isArray(next.hidden)||next.hidden.some(id=>!validWidgets.has(id)))throw Error('隐藏模块无效');
  if(!Number.isInteger(next.limit)||next.limit<2||next.limit>20)throw Error('展示数量必须介于 2 和 20');
  return {...state,settings:{...state.settings,dashboard:next}};
}
export function recordVisit(state,kind,id,when=new Date().toISOString()){
  if(!['entities','boardTasks','inspirations'].includes(kind)||!state[kind]?.some(x=>x.id===id))return state;
  const recent=[{kind,id,at:when},...(state.settings?.recent||[]).filter(r=>r.kind!==kind||r.id!==id)].slice(0,12);
  return {...state,settings:{...state.settings,recent}};
}
export function recentRecords(state){
  return (state.settings?.recent||[]).map(row=>({...row,record:state[row.kind]?.find(x=>x.id===row.id)})).filter(x=>x.record);
}

function relatedProject(state,card){
  const daily=state.entities.find(e=>e.id===card.dailyTaskId&&e.kind==='day');
  return daily?projectOf(state,daily):null;
}
export function globalBoardItems(state,{projectId='',status='',search=''}={}){
 const q=search.trim().toLowerCase();
 return (state.boardTasks||[]).map(card=>{
   const project=relatedProject(state,card);
   return {...card,projectId:project?.id||'',projectTitle:project?.title||'未关联项目',
     dailyTitle:boardTaskContext(state,card.dailyTaskId).daily?.title||''};
 }).filter(row=>(!projectId||row.projectId===projectId)&&(!status||row.stage===status)&&
   (!q||(row.title+' '+row.notes+' '+row.projectTitle+' '+row.dailyTitle).toLowerCase().includes(q)));
}
function taskById(state,id){return state.entities.find(e=>e.id===id)||state.boardTasks.find(e=>e.id===id);}
export function dependencies(state,id){
 const task=taskById(state,id);
 return (task?.dependsOn||[]).map(other=>({id:other,task:taskById(state,other)})).filter(x=>x.task);
}
export function setDependencies(state,id,ids){
 const task=taskById(state,id); if(!task)throw Error('任务不存在');
 const values=[...new Set(ids)];
 if(values.length>30||values.includes(id)||values.some(x=>!taskById(state,x)))throw Error('前置任务无效');
 const walk=(source,target,seen=new Set())=>{
   if(source===target)return true;
   if(seen.has(source))return false;
   seen.add(source);
   const found=taskById(state,source);
   return (found?.dependsOn||[]).some(next=>walk(next,target,seen));
 };
 if(values.some(x=>walk(x,id)))throw Error('任务依赖不能形成循环');
 const field=state.entities.some(x=>x.id===id)?'entities':'boardTasks';
 return {...state,[field]:state[field].map(item=>item.id===id?{...item,dependsOn:values}:item)};
}
export function blockedTasks(state){
 return [...state.entities,...(state.boardTasks||[])].filter(item=>item.status!=='done'&&item.stage!=='done'&&
   dependencies(state,item.id).some(({task})=>task.status!=='done'&&task.stage!=='done'));
}
export function bulkChange(state,ids,patch){
 if(!Array.isArray(ids)||!ids.length||ids.length>500||new Set(ids).size!==ids.length)throw Error('请选择有效的任务');
 if(!['priority','projectId','parentId','period'].includes(patch.field))throw Error('不支持批量修改此字段');
 const selected=new Set(ids),rows=state.entities.filter(e=>selected.has(e.id));
 if(rows.length!==selected.size||rows.some(e=>e.kind==='project'))throw Error('只允许调整规划任务');
 let next={...state,entities:state.entities.map(e=>{
   if(!selected.has(e.id))return e;
   const updated={...e,[patch.field]:patch.value};
   if(patch.field==='period'){
     updated.period=period(e.kind,patch.value);
     if(e.kind==='month'||e.kind==='week')updated.period=period(e.kind,patch.value);
   }
   return updated;
 })};
 for(const row of next.entities.filter(e=>selected.has(e.id)))validateEntity(next,row);
 return next;
}
export function saveView(state,view){
 if(typeof view.name!=='string'||!view.name.trim()||view.name.length>48||!['project','month','week','day','global-board'].includes(view.page))throw Error('视图名称或页面无效');
 const views=state.settings?.views||[];
 const row={id:view.id||uid(),name:view.name.trim(),page:view.page,
    filters:{project:view.filters?.project||'',status:view.filters?.status||'all',priority:view.filters?.priority||'all',query:String(view.filters?.query||'').slice(0,200)}};
 if(!views.some(v=>v.id===row.id)&&views.length>=30)throw Error('最多保存 30 个视图');
 return {...state,settings:{...state.settings,views:[...views.filter(v=>v.id!==row.id),row]}};
}
export function removeView(state,id){
 return {...state,settings:{...state.settings,views:(state.settings?.views||[]).filter(v=>v.id!==id)}};
}
export function inboxNotifications(state,now=new Date()){
 const today=dateKey(now), list=[];
 for(const e of state.entities){
   if(e.archived||e.status!=='active')continue;
   if(e.remindAt&&!Number.isNaN(Date.parse(e.remindAt))&&Date.parse(e.remindAt)<=now.getTime())
     list.push({id:'reminder:'+e.id+':'+e.remindAt,source:e.id,kind:'reminder',title:e.title,detail:'任务提醒',date:today});
   if(e.deadline&&e.deadline<=today)list.push({id:'deadline:'+e.id+':'+e.deadline,source:e.id,kind:'deadline',title:e.title,detail:e.deadline<today?'任务已逾期':'今天截止',date:e.deadline});
 }
 for(const card of state.boardTasks||[]){
   if(card.stage==='waiting'&&card.followUpDate&&card.followUpDate<=today)
     list.push({id:'followup:'+card.id+':'+card.followUpDate,source:card.id,kind:'followup',title:card.title,detail:'等待跟进',date:card.followUpDate});
 }
 for(const event of state.events||[]){
   if(event.done||event.date>today)continue;
   list.push({id:'event:'+event.id+':'+event.date,source:event.id,kind:'event',title:event.title,detail:'日程提醒',date:event.date});
 }
 return list.sort((a,b)=>a.date.localeCompare(b.date));
}
export function visibleNotifications(state,now=new Date()){
 const settings=state.settings||{}, read=new Set(settings.readNotifications||[]);
 return inboxNotifications(state,now).filter(row=>!read.has(row.id)&&(!settings.notificationSnoozes?.[row.id]||settings.notificationSnoozes[row.id]<=dateKey(now)));
}
export function setNotificationStatus(state,id,action,now=dateKey()){
 if(!inboxNotifications(state,new Date(now+'T23:59:00')).some(row=>row.id===id))throw Error('通知不存在');
 const settings={...state.settings};
 if(action==='read')settings.readNotifications=[...new Set([...(settings.readNotifications||[]),id])].slice(-2000);
 else if(action==='snooze')settings.notificationSnoozes={...settings.notificationSnoozes,[id]:dateKey(new Date(new Date(now+'T12:00:00').getTime()+86400000))};
 else throw Error('通知操作无效');
 return {...state,settings};
}
function csvRows(text){
 const rows=[];let row=[],cell='',quoted=false;
 for(let i=0;i<text.length;i++){
   const ch=text[i];if(ch==='"'){if(quoted&&text[i+1]==='"'){cell+='"';i++;}else quoted=!quoted;}
   else if(ch===','&&!quoted){row.push(cell);cell='';}
   else if((ch==='\n'||ch==='\r')&&!quoted){if(ch==='\r'&&text[i+1]==='\n')i++;row.push(cell);if(row.some(v=>v.trim()))rows.push(row);row=[];cell='';}
   else cell+=ch;
 }
 if(quoted)throw Error('CSV 引号没有结束');
 row.push(cell);if(row.some(v=>v.trim()))rows.push(row);
 return rows;
}
export function parseCsvImport(text,name='tasks.csv'){
 if(text.length>1024*1024)throw Error('CSV 文件过大');
 const rows=csvRows(text.replace(/^\uFEFF/,''));
 if(!rows.length)return[];
 const keys=rows.shift().map(v=>v.trim().toLowerCase());
 const col=(row,names)=>{const i=keys.findIndex(k=>names.includes(k));return i>=0?String(row[i]||'').trim():'';};
 if(!keys.some(k=>['title','标题','任务','name'].includes(k)))throw Error('CSV 需要标题列');
 return rows.slice(0,1000).map((r,i)=>{
  const title=col(r,['title','标题','任务','name']).slice(0,200);
  const date=col(r,['date','日期','due']);
  const notes=col(r,['notes','备注','description']).slice(0,3000);
  if(!title||date&&!validDate(date))return null;
  return {key:'csv:'+name+':'+(i+2),kind:'day',title,notes,date:date||dateKey(),source:name};
 }).filter(Boolean);
}
export function parseIcsImport(text,name='calendar.ics'){
 if(text.length>1024*1024)throw Error('日历文件过大');
 const rows=[];let event=null,number=0;
 const lines=text.replace(/\r\n[ \t]/g,'').split(/\r?\n/);
 for(const line of lines){
   if(line==='BEGIN:VEVENT'){event={};number++;}
   else if(line==='END:VEVENT'){if(event?.title&&validDate(event.date))rows.push({...event,key:'ics:'+name+':'+(event.uid||number),kind:'event',source:name});event=null;}
   else if(event){const at=line.indexOf(':');if(at<0)continue;const k=line.slice(0,at).toUpperCase(),v=line.slice(at+1);
     if(k==='SUMMARY')event.title=v.replace(/\\n/gi,' ').slice(0,200);
     if(k.startsWith('DTSTART')){const d=v.slice(0,8);event.date=d.slice(0,4)+'-'+d.slice(4,6)+'-'+d.slice(6,8); if(/T\d{4}/.test(v))event.time=v.slice(9,11)+':'+v.slice(11,13);}
     if(k==='DESCRIPTION')event.notes=v.replace(/\\n/gi,'\n').slice(0,3000);
     if(k==='UID')event.uid=v.slice(0,200);
   }
 }
 return rows.slice(0,1000);
}
export function importEntries(state,rows,keys){
 const chosen=new Set(keys),next=structuredClone(state),existing=new Set([...state.entities,...state.events].map(x=>x.importKey).filter(Boolean));
 let count=0;
 for(const row of rows){
   if(!chosen.has(row.key)||existing.has(row.key))continue;
   if(row.kind==='day')next.entities.push({id:uid(),kind:'day',title:row.title,notes:row.notes||'',period:row.date,originalPeriod:row.date,status:'active',parentId:'',priority:'一般',createdAt:dateKey(),archived:false,noteIds:[],history:[],milestones:[],rollovers:0,importKey:row.key});
   else next.events.push({id:uid(),title:row.title,date:row.date,time:row.time||'',notes:row.notes||'',minutes:15,done:false,importKey:row.key});
   existing.add(row.key);count++;
 }
 return {state:next,count};
}
export function applyAssistantOperations(state,operations){
 if(!Array.isArray(operations)||operations.length>20)throw Error('AI 修改数量无效');
 let next=structuredClone(state);
 for(const op of operations){
   const target=next.entities.find(e=>e.id===op.id);
   if(!target||target.kind==='project'&&op.action!=='notes')throw Error('AI 修改目标无效');
   if(op.action==='priority'&&['重要','一般','随手'].includes(op.value))target.priority=op.value;
   else if(op.action==='project'&&(op.value===''||next.entities.some(e=>e.kind==='project'&&e.id===op.value))){if(target.kind==='project')throw Error('项目不可关联自身');target.projectId=op.value;}
   else if(op.action==='notes'&&typeof op.value==='string'&&op.value.length<=3000)target.notes=op.value;
   else if(op.action==='pause'&&target.status==='active')suspend(next,target.id);
   else throw Error('AI 修改操作无效');
 }
 return next;
}
