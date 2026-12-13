import {escape as esc,markdown} from './markdown.js';
import {categoryPaths,categoryOf,projectOf,dateKey} from './domain.js';
import {insightOverview,insightsForEntity,insightRelationIds,insightKinds} from './insights.js';

const option=(id,title,selected)=>'<option value="'+esc(id)+'" '+(id===selected?'selected':'')+'>'+esc(title)+'</option>';
const btn=(label,action,id='',cls='text-button')=>'<button type="button" class="'+cls+'" data-action="'+action+'" data-id="'+esc(id)+'">'+label+'</button>';

export function insightEditorHtml(state,entry={},defaultEntityId='') {
  const primary=entry.entityId||defaultEntityId||'',related=new Set(entry.relatedIds||[]);
  const category=entry.category||'';
  const categoryList=categoryPaths(state).filter(cat=>cat!=='未分类');
  const custom=Boolean(category&&!categoryList.includes(category));
  const labels={project:'项目',month:'月度目标',week:'每周计划',day:'每日任务'};
  const selectGroup=kind=>state.entities.filter(e=>e.kind===kind&&(!e.archived||e.id===primary||related.has(e.id)))
    .map(e=>option(e.id,e.title+(e.period?' · '+e.period:''),primary)).join('');
  return '<label>标题<input name="title" required maxlength="200" value="'+esc(entry.title||'')+'"></label>'+
    '<label>感悟内容（支持 Markdown）<textarea name="body" maxlength="20000" rows="7" required>'+esc(entry.body||'')+'</textarea></label>'+
    '<div class="form-row"><label>记录日期<input name="date" type="date" required value="'+esc(entry.date||dateKey())+'"></label>'+
    '<label>重要程度<select name="important">'+option('normal','普通',entry.important?'important':'normal')+option('important','重要',entry.important?'important':'normal')+'</select></label></div>'+
    '<div class="category-editor-fields"><label>感悟分类<select data-category-picker aria-label="感悟分类">'+
      option('','请选择分类',custom?'__custom__':category)+
      [...new Set([...insightKinds,...categoryList])].map(path=>option(path,path.replaceAll('/',' / '),category)).join('')+
      option('__custom__','＋ 新建分类',custom?'__custom__':'')+'</select></label>'+
    '<label class="category-custom-field" '+(custom?'':'hidden')+'>新分类名称<input name="category" maxlength="120" value="'+esc(category)+'" placeholder="例如：科研/方法改进"></label></div>'+
    '<label>标签（用逗号分隔）<input name="tags" maxlength="800" value="'+esc((entry.tags||[]).join('，'))+'" placeholder="例如：点云、实验设计"></label>'+
    '<label>主要关联项目或任务<select name="entityId">'+option('','独立感悟',primary)+
      Object.entries(labels).map(([kind,label])=>'<optgroup label="'+label+'">'+selectGroup(kind)+'</optgroup>').join('')+'</select></label>'+
    '<details class="insight-more-relations"><summary>附加关联（可选择多项）</summary><div class="insight-relationship-list">'+
      state.entities.filter(e=>!e.archived||related.has(e.id)).map(e=>
        '<label class="inline-check"><input type="checkbox" name="relatedIds" value="'+esc(e.id)+'" '+(related.has(e.id)?'checked':'')+'>'+esc(e.title)+' <small>· '+(labels[e.kind]||'任务')+'</small></label>'
      ).join('')+'</div></details>';
}
function insightSourceButtons(state,row) {
  const links=insightRelationIds(row).map(id=>state.entities.find(e=>e.id===id)).filter(Boolean);
  return links.length?'<div class="insight-links">'+links.map(e=>btn(esc(e.title),'detail',e.id)).join('')+'</div>':
    '<small class="insight-unlinked">独立感悟</small>';
}
export function insightCardsHtml(state,rows,view='cards') {
  const card=row=>'<article class="insight-card" data-insight-id="'+esc(row.id)+'">'+
    '<div class="insight-card-top"><span class="badge">'+esc(row.category||'未分类')+'</span>'+
      (row.important?'<span class="insight-important">重要</span>':'')+
      '<time>'+esc(row.date)+'</time></div>'+
    '<h3>'+esc(row.title)+'</h3><div class="insight-content markdown">'+markdown(row.body)+'</div>'+
    (row.tags.length?'<div class="insight-tags">'+row.tags.map(tag=>'<span>#'+esc(tag)+'</span>').join('')+'</div>':'')+
    insightSourceButtons(state,row)+
    '<div class="insight-actions">'+
      (row.convertedTaskId&&state.entities.some(e=>e.id===row.convertedTaskId)?btn('查看关联任务','detail',row.convertedTaskId):btn('整理为任务','insight-convert-task',row.id))+
      (row.convertedIdeaId&&state.inspirations.some(e=>e.id===row.convertedIdeaId)?btn('查看灵感','idea-edit',row.convertedIdeaId):btn('整理为灵感','insight-convert-idea',row.id))+
      btn('编辑','insight-edit',row.id)+btn('删除','insight-delete',row.id,'text-button danger-button')+
    '</div></article>';
  if(view==='timeline') {
    const dates=[...new Set(rows.map(row=>row.date))].sort((a,b)=>b.localeCompare(a));
    return '<div class="insight-timeline">'+dates.map(date=>
      '<section><h3>'+esc(date)+'</h3>'+rows.filter(row=>row.date===date).map(card).join('')+'</section>').join('')+'</div>';
  }
  return '<div class="'+(view==='rows'?'insight-list':'insight-grid')+'">'+rows.map(card).join('')+'</div>';
}
export function insightsPageHtml(state,ui) {
  const rows=state.insightEntries||[],metrics=insightOverview(state);
  const sources=new Map();
  for(const row of rows) {
    const linked=new Set();
    for(const id of insightRelationIds(row)) {
      const entity=state.entities.find(e=>e.id===id);
      if(!entity)continue;
      linked.add(id);
      const project=projectOf(state,entity);
      if(project)linked.add(project.id);
    }
    for(const id of linked) {
      const entity=state.entities.find(e=>e.id===id);
      const x=sources.get(id)||{entity,count:0};
      x.count++;sources.set(id,x);
    }
  }
  const matches=rows.filter(row=>
    (!ui.search||(row.title+' '+row.body+' '+row.tags.join(' ')).toLowerCase().includes(ui.search.toLowerCase()))&&
    (ui.category==='全部'||categoryOf(state,row)===ui.category||categoryOf(state,row).startsWith(ui.category+'/'))&&
    (!ui.important||row.important)&&
    (ui.metric!=='projects'||insightRelationIds(row).some(id=>{
      const entity=state.entities.find(e=>e.id===id);
      return entity?.kind==='project'||Boolean(projectOf(state,entity));
    }))&&
    (ui.metric!=='tasks'||insightRelationIds(row).some(id=>state.entities.some(e=>e.id===id&&e.kind!=='project')))&&
    (!ui.source||insightRelationIds(row).some(id=>id===ui.source||
      projectOf(state,state.entities.find(e=>e.id===id))?.id===ui.source))&&
    (!ui.from||row.date>=ui.from)&&(!ui.to||row.date<=ui.to)
  ).sort((a,b)=>b.date.localeCompare(a.date)||b.updatedAt.localeCompare(a.updatedAt));
  const display=ui.view==='rows'?'rows':ui.view==='timeline'?'timeline':'cards';
  const metricsHtml=[['total','感悟总数',metrics.total],['projects','关联项目',metrics.projects],['tasks','关联任务',metrics.tasks],['important','重要感悟',metrics.important]]
    .map(([id,title,num])=>'<button type="button" data-action="insight-metric" data-id="'+id+'" aria-pressed="'+(ui.metric===id)+'"><strong>'+num+'</strong><small>'+title+'</small></button>').join('');
  return '<div class="page-heading"><div><h2>感悟记录</h2><p>整理项目和任务中形成的经验、反思与认识</p></div>'+
    btn('＋ 记录感悟','insight-new','','pill')+'</div>'+
    '<div class="insight-stats">'+metricsHtml+'</div>'+
    '<section class="panel insight-filter"><label>搜索感悟<input id="insight-search" value="'+esc(ui.search)+'" placeholder="标题、内容或标签"></label>'+
    '<div class="insight-filter-row"><label>分类<select id="insight-category">'+
      option('全部','全部分类',ui.category)+
      [...new Set([...insightKinds,...categoryPaths(state)])].map(cat=>option(cat,cat.replaceAll('/',' / '),ui.category)).join('')+
      '</select></label><label>关联对象<select id="insight-source">'+option('','全部关联对象',ui.source)+
      [...sources.values()].sort((a,b)=>b.count-a.count).map(({entity,count})=>option(entity.id,entity.title+'（'+count+'）',ui.source)).join('')+
      '</select></label><label>开始日期<input id="insight-from" type="date" value="'+esc(ui.from)+'"></label>'+
      '<label>结束日期<input id="insight-to" type="date" value="'+esc(ui.to)+'"></label></div></section>'+
    '<div class="insight-toolbar"><span>符合条件的感悟：'+matches.length+' 条</span>'+
    '<div role="group" aria-label="感悟展示方式" class="insight-view-switch">'+
      [['cards','图块展示','<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>'],
       ['rows','列表展示','<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6h12M9 12h12M9 18h12M3 6h2M3 12h2M3 18h2"/></svg>'],
       ['timeline','时间线','<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="5" r="2"/><circle cx="5" cy="12" r="2"/><circle cx="5" cy="19" r="2"/><path d="M11 5h10M11 12h10M11 19h10"/></svg>']
      ].map(([id,label,icon])=>
       '<button type="button" data-action="insight-view" data-id="'+id+'" title="'+label+'" aria-label="'+label+'" aria-pressed="'+(display===id)+'">'+icon+'</button>').join('')+'</div></div>'+
    (matches.length?insightCardsHtml(state,matches,display):'<p class="empty">没有符合条件的感悟记录。</p>')+
    '<section class="panel insight-sources"><h2>有感悟的项目与任务</h2><div class="insight-source-list">'+
      ([...sources.values()].sort((a,b)=>b.count-a.count).map(({entity,count})=>
        '<div><span>'+esc(entity.title)+' <small>· '+(entity.kind==='project'?'项目':'任务')+' · '+count+' 条</small></span>'+
        btn('查看详情','detail',entity.id)+'</div>').join('')||'<p class="section-copy">还没有关联项目或任务。</p>')+
    '</div></section>';
}
export function insightPanelHtml(state,entity) {
  const rows=insightsForEntity(state,entity.id),own=rows.filter(row=>insightRelationIds(row).includes(entity.id));
  return '<section class="panel insight-project-panel" aria-label="关联感悟记录"><div class="panel-head"><div><h2>感悟记录 · '+rows.length+'</h2>'+
    '<p class="section-copy">直接记录 '+own.length+' 条，包含关联下级任务的感悟。</p></div>'+
    btn('＋ 记录感悟','insight-new',entity.id,'pill')+'</div>'+
    (rows.length?insightCardsHtml(state,rows.slice(0,12),'rows'):'<p class="section-copy">暂无感悟记录。</p>')+
    (rows.length>12?btn('查看全部感悟','nav','insights'):'')+
    '</section>';
}
