import { boardTaskContext, dateKey, period, projectOf, uid, suspend, validateEntity } from './domain.js';
import { dueReimbursementReminders, reconcileReimbursementLinks } from './reimbursements.js';

export const dashboardWidgets = [
  ['today','今日任务'],['followups','待跟进'],['projects','项目进度'],
  ['week','本周计划'],['events','近期日程'],['inbox','收集箱'],['inspirations','最近灵感'],
  ['notifications','通知中心'],['recent','继续上次工作'],['reimbursements','待报销']
];
export const defaultDashboard = dashboardWidgets.map(([id])=>id);
const validWidgets = new Set(defaultDashboard);
export function dashboardConfig(state) {
  const settings=state.settings?.dashboard || {};
  const ordered=[...new Set([...(Array.isArray(settings.order)?settings.order:[]),...defaultDashboard])]
    .filter(id=>validWidgets.has(id));
  const hidden=Array.isArray(settings.hidden)?[...new Set(settings.hidden.filter(id=>validWidgets.has(id)))]:[];
  const pinned=Array.isArray(settings.pinned)?[...new Set(settings.pinned.filter(id=>validWidgets.has(id)&&!hidden.includes(id)))]:[];
  const widths=Object.fromEntries(Object.entries(settings.widths || {}).flatMap(([id,value])=>{
    if(!validWidgets.has(id))return [];
    const cols=value==='wide'?12:value;
    return Number.isInteger(cols)&&cols>=3&&cols<=12?[[id,cols]]:[];
  }));
  const heights=Object.fromEntries(Object.entries(settings.heights || {}).filter(([id,value])=>
    validWidgets.has(id)&&Number.isInteger(value)&&value>=140&&value<=900));
  return {order:ordered,hidden,pinned,widths,heights,showEmpty:settings.showEmpty===true,limit:Number.isInteger(settings.limit)&&settings.limit>=2&&settings.limit<=20?settings.limit:5};
}
export function updateDashboard(state,patch) {
  const previous=dashboardConfig(state);
  const next={...previous,...patch};
  if(!Array.isArray(next.order)||new Set(next.order).size!==next.order.length||next.order.some(id=>!validWidgets.has(id)))throw Error('模块顺序无效');
  if(!Array.isArray(next.hidden)||new Set(next.hidden).size!==next.hidden.length||next.hidden.some(id=>!validWidgets.has(id)))throw Error('隐藏模块无效');
  if(!Array.isArray(next.pinned)||new Set(next.pinned).size!==next.pinned.length||next.pinned.some(id=>!validWidgets.has(id)||next.hidden.includes(id)))throw Error('固定显示模块无效');
  if(!next.widths || typeof next.widths!=='object' || Array.isArray(next.widths) ||
     Object.entries(next.widths).some(([id,width])=>!validWidgets.has(id)||!(width==='wide'||Number.isInteger(width)&&width>=3&&width<=12)))
    throw Error('模块宽度无效');
  if(!next.heights || typeof next.heights!=='object' || Array.isArray(next.heights) ||
     Object.entries(next.heights).some(([id,height])=>!validWidgets.has(id)||!Number.isInteger(height)||height<140||height>900))
    throw Error('模块高度无效');
  if(typeof next.showEmpty!=='boolean')throw Error('空模块显示设置无效');
  if(!Number.isInteger(next.limit)||next.limit<2||next.limit>20)throw Error('展示数量必须介于 2 和 20');
  return {...state,settings:{...state.settings,dashboard:next}};
}
export function reorderDashboard(state,source,target,after=false){
  const config=dashboardConfig(state);
  const order=[...config.order];
  if(!order.includes(source)||!order.includes(target))throw Error('工作台模块不存在');
  if(source===target)return state;
  order.splice(order.indexOf(source),1);
  const targetIndex=order.indexOf(target);
  order.splice(targetIndex+(after?1:0),0,source);
  return updateDashboard(state,{order});
}
export function recordVisit(state,kind,id,when=new Date().toISOString()){
  if(!['entities','boardTasks','inspirations'].includes(kind)||!state[kind]?.some(x=>x.id===id))return state;
  const recent=[{kind,id,at:when},...(state.settings?.recent||[]).filter(r=>r.kind!==kind||r.id!==id)].slice(0,12);
  return {...state,settings:{...state.settings,recent}};
}
export function recentRecords(state){
  return (state.settings?.recent||[])
    .filter(row=>row.kind==='entities'||row.kind==='boardTasks')
    .map(row=>({...row,record:state[row.kind]?.find(x=>x.id===row.id)}))
    .filter(({kind,record})=>record&&(kind==='entities'
      ? ['month','week','day'].includes(record.kind)&&!record.archived&&record.status==='active'
      : !record.archived&&record.stage!=='done'));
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
 if(['projectId','parentId'].includes(patch.field)){
   next={...next,entities:next.entities.map(row=>{
     if(!selected.has(row.id)||!row.projectStepId)return row;
     const project=projectOf(next,row);
     return project?.steps?.some(step=>step.id===row.projectStepId)?row:
       {...row,projectStepId:''};
   })};
 }
 next=reconcileReimbursementLinks(next);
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
 for(const reminder of dueReimbursementReminders(state,now)){
   list.push({id:reminder.id,source:reminder.source,kind:'reimbursement',
     title:reminder.title,detail:'报销提醒',date:reminder.time.slice(0,10)});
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
