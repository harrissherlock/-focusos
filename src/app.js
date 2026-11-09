import {key,today,initialState,setProgress,stats,calendarDays,validateTask,dateKey,deadlineLabel,upcomingTask,dailyStats,normalizeState,upsertItem,toggleCompletion,filterTasks,validateExercise,exerciseState,expenseSummary,dueReminders} from './model.js';
let state;try{const raw=localStorage.getItem(key);state=raw?normalizeState(JSON.parse(raw)):initialState();}catch{state=initialState();}
state.habits ||= {};state.journals ||= {};if(state.journal&&!state.journals[today()])state.journals[today()]=state.journal;let journalDate=today();let storageWarning='';
const exercise=exerciseState(state);state.exerciseGoal=exercise.goal;state.exerciseRecords=exercise.records;
let taskFilters={query:'',status:'all',priority:'all'},allDates=false,expenseMonth='all',undoState=null;
let page='待办与计划',selected=today(),month=new Date().getMonth(),year=new Date().getFullYear(),editing=null;
const app=document.querySelector('#app'),dialog=document.querySelector('#editor'),form=document.querySelector('#edit-form');
const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const nav=[['⌂','首页'],['☷','待办与计划'],['⌁','每日锻炼'],['▤','记账本'],['♧','心情日记'],['♧','今日热点'],['▦','工作空间'],['▥','洞察复盘']];
const save=()=>{try{localStorage.setItem(key,JSON.stringify(state));storageWarning='';return true;}catch{storageWarning='本次更改未能保存，请导出数据备份';toast(storageWarning);return false;}};
function toast(message){const el=document.querySelector('#toast');el.textContent=message;el.classList.add('visible');setTimeout(()=>el.classList.remove('visible'),2200);}
function taskCard(t){return `<article class="task ${escape(t.color)} ${t.done?'done':''}"><div class="task-top"><input class="check" type="checkbox" data-check="${t.id}" aria-label="完成 ${escape(t.title)}" ${t.done?'checked':''}><button class="task-title" data-edit="${t.id}">${escape(t.title)}</button></div>${t.notes?`<p class="task-note">${escape(t.notes)}</p>`:''}<div class="tags"><span class="tag">${escape(t.priority)}</span><span>${t.done?'已完成':'待完成'}</span>${allDates?`<span>${escape(t.date)}</span>`:''}<button class="edit-mini" data-edit="${t.id}" aria-label="编辑 ${escape(t.title)}">✎</button></div></article>`;}
function projectCard(t,index){return `<article class="project ${t.done?'done':''}"><div class="project-header ${escape(t.color)}"><input class="check" type="checkbox" data-check="${t.id}" aria-label="完成 ${escape(t.title)}" ${t.done?'checked':''}><button class="task-title" data-edit="${t.id}">${escape(t.title)}</button><span class="deadline">${escape(deadlineLabel(t))}</span></div><div class="project-body"><div class="project-meta"><span style="font-size:9px;color:#b8aaa0">目标日期 ${escape(t.date)}</span><button class="note-button" data-edit="${t.id}">✎ 备注</button></div><ul>${t.notes.split('\n').filter(Boolean).map(n=>`<li>${escape(n)}</li>`).join('')}</ul><div class="progress"><button data-progress="${t.id}" data-step="-10" aria-label="减少 ${escape(t.title)} 的进度">−</button><progress value="${t.progress||0}" max="100" aria-label="${escape(t.title)} 的进度"></progress><small>${t.progress||0}%</small><button data-progress="${t.id}" data-step="10" aria-label="增加 ${escape(t.title)} 的进度">+</button></div></div></article>`;}
function ideasPanel(){return `<section class="panel"><header class="panel-head"><h2><i class="dot"></i>想法<small>${state.ideas.length} 个</small></h2><button class="pill" data-new="idea">＋ 新建</button></header>${state.ideas.map(i=>`<article class="idea ${escape(i.color)}" tabindex="0" role="button" data-edit="${i.id}" aria-label="编辑想法 ${escape(i.title)}"><h3>${escape(i.title)}</h3><p>${escape(i.notes)}</p></article>`).join('')||'<div class="empty">记录一个新的想法吧</div>'}</section>`;}
function dashboard(){const scope=state.tasks.filter(t=>t.type==='today'&&(allDates||t.date===selected)),tasks=filterTasks(scope,taskFilters),s=stats(scope);return `<div class="stack">${filterControls()}<section class="panel"><header class="panel-head"><h2><i class="dot"></i>${allDates?'每日计划':'今日计划'}<small>${allDates?'所有日期':selected===today()?'今天':escape(selected)} ${s.done}/${s.total}</small></h2><button class="pill" data-new="today">＋ 新建</button></header><div class="today-grid">${tasks.map(taskCard).join('')}</div>${!tasks.length?'<div class="empty">没有符合条件的计划。</div>':''}</section><section class="panel"><header class="panel-head"><h2><i class="dot" style="background:var(--gold)"></i>近日待办<small>${stats(state.tasks.filter(t=>t.type!=='today')).done}/${state.tasks.filter(t=>t.type!=='today').length}</small></h2><button class="pill gold" data-new="短期">＋ 新建</button></header>${['短期','中期','长期'].map((group,g)=>{const ts=filterTasks(state.tasks.filter(t=>t.type===group),taskFilters);return `<div class="group-head">${group}<small>${stats(ts).done}/${ts.length}</small></div><div class="project-grid">${ts.map((t,i)=>projectCard(t,g*2+i)).join('')}</div>`;}).join('')}</section>${ideasPanel()}</div>`;}
function calendar(){return `<div class="calendar-wrap"><div class="calendar-title"><span>${year}年 ${month+1}月</span><button class="calendar-today" data-today>今天</button><div class="calendar-controls"><button data-month="-1" aria-label="上个月">‹</button><button data-month="1" aria-label="下个月">›</button></div></div><div class="weekdays">${'一二三四五六日'.split('').map(d=>`<span>${d}</span>`).join('')}</div><div class="calendar-grid">${calendarDays(year,month).map(d=>{const value=dateKey(d);return `<button data-date="${value}" aria-label="${value}" class="${d.getMonth()!==month?'outside ':''}${value===selected?'selected ':''}${value===today()?'today':''}">${d.getDate()}</button>`;}).join('')}</div></div>`;}
function charts(){const ts=state.tasks,s=stats(ts),daily=dailyStats(ts,selected),a=ts.filter(t=>t.priority==='重要').length,b=ts.filter(t=>t.priority==='一般').length;return `<div class="chart-block"><div class="chart-title"><span>☆</span>总进度</div><div class="ring" style="--value:${s.percent}%"><div class="ring-inner"><strong>${s.percent}%</strong><small>完成率</small></div></div></div><div class="chart-block"><div class="chart-title"><span>☆</span>${selected===today()?'今日':escape(selected)}计划</div><div class="bars"><div class="bar-item"><span class="bar-num">${daily.done}</span><div class="bar" style="height:${daily.total?daily.done/daily.total*85:0}px"></div><span class="bar-label">已完成</span></div><div class="bar-item"><span class="bar-num">${daily.total-daily.done}</span><div class="bar" style="height:${daily.total?(daily.total-daily.done)/daily.total*85:0}px;background:#e6dfd8"></div><span class="bar-label">待完成</span></div></div><div class="mini-legend">每一步，都算数。</div></div><div class="chart-block"><div class="chart-title"><span>☆</span>待办分布</div><div class="donut-row"><div class="donut ${ts.length?'':'empty-chart'}" style="--a:${ts.length?a/ts.length*100:0}%;--b:${ts.length?(a+b)/ts.length*100:0}%" role="img" aria-label="重要 ${a}，一般 ${b}，随手 ${ts.length-a-b}"></div><div class="legend">${['重要','一般','随手'].map((n,i)=>`<div><i class="legend-dot" style="background:${['#a76c76','#b6a16c','#9a91ad'][i]}"></i>${n} ${[a,b,ts.length-a-b][i]}</div>`).join('')}</div></div></div>`;}
function backupControls(){return `<div class="tool-actions"><button class="pill" data-export>导出数据</button><button class="text-button" data-import>导入备份</button><input class="import-file" type="file" id="import-file" accept="application/json,.json"></div>`;}
function secondary(){
  if(page==='洞察复盘')return `<section class="panel"><div class="page-heading"><h2>洞察复盘</h2>${backupControls()}</div>${charts()}</section>`;
  if(page==='工作空间')return `<section class="panel"><div class="page-heading"><h2>工作空间</h2>${backupControls()}</div><div class="tool-actions"><button class="text-button" data-notifications>启用浏览器提醒</button></div><p class="section-copy">任务可设置提醒时间。浏览器提醒在页面保持打开时生效。管理计划和灵感，导出备份或恢复到本浏览器。导入前可先保存当前数据。</p><button class="pill" data-nav="待办与计划">打开计划面板</button></section>${ideasPanel()}`;
  if(page==='今日热点')return `<section class="panel"><div class="page-heading"><h2>今日热点</h2></div><p class="section-copy">打开以下网站查看实时榜单。</p><div class="news-grid">${[['知乎热榜','https://www.zhihu.com/hot','关注正在讨论的问题'],['微博热搜','https://s.weibo.com/top/summary','查看热门话题'],['哔哩哔哩热门','https://www.bilibili.com/v/popular/all','发现热门视频'],['GitHub Trending','https://github.com/trending','发现今日热门开源项目']].map(([title,url,desc])=>`<a class="news-link" href="${url}" target="_blank" rel="noopener noreferrer"><strong>${title} ↗</strong><span>${desc}</span></a>`).join('')}</div></section>`;
  if(page==='心情日记')return `<section class="panel"><div class="page-heading"><h2>心情日记</h2><small class="save-status" role="status">${storageWarning||'自动保存到此浏览器'}</small></div><label class="journal-date">日记日期<input type="date" id="journal-date" value="${journalDate}" required></label><textarea class="journal" id="journal" placeholder="今天有什么值得记录的事？">${escape(state.journals[journalDate]||'')}</textarea></section>`;
  if(page==='每日锻炼'){
    const goal=state.exerciseGoal,record=state.exerciseRecords[selected],legacy=state.habits[selected+'exercise'];
    const dates=[...new Set([...Object.keys(state.exerciseRecords),...Object.keys(state.habits).filter(k=>k.endsWith('exercise')&&state.habits[k]).map(k=>k.slice(0,10))])].sort().reverse();
    return `<section class="panel"><div class="page-heading"><h2>每日锻炼</h2><button class="pill" data-goal>设置运动目标</button></div><p class="section-copy">${selected} · ${escape(goal.title)} · 每日目标 ${goal.minutes} 分钟</p><div class="habit-row"><div><strong>${record?record.minutes:legacy?goal.minutes:0} 分钟</strong><p class="section-copy">${record?`当日目标 ${record.target} 分钟 · ${record.minutes>=record.target?'已达成':'继续加油'}`:legacy?'已打卡':'尚未记录'}</p></div><div class="entry-actions"><button data-exercise-record>记录运动</button>${record||legacy?'<button class="text-button" data-exercise-clear>撤销记录</button>':''}</div></div><h3>运动记录 · ${dates.length} 天</h3>${dates.map(date=>{const r=state.exerciseRecords[date];return `<button class="history-row history-button" data-exercise-date="${date}"><span>${date}</span><span>${r?`${r.minutes} / ${r.target} 分钟`:'已打卡'}　编辑</span></button>`;}).join('')||'<p class="section-copy">记录第一次运动，逐步积累。</p>'}</section>`;
  }
  const expense=expenseSummary(state.expenses||[],expenseMonth);
  return `<section class="panel"><div class="page-heading"><h2>记账本</h2><button class="pill" data-expense="new">＋ 记一笔</button></div><label>统计月份<select id="expense-month"><option value="all">全部月份</option>${[...new Set([...(state.expenses||[]).map(e=>e.date.slice(0,7)),...(expenseMonth==='all'?[]:[expenseMonth])])].sort().reverse().map(m=>`<option ${m===expenseMonth?'selected':''}>${m}</option>`).join('')}</select></label>${expense.items.map(e=>`<div class="habit-row"><div class="entry-main"><span>${escape(e.title)}</span><small>${escape(e.date||today())} · ${escape(e.category||'其它')}</small></div><div class="entry-actions"><span>¥ ${Number(e.amount).toFixed(2)}</span><button class="text-button" data-expense="${escape(e.id)}" aria-label="编辑支出 ${escape(e.title)}">编辑</button><button class="text-button" data-delete-expense="${escape(e.id)}" aria-label="删除支出 ${escape(e.title)}">删除</button></div></div>`).join('')||'<div class="empty">记录每一笔日常开支</div>'}<div class="habit-row"><strong>${expenseMonth==='all'?'总支出':expenseMonth+' 支出'}</strong><strong>¥ ${expense.total.toFixed(2)}</strong></div></section>`;
}
function render(){const reminders=dueReminders(state.tasks);const upcoming=upcomingTask(state.tasks);const dayTasks=state.tasks.filter(t=>t.type==='today'&&t.date===today()),s=stats(dayTasks),recent=state.tasks.filter(t=>t.type!=='today'&&!t.done).length,hour=new Date().getHours(),greet=hour<12?'早上好':hour<18?'下午好':'晚上好';app.innerHTML=`<aside><div class="brand"><div class="avatar">♙</div><div class="brand-text"><strong>weiwei</strong><small>weiwei 的工作台</small></div></div><nav>${nav.map(([icon,name],i)=>`${i===1?'<div class="nav-label">功能模块</div>':name==='洞察复盘'?'<div class="nav-label">统计</div>':''}<button data-nav="${name}" class="${page===name?'active':''}" aria-label="${name}"><span>${icon}</span><span class="nav-text">${name}</span></button>`).join('')}</nav><div class="sidebar-foot">数据保存在此浏览器</div></aside><main><header class="hero"><div><h1>${greet}，weiwei ☀</h1><div class="date-line">${new Date().toLocaleDateString('zh-CN',{year:'numeric',month:'long',day:'numeric',weekday:'long'})}</div><div class="greeting-note">☁ 慢慢来，让每一天都有小小的收获</div></div><div class="summary"><div class="summary-card"><b>${s.done}</b><em>/${s.total}</em><p>今日计划</p><small>一步一步，刚刚好</small><span class="doodle">♧</span></div><div class="summary-card gold"><b>${recent}</b><p>近日待办</p><small>短期 · 中期 · 长期</small><span class="doodle">♞</span></div><button class="summary-card reminder" ${upcoming?`data-edit="${upcoming.id}"`:'data-nav="待办与计划"'}><p>截止提醒</p><strong>${upcoming?escape(upcoming.title):'当前没有待完成项目'}</strong><small>${upcoming?escape(deadlineLabel(upcoming)):'安排下一件想做的事'}</small></button><button class="summary-card lilac" data-new="idea"><b>${state.ideas.length}</b><p>灵感想法</p><small>随手记录灵感</small><span class="doodle">☁</span></button></div></header><div class="layout"><div>${reminders.length?`<section class="reminder-list" role="status"><strong>到期提醒 · ${reminders.length}</strong>${reminders.map(t=>`<button class="text-button" data-edit="${t.id}">${escape(t.title)}</button>`).join('')}</section>`:''}${['首页','待办与计划'].includes(page)?dashboard():`<div class="stack">${secondary()}</div>`}</div><section class="right-rail" aria-label="日历与统计">${calendar()}<button class="idea-add" data-new="idea">＋ 写一个想法</button>${charts()}</section></div>${undoState?'<div class="undo-bar" role="status">已删除记录 <button class="text-button" data-undo>撤销删除</button></div>':''}<p class="footer-note">FocusOS · 认真生活，也给自己留一点空白</p></main>`;}
const originalForm=form.innerHTML;
function restoreForm(){form.innerHTML=originalForm;delete form.dataset.expense;delete form.dataset.mode;}
function edit(id,type){
  restoreForm();editing=id||null;
  const item=[...state.tasks,...state.ideas].find(t=>t.id===id);
  form.reset();form.elements.title.value=item?.title||'';
  form.elements.type.value=item?(state.ideas.includes(item)?'idea':item.type):type;
  form.elements.priority.value=item?.priority||'一般';form.elements.date.value=item?.date||selected;
  form.elements.remindAt.value=item?.remindAt||'';form.elements.notes.value=item?.notes||'';form.elements.color.value=item?.color||'rose';
  document.querySelector('#dialog-title').textContent=item?'编辑内容':type==='idea'?'记录想法':'新建计划';
  document.querySelector('#delete-item').hidden=!item;dialog.showModal();form.elements.title.focus();
}
function rememberDeletion(collection,id){const items=state[collection]||[],index=items.findIndex(t=>t.id===id),item=items[index];undoState=()=>{if(item&&!state[collection].some(t=>t.id===id))state[collection].splice(Math.min(index,state[collection].length),0,item);};}
function exportData(){const a=document.createElement('a');const url=URL.createObjectURL(new Blob([JSON.stringify(state,null,2)],{type:'application/json'}));a.href=url;a.download='focusos-backup.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
app.addEventListener('click',e=>{
  const el=e.target.closest('button,[data-edit]');if(!el)return;
  if(el.hasAttribute('data-notifications')){if(!('Notification' in window)){toast('此浏览器不支持系统通知');return;}Notification.requestPermission().then(result=>toast(result==='granted'?'已启用，保持页面打开以接收提醒':'通知未开启，到期事项仍显示在页面内'));}
  else if(el.hasAttribute('data-undo')){undoState();undoState=null;save();render();}
  else if(el.hasAttribute('data-goal'))editExercise('goal');
  else if(el.hasAttribute('data-exercise-record'))editExercise('record');
  else if(el.dataset.exerciseDate){selected=el.dataset.exerciseDate;const date=new Date(selected+'T12:00:00');year=date.getFullYear();month=date.getMonth();editExercise('record');}
  else if(el.hasAttribute('data-exercise-clear')){const date=selected,record=state.exerciseRecords[date],legacy=state.habits[date+'exercise'];undoState=()=>{if(record)state.exerciseRecords[date]=record;if(legacy)state.habits[date+'exercise']=legacy;};delete state.exerciseRecords[date];delete state.habits[date+'exercise'];save();render();}
  else if(el.dataset.nav){page=el.dataset.nav;render();}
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
  else if(el.dataset.deleteExpense){rememberDeletion('expenses',el.dataset.deleteExpense);state.expenses=state.expenses.filter(t=>t.id!==el.dataset.deleteExpense);const saved=save();render();if(saved)toast('支出已删除');}
});
app.addEventListener('change',async e=>{
  if(e.target.id==='expense-month'){expenseMonth=e.target.value;render();}
  else if(e.target.dataset.check){state.tasks=state.tasks.map(t=>t.id===e.target.dataset.check?toggleCompletion(t,e.target.checked):t);save();render();}
  else if(e.target.id==='journal-date'&&e.target.value){journalDate=e.target.value;render();}
  else if(e.target.id==='import-file'){
    const file=e.target.files[0];if(!file)return;
    try{if(file.size>5*1024*1024)throw new Error('备份文件不能超过 5 MB');const imported=normalizeState(JSON.parse(await file.text()));
      const previous=state;state=imported;const exercise=exerciseState(state);state.exerciseGoal=exercise.goal;state.exerciseRecords=exercise.records;if(!save()){state=previous;return;}undoState=null;render();toast('备份已恢复');
    }catch(error){toast(error instanceof SyntaxError?'备份文件不是有效的 JSON':error.message);}
  }
});
app.addEventListener('input',e=>{if(e.target.id==='journal'){state.journals[journalDate]=e.target.value;state.journal='';const ok=save();document.querySelector('.save-status').textContent=ok?'已保存':storageWarning;}});
app.addEventListener('keydown',e=>{if(e.target.matches('.idea')&&(e.key==='Enter'||e.key===' ')){e.preventDefault();edit(e.target.dataset.edit);}});
form.addEventListener('click',e=>{
  if(e.target.closest('[data-close]'))dialog.close();
  else if(e.target.closest('#delete-item')){rememberDeletion(state.tasks.some(t=>t.id===editing)?'tasks':'ideas',editing);state.tasks=state.tasks.filter(t=>t.id!==editing);state.ideas=state.ideas.filter(t=>t.id!==editing);const saved=save();dialog.close();render();if(saved)toast('已删除');}
});
form.addEventListener('submit',e=>{
  e.preventDefault();
  if(form.dataset.mode){
    try{const data=validateExercise({title:form.elements.title.value,minutes:form.elements.minutes.value});
      if(form.dataset.mode==='goal')state.exerciseGoal=data;
      else{state.exerciseRecords[selected]={minutes:data.minutes,target:state.exerciseRecords[selected]?.target||state.exerciseGoal.minutes,title:data.title};delete state.habits[selected+'exercise'];}
      const saved=save();dialog.close();render();if(saved)toast('已保存');
    }catch(error){toast(error.message);}return;
  }
  if(form.dataset.expense){
    const title=form.elements.title.value.trim(),amount=Number(form.elements.amount.value),date=form.elements.date.value;
    if(!title||!Number.isFinite(amount)||amount<=0||!date)return;
    state.expenses=upsertItem(state.expenses||[],{id:editing||crypto.randomUUID(),title,amount,date,category:form.elements.category.value});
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
  form.innerHTML=`<div class="dialog-heading"><h2>${item?'编辑支出':'记一笔支出'}</h2><button type="button" data-close aria-label="关闭">×</button></div><label>用途<input name="title" value="${escape(item?.title||'')}" required maxlength="120" placeholder="例如：午餐"></label><label>金额（元）<input name="amount" type="number" value="${item?.amount||''}" min="0.01" step="0.01" required></label><label>日期<input name="date" type="date" value="${item?.date||selected}" required></label><label>分类<select name="category">${['餐饮','交通','购物','居住','健康','娱乐','其它'].map(c=>`<option ${c===(item?.category||'其它')?'selected':''}>${c}</option>`).join('')}</select></label><div class="dialog-actions"><button type="button" data-close>取消</button><button class="primary" type="submit">保存</button></div>`;
  dialog.showModal();form.elements.title.focus();
}
function filterControls(){return `<form id="task-filters" class="filter-bar"><label>搜索任务<input name="query" placeholder="搜索标题或备注" value="${escape(taskFilters.query)}"></label><label>完成状态<select name="status">${[['all','全部'],['pending','待完成'],['done','已完成']].map(([v,t])=>`<option value="${v}" ${v===taskFilters.status?'selected':''}>${t}</option>`).join('')}</select></label><label>优先级<select name="priority">${['all','重要','一般','随手'].map(v=>`<option value="${v}" ${v===taskFilters.priority?'selected':''}>${v==='all'?'全部':v}</option>`).join('')}</select></label><label class="inline-check"><input name="allDates" type="checkbox" ${allDates?'checked':''}>所有日期</label><button class="pill" type="submit">筛选</button><button class="text-button" type="button" data-reset-filters>重置</button></form>`;}
app.addEventListener('submit',e=>{if(e.target.id==='task-filters'){e.preventDefault();const data=new FormData(e.target);taskFilters={query:String(data.get('query')||''),status:String(data.get('status')),priority:String(data.get('priority'))};allDates=data.has('allDates');render();}});
app.addEventListener('click',e=>{if(e.target.closest('[data-reset-filters]')){taskFilters={query:'',status:'all',priority:'all'};allDates=false;render();}});
function editExercise(mode){
  restoreForm();form.dataset.mode=mode;
  const record=state.exerciseRecords[selected],goal=state.exerciseGoal;
  form.innerHTML=`<div class="dialog-heading"><h2>${mode==='goal'?'运动目标':'记录运动 · '+selected}</h2><button type="button" data-close aria-label="关闭">×</button></div><label>运动名称<input name="title" value="${escape(mode==='record'?record?.title||goal.title:goal.title)}" required maxlength="120"></label><label>${mode==='goal'?'每日目标分钟数':'实际运动分钟数'}<input name="minutes" type="number" min="1" max="1440" step="1" value="${mode==='record'?record?.minutes||goal.minutes:goal.minutes}" required></label><div class="dialog-actions"><button type="button" data-close>取消</button><button class="primary" type="submit">保存</button></div>`;
  dialog.showModal();form.elements.title.focus();
}
const notified=new Set();
function checkReminders(){
  const due=dueReminders(state.tasks);
  if('Notification' in window&&Notification.permission==='granted')for(const task of due){const id=task.id+task.remindAt;if(!notified.has(id)){notified.add(id);try{new Notification('FocusOS 任务提醒',{body:task.title,tag:task.id});}catch{}}}
}
setInterval(()=>{checkReminders();if(!dialog.open&&document.activeElement===document.body)render();},60000);
window.addEventListener('focus',checkReminders);
dialog.addEventListener('close',restoreForm);
render();
