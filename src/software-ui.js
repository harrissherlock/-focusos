import { escape as esc } from './markdown.js';
import { softwareStatuses,featureStatuses,featurePriorities,softwareCounts,softwareOverview } from './software-development.js';
import { githubTimeline,githubHistorySummary } from './software-history.js';

const button=(label,action,id='',cls='text-button')=>
  '<button type="button" class="'+cls+'" data-action="'+action+'" data-id="'+esc(id)+'">'+esc(label)+'</button>';
const opt=(value,label,selected='')=>'<option value="'+esc(value)+'"'+(selected===value?' selected':'')+'>'+esc(label)+'</option>';
const safeUrl=value=>typeof value==='string'&&/^https:\/\/github\.com\/[-.a-zA-Z0-9_\/]+$/.test(value)?value:'';
export function softwareProjectFormHtml(state,project=null) {
  const p=project||{};
  return '<label>软件名称<input name="title" required maxlength="200" value="'+esc(p.title||'')+'"></label>'+
    '<label>软件简介<textarea name="description" maxlength="5000" rows="3">'+esc(p.description||'')+'</textarea></label>'+
    '<label>软件状态<select name="status">'+softwareStatuses.map(([id,name])=>opt(id,name,p.status||'active')).join('')+'</select></label>'+
    '<label>关联项目（可选）<select name="projectId">'+opt('','不关联',p.projectId||'')+
      state.entities.filter(e=>e.kind==='project'&&(!e.archived||e.id===p.projectId)).map(e=>opt(e.id,e.title,p.projectId||'')).join('')+
    '</select></label>'+
    '<label>GitHub 仓库地址或 owner/repository（可选）<input name="repository" maxlength="200" value="'+esc(p.repository||'')+'" placeholder="例如 harrissherlock/-focusos"></label>'+
    '<label>GitHub 分支<input name="branch" maxlength="150" value="'+esc(p.branch||'main')+'"></label>'+
    '<fieldset><legend>本地软件文件夹</legend><div class="tool-actions">'+
       button('选择本地文件夹','software-folder-pick','','pill')+
       '<span id="software-folder-label">'+esc(p.folderName||'未关联')+'</span></div>'+
       '<input type="hidden" name="folderName" value="'+esc(p.folderName||'')+'">'+
       '<label>本地目录路径（可选）<input name="folderPath" maxlength="2048" value="'+esc(p.folderPath||'')+'" placeholder="D:\\Projects\\FocusOS"></label>'+
       '<p class="section-copy">文件保留在原位置，目录访问需要浏览器授权。</p></fieldset>';
}
export function softwareFeatureFormHtml(state,feature=null) {
  const f=feature||{};
  const tasks=state.entities.filter(e=>e.kind!=='project').map(e=>
    opt('entity:'+e.id,({month:'月度',week:'每周',day:'每日'}[e.kind]||'任务')+' · '+e.title,f.taskRef||''));
  const cards=state.boardTasks.map(x=>opt('board:'+x.id,'看板 · '+x.title,f.taskRef||''));
  return '<label>功能名称<input name="title" required maxlength="200" value="'+esc(f.title||'')+'"></label>'+
    '<label>功能开发需求<textarea name="description" maxlength="5000" rows="4">'+esc(f.description||'')+'</textarea></label>'+
    '<div class="form-row"><label>开发状态<select name="status">'+featureStatuses.map(([id,name])=>opt(id,name,f.status||'todo')).join('')+'</select></label>'+
    '<label>优先级<select name="priority">'+featurePriorities.map(name=>opt(name,name,f.priority||'一般')).join('')+'</select></label></div>'+
    '<label>关联任务（可选）<select name="taskRef">'+opt('','不关联',f.taskRef||'')+tasks.join('')+cards.join('')+'</select></label>'+
    '<label>关联 Git 提交编号（可选，以逗号分隔）<input name="commits" value="'+esc((f.commits||[]).join(', '))+'" placeholder="例如 abc1234, def5678"></label>'+
    '<label>备注<textarea name="notes" maxlength="5000" rows="3">'+esc(f.notes||'')+'</textarea></label>';
}
function statCards(counts){
  return '<div class="software-stats">'+featureStatuses.map(([id,name])=>
    '<div class="software-stat"><strong>'+Number(counts[id]||0)+'</strong><small>'+name+'</small></div>').join('')+'</div>';
}
function recentEvent(cache,project){
  if(!project.repository)return null;
  const choices=[...cache.entries()].filter(([key,value])=>key.startsWith(project.id+'|')&&value?.data)
    .sort((a,b)=>b[1].at-a[1].at);
  return githubTimeline(choices[0]?.[1]?.data)[0]||null;
}
export function softwareOverviewHtml(state,cache) {
  const projects=state.softwareProjects||[],stats=softwareOverview(state);
  const events=projects.map(project=>({project,event:recentEvent(cache,project)}))
    .filter(item=>item.event).sort((a,b)=>b.event.date.localeCompare(a.event.date)).slice(0,8);
  return '<div class="page-heading"><div><h2>软件开发记录</h2><p>统一查看软件项目、功能开发需求及 GitHub 开发动态。</p></div>'+
    button('＋ 添加软件','software-new','','pill')+'</div>'+
    '<p class="section-copy">已登记 '+stats.softwares+' 个软件</p>'+
    statCards(stats)+
    '<section class="panel"><h2>软件项目</h2><div class="software-project-list">'+
    (projects.length?[...projects].sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)).map(project=>{
      const counts=softwareCounts(project),latest=recentEvent(cache,project);
      return '<article class="software-project-card"><div class="panel-head"><div><h3>'+esc(project.title)+'</h3>'+
        '<p class="section-copy">'+esc(project.description||'尚未填写软件简介')+'</p></div>'+
        '<span class="badge">'+esc(softwareStatuses.find(([id])=>id===project.status)?.[1]||'开发中')+'</span></div>'+
        '<div class="software-project-meta"><small>待开发 '+counts.todo+'</small><small>开发中 '+counts.doing+
        '</small><small>已完成 '+counts.done+'</small></div>'+
        '<p class="section-copy">'+esc(project.repository||'尚未关联 GitHub')+
        (project.repository?' · '+esc(project.branch):'')+'</p>'+
        (latest?'<p class="section-copy">最近开发：'+esc(latest.date.slice(0,10))+' · '+esc(latest.description)+'</p>':'')+
        '<div class="tool-actions">'+button('查看软件','software-open',project.id,'pill')+
        button('编辑','software-edit',project.id)+'</div></article>';
    }).join(''):'<p class="section-copy">尚未添加软件。</p>')+'</div></section>'+
    '<section class="panel"><h2>最近开发动态</h2>'+
      (events.length?events.map(({project,event})=>
        '<div class="software-activity-row"><div><strong>'+esc(project.title)+'</strong>'+
        '<p class="section-copy">'+esc(event.date.slice(0,10))+' · '+esc(event.description)+'</p></div>'+
        button('打开','software-open',project.id)+'</div>').join(''):
        '<p class="section-copy">关联 GitHub 仓库后，可以查看近期提交与自动化测试记录。</p>')+
    '</section>';
}
function featureList(state,project,status){
  const rows=project.features.filter(f=>f.status===status);
  return '<div class="page-heading"><div><h2>'+({todo:'待开发功能',doing:'开发中功能',done:'已完成开发的功能'}[status])+
    '</h2><p>共 '+rows.length+' 项</p></div>'+button('＋ 添加功能','software-feature-new','','pill')+'</div>'+
    '<div class="software-feature-grid">'+(rows.length?rows.map(feature=>{
      const [kind,id]=feature.taskRef.split(':');
      const task=kind==='entity'?state.entities.find(e=>e.id===id):
        kind==='board'?state.boardTasks.find(e=>e.id===id):null;
      return '<article class="panel software-feature-card"><div class="panel-head"><h3>'+esc(feature.title)+'</h3>'+
        '<span class="badge">'+esc(feature.priority)+'</span></div>'+
        (feature.description?'<p class="long-text">'+esc(feature.description)+'</p>':'')+
        (feature.notes?'<p class="section-copy">'+esc(feature.notes)+'</p>':'')+
        (task?'<p class="section-copy">关联任务：'+esc(task.title)+'</p>':'')+
        (feature.commits.length?'<p class="section-copy">关联提交：'+feature.commits.map(sha=>{
          const href=safeUrl('https://github.com/'+project.repository+'/commit/'+sha);
          return href?'<a href="'+href+'" target="_blank" rel="noopener noreferrer">'+esc(sha.slice(0,8))+'</a>':esc(sha.slice(0,8));
        }).join('、')+'</p>':'')+
        '<div class="tool-actions">'+featureStatuses.filter(([id])=>id!==feature.status)
          .map(([id,name])=>button('移至'+name,'software-feature-status',project.id+'|'+feature.id+'|'+id)).join('')+
          button('编辑','software-feature-edit',feature.id)+
          button('删除','software-feature-delete',feature.id,'text-button danger-button')+
        '</div></article>';
    }).join(''):'<div class="panel"><p class="section-copy">暂时没有符合条件的功能需求。</p></div>')+'</div>';
}
function historyPanel(project,settings) {
  if(!project.repository)return '<section class="panel"><h2>GitHub 开发时间线</h2>'+
    '<p class="section-copy">请先编辑软件信息，填写 GitHub 仓库和分支。</p></section>';
  const {cache,from,to,range,summaryMode,full}=settings;
  const result=cache.get([project.id,project.repository,project.branch,from,to].join('|'));
  const data=result?.data,rows=githubTimeline(data);
  const saved=project.summaries.find(s=>s.from===from&&s.to===to);
  let historyBody='';
  if(result?.pending)historyBody='<p class="section-copy">正在读取 GitHub 开发记录……</p>';
  else if(result?.error)historyBody='<p role="alert" class="error-message">'+esc(result.error)+'</p>';
  else if(!data)historyBody='<p class="section-copy">点击「刷新 GitHub」读取最新开发历史。</p>';
  else if(full&&summaryMode){
    historyBody='<div class="software-summary"><p class="long-text">'+esc(saved?.text||githubHistorySummary(data))+'</p>'+
      '<div class="tool-actions">'+button(saved?'编辑总结':'保存并编辑总结','software-summary-edit')+
      (saved?button('恢复自动生成','software-summary-reset'):'')+'</div></div>';
  }else{
    historyBody='<div class="software-timeline">'+(full?rows:rows.slice(0,5)).map(row=>
      '<div class="software-timeline-row"><div class="software-timeline-event">'+
      '<small>'+esc(row.date.slice(0,10))+' · '+esc(row.source)+'</small>'+
      '<p>'+esc(row.description)+'</p>'+
      (row.sha?'<small>'+esc(row.sha.slice(0,8))+'</small>':'')+
      (safeUrl(row.url)?'<a href="'+esc(row.url)+'" target="_blank" rel="noopener noreferrer">查看 GitHub 记录</a>':'')+
      '</div></div>').join('')+
      (rows.length?'':'<p class="section-copy">所选时间段暂无记录。</p>')+'</div>';
  }
  return '<section class="panel software-history-panel"><div class="panel-head"><div><h2>GitHub 开发'+
    (full?'时间线':'动态')+'</h2><p class="section-copy">'+esc(project.repository)+' · '+esc(project.branch)+'</p></div>'+
    button('刷新 GitHub','software-history-refresh',project.id,'pill')+'</div>'+
    (full?'<div class="software-history-controls">'+[['7','最近 7 天'],['30','最近 30 天'],['custom','自定义日期']]
      .map(([id,title])=>button(title,'software-range',id,range===id?'pill':'text-button')).join('')+
      (range==='custom'?'<label>开始日期<input id="software-date-from" type="date" value="'+esc(from)+'"></label>'+
        '<label>结束日期<input id="software-date-to" type="date" value="'+esc(to)+'"></label>':'')+
      '</div><div class="software-history-switch">'+
      button('开发时间线','software-history-mode','timeline',summaryMode?'text-button':'pill')+
      button('开发总结','software-history-mode','summary',summaryMode?'pill':'text-button')+'</div>':'')+
    historyBody+(data?.warnings?.length?'<p class="section-copy">'+esc(data.warnings.join(' '))+'</p>':'')+'</section>';
}
export function softwareDetailHtml(state,project,settings){
  const {section='overview',timeline=false}=settings;
  const counts=softwareCounts(project);
  const linked=project.projectId?state.entities.find(e=>e.id===project.projectId):null;
  const header='<div class="page-heading"><div>'+button('‹ 软件列表','software-back')+
    '<h2>'+esc(project.title)+'</h2><p>'+esc(project.description||'')+'</p></div>'+
    '<div class="tool-actions">'+button('编辑软件','software-edit',project.id)+
    button('删除软件','software-delete',project.id,'text-button danger-button')+'</div></div>';
  const nav=!timeline?'<div class="software-section-switch" role="group" aria-label="软件功能分类">'+
    [['overview','总览'],['todo','待开发'],['doing','开发中'],['done','已完成']].map(([id,name])=>
      button(name,'software-section',id,section===id?'pill':'text-button')).join('')+'</div>':'';
  if(timeline)return header+button('‹ 返回软件总览','software-timeline-back')+
    historyPanel(project,{...settings,full:true});
  if(section!=='overview')return header+nav+featureList(state,project,section);
  const folder=project.folderName||project.folderPath;
  return header+nav+statCards(counts)+
    '<section class="panel"><div class="panel-head"><h2>软件信息</h2>'+
    button('编辑关联设置','software-edit',project.id)+'</div>'+
    '<p class="section-copy">状态：'+esc(softwareStatuses.find(([id])=>id===project.status)?.[1]||'开发中')+'</p>'+
    (linked?'<p class="section-copy">关联项目：'+esc(linked.title)+'</p>':'')+
    '<p class="section-copy">本地文件夹：'+esc(folder||'未关联')+'</p>'+
    '<p class="section-copy">GitHub：'+esc(project.repository||'未关联')+
    (project.repository?' · '+esc(project.branch):'')+'</p>'+
    (folder?'<div class="tool-actions">'+button('查看本地目录','software-folder-view',project.id)+'</div>':'')+
    '</section><section class="panel"><div class="panel-head"><h2>功能需求</h2>'+
    button('＋ 添加功能','software-feature-new','','pill')+'</div>'+
    '<div class="software-requirement-links">'+featureStatuses.map(([id,name])=>
      '<div class="software-requirement-link"><span>'+name+'：'+counts[id]+' 项</span>'+
      button('查看','software-section',id)+'</div>').join('')+'</div></section>'+
    '<div class="tool-actions">'+button('查看完整开发时间线','software-timeline-open','','pill')+'</div>'+
    historyPanel(project,{...settings,full:false});
}
