export const key='focusos.v1';
export function dateKey(date=new Date()){return [date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');}
export const today=()=>dateKey();
export function initialState(){return {tasks:[
{id:'1',title:'洗衣服',type:'today',priority:'随手',color:'rose',done:true,date:today(),notes:''},
{id:'2',title:'运动 30min',type:'today',priority:'一般',color:'green',done:false,date:today(),notes:''},
{id:'3',title:'完成英语核心词汇 30min',type:'today',priority:'重要',color:'blue',done:false,date:today(),notes:'积累词汇量，稳步提升英语能力'},
{id:'4',title:'发布 1 篇笔记 / 视频',type:'today',priority:'一般',color:'purple',done:true,date:today(),notes:''},
{id:'5',title:'整理会议纪要',type:'today',priority:'随手',color:'yellow',done:false,date:today(),notes:''},
{id:'6',title:'回复客户邮件',type:'today',priority:'重要',color:'rose',done:false,date:today(),notes:''},
{id:'7',title:'完成季度 OKR 复盘',type:'短期',priority:'重要',color:'yellow',done:false,progress:75,date:today(),notes:'整理 Q3 关键目标\n对比实际 vs 预期\n写复盘报告'},
{id:'8',title:'整理项目文档',type:'短期',priority:'一般',color:'rose',done:false,progress:0,date:today(),notes:'API 文档\n架构图更新'},
{id:'9',title:'学习 React 新特性',type:'中期',priority:'一般',color:'yellow',done:false,progress:20,date:today(),notes:'React Compiler\nServer Components\nSuspense 用法'},
{id:'10',title:'规划下周工作',type:'中期',priority:'重要',color:'green',done:false,progress:35,date:today(),notes:'梳理重点事项\n安排工作时间'},
{id:'11',title:'设计团队协作流程',type:'长期',priority:'一般',color:'purple',done:false,progress:10,date:today(),notes:'梳理协作流程\n建立工具库\n完善项目计划'}],ideas:[{id:'i1',title:'新功能想法',notes:'做一个可以随时记录想法的地方',color:'rose'},{id:'i2',title:'工作笔记',notes:'行动带来改变，保持一点点进步。',color:'green'},{id:'i3',title:'周末计划',notes:'去公园散步，给自己一点留白。',color:'blue'}],habits:{},journal:''};}
export function setProgress(task,value){const progress=Math.max(0,Math.min(100,Number(value)||0));return {...task,...(progress===100&&!task.done?{previousProgress:task.progress||0}:{}),progress,done:progress===100};}
export function stats(tasks){const done=tasks.filter(t=>t.done).length;return {done,total:tasks.length,percent:tasks.length?Math.round(done/tasks.length*100):0};}
export function calendarDays(year,month){const offset=(new Date(year,month,1).getDay()+6)%7;return Array.from({length:42},(_,i)=>new Date(year,month,i-offset+1));}
export function isValidDate(value){
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
  const date=new Date(value+'T12:00:00');return !Number.isNaN(date.getTime())&&dateKey(date)===value;
}
export function validateTask(input){
  const title=String(input.title||'').trim();if(!title)throw new Error('请填写标题');
  if(input.type&& !['today','短期','中期','长期','idea'].includes(input.type))throw new Error('请选择有效分类');
  if(input.type&&input.type!=='idea'&&!isValidDate(input.date))throw new Error('请选择有效日期');
  return {...input,title};
}
export function toggleCompletion(task,done){
  if(task.type==='today')return {...task,done};
  return done?{...task,done:true,previousProgress:task.progress||0,progress:100}:{...task,done:false,progress:Math.min(99,task.previousProgress||0)};
}

export function daysUntil(date,from=today()) {
  const parse = value => {const [y,m,d]=value.split('-').map(Number);return Date.UTC(y,m-1,d);};
  return Math.round((parse(date)-parse(from))/86400000);
}
export function deadlineLabel(task,from=today()) {
  if(task.done)return '已完成';
  const days=daysUntil(task.date,from);
  return days<0?`逾期 ${-days} 天`:days===0?'今天截止':`还剩 ${days} 天`;
}
export function upcomingTask(tasks,from=today()) {
  return tasks.filter(t=>!t.done&&t.type!=='today'&&t.date).sort((a,b)=>a.date.localeCompare(b.date))[0]||null;
}
export function dailyStats(tasks,date=today()){return stats(tasks.filter(t=>t.type==='today'&&t.date===date));}
export function normalizeState(value) {
  if(!value||!Array.isArray(value.tasks)||!Array.isArray(value.ideas))throw new Error('请选择有效的 FocusOS 备份文件');
  exerciseState(value);
  const colors=['rose','green','blue','yellow','purple'];
  const ids=new Set();
  const normalize=(item,idea=false)=>{
    if(!item||typeof item.title!=='string'||!item.title.trim()||typeof item.id!=='string'||!/^[a-zA-Z0-9-]+$/.test(item.id)||ids.has(item.id))throw new Error('备份内容格式无效');
    ids.add(item.id);
    if(!idea&&!['today','短期','中期','长期'].includes(item.type))throw new Error('任务分类无效');
    if(!idea&&!isValidDate(item.date))throw new Error('任务日期无效');
    const progress=Math.max(0,Math.min(100,Number(item.progress)||0));
    return {...item,title:item.title.trim(),notes:String(item.notes||''),color:colors.includes(item.color)?item.color:'rose',priority:['重要','一般','随手'].includes(item.priority)?item.priority:'一般',done:!!item.done,progress:item.done?100:Math.min(progress,99)};
  };
  return {...value,tasks:value.tasks.map(i=>normalize(i)),ideas:value.ideas.map(i=>normalize(i,true)),habits:value.habits&&typeof value.habits==='object'?value.habits:{},journal:typeof value.journal==='string'?value.journal:'',journals:value.journals&&typeof value.journals==='object'?value.journals:{},expenses:normalizeExpenses(value.expenses)};
}
export function upsertItem(items,item){const index=items.findIndex(t=>t.id===item.id);if(index<0)return [...items,item];return items.map((t,i)=>i===index?item:t);}

function normalizeExpenses(expenses){
  if(expenses===undefined)return [];
  if(!Array.isArray(expenses))throw new Error('支出记录格式无效');
  const ids=new Set();
  return expenses.map(e=>{
    if(!e||typeof e.id!=='string'||!/^[a-zA-Z0-9-]+$/.test(e.id)||ids.has(e.id)||typeof e.title!=='string'||!e.title.trim()||!Number.isFinite(Number(e.amount))||Number(e.amount)<=0||!isValidDate(e.date||today()))throw new Error('支出记录格式无效');
    ids.add(e.id);return {...e,title:e.title.trim(),amount:Number(e.amount),date:e.date||today()};
  });
}

export function filterTasks(tasks,{query='',status='all',priority='all'}={}){
  const text=query.trim().toLocaleLowerCase();
  return tasks.filter(t=>(!text||(t.title+' '+t.notes).toLocaleLowerCase().includes(text))&&(status==='all'||(status==='done'?t.done:!t.done))&&(priority==='all'||t.priority===priority));
}
export function validateExercise(input){
  const title=String(input.title||'').trim(),minutes=Number(input.minutes);
  if(!title||!Number.isInteger(minutes)||minutes<1||minutes>1440)throw new Error('请填写运动名称和 1 至 1440 的整数分钟数');
  return {title,minutes};
}
export function exerciseState(state){
  const goal=state.exerciseGoal?validateExercise(state.exerciseGoal):{title:'日常运动',minutes:30};
  const records=state.exerciseRecords&&typeof state.exerciseRecords==='object'&&!Array.isArray(state.exerciseRecords)?state.exerciseRecords:{};
  for(const [date,r] of Object.entries(records)){if(!isValidDate(date)||!r||!Number.isInteger(r.minutes)||r.minutes<1||r.minutes>1440||!Number.isInteger(r.target)||r.target<1||r.target>1440)throw new Error('运动记录格式无效');}
  return {goal,records};
}
export function expenseSummary(expenses,month='all'){
  const items=expenses.filter(e=>month==='all'||e.date.startsWith(month));
  const cents=items.reduce((sum,e)=>sum+Math.round(Number(e.amount)*100),0);
  return {items,total:cents/100};
}

export function dueReminders(tasks,now=new Date()){
  return tasks.filter(t=>!t.done&&t.remindAt&&Number.isFinite(new Date(t.remindAt).getTime())&&new Date(t.remindAt)<=now);
}
