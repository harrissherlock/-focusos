export const softwareStatuses = [['active','开发中'],['paused','暂停开发'],['completed','已完成']];
export const featureStatuses = [['todo','待开发'],['doing','开发中'],['done','已完成']];
export const featurePriorities = ['一般','重要','紧急'];
const idPattern = /^[a-zA-Z0-9-]+$/;
const validId = value => typeof value==='string' && idPattern.test(value);
const limit = (value,max) => typeof value==='string' && value.length<=max;
const validTime = value => typeof value==='string' && !Number.isNaN(Date.parse(value));
function repositoryName(input) {
  const raw=String(input||'').trim().replace(/\.git$/i,'').replace(/\/$/,'');
  const text=raw.replace(/^https:\/\/github\.com\//i,'');
  if(!text)return '';
  if(!/^[a-zA-Z0-9-]{1,39}\/[-.a-zA-Z0-9_]{1,100}$/.test(text) ||
    text.split('/').some(part=>part==='.'||part==='..'))throw Error('请输入 GitHub 仓库地址或 owner/repository 格式。');
  return text;
}
export const normalizeSoftwareRepository = repositoryName;
export function validateSoftwareProject(state,input) {
  input=input?{folderName:'',folderPath:'',...input}:input;
  if(!input||!validId(input.id)||!limit(input.title,200)||!input.title.trim()||
      !limit(input.description,5000)||!limit(input.folderName,200)||!limit(input.folderPath,2048)||
      !limit(input.branch,150)||!limit(input.projectId,150)||
      !softwareStatuses.some(([id])=>id===input.status) ||
      !validTime(input.createdAt)||!validTime(input.updatedAt) ||
      !Array.isArray(input.features)||!Array.isArray(input.summaries) ||
      input.features.length>3000||input.summaries.length>500)throw Error('软件记录无效。');
  const repo=repositoryName(input.repository);
  if(input.projectId&&!state.entities.some(e=>e.id===input.projectId&&e.kind==='project'))
    throw Error('关联的 FocusOS 项目无效。');
  const featureIds=new Set();
  for(const f of input.features) {
    if(!f||!validId(f.id)||featureIds.has(f.id)||
      !limit(f.title,200)||!f.title.trim()||
      !limit(f.description,5000)||!limit(f.notes,5000)||
      !featureStatuses.some(([value])=>value===f.status)||
      !featurePriorities.includes(f.priority)||
      !limit(f.taskRef,150)||!Array.isArray(f.commits)||f.commits.length>80||
      f.commits.some(sha=>typeof sha!=='string'||!/^[a-fA-F0-9]{7,40}$/.test(sha))||
      !validTime(f.createdAt)||!validTime(f.updatedAt))throw Error('软件功能开发需求无效。');
    if(f.taskRef) {
      const [kind,id]=f.taskRef.split(':');
      const found=kind==='entity'?state.entities.some(e=>e.id===id&&e.kind!=='project'):
        kind==='board'?state.boardTasks.some(e=>e.id===id):false;
      if(!found)throw Error('关联任务无效。');
    }
    featureIds.add(f.id);
  }
  const summaryIds=new Set();
  for(const item of input.summaries) {
    if(!item||!validId(item.id)||summaryIds.has(item.id)||
      !limit(item.from,10)||!limit(item.to,10)||!limit(item.text,20000)||
      !validTime(item.updatedAt)||!/^\d{4}-\d{2}-\d{2}$/.test(item.from)||
      !/^\d{4}-\d{2}-\d{2}$/.test(item.to)||item.from>item.to)
      throw Error('软件开发总结无效。');
    summaryIds.add(item.id);
  }
  return {...input,title:input.title.trim(),repository:repo};
}
export function saveSoftwareProject(state,input,now=new Date().toISOString()) {
  const old=(state.softwareProjects||[]).find(x=>x.id===input.id);
  const project=validateSoftwareProject(state,{
    id:input.id||crypto.randomUUID(),title:String(input.title??old?.title??''),
    description:String(input.description??old?.description??''),
    repository:input.repository??old?.repository??'',
    branch:String(input.branch??old?.branch??'main').trim()||'main',
    folderName:input.folderName??old?.folderName??'',
    folderPath:input.folderPath??old?.folderPath??'',
    projectId:input.projectId??old?.projectId??'',
    status:input.status??old?.status??'active',
    features:old?.features||[],summaries:old?.summaries||[],
    createdAt:old?.createdAt||now,updatedAt:now
  });
  return {...state,softwareProjects:old
    ?state.softwareProjects.map(x=>x.id===old.id?project:x)
    :[...(state.softwareProjects||[]),project]};
}
export function saveSoftwareFeature(state,softwareId,input,now=new Date().toISOString()) {
  const software=(state.softwareProjects||[]).find(x=>x.id===softwareId);
  if(!software)throw Error('软件记录不存在。');
  const old=software.features.find(x=>x.id===input.id);
  const feature={
    id:input.id||crypto.randomUUID(),
    title:String(input.title??old?.title??'').trim(),
    description:input.description??old?.description??'',
    notes:input.notes??old?.notes??'',
    status:input.status??old?.status??'todo',
    priority:input.priority??old?.priority??'一般',
    taskRef:input.taskRef??old?.taskRef??'',
    commits:input.commits??old?.commits??[],
    createdAt:old?.createdAt||now,updatedAt:now
  };
  const next={...software,features:old?software.features.map(x=>x.id===old.id?feature:x):
    [...software.features,feature],updatedAt:now};
  validateSoftwareProject(state,next);
  return {...state,softwareProjects:state.softwareProjects.map(x=>x.id===softwareId?next:x)};
}
export function deleteSoftwareFeature(state,softwareId,featureId,now=new Date().toISOString()){
  const software=(state.softwareProjects||[]).find(x=>x.id===softwareId);
  if(!software?.features.some(x=>x.id===featureId))throw Error('开发需求不存在。');
  return {...state,softwareProjects:state.softwareProjects.map(x=>x.id===softwareId?
    {...x,features:x.features.filter(f=>f.id!==featureId),updatedAt:now}:x)};
}
export function saveSoftwareSummary(state,softwareId,input,now=new Date().toISOString()) {
  const software=(state.softwareProjects||[]).find(x=>x.id===softwareId);
  if(!software)throw Error('软件记录不存在。');
  const old=software.summaries.find(x=>x.from===input.from&&x.to===input.to);
  const summary={id:old?.id||crypto.randomUUID(),from:input.from,to:input.to,
    text:String(input.text||''),updatedAt:now};
  const next={...software,summaries:old?software.summaries.map(x=>x.id===old.id?summary:x):
    [...software.summaries,summary],updatedAt:now};
  validateSoftwareProject(state,next);
  return {...state,softwareProjects:state.softwareProjects.map(x=>x.id===softwareId?next:x)};
}
export function softwareCounts(software) {
  return Object.fromEntries(featureStatuses.map(([id])=>[id,software.features.filter(f=>f.status===id).length]));
}
export function ensureFocusOSSoftware(state,now=new Date().toISOString()) {
  const existing=(state.softwareProjects||[]).some(item=>
    item.title.toLowerCase()==='focusos' ||
    item.repository?.toLowerCase()==='harrissherlock/-focusos');
  const deleted=(state.trash||[]).some(item=>
    item.collection==='softwareProjects'&&
    (item.record?.title?.toLowerCase()==='focusos'||
      item.record?.repository?.toLowerCase()==='harrissherlock/-focusos'));
  if(existing||deleted)return state;
  const id='software-focusos';
  let next=saveSoftwareProject(state,{
    id,title:'FocusOS',description:'个人项目、任务规划与工作台系统',
    repository:'harrissherlock/-focusos',
    branch:'snapshot/focusos-2026-11-local-first',
    status:'active'
  },now);
  const initial=[
    ['项目与任务管理','支持项目、月度、每周、每日任务及跨项目看板。','done'],
    ['任务进展与提醒','记录按日期划分的工作进展，支持任务顺延、截止日期和提醒。','done'],
    ['项目子分类与任务关联','支持多级项目子分类和各级任务关联。','done'],
    ['收集箱与总览','管理待整理事项，并在总览显示收集箱内容。','done'],
    ['Obsidian 任务导入与同步','支持导入任务和多级任务的 Obsidian 导出同步。','done'],
    ['报销记录','记录待报销事项，关联任务与本地文件夹。','done'],
    ['软件开发记录','查看软件开发需求和 GitHub 开发时间线。','doing'],
    ['任务统计与自定义展示','提供任务完成情况统计、图块和列表视图、分类颜色设置。','doing']
  ];
  for(const [index,feature] of initial.entries()) {
    next=saveSoftwareFeature(next,id,{
      id:'focusos-feature-'+(index+1),title:feature[0],description:feature[1],
      status:feature[2],priority:'一般'
    },now);
  }
  return next;
}
export function softwareOverview(state){
  const projects=state.softwareProjects||[];
  return {softwares:projects.length,
    ...Object.fromEntries(featureStatuses.map(([id])=>[id,projects.reduce((n,p)=>n+p.features.filter(f=>f.status===id).length,0)]))};
}
export function reconcileSoftwareReferences(state) {
  if(!state.softwareProjects?.length)return state;
  const existsTask=ref=>{
    const [kind,id]=ref.split(':');
    return kind==='entity'?state.entities.some(e=>e.id===id&&e.kind!=='project'):
      kind==='board'?state.boardTasks.some(e=>e.id===id):false;
  };
  return {...state,softwareProjects:state.softwareProjects.map(software=>({
    ...software,
    projectId:software.projectId&&state.entities.some(e=>e.id===software.projectId&&e.kind==='project')?
      software.projectId:'',
    features:software.features.map(feature=>feature.taskRef&&!existsTask(feature.taskRef)?
      {...feature,taskRef:''}:feature)
  }))};
}
