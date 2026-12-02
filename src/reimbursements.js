// Reimbursement records are intentionally independent from financial accounts.
export const reimbursementStatuses = [
  ['pending','待报销'],['submitted','已提交'],['reimbursed','已报销']
];
export function nextReimbursementStatus(status) {
  if(status==='pending')return 'submitted';
  if(status==='submitted')return 'reimbursed';
  if(status==='reimbursed')return null;
  throw Error('报销状态无效。');
}
export const reimbursementCurrencies = ['CNY','JPY','USD','EUR','HKD','GBP','KRW'];
const validId = id => typeof id==='string' && /^[a-zA-Z0-9-]+$/.test(id);
const isDate = text => typeof text==='string' && /^\d{4}-\d{2}-\d{2}$/.test(text) &&
  !Number.isNaN(Date.parse(text+'T12:00:00Z')) &&
  new Date(text+'T12:00:00Z').toISOString().slice(0,10)===text;
const datetime = text => typeof text==='string' &&
  /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d$/.test(text) &&
  isDate(text.slice(0,10));
const dateToday = () => {
  const d=new Date();
  return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
};
function relatedProject(state,task) {
  let current=task,visited=new Set();
  while(current && !visited.has(current.id)) {
    visited.add(current.id);
    if(current.kind==='project')return current;
    if(current.projectId)return state.entities.find(e=>e.id===current.projectId&&e.kind==='project')||null;
    current=state.entities.find(e=>e.id===current.parentId);
  }
  return null;
}
export function reimbursementProjectId(state,record) {
  if(record.projectId)return record.projectId;
  const task=state.entities.find(e=>e.id===record.entityId)||
    state.entities.find(e=>e.id===state.boardTasks.find(b=>b.id===record.boardTaskId)?.dailyTaskId);
  if(record.boardTaskId) {
    const board=state.boardTasks.find(e=>e.id===record.boardTaskId);
    if(board?.projectId)return board.projectId;
  }
  return relatedProject(state,task)?.id||'';
}
export function validateReimbursement(state,input) {
  if(!input || !validId(input.id))throw Error('报销记录标识无效。');
  const row={
    amount:null,currency:'CNY',expenseDate:'',deadline:'',reminders:[],
    status:'pending',submittedAt:'',reimbursedAt:'',
    projectId:'',projectStepId:'',entityId:'',boardTaskId:'',
    folderName:'',folderPath:'',materialsPrepared:false,notes:'',history:[],
    ...input
  };
  if(typeof row.title!=='string'||!row.title.trim()||row.title.trim().length>200)
    throw Error('请填写有效的报销事项名称。');
  row.title=row.title.trim();
  if(row.amount!==null&&(typeof row.amount!=='number'||!Number.isFinite(row.amount)||
    row.amount<0||row.amount>1e12||Math.abs(row.amount*100-Math.round(row.amount*100))>0.0001))
    throw Error('报销金额应为有效的非负数，最多保留两位小数。');
  if(!reimbursementCurrencies.includes(row.currency))throw Error('请选择有效的币种。');
  if(!reimbursementStatuses.some(([status])=>status===row.status))throw Error('报销状态无效。');
  for(const key of ['expenseDate','deadline','submittedAt','reimbursedAt']) {
    if(row[key]&&!isDate(row[key]))throw Error('报销日期无效。');
  }
  if(row.status==='pending'&&(row.submittedAt||row.reimbursedAt)||
     row.status==='submitted'&&row.reimbursedAt||
     row.status==='reimbursed'&&!row.reimbursedAt)
    throw Error('报销状态与日期不一致。');
  if(!Array.isArray(row.reminders)||row.reminders.length>20||
    new Set(row.reminders).size!==row.reminders.length||row.reminders.some(x=>!datetime(x)))
    throw Error('提醒日期无效，最多支持二十次提醒。');
  for(const key of ['projectId','projectStepId','entityId','boardTaskId']) {
    if(typeof row[key]!=='string'||row[key]&&!validId(row[key]))throw Error('报销关联标识无效。');
  }
  if(row.entityId&&row.boardTaskId)throw Error('同一报销事项只能直接关联一条任务。');
  const project=row.projectId?state.entities.find(e=>e.id===row.projectId&&e.kind==='project'):null;
  if(row.projectId&&!project)throw Error('关联项目不存在。');
  const task=row.entityId?state.entities.find(e=>e.id===row.entityId):null;
  const board=row.boardTaskId?state.boardTasks.find(e=>e.id===row.boardTaskId):null;
  if(row.entityId&&(!task||task.kind==='project')||row.boardTaskId&&!board)throw Error('关联任务不存在。');
  const taskProject=task?relatedProject(state,task):
    board?(state.entities.find(e=>e.id===board.projectId&&e.kind==='project')||
      relatedProject(state,state.entities.find(e=>e.id===board.dailyTaskId))):null;
  if(project&&taskProject&&project.id!==taskProject.id)throw Error('关联任务与项目不一致。');
  if(!row.projectId&&taskProject)row.projectId=taskProject.id;
  const chosenProject=project||taskProject;
  if(row.projectStepId&&(!chosenProject||!chosenProject.steps?.some(x=>x.id===row.projectStepId)))
    throw Error('所属项目子分类无效。');
  if(typeof row.folderName!=='string'||row.folderName.length>200||
    typeof row.folderPath!=='string'||row.folderPath.length>2048||
    typeof row.notes!=='string'||row.notes.length>5000||
    typeof row.materialsPrepared!=='boolean')throw Error('报销材料或备注无效。');
  if(!Array.isArray(row.history)||row.history.length>500||
    row.history.some(entry=>!entry||!reimbursementStatuses.some(([s])=>s===entry.status)||
      !isDate(entry.date)||typeof entry.at!=='string'||Number.isNaN(Date.parse(entry.at))))
    throw Error('报销历史无效。');
  if(row.createdAt!=null&&(typeof row.createdAt!=='string'||Number.isNaN(Date.parse(row.createdAt)))||
    row.updatedAt!=null&&(typeof row.updatedAt!=='string'||Number.isNaN(Date.parse(row.updatedAt))))
    throw Error('报销记录时间无效。');
  return row;
}
export function saveReimbursement(state,input,today=dateToday(),now=new Date().toISOString()) {
  if(!isDate(today)||Number.isNaN(Date.parse(now)))throw Error('报销日期无效。');
  const old=(state.reimbursements||[]).find(row=>row.id===input.id);
  const status=input.status||old?.status||'pending';
  const changed=!old||old.status!==status;
  const amount=input.amount===undefined?old?.amount??null:input.amount===''||input.amount===null?null:Number(input.amount);
  if(input.amount!==''&&input.amount!=null&&!Number.isFinite(amount))throw Error('报销金额无效。');
  const row=validateReimbursement(state,{
    ...old,...input,
    id:input.id||crypto.randomUUID(),
    amount,
    status,
    reminders:input.reminders??old?.reminders??[],
    materialsPrepared:input.materialsPrepared??old?.materialsPrepared??false,
    submittedAt:status==='pending'?'':status==='submitted'&&changed?today:old?.submittedAt||today,
    reimbursedAt:status==='reimbursed'?(changed?today:old?.reimbursedAt||today):'',
    history:changed?[...(old?.history||[]),{status,date:today,at:now}]:old.history,
    createdAt:old?.createdAt||now,
    updatedAt:now
  });
  const reimbursements=(state.reimbursements||[]);
  return {...state,reimbursements:old?reimbursements.map(item=>item.id===old.id?row:item):[...reimbursements,row]};
}
export function batchReimbursementStatus(state,ids,status,today=dateToday(),now=new Date().toISOString()) {
  if(!reimbursementStatuses.some(([s])=>s===status)||!Array.isArray(ids)||!ids.length||
    ids.length>500||new Set(ids).size!==ids.length)throw Error('批量修改的报销状态或记录无效。');
  let next=state;
  for(const id of ids) {
    const original=(next.reimbursements||[]).find(row=>row.id===id);
    if(!original)throw Error('报销记录不存在。');
    if(original.status!==status)next=saveReimbursement(next,{id,status,amount:original.amount},today,now);
  }
  return next;
}
export function relatedReimbursements(state,{projectId='',entityId='',boardTaskId=''}={}) {
  return (state.reimbursements||[]).filter(row=>
    projectId?reimbursementProjectId(state,row)===projectId:
    entityId?row.entityId===entityId:
    boardTaskId?row.boardTaskId===boardTaskId:false);
}
export function reconcileReimbursementLinks(state) {
  if(!state.reimbursements?.length)return state;
  return {...state,reimbursements:state.reimbursements.map(row=>{
    const entity=row.entityId?state.entities.find(x=>x.id===row.entityId):null;
    const board=row.boardTaskId?state.boardTasks.find(x=>x.id===row.boardTaskId):null;
    const taskProject=entity?relatedProject(state,entity):board?
      state.entities.find(x=>x.id===board.projectId&&x.kind==='project')||
      relatedProject(state,state.entities.find(x=>x.id===board.dailyTaskId)):null;
    const next={...row};
    if(row.entityId&&!entity)next.entityId='';
    if(row.boardTaskId&&!board)next.boardTaskId='';
    if(row.projectId&&taskProject&&row.projectId!==taskProject.id) {
      next.entityId='';next.boardTaskId='';
    }
    const project=state.entities.find(x=>x.id===next.projectId&&x.kind==='project');
    if(next.projectStepId&&(!project||!project.steps?.some(x=>x.id===next.projectStepId)))
      next.projectStepId='';
    return next;
  })};
}
export function reimbursementSummary(state) {
  return Object.fromEntries(reimbursementStatuses.map(([id])=>
    [id,(state.reimbursements||[]).filter(row=>row.status===id).length]));
}
export function dueReimbursementReminders(state,now=new Date()) {
  const today=dateTodayFrom(now),current=today+'T'+String(now.getHours()).padStart(2,'0')+':'+String(now.getMinutes()).padStart(2,'0');
  return (state.reimbursements||[]).filter(row=>row.status!=='reimbursed').flatMap(row=>[
    ...(row.deadline&&row.deadline<=today?[{id:'reimbursement-deadline:'+row.id+':'+today,title:row.title,source:row.id,time:today+'T09:00',kind:'reimbursement'}]:[]),
    ...row.reminders.filter(at=>at<=current).map(at=>({id:'reimbursement-reminder:'+row.id+':'+at,title:row.title,source:row.id,time:at,kind:'reimbursement'}))
  ]);
}
function dateTodayFrom(d) {
  return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
}
