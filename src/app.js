import {key,today,initialState,setProgress,stats,calendarDays,validateTask,dateKey,deadlineLabel,upcomingTask,dailyStats,normalizeState,upsertItem,toggleCompletion} from './model.js';
let state;try{const raw=localStorage.getItem(key);state=raw?normalizeState(JSON.parse(raw)):initialState();}catch{state=initialState();}
state.habits ||= {};state.journals ||= {};if(state.journal&&!state.journals[today()])state.journals[today()]=state.journal;let journalDate=today();let storageWarning='';
let page='待办与计划',selected=today(),month=new Date().getMonth(),year=new Date().getFullYear(),editing=null;
const app=document.querySelector('#app'),dialog=document.querySelector('#editor'),form=document.querySelector('#edit-form');
const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const nav=[['⌂','首页'],['☷','待办与计划'],['▣','阅读打卡'],['⌁','每日锻炼'],['▤','记账本'],['♧','心情日记'],['♧','今日热点'],['▦','工作空间'],['▥','洞察复盘']];
const save=()=>{try{localStorage.setItem(key,JSON.stringify(state));storageWarning='';return true;}catch{storageWarning='本次更改未能保存，请导出数据备份';toast(storageWarning);return false;}};
function toast(message){const el=document.querySelector('#toast');el.textContent=message;el.classList.add('visible');setTimeout(()=>el.classList.remove('visible'),2200);}
function taskCard(t){return `<article class="task ${escape(t.color)} ${t.done?'done':''}"><div class="task-top"><input class="check" type="checkbox" data-check="${t.id}" aria-label="完成 ${escape(t.title)}" ${t.done?'checked':''}><button class="task-title" data-edit="${t.id}">${escape(t.title)}</button></div>${t.notes?`<p class="task-note">${escape(t.notes)}</p>`:''}<div class="tags"><span class="tag">${escape(t.priority)}</span><span>${t.done?'已完成':'待完成'}</span><button class="edit-mini" data-edit="${t.id}" aria-label="编辑 ${escape(t.title)}">✎</button></div></article>`;}
function projectCard(t,index){return `<article class="project ${t.done?'done':''}"><div class="project-header ${escape(t.color)}"><input class="check" type="checkbox" data-check="${t.id}" aria-label="完成 ${escape(t.title)}" ${t.done?'checked':''}><button class="task-title" data-edit="${t.id}">${escape(t.title)}</button><span class="deadline">${escape(deadlineLabel(t))}</span></div><div class="project-body"><div class="project-meta"><span style="font-size:9px;color:#b8aaa0">目标日期 ${escape(t.date)}</span><button class="note-button" data-edit="${t.id}">✎ 备注</button></div><ul>${t.notes.split('\n').filter(Boolean).map(n=>`<li>${escape(n)}</li>`).join('')}</ul><div class="progress"><button data-progress="${t.id}" data-step="-10" aria-label="减少 ${escape(t.title)} 的进度">−</button><progress value="${t.progress||0}" max="100" aria-label="${escape(t.title)} 的进度"></progress><small>${t.progress||0}%</small><button data-progress="${t.id}" data-step="10" aria-label="增加 ${escape(t.title)} 的进度">+</button></div></div></article>`;}
function ideasPanel(){return `<section class="panel"><header class="panel-head"><h2><i class="dot"></i>想法<small>${state.ideas.length} 个</small></h2><button class="pill" data-new="idea">＋ 新建</button></header>${state.ideas.map(i=>`<article class="idea ${escape(i.color)}" tabindex="0" role="button" data-edit="${i.id}" aria-label="编辑想法 ${escape(i.title)}"><h3>${escape(i.title)}</h3><p>${escape(i.notes)}</p></article>`).join('')||'<div class="empty">记录一个新的想法吧</div>'}</section>`;}
function dashboard(){const tasks=state.tasks.filter(t=>t.type==='today'&&t.date===selected),s=stats(tasks);return `<div class="stack"><section class="panel"><header class="panel-head"><h2><i class="dot"></i>今日计划<small>${selected===today()?'今天':escape(selected)} ${s.done}/${s.total}</small></h2><button class="pill" data-new="today">＋ 新建</button></header><div class="today-grid">${tasks.map(taskCard).join('')}</div>${!tasks.length?'<div class="empty">这一天还没有计划，写下第一件事吧。</div>':''}</section><section class="panel"><header class="panel-head"><h2><i class="dot" style="background:var(--gold)"></i>近日待办<small>${stats(state.tasks.filter(t=>t.type!=='today')).done}/${state.tasks.filter(t=>t.type!=='today').length}</small></h2><button class="pill gold" data-new="短期">＋ 新建</button></header>${['短期','中期','长期'].map((group,g)=>{const ts=state.tasks.filter(t=>t.type===group);return `<div class="group-head">${group}<small>${stats(ts).done}/${ts.length}</small></div><div class="project-grid">${ts.map((t,i)=>projectCard(t,g*2+i)).join('')}</div>`;}).join('')}</section>${ideasPanel()}</div>`;}
function calendar(){return `<div class="calendar-wrap"><div class="calendar-title"><span>${year}年 ${month+1}月</span><button class="calendar-today" data-today>今天</button><div class="calendar-controls"><button data-month="-1" aria-label="上个月">‹</button><button data-month="1" aria-label="下个月">›</button></div></div><div class="weekdays">${'一二三四五六日'.split('').map(d=>`<span>${d}</span>`).join('')}</div><div class="calendar-grid">${calendarDays(year,month).map(d=>{const value=dateKey(d);return `<button data-date="${value}" aria-label="${value}" class="${d.getMonth()!==month?'outside ':''}${value===selected?'selected ':''}${value===today()?'today':''}">${d.getDate()}</button>`;}).join('')}</div></div>`;}
function charts(){const ts=state.tasks,s=stats(ts),daily=dailyStats(ts,selected),a=ts.filter(t=>t.priority==='重要').length,b=ts.filter(t=>t.priority==='一般').length;return `<div class="chart-block"><div class="chart-title"><span>☆</span>总进度</div><div class="ring" style="--value:${s.percent}%"><div class="ring-inner"><strong>${s.percent}%</strong><small>完成率</small></div></div></div><div class="chart-block"><div class="chart-title"><span>☆</span>${selected===today()?'今日':escape(selected)}计划</div><div class="bars"><div class="bar-item"><span class="bar-num">${daily.done}</span><div class="bar" style="height:${daily.total?daily.done/daily.total*85:0}px"></div><span class="bar-label">已完成</span></div><div class="bar-item"><span class="bar-num">${daily.total-daily.done}</span><div class="bar" style="height:${daily.total?(daily.total-daily.done)/daily.total*85:0}px;background:#e6dfd8"></div><span class="bar-label">待完成</span></div></div><div class="mini-legend">每一步，都算数。</div></div><div class="chart-block"><div class="chart-title"><span>☆</span>待办分布</div><div class="donut-row"><div class="donut ${ts.length?'':'empty-chart'}" style="--a:${ts.length?a/ts.length*100:0}%;--b:${ts.length?(a+b)/ts.length*100:0}%" role="img" aria-label="重要 ${a}，一般 ${b}，随手 ${ts.length-a-b}"></div><div class="legend">${['重要','一般','随手'].map((n,i)=>`<div><i class="legend-dot" style="background:${['#a76c76','#b6a16c','#9a91ad'][i]}"></i>${n} ${[a,b,ts.length-a-b][i]}</div>`).join('')}</div></div></div>`;}
function backupControls(){return `<div class="tool-actions"><button class="pill" data-export>导出数据</button><button class="text-button" data-import>导入备份</button><input class="import-file" type="file" id="import-file" accept="application/json,.json"></div>`;}
function secondary(){
  if(page==='洞察复盘')return `<section class="panel"><div class="page-heading"><h2>洞察复盘</h2>${backupControls()}</div>${charts()}</section>`;
  if(page==='工作空间')return `<section class="panel"><div class="page-heading"><h2>工作空间</h2>${backupControls()}</div><p class="section-copy">管理计划和灵感，导出备份或恢复到本浏览器。导入前可先保存当前数据。</p><button class="pill" data-nav="待办与计划">打开计划面板</button></section>${ideasPanel()}`;
  if(page==='今日热点')return `<section class="panel"><div class="page-heading"><h2>今日热点</h2></div><p class="section-copy">打开以下网站查看实时榜单。</p><div class="news-grid">${[['知乎热榜','https://www.zhihu.com/hot','关注正在讨论的问题'],['微博热搜','https://s.weibo.com/top/summary','查看热门话题'],['哔哩哔哩热门','https://www.bilibili.com/v/popular/all','发现热门视频'],['GitHub Trending','https://github.com/trending','发现今日热门开源项目']].map(([title,url,desc])=>`<a class="news-link" href="${url}" target="_blank" rel="noopener noreferrer"><strong>${title} ↗</strong><span>${desc}</span></a>`).join('')}</div></section>`;
  if(page==='心情日记')return `<section class="panel"><div class="page-heading"><h2>心情日记</h2><small class="save-status" role="status">${storageWarning||'自动保存到此浏览器'}</small></div><label class="journal-date">日记日期<input type="date" id="journal-date" value="${journalDate}" required></label><textarea class="journal" id="journal" placeholder="今天有什么值得记录的事？">${escape(state.journals[journalDate]||'')}</textarea></section>`;
  if(page==='阅读打卡'||page==='每日锻炼'){
    const reading=page==='阅读打卡',habit=reading?'reading':'exercise',checked=state.habits[selected+habit];
    const history=Object.keys(state.habits).filter(k=>k.endsWith(habit)&&state.habits[k]).sort().reverse();
    return `<section class="panel"><div class="page-heading"><h2>${page}</h2><small>${selected}</small></div>${reading?'<div class="reading-card"><div class="reading-cover">📖</div><div><h3>认知觉醒</h3><p>每天阅读一点，给思考留一点空间。</p></div></div>':''}<div class="habit-row"><span>${reading?'阅读 20 页':'运动 30 分钟'}</span><button data-habit="${habit}" class="${checked?'checked':''}">${checked?'✓ 已打卡，点击撤销':'完成打卡'}</button></div><h3>打卡记录 · ${history.length} 天</h3>${history.slice(0,30).map(k=>`<div class="history-row"><span>${k.slice(0,10)}</span><span>✓ 已完成</span></div>`).join('')||'<p class="section-copy">从第一次打卡开始，记录你的坚持。</p>'}</section>`;
  }
  return `<section class="panel"><div class="page-heading"><h2>记账本</h2><button class="pill" data-expense="new">＋ 记一笔</button></div>${(state.expenses||[]).map(e=>`<div class="habit-row"><div class="entry-main"><span>${escape(e.title)}</span><small>${escape(e.date||today())}</small></div><div class="entry-actions"><span>¥ ${Number(e.amount).toFixed(2)}</span><button class="text-button" data-expense="${escape(e.id)}" aria-label="编辑支出 ${escape(e.title)}">编辑</button><button class="text-button" data-delete-expense="${escape(e.id)}" aria-label="删除支出 ${escape(e.title)}">删除</button></div></div>`).join('')||'<div class="empty">记录每一笔日常开支</div>'}<div class="habit-row"><strong>总支出</strong><strong>¥ ${(state.expenses||[]).reduce((n,e)=>n+Number(e.amount),0).toFixed(2)}</strong></div></section>`;
}
function render(){const upcoming=upcomingTask(state.tasks);const dayTasks=state.tasks.filter(t=>t.type==='today'&&t.date===today()),s=stats(dayTasks),recent=state.tasks.filter(t=>t.type!=='today'&&!t.done).length,hour=new Date().getHours(),greet=hour<12?'早上好':hour<18?'下午好':'晚上好';app.innerHTML=`<aside><div class="brand"><div class="avatar">♙</div><div class="brand-text"><strong>weiwei</strong><small>weiwei 的工作台</small></div></div><nav>${nav.map(([icon,name],i)=>`${i===1?'<div class="nav-label">功能模块</div>':i===8?'<div class="nav-label">统计</div>':''}<button data-nav="${name}" class="${page===name?'active':''}" aria-label="${name}"><span>${icon}</span><span class="nav-text">${name}</span></button>`).join('')}</nav><div class="sidebar-foot">数据保存在此浏览器</div></aside><main><header class="hero"><div><h1>${greet}，weiwei ☀</h1><div class="date-line">${new Date().toLocaleDateString('zh-CN',{year:'numeric',month:'long',day:'numeric',weekday:'long'})}</div><div class="greeting-note">☁ 慢慢来，让每一天都有小小的收获</div></div><div class="summary"><div class="summary-card"><b>${s.done}</b><em>/${s.total}</em><p>今日计划</p><small>一步一步，刚刚好</small><span class="doodle">♧</span></div><div class="summary-card gold"><b>${recent}</b><p>近日待办</p><small>短期 · 中期 · 长期</small><span class="doodle">♞</span></div><button class="summary-card reminder" ${upcoming?`data-edit="${upcoming.id}"`:'data-nav="待办与计划"'}><p>截止提醒</p><strong>${upcoming?escape(upcoming.title):'当前没有待完成项目'}</strong><small>${upcoming?escape(deadlineLabel(upcoming)):'安排下一件想做的事'}</small></button><button class="summary-card lilac" data-new="idea"><b>${state.ideas.length}</b><p>灵感想法</p><small>随手记录灵感</small><span class="doodle">☁</span></button></div></header><div class="layout"><div>${['首页','待办与计划'].includes(page)?dashboard():`<div class="stack">${secondary()}</div>`}</div><section class="right-rail" aria-label="日历与统计">${calendar()}<button class="idea-add" data-new="idea">＋ 写一个想法</button>${charts()}</section></div><p class="footer-note">FocusOS · 认真生活，也给自己留一点空白</p></main>`;}
const originalForm=form.innerHTML;
function restoreForm(){form.innerHTML=originalForm;delete form.dataset.expense;}
function edit(id,type){
  restoreForm();editing=id||null;
  const item=[...state.tasks,...state.ideas].find(t=>t.id===id);
  form.reset();form.elements.title.value=item?.title||'';
  form.elements.type.value=item?(state.ideas.includes(item)?'idea':item.type):type;
  form.elements.priority.value=item?.priority||'一般';form.elements.date.value=item?.date||selected;
  form.elements.notes.value=item?.notes||'';form.elements.color.value=item?.color||'rose';
  document.querySelector('#dialog-title').textContent=item?'编辑内容':type==='idea'?'记录想法':'新建计划';
  document.querySelector('#delete-item').hidden=!item;dialog.showModal();form.elements.title.focus();
}
function exportData(){const a=document.createElement('a');const url=URL.createObjectURL(new Blob([JSON.stringify(state,null,2)],{type:'application/json'}));a.href=url;a.download='focusos-backup.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
app.addEventListener('click',e=>{
  const el=e.target.closest('button,[data-edit]');if(!el)return;
  if(el.dataset.nav){page=el.dataset.nav;render();}
  else if(el.dataset.new)edit(null,el.dataset.new);
  else if(el.dataset.edit)edit(el.dataset.edit);
  else if(el.dataset.progress){state.tasks=state.tasks.map(t=>t.id===el.dataset.progress?setProgress(t,(t.progress||0)+Number(el.dataset.step)):t);save();render();}
  else if(el.dataset.month){const date=new Date(year,month+Number(el.dataset.month),1);year=date.getFullYear();month=date.getMonth();render();}
  else if(el.hasAttribute('data-today')){selected=today();year=new Date().getFullYear();month=new Date().getMonth();render();}
  else if(el.dataset.date){selected=el.dataset.date;const date=new Date(selected+'T12:00:00');year=date.getFullYear();month=date.getMonth();render();}
  else if(el.dataset.habit){const k=selected+el.dataset.habit;state.habits[k]=!state.habits[k];save();render();}
  else if(el.hasAttribute('data-export'))exportData();
  else if(el.hasAttribute('data-import'))document.querySelector('#import-file').click();
  else if(el.dataset.expense)editExpense(el.dataset.expense);
  else if(el.dataset.deleteExpense){state.expenses=state.expenses.filter(t=>t.id!==el.dataset.deleteExpense);const saved=save();render();if(saved)toast('支出已删除');}
});
app.addEventListener('change',async e=>{
  if(e.target.dataset.check){state.tasks=state.tasks.map(t=>t.id===e.target.dataset.check?toggleCompletion(t,e.target.checked):t);save();render();}
  else if(e.target.id==='journal-date'&&e.target.value){journalDate=e.target.value;render();}
  else if(e.target.id==='import-file'){
    const file=e.target.files[0];if(!file)return;
    try{if(file.size>5*1024*1024)throw new Error('备份文件不能超过 5 MB');const imported=normalizeState(JSON.parse(await file.text()));
      const previous=state;state=imported;if(!save()){state=previous;return;}render();toast('备份已恢复');
    }catch(error){toast(error instanceof SyntaxError?'备份文件不是有效的 JSON':error.message);}
  }
});
app.addEventListener('input',e=>{if(e.target.id==='journal'){state.journals[journalDate]=e.target.value;state.journal='';const ok=save();document.querySelector('.save-status').textContent=ok?'已保存':storageWarning;}});
app.addEventListener('keydown',e=>{if(e.target.matches('.idea')&&(e.key==='Enter'||e.key===' ')){e.preventDefault();edit(e.target.dataset.edit);}});
form.addEventListener('click',e=>{
  if(e.target.closest('[data-close]'))dialog.close();
  else if(e.target.closest('#delete-item')){state.tasks=state.tasks.filter(t=>t.id!==editing);state.ideas=state.ideas.filter(t=>t.id!==editing);const saved=save();dialog.close();render();if(saved)toast('已删除');}
});
form.addEventListener('submit',e=>{
  e.preventDefault();
  if(form.dataset.expense){
    const title=form.elements.title.value.trim(),amount=Number(form.elements.amount.value),date=form.elements.date.value;
    if(!title||!Number.isFinite(amount)||amount<=0||!date)return;
    state.expenses=upsertItem(state.expenses||[],{id:editing||crypto.randomUUID(),title,amount,date});
    const saved=save();dialog.close();render();if(saved)toast('支出已保存');return;
  }
  let data;try{data=validateTask(Object.fromEntries(new FormData(form)));}catch(error){toast(error.message);return;}
  const old=[...state.tasks,...state.ideas].find(t=>t.id===editing);
  const item={...old,...data,id:editing||crypto.randomUUID(),done:old?.done||false,progress:old?.progress||0};
  if(data.type==='idea'){state.tasks=state.tasks.filter(t=>t.id!==editing);state.ideas=upsertItem(state.ideas,item);}
  else{state.ideas=state.ideas.filter(t=>t.id!==editing);state.tasks=upsertItem(state.tasks,item);}
  const saved=save();dialog.close();if(data.type==='today'){selected=data.date;const date=new Date(selected+'T12:00:00');year=date.getFullYear();month=date.getMonth();page='待办与计划';}render();if(saved)toast('已保存');
});
function editExpense(id){
  editing=id==='new'?null:id;const item=(state.expenses||[]).find(e=>e.id===editing);form.dataset.expense='1';
  form.innerHTML=`<div class="dialog-heading"><h2>${item?'编辑支出':'记一笔支出'}</h2><button type="button" data-close aria-label="关闭">×</button></div><label>用途<input name="title" value="${escape(item?.title||'')}" required maxlength="120" placeholder="例如：午餐"></label><label>金额（元）<input name="amount" type="number" value="${item?.amount||''}" min="0.01" step="0.01" required></label><label>日期<input name="date" type="date" value="${item?.date||selected}" required></label><div class="dialog-actions"><button type="button" data-close>取消</button><button class="primary" type="submit">保存</button></div>`;
  dialog.showModal();form.elements.title.focus();
}
dialog.addEventListener('close',restoreForm);
render();
