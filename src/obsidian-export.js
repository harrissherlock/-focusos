import { categoryOf, projectOf, taskStepPath } from './domain.js';
const header = '<!-- FocusOS automated task export; sha256:';
const legacyFiles = new Set(['月度任务.md','每周任务.md','每日任务.md']);
const monthFile = name => /^\d{4}-(?:0[1-9]|1[0-2])\.md$/.test(name);
const managedFile = name => legacyFiles.has(name) || monthFile(name) || name==='未安排月份.md';
const description = '此文件由 FocusOS 自动生成。请在 FocusOS 中编辑任务，避免直接修改本文件。';
const weekNames=['周日','周一','周二','周三','周四','周五','周六'];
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
  if(row.projectStepId){
    const projectId=row.projectId||
      (kind==='board'?projectOf(state,state.entities.find(e=>e.id===row.dailyTaskId))?.id:
        projectOf(state,row)?.id);
    if(projectId)attrs.push('项目子分类: '+taskStepPath(state,projectId,row.projectStepId).join(' / '));
  }
  if(kind==='board'&&row.dailyTaskId)attrs.push('关联每日任务: '+(state.entities.find(e=>e.id===row.dailyTaskId)?.title||row.dailyTaskId));
  return attrs.length?' · '+attrs.map(md).join(' · '):'';
}
function progressLines(row,depth=1) {
  const indent='  '.repeat(depth);
  return (row.progressEntries||[]).slice().sort((a,b)=>a.date.localeCompare(b.date)).flatMap(entry=>[
    indent+'- 进展 '+md(entry.date)+(entry.percent==null?'':' · 整体进度 '+entry.percent+'%')+
      (entry.text?' · '+md(entry.text):'')+
      (entry.nextSteps?' · 下一步 '+md(entry.nextSteps):'')
  ]);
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
      ...(step.notes?[...step.notes.split(/\r?\n/).map(line=>'  '.repeat(depth+1)+'> '+md(line))]:[]),
      ...progressLines(step,depth+1),
      ...childSteps(steps,step.id,depth+1,visited)];
  });
}
function entityLines(state,kind,subset=state.entities,compact=false) {
  return subset.filter(e=>e.kind===kind).sort((a,b)=>
    (a.period||'').localeCompare(b.period||'')||a.title.localeCompare(b.title,'zh-CN'))
    .flatMap(row=>{
      const checkbox=row.status==='done'?'x':' ';
      const details=metadata(row,kind,state)+(row.archived?' · 已归档':'');
      return ['- ['+checkbox+'] '+md(row.title)+
        (compact?'':' '+details+' <!-- focusos-id:'+row.id+' -->'),
        ...(compact?['  <!-- focusos-id:'+row.id+' -->']:[]),
        ...(compact&&details.trim()?['  <!-- focusos-info:'+details.replaceAll('--','—')+' -->']:[]),
        ...(row.notes?[note(row.notes)]:[]),
        ...progressLines(row),
        ...childSteps(row.steps||[],'',1)];
    });
}
function datedDailyLines(state,rows) {
  const dates=new Map(),undated=[];
  for(const row of rows) {
    const date=(row.originalPeriod||row.period||'');
    if(/^\d{4}-\d{2}-\d{2}$/.test(date)&&!Number.isNaN(Date.parse(date+'T12:00:00Z'))){
      if(!dates.has(date))dates.set(date,[]);
      dates.get(date).push(row);
    }else undated.push(row);
  }
  const groups=[...dates.keys()].sort().map(date=>{
    const day=new Date(date+'T12:00:00Z').getUTCDay();
    return '### • '+weekNames[day]+'（'+Number(date.slice(8))+'/'+Number(date.slice(5,7))+'）\n\n'+
      entityLines(state,'day',dates.get(date),true).join('\n');
  });
  if(undated.length)groups.push('### 未安排日期\n\n'+entityLines(state,'day',undated,true).join('\n'));
  return groups.join('\n\n---\n\n');
}
function boardLines(state) {
  return (state.boardTasks||[]).slice().sort((a,b)=>a.period.localeCompare(b.period))
    .flatMap(row=>['- ['+(row.stage==='done'?'x':' ')+'] '+md(row.title)+metadata(row,'board',state)+
      ' · 状态: '+md(row.stage)+' <!-- focusos-board:'+row.id+' -->',...progressLines(row)]);
}
export function obsidianTaskDocuments(state) {
  const output=new Map();
  const section=(title,lines)=>'## '+title+'\n\n'+(lines.length?lines.join('\n\n'):'暂无记录。');
  const document=(title,body)=>'# FocusOS '+title+'\n\n'+description+'\n\n'+body+'\n';
  output.set('项目任务.md',document('项目任务',entityLines(state,'project').join('\n\n')||'暂无记录。'));
  output.set('看板任务.md',document('看板任务',boardLines(state).join('\n\n')||'暂无记录。'));
  const months=new Map();
  for(const kind of ['month','week','day']) {
    for(const row of state.entities.filter(e=>e.kind===kind)) {
      const period=(kind==='day'?row.originalPeriod||row.period:row.period||row.originalPeriod)||'';
      const key=/^\d{4}-(?:0[1-9]|1[0-2])(?:-\d{2})?$/.test(period)?period.slice(0,7):'未安排月份';
      if(!months.has(key))months.set(key,{month:[],week:[],day:[]});
      months.get(key)[kind].push(row);
    }
  }
  for(const key of [...months.keys()].sort()) {
    const items=months.get(key);
    const sections=[];
    if(items.month.length)sections.push(section('月度目标',entityLines(state,'month',items.month,true)));
    if(items.week.length)sections.push(section('每周计划',entityLines(state,'week',items.week,true)));
    if(items.day.length)sections.push('## 每日任务\n\n'+datedDailyLines(state,items.day));
    output.set(key+'.md','# '+key+'\n\n'+sections.join('\n\n')+'\n');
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
export async function writeObsidianTasks(vault,settings,state,{backupConflicts=false}={}) {
  if(!vault||vault.kind!=='directory')throw Error('请先选择 Obsidian Vault 目录。');
  const config=obsidianSyncSettings(settings);
  const documents=obsidianTaskDocuments(state);
  let directory=vault;
  for(const part of config.relativePath.split('/'))
    directory=await directory.getDirectoryHandle(part,{create:true});
  const changes=[],obsolete=[],conflicts=[];
  async function verified(name,previous) {
    const match=/^<!-- FocusOS automated task export; sha256:([a-f0-9]{64}) -->\n/.exec(previous);
    return Boolean(match&&await sha256(previous.slice(match[0].length))===match[1]);
  }
  // Inspect the whole target set before changing any file.
  for await(const [name,entry] of directory.entries()) {
    if(entry.kind!=='file'||!managedFile(name)||documents.has(name))continue;
    const previous=await (await entry.getFile()).text();
    if(!await verified(name,previous))conflicts.push({name,previous});
    obsolete.push(name);
  }
  for(const [name,body] of documents) {
    let handle=null,previous='';
    try {
      handle=await directory.getFileHandle(name);
      previous=await (await handle.getFile()).text();
      if(!await verified(name,previous))conflicts.push({name,previous});
    } catch(error) {
      if(error.name!=='NotFoundError')throw error;
    }
    const content=header+await sha256(body)+' -->\n'+body;
    if(previous!==content)changes.push({name,content,handle});
  }
  if(conflicts.length&&!backupConflicts){
    const error=Error('发现手动修改或无法识别的文件：'+conflicts.map(file=>file.name).join('、')+'。请先检查文件，再选择“备份冲突文件并继续同步”。');
    error.code='OBSIDIAN_SYNC_CONFLICT';
    error.files=conflicts.map(({name})=>name);
    throw error;
  }
  let backups=0;
  if(conflicts.length) {
    const backupDir=await directory.getDirectoryHandle('FocusOS同步备份',{create:true});
    const timestamp=new Date().toISOString().replace(/[:.]/g,'-');
    for(const {name,previous} of conflicts){
      const stem=name.replace(/\.md$/i,'');
      let backupName='',backupFile=null;
      for(let index=1;index<=1000;index++){
        backupName=stem+'.'+timestamp+'.'+index+'.md';
        try{await backupDir.getFileHandle(backupName);}
        catch(error){
          if(error.name==='NotFoundError'){backupFile=await backupDir.getFileHandle(backupName,{create:true});break;}
          throw error;
        }
      }
      if(!backupFile)throw Error('无法创建唯一的 Obsidian 备份文件名。');
      const writable=await backupFile.createWritable();
      try{await writable.write(previous);await writable.close();}
      catch(error){try{await writable.abort();}catch{}throw error;}
      if(await (await backupFile.getFile()).text()!==previous)
        throw Error('备份文件校验失败：'+backupName);
      backups++;
    }
  }
  for(const file of changes) {
    const handle=file.handle||await directory.getFileHandle(file.name,{create:true});
    const writable=await handle.createWritable();
    try {await writable.write(file.content);await writable.close();}
    catch(error){try{await writable.abort();}catch{}throw error;}
  }
  for(const name of obsolete)await directory.removeEntry(name);
  return {path:config.relativePath,files:documents.size,changed:changes.length,removed:obsolete.length,backups};
}
