import { categoryOf } from './domain.js';
const header = '<!-- FocusOS automated task export; sha256:';
const files = [['project','项目任务.md','项目'],['month','月度任务.md','月度目标'],
  ['week','每周任务.md','每周计划'],['day','每日任务.md','每日任务'],['board','看板任务.md','看板任务']];
const md = value=>String(value??'').replace(/[\r\n]+/g,' ').replace(/\\/g,'\\\\')
  .replace(/([[\]*_`])/g,'\\$1').trim();
const note = value=>String(value??'').split(/\r?\n/).map(line=>'  > '+line).join('\n');
function metadata(row, kind, state) {
  const attrs=[];
  if(row.period)attrs.push('周期: '+row.period);
  if(row.deadline)attrs.push('截止: '+row.deadline);
  if(row.reminders?.length)attrs.push('提醒: '+row.reminders.join(', '));
  else if(row.remindAt)attrs.push('提醒: '+row.remindAt);
  if(row.priority)attrs.push('优先级: '+row.priority);
  attrs.push('分类: '+categoryOf(state,row));
  if(row.parentId)attrs.push('上级: '+(state.entities.find(e=>e.id===row.parentId)?.title||row.parentId));
  if(row.projectId)attrs.push('项目: '+(state.entities.find(e=>e.id===row.projectId)?.title||row.projectId));
  if(kind==='board'&&row.dailyTaskId)attrs.push('关联每日任务: '+(state.entities.find(e=>e.id===row.dailyTaskId)?.title||row.dailyTaskId));
  return attrs.length?' · '+attrs.map(md).join(' · '):'';
}
function childSteps(steps,parentId,depth,visited=new Set()) {
  return steps.filter(s=>(s.parentId||'')===parentId).flatMap(step=>{
    if(visited.has(step.id))return[];
    visited.add(step.id);
    const state=step.done?'x':' ';
    const suffix=[step.deadline?'截止: '+step.deadline:'',step.reminders?.length?'提醒: '+step.reminders.join(', '):'']
      .filter(Boolean).map(md).join(' · ');
    return ['  '.repeat(depth)+ '- ['+state+'] '+md(step.title)+(suffix?' · '+suffix:'')+
      ' <!-- focusos-step:'+step.id+' -->',
      ...childSteps(steps,step.id,depth+1,visited)];
  });
}
function entityLines(state,kind) {
  return state.entities.filter(e=>e.kind===kind).sort((a,b)=>
    (a.period||'').localeCompare(b.period||'')||a.title.localeCompare(b.title,'zh-CN'))
    .flatMap(row=>{
      const checkbox=row.status==='done'?'x':' ';
      return ['- ['+checkbox+'] '+md(row.title)+metadata(row,kind,state)+
        (row.archived?' · 已归档':'')+' <!-- focusos-id:'+row.id+' -->',
        ...(row.notes?[note(row.notes)]:[]),
        ...childSteps(row.steps||[],'',1)];
    });
}
function boardLines(state) {
  return (state.boardTasks||[]).slice().sort((a,b)=>a.period.localeCompare(b.period))
    .map(row=>'- ['+(row.stage==='done'?'x':' ')+'] '+md(row.title)+metadata(row,'board',state)+
      ' · 状态: '+md(row.stage)+' <!-- focusos-board:'+row.id+' -->');
}
export function obsidianTaskDocuments(state) {
  const output=new Map();
  for(const [kind,name,label] of files) {
    const list=kind==='board'?boardLines(state):entityLines(state,kind);
    output.set(name,'# FocusOS '+label+'\n\n'+
      '此文件由 FocusOS 自动生成。请在 FocusOS 中编辑任务，避免直接修改本文件。\n\n'+
      (list.length?list.join('\n\n'):'暂无记录。')+'\n');
  }
  return output;
}
export function obsidianSyncSettings(raw={}) {
  const enabled=raw.enabled!==false;
  const interval=Number(raw.intervalMinutes??15);
  const intervalMinutes=Number.isInteger(interval)&&interval>=1&&interval<=1440?interval:15;
  const relativePath=String(raw.relativePath??'FocusOS/Tasks').trim();
  if(relativePath.length>160||!relativePath||relativePath.split('/').some(piece=>
    !piece||piece==='.'||piece==='..'||piece.length>60||/[\\\u0000-\u001f<>:"|?*]/.test(piece)))
    throw Error('同步子目录无效，请填写 Vault 内的相对目录，例如 FocusOS/Tasks。');
  return {enabled,intervalMinutes,relativePath,
    lastAt:typeof raw.lastAt==='string'?raw.lastAt:'',
    vaultName:typeof raw.vaultName==='string'?raw.vaultName:''};
}
async function sha256(content) {
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(content));
  return [...new Uint8Array(digest)].map(n=>n.toString(16).padStart(2,'0')).join('');
}
export async function writeObsidianTasks(vault,settings,state) {
  if(!vault||vault.kind!=='directory')throw Error('请先选择 Obsidian Vault 目录。');
  const config=obsidianSyncSettings(settings);
  const documents=obsidianTaskDocuments(state);
  let directory=vault;
  for(const part of config.relativePath.split('/'))
    directory=await directory.getDirectoryHandle(part,{create:true});
  const changes=[];
  // Validate all existing files before updating any content.
  for(const [name,body] of documents) {
    let handle=null,previous='';
    try {
      handle=await directory.getFileHandle(name);
      previous=await (await handle.getFile()).text();
      const match=/^<!-- FocusOS automated task export; sha256:([a-f0-9]{64}) -->\n/.exec(previous);
      if(!match||await sha256(previous.slice(match[0].length))!==match[1])
        throw Error('发现手动修改或无法识别的文件：'+name+'。请先备份该文件或更换同步目录。');
    } catch(error) {
      if(error.name!=='NotFoundError')throw error;
    }
    const content=header+await sha256(body)+' -->\n'+body;
    if(previous!==content)changes.push({name,content,handle});
  }
  for(const file of changes) {
    const handle=file.handle||await directory.getFileHandle(file.name,{create:true});
    const writable=await handle.createWritable();
    try {await writable.write(file.content);await writable.close();}
    catch(error){try{await writable.abort();}catch{}throw error;}
  }
  return {path:config.relativePath,files:documents.size,changed:changes.length};
}
