export const key='focusos.v1';
export const today=()=>new Date().toLocaleDateString('en-CA');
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
{id:'10',title:'读完《认知觉醒》',type:'中期',priority:'重要',color:'green',done:false,progress:35,date:today(),notes:'每天阅读 20 页\n记录读书笔记'},
{id:'11',title:'设计团队协作流程',type:'长期',priority:'一般',color:'purple',done:false,progress:10,date:today(),notes:'梳理协作流程\n建立工具库\n完善项目计划'}],ideas:[{id:'i1',title:'新功能想法',notes:'做一个可以随时记录想法的地方',color:'rose'},{id:'i2',title:'读书笔记',notes:'行动带来改变，保持一点点进步。',color:'green'},{id:'i3',title:'周末计划',notes:'去公园散步，给自己一点留白。',color:'blue'}],habits:{},journal:''};}
export function setProgress(task,value){const progress=Math.max(0,Math.min(100,Number(value)||0));return {...task,progress,done:progress===100};}
export function stats(tasks){const done=tasks.filter(t=>t.done).length;return {done,total:tasks.length,percent:tasks.length?Math.round(done/tasks.length*100):0};}
export function calendarDays(year,month){const offset=(new Date(year,month,1).getDay()+6)%7;return Array.from({length:42},(_,i)=>new Date(year,month,i-offset+1));}
export function validateTask(input){const title=String(input.title||'').trim();if(!title)throw new Error('请填写标题');return {...input,title};}
