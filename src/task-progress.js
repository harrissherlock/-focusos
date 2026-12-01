const validId = value => typeof value === 'string' && /^[a-zA-Z0-9-]+$/.test(value);
const validDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  !Number.isNaN(Date.parse(value)) && new Date(value+'T00:00:00Z').toISOString().slice(0,10) === value;
export function manualTaskProgress(row) {
  const value=row?.progressPercent ?? row?.manualProgress;
  return value === '' || value == null ? null : Number(value);
}
export function validateProgressFields(row) {
  if (row.progressPercent !== undefined && row.progressPercent !== null && row.progressPercent !== '' &&
      (typeof row.progressPercent !== 'number' || !Number.isFinite(row.progressPercent) ||
        row.progressPercent < 0 || row.progressPercent > 100))
    throw Error('任务进度必须是 0 到 100 的数字。');
  if (row.progressEntries === undefined) return;
  if (!Array.isArray(row.progressEntries) || row.progressEntries.length > 10000) throw Error('任务进展记录无效。');
  const seen=new Set();
  for(const entry of row.progressEntries) {
    if(!entry || !validId(entry.id) || seen.has(entry.id) || !validDate(entry.date) ||
      typeof entry.text !== 'string' || entry.text.length > 5000 ||
      typeof entry.nextSteps !== 'string' || entry.nextSteps.length > 3000 ||
      (!entry.text.trim() && !entry.nextSteps.trim() && entry.percent == null) ||
      (entry.percent != null && (typeof entry.percent !== 'number' || !Number.isFinite(entry.percent) ||
        entry.percent < 0 || entry.percent > 100)))
      throw Error('任务进展记录无效。');
    seen.add(entry.id);
  }
}
export function progressRecords(state) {
  const result=[];
  for(const row of state.entities||[]) {
    for(const entry of row.progressEntries||[]) result.push({ownerKind:'entity',ownerId:row.id,title:row.title,entry});
    for(const step of row.steps||[]) for(const entry of step.progressEntries||[])
      result.push({ownerKind:'step',ownerId:row.id,stepId:step.id,title:row.title+' / '+step.title,entry});
  }
  for(const row of state.boardTasks||[]) for(const entry of row.progressEntries||[])
    result.push({ownerKind:'board',ownerId:row.id,title:row.title,entry});
  return result;
}
export function saveTaskProgress(state,kind,ownerId,stepId,values,entryId='') {
  const next=structuredClone(state);
  const owner=kind==='board'?next.boardTasks?.find(row=>row.id===ownerId):
    next.entities.find(row=>row.id===ownerId);
  const row=kind==='step'?owner?.steps?.find(step=>step.id===stepId):owner;
  if(!row || !['entity','step','board'].includes(kind))throw Error('任务不存在。');
  const raw=values.percent;
  const percent=raw==='' || raw==null ? null : Number(raw);
  if(percent!==null && (!Number.isFinite(percent)||percent<0||percent>100))throw Error('进度必须在 0 到 100 之间。');
  const date=String(values.date||'');
  if(!validDate(date))throw Error('请选择有效的进展日期。');
  const text=String(values.text||'').trim(),nextSteps=String(values.nextSteps||'').trim();
  if(text.length>5000||nextSteps.length>3000)throw Error('进展说明内容过长。');
  const records=row.progressEntries||[];
  const existing=entryId?records.find(e=>e.id===entryId):null;
  if(entryId&&!existing)throw Error('进展记录不存在。');
  if(!text&&!nextSteps&&percent===null) {
    if(manualTaskProgress(row)===null)throw Error('请填写进展说明或百分比。');
    if(entryId)throw Error('编辑记录时请保留文字说明或百分比。');
    row.progressPercent=null;
    if(kind==='entity'&&row.kind==='project')row.manualProgress='';
    return next;
  }
  const entry={id:existing?.id||crypto.randomUUID(),date,text,nextSteps,percent};
  row.progressEntries=existing?records.map(e=>e.id===entryId?entry:e):[...records,entry];
  // A historical edit does not silently change the latest manually reported progress.
  const latest=[...row.progressEntries].sort((a,b)=>b.date.localeCompare(a.date)||b.id.localeCompare(a.id))[0];
  row.progressPercent=latest?.percent??null;
  if(kind==='entity'&&row.kind==='project')row.manualProgress=row.progressPercent??'';
  validateProgressFields(row);
  return next;
}
export function deleteTaskProgress(state,kind,ownerId,stepId,entryId) {
  const next=structuredClone(state);
  const owner=kind==='board'?next.boardTasks?.find(row=>row.id===ownerId):next.entities.find(row=>row.id===ownerId);
  const row=kind==='step'?owner?.steps?.find(s=>s.id===stepId):owner;
  if(!row || !(row.progressEntries||[]).some(e=>e.id===entryId))throw Error('进展记录不存在。');
  row.progressEntries=row.progressEntries.filter(e=>e.id!==entryId);
  const latest=[...row.progressEntries].sort((a,b)=>b.date.localeCompare(a.date)||b.id.localeCompare(a.id))[0];
  row.progressPercent=latest?.percent??null;
  if(kind==='entity'&&row.kind==='project')row.manualProgress=row.progressPercent??'';
  return next;
}
export function progressSummary(state,start,end) {
  const records=progressRecords(state).filter(r=>r.entry.date>=start&&r.entry.date<=end);
  const distinct=new Set(records.map(r=>r.ownerKind+':'+r.ownerId+':'+(r.stepId||'')));
  return {records,taskCount:distinct.size};
}
