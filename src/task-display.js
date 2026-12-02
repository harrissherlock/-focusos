export const defaultTaskTypeColors={
  project:'#526e9a',month:'#8c6ba9',week:'#357e72',day:'#b16a67',board:'#b17b3f'
};
export const taskViewKinds=['project','month','week','day','board','global-board','backlog'];
export const colorValid=value=>typeof value==='string'&&/^#[0-9a-fA-F]{6}$/.test(value);
export function taskColor(settings,kind,category='') {
  const direct=settings?.taskCategoryColors||{};
  const parts=category.split('/');
  for(let length=parts.length;length>=1;length--) {
    const name=parts.slice(0,length).join('/');
    if(colorValid(direct[name]))return direct[name];
  }
  return colorValid(settings?.taskTypeColors?.[kind])?settings.taskTypeColors[kind]:
    defaultTaskTypeColors[kind]||defaultTaskTypeColors.day;
}
export function taskView(settings,kind) {
  return settings?.taskViews?.[kind]==='rows'?'rows':'cards';
}
export function periodTaskSummary(rows,isComplete=row=>row.status==='done') {
  const done=rows.filter(isComplete).length;
  return {total:rows.length,done,open:rows.length-done};
}
export function filterPlanMetric(rows,filter,isComplete=row=>row.status==='done') {
  if(filter==='done')return rows.filter(isComplete);
  if(filter==='open')return rows.filter(row=>!isComplete(row));
  return rows;
}
export function saveTaskDisplay(state,change){
  const settings={...state.settings};
  if(change.kind==='view') {
    if(!taskViewKinds.includes(change.key)||!['rows','cards'].includes(change.value))
      throw Error('任务展示方式无效。');
    settings.taskViews={...settings.taskViews,[change.key]:change.value};
  }else if(change.kind==='type-color'){
    if(!Object.hasOwn(defaultTaskTypeColors,change.key)||!colorValid(change.value))
      throw Error('任务类型颜色无效。');
    settings.taskTypeColors={...settings.taskTypeColors,[change.key]:change.value};
  }else if(change.kind==='category-color'){
    if(typeof change.key!=='string'||!change.key||change.key.length>120||
      !colorValid(change.value))throw Error('任务分类颜色无效。');
    settings.taskCategoryColors={...settings.taskCategoryColors,[change.key]:change.value};
  }else if(change.kind==='reset-colors'){
    settings.taskTypeColors={};settings.taskCategoryColors={};
  }else throw Error('任务显示设置无效。');
  return {...state,settings};
}
