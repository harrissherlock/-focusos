import {dateKey,normalizeCategory,registerCategory,projectOf} from './domain.js';
import {relatedProgressScope} from './task-progress.js';

export const insightKinds=['技术思考','经验总结','问题反思','方法改进','科研认识','其他'];
const idOk=id=>typeof id==='string'&&/^[a-zA-Z0-9-]+$/.test(id);
const dateOk=date=>typeof date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(date)&&
  !Number.isNaN(Date.parse(date+'T12:00:00Z'))&&new Date(date+'T12:00:00Z').toISOString().slice(0,10)===date;
export function validateInsights(state,items) {
  if(!Array.isArray(items)||items.length>20000)throw Error('感悟记录无效。');
  const ids=new Set();
  for(const row of items) {
    if(!row||!idOk(row.id)||ids.has(row.id)||typeof row.title!=='string'||!row.title.trim()||row.title.length>200||
      typeof row.body!=='string'||!row.body.trim()||row.body.length>20000||
      typeof row.category!=='string'||normalizeCategory(row.category)!==row.category||
      !dateOk(row.date)||typeof row.important!=='boolean'||
      typeof row.entityId!=='string'||row.entityId&&!state.entities.some(e=>e.id===row.entityId)||
      !Array.isArray(row.relatedIds)||row.relatedIds.length>20||new Set(row.relatedIds).size!==row.relatedIds.length||
      row.relatedIds.some(id=>!idOk(id)||id===row.entityId||!state.entities.some(e=>e.id===id))||
      !Array.isArray(row.tags)||row.tags.length>20||new Set(row.tags).size!==row.tags.length||
      row.tags.some(tag=>typeof tag!=='string'||!tag.trim()||tag.length>40)||
      typeof row.createdAt!=='string'||!Number.isFinite(Date.parse(row.createdAt))||
      typeof row.updatedAt!=='string'||!Number.isFinite(Date.parse(row.updatedAt))||
      typeof row.convertedTaskId!=='string'||typeof row.convertedIdeaId!=='string')
      throw Error('感悟记录内容无效。');
    ids.add(row.id);
  }
  return items;
}
export function saveInsight(state,input,now=new Date().toISOString()) {
  const rows=state.insightEntries||[];
  const previous=rows.find(row=>row.id===input.id);
  const main=input.entityId??previous?.entityId??'';
  const others=input.relatedIds??previous?.relatedIds??[];
  const tags=input.tags??previous?.tags??[];
  const category=normalizeCategory(input.category??previous?.category??'');
  const record={
    id:previous?.id||input.id||crypto.randomUUID(),
    title:String(input.title??previous?.title??'').trim(),
    body:String(input.body??previous?.body??'').trim(),
    date:input.date??previous?.date??dateKey(),
    category,
    tags:tags.map(tag=>String(tag).trim()).filter(Boolean),
    important:input.important??previous?.important??false,
    entityId:main,relatedIds:[...others],
    createdAt:previous?.createdAt||now,updatedAt:now,
    convertedTaskId:input.convertedTaskId??previous?.convertedTaskId??'',
    convertedIdeaId:input.convertedIdeaId??previous?.convertedIdeaId??''
  };
  const next={...state,insightEntries:previous?rows.map(row=>row.id===record.id?record:row):[...rows,record]};
  validateInsights(next,next.insightEntries);
  registerCategory(next,category);
  return next;
}
export function insightRelationIds(row) {
  return [...new Set([row.entityId,...row.relatedIds].filter(Boolean))];
}
export function insightsForEntity(state,entityId) {
  const scope=relatedProgressScope(state,entityId);
  if(!scope.root)return[];
  const ids=new Set(scope.entities.map(row=>row.id));
  return (state.insightEntries||[]).filter(row=>insightRelationIds(row).some(id=>ids.has(id)))
    .sort((a,b)=>b.date.localeCompare(a.date)||b.updatedAt.localeCompare(a.updatedAt));
}
export function insightOverview(state) {
  const rows=state.insightEntries||[],projects=new Set(),tasks=new Set();
  for(const row of rows)for(const id of insightRelationIds(row)){
    const e=state.entities.find(x=>x.id===id);
    if(!e)continue;
    if(e.kind==='project')projects.add(e.id);
    else{tasks.add(e.id);const project=projectOf(state,e);if(project)projects.add(project.id);}
  }
  return {total:rows.length,projects:projects.size,tasks:tasks.size,important:rows.filter(x=>x.important).length};
}
