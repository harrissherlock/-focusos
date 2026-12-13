import { kinds, labels, uid, dateKey, validateEntity, period, shiftPeriod, emptyState, migrate, children, descendants, projectOf, upsert, log, rollForward, setDone, suspend, resume, deferReview, archive, dueReviews, progress, wasInPeriod, validateState, dayTaskOverview, scheduleTaskReminder, dueTaskReminders, saveInspiration, ideaCategories, ideaCategoryOf, categoryOf, categoryPaths, categoryMatches, categoryGroups, registerCategory, normalizeCategory, unclassifiedCategory, saveInbox, inboxConversionLink, taskStep, taskStepRows, taskStepPath, projectStepPath, projectTasksInStep, saveTaskStep, removeTaskStep, validDate, planningOverview, finishPlanning, reviewOverview, reviewDraft, savePeriodReview, boardColumns, boardTaskContext, dueBoardFollowUps, saveBoardTask, moveBoardTask, moveToTrash, restoreRecord } from './domain.js';
import { dashboardWidgets, defaultDashboard, dashboardConfig, updateDashboard, reorderDashboard, recordVisit, recentRecords, globalBoardItems, dependencies, setDependencies, blockedTasks, bulkChange, saveView, removeView, visibleNotifications, setNotificationStatus, applyAssistantOperations } from './workspace-enhancements.js';
import { getAll, put, remove, permission, readMarkdownDirectory, reconcileNotes, obsidianUri, updateProjectHandles } from './local.js';
import { escape as esc, markdown, safeUrl } from './markdown.js';
import { prepareMonthlyImport, importGroup, importedTaskKeys, dailyTasksFromImport, readDiaryFiles } from './obsidian-tasks.js';
import { listProjectFolders, childFolderPath, findLinkedProject } from './project-folders.js';
import { createProjectDirectory, projectFolderName, writeProjectMaterials } from './project-materials.js';
import { assistantContext, assistantPage, assistantQuestions, assistantScopes, assistantIntents, reminderCandidates } from './assistant.js';
import { workspaceServices } from './workspace-services.js';
import { projectTimeline, saveExperiment, saveDeadlineReminders, scheduledReminders } from './focus-features.js';
import { operationJournal } from './operation-history.js';
import { defaultExperimentTemplates, customExperimentTemplates, templateById, saveCustomTemplate, deleteCustomTemplate, experimentFromTemplate } from './experiment-templates.js';
import { obsidianTaskDocuments, obsidianSyncSettings, writeObsidianTasks } from './obsidian-export.js';
import { manualTaskProgress, saveTaskProgress, deleteTaskProgress, progressSummary, relatedProgressScope } from './task-progress.js';
import { saveSoftwareProject, saveSoftwareFeature, deleteSoftwareFeature,
  saveSoftwareSummary, softwareCounts, softwareOverview, ensureFocusOSSoftware,
  softwareStatuses, featureStatuses, featurePriorities } from './software-development.js';
import { githubTimeline, githubHistorySummary } from './software-history.js';
import { softwareOverviewHtml,softwareDetailHtml,softwareProjectFormHtml,
  softwareFeatureFormHtml } from './software-ui.js';
import {taskColor,taskView,saveTaskDisplay,periodTaskSummary,filterPlanMetric,
  defaultTaskTypeColors} from './task-display.js';
import { saveShoppingItem,setShoppingPurchased,changeShoppingCategory } from './shopping.js';
import { saveInsight, insightKinds, insightsForEntity, insightRelationIds } from './insights.js';
import { insightEditorHtml, insightCardsHtml, insightsPageHtml, insightPanelHtml } from './insights-ui.js';
import { shoppingFormHtml,shoppingPageHtml,shoppingRelatedHtml } from './shopping-ui.js';
import { reimbursementStatuses, reimbursementCurrencies, reimbursementProjectId,
  saveReimbursement, batchReimbursementStatus, nextReimbursementStatus, relatedReimbursements,
  reimbursementSummary, dueReimbursementReminders } from './reimbursements.js';
const KEY = 'focusos.v2';
let state = emptyState(), loadError = '', storageError = '', lastSaved = '';
try { const raw = localStorage.getItem(KEY); state = raw ? validateState(JSON.parse(raw)) : migrate(JSON.parse(localStorage.getItem('focusos.v1') || 'null')); }
catch { loadError = '本地数据暂时无法加载。请先导出原始数据，再恢复备份。'; }
let page = 'home', viewPeriod = dateKey(), selectedProject = '', selectedEntity = '', query = '', statusFilter = 'all', parentFilter = '', archiveView = false;
let priorityFilter = 'all', categoryFilter = '', bulkScope = '', bulkSelected = new Set(), boardSelected = new Set(), otherSelected = new Set(), pendingExternal = null, draggedTask = '', dropColumn = null;
let noteQuery = '', selectedNote = '', notes = [], handles = new Map(), backups = [], localWarning = '', busy = false;
let globalQuery = '', guideKind = '', guidePeriod = '', guideStep = 0, reviewKind = 'month';
let activityFilter='all';
let selectedReimbursement='',reimbursementStatusFilter='pending',reimbursementProjectFilter='',reimbursementSearch='';
let insightFilters={view:'cards',metric:'total',search:'',category:'全部',source:'',important:false,from:'',to:''};
let shoppingStatusFilter='all',shoppingCategoryFilter='全部',shoppingSearch='',shoppingGrouped=true,shoppingTaskFilter='',shoppingBulkMode=false,shoppingSelected=new Set();
let reimbursementBulkMode=false,reimbursementSelected=new Set(),reimbursementFolderDraft=null,reimbursementFolderFiles=new Map();
let reimbursementDateStart='',reimbursementDateEnd='';
let selectedSoftware='',softwareSection='overview',softwareTimelineOpen=false,
  softwareRange='7',softwareFrom='',softwareTo='';
const softwareHistoryCache=new Map(),softwareHistoryLoading=new Set();
let softwareHistoryMode='timeline',planMetricFilter='all';
const journal = operationJournal(localStorage);
const obsidianSyncKey='focusos.obsidian-export.v1';
let obsidianConfig;
try{obsidianConfig=obsidianSyncSettings(JSON.parse(localStorage.getItem(obsidianSyncKey)||'{}'));}
catch{obsidianConfig=obsidianSyncSettings();}
const obsidianStatus={busy:false,error:'',ready:false,files:0,changed:0,conflicts:[],backups:0};
let obsidianSyncTimer=null;
function persistObsidianConfig(next) {
  obsidianConfig=obsidianSyncSettings(next);
  localStorage.setItem(obsidianSyncKey,JSON.stringify(obsidianConfig));
}
async function runObsidianExport(interactive=false,backupConflicts=false) {
  if((!obsidianConfig.enabled&&!interactive)||obsidianStatus.busy)return;
  const vault=handles.get('obsidian-sync');
  if(!vault){obsidianStatus.error='请选择 Obsidian Vault 文件夹。';if(page==='obsidian-sync')render();return;}
  obsidianStatus.busy=true;
  try{
    let access=typeof vault.queryPermission==='function' ? await vault.queryPermission({mode:'readwrite'}) : 'granted';
    if(access!=='granted'&&interactive && typeof vault.requestPermission==='function')access=await vault.requestPermission({mode:'readwrite'});
    if(access!=='granted')throw Error('请在 Obsidian 同步页面重新授权写入权限。');
    const snapshot=structuredClone(state);
    const result=await writeObsidianTasks(vault,obsidianConfig,snapshot,{backupConflicts});
    persistObsidianConfig({...obsidianConfig,lastAt:new Date().toISOString(),vaultName:vault.name});
    obsidianStatus.files=result.files;obsidianStatus.changed=result.changed;obsidianStatus.error='';
    obsidianStatus.conflicts=[];obsidianStatus.backups=result.backups;
    if(interactive)toast('已同步 '+result.files+' 个任务文件，更新 '+result.changed+' 个，清理 '+result.removed+' 个旧文件'+
      (result.backups?'，备份 '+result.backups+' 个冲突文件':''));
  }catch(error){
    obsidianStatus.error=error.message;
    obsidianStatus.conflicts=error.code==='OBSIDIAN_SYNC_CONFLICT'?error.files:[];
    if(interactive)toast('Obsidian 同步失败：'+error.message);
  }finally{
    obsidianStatus.busy=false;
    if(page==='obsidian-sync')render();
  }
}
function scheduleObsidianExport() {
  if(!obsidianStatus.ready||!obsidianConfig.enabled||!handles.has('obsidian-sync'))return;
  if(obsidianSyncTimer)return;
  const elapsed=Date.now()-(Date.parse(obsidianConfig.lastAt)||0);
  if(elapsed<obsidianConfig.intervalMinutes*60000)return;
  obsidianSyncTimer=setTimeout(()=>{
    obsidianSyncTimer=null;
    if(!document.hidden)void runObsidianExport();
  },1500);
}
let historyContext = null;
function beginHistory(label) { historyContext = { label, before: structuredClone(state), at: Date.now() }; }
let ideaCategoryFilter = '全部', inboxCategoryFilter = '全部';
let globalBoardGrouping = 'project', globalBoardSearch = '', globalBoardProject = '', globalBoardCategory = '', commandQuery = '', connectionReport = [], editingDependencies = '', dashboardEditing = false, dashboardDragged = '';
let mode = '', editing = '', confirmAction = null, confirmLabel = '', taskImport = null, projectFolderDraft = null, folderBatchDraft = null, newProjectDraft = null;
const assistant = { intent: 'query', scope: 'day', date: dateKey(), provider: '', question: '', token: '', configuration: null, configError: '', busy: false, error: '', result: null };
const app = document.querySelector('#app'), dialog = document.querySelector('#editor'), form = document.querySelector('#edit-form');
const nav = [['home', '⌂', '总览'], ['project', '▦', '项目'], ['month', '◫', '月度规划'], ['week', '☷', '每周规划'], ['day', '☑', '今日任务'], ['global-board', '▥', '跨项目看板'], ['backlog', '◷', '待办库'], ['inbox', '＋', '收集箱'], ['shopping', '▣', '购物清单'], ['inspiration', '✦', '灵感'], ['insights', '✧', '感悟记录'], ['reimbursements', '▤', '报销记录'], ['software', '⌘', '软件开发记录'], ['calendar', '▣', '日程'], ['notifications', '◉', '通知中心'], ['obsidian', '◇', 'Obsidian'], ['obsidian-sync', '⇄', 'Obsidian 同步'], ['review', '▥', '统计复盘'], ['assistant', '✧', 'AI 助手'], ['experiments', '⚗', '科研实验'], ['experiment-templates', '▤', '实验模板'], ['operation-history', '↶', '操作历史'], ['settings', '⚙', '设置与数据']];
const services = workspaceServices({
  getState: () => state,
  apply: next => save(next, false),
  backup: () => saveSnapshot(),
  change: () => {
    if (!dialog.open && (page === 'settings' || workspaceChanged)) render();
    workspaceChanged = false;
  },
  canApply: () => !dialog.open && !loadError && !storageError
});
let workspaceChanged = false;
const statusText = { active: '进行中', paused: '已暂缓', done: '已完成' };
function toast(message) { const el = document.querySelector('#toast'); el.textContent = message; el.classList.add('visible'); clearTimeout(toast.timer); toast.timer = setTimeout(() => el.classList.remove('visible'), 4500); }
function save(next = state, queueServices = true) {
  if (loadError) { toast(loadError); return false; }
  try { localStorage.setItem(KEY, JSON.stringify(next)); state = next; lastSaved = new Date().toLocaleTimeString('zh-CN'); storageError = '';
    const context = historyContext;
    historyContext = null;
    if (queueServices && context && Date.now() - context.at < 30000) journal.record(context.before, next, context.label);
    if (queueServices) { services.scheduleSync(); services.scheduleReminders(); scheduleObsidianExport(); }
    else workspaceChanged = true;
    return true; }
  catch { storageError = '更改尚未写入浏览器，请立即导出备份。'; toast(storageError); return false; }
}
function commit(message = '') { const ok = save(); render(); if (message && ok) toast(message); }
function button(text, action, id = '', cls = 'text-button') { return `<button type="button" class="${cls}" data-action="${action}" data-id="${esc(id)}">${text}</button>`; }
function field(label, name, value = '', type = 'text', required = false) { return `<label>${label}<input name="${name}" type="${type}" value="${esc(value)}" ${required ? 'required' : ''} ${type === 'text' ? 'maxlength="200"' : ''}></label>`; }
function option(value, title, selected) { return `<option value="${esc(value)}" ${value === selected ? 'selected' : ''}>${esc(title)}</option>`; }
function empty(text, action = '', caption = '＋ 新建') { return `<div class="empty">${text}${action ? `<div>${button(caption, action, '', 'pill')}</div>` : ''}</div>`; }
function entity(id) { return state.entities.find(e => e.id === id); }

let associationDraft = null;
function associationLabel(record) {
  const linked = entity(record?.entityId);
  if (!linked) return '';
  const path = taskStepPath(state, linked.id, record.stepId);
  return labels[linked.kind] + ' · ' + linked.title + (path.length ? ' / ' + path.join(' / ') : '');
}
function associationOptions(entityId = '', emptyLabel = '暂不关联') {
  return option('', emptyLabel, entityId) + kinds.map(kind => `<optgroup label="${labels[kind]}">${state.entities
    .filter(item => item.kind === kind && (!item.archived || item.id === entityId))
    .map(item => option(item.id, item.title + (item.period ? ' · ' + item.period : ''), entityId)).join('')}</optgroup>`).join('');
}
function associationExplorerHtml(entityId, stepId = '') {
  const task = associationDraft?.entities.find(item => item.id === entityId);
  if (!task) return '<p class="section-copy">选择一个项目或任务，即可浏览关联位置。</p>';
  const steps = task.steps || [];
  const walk = parentId => steps.filter(step => (step.parentId || '') === parentId).map(step => {
    const hasChildren = steps.some(child => child.parentId === step.id);
    return `<div class="association-node" role="treeitem" aria-selected="${stepId === step.id}">
      <button type="button" data-action="association-select" data-id="${esc(step.id)}" class="association-tree-choice ${stepId === step.id ? 'selected' : ''}">▣ ${esc(step.title)}</button>
      ${hasChildren ? `<details open class="association-branch"><summary>展开下级环节</summary><div role="group">${walk(step.id)}</div></details>` : ''}
    </div>`;
  }).join('');
  const path = taskStepPath(associationDraft, entityId, stepId);
  return `<div class="association-explorer-heading"><strong>任务目录</strong><small>${esc(task.title)}${path.length ? ' / ' + esc(path.join(' / ')) : ''}</small></div>
    <div class="association-tree" role="tree" aria-label="选择任务和下级环节">
      <button type="button" data-action="association-select" data-id="" class="association-tree-choice ${!stepId ? 'selected' : ''}">▤ ${esc(task.title)}（任务本身）</button>
      ${walk('') || '<p class="section-copy">尚无下级环节，可在这里直接新建。</p>'}
    </div>
    <div class="association-add">
      <label>在当前选中位置新建下级环节<input name="newStep" maxlength="200" placeholder="例如：数据标注调研"></label>
      <button type="button" data-action="association-add" class="text-button">＋ 新建并选中</button>
    </div>
    <p class="section-copy">先选中一个任务或环节，再创建下级环节。保存当前记录时一并保存新环节。</p>`;
}
function associationFields(entityId = '', stepId = '', emptyLabel = '暂不关联') {
  associationDraft = structuredClone(state);
  return `<label>选择项目或任务（可选）<select name="entityId">${associationOptions(entityId, emptyLabel)}</select></label>
    <input type="hidden" name="stepId" value="${esc(stepId)}">
    <section id="association-explorer" class="association-explorer" aria-label="任务层级浏览器">${associationExplorerHtml(entityId, stepId)}</section>`;
}
function renderAssociationExplorer() {
  const panel = form.querySelector('#association-explorer');
  if (panel) panel.innerHTML = associationExplorerHtml(form.elements.entityId.value, form.elements.stepId.value);
}
function prepareAssociation(data) {
  let next = associationDraft || state;
  const relation = { entityId: String(data.entityId || ''), stepId: String(data.stepId || '') };
  const newStep = String(data.newStep || '').trim();
  if (newStep) {
    next = saveTaskStep(next, relation.entityId, { title: newStep, parentId: relation.stepId });
    relation.stepId = next.entities.find(item => item.id === relation.entityId).steps.at(-1).id;
  }
  return { next, relation };
}
function taskStepForm(entityId, stepId = '', defaultParent = '') {
  const owner = entity(entityId), step = taskStep(state, entityId, stepId);
  if (!owner) throw new Error('请选择有效的任务或项目');
  const isProject=owner.kind==='project';
  const invalid = new Set(stepId ? [stepId] : []);
  let before = -1;
  while (invalid.size !== before) {
    before = invalid.size;
    for (const candidate of owner.steps || []) if (invalid.has(candidate.parentId)) invalid.add(candidate.id);
  }
  const parentId = step ? step.parentId || '' : defaultParent;
  const parents = taskStepRows(owner).filter(row => !invalid.has(row.id));
  openForm(step ? (isProject?'编辑任务子分类':'编辑任务环节') :
      (isProject?'添加任务子分类':'添加任务环节'),
    `<input type="hidden" name="entityId" value="${esc(entityId)}">
     ${field(isProject?'子分类名称':'环节名称', 'title', step?.title || '', 'text', true)}
     <label>所属位置<select name="parentId">
      ${option('', owner.title + (isProject?'（项目根目录）':'（任务根目录）'), parentId)}
      ${parents.map(row => option(row.id, '　'.repeat(Math.min(row.depth, 12)) + '↳ ' + row.title, parentId)).join('')}
     </select></label>
     <label>${isProject?'子分类说明（可选）':'环节说明（可选）'}<textarea name="notes" rows="3" maxlength="5000">${esc(step?.notes||'')}</textarea></label>
     ${field('截止日期（可选）','deadline',step?.deadline||'','date')}
     ${reminderEditor(step?.reminders||[])}`,
    'task-step', stepId, isProject?'保存子分类':'保存环节');
}
function taskPhaseTree(owner, parentId = '') {
  const steps = owner.steps || [];
  const isProject=owner.kind==='project';
  return steps.filter(step => (step.parentId || '') === parentId).map(step => {
    const sub = steps.filter(child => child.parentId === step.id);
    const linked=isProject?projectTasksInStep(state,owner.id,step.id).filter(e=>e.projectStepId===step.id):[];
    const linkedBoards=isProject?state.boardTasks.filter(card=>
      (card.projectId||projectOf(state,entity(card.dailyTaskId))?.id)===owner.id&&
      (card.projectStepId||entity(card.dailyTaskId)?.projectStepId)===step.id):[];
    return `<div class="task-phase-node">
       <div class="task-phase-row">
         <label class="inline-check"><input type="checkbox" data-step="${esc(step.id)}" data-owner="${esc(owner.id)}" aria-label="${isProject?'完成子分类':'完成环节'} ${esc(step.title)}" ${step.done ? 'checked' : ''}>
           <span>▣ ${esc(step.title)}${step.deadline?' · 截止 '+esc(step.deadline):''}${step.reminders?.length?' · '+step.reminders.length+' 次提醒':''}</span></label>
         <div class="tool-actions">
           ${button('记录进展','progress-add','step|'+owner.id+'|'+step.id)}
           ${button('进展历史','progress-history','step|'+owner.id+'|'+step.id)}
           ${button('截止日期与提醒','reminder-settings','step|' + owner.id + '|' + step.id)}
           ${isProject?button('＋ 创建关联任务','project-step-task-new',owner.id+'|'+step.id):''}
           ${button(isProject?'＋ 下级子分类':'＋ 下级环节', 'task-step-child', owner.id + '|' + step.id)}
           ${button('编辑', 'task-step-edit', owner.id + '|' + step.id)}
           ${button('删除', 'task-step-delete', owner.id + '|' + step.id, 'text-button danger-button')}
         </div>
       </div>
       ${step.notes?`<p class="section-copy">${esc(step.notes)}</p>`:''}
       ${enteredProgress(step)}
       ${isProject?`<div class="task-step-linked"><small>关联规划任务 ${linked.length} 项 · 看板任务 ${linkedBoards.length} 项</small>
         ${linked.map(item=>button(esc(item.title),'detail',item.id,'list-link')).join('')}${linkedBoards.map(card=>button('看板：'+esc(card.title),'board-edit',card.id,'list-link')).join('')}</div>`:''}
       ${sub.length ? `<details open class="task-phase-branch"><summary>${sub.length} 个下级${isProject?'子分类':'环节'}</summary><div>${taskPhaseTree(owner, step.id)}</div></details>` : ''}
     </div>`;
  }).join('');
}
function titlePeriod(kind, value) { if (kind === 'month') return value.slice(0, 7); if (kind === 'week') return `${value} 至 ${shiftPeriod('day', value, 6)}`; return value; }
function resetBulkSelection() {
  bulkScope = '';
  bulkSelected.clear();
  boardSelected.clear();
  otherSelected.clear();
}
function navigate(target) { if(target!=='shopping')shoppingTaskFilter='';planMetricFilter='all';selectedSoftware='';softwareSection='overview';softwareTimelineOpen=false;selectedReimbursement='';reimbursementBulkMode=false;reimbursementSelected.clear();activityFilter='all';resetBulkSelection(); history.replaceState(null,'',location.pathname); page = target; selectedEntity = ''; archiveView = false; viewPeriod = period(kinds.includes(page) ? page : 'day'); query = ''; statusFilter = 'all'; priorityFilter = 'all'; parentFilter = ''; categoryFilter = ''; render(); if (target === 'assistant') void loadAssistantConfiguration();
  if(target==='software')void loadSoftwareOverviewHistories(); }
async function saveSnapshot(id = uid()) {
  await put('backups', { id, at: new Date().toISOString(), state: structuredClone(state) });
  backups = (await getAll('backups')).sort((a, b) => b.at.localeCompare(a.at));
  for (const old of backups.slice(10)) await remove('backups', old.id);
  backups = backups.slice(0, 10);
}
async function checkpoint() {
  if (loadError) return;
  try { const id = `auto-${dateKey()}`; const previous = await getAll('backups'); if (!previous.some(b => b.id === id)) await saveSnapshot(id); }
  catch { localWarning = '自动备份不可用，请使用 JSON 导出。'; }
}
function dataStatus() { return `<span class="save-status">${esc(storageError || (lastSaved ? `已保存 ${lastSaved}` : '数据保存在当前浏览器'))}</span>`; }
function batchToggle(scope, items) {
  return items.length ? `<div class="bulk-entry">${button('批量操作', 'bulk-open', scope)}</div>` : '';
}
function bulkTools(list, scope) {
  if (bulkScope !== scope) return batchToggle(scope, list);
  const count = list.filter(e => bulkSelected.has(e.id)).length;
  const actions = archiveView ? button('批量取消归档', 'bulk-restore')
    : (scope === 'backlog' ? '' : button('批量完成', 'bulk-done') + button('批量暂缓', 'bulk-pause')) + button('批量归档', 'bulk-archive');
  return `<section class="panel bulk-tools" aria-label="批量操作"><label class="inline-check"><input type="checkbox" data-select-all ${count > 0 && count === list.length ? 'checked' : ''}>全选当前列表（${list.length}）</label><strong role="status">已选 ${count} 项</strong>${actions}${scope !== 'project' && scope !== 'backlog' && !archiveView ? button('批量调整归属', 'bulk-edit') : ''}${button('批量删除', 'bulk-delete', '', 'text-button danger-button')}${button('退出批量操作', 'bulk-close')}</section>`;
}
function taskAccent(row) {
  const category=categoryOf(state,row);
  return taskColor(state.settings,row.kind==='project'?'project':row.stage?'board':row.kind,category);
}
function taskAccentStyle(row) {
  return ' style="--task-accent:'+taskAccent(row)+'"';
}
const taskViewIcons={
  cards:'<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>',
  rows:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6h12M9 12h12M9 18h12M3 6h2M3 12h2M3 18h2"/></svg>'
};
function taskModeSwitch(kind, list = []) {
  const current=taskView(state.settings,kind);
  const batch=kind!=='global-board'&&bulkScope!==kind?batchToggle(kind,list):'';
  return '<div class="daily-task-view-toolbar" data-view-toolbar="'+kind+'">'+batch+
    '<div class="task-mode-switch" role="group" aria-label="'+(labels[kind]||'任务')+'展示方式">'+
    [['cards','图块展示'],['rows','列表展示']].map(([id,name])=>
      '<button type="button" data-action="task-view-mode" data-id="'+kind+'|'+id+
      '" aria-label="'+name+'" title="'+name+'" aria-pressed="'+(current===id)+'">'+taskViewIcons[id]+'</button>').join('')+
    '</div></div>';
}
function planTaskTotals(kind,rows,isBoard=false) {
  const counts=periodTaskSummary(rows,isBoard?row=>row.stage==='done':row=>row.status==='done');
  return '<div class="task-summary-switch" role="group" aria-label="任务数量概览">'+
    [['all','总待办',counts.total],['done','已完成',counts.done],['open','未完成',counts.open]]
    .map(([id,title,num])=>'<button type="button" data-action="plan-summary" data-id="'+id+
      '" aria-pressed="'+(planMetricFilter===id)+'"><strong>'+num+'</strong><small>'+title+'</small></button>')
    .join('')+'</div>';
}
function taskCompactRow(e,selecting=false) {
  const project=projectOf(state,e),cat=categoryOf(state,e);
  return '<div class="task-compact-row"'+taskAccentStyle(e)+'>'+
    (selecting?'<input type="checkbox" data-bulk-id="'+esc(e.id)+'" aria-label="选择 '+esc(e.title)+
      '" '+(bulkSelected.has(e.id)?'checked':'')+'>':
      '<input class="check" type="checkbox" data-done="'+esc(e.id)+'" aria-label="完成 '+esc(e.title)+
      '" '+(e.status==='done'?'checked':'')+(e.archived||e.status==='paused'?' disabled':'')+'>')+
    '<div class="task-compact-main">'+button(e.title,'detail',e.id,'task-compact-title')+
    '<small>'+esc(labels[e.kind])+(cat!==unclassifiedCategory?' · '+esc(cat.replaceAll('/',' / ')):'')+
    (project?' · '+esc(project.title):'')+(e.deadline?' · 截止 '+esc(e.deadline):'')+'</small></div>'+
    '<span class="badge">'+esc(e.archived?'已归档':itemStatus(e))+'</span>'+
    '<div class="tool-actions">'+button('记录进展','progress-add','entity|'+e.id+'|')+
    button('编辑','edit',e.id)+'</div></div>';
}
function boardCompactRow(task,canMove,selecting=false) {
  const {daily,project}=boardTaskContext(state,task.dailyTaskId);
  return '<div class="task-compact-row"'+taskAccentStyle(task)+'>'+
    (selecting?'<input type="checkbox" data-board-bulk-id="'+esc(task.id)+'" aria-label="选择看板任务 '+
      esc(task.title)+'" '+(boardSelected.has(task.id)?'checked':'')+'>':'')+
    '<div class="task-compact-main">'+button(task.title,'board-edit',task.id,'task-compact-title')+
    '<small>看板任务 · '+esc(categoryOf(state,task).replaceAll('/',' / '))+
    (project?' · '+esc(project.title):'')+
    (daily?' · '+esc(daily.title):'')+'</small></div>'+
    (canMove?'<select data-daily-stage="'+esc(task.id)+'" aria-label="修改看板状态">'+
      boardColumns.map(([id,label])=>option(id,label,task.stage)).join('')+'</select>':
      '<span class="badge">'+esc(stageLabel(task.stage))+'</span>')+
    '<div class="tool-actions">'+button('记录进展','progress-add','board|'+task.id+'|')+
    button('编辑','board-edit',task.id)+'</div></div>';
}
function taskDisplaySettingsPanel(){
  const names={project:'项目',month:'月度任务',week:'每周任务',day:'每日任务',board:'看板任务'};
  const categories=categoryPaths(state).filter(path=>path!==unclassifiedCategory);
  return '<section class="panel" aria-label="任务颜色设置"><div class="panel-head"><h2>任务显示与颜色</h2>'+
    button('恢复默认颜色','task-colors-reset')+'</div>'+
    '<p class="section-copy">按任务类型设置默认颜色，也可以为分类设置独立颜色。分类颜色会优先用于对应任务。</p>'+
    '<div class="task-color-settings">'+Object.entries(names).map(([id,name])=>
      '<label>'+name+'<input type="color" data-task-type-color="'+id+'" value="'+
      taskColor({taskTypeColors:state.settings.taskTypeColors},id)+'"></label>').join('')+'</div>'+
    (categories.length?'<h3>按分类设置颜色</h3><div class="task-color-settings">'+
      categories.map(path=>'<label>'+esc(path.replaceAll('/',' / '))+
        '<input type="color" data-task-category-color="'+esc(path)+
        '" value="'+esc(state.settings.taskCategoryColors?.[path]||defaultTaskTypeColors.day)+'"></label>').join('')+
      '</div>':'')+'</section>';
}
function toolbar(kind) {
  const add = archiveView?'':button(kind==='day'?'＋ 新建每日任务':'＋ 新建',
    'new',kind,'pill');
  return `<div class="page-heading"><div><h2>${labels[kind]}</h2><p>${kind === 'project' ? '集中管理规划、里程碑与项目资料' : archiveView ? '已归档的事项' : `${titlePeriod(kind, viewPeriod)} · 周期内自由安排工作内容`}</p></div><div class="tool-actions">${kind !== 'project' && !archiveView ? button('‹ 上期', 'prev') + button('本期', 'current') + button('下期 ›', 'next') : ''}${button(archiveView ? '返回当前列表' : '查看归档', 'archive-view')}${kind === 'project' && !archiveView ? button('从文件夹新建', 'folder-project-new') + button('批量导入文件夹', 'folder-batch-open') : ''}${kind === 'day' && !archiveView ? `<input class="day-date" id="day-date" type="date" aria-label="查看日期" value="${esc(viewPeriod)}">${button('从 Obsidian 导入', 'obsidian-import')}` : ''}${add}</div></div>`;
}

function categoryEditorFields(category = '') {
  const categories = categoryPaths(state).filter(path => path !== unclassifiedCategory);
  const custom=Boolean(category&&!categories.includes(category));
  return `<div class="category-editor-fields">
    <label>分类
      <select data-category-picker aria-label="分类">
        ${option('', '请选择分类（可留空）', !custom?category:'')}
        ${categories.map(path => option(path, path.replaceAll('/', ' / '), !custom?category:'')).join('')}
        ${option('__custom__', '＋ 新建分类', custom?'__custom__':'')}
      </select>
    </label>
    <label class="category-custom-field" ${custom?'':'hidden'}>新分类名称
      <input name="category" maxlength="120" value="${esc(category)}" placeholder="例如：科研/论文研究" aria-label="新分类名称">
      <small>可以用 / 创建下级分类；填写“未分类”可以取消分类继承。</small>
    </label>
  </div>`;
}
function dailyCategorizedCards(list, selecting) {
  return `<div class="category-daily-groups" aria-label="按分类分组的每日任务">${categoryGroups(state, list).map(group => `<section class="daily-category-section" data-daily-category="${esc(group.root)}" style="--task-accent:${taskColor(state.settings,'day',group.root)}">
    <header class="daily-category-header"><h3>${esc(group.root)}</h3><span>${group.count} 项</span></header>
    ${group.sections.map(section => `<div class="daily-category-subsection" data-category-path="${esc(section.path)}">
      ${section.path !== group.root ? `<h4>${esc(section.path.split('/').slice(1).join(' / '))} <span>${section.items.length} 项</span></h4>` : ''}
      ${taskView(state.settings,'day')==='rows'?
        '<div class="task-list daily-grouped-list">'+section.items.map(item=>taskCompactRow(item,selecting)).join('')+'</div>':
        '<div class="work-grid">'+section.items.map(item=>card(item,selecting)).join('')+'</div>'}
    </div>`).join('')}
  </section>`).join('')}</div>`;
}
function categoryManagement() {
  const custom = (state.settings?.categories || []).filter(path => !['生活','科研','工作','学习','其他'].includes(path));
  const existing = categoryPaths(state);
  return `<section class="panel"><div class="panel-head"><h2>分类管理</h2>${button('＋ 添加分类', 'category-add', '', 'pill')}</div>
    <p class="section-copy">分类在项目、规划任务、购物清单、灵感与收集箱中共用。下级分类以“/”分隔，关联项目的任务可自动继承分类。</p>
    <div class="category-chip-list">${existing.filter(path => path !== unclassifiedCategory).map(path =>
      `<span class="category-manage-chip">${esc(path)}${custom.includes(path) ? button('×', 'category-remove', path) : ''}</span>`).join('')}</div>
  </section>`;
}
function categoryAddForm() {
  openForm('添加工作分类', `<label>上级分类（可选）<select name="parentCategory">${option('', '一级分类', '')}${categoryPaths(state).filter(path => path !== unclassifiedCategory).map(path => option(path, path, '')).join('')}</select></label>
    ${field('分类名称', 'name', '', 'text', true)}
    <p class="section-copy">例如在“科研”下添加“论文研究”，保存后可以从所有项目、任务和记录中选择。</p>`, 'category-add', '', '保存分类');
}

function filters(kind) {
  const statuses = [['all','全部'],['active','进行中'],['paused','已暂缓'],['done','已完成']];
  return `<form id="filters" class="filter-bar"><label>搜索<input name="query" placeholder="标题或备注" value="${esc(query)}"></label><label>状态<select name="status">${statuses.map(([v, t]) => option(v, t, statusFilter)).join('')}</select></label><label>优先级<select name="priority">${option('all','全部',priorityFilter)}${['重要','一般','随手'].map(p=>option(p,p,priorityFilter)).join('')}</select></label><label>项目<select name="project">${option('', '全部项目', parentFilter)}${state.entities.filter(e => e.kind === 'project').map(e => option(e.id, e.title, parentFilter)).join('')}</select></label><label>分类<select name="categoryFilter">${option('', '全部分类', categoryFilter)}${categoryPaths(state).map(cat => option(cat, cat.replaceAll('/', ' / '), categoryFilter)).join('')}</select></label><button class="pill" type="submit">筛选</button>${button('重置', 'reset-filter')}</form>`;
}
function stageLabel(stage) {
  return boardColumns.find(([value]) => value === stage)?.[1] || '';
}
function itemStatus(e) {
  return statusText[e.status];
}
function enteredProgress(row) {
  const value=manualTaskProgress(row);
  return value===null?'':`<div class="progress-info"><span>手动记录的整体进度</span><b>${value}%</b></div><progress max="100" value="${value}"></progress>`;
}
function latestProgressNote(row) {
  const latest=[...(row.progressEntries||[])].reverse().sort((a,b)=>b.date.localeCompare(a.date))[0];
  if(!latest)return '';
  const description=latest.text||latest.nextSteps;
  return description?`<p class="task-note"><small>最近进展 · ${esc(latest.date)}</small> ${esc(description.slice(0,160))}</p>`:'';
}
function datedProgressRows(row,kind,ownerId,stepId='') {
  const records=[...(row?.progressEntries||[])].sort((a,b)=>b.date.localeCompare(a.date)||b.id.localeCompare(a.id));
  return records.map(entry=>`<div class="timeline">
    <small>${esc(entry.date)}${entry.percent!==null&&entry.percent!==undefined?' · 手动进度 '+entry.percent+'%':''}</small>
    ${entry.text?`<p class="long-text">${esc(entry.text)}</p>`:''}
    ${entry.nextSteps?`<p class="section-copy">下一步：${esc(entry.nextSteps)}</p>`:''}
    <div class="tool-actions">${button('编辑','progress-edit',[kind,ownerId,stepId,entry.id].join('|'))}
    ${button('删除','progress-delete',[kind,ownerId,stepId,entry.id].join('|'),'text-button danger-button')}</div>
  </div>`).join('')||empty('尚未记录进展。');
}
function taskProgressForm(encoded,entryId='') {
  const [kind,ownerId,stepId='']=encoded.split('|');
  const owner=kind==='board'?state.boardTasks.find(x=>x.id===ownerId):entity(ownerId);
  const row=kind==='step'?owner?.steps?.find(x=>x.id===stepId):owner;
  if(!row)throw Error('任务不存在。');
  const entry=(row.progressEntries||[]).find(x=>x.id===entryId);
  const earlierLogs=kind==='entity'?(state.logs||[]).filter(log=>log.entityId===ownerId&&log.type==='manual')
    .slice().sort((a,b)=>b.at.localeCompare(a.at)):[];
  const value=entry?(entry.percent??''):(manualTaskProgress(row)??'');
  openForm(entry?'编辑任务进展':'记录任务进展',
    `<p class="section-copy">${esc(row.title)} · 可仅填写文字进展，百分比完全由你手动设置。</p>
    ${field('记录日期','date',entry?.date||dateKey(),'date',true)}
    <label>本次完成的工作<textarea name="text" rows="4" maxlength="5000">${esc(entry?.text||'')}</textarea></label>
    <label>下一步计划（可选）<textarea name="nextSteps" rows="3" maxlength="3000">${esc(entry?.nextSteps||'')}</textarea></label>
    <label>任务整体进度（可选，留空则不显示进度）
      <input type="number" name="percent" min="0" max="100" step="0.1" value="${esc(value)}" placeholder="不填写百分比">
    </label>
    <p class="section-copy">保存进展不会更改任务的完成状态，未完成任务仍按原有规则顺延。</p>
    <section class="task-progress-history" aria-label="此前记录的任务进展">
      <div class="task-progress-history-heading"><h3>进展记录（${(row.progressEntries||[]).length+earlierLogs.length}）</h3>
      ${entry?button('＋ 新增进展','progress-new',[kind,ownerId,stepId].join('|')):''}</div>
      <div class="progress-history-list">
        ${(row.progressEntries||[]).length?datedProgressRows(row,kind,ownerId,stepId):''}
        ${earlierLogs.map(log=>`<div class="timeline"><small>${esc(new Date(log.at).toLocaleString('zh-CN'))} · 历史工作记录</small>
          <p class="long-text">${esc(log.text)}</p></div>`).join('')}
        ${!(row.progressEntries||[]).length&&!earlierLogs.length?empty('尚未记录进展。'):''}
      </div>
    </section>`,
    'task-progress',[kind,ownerId,stepId,entryId].join('|'),'保存进展');
}
function card(e, selecting = false) {
  const p = progress(state, e), parent = entity(e.parentId), project = projectOf(state, e);
  return `<article class="work-card ${e.status === 'done' ? 'done' : ''}" ${taskAccentStyle(e)}><div class="work-card-head ${e.kind}">${selecting
    ? `<input class="check" type="checkbox" data-bulk-id="${e.id}" aria-label="选择 ${esc(e.title)}" ${bulkSelected.has(e.id) ? 'checked' : ''}>`
    : `<input class="check" type="checkbox" data-done="${e.id}" aria-label="完成 ${esc(e.title)}" title="${e.status === 'done' ? '取消完成' : '标记完成'}" ${e.status === 'done' ? 'checked' : ''} ${e.archived || e.status === 'paused' ? 'disabled' : ''}>`}<button class="task-title" data-action="detail" data-id="${e.id}">${esc(e.title)}</button><span class="status">${e.archived ? '已归档' : itemStatus(e)}</span></div><div class="work-body">${parent ? `<div class="breadcrumbs">${esc(labels[parent.kind])}：${esc(parent.title)}${parent.status === 'paused' ? '（已暂缓）' : ''}</div>` : ''}${e.notes ? `<p class="task-note">${esc(e.notes).slice(0, 350)}</p>` : ''}<div class="card-tags"><span>${esc(e.priority || '一般')}</span>${e.kind !== 'project' ? `<span>${esc(titlePeriod(e.kind, e.period))}</span>` : ''}${categoryOf(state, e) !== unclassifiedCategory ? `<span class="category-tag">${esc(categoryOf(state, e).replaceAll('/', ' / '))}</span>` : ''}${e.projectStepId && project ? `<span>项目子分类：${esc(projectStepPath(state,project.id,e.projectStepId))}</span>` : ''}${e.rollovers ? `<span class="carry">已顺延 ${e.rollovers} 个周期</span>` : ''}${e.deadline ? `<span>${e.deadline<dateKey()&&e.status!=='done'?'已逾期 · ':''}截止 ${esc(e.deadline)}</span>` : ''}</div>${enteredProgress(e)}${latestProgressNote(e)}<div class="card-actions">${button('详情', 'detail', e.id)}${button('记录进展','progress-add','entity|'+e.id+'|')}${button(e.kind === 'project' ? '删除项目' : '删除任务', 'delete-entity', e.id, 'text-button danger-button')}${!e.archived ? button('编辑', 'edit', e.id) : ''}${e.status === 'active' && !e.archived ? button('暂缓', 'pause', e.id) : ''}${e.status === 'paused' && !e.archived ? button('重新安排', 'resume', e.id) : ''}${e.kind === 'project' ? button(e.folderName || e.folderPath ? '项目文件夹' : '关联项目文件夹', 'project-folder', e.id) + button(e.archived ? '恢复项目' : '归档', 'archive', e.id) : ''}</div>${project && e.kind !== 'project' ? `<small class="project-name">${esc(project.title)}</small>` : ''}</div></article>`;
}
function dashboardWidgetData(id,today=dateKey()){
  const active=state.entities.filter(e=>!e.archived&&e.status==='active');
  if(id==='today')return state.entities.filter(e=>e.kind==='day'&&e.period===today&&!e.archived&&e.status!=='paused');
  if(id==='followups')return dueBoardFollowUps(state,today);
  if(id==='projects')return active.filter(e=>e.kind==='project');
  if(id==='week')return active.filter(e=>e.kind==='week'&&e.period===period('week'));
  if(id==='events')return state.events.filter(e=>!e.done&&e.date>=today).sort((a,b)=>(a.date+a.time).localeCompare(b.date+b.time));
  if(id==='inbox')return [...state.inbox].reverse();
  if(id==='inspirations')return state.inspirations;
  if(id==='notifications')return visibleNotifications(state);
  if(id==='reimbursements')return (state.reimbursements||[]).filter(row=>row.status==='pending');
  if(id==='recent')return recentRecords(state);
  return [];
}
function dashboardWidget(id,limit=5){
 const today=dateKey(),all=dashboardWidgetData(id,today);
 const entries=all.slice(id==='inspirations'?-limit:0,id==='inspirations'?undefined:limit);
 const action=(label,kind,target)=>button(label,kind,target,'wb-panel-link');
 const heading=(title,sub='',control='')=>`<div class="wb-panel-heading"><div><h2>${title}</h2>${sub?`<p>${sub}</p>`:''}</div>${control}</div>`;
 const emptyText=(label)=>`<p class="wb-compact-empty">${label}</p>`;
 if(id==='today'){
  const remaining=all.filter(e=>e.status!=='done').length;
  return `<section class="panel wb-panel wb-panel-focus">
   ${heading('今日任务',all.length?`还有 ${remaining} 项待完成`:'从一项明确的行动开始',action('查看全部','nav','day'))}
   ${all.length?`<div class="wb-task-list">${categoryGroups(state,entries).map(group=>`
     <div class="wb-task-category">${esc(group.root)}<span>${group.count} 项</span></div>
     ${group.sections.flatMap(section=>section.items.map(e=>{
       const project=projectOf(state,e);
       const subdivision=section.path===group.root?'':section.path.slice(group.root.length+1).replaceAll('/',' / ');
       const context=[subdivision,project?.title].filter(Boolean).join(' · ');
       return `<div class="wb-task-row"><input type="checkbox" data-done="${esc(e.id)}" aria-label="完成 ${esc(e.title)}" ${e.status==='done'?'checked':''}><div class="wb-task-text">${button(esc(e.title),'detail',e.id,'wb-task-title')}${context?`<small>${esc(context)}</small>`:''}</div>${e.priority==='重要'?'<span class="wb-priority">重要</span>':''}</div>`;
     })).join('')}
   `).join('')}</div>`:`<div class="wb-primary-empty"><div class="wb-empty-mark">✓</div><strong>今天还没有安排任务</strong><p>添加一项准备完成的工作，开始你的今日计划。</p><div class="wb-start-actions">${button('＋ 新建每日任务','new','day','pill')}${action('查看每周规划','nav','week')}</div></div>`}
   </section>`;
 }
 if(id==='followups'){
  return `<section class="panel wb-panel">${heading('等待跟进',all.length?`${all.length} 项需要处理`:'',action('打开看板','nav','global-board'))}
   ${entries.length?entries.map(x=>`<div class="wb-mini-row"><div>${button(esc(x.title),'board-edit',x.id,'wb-row-title')}${x.waitingReason?`<small>${esc(x.waitingReason)}</small>`:''}</div><time class="${x.followUpDate<today?'wb-overdue':''}" datetime="${esc(x.followUpDate)}">${esc(x.followUpDate)}</time></div>`).join(''):emptyText('当前没有到期的跟进事项。')}</section>`;
 }
 if(id==='projects'){
  return `<section class="panel wb-panel">${heading('项目进度',`${all.length} 个进行中的项目`,action('全部项目','nav','project'))}
  ${entries.length?entries.map(e=>{const completed=manualTaskProgress(e);return `<div class="wb-project-row"><div class="wb-project-line">${button(esc(e.title),'detail',e.id,'wb-row-title')}${completed===null?'':`<span>${completed}%</span>`}</div>${completed===null?'':`<progress value="${completed}" max="100"></progress>`}</div>`;}).join(''):emptyText('还没有正在进行的项目。')}</section>`;
 }
 if(id==='week'){
  return `<section class="panel wb-panel">${heading('本周计划','',action('查看规划','nav','week'))}
  ${entries.length?entries.map(e=>`<div class="wb-mini-row">${button(esc(e.title),'detail',e.id,'wb-row-title')}</div>`).join(''):emptyText('本周还没有规划事项。')}</section>`;
 }
 if(id==='events'){
  return `<section class="panel wb-panel">${heading('近期日程','',action('打开日历','nav','calendar'))}
  ${entries.length?entries.map(e=>`<div class="wb-mini-row"><div><strong>${esc(e.title)}</strong><small>${esc(e.date)} ${esc(e.time||'全天')}</small></div></div>`).join(''):emptyText('近期还没有日程。')}</section>`;
 }
 if(id==='inbox'){
  return `<section class="panel wb-panel" aria-label="总览收集箱">
    ${heading('收集箱',all.length+' 条待整理记录',action('查看全部','nav','inbox'))}
    ${entries.length?entries.map(row=>{
      const related=entity(row.entityId);
      const description=[categoryOf(state,row),related?.title].filter(Boolean).join(' · ');
      return `<div class="wb-mini-row wb-inbox-row">
        <div>${button(esc(row.title),'capture-edit',row.id,'wb-row-title')}
        <small>${esc(description)}</small></div>
        ${button('整理为任务','inbox-convert',row.id,'wb-panel-link')}
      </div>`;
    }).join(''):emptyText('收集箱暂无记录，可随时保存待整理的想法。')}
    <div class="wb-panel-foot">${button('＋ 快速记录','capture','','wb-panel-link')}</div>
  </section>`;
 }
 if(id==='inspirations'){
  return `<section class="panel wb-panel">${heading('最近灵感','',action('记录灵感','idea-new',''))}
  ${entries.length?[...entries].reverse().map(e=>`<div class="wb-mini-row"><div>${button(esc(e.title),'idea-edit',e.id,'wb-row-title')}<small>${esc(ideaCategoryOf(e))}</small></div></div>`).join(''):emptyText('还没有记录灵感。')}</section>`;
 }
 if(id==='notifications'){
  return `<section class="panel wb-panel">${heading('待处理通知','',action('查看全部','nav','notifications'))}
  ${entries.length?entries.map(n=>`<div class="wb-mini-row"><div><strong>${esc(n.title)}</strong><small>${esc(n.detail)} · ${esc(n.date)}</small></div></div>`).join(''):emptyText('当前没有到期通知。')}</section>`;
 }
 if(id==='reimbursements'){
  return `<section class="panel wb-panel">${heading('待报销',all.length+' 项待处理',action('查看全部','nav','reimbursements'))}
    ${entries.length?entries.map(row=>`<div class="wb-mini-row"><div>
      ${button(esc(row.title),'reimbursement-open',row.id,'wb-row-title')}
      <small>${esc(reimbursementAmount(row))}</small></div></div>`).join(''):
      emptyText('目前没有待报销事项。')}</section>`;
 }
 if(id==='recent'){
  return `<section class="panel wb-panel">${heading('继续上次工作','最近访问的未完成任务')}
  ${entries.length?entries.map(x=>`<div class="wb-mini-row">${button(esc(x.record.title),x.kind==='entities'?'detail':x.kind==='boardTasks'?'board-edit':'idea-edit',x.id,'wb-row-title')}</div>`).join(''):emptyText('最近没有访问过需要继续处理的任务。')}</section>`;
 }
 return '';
}
function dashboardPage(){
 const config=dashboardConfig(state);
 const today=dateKey();
 const allWidgets=dashboardWidgets.filter(([id])=>id!=='reimbursements').map(([id])=>id);
 const hasContent=allWidgets.some(id=>dashboardWidgetData(id,today).length>0);
 const shown=config.order.filter(id=>!config.hidden.includes(id)&&
   (id==='reimbursements'?config.pinned.includes(id):
     config.showEmpty||config.pinned.includes(id)||(id==='today'&&hasContent)||dashboardWidgetData(id,today).length>0));
 const available=shown.map((id,index)=>({id,index,cols:config.widths[id]||6,height:config.heights[id]||0}));
 const widget=({id,index,cols,height})=>`<section class="wb-widget-shell ${dashboardEditing?'wb-rearrange':''}"
   data-dashboard-widget="${esc(id)}" ${dashboardEditing?`data-dashboard-drop="${esc(id)}"`:''}
   style="--wb-cols:${cols};--wb-height:${height?height+'px':'auto'};--wb-order:${index}">
   ${dashboardEditing?`<div class="wb-widget-toolbar">
     <span class="wb-widget-grip" draggable="true" data-dashboard-drag="${esc(id)}"
       title="拖动调整模块位置" aria-label="拖动${esc(dashboardWidgets.find(row=>row[0]===id)?.[1]||id)}调整位置">⠿</span>
     <strong>${esc(dashboardWidgets.find(row=>row[0]===id)?.[1]||id)}</strong>
     <span>拖动左侧移动模块 · 拖动右下角调整大小</span>
   </div>`:''}
   ${dashboardWidget(id,config.limit)}
   ${dashboardEditing?`<button type="button" class="wb-resize-handle" data-dashboard-resize="${esc(id)}"
     aria-label="调整模块大小" title="拖动调整宽度和高度">◢</button>`:''}
 </section>`;
 const tasks=dashboardWidgetData('today',today).filter(item=>item.status!=='done');
 const followups=dashboardWidgetData('followups',today);
 const projects=dashboardWidgetData('projects',today);
 const plan=dashboardWidgetData('week',today);
 const summary=hasContent?`<div class="wb-overview-strip" aria-label="今日工作概况">
   <div><strong>${tasks.length}</strong><span>今日待办</span></div>
   <div><strong>${plan.length}</strong><span>本周计划</span></div>
   <div><strong>${projects.length}</strong><span>进行中项目</span></div>
   <div><strong>${followups.length}</strong><span>等待跟进</span></div>
  </div>`:'';
 const settings=dashboardEditing?`<div class="wb-dashboard-overlay">
   <div class="wb-dashboard-backdrop" data-action="dashboard-config" aria-hidden="true"></div>
   <section class="wb-dashboard-editor" role="dialog" aria-modal="true" aria-label="自定义首页布局">
    <header class="wb-editor-header">
      <div><h2>自定义首页</h2><p>仅显示需要关注的信息</p></div>
      ${button('完成设置','dashboard-config','','pill')}
    </header>
    <div class="wb-editor-content">
      <div class="wb-editor-settings">
        <label class="wb-display-limit">模块显示条数
          <input type="number" id="dashboard-limit" min="2" max="20" step="1" value="${config.limit}" aria-label="每个模块最多显示的记录数">
        </label>
        <label class="wb-editor-check"><input type="checkbox" id="dashboard-show-empty" ${config.showEmpty?'checked':''}>显示没有内容的模块</label>
      </div>
      <div class="wb-editor-section-title"><h3>模块管理</h3><p>可拖动工作台上的模块标题和右下角，也能在这里精确设置宽度、高度及顺序。</p></div>
      <div class="wb-config-list">
      ${config.order.map((id,index)=>{
        const label=dashboardWidgets.find(row=>row[0]===id)?.[1]||id;
        const count=dashboardWidgetData(id,today).length;
        const hidden=config.hidden.includes(id);
        const visible=!hidden&&(id==='reimbursements'?config.pinned.includes(id):
          config.showEmpty||config.pinned.includes(id)||(id==='today'&&hasContent)||count>0);
        const cols=config.widths[id]||6;
        const height=config.heights[id]||0;
        return `<div class="wb-config-item" data-dashboard-drag="${esc(id)}" data-dashboard-drop="${esc(id)}">
          <span class="wb-grip" draggable="true" data-dashboard-drag="${esc(id)}" aria-label="拖动${esc(label)}调整顺序" title="拖动调整模块顺序">⠿</span>
          <div class="wb-module-meta"><strong class="wb-module-title">${esc(label)}</strong><small>${hidden?'已隐藏':config.pinned.includes(id)&&!count?'固定显示':count?count+' 条内容':'暂无内容 · 可手动显示'}</small></div>
          <div class="wb-config-actions">
            ${button(visible?'隐藏':'显示','dashboard-toggle',id)}
            <label class="wb-size-select">宽度<select data-dashboard-width="${esc(id)}" aria-label="${esc(label)}宽度">
              ${[3,4,5,6,7,8,9,10,11,12].map(n=>`<option value="${n}" ${n===cols?'selected':''}>${Math.round(n/12*100)}%</option>`).join('')}
            </select></label>
            <label class="wb-height-control">高度<input type="number" data-dashboard-height="${esc(id)}" aria-label="${esc(label)}高度" min="140" max="900" step="20" placeholder="自动" value="${height||''}"></label>
            <button type="button" data-action="dashboard-move" data-id="${esc(id)}|-1" aria-label="上移 ${esc(label)}" ${index===0?'disabled':''}>↑</button>
            <button type="button" data-action="dashboard-move" data-id="${esc(id)}|1" aria-label="下移 ${esc(label)}" ${index===config.order.length-1?'disabled':''}>↓</button>
          </div>
        </div>`;
      }).join('')}
      </div>
      <div class="wb-editor-footer">${button('恢复默认布局','dashboard-reset')}${button('完成设置','dashboard-config','','pill')}</div>
    </div>
   </section>
  </div>`:'';
 const start=!hasContent&&!config.showEmpty&&!shown.length?`<section class="panel wb-welcome-panel">
   <div class="wb-welcome-icon" aria-hidden="true">✓</div>
   <div class="wb-welcome-copy">
     <span class="wb-welcome-label">开始使用</span>
     <h3>先安排今天要完成的一项任务</h3>
     <p>记录当前最重要的工作，其他模块会在有内容后自动出现。</p>
     <div class="wb-welcome-actions">
       ${button('＋ 新建每日任务','new','day','pill')}
       ${button('创建项目','new','project')}
       ${button('记录灵感','idea-new','')}
     </div>
   </div>
  </section>`:'';
 return `<div class="wb-overview-heading">
   <div><h2>工作概览</h2><p>集中查看今天需要关注的事项</p></div>
   ${button('自定义布局','dashboard-config','','wb-settings-trigger')}
  </div>
  ${summary}${reviewBanner()}
  <div class="wb-widget-grid wb-smart-grid">
    ${available.map(widget).join('')}${start}
  </div>
  ${settings}
 `;
}
function refreshDashboardLayout(){
 const position=app.querySelector('.wb-editor-content')?.scrollTop||0;
 render();
 const editor=app.querySelector('.wb-editor-content');
 if(editor)editor.scrollTop=position;
}
function overview() {
  const active = state.entities.filter(e => !e.archived && e.status === 'active');
  const date = dateKey();
  const today = state.entities.filter(e => e.kind === 'day' && e.period === date && !e.archived && e.status !== 'paused');
  const reviews = dueReviews(state);
  return `<div class="page-heading"><div><h2>今天，从重要的事开始</h2><p>项目有方向，每周有重点，每天有进展。</p></div>${button('＋ 快速记录', 'capture', '', 'pill')}</div><div class="summary">${[['今日任务', today.length, 'day'], ['本周事项', active.filter(e => e.kind === 'week' && e.period === period('week')).length, 'week'], ['进行中项目', active.filter(e => e.kind === 'project').length, 'project'], ['待重新安排', reviews.length, 'backlog']].map(([t, n, a]) => `<button class="summary-card" data-action="nav" data-id="${a}"><b>${n}</b><p>${t}</p></button>`).join('')}</div>${reviewBanner()}${followUpPanel(date)}<section class="panel"><div class="panel-head"><h2>今日任务</h2>${button('＋ 新建', 'new', 'day', 'pill')}</div><div class="work-grid">${today.map(e => card(e)).join('')}</div>${!today.length ? empty('今天还没有安排。可以从周计划中创建任务，也可以直接添加。') : ''}</section><div class="two-columns"><section class="panel"><h2>本周重点</h2>${active.filter(e => e.kind === 'week' && e.period === period('week')).map(e => button(esc(e.title), 'detail', e.id, 'list-link')).join('') || empty('打开每周规划，确定本周要推进的事项。')}</section><section class="panel"><h2>近期日程</h2>${eventRows(state.events.filter(e => !e.done && e.date >= dateKey()).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)).slice(0, 5))}</section></div>`;
}
function followUpPanel(today) {
  const due = dueBoardFollowUps(state, today);
  return `<section class="panel" aria-labelledby="board-follow-ups">
    <h2 id="board-follow-ups">待跟进</h2>
    ${due.map(task => {
      const { project } = boardTaskContext(state, task.dailyTaskId);
      return `<div class="event-row follow-up-row"><div>
        ${button(esc(task.title), 'board-edit', task.id, 'daily-card-title')}
        ${task.waitingReason ? `<p class="follow-up-reason">${esc(task.waitingReason)}</p>` : ''}
        <small>${esc(project?.title || '未关联项目')}</small>
      </div><span class="badge">${task.followUpDate < today ? '已逾期' : '今日跟进'} · <time datetime="${esc(task.followUpDate)}">${esc(task.followUpDate)}</time></span></div>`;
    }).join('') || '<p class="section-copy">暂无到期的跟进事项。</p>'}
  </section>`;
}
function reviewBanner() {
  const rows = dueReviews(state); return rows.length ? `<section class="reminder-list"><strong>${rows.length} 项暂缓事项已到重新安排周期</strong>${button('查看待办库', 'nav', 'backlog')}</section>` : '';
}
function planningPanel(kind) {
  if (kind !== 'week' && kind !== 'month') return '';
  const data = planningOverview(state, kind, viewPeriod);
  const active = guideKind === kind && guidePeriod === data.target;
  const history = (state.planningSessions || []).filter(x => x.kind === kind).sort((a, b) => b.period.localeCompare(a.period)).slice(0, 4);
  const heading = '<div class="panel-head"><h2>周期规划向导</h2>' + button(data.session ? '重新查看规划' : '开始本期规划', 'guide-open', kind, 'pill') + '</div>';
  const historyHtml = history.length ? '<div class="guide-history"><span>历史规划：</span>' + history.map(x => button(esc(titlePeriod(kind, x.period)), 'guide-period', kind + '|' + x.period)).join('') + '</div>' : '';
  if (!active) return '<section class="panel guide-panel">' + heading + '<p class="section-copy">' + (data.session ? '本期规划已完成，可重新查看和调整原有事项。' : '按顺序检查顺延事项、待办提醒和本期规划，完成后保存规划记录。') + '</p>' + historyHtml + '</section>';
  const labelsForSteps = ['检查顺延事项', '处理待办提醒', '安排本期内容', '确认本期规划'];
  const itemRows = (rows, withResume = false) => rows.length ? rows.map(e => '<div class="guide-item"><div><strong>' + esc(e.title) + '</strong><small>' + esc(labels[e.kind]) + ' · ' + esc(e.period || e.reviewAt || '') + '</small></div>' + button('详情', 'detail', e.id) + (withResume ? button('重新安排', 'resume', e.id) : '') + '</div>').join('') : '<p class="section-copy">当前没有需要处理的事项。</p>';
  const bodies = [
    '<p class="section-copy">这些未完成事项已经进入当前周期，保留原任务标识和关联关系。</p>' + itemRows(data.carried),
    '<p class="section-copy">到期的暂缓事项可以重新安排，也可以在待办库中继续暂缓。</p>' + itemRows(data.reminders, true) + button('打开待办库', 'nav', 'backlog'),
    '<p class="section-copy">根据项目目标确定本期工作内容，可以直接修改已有事项或补充新计划。</p>' + itemRows(data.active) + button('＋ 新建' + labels[kind], 'new', kind, 'pill'),
    '<p class="section-copy">当前共有 ' + data.active.length + ' 项进行中的' + labels[kind] + '，其中 ' + data.carried.length + ' 项经过顺延。完成规划后会保存本期规划记录，现有任务继续共用同一份数据。</p>'
  ];
  return '<section class="panel guide-panel">' + heading + '<div class="guide-steps">' + labelsForSteps.map((label, index) => '<span class="' + (index === guideStep ? 'current' : '') + '">' + (index + 1) + '. ' + label + '</span>').join('') + '</div><h3>' + labelsForSteps[guideStep] + '</h3>' + bodies[guideStep] + '<div class="guide-controls">' + (guideStep > 0 ? button('上一步', 'guide-prev') : '') + (guideStep < 3 ? button('下一步', 'guide-next', '', 'pill') : button('完成本期规划', 'guide-finish', '', 'pill')) + button('关闭向导', 'guide-close') + '</div>' + historyHtml + '</section>';
}
function savedViewsBar(){
 const views=(state.settings?.views||[]).filter(v=>v.page===page);
 return `<div class="wb-saved-views">${button('保存此筛选','view-save')}${views.map(v=>button(esc(v.name),'view-open',v.id)+button('×','view-remove',v.id)).join('')}</div>`;
}
function planPage(kind) {
  const base=state.entities.filter(e=>e.kind===kind&&!!e.archived===archiveView&&
    (kind==='project'||archiveView||wasInPeriod(e,viewPeriod)));
  const list=filterPlanMetric(base.filter(e=>
    (!query||(e.title+' '+e.notes).toLowerCase().includes(query.toLowerCase()))&&
    (statusFilter==='all'||e.status===statusFilter)&&
    (priorityFilter==='all'||e.priority===priorityFilter)&&
    (!parentFilter||projectOf(state,e)?.id===parentFilter)&&
    categoryMatches(categoryOf(state,e),categoryFilter)),planMetricFilter);
  const current=kind!=='project'&&viewPeriod===period(kind);
  const selecting=bulkScope===kind;
  const planning=!archiveView?(current?reviewBanner():'')+planningPanel(kind)+
    (current&&kind!=='day'?'<div class="planning-hint"><strong>本期规划</strong><span>检查顺延事项，处理暂缓提醒，再补充本期重点。月度和每周事项无须分配执行日期。</span></div>':''):'';
  const totals=!archiveView&&['month','week','day'].includes(kind)?planTaskTotals(kind,base):'';
  const rowsMode=taskView(state.settings,kind)==='rows';
  const view=kind==='day'&&!archiveView?dailyCategorizedCards(list,selecting):
    rowsMode?'<div class="task-list" aria-label="任务列表">'+
      list.map(e=>taskCompactRow(e,selecting)).join('')+'</div>':
      '<div class="work-grid">'+list.map(e=>card(e,selecting)).join('')+'</div>';
  const emptyList=list.length?'':archiveView?empty('当前范围没有已归档的事项。'):
    empty('当前范围没有事项。','new-'+kind);
  return toolbar(kind)+(kind==='day'?filters(kind)+savedViewsBar()+totals+planning+
    (!archiveView?taskModeSwitch(kind,list):'')+
    (bulkScope===kind||archiveView?bulkTools(list,kind):''):
    planning+totals+filters(kind)+savedViewsBar()+taskModeSwitch(kind,list)+
    (bulkScope===kind?bulkTools(list,kind):''))+
    view+emptyList;
}
function globalBoardPage(){
 const list=globalBoardItems(state,{projectId:globalBoardProject,search:globalBoardSearch}).filter(task => categoryMatches(categoryOf(state, task), globalBoardCategory));
 const ready=list.filter(t=>t.stage==='todo'&&dependencies(state,t.id).every(x=>x.task.status==='done'||x.task.stage==='done'));
 const groups=globalBoardGrouping==='category'?categoryGroups(state, list).map(group => [group.root, group.root]):globalBoardGrouping==='status'?[...new Map(boardColumns.map(([id,name])=>[id,name]))]:state.entities.filter(e=>e.kind==='project').map(e=>[e.id,e.title]).concat([['','未关联项目']]);
 return `<div class="page-heading"><div><h2>跨项目总看板</h2><p>查看全部项目的看板任务，点击卡片修改原记录</p></div>${button('新建看板任务','board-new')}</div>
 <form id="global-board-filters" class="filter-bar"><label>查询<input name="search" value="${esc(globalBoardSearch)}"></label><label>项目<select name="project">${option('','全部项目',globalBoardProject)}${state.entities.filter(x=>x.kind==='project').map(e=>option(e.id,e.title,globalBoardProject)).join('')}</select></label><label>分类<select name="category">${option('', '全部分类', globalBoardCategory)}${categoryPaths(state).map(path=>option(path, path.replaceAll('/', ' / '), globalBoardCategory)).join('')}</select></label><button class="pill">筛选</button></form>
 <div class="tool-actions">${button('按项目分组','global-group','project',globalBoardGrouping==='project'?'pill':'text-button')}${button('按状态分组','global-group','status',globalBoardGrouping==='status'?'pill':'text-button')}${button('按分类分组','global-group','category',globalBoardGrouping==='category'?'pill':'text-button')}${button('保存此筛选','view-save')}</div>${savedViewsBar()}${taskModeSwitch('global-board')}
 <section class="panel"><h2>当前可以开始 · ${ready.length}</h2><div class="tool-actions">${ready.slice(0,8).map(t=>button(esc(t.title),'board-edit',t.id)).join('')||'<span>当前没有待开始且已满足前置条件的看板任务。</span>'}</div></section>
 ${taskView(state.settings,'global-board')==='rows'?
   '<div class="task-list">'+list.map(t=>boardCompactRow(t,false)).join('')+'</div>':
   `<div class="daily-board wb-global-board">${groups.map(([id,label])=>{const rows=list.filter(x=>(globalBoardGrouping==='category'?categoryOf(state,x).split('/')[0]:globalBoardGrouping==='status'?x.stage:x.projectId)===id);return `<section class="daily-column"><h3>${esc(label)} · ${rows.length}</h3>${rows.map(t=>`<div class="daily-card" ${taskAccentStyle(t)}>${button(esc(t.title),'board-edit',t.id,'daily-card-title')}${button('前置任务','task-dependencies',t.id)}${dependencyBadge(t)}<small>${esc(t.projectTitle)} · ${esc(t.dailyTitle)} · ${esc(t.stage)}</small></div>`).join('')||'<p class="section-copy">暂无任务</p>'}</section>`}).join('')}</div>`}`;
}
function notificationsPage(){
 const rows=visibleNotifications(state),all=Object.keys(state.settings?.notificationSnoozes||{}).length;
 return `<div class="page-heading"><div><h2>通知中心</h2><p>集中处理到期提醒、等待跟进、截止日期和日程</p></div></div><section class="panel">${rows.map(n=>`<div class="wb-notification"><div><strong>${esc(n.title)}</strong><p>${esc(n.detail)} · ${esc(n.date)}</p></div>${n.kind==='followup'?button('打开卡片','board-edit',n.source):n.kind==='event'?button('打开日程','nav','calendar'):n.kind==='reimbursement'?button('查看报销','reimbursement-open',n.source):button('打开任务','detail',n.source)}${button('明天再提醒','notify-snooze',n.id)}${button('已读','notify-read',n.id)}</div>`).join('')||'<p class="section-copy">当前没有需要处理的通知。</p>'}</section>`;
}
function dailyViewBar() {
  return '';
}
function boardLinkSummary(dailyTaskId) {
  const { daily, week, month, project } = boardTaskContext(state, dailyTaskId);
  if (!daily) return '独立看板任务';
  return [
    week && '周计划：' + week.title,
    month && '月度目标：' + month.title,
    project && '项目：' + project.title
  ].filter(Boolean).join(' · ') || '该每日任务尚无上级规划。';
}
function boardTaskForm(id = '', dailyTaskId = '') {
  const task = state.boardTasks.find(row => row.id === id);
  const parentId = task?.dailyTaskId ?? dailyTaskId;
  const candidates = state.entities.filter(item => item.kind === 'day' && (!item.archived || item.id === parentId));
  candidates.sort((a, b) => b.period.localeCompare(a.period) || a.title.localeCompare(b.title, 'zh-CN'));
  const start = viewPeriod >= dateKey() && validDate(viewPeriod) ? viewPeriod : dateKey();
  const stage = task?.stage || 'todo';
  const stages = task ? boardColumns : boardColumns.filter(([value]) => value !== 'done');
  const canChangeStage = !task || task.period === dateKey();
  openForm(task ? '编辑看板任务' : '新建看板任务', `
    ${field('标题', 'title', task?.title, 'text', true)}
    ${categoryEditorFields(task?.category || '')}
    <label>关联每日任务（可选）<select name="dailyTaskId">
      ${option('', '独立看板任务', parentId)}
      ${candidates.map(item => option(item.id, item.title + ' · ' + item.period, parentId)).join('')}
    </select></label>
    <p id="board-link-summary" class="section-copy" aria-live="polite">${esc(boardLinkSummary(parentId))}</p>
    <label>关联项目（可选）<select name="projectId">
      ${option('','按每日任务继承或暂不关联',task?.projectId||'')}
      ${state.entities.filter(e=>e.kind==='project'&&!e.archived).map(e=>option(e.id,e.title,task?.projectId||'')).join('')}
    </select></label>
    ${projectStepSelect(task?.projectStepId||'')}
    <div class="form-row">${field('看板日期', 'period', task?.period || start, 'date', true)}
      <label>优先级<select name="priority">${['重要', '一般', '随手'].map(value => option(value, value, task?.priority || '一般')).join('')}</select></label>
    </div>
    ${field('截止日期（可选）','deadline',task?.deadline||'','date')}
    ${reminderEditor([...(task?.reminders||[]),...(task?.remindAt?[task.remindAt]:[])])}
    <label>说明<textarea name="notes" rows="4">${esc(task?.notes)}</textarea></label>
    ${canChangeStage ? `<label>看板状态<select name="stage">${stages.map(([value, label]) => option(value, label, stage)).join('')}</select></label>` : ''}
    <fieldset id="board-follow-up-fields" ${stage === 'waiting' ? '' : 'hidden disabled'}>
      ${field('等待原因（可选）', 'waitingReason', task?.waitingReason || '')}
      ${field('跟进日期（可选）', 'followUpDate', task?.followUpDate || '', 'date')}
    </fieldset>
    ${task?`<section class="reimbursement-board-links"><h3>关联报销</h3>
      ${relatedReimbursements(state,{boardTaskId:task.id}).map(row=>`
        <div class="reimbursement-related">
          ${button(esc(row.title),'reimbursement-open',row.id)}
          <small>${esc(reimbursementAmount(row))} · ${esc(reimbursementTitle(row))}</small>
        </div>`).join('')||'<p class="section-copy">暂无关联报销记录。</p>'}
      ${button('＋ 新建关联报销','reimbursement-new','board|'+task.id)}</section>`:''}
    ${task ? button('删除看板任务', 'board-delete', task.id, 'text-button danger-button') : ''}`, 'board-task', id);
  refreshProjectStepSelect();
}
function deleteBoardTask(id) {
  const task = state.boardTasks.find(row => row.id === id);
  if (!task) return;
  confirm('删除看板任务', `将「${task.title}」移入回收站？`, () => deleteRecords('boardTasks', [id]), '确认删除');
}
function saveDailyMove(id, stage, restoreFocus = false) {
  const scrollLeft = app.querySelector('.daily-board')?.scrollLeft || 0;
  const next = moveBoardTask(state, id, stage);
  if (next === state || !save(next)) return;
  render();
  toast('已移至' + stageLabel(stage));
  const board = app.querySelector('.daily-board');
  if (board) board.scrollLeft = scrollLeft;
  if (restoreFocus) {
    const control = app.querySelector(`[data-daily-stage="${CSS.escape(id)}"]`);
    control?.focus({ preventScroll: true });
    control?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
}
function highlightDrop(target = null) {
  if (dropColumn === target) return;
  dropColumn?.classList.remove('daily-drop-target');
  target?.classList.add('daily-drop-target');
  dropColumn = target;
}
function clearDailyDrag() {
  draggedTask = '';
  highlightDrop();
}

function projectCreationFields() {
  if (!window.showDirectoryPicker) return '<p class="section-copy">当前浏览器不支持直接创建本地文件夹。可在支持目录访问的 Chrome 或 Edge 中打开 FocusOS，或先建立项目记录后关联现有文件夹。</p><input type="hidden" name="projectStorageMode" value="record">';
  return `<label>项目资料保存方式
    <select name="projectStorageMode">
      <option value="create" selected>在本地创建项目文件夹和资料</option>
      <option value="record">暂时仅保存项目记录</option>
    </select></label>
    <div id="project-creation-parent">
      <div class="tool-actions">${button('选择本地父目录', 'pick-project-creation-parent', '', 'pill')}<span id="project-creation-location" role="status">尚未选择目录</span></div>
      <p class="section-copy">将在所选目录中新建与项目同名的文件夹，包括 README.md、FocusOS/项目资料.md 和资料、文档、成果三个子目录。</p>
    </div>`;
}
function updateProjectCreationControls() {
  const panel = form.querySelector('#project-creation-parent');
  if (panel) panel.hidden = form.elements.projectStorageMode.value !== 'create';
}
async function pickProjectCreationParent() {
  if (!newProjectDraft || newProjectDraft.choosing || newProjectDraft.saving) return;
  const draft = newProjectDraft;
  const buttonElement = form.querySelector('[data-action="pick-project-creation-parent"]');
  draft.choosing = true;
  buttonElement.disabled = true;
  try {
    const parent = await window.showDirectoryPicker({ mode: 'readwrite' });
    if (draft !== newProjectDraft || !dialog.open || pendingExternal) return;
    draft.parent = parent;
    form.querySelector('#project-creation-location').textContent = parent.name + '（已选择）';
    form.querySelector('#form-error').textContent = '';
  } catch (error) {
    if (error.name !== 'AbortError') form.querySelector('#form-error').textContent = '无法选择父目录：' + error.message;
  } finally {
    draft.choosing = false;
    buttonElement.disabled = false;
  }
}
async function confirmCreateProjectDirectory(data, existingId = '') {
  const draft = newProjectDraft;
  if (!draft || draft.saving || !draft.parent) throw new Error('请选择本地父目录后再创建项目文件夹。');
  if (pendingExternal) throw new Error('数据已从其他页面更新，请重新打开项目编辑窗口。');
  draft.saving = true;
  const submit = form.querySelector('button[type="submit"]');
  submit.disabled = true;
  try {
    const existing = existingId ? entity(existingId) : null;
    if (existingId && !existing) throw new Error('项目不存在。');
    if (existing && handles.has('project-' + existing.id)) throw new Error('项目已经关联本地文件夹。');
    const { projectStorageMode, progressMode, ...projectData } = data;
    const project = existing || validateEntity(state, {
      ...projectData, id: uid(), kind: 'project', folderPath: '',
      manualProgress: progressMode === 'manual' ? Number(data.manualProgress) : ''
    });
    const name = projectFolderName(project.title);
    const candidate = { ...project, folderName: name, folderPath: '' };
    const next = existing
      ? { ...state, entities: state.entities.map(item => item.id === existing.id ? candidate : item), logs: [...state.logs] }
      : { ...state, entities: [...state.entities, candidate], logs: [...state.logs] };
    if (!existing) log(next, project.id, '创建项目：' + project.title, 'plan');
    const directory = await createProjectDirectory(draft.parent, candidate, next, dateKey());
    candidate.localMaterialsUpdatedAt = dateKey();
    const key = 'project-' + project.id;
    await updateProjectHandles([{ id: key, handle: directory }]);
    try {
      if (pendingExternal) throw new Error('其他页面已更新项目数据。');
      if (!save(next)) throw new Error(storageError || '无法保存项目记录。');
    } catch (error) {
      await updateProjectHandles([], [key]);
      throw error;
    }
    handles.set(key, directory);
    dialog.close();
    showProjectFolder(project.id);
    toast('项目文件夹和项目资料已创建');
  } finally {
    draft.saving = false;
    submit.disabled = false;
  }
}
function projectDirectoryForm(id) {
  if (!window.showDirectoryPicker) { toast('请使用支持文件系统访问的 Chrome 或 Edge。'); return; }
  if (handles.has('project-' + id)) { toast('项目已关联本地文件夹。'); return; }
  const project = entity(id);
  if (!project) return;
  newProjectDraft = { parent: null, choosing: false, saving: false };
  openForm('为项目创建文件夹', `<p class="section-copy">项目：${esc(project.title)}</p>
    <p>将在选择的父目录下创建项目文件夹，同时生成项目概览、任务及灵感资料。</p>
    <div id="project-creation-parent"><div class="tool-actions">
      ${button('选择本地父目录', 'pick-project-creation-parent', '', 'pill')}
      <span id="project-creation-location" role="status">尚未选择目录</span>
    </div></div>`, 'project-directory', id, '创建文件夹和资料');
}
async function refreshProjectMaterials(id) {
  const project = entity(id);
  const handle = handles.get('project-' + id);
  if (!project) throw new Error('项目不存在。');
  if (!handle) throw new Error('请先关联本地文件夹。');
  const granted = await handle.queryPermission({ mode: 'readwrite' }) === 'granted' ||
    await handle.requestPermission({ mode: 'readwrite' }) === 'granted';
  if (!granted) throw new Error('尚未授予文件夹写入权限。');
  await writeProjectMaterials(handle, project, state, dateKey());
  project.localMaterialsUpdatedAt = dateKey();
  commit('项目资料已更新到本地文件夹');
}

function projectFolder(e) {
  const linked = e.folderName || e.folderPath;
  return `<div class="folder-box" id="project-folder" tabindex="-1">
    <strong>本地项目文件夹</strong>
    <p>${esc(e.folderName || (e.folderPath ? '已记录路径' : '尚未关联'))}</p>
    ${e.folderPath ? `<code>${esc(e.folderPath)}</code>` : ''}
    <div class="tool-actions">
      ${!handles.has('project-' + e.id) ? button('创建本地项目文件夹', 'project-directory-new', e.id) : ''}
      ${button(e.folderName ? '重新选择文件夹' : '选择现有文件夹', 'folder', e.id)}
      ${handles.has('project-' + e.id) ? button('更新本地项目资料', 'project-material-refresh', e.id) : ''}
      ${button(e.folderPath ? '修改路径' : '填写 Windows 路径', 'folder-path', e.id)}
      ${e.folderPath ? button('复制路径', 'copy-path', e.id) : ''}
      ${linked ? button('解除关联', 'unlink-folder', e.id) : ''}
    </div>
    <small>新建本地项目文件夹将生成 README.md、FocusOS/项目资料.md 及资料、文档、成果子目录。关联已有文件夹后，可使用“更新本地项目资料”将当前规划写入对应目录。填写路径仅用于复制。</small>
    ${e.localMaterialsUpdatedAt ? `<p class="section-copy">最近写入项目资料：${esc(e.localMaterialsUpdatedAt)}</p>` : ''}
  </div>`;
}
function taskSource(e) {
  if (!e.obsidianTask) return '';
  const { path, start, end } = e.obsidianTask;
  const sourceDate = start ? start + (end !== start ? ' 至 ' + end : '') : '原文未标日期 · 导入时指定 ' + e.originalPeriod;
  return `<p class="section-copy">Obsidian 来源：${esc(path)} · ${esc(sourceDate)}</p>`;
}
function taskDependencyPanel(e) {
 if(e.kind==='project')return '';
 const rows=dependencies(state,e.id);
 return '<section class="panel"><div class="panel-head"><h2>前置任务</h2>'+button('设置依赖','task-dependencies',e.id)+'</div>'+
 (rows.map(row=>'<p>'+esc(row.task.title)+' · '+(row.task.status==='done'||row.task.stage==='done'?'已完成':'尚未完成')+'</p>').join('')||'<p>暂无前置任务。</p>')+'</section>';
}
function dependencyBadge(e){
 const pending=dependencies(state,e.id).filter(row=>row.task.status!=='done'&&row.task.stage!=='done');
 return pending.length?'<span class="badge">等待 '+pending.length+' 个前置任务</span>':'';
}
function detail() {
  const e = entity(selectedEntity); if (!e) { selectedEntity = ''; return overview(); }
  const p = progress(state, e), childKind = kinds[kinds.indexOf(e.kind) + 1];
  const associated = state.links.filter(l => l.entityId === e.id);
  return `<div class="page-heading"><div><p>${labels[e.kind]}详情</p><h2>${esc(e.title)}</h2></div><div class="tool-actions">${button('返回列表', 'back')}${button('复制事项链接', 'copy-link', e.id)}${button('编辑', 'edit', e.id, 'pill')}${button('记录进展','progress-add','entity|'+e.id+'|')}${button('记录感悟','insight-new',e.id)}${button('截止日期与提醒','reminder-settings','entity|'+e.id)}${button(e.kind === 'project' ? '删除项目' : '删除任务', 'delete-entity', e.id, 'text-button danger-button')}</div></div><div class="two-columns"><section class="panel"><div class="status-line"><span class="badge">${itemStatus(e)}</span>${manualTaskProgress(e)!==null?`<b>${manualTaskProgress(e)}%</b><span>手动进度</span>`:''}</div><p class="section-copy">分类：${esc(categoryOf(state,e).replaceAll('/', ' / '))}</p>${e.deadline?`<p class="section-copy">截止日期：${esc(e.deadline)}</p>`:''}${(e.reminders?.length||e.remindAt)?`<p class="section-copy">已设置 ${new Set([...(e.reminders||[]),e.remindAt].filter(Boolean)).size} 次提醒</p>`:''}${e.obsidianTask && e.notes ? `<div class="markdown">${markdown(e.notes)}</div>` : e.notes || e.kind !== 'day' ? `<p class="long-text">${esc(e.notes || '添加目标、阶段和预期成果，让规划更清晰。')}</p>` : ''}${e.projectStepId?`<p class="section-copy">所属项目子分类：${esc(projectStepPath(state,projectOf(state,e)?.id,e.projectStepId))}</p>`:''}${e.kind !== 'project' ? `<p class="section-copy">当前周期 ${esc(e.period)} · 原始周期 ${esc(e.originalPeriod)} · 顺延 ${e.rollovers || 0} 次</p>` : ''}${entity(e.sourceEntityId) ? `<p class="section-copy">原收集记录关联：${button(esc(associationLabel({entityId: e.sourceEntityId, stepId: e.sourceStepId || ''})), 'detail', e.sourceEntityId)}</p>` : ''}${e.kind === 'project' ? projectFolder(e) : taskSource(e)}<div class="tool-actions">${e.status === 'active' ? button('移入待办库', 'pause', e.id) : e.status === 'paused' ? button('重新安排', 'resume', e.id) : ''}${button(e.archived ? '取消归档' : '归档事项', 'archive', e.id)}</div></section><section class="panel"><div class="panel-head"><h2>关联笔记</h2>${button('＋ 关联', 'link-note', e.id, 'pill')}</div>${associated.map(l => { const n = notes.find(n => n.id === l.noteId); return `<div class="note-association">${button(esc(n?.title || l.path || '关联笔记'), 'note', l.noteId)}<small>${n?.missing ? '文件缺失，请重新关联' : esc(n?.path || l.path || '索引尚未加载')}</small>${button('解除', 'unlink-note', l.id)}</div>`; }).join('') || empty('可关联 Obsidian 中的项目文档。')}</section></div>${e.kind === 'project' ? `<section class="panel"><div class="panel-head"><h2>阶段与里程碑</h2>${button('＋ 里程碑', 'milestone', e.id, 'pill')}</div>${(e.milestones || []).map(m => `<div class="milestone"><input type="checkbox" data-milestone="${m.id}" data-parent="${e.id}" aria-label="完成里程碑 ${esc(m.title)}" ${m.done ? 'checked' : ''}><div><strong>${esc(m.title)}</strong><small>${esc(m.date || '未设置日期')} · 权重 ${m.weight}</small></div>${button('编辑', 'edit-milestone', m.id)}${button('删除', 'delete-milestone', m.id)}</div>`).join('') || empty('为重要阶段设置里程碑，可根据权重计算项目进度。')}</section>` : ''}${`<section class="panel"><div class="panel-head"><div><h2>${e.kind === 'project' ? '项目子分类' : '任务环节'}</h2><p class="section-copy">${e.kind==='project'?'支持多级子分类，任务创建时可以直接关联。':'支持多级环节拆分。'}</p></div>${button(e.kind==='project'?'＋ 添加任务子分类':'＋ 添加环节', 'task-step-add', e.id, 'pill')}</div>
    <div class="task-phase-tree">${taskPhaseTree(e) || empty('尚未添加下级环节。')}</div></section>`}${childKind ? `<section class="panel"><div class="panel-head"><h2>关联${labels[childKind]}</h2>${button('＋ 创建', 'child', e.id, 'pill')}</div><div class="work-grid">${children(state, e.id).map(e => card(e)).join('')}</div>${!children(state, e.id).length ? empty('尚未创建下级事项。') : ''}</section>` : ''}${linkedTaskProgressPanel(e)}${activityPanel(e)}${insightPanelHtml(state,e)}${reimbursementRelations(e)}${shoppingRelatedHtml(state,e)}${taskDependencyPanel(e)}${e.kind==='project'?projectTimelinePanel(e)+projectExperimentsPanel(e):''}<section class="panel"><div class="panel-head"><h2>关联灵感</h2>${button('＋ 记录灵感', 'idea-new', e.id, 'pill')}</div>${inspirationCards(state.inspirations.filter(idea => idea.entityId === e.id)) || empty('暂无关联灵感。')}</section>`;
}
function linkedTaskProgressPanel(item) {
  const scope=relatedProgressScope(state,item.id);
  if(!scope.tasks.length&&!scope.boards.length)return '';
  const {total,done,open}=scope.counts;
  const taskRows=scope.latest.map(({row,latestRecord,latestLog})=>{
    const percentage=manualTaskProgress(row);
    const newerLog=latestLog&&(!latestRecord||latestLog.at.slice(0,10)>=latestRecord.date);
    const recent=newerLog?latestLog?.text:latestRecord?.text||latestRecord?.nextSteps||'';
    const date=newerLog?latestLog?.at.slice(0,10):latestRecord?.date;
    const relatedProject=projectOf(state,row);
    return `<div class="linked-task-progress-row" data-linked-progress-task="${esc(row.id)}">
      <div><strong>${esc(row.title)}</strong><small>${esc(labels[row.kind])} · ${row.status==='done'?'已完成':row.status==='paused'?'已暂缓':'进行中'}${percentage===null?'':' · 手动进度 '+percentage+'%'}${relatedProject&&item.kind!=='project'?' · '+esc(relatedProject.title):''}</small>
      ${recent?`<p class="section-copy">最近记录 · ${esc(date)}：${esc(recent)}</p>`:''}</div>
      ${button('打开任务','detail',row.id)}
    </div>`;
  });
  const boardRows=scope.boards.map(row=>`<div class="linked-task-progress-row" data-linked-board="${esc(row.id)}">
    <div><strong>${esc(row.title)}</strong><small>看板任务 · ${row.stage==='done'?'已完成':'进行中'}${manualTaskProgress(row)==null?'':' · 手动进度 '+manualTaskProgress(row)+'%'}</small></div>
    ${button('打开看板任务','board-edit',row.id)}
  </div>`);
  return `<section class="panel linked-task-progress" aria-label="关联任务进展">
    <div class="panel-head"><div><h2>关联任务进展</h2>
    <p class="section-copy">自动汇总关联的下级任务与看板任务；完成情况随原任务更新。</p></div></div>
    <p class="linked-progress-summary">关联任务 ${total} 项 · 已完成 ${done} 项 · 进行中及暂缓 ${open} 项
      ${scope.boards.length?' · 看板任务 '+scope.boards.length+' 项':''}</p>
    ${taskRows.concat(boardRows).join('')}
  </section>`;
}
function activityPanel(item) {
  const isProject=item.kind==='project';
  const scope=relatedProgressScope(state,item.id);
  const related=scope.entities;
  const relatedIds=new Set(related.map(row=>row.id));
  const boards=scope.boards;
  const all=[];
  const addProgress=(row,kind,ownerId,stepId='',source='')=>{
    for(const entry of row.progressEntries||[]) {
      const link=[kind,ownerId,stepId,entry.id].join('|');
      all.push({type:'progress',at:entry.date+'T12:00:00',html:`
        <div class="timeline"><small>${esc(entry.date)} · ${esc(source||row.title)}
          ${entry.percent==null?'':' · 手动进度 '+entry.percent+'%'}</small>
          ${entry.text?`<p class="long-text">${esc(entry.text)}</p>`:''}
          ${entry.nextSteps?`<p class="section-copy">下一步：${esc(entry.nextSteps)}</p>`:''}
          <div class="tool-actions">
            ${button('编辑','progress-edit',link)}
            ${button('删除','progress-delete',link,'text-button danger-button')}
            ${(kind==='entity'||kind==='step')&&ownerId!==item.id?button('查看任务','detail',ownerId):''}
          ${kind==='board'?button('查看看板','board-edit',ownerId):''}
          </div></div>`});
    }
  };
  for(const owner of related) {
    addProgress(owner,'entity',owner.id,'',owner.title);
    for(const step of owner.steps||[])addProgress(step,'step',owner.id,step.id,
      owner.title+' / '+taskStepPath(state,owner.id,step.id).join(' / '));
  }
  for(const board of boards)addProgress(board,'board',board.id,'','看板：'+board.title);
  for(const logRecord of state.logs.filter(logRecord=>relatedIds.has(logRecord.entityId))) {
    all.push({type:logRecord.type==='manual'?'progress':'operation',at:logRecord.at,html:`
      <div class="timeline"><small>${esc(new Date(logRecord.at).toLocaleString('zh-CN'))}
        · ${esc(entity(logRecord.entityId)?.title||item.title)}</small>
        <p class="long-text">${esc(logRecord.text)}</p>
        ${logRecord.type==='manual'?`<div class="tool-actions">
          ${button('编辑','edit-log',logRecord.id)}
          ${button('删除','delete-log',logRecord.id,'text-button danger-button')}
        </div>`:''}</div>`});
  }
  const names={rollover:'自动顺延',pause:'移入待办库',resume:'重新安排',
    'obsidian-import':'从 Obsidian 导入',complete:'完成',reopen:'重新开始',
    archive:'归档',unarchive:'恢复归档'};
  for(const owner of related)for(const h of owner.history||[]) {
    if(['complete','reopen'].includes(h.action)&&state.logs.some(l=>
      l.entityId===owner.id&&l.type==='status'&&l.at.slice(0,10)===h.at))continue;
    const date=String(h.at||h.period||owner.createdAt||'');
    if(!date)continue;
    all.push({type:'operation',at:date+'T00:00:00',html:`
      <div class="history-row"><small>${esc(date)} · ${esc(owner.title)}</small>
        <span>${esc(names[h.action]||h.action)}
          ${esc(h.from||'')}${h.to?' → '+esc(h.to):''}</span></div>`});
  }
  for(const relatedTask of scope.tasks) {
    if(relatedTask.status!=='done')continue;
    const completed=relatedTask.completedAt||relatedTask.period;
    if(!completed)continue;
    all.push({type:'progress',at:completed+'T12:00:00',html:`
      <div class="timeline" data-linked-completion="${esc(relatedTask.id)}">
        <small>${esc(completed)} · ${esc(labels[relatedTask.kind])} · 任务完成</small>
        <p class="long-text">${esc(relatedTask.title)}</p>
        <div class="tool-actions">${button('查看任务','detail',relatedTask.id)}</div>
      </div>`});
  }
  all.sort((a,b)=>b.at.localeCompare(a.at));
  const selected=all.filter(record=>activityFilter==='all'||record.type===activityFilter);
  return `<section class="panel" aria-label="${isProject?'项目动态':'任务动态'}">
    <div class="panel-head"><div><h2>${isProject?'项目动态':'任务动态'}</h2>
      <p class="section-copy">按时间汇总此${isProject?'项目':'任务'}及其关联下级任务、任务环节和看板任务的进展。来源任务的修改会自动更新此处。</p></div>
      ${button('＋ 记录进展','progress-add','entity|'+item.id+'|','pill')}</div>
    <div class="daily-view-switch" role="group" aria-label="筛选项目动态">
      ${[['all','全部动态'],['progress','工作进展'],['operation','操作记录']].map(([id,label])=>
        `<button type="button" data-action="activity-filter" data-id="${id}"
          aria-pressed="${activityFilter===id}">${label}</button>`).join('')}
    </div>
    ${selected.length?selected.map(row=>row.html).join(''):empty('暂无相关记录。')}
  </section>`;
}
function simpleBulkTools(items, type) {
  if (bulkScope !== type) return batchToggle(type, items);
  const count=items.filter(item=>otherSelected.has(type+':'+item.id)).length;
  return `<section class="panel bulk-tools"><label class="inline-check"><input type="checkbox" data-other-select-all="${type}" ${items.length && count===items.length?'checked':''}>全选当前列表（${items.length}）</label><strong>已选 ${count} 项</strong>${type==='event'?button('批量完成','other-bulk-done',type):''}${button('批量删除','other-bulk-delete',type,'text-button danger-button')}${button('退出批量操作', 'bulk-close')}</section>`;
}
function backlogPage() {
  const roots = state.entities.filter(e => !e.archived && e.status === 'paused' && (!e.suspendedBy || e.suspendedBy === e.id || entity(e.suspendedBy)?.status !== 'paused'));
  return `<div class="page-heading"><div><h2>待办库</h2><p>暂时不执行的事项。每日任务在下周提醒，每周事项在下月提醒。</p></div></div>${reviewBanner()}${taskModeSwitch('backlog', roots)}${bulkScope==='backlog'?bulkTools(roots,'backlog'):''}${roots.map(e => `<section class="panel backlog-record ${taskView(state.settings,'backlog')==='rows'?'backlog-list-row':''}" ${taskAccentStyle(e)}><div class="panel-head">${bulkScope === 'backlog' ? `<label class="inline-check"><input type="checkbox" data-bulk-id="${e.id}" aria-label="选择 ${esc(e.title)}" ${bulkSelected.has(e.id) ? 'checked' : ''}>选择</label>` : ''}<h2>${esc(e.title)}</h2><span class="badge">${labels[e.kind]}</span></div><p class="section-copy">${e.reviewAt <= dateKey() ? '现在可以重新安排' : '下次提醒：' + esc(e.reviewAt)} · ${descendants(state, e.id).filter(x => x.status === 'paused').length} 项下级事项已暂缓</p><div class="tool-actions">${button('重新安排', 'resume', e.id, 'pill')}${button('继续暂缓', 'defer', e.id)}${button('修改提醒日期', 'review-date', e.id)}${button('详情', 'detail', e.id)}${button('归档', 'archive', e.id)}</div></section>`).join('') || empty('待办库为空。可在事项详情中选择暂缓。')}`;
}
function eventRows(rows, selecting = false) {
  return rows.map(e => `<div class="event-row">${selecting
    ? `<input type="checkbox" data-other-id="event:${e.id}" aria-label="选择日程 ${esc(e.title)}" ${otherSelected.has('event:' + e.id) ? 'checked' : ''}>`
    : `<input type="checkbox" data-event-done="${e.id}" aria-label="完成日程 ${esc(e.title)}" title="${e.done ? '取消完成' : '标记完成'}" ${e.done ? 'checked' : ''}>`}<div><strong>${esc(e.title)}</strong><small>${esc(e.date)} ${esc(e.time || '全天')} ${esc(e.location || '')}</small></div>${button('编辑', 'event-edit', e.id)}${button('删除', 'event-delete', e.id)}</div>`).join('') || empty('暂无日程。');
}
function dayCompletionPanel(date, { daily, board }) {
  const completed = daily.filter(row => row.status === 'done');
  const open = daily.filter(row => row.status === 'open');
  const paused = daily.filter(row => row.status === 'paused');
  const rows = [...completed, ...open, ...paused];
  const labelsForDay = { done: '已完成', open: '未完成', paused: '已暂缓' };
  const progressToday=progressSummary(state,date,date).records;
  const progressFor=(kind,id,stepId='')=>progressToday.filter(record=>
    record.ownerKind===kind&&record.ownerId===id&&(!stepId||record.stepId===stepId))
    .map(record=>`<div class="calendar-progress"><small>当日进展${record.entry.percent==null?'':' · 手动进度 '+record.entry.percent+'%'}</small>
    ${record.entry.text?`<p>${esc(record.entry.text)}</p>`:''}${record.entry.nextSteps?`<small>下一步：${esc(record.entry.nextSteps)}</small>`:''}</div>`).join('');

  return `<section class="panel calendar-detail" aria-labelledby="calendar-detail-title">
    <div class="panel-head"><h2 id="calendar-detail-title">${esc(date)} 任务完成情况</h2></div>
    <p class="calendar-totals"><strong>已完成 ${completed.length} 项</strong><span>未完成 ${open.length} 项</span>${paused.length ? `<span>已暂缓 ${paused.length} 项</span>` : ''}</p>
    ${rows.length ? `<ul class="calendar-task-list" aria-label="每日任务">${rows.map(({ task, status, completedAt }) => `<li>
      ${button(esc(task.title), 'detail', task.id, 'list-link')}
      <span class="badge ${status === 'done' ? 'calendar-done' : ''}">${labelsForDay[status]}</span>
      ${status !== 'done' && completedAt ? `<small>${esc(completedAt)} 完成</small>` : ''}
      ${progressFor('entity',task.id)}
    </li>`).join('')}</ul>` : empty('当天没有每日任务记录。')}
    ${board.length ? `<section class="calendar-board"><h3>看板卡片</h3>
      <ul class="calendar-task-list">${board.map(task => `<li><span>${esc(task.title)}</span><span class="badge ${task.completedAt === date ? 'calendar-done' : ''}">${task.completedAt === date ? '已完成' : task.stage === 'done' ? '未完成' : stageLabel(task.stage)}</span>${progressFor('board',task.id)}</li>`).join('')}</ul>
    </section>` : ''}
    ${progressToday.filter(record=>record.ownerKind==='step'||record.ownerKind==='entity'&&
      !daily.some(({task})=>task.id===record.ownerId)).length?
      `<section class="calendar-progress-extra"><h3>其他任务的当日进展</h3>${
      progressToday.filter(record=>record.ownerKind==='step'||record.ownerKind==='entity'&&
      !daily.some(({task})=>task.id===record.ownerId)).map(record=>
      `<div class="timeline"><strong>${esc(record.title)}</strong>
        <small>${record.entry.percent==null?'':' 手动进度 '+record.entry.percent+'%'}</small>
        ${record.entry.text?`<p>${esc(record.entry.text)}</p>`:''}
        ${record.entry.nextSteps?`<p class="section-copy">下一步：${esc(record.entry.nextSteps)}</p>`:''}</div>`).join('')}</section>` : ''}
  </section>`;
}
function calendarPage() {
  const selected = viewPeriod;
  const today = dateKey();
  const month = selected.slice(0, 7);
  const events = state.events.filter(e => e.date.startsWith(month))
    .sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
  const first = period('week', period('month', selected));
  const weekdays = ['一', '二', '三', '四', '五', '六', '日'];
  const selectedTasks = dayTaskOverview(state, selected);
  const grid = `<div class="month-grid">${weekdays.map(d => `<span class="weekday">${d}</span>`).join('')}${Array.from({ length: 42 }, (_, i) => {
    const date = shiftPeriod('day', first, i);
    const { daily } = date === selected ? selectedTasks : dayTaskOverview(state, date);
    const done = daily.filter(row => row.status === 'done').length;
    const dayEvents = events.filter(event => event.date === date).length;
    return `<button type="button" class="calendar-cell ${date.startsWith(month) ? '' : 'outside'} ${date === today ? 'today' : ''}" data-action="calendar-day" data-id="${date}"
      aria-label="${date} 查看任务完成情况" aria-pressed="${date === selected}" aria-controls="calendar-detail-title"${date === today ? ' aria-current="date"' : ''}>
      <b>${Number(date.slice(-2))}</b>${daily.length ? `<small class="calendar-count" title="已完成 ${done} 项，共 ${daily.length} 项">${done}/${daily.length}</small>` : ''}
      ${dayEvents ? `<small class="calendar-event-count">${dayEvents} 项日程</small>` : ''}
    </button>`;
  }).join('')}</div>`;
  return `<div class="page-heading"><div><h2>日程与任务日历</h2></div><div class="tool-actions">${button('＋ 新建每日任务', 'calendar-task-new', '', 'pill')}${button('＋ 新建日程', 'event-new', '', 'pill')}</div></div>
    <div class="calendar-layout">
      <section class="panel"><label class="date-control">查看月份<input id="calendar-month" type="month" value="${month}"></label>
        ${grid}<p class="section-copy">日期中的数字表示已完成任务数 / 当日任务数。</p>
      </section>
      ${dayCompletionPanel(selected, selectedTasks)}
    </div>
    <section class="panel"><h2>本月日程</h2>${simpleBulkTools(events, 'event')}${eventRows(events, bulkScope === 'event')}</section>`;
}
function inspirationCards(ideas) {
  return ideas.map(idea => {
    const linked = entity(idea.entityId);
    return `<article class="panel idea-card">
      <div class="panel-head"><div><span class="idea-category-label">${esc(ideaCategoryOf(idea, state))}</span><h3>${esc(idea.title)}</h3></div>
        <div class="tool-actions">${button('编辑', 'idea-edit', idea.id)}${button('删除', 'idea-delete', idea.id, 'text-button danger-button')}</div></div>
      ${idea.body ? `<p class="long-text">${esc(idea.body)}</p>` : ''}
      ${linked ? button(esc(associationLabel(idea)), 'detail', linked.id) : ''}
    </article>`;
  }).join('');
}
function inspirationPage() {
  const rows = [...state.inspirations].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const categories=['全部',...ideaCategories(state)];
  const visible=ideaCategoryFilter==='全部'?rows:rows.filter(idea=>categoryMatches(categoryOf(state,idea),ideaCategoryFilter));
  return `<div class="page-heading"><div><h2>灵感</h2><p>按生活、科研等分类整理想法，也可以创建自己的分类。</p></div>${button('＋ 记录灵感', 'idea-new', '', 'pill')}</div>
    <div class="idea-category-filter" role="group" aria-label="按分类筛选灵感">
      ${categories.map(category=>{
        const total=category==='全部'?rows.length:rows.filter(idea=>categoryMatches(categoryOf(state,idea),category)).length;
        return `<button type="button" data-action="idea-filter" data-id="${esc(category)}"
          aria-pressed="${category===ideaCategoryFilter}" class="idea-filter-pill ${category===ideaCategoryFilter?'selected':''}">${esc(category)} <span>${total}</span></button>`;
      }).join('')}
    </div>
    ${inspirationCards(visible) || empty(rows.length?'这个分类还没有灵感记录。':'还没有灵感记录。')}`;
}
function inspirationForm(id = '', linkedId = '') {
  const idea = state.inspirations.find(row => row.id === id);
  const target = idea?.entityId ?? linkedId;
  const category=idea?.category || (ideaCategoryFilter!=='全部'&&ideaCategoryFilter!=='未分类'?ideaCategoryFilter:'');
  openForm(idea ? '编辑灵感' : '记录灵感', `
    ${field('标题', 'title', idea?.title || '', 'text', true)}
    <label>灵感内容<textarea name="body" rows="6" maxlength="10000">${esc(idea?.body || '')}</textarea></label>
    ${categoryEditorFields(category, 'idea-category-options')}
    ${associationFields(target, idea?.stepId || '', '独立灵感')}`, 'inspiration', id, '保存灵感');
}
function insightForm(id='',linkedId=''){
  const record=(state.insightEntries||[]).find(row=>row.id===id);
  openForm(record?'编辑感悟':'记录感悟',insightEditorHtml(state,record||{},linkedId),
    'insight',id,'保存感悟');
}
function shoppingItemForm(id='',linkedId=''){
  const item=(state.shoppingItems||[]).find(row=>row.id===id);
  openForm(item?'编辑购物物品':'新增购物物品',
    shoppingFormHtml(state,item||{entityId:linkedId}),'shopping-item',id,'保存物品');
}
function inboxPage() {
  const entries = inboxCategoryFilter === '全部' ? state.inbox : state.inbox.filter(item => categoryMatches(categoryOf(state, item), inboxCategoryFilter));
  return `<div class="page-heading"><div><h2>快速收集箱</h2><p>可以先保存想法，也可以直接关联现有项目或日、周、月计划。</p></div>${button('＋ 记录', 'capture', '', 'pill')}</div><div class="idea-category-filter" role="group" aria-label="按分类筛选收集记录">${['全部', ...categoryPaths(state)].map(cat => button(esc(cat), 'inbox-filter', cat, cat === inboxCategoryFilter ? 'pill' : 'text-button')).join('')}</div>${simpleBulkTools(entries,'inbox')}${entries.map(i => {
    const linked = entity(i.entityId);
    return `<section class="panel inbox-row">${bulkScope === 'inbox' ? `<label class="inline-check"><input type="checkbox" data-other-id="inbox:${i.id}" aria-label="选择收集记录 ${esc(i.title)}" ${otherSelected.has('inbox:' + i.id) ? 'checked' : ''}>选择</label>` : ''}<div><span class="idea-category-label">${esc(categoryOf(state,i))}</span><h3>${esc(i.title)}</h3><p>${esc(i.notes || '')}</p>${linked ? `<div class="inbox-link">${button(esc(associationLabel(i)), 'detail', linked.id)}</div>` : ''}</div><div class="tool-actions">${button('整理为事项', 'inbox-convert', i.id)}${button('编辑', 'capture-edit', i.id)}${button('删除', 'inbox-delete', i.id)}</div></section>`;
  }).join('') || empty('还没有待整理内容。')}`;
}
function notesPage() {
  const visible = notes.filter(n => !n.missing && (!noteQuery || (n.title + n.path + n.body).toLowerCase().includes(noteQuery.toLowerCase())));
  const n = notes.find(n => n.id === selectedNote), vault = n && state.vaults.find(v => v.id === n.vaultId);
  return `<div class="page-heading"><div><h2>Obsidian</h2><p>本地只读连接 · 原始 Markdown 文件由 Obsidian 编辑</p></div><div class="tool-actions">${button('导入每日任务', 'obsidian-import')}${button('反向同步设置','nav','obsidian-sync')}${button('＋ 连接 Vault', 'vault-connect', '', 'pill')}</div></div>${state.vaults.map(v => `<div class="vault-row"><strong>${esc(v.name)}</strong><span>${notes.filter(n => n.vaultId === v.id && !n.missing).length} 篇笔记</span>${button(busy ? '正在扫描…' : '授权并更新索引', 'vault-scan', v.id)}${button('断开并清除索引', 'vault-disconnect', v.id)}</div>`).join('')}<form id="note-search" class="filter-bar"><label>全文搜索<input name="query" value="${esc(noteQuery)}" placeholder="搜索标题、路径和正文"></label><button class="pill">搜索</button></form><div class="notes-layout"><section class="panel note-tree">${visible.map(note => button(esc(note.path), 'note', note.id, `note-row ${note.id === selectedNote ? 'selected' : ''}`)).join('') || empty('连接现有 Vault 后即可浏览笔记，目录结构会保留。')}</section><section class="panel note-preview">${n && !n.missing ? `<div class="panel-head"><h2>${esc(n.title)}</h2><a class="pill" href="${obsidianUri(vault?.name || '', n.path)}">在 Obsidian 中打开</a></div><small>${esc(n.path)}</small><div class="markdown">${markdown(n.body)}</div>` : empty(n?.missing ? '原文件不存在，请重新扫描并修复关联。' : '选择一篇笔记预览。')}</section></div><p class="section-copy">只索引 Markdown，跳过隐藏目录和超过 2 MB 的文件。支持基本 Markdown 与双向链接；插件语法、嵌入附件和公式渲染暂不提供。</p>`;
}

function obsidianSyncPage() {
  const saved=obsidianConfig.lastAt?new Date(obsidianConfig.lastAt).toLocaleString('zh-CN'):'尚未同步';
  const location=obsidianConfig.vaultName||'尚未选择 Vault';
  const count=state.entities.filter(e=>['project','month','week','day'].includes(e.kind)).length+
    state.boardTasks.length+state.entities.reduce((total,item)=>total+(item.steps||[]).length,0);
  return `<div class="page-heading"><div><h2>Obsidian 任务同步</h2><p>统一导出项目、月度、每周、每日、看板任务及多级任务环节</p></div></div>
  <section class="panel"><div class="panel-head"><h3>目标目录与同步规则</h3>
    <span class="status">${obsidianConfig.enabled?'自动同步已启用':'同步已停用'}</span></div>
    <form id="obsidian-sync-settings" class="obsidian-sync-form">
      <label class="inline-check"><input type="checkbox" name="enabled"
        ${obsidianConfig.enabled?'checked':''}>启用定期自动同步（默认开启）</label>
      <p class="section-copy">首次使用需要选择并授权 Vault，之后在浏览器打开且获得授权时定期更新文件。</p>
      <div class="tool-actions">${button('选择或更换 Vault','obsidian-sync-select','','pill')}
      <strong>${esc(location)}</strong></div>
      <label>Vault 内的同步子目录
        <input name="relativePath" value="${esc(obsidianConfig.relativePath)}" maxlength="160"
          placeholder="FocusOS/Tasks" required>
      </label>
      <label>自动同步周期（分钟，1–1440）
        <input name="intervalMinutes" type="number" value="${obsidianConfig.intervalMinutes}" min="1" max="1440" required>
      </label>
      <button type="submit" class="pill">保存同步设置</button>
    </form>
    <div class="tool-actions">${button(obsidianStatus.busy?'正在同步…':'立即同步所有任务','obsidian-sync-now','','pill')}
      <span>上次成功同步：${esc(saved)}</span></div>
    <p class="section-copy">当前共 ${count} 项任务及环节。项目任务和看板任务分别导出，月度、每周、每日任务汇总在 YYYY-MM.md；每日任务按照星期和日期分组，直接以勾选框显示完成情况。任务的关联、截止日期和提醒等信息保留在 Markdown 注释中。</p>
    ${obsidianStatus.error?`<div class="warning" role="alert"><p>${esc(obsidianStatus.error)}</p>
      ${obsidianStatus.conflicts.length?`<p>涉及文件：${obsidianStatus.conflicts.map(esc).join('、')}。原文件目前保持不变。</p>
        <p>可以先在 Obsidian 中检查修改内容；确认需要以 FocusOS 当前任务重新生成后，点击下方按钮。原文件会保存在同步目录的「FocusOS同步备份」文件夹中。</p>
        ${button('备份冲突文件并继续同步','obsidian-sync-backup','','pill')}`:''}</div>`:''}
    ${obsidianStatus.backups?`<p class="section-copy">上次同步已备份 ${obsidianStatus.backups} 个冲突文件，备份位置：${esc(obsidianConfig.relativePath)}/FocusOS同步备份</p>`:''}
  </section>
  <section class="panel"><h3>文件管理说明</h3>
    <p>所有文件只写入所选 Vault 的指定子目录。首次同步会建立专用 Markdown 文件；旧版自动生成的月、周、日文件及已无任务的月份文件会在完整性检查后清理。已有个人笔记及原始日记不会改变。</p>
    <p>检测到外部修改时会暂停同步。确认后可先备份冲突文件，再继续生成最新任务内容。备份保存在同步目录下的「FocusOS同步备份」文件夹中。</p>
    <p class="section-copy">自动同步需要网页保持运行。浏览器重新授权文件夹后，即可继续更新。此功能采用 FocusOS → Obsidian 的单向任务导出；原有的 Obsidian 每日任务导入功能继续保留。</p>
    <div class="tool-actions">${[...obsidianTaskDocuments(state).keys()].map(x=>`<code>${esc(x)}</code>`).join('')}</div>
  </section>`;
}
function reviewPage() {
  const r = reviewOverview(state, reviewKind, viewPeriod);
  const stored = r.review;
  const draft = stored || reviewDraft(r);
  const editLabel = stored ? '编辑复盘' : '编辑复盘初稿';
  const historical = (state.periodReviews || []).filter(x => x.kind === reviewKind).sort((a, b) => b.period.localeCompare(a.period)).slice(0, 6);
  const achieved=progressSummary(state,r.start,r.end);
  const heading = reviewKind === 'week' ? titlePeriod('week', r.start) : r.start.slice(0, 7);
  return '<div class="page-heading"><div><h2>统计与复盘</h2><p>根据所选周期的任务记录生成复盘。</p></div></div>' +
    '<div class="tool-actions">' + button('周度复盘', 'review-kind', 'week', reviewKind === 'week' ? 'pill' : 'text-button') + button('月度复盘', 'review-kind', 'month', reviewKind === 'month' ? 'pill' : 'text-button') + '</div>' +
    '<label class="date-control">查看周期<input id="review-period" type="' + (reviewKind === 'week' ? 'date' : 'month') + '" value="' + (reviewKind === 'week' ? r.start : r.start.slice(0, 7)) + '"></label>' +
    '<h3>' + esc(heading) + '</h3>' +
    '<div class="summary">' + [['完成事项',r.completed.length], ['本期顺延事项',r.rollovers.length], ['本期暂缓事项',r.paused.length], ['长期积压提醒',r.overdue.length],['本期有进展的任务',achieved.taskCount]].map(([label, value]) => '<div class="summary-card"><b>' + value + '</b><p>' + label + '</p></div>').join('') + '</div>' +
    '<section class="panel"><div class="panel-head"><h2>' + (stored ? '本期复盘记录' : '自动生成的复盘初稿') + '</h2>' + '<div class="tool-actions">' + button(editLabel, 'review-edit', '', 'pill') + button('用 AI 生成复盘', 'assistant-open-review') + '</div></div>' +
    `<h3>完成情况</h3><p class="long-text">${esc(draft.summary || '—')}</p>
    <h3>问题与改进</h3><p class="long-text">${esc(draft.challenges || '—')}</p>
    <h3>下一周期安排</h3><p class="long-text">${esc(draft.nextSteps || '—')}</p>` +
    (stored ? '<small>更新于 ' + esc(new Date(stored.updatedAt).toLocaleString('zh-CN')) + '</small>' : '') + '</section>' +
    '<div class="two-columns"><section class="panel"><h2>已完成事项</h2>' + (r.completed.map(e => button(esc(e.title) + ' · ' + esc(e.completedAt), 'detail', e.id, 'list-link')).join('') + r.boardCompleted.map(task => `<p class="section-copy">看板卡片 · ${esc(task.title)} · ${esc(task.completedAt)}</p>`).join('') || empty('本期暂无完成事项。')) + '</section>' +
    '<section class="panel"><h2>本期顺延及暂缓</h2>' + (r.rollovers.map(e => button('顺延：' + esc(e.title), 'detail', e.id, 'list-link')).join('') + r.paused.map(e => button('暂缓：' + esc(e.title), 'detail', e.id, 'list-link')).join('') || empty('本期没有顺延或暂缓事项。')) + '</section></div>' +
    '<section class="panel"><h2>本期任务进展</h2>' + (achieved.records.slice().sort((a,b)=>b.entry.date.localeCompare(a.entry.date)).map(x=>'<div class="timeline"><small>'+esc(x.entry.date)+' · '+esc(x.title)+'</small>'+(x.entry.percent==null?'':'<small> · '+x.entry.percent+'%</small>')+(x.entry.text?'<p>'+esc(x.entry.text)+'</p>':'')+(x.entry.nextSteps?'<p class="section-copy">下一步：'+esc(x.entry.nextSteps)+'</p>':'')+'</div>').join('')||empty('本期尚无任务进展记录。'))+'</section>' +
    '<section class="panel"><h2>长期积压提醒</h2><p class="section-copy">连续顺延达到三个周期的未完成每日任务。</p>' +
    (r.overdue.map(e => button(esc(e.title) + ' · 已顺延 ' + e.rollovers + ' 次', 'detail', e.id, 'list-link')).join('') || empty('没有需要提醒的长期积压任务。')) + '</section>' +
    '<section class="panel"><h2>项目进展</h2>' + (state.entities.filter(e => e.kind === 'project' && !e.archived).map(e => { const p = progress(state, e); return '<div class="review-project">' + button(esc(e.title), 'detail', e.id) + (manualTaskProgress(e)===null?'':('<progress max="100" value="'+manualTaskProgress(e)+'"></progress><b>'+manualTaskProgress(e)+'%</b>'))+'</div>'; }).join('') || empty('建立项目后，可以在这里查看整体进展。')) + '</section>' +
    (historical.length ? '<section class="panel"><h2>历史复盘</h2>' + historical.map(x => button(esc(titlePeriod(x.kind, x.period)), 'review-period', x.kind + '|' + x.period, 'list-link')).join('') + '</section>' : '');
}
function reviewForm(suggestion = null, kind = reviewKind, date = viewPeriod) {
  const overview = reviewOverview(state, kind, date);
  const draft = suggestion || overview.review || reviewDraft(overview);
  const textarea = (label, name) => `<label>${label}<textarea name="${name}" rows="5" maxlength="5000">${esc(draft[name])}</textarea></label>`;
  const note = suggestion ? `<p class="section-copy">${esc(titlePeriod(kind, overview.start))}${overview.review ? ' · 保存后将更新该周期已有的复盘。' : ' · 检查 AI 初稿后保存。'}</p>` : '';
  openForm('编辑' + (suggestion ? ' AI ' : '') + (kind === 'week' ? '周度' : '月度') + '复盘',
    note + textarea('完成情况', 'summary') + textarea('问题与改进', 'challenges') + textarea('下一周期安排', 'nextSteps'),
    suggestion ? 'assistant-review' : 'period-review', overview.kind + '|' + overview.start);
}
function searchPage() {
  const q=globalQuery.toLowerCase();
  const found=state.entities.filter(e=>(e.title+' '+e.notes).toLowerCase().includes(q));
  const ideas = state.inspirations.filter(idea => (idea.title + ' ' + idea.body + ' ' + ideaCategoryOf(idea)).toLowerCase().includes(q));
  const foundNotes=notes.filter(n=>!n.missing&&(n.title+' '+n.body).toLowerCase().includes(q));
  return `<div class="page-heading"><div><h2>全局搜索</h2><p>${esc(globalQuery)}</p></div></div><section class="panel"><h2>项目与规划 · ${found.length}</h2><div class="work-grid">${found.map(e => card(e)).join('')}</div></section><section class="panel"><h2>笔记 · ${foundNotes.length}</h2>${foundNotes.map(n=>button(esc(n.path),'note',n.id,'list-link')).join('')||empty('没有匹配笔记。')}</section><section class="panel"><h2>日程</h2>${eventRows(state.events.filter(e=>(e.title+' '+(e.notes||'')).toLowerCase().includes(q)))}</section><section class="panel"><h2>收集箱</h2>${state.inbox.filter(i=>(i.title+' '+i.notes).toLowerCase().includes(q)).map(i=>button(esc(i.title),'capture-edit',i.id,'list-link')).join('')||empty('没有匹配内容。')}</section>${ideas.length ? `<section class="panel"><h2>灵感 · ${ideas.length}</h2>${inspirationCards(ideas)}</section>` : ''}`;
}

function reminderInput(time='') {
  return `<div class="reminder-date-row"><input type="datetime-local" name="reminders" value="${esc(time)}" aria-label="提醒日期与时间" required>
    <button type="button" data-action="reminder-remove" aria-label="移除此提醒">移除</button></div>`;
}
function reminderEditor(times=[]) {
  const rows=[...new Set(times.filter(Boolean))].sort();
  return `<fieldset class="reminder-editor"><legend>提醒设置（默认不添加）</legend>
    <p class="section-copy">可添加多个独立日期和时间，最多 20 次。</p>
    <div id="task-reminder-list">${rows.map(reminderInput).join('')}</div>
    <div class="tool-actions">${button('＋ 添加提醒','reminder-add','','pill')}</div></fieldset>`;
}
function deadlineRemindersForm(kind,id,stepId='') {
  const task=kind==='entity'?entity(id):kind==='board'?state.boardTasks.find(x=>x.id===id):
    entity(id)?.steps?.find(x=>x.id===stepId);
  if(!task)throw Error('没有找到对应任务。');
  const times=[...new Set([...(task.reminders||[]),...(task.remindAt?[task.remindAt]:[])])].sort();
  openForm('截止日期与提醒：'+task.title,
    `<p class="section-copy">截止日期与提醒独立设置。提醒默认关闭，可添加多个不同日期和时间；清空所有提醒即可关闭。</p>
      ${field('截止日期（可选）','deadline',task.deadline||'','date')}
      <div class="panel-head"><h3>提醒时间（最多 20 次）</h3></div>
      <div id="task-reminder-list">${times.map(reminderInput).join('')}</div>
      <div class="tool-actions"><button type="button" class="pill" data-action="reminder-add">＋ 添加提醒日期</button></div>`,
    'deadline-reminders',[kind,id,stepId].filter(Boolean).join('|'),'保存截止日期与提醒');
}
function experimentStatus(status) {
  return {planned:'计划中',running:'进行中',completed:'已完成',paused:'已暂缓'}[status]||'计划中';
}

function experimentTemplatePicker(projectId='') {
  const all=[...defaultExperimentTemplates,...customExperimentTemplates(state)];
  openForm('选择科研实验模板',
    `<p class="section-copy">选择一种记录结构。自定义模板可设置字段名称及默认内容。</p>
    <div class="research-template-picker">
      <button type="button" data-action="experiment-template-use" data-id="blank|${esc(projectId)}">空白实验记录</button>
      ${all.map(t=>`<button type="button" data-action="experiment-template-use"
        data-id="${esc(t.id+'|'+projectId)}"><strong>${esc(t.name)}</strong>
        <small>${esc(t.description)}</small></button>`).join('')}
    </div>`,'template-picker');
}
function experimentTemplateForm(id='') {
  const t=customExperimentTemplates(state).find(x=>x.id===id);
  openForm(t?'编辑自定义模板':'创建自定义模板',
    `${field('模板名称','name',t?.name||'','text',true)}
      <label>用途说明<textarea name="description" rows="2" maxlength="300">${esc(t?.description||'')}</textarea></label>
      ${['objective','dataset','codeRef','parameters','results','conclusion'].map(key=>
        `<label>${esc({objective:'实验目的',dataset:'数据集',codeRef:'代码版本',parameters:'实验参数',results:'实验结果',conclusion:'结论'}[key])}默认内容
        <textarea name="default-${key}" rows="2" maxlength="4000">${esc(t?.defaults[key]||'')}</textarea></label>`).join('')}
      <label>其他自定义字段（每行一个字段名，最多 12 个）
        <textarea name="customFields" rows="4">${esc((t?.customFields||[]).join('\n'))}</textarea></label>
      <p class="section-copy">自定义模板保存在 FocusOS 数据中，包含在 JSON 备份和可选多设备同步中。</p>`,
    'experiment-template',id,'保存模板');
}
function experimentTemplatesPage() {
  const customs=customExperimentTemplates(state);
  return `<div class="page-heading"><div><h2>科研实验模板</h2><p>内置模板与自定义模板集中管理</p></div>
    <div class="tool-actions">${button('返回实验记录','nav','experiments')}
      ${button('＋ 自定义模板','experiment-template-new','','pill')}</div></div>
    <section class="panel"><h3>内置模板</h3>
      <div class="research-grid">${defaultExperimentTemplates.map(t=>`<article class="research-record">
        <h3>${esc(t.name)}</h3><p>${esc(t.description)}</p>
        <small>包含 ${t.customFields.length} 个补充字段</small>
        ${button('使用模板','experiment-template-use',t.id+'|')}</article>`).join('')}</div>
    </section>
    <section class="panel"><h3>自定义模板</h3>
      <div class="research-grid">${customs.map(t=>`<article class="research-record">
        <div class="panel-head"><h3>${esc(t.name)}</h3>
          <div class="tool-actions">${button('编辑','experiment-template-edit',t.id)}
            ${button('删除','experiment-template-delete',t.id,'text-button danger-button')}</div></div>
        <p>${esc(t.description)}</p><small>${t.customFields.length} 个补充字段</small>
        ${button('使用模板','experiment-template-use',t.id+'|')}</article>`).join('')||empty('尚未添加自定义模板。')}</div>
    </section>`;
}
function experimentForm(id='',projectId='',templateId='standard') {
  const existing=(state.experiments||[]).find(item=>item.id===id);
  const selectedTemplate=existing?templateById(state,existing.templateId):templateById(state,templateId);
  const prepared=existing||experimentFromTemplate(selectedTemplate);
  const projects=state.entities.filter(item=>item.kind==='project');
  const selected=existing?.projectId||projectId||'';
  const tasks=state.entities.filter(item=>item.kind!=='project');
  openForm(existing?'编辑科研实验':'新建科研实验',
    `${selectedTemplate?`<p class="section-copy">已选择：${esc(selectedTemplate.name)}</p>`:''}
    <input type="hidden" name="templateId" value="${esc(prepared.templateId||'')}">
    ${field('实验名称','title',prepared.title||'','text',true)}
    <label>关联科研项目<select name="projectId">
      ${option('','暂不关联项目',selected)}
      ${projects.map(project=>option(project.id,project.title,selected)).join('')}
    </select></label>
    <label>关联任务<select name="taskId">
      ${option('','暂不关联任务',prepared.taskId||'')}
      ${tasks.map(task=>option(task.id,task.title+' · '+(projectOf(state,task)?.title||'无项目'),prepared.taskId||'')).join('')}
    </select></label>
    <label>实验状态<select name="status">${[['planned','计划中'],['running','进行中'],['completed','已完成'],['paused','已暂缓']].map(([value,label])=>option(value,label,prepared.status||'planned')).join('')}</select></label>
    <div class="form-row">${field('计划日期','plannedAt',prepared.plannedAt||'','date')}
    ${field('完成日期','completedAt',prepared.completedAt||'','date')}</div>
    <label>实验目的<textarea name="objective" rows="3" maxlength="10000">${esc(prepared.objective||'')}</textarea></label>
    ${field('数据集','dataset',prepared.dataset||'')}
    ${field('代码版本或仓库地址','codeRef',prepared.codeRef||'')}
    <label>实验参数与环境<textarea name="parameters" rows="3" maxlength="10000">${esc(prepared.parameters||'')}</textarea></label>
    <label>实验结果与指标<textarea name="results" rows="4" maxlength="10000">${esc(prepared.results||'')}</textarea></label>
    <label>分析结论<textarea name="conclusion" rows="4" maxlength="10000">${esc(prepared.conclusion||'')}</textarea></label>
    ${(prepared.extraFields||[]).map(custom=>
      `<label>${esc(custom.label)}<textarea name="extra-${esc(custom.id)}" rows="2" maxlength="10000">${esc(custom.value||'')}</textarea></label>`).join('')}`,
    'experiment',id,'保存实验记录');
}
function experimentCard(item) {
  const project=entity(item.projectId),task=entity(item.taskId);
  return `<article class="research-record">
    <div class="panel-head"><div><h3>${esc(item.title)}</h3>
      <small>${esc(experimentStatus(item.status))} · ${esc(item.plannedAt||'未安排日期')}</small></div>
      <div class="tool-actions">${button('编辑','experiment-edit',item.id)}
        ${button('删除','experiment-delete',item.id,'text-button danger-button')}</div></div>
    <p class="section-copy">${project?'项目：'+esc(project.title):'尚未关联项目'}${task?' · 任务：'+esc(task.title):''}
      ${item.completedAt?' · 完成于 '+esc(item.completedAt):''}</p>
    ${item.objective?`<p><strong>实验目的：</strong>${esc(item.objective)}</p>`:''}
    ${item.dataset?`<p><strong>数据集：</strong>${esc(item.dataset)}</p>`:''}
    ${item.codeRef?`<p><strong>代码版本：</strong>${esc(item.codeRef)}</p>`:''}
    ${item.parameters?`<details><summary>实验参数</summary><p class="long-text">${esc(item.parameters)}</p></details>`:''}
    ${item.results?`<details open><summary>结果与指标</summary><p class="long-text">${esc(item.results)}</p></details>`:''}
    ${item.conclusion?`<details><summary>分析结论</summary><p class="long-text">${esc(item.conclusion)}</p></details>`:''}
    ${(item.extraFields||[]).filter(row=>row.value).map(row=>`<details><summary>${esc(row.label)}</summary><p class="long-text">${esc(row.value)}</p></details>`).join('')}
  </article>`;
}
function experimentsPage() {
  const all=[...(state.experiments||[])].sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt));
  return `<div class="page-heading"><div><h2>科研实验记录</h2><p>管理实验目的、参数、版本、结果及项目关联</p></div>
    <div class="tool-actions">${button('管理实验模板','nav','experiment-templates')}${button('＋ 新建实验','experiment-new','','pill')}</div></div>
    <section class="panel"><div class="research-grid">${all.map(experimentCard).join('')||empty('尚未记录实验。')}</div></section>`;
}
function projectTimelinePanel(project) {
  const data=projectTimeline(state,project.id);
  return `<section class="panel project-timeline" aria-label="项目时间线与进度">
    <div class="panel-head"><div><h2>项目时间线与进度</h2><p class="section-copy">按截止日期、里程碑和实验日期展示项目进展</p></div>
    ${enteredProgress(project)}</div>
    <div class="timeline-summary">
      <span>关联任务 ${data.tasks} 项</span>
      <span>即将到期 ${data.upcoming} 项</span>
      <span>逾期 ${data.overdue} 项</span>
      <span>完成 ${data.completed} 项</span>
    </div>
    <div class="project-timeline-list">
    ${data.events.map(item=>`<div class="project-timeline-row ${item.completed?'finished':item.overdue?'overdue':''}">
      <time datetime="${esc(item.date)}">${esc(item.date)}</time>
      <div><strong>${esc(item.title)}</strong>
      <small>${esc({project:'项目',task:'任务',step:'任务环节',milestone:'里程碑',experiment:'科研实验'}[item.kind])}
        ${item.completed?' · 已完成':item.overdue?' · 已逾期':''}</small></div>
      ${['task','project'].includes(item.kind)?button('查看','detail',item.id):item.kind==='experiment'?button('查看','experiment-edit',item.id):''}
    </div>`).join('')||empty('可为项目、任务或里程碑设置日期，随后在这里查看时间线。')}
    </div>
  </section>`;
}

function reimbursementTitle(row) {
  return reimbursementStatuses.find(([id])=>id===row.status)?.[1]||'待报销';
}
function reimbursementAmount(row) {
  return row.amount===null?'金额未填写':new Intl.NumberFormat('zh-CN',{
    minimumFractionDigits:row.currency==='JPY'?0:2,
    maximumFractionDigits:2
  }).format(row.amount)+' '+row.currency;
}
function reimbursementTaskChoices() {
  const entities=state.entities.filter(e=>e.kind!=='project').map(e=>({
    id:'entity:'+e.id,title:labels[e.kind]+' · '+e.title,
    projectId:projectOf(state,e)?.id||''
  }));
  const boards=(state.boardTasks||[]).map(b=>({
    id:'board:'+b.id,title:'看板任务 · '+b.title,
    projectId:reimbursementProjectId(state,{boardTaskId:b.id,projectId:''})
  }));
  return [...entities,...boards];
}
function reimbursementTaskLink(row) {
  return row.entityId?'entity:'+row.entityId:row.boardTaskId?'board:'+row.boardTaskId:'';
}
function reimbursementForm(id='',relation='') {
  const old=(state.reimbursements||[]).find(e=>e.id===id);
  const [kind='',ownerId='']=relation.split('|');
  const related=kind==='project'?{projectId:ownerId}:kind==='board'?{boardTaskId:ownerId}:
    kind==='entity'?{entityId:ownerId}:{};
  const projectId=old?.projectId||related.projectId||reimbursementProjectId(state,related);
  const row=old||{title:'',amount:null,currency:'CNY',expenseDate:dateKey(),
    status:'pending',projectId,projectStepId:'',notes:'',folderPath:'',folderName:'',
    deadline:'',reminders:[],materialsPrepared:false,...related};
  reimbursementFolderDraft=null;
  openForm(old?'编辑报销记录':'新建报销记录',`
    ${field('报销事项名称','title',row.title,'text',true)}
    <div class="form-row">
      <label>报销金额（可选）<input type="number" name="amount" min="0" max="1000000000000" step="0.01"
        value="${row.amount??''}" placeholder="可暂不填写"></label>
      <label>币种<select name="currency">
        ${reimbursementCurrencies.map(c=>option(c,c,row.currency)).join('')}
      </select></label>
    </div>
    <div class="form-row">
      ${field('费用发生日期（可选）','expenseDate',row.expenseDate||'','date')}
      <label>报销状态<select name="status">
        ${reimbursementStatuses.map(([status,label])=>option(status,label,row.status)).join('')}
      </select></label>
    </div>
    <label>关联项目（可选）<select name="projectId" id="reimbursement-project">
      ${option('','不关联项目',projectId)}
      ${state.entities.filter(e=>e.kind==='project'&&(!e.archived||e.id===projectId))
        .map(e=>option(e.id,e.title,projectId)).join('')}
    </select></label>
    <label>关联任务（可选）<select name="taskLink" id="reimbursement-task"
      data-initial-value="${esc(reimbursementTaskLink(row))}"></select>
      <small>支持月度、每周、每日任务和看板任务，每条报销记录可直接关联一项任务。</small>
    </label>
    <label>所属项目子分类（可选）<select name="projectStepId" id="reimbursement-step"
      data-initial-value="${esc(row.projectStepId||'')}"></select></label>
    <fieldset class="reminder-editor"><legend>本地报销材料</legend>
      <div class="tool-actions">
        ${button('选择本地文件夹','reimbursement-folder-pick','','pill')}
        <span id="reimbursement-folder-label" role="status">${esc(row.folderName||'尚未关联文件夹')}</span>
      </div>
      <input type="hidden" name="folderName" value="${esc(row.folderName||'')}">
      <label>完整文件夹路径（可选，便于复制）
        <input name="folderPath" maxlength="2048" value="${esc(row.folderPath||'')}"
          placeholder="例如 D:\\科研\\报销材料\\发票"></label>
      <p class="section-copy">本地材料保留在原始文件夹；浏览器访问需要授权。选择文件夹后会保存目录关联。</p>
    </fieldset>
    <label class="inline-check"><input type="checkbox" name="materialsPrepared"
      ${row.materialsPrepared?'checked':''}> 报销材料已准备齐全</label>
    ${field('报销截止日期（可选）','deadline',row.deadline||'','date')}
    ${reminderEditor(row.reminders||[])}
    <label>备注<textarea name="notes" maxlength="5000" rows="4">${esc(row.notes||'')}</textarea></label>
  `,'reimbursement',id,'保存报销记录');
  refreshReimbursementChoices();
}
function refreshReimbursementChoices(changed='') {
  if(mode!=='reimbursement')return;
  const projectId=form.elements.projectId?.value||'';
  const task=form.querySelector('#reimbursement-task'),step=form.querySelector('#reimbursement-step');
  const taskValue=(changed==='project'?'':task.value||task.dataset.initialValue||'');
  task.dataset.initialValue='';
  const eligible=reimbursementTaskChoices().filter(item=>!projectId||item.projectId===projectId);
  task.replaceChildren(new Option('不关联任务',''));
  for(const item of eligible)
    task.add(new Option(item.title,item.id));
  task.value=eligible.some(item=>item.id===taskValue)?taskValue:'';
  const selectedStep=changed==='project'?'':step.value||step.dataset.initialValue||'';
  step.dataset.initialValue='';
  const project=state.entities.find(e=>e.id===projectId&&e.kind==='project');
  const steps=project?taskStepRows(project):[];
  step.replaceChildren(new Option(!project?'请先选择项目':steps.length?'不关联项目子分类':'该项目暂无子分类',''));
  for(const item of steps)step.add(new Option(taskStepPath(state,project.id,item.id).join(' / '),item.id));
  step.value=steps.some(item=>item.id===selectedStep)?selectedStep:'';
  step.disabled=!steps.length;
}
function reimbursementCompact(row) {
  const projectId=reimbursementProjectId(state,row);
  const project=state.entities.find(e=>e.id===projectId);
  const task=state.entities.find(e=>e.id===row.entityId)||state.boardTasks.find(e=>e.id===row.boardTaskId);
  return `<article class="reimbursement-row">
    <div class="reimbursement-main">
      ${reimbursementBulkMode?`<input type="checkbox" data-reimbursement-select="${esc(row.id)}"
        aria-label="选择报销记录 ${esc(row.title)}" ${reimbursementSelected.has(row.id)?'checked':''}>`:
        `<input class="reimbursement-advance-check" type="checkbox"
          data-reimbursement-advance="${esc(row.id)}"
          aria-label="${row.status==='pending'?'标记'+esc(row.title)+'为已提交':
            row.status==='submitted'?'标记'+esc(row.title)+'为已报销':
              esc(row.title)+'已报销'}"
          title="${row.status==='pending'?'标记为已提交':row.status==='submitted'?'标记为已报销':'已报销'}"
          ${row.status==='reimbursed'?'checked disabled':''}>`}
      <div class="reimbursement-text">
        ${button(esc(row.title),'reimbursement-open',row.id,'wb-row-title')}
        <small>${esc([project?.title,task?.title,row.folderName].filter(Boolean).join(' · ')||
          '未关联项目或任务')}${row.deadline?' · 截止 '+esc(row.deadline):''}</small>
      </div>
    </div>
    <div class="reimbursement-meta"><strong>${esc(reimbursementAmount(row))}</strong>
      <span class="badge">${esc(reimbursementTitle(row))}</span></div>
  </article>`;
}
function softwareRecord(id=selectedSoftware) {
  return (state.softwareProjects||[]).find(x=>x.id===id);
}
function softwarePeriod() {
  const to=softwareRange==='custom'&&validDate(softwareTo)?softwareTo:dateKey();
  if(softwareRange==='custom')return {from:validDate(softwareFrom)?softwareFrom:to,to};
  const d=new Date(to+'T12:00:00');
  d.setDate(d.getDate()-(softwareRange==='30'?29:6));
  const from=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+
    String(d.getDate()).padStart(2,'0');
  return {from,to};
}
function softwareHistoryKey(record,from,to){
  return [record.id,record.repository,record.branch,from,to].join('|');
}
function softwarePage(){
  const record=softwareRecord();
  const {from,to}=softwarePeriod();
  return record?softwareDetailHtml(state,record,{
    section:softwareSection,timeline:softwareTimelineOpen,
    range:softwareRange,from,to,summaryMode:softwareHistoryMode==='summary',
    cache:softwareHistoryCache
  }):softwareOverviewHtml(state,softwareHistoryCache);
}
async function loadSoftwareHistory(id,refresh=false){
  const record=softwareRecord(id);
  if(!record?.repository)return;
  const {from,to}=softwarePeriod(),key=softwareHistoryKey(record,from,to);
  const existing=softwareHistoryCache.get(key);
  if(softwareHistoryLoading.has(key)||
    (!refresh&&existing&&Date.now()-existing.at<120000))return;
  softwareHistoryLoading.add(key);
  softwareHistoryCache.set(key,{at:Date.now(),pending:true,data:null,error:''});
  if(page==='software'&&!dialog.open)render();
  try{
    const params=new URLSearchParams({repo:record.repository,branch:record.branch,from,to});
    const response=await fetch('/api/software-github?'+params,{
      credentials:'same-origin',signal:AbortSignal.timeout(20000)});
    const body=await response.json().catch(()=>null);
    if(!response.ok||!body)throw Error(body?.error||'无法读取 GitHub 开发记录。');
    softwareHistoryCache.set(key,{at:Date.now(),pending:false,data:body,error:''});
  }catch(error){
    softwareHistoryCache.set(key,{at:Date.now(),pending:false,data:null,
      error:error.name==='TimeoutError'?'读取 GitHub 超时，请重试。':error.message});
  }finally{
    softwareHistoryLoading.delete(key);
    if(page==='software'&&!dialog.open)render();
  }
}
function loadSoftwareOverviewHistories(){
  for(const record of (state.softwareProjects||[]).filter(r=>r.repository).slice(0,4))
    void loadSoftwareHistory(record.id);
}
function softwareProjectForm(id=''){
  const record=softwareRecord(id);
  openForm(record?'编辑软件':'添加软件',softwareProjectFormHtml(state,record),'software-project',id,'保存软件');
}
function softwareFeatureForm(id=''){
  const record=softwareRecord();
  if(!record)throw Error('请先选择软件。');
  const feature=record.features.find(x=>x.id===id);
  openForm(feature?'编辑开发需求':'新增开发需求',
    softwareFeatureFormHtml(state,feature),'software-feature',id,'保存开发需求');
}
function softwareSummaryForm(){
  const record=softwareRecord();
  const {from,to}=softwarePeriod();
  const data=softwareHistoryCache.get(softwareHistoryKey(record,from,to))?.data;
  if(!data)throw Error('请先读取 GitHub 开发记录。');
  const saved=record.summaries.find(x=>x.from===from&&x.to===to);
  openForm('编辑开发总结',`<input type="hidden" name="from" value="${esc(from)}"><input type="hidden" name="to" value="${esc(to)}"><label>开发总结<textarea name="text" rows="12" maxlength="20000">${esc(saved?.text||githubHistorySummary(data))}</textarea></label>`,'software-summary','','保存总结');
}
function reimbursementsPage() {
  const stats=reimbursementSummary(state);
  const records=(state.reimbursements||[]).filter(row=>
    (reimbursementStatusFilter==='all'||row.status===reimbursementStatusFilter)&&
    (!reimbursementProjectFilter||reimbursementProjectId(state,row)===reimbursementProjectFilter)&&
    (!reimbursementDateStart||row.expenseDate>=reimbursementDateStart)&&
    (!reimbursementDateEnd||row.expenseDate&&row.expenseDate<=reimbursementDateEnd)&&
    (!reimbursementSearch||(row.title+' '+row.notes).toLowerCase().includes(reimbursementSearch.toLowerCase())))
    .sort((a,b)=>(b.expenseDate||b.createdAt||'').localeCompare(a.expenseDate||a.createdAt||''));
  return `<div class="page-heading"><div><h2>报销记录</h2>
    <p>集中管理待报销事项、关联任务和本地材料。</p></div>
    ${button('＋ 新建报销','reimbursement-new','','pill')}</div>
    <div class="reimbursement-stats">${reimbursementStatuses.map(([id,label])=>
      `<button type="button" data-action="reimbursement-filter" data-id="${id}"
        aria-pressed="${reimbursementStatusFilter===id}"><strong>${stats[id]}</strong><small>${label}</small></button>`).join('')}
    </div>
    <section class="panel">
      <div class="reimbursement-controls">
        <div class="daily-view-switch">
          ${[['all','全部'],...reimbursementStatuses].map(([value,label])=>
            `<button type="button" data-action="reimbursement-filter" data-id="${value}"
              aria-pressed="${reimbursementStatusFilter===value}">${label}</button>`).join('')}
        </div>
        <label>关联项目<select id="reimbursement-filter-project">
          ${option('','全部项目',reimbursementProjectFilter)}
          ${state.entities.filter(e=>e.kind==='project').map(e=>option(e.id,e.title,reimbursementProjectFilter)).join('')}
        </select></label>
        <label>起始日期<input id="reimbursement-filter-start" type="date"
          value="${esc(reimbursementDateStart)}"></label>
        <label>结束日期<input id="reimbursement-filter-end" type="date"
          value="${esc(reimbursementDateEnd)}"></label>
        <label>搜索事项<input id="reimbursement-filter-search" value="${esc(reimbursementSearch)}"
          placeholder="名称或备注"></label>
        ${button(reimbursementBulkMode?'退出批量操作':'批量操作','reimbursement-bulk-toggle')}
      </div>
      ${reimbursementBulkMode?`<div class="reimbursement-bulk-actions">
        <label class="inline-check"><input type="checkbox" data-reimbursement-select-all
          ${records.length&&records.every(row=>reimbursementSelected.has(row.id))?'checked':''}>
          全选当前结果</label><span>已选 ${records.filter(row=>reimbursementSelected.has(row.id)).length} 项</span>
        ${reimbursementStatuses.map(([id,label])=>button('标记'+label,'reimbursement-bulk-status',id)).join('')}
        ${button('批量删除','reimbursement-bulk-delete','','text-button danger-button')}
      </div>`:''}
      ${records.length?records.map(reimbursementCompact).join(''):empty('没有符合条件的报销事项。')}
    </section>`;
}
function reimbursementRelations(e) {
  const rows=e.kind==='project'?relatedReimbursements(state,{projectId:e.id}):
    relatedReimbursements(state,{entityId:e.id});
  return `<section class="panel"><div class="panel-head"><h2>关联报销 · ${rows.length}</h2>
    ${button('＋ 新建报销','reimbursement-new',(e.kind==='project'?'project':'entity')+'|'+e.id,'pill')}
    </div>${rows.length?rows.map(row=>`<div class="reimbursement-related">
      ${button(esc(row.title),'reimbursement-open',row.id)}
      <small>${esc(reimbursementAmount(row))} · ${esc(reimbursementTitle(row))}</small></div>`).join(''):
      empty('尚未关联报销记录。')}</section>`;
}
function reimbursementDetail() {
  const row=(state.reimbursements||[]).find(e=>e.id===selectedReimbursement);
  if(!row){selectedReimbursement='';return reimbursementsPage();}
  const project=state.entities.find(e=>e.id===reimbursementProjectId(state,row));
  const task=state.entities.find(e=>e.id===row.entityId);
  const board=state.boardTasks.find(e=>e.id===row.boardTaskId);
  const folder=handles.get('reimbursement-'+row.id);
  const files=reimbursementFolderFiles.get(row.id)||[];
  const history=[...(row.history||[])].sort((a,b)=>b.at.localeCompare(a.at));
  return `<div class="page-heading"><div><p>报销记录详情</p><h2>${esc(row.title)}</h2></div>
    <div class="tool-actions">
      ${button('返回报销记录','reimbursement-back')}
      ${button('编辑','reimbursement-edit',row.id,'pill')}
      ${button('删除','reimbursement-delete',row.id,'text-button danger-button')}
    </div></div>
    <div class="two-columns">
      <section class="panel"><div class="reimbursement-detail-head">
        <strong>${esc(reimbursementAmount(row))}</strong><span class="badge">${esc(reimbursementTitle(row))}</span></div>
        ${row.expenseDate?`<p>费用发生日期：${esc(row.expenseDate)}</p>`:''}
        ${row.submittedAt?`<p>提交日期：${esc(row.submittedAt)}</p>`:''}
        ${row.reimbursedAt?`<p>报销完成日期：${esc(row.reimbursedAt)}</p>`:''}
        ${row.deadline?`<p>报销截止日期：${esc(row.deadline)}</p>`:''}
        <p>材料状态：${row.materialsPrepared?'已准备齐全':'待准备'}</p>
        ${row.notes?`<p class="long-text">${esc(row.notes)}</p>`:''}
        <div class="tool-actions">
          ${button(row.materialsPrepared?'标记材料待准备':'标记材料已齐全','reimbursement-ready',row.id)}
          ${reimbursementStatuses.filter(([id])=>id!==row.status)
            .map(([id,label])=>button('标记'+label,'reimbursement-status',row.id+'|'+id)).join('')}
        </div>
      </section>
      <section class="panel"><h2>关联信息</h2>
        ${project?`<p>项目：${button(esc(project.title),'detail',project.id)}</p>`:''}
        ${row.projectStepId&&project?`<p>项目子分类：${esc(projectStepPath(state,project.id,row.projectStepId))}</p>`:''}
        ${task?`<p>任务：${button(esc(task.title),'detail',task.id)}</p>`:''}
        ${board?`<p>看板任务：${button(esc(board.title),'board-edit',board.id)}</p>`:''}
        ${!project&&!task&&!board?'<p class="section-copy">尚未关联项目或任务。</p>':''}
        <p>已设置 ${row.reminders.length} 次提醒。</p>
      </section>
    </div>
    <section class="panel reimbursement-folder-panel"><div class="panel-head">
      <h2>本地报销材料</h2>${button('选择文件夹','reimbursement-folder',row.id,'pill')}</div>
      <p>${esc(row.folderName||'尚未关联文件夹')}${!folder&&row.folderName?' · 当前设备需要重新选择文件夹':''}</p>
      ${row.folderPath?`<p><code>${esc(row.folderPath)}</code>
        ${button('复制路径','reimbursement-copy-path',row.id)}</p>`:''}
      <div class="tool-actions">
        ${folder?button('查看文件夹内容','reimbursement-folder-files',row.id):''}
        ${row.folderName||row.folderPath?button('解除文件夹关联','reimbursement-unlink-folder',row.id):''}
      </div>
      ${files.length?`<ul class="reimbursement-files">
        ${files.map(item=>`<li>
          ${item.kind==='file'?button('📄 '+esc(item.name),'reimbursement-file-open',
            row.id+'|'+encodeURIComponent(item.name)):esc('📁 '+item.name)}</li>`).join('')}
        </ul>`:''}
      <p class="section-copy">仅查看本地文件，不会上传或修改原始材料。</p>
    </section>
    <section class="panel"><h2>报销状态历史</h2>
      ${history.map(entry=>`<div class="timeline"><small>${esc(entry.date)}</small>
        <p>${esc(reimbursementStatuses.find(([id])=>id===entry.status)?.[1]||entry.status)}</p></div>`).join('')||
        empty('尚无状态变更记录。')}</section>`;
}
async function reimbursementPickFolder(recordId='') {
  if(!window.showDirectoryPicker)throw Error('当前浏览器不支持文件夹访问，请使用 Edge 或 Chrome。');
  const handle=await window.showDirectoryPicker({mode:'read'});
  if(recordId) {
    const record=(state.reimbursements||[]).find(row=>row.id===recordId);
    if(!record)throw Error('报销记录不存在。');
    await put('handles',{id:'reimbursement-'+recordId,handle});
    handles.set('reimbursement-'+recordId,handle);
    if(!save(saveReimbursement(state,{id:recordId,folderName:handle.name,
       folderPath:record.folderName===handle.name?record.folderPath:''})))throw Error(storageError);
    reimbursementFolderFiles.delete(recordId);
    render();
    toast('本地材料文件夹已关联');
    return;
  }
  reimbursementFolderDraft=handle;
  form.elements.folderName.value=handle.name;
  form.querySelector('#reimbursement-folder-label').textContent=handle.name+'（已选择）';
}
async function reimbursementReadFolder(id) {
  const handle=handles.get('reimbursement-'+id);
  if(!handle)throw Error('请重新选择本地文件夹。');
  let access=typeof handle.queryPermission==='function'?
    await handle.queryPermission({mode:'read'}):'granted';
  if(access!=='granted'&&typeof handle.requestPermission==='function')
    access=await handle.requestPermission({mode:'read'});
  if(access!=='granted')throw Error('需要授权读取本地报销材料。');
  const files=[];
  for await(const item of handle.values()) {
    if(files.length>=100)break;
    if(item.name.startsWith('.'))continue;
    files.push({name:item.name,kind:item.kind});
  }
  files.sort((a,b)=>a.kind.localeCompare(b.kind)||a.name.localeCompare(b.name,'zh-CN'));
  reimbursementFolderFiles.set(id,files);
  if(selectedReimbursement===id)render();
}
async function reimbursementOpenFile(encoded) {
  const [id,name]=encoded.split('|');
  const handle=handles.get('reimbursement-'+id);
  if(!handle)throw Error('请重新选择材料文件夹。');
  const fileName=decodeURIComponent(name||'');
  if(!fileName||fileName.includes('/')||fileName.includes('\\')||fileName==='..')
    throw Error('文件名称无效。');
  const file=await(await handle.getFileHandle(fileName)).getFile();
  const url=URL.createObjectURL(file);
  const target=window.open(url,'_blank','noopener');
  if(!target) {
    const link=document.createElement('a');link.href=url;link.download=file.name;link.click();
  }
  setTimeout(()=>URL.revokeObjectURL(url),60000);
}

function projectExperimentsPanel(project) {
  const list=(state.experiments||[]).filter(item=>item.projectId===project.id);
  return `<section class="panel"><div class="panel-head"><h2>科研实验 · ${list.length}</h2>
    ${button('＋ 记录实验','experiment-new',project.id,'pill')}</div>
    <div class="research-grid">${list.map(experimentCard).join('')||empty('本项目暂无实验记录。')}</div></section>`;
}
function operationHistoryPage() {
  const entries=journal.entries();
  return `<div class="page-heading"><div><h2>操作历史</h2><p>查看最近的修改，按顺序撤销或恢复</p></div>
    <div class="tool-actions">${journal.canUndo?button('撤销上一步','history-undo','','pill'):''}
    ${journal.canRedo?button('重做','history-redo','','pill'):''}</div></div>
    <section class="panel"><p class="section-copy">保留最近 12 次可撤销修改。撤销操作会还原工作台数据；已经写入的外部项目文件不会被修改。数据被其他页面更改后，请先检查当前记录。</p>
    ${entries.map(item=>`<div class="history-row"><div><strong>${esc(item.label)}</strong>
      <small>${esc(new Date(item.at).toLocaleString('zh-CN'))} · ${item.applied?'已执行':'已撤销'}</small></div></div>`).join('')||empty('尚无可查看的操作记录。')}</section>`;
}

function syncSettings() {
  const { sync, address } = services;
  const conflict = sync.conflict;
  return `<section class="panel"><div class="panel-head"><h2>多设备同步</h2>${button(address ? '更换连接' : '连接同步服务器', 'workspace-connect', '', 'pill')}</div>
    <p class="section-copy">${address ? esc(address) : '在其他设备连接同一台 FocusOS 服务器，即可共享任务、项目、灵感和复盘。'}</p>
    ${address ? `<div class="tool-actions">${sync.busy ? '<span role="status">正在同步…</span>' : button('立即同步', 'workspace-sync') + button('断开连接', 'workspace-disconnect')}</div>
    ${sync.at ? `<p class="section-copy">同步版本时间 ${esc(new Date(sync.at).toLocaleString('zh-CN'))}</p>` : ''}
    ${sync.error ? `<p class="warning" role="alert">${esc(sync.error)}</p>` : ''}
    ${conflict ? `<div class="warning"><p>${conflict.entire ? '请选择要保留的版本。' : '以下事项在两台设备上均有更新，请选择采用哪一端的更改。'}</p>
      ${conflict.rows.length ? `<ul>${conflict.rows.slice(0, 8).map(row => `<li>${esc(row.title)}</li>`).join('')}</ul>` : ''}
      <div class="tool-actions">${button('采用本机更改', 'workspace-choice', 'local')}${button('采用服务器更改', 'workspace-choice', 'remote')}</div></div>` : ''}
    ${sync.versions.length ? `<details><summary>历史版本（${sync.versions.length}）</summary>${sync.versions.map((row, index) => `<div class="history-row"><span>${esc(new Date(row.at).toLocaleString('zh-CN'))} · 版本 ${row.revision}</span>${index > 0 && !sync.busy && !conflict ? button('恢复此版本', 'workspace-restore', row.revision) : ''}</div>`).join('')}</details>` : ''}` : ''}
  </section>`;
}
function desktopSettings() {
  const { desktop } = services;
  if (!desktop.ready) return '';
  if (!desktop.supported) return '<p class="section-copy">关闭网页后的桌面提醒可在 Windows 本机启动的 FocusOS 中启用。</p>';
  return `<div class="tool-actions">${desktop.busy ? '<span role="status">正在更新 Windows 任务计划…</span>' : button(desktop.enabled ? '关闭 Windows 桌面提醒' : '启用 Windows 桌面提醒', 'desktop-toggle')}</div>
    <p class="section-copy">${desktop.enabled ? `已登记 ${desktop.count} 项提醒。` : ''}电脑处于登录状态时，Windows 可在网页关闭后发出提醒。</p>
    ${desktop.error ? `<p class="warning" role="alert">${esc(desktop.error)}</p>` : ''}`;
}
function trashPage() {
  const types = { boardTasks: '看板任务', inspirations: '灵感', events: '日程', inbox: '收集记录', reimbursements:'报销记录' };
  const entries = [...state.trash].sort((a, b) => Date.parse(b.deletedAt) - Date.parse(a.deletedAt));
  return `<div class="page-heading"><div><h2>回收站</h2><p>${entries.length} 条记录</p></div>${button('返回设置', 'nav', 'settings')}</div>
    <section class="panel" aria-label="已删除记录">${entries.map(entry => {
      const { title, kind } = entry.record;
      return `<div class="event-row"><div><strong>${esc(title)}</strong>
        <small>${esc(types[entry.collection] || labels[kind])} · 删除于 ${esc(new Date(entry.deletedAt).toLocaleString('zh-CN'))}</small></div>
        <button type="button" class="text-button" data-action="trash-restore" data-id="${esc(entry.id)}" aria-label="${esc('恢复 ' + title)}">恢复</button></div>`;
    }).join('') || empty('回收站为空。')}</section>`;
}
function localConnectionsPage(){
 const status=connectionReport.map(x=>`<p>${esc(x.name)}：${esc(x.status)}</p>`).join('');
 return `<section class="panel"><div class="panel-head"><h2>本地关联检查</h2>${button('检查关联','connection-check')}</div><p>仅检查文件夹是否仍获得授权，不读取项目文件。</p>${status}</section>`;
}
function settingsPage() {
  return `<div class="page-heading"><div><h2>设置与数据</h2><p>个人资料、备份与本地访问权限</p></div></div><section class="panel"><div class="panel-head"><h2>个人资料</h2>${button('修改显示名称', 'profile', '', 'pill')}</div><p class="section-copy">当前名称：${esc(state.settings.name || 'weiwei')}</p></section>${categoryManagement()}${taskDisplaySettingsPanel()}<section class="panel"><h2>数据备份</h2><p class="section-copy">每日首次打开时保存一份本机备份，最多保留十份。备份包含规划和关联信息，不包含笔记正文及目录权限。</p><div class="tool-actions">${button('导出 JSON', 'export', '', 'pill')}${button('导出原始存储', 'export-raw')}${button('导入备份', 'import')}${button('立即备份', 'checkpoint')}</div><input id="import-file" type="file" accept=".json,application/json" hidden>${backups.map(b => `<div class="history-row"><span>${esc(new Date(b.at).toLocaleString('zh-CN'))}</span>${button('恢复', 'restore-backup', b.id)}</div>`).join('')}</section><section class="panel"><div class="panel-head"><h2>回收站</h2>${button('打开回收站', 'nav', 'trash', 'pill')}</div><p class="section-copy">可逐条恢复已删除的记录。当前有 ${state.trash.length} 条。</p></section>${syncSettings()}${localConnectionsPage()}<section class="panel"><h2>提醒与本地访问</h2><div class="tool-actions">${button('启用浏览器通知', 'notification')}${button('清除本地笔记缓存', 'clear-notes')}</div>${desktopSettings()}<p class="section-copy">目录权限保存在本机浏览器。</p></section>`;
}
function renderAssistant() {
  if (page === 'assistant' && !selectedEntity) render();
}

async function loadAssistantConfiguration() {
  try {
    const response = await fetch('/api/assistant');
    if (!response.ok) throw new Error('无法读取 AI 服务配置。');
    const configuration = await response.json();
    if (!Array.isArray(configuration.providers)) throw new Error('AI 服务配置无效。');
    assistant.configuration = configuration;
    assistant.configError = '';
    if (!configuration.providers.some(item => item.id === assistant.provider && item.configured)) {
      assistant.provider = configuration.providers.find(item => item.configured)?.id || '';
    }
  } catch {
    assistant.configuration = null;
    assistant.configError = '无法读取 AI 服务配置，请使用 FocusOS 服务端运行并重新打开此页面。';
  } finally {
    renderAssistant();
  }
}

function assistantKeyForm() {
  const configuration = assistant.configuration;
  if (!configuration?.canManageKeys || assistant.busy) return;
  const selected = assistant.provider || 'deepseek';
  const choices = configuration.providers.map(item => option(item.id,
    item.label + (item.savedLocally ? '（已保存）' : item.configured ? '（已通过环境变量配置）' : ''), selected)).join('');
  const saved = configuration.providers.some(item => item.id === selected && item.savedLocally);
  openForm('设置 AI API 密钥', `
    <label>AI 服务<select name="keyProvider">${choices}</select></label>
    <label>API 密钥<input type="password" name="apiKey" maxlength="512" autocomplete="off" spellcheck="false" placeholder="粘贴你的 API 密钥" required></label>
    <p class="section-copy">密钥保存在这台电脑。保存后即可在 AI 助手中使用。</p>
    <button type="button" class="text-button danger-button" data-action="assistant-key-remove" ${saved ? '' : 'hidden'}>移除本机密钥</button>`,
    'assistant-key', '', '保存密钥');
  form.elements.apiKey.focus();
}
async function updateAssistantKey(provider, apiKey) {
  const response = await fetch('/api/assistant/key', {
    method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider, apiKey }), signal: AbortSignal.timeout(8000)
  });
  const outcome = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(outcome.error || '无法更新本机密钥。');
  if (apiKey !== null) assistant.provider = provider;
  assistant.error = '';
  await loadAssistantConfiguration();
  toast(apiKey === null ? '本机密钥已移除' : 'API 密钥已保存');
}

function chooseAssistantIntent(intent, scope, date) {
  if (assistant.busy) { toast('请等待当前 AI 请求完成。'); return; }
  if (!Object.hasOwn(assistantIntents, intent)) return;
  Object.assign(assistant, { intent, question: '', error: '', result: null });
  if (intent === 'review') assistant.scope = scope || (['week', 'month'].includes(assistant.scope) ? assistant.scope : reviewKind);
  if (date) assistant.date = date;
  if (page === 'assistant') {
    renderAssistant();
    app.querySelector(`[data-action="assistant-intent"][data-id="${intent}"]`)?.focus();
  } else navigate('assistant');
}

function assistantReminderForm(id) {
  if (!assistant.result?.reminders?.some(row => row.id === id)) return;
  const task = entity(id);
  if (!task || task.archived || task.status !== 'active' || task.remindAt) throw new Error('该任务已设置提醒或已不可安排。');
  openForm('设置任务提醒', `<p class="long-text">${esc(task.title)}</p>${field('提醒时间', 'time', '', 'datetime-local', true)}`,
    'assistant-reminder', id, '保存提醒');
}

async function askAssistant(formElement) {
  if (assistant.busy) return;
  const values = new FormData(formElement);
  assistant.question = String(values.get('question') || '');
  assistant.token = String(values.get('token') || '');
  assistant.error = '';
  assistant.result = null;
  try {
    const { intent, scope, date, provider } = assistant;
    const reminding = intent === 'reminders';
    const today = dateKey();
    const candidates = reminding ? reminderCandidates(state, today) : [];
    const context = assistantContext(state, intent === 'operations' ? 'operations' : reminding ? 'reminders' : scope, reminding ? today : date, candidates);
    if (reminding && !candidates.length) throw new Error('目前没有可安排提醒的事项。');
    const question = assistant.question.trim() || (intent !== 'query' ? assistantQuestions[intent === 'operations' ? 'operations' : reminding ? 'reminders' : scope] : '');
    assistant.busy = true;
    renderAssistant();
    const headers = { 'Content-Type': 'application/json' };
    if (assistant.token.trim()) headers.Authorization = 'Bearer ' + assistant.token.trim();
    const response = await fetch('/api/assistant', {
      method: 'POST',
      headers,
      body: JSON.stringify({ provider, intent, question, context }),
      signal: AbortSignal.timeout(50_000)
    });
    const result = await response.json();
    if (!response.ok) assistant.error = typeof result.error === 'string' ? result.error : 'AI 服务没有返回有效回复。';
    else if (intent === 'review' && result.draft) assistant.result = { ...result, scope, start: context.start, end: context.end };
    else if (reminding && Array.isArray(result.reminders)) {
      const sent = candidates.slice(0, 12);
      assistant.result = { model: result.model, reminders: result.reminders.flatMap(({ number, reason }) => {
        const candidate = sent[number - 1];
        return candidate ? [{ id: candidate.id, reason }] : [];
      }) };
    } else if (intent === 'operations' && Array.isArray(result.operations)) assistant.result = result;
    else if (intent === 'query' && typeof result.answer === 'string') assistant.result = result;
    else assistant.error = 'AI 服务没有返回有效回复。';
  } catch (error) {
    assistant.error = error.name === 'TimeoutError' ? '请求已超时，请稍后重试。' : '无法完成请求，请检查网络和 AI 服务配置。';
  } finally {
    assistant.busy = false;
    renderAssistant();
  }
}

function commitNotification(id,action) {
 if(!save(setNotificationStatus(state,id,action)))throw Error(storageError||'保存失败');
 render();
}
function openSavedView(id) {
 const view=(state.settings?.views||[]).find(v=>v.id===id);
 if(!view)return;
 page=view.page;selectedEntity='';resetBulkSelection();
 ({project:parentFilter,status:statusFilter,priority:priorityFilter,query}=view.filters);
 if(view.page==='global-board'){globalBoardProject=view.filters.project || '';globalBoardSearch=view.filters.query || '';globalBoardCategory=view.filters.category || '';}
 else categoryFilter=view.filters.category || '';
 render();
}
function bulkChangeForm() {
 const ids=visibleSelection('bulkId',true);
 if(!ids.length)throw Error('请先在批量操作中选中任务');
 const kindsOf=[...new Set(state.entities.filter(e=>ids.includes(e.id)).map(e=>e.kind))];
 if(kindsOf.includes('project'))throw Error('项目本身不能批量更改所属项目');
 const kind=kindsOf.length===1?kindsOf[0]:'';
 openForm('批量调整任务属性',`<p>已选择 ${ids.length} 条任务，修改前会进行检查。</p>
 <label>修改字段<select name="field"><option value="projectId">所属项目</option><option value="priority">优先级</option><option value="period">所属周期</option>${kind&&kinds.indexOf(kind)>0?'<option value="parentId">所属上级计划</option>':''}</select></label>
 <label>所属项目<select name="projectId">${option('','独立任务', '')}${state.entities.filter(e=>e.kind==='project').map(e=>option(e.id,e.title,'')).join('')}</select></label>
 <label>优先级<select name="priority">${['重要','一般','随手'].map(x=>option(x,x,'一般')).join('')}</select></label>
 ${field('新周期日期','period',dateKey(),'date')}
 <label>上级事项<select name="parentId">${option('','清除上级关联','')}${kind?state.entities.filter(e=>e.kind===kinds[kinds.indexOf(kind)-1]).map(e=>option(e.id,e.title,'')).join(''):''}</select></label>`,'bulk-change');
}
function taskDependenciesForm(id) {
 const owner=state.entities.find(e=>e.id===id)||state.boardTasks.find(e=>e.id===id);
 if(!owner)return;
 const current=new Set(owner.dependsOn||[]);
 const other=[...state.entities.filter(e=>e.kind!=='project'),...state.boardTasks].filter(e=>e.id!==id);
 openForm('设置前置任务',`<p>前置事项完成后，该任务会从受阻列表中移除。允许跨项目关联。</p><div class="selection-list">${other.slice(0,200).map(e=>`<label class="inline-check"><input type="checkbox" name="dependsOn" value="${esc(e.id)}" ${current.has(e.id)?'checked':''}>${esc(e.title)}</label>`).join('')}</div>`,'task-dependencies',id);
}
function showCommand() {
 let popup=document.querySelector('#command-dialog');
 if(!popup){popup=document.createElement('dialog');popup.id='command-dialog';popup.className='wb-command';document.body.append(popup);
 popup.addEventListener('input',e=>{if(e.target.id==='command-query'){commandQuery=e.target.value;renderCommandResults();}});
 popup.addEventListener('click',e=>{
   const el=e.target.closest('[data-command-kind]');if(!el)return;
   const kind=el.dataset.commandKind,id=el.dataset.commandId;popup.close();
   if(kind==='page')navigate(id);
   else if(kind==='entity'){save(recordVisit(state,'entities',id));page=state.entities.find(x=>x.id===id)?.kind||'home';selectedEntity=id;history.replaceState(null,'','#item='+encodeURIComponent(id));render();}
   else if(kind==='board'){boardTaskForm(id);}
   else if(kind==='idea'){inspirationForm(id);}
   else if(kind==='note'){selectedNote=id;navigate('obsidian');}
 });
 }
 commandQuery='';popup.innerHTML='<div class="dialog-heading"><h2>快速操作</h2><button type="button" data-close-command>关闭</button></div><input id="command-query" aria-label="输入项目、任务或操作" placeholder="搜索或输入指令"><div id="command-results"></div>';
 popup.querySelector('[data-close-command]').onclick=()=>popup.close();
 popup.showModal();popup.querySelector('input').focus();renderCommandResults();
}
function renderCommandResults(){
 const popup=document.querySelector('#command-dialog');if(!popup?.open)return;
 const q=commandQuery.trim().toLowerCase();
 const pages=nav.filter(([,icon,title])=>(title+' '+icon).toLowerCase().includes(q)).map(([id,,title])=>({id,title,kind:'page'}));
 const entries=state.entities.filter(x=>(x.title+' '+(x.notes||'')).toLowerCase().includes(q)).slice(0,20).map(x=>({id:x.id,title:x.title,kind:'entity'}));
 const boards=state.boardTasks.filter(x=>x.title.toLowerCase().includes(q)).slice(0,10).map(x=>({id:x.id,title:x.title,kind:'board'}));
 const ideas=state.inspirations.filter(x=>x.title.toLowerCase().includes(q)).slice(0,10).map(x=>({id:x.id,title:x.title,kind:'idea'}));
 const foundNotes=notes.filter(x=>!x.missing&&x.title.toLowerCase().includes(q)).slice(0,10).map(x=>({id:x.id,title:x.title,kind:'note'}));
 popup.querySelector('#command-results').innerHTML=[...pages,...entries,...boards,...ideas,...foundNotes].slice(0,35).map(x=>`<button type="button" class="list-link" data-command-kind="${x.kind}" data-command-id="${esc(x.id)}">${esc(x.title)} <small>${esc(x.kind)}</small></button>`).join('')||'<p>未找到匹配项</p>';
}
document.addEventListener('keydown',e=>{
 if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();showCommand();}
 if(e.key==='Escape'){
  const command=document.querySelector('#command-dialog');
  if(command?.open){command.close();return;}
  if(dashboardEditing && page==='home' && !dialog.open){
    dashboardEditing=false;
    render();
    app.querySelector('.wb-settings-trigger')?.focus();
  }
 }
});
async function checkConnections(){
 const results=[];
 for(const project of state.entities.filter(e=>e.kind==='project'&&(e.folderName||e.folderPath))){
  const handle=handles.get('project-'+project.id);
  results.push({name:project.title,status:handle?(await permission(handle,false)?'可访问':'需要重新授权'):'仅记录路径'});
 }
 for(const vault of state.vaults){const handle=handles.get('vault-'+vault.id);
  results.push({name:'Obsidian '+vault.name,status:handle?(await permission(handle,false)?'可访问':'需要重新授权'):'需要重新连接'});
 }
 connectionReport=results;render();toast('已检查 '+results.length+' 项关联');
}
function render() {
  const today = dateKey(), done = state.entities.filter(e => e.kind === 'day' && e.status === 'done' && e.completedAt === today).length;
  app.innerHTML = `<aside><div class="brand"><div class="avatar">F</div><div class="brand-text"><strong>FocusOS</strong><small>项目与规划工作台</small></div></div><nav>${nav.map(([id, icon, title]) => `<button data-action="nav" data-id="${id}" aria-label="${title}" class="${page === id ? 'active' : ''}"><span>${icon}</span><span class="nav-text">${title}</span></button>`).join('')}</nav><div class="sidebar-foot">${dataStatus()}</div></aside><main class="${page==='home'?'wb-home':''} ${dashboardEditing&&page==='home'?'wb-editing':''}"><header class="hero"><div><h1>你好，${esc(state.settings?.name || 'weiwei')} ☀</h1><p class="date-line">${new Date().toLocaleDateString('zh-CN', { dateStyle: 'full' })}</p><small>今天已完成 ${done} 项任务 · ${state.inbox.length} 项内容待整理</small></div><div class="header-actions"><form id="global-search"><input name="query" aria-label="全局搜索" placeholder="搜索项目、任务、笔记…" required><button type="submit" aria-label="搜索">⌕</button></form>${journal.canUndo ? button('↶ 撤销','history-undo') : ''}${button('快捷操作 Ctrl+K', 'command-open')}${button('＋ 快速记录', 'capture', '', 'pill')}</div></header>${loadError || storageError || localWarning ? `<div class="warning" role="alert">${esc(loadError || storageError || localWarning)}</div>` : ''}<div class="content">${selectedEntity ? detail() : page === 'home' ? dashboardPage() : kinds.includes(page) ? planPage(page) : page === 'backlog' ? backlogPage() : page === 'inbox' ? inboxPage() : page === 'shopping' ? shoppingPageHtml(state,{status:shoppingStatusFilter,category:shoppingCategoryFilter,search:shoppingSearch,grouped:shoppingGrouped,taskId:shoppingTaskFilter,bulk:shoppingBulkMode,selected:shoppingSelected}) : page === 'inspiration' ? inspirationPage() : page === 'insights' ? insightsPageHtml(state,{...insightFilters,view:state.settings?.insightView||'cards'}) : page === 'reimbursements' ? (selectedReimbursement ? reimbursementDetail() : reimbursementsPage()) : page === 'software' ? softwarePage() : page === 'calendar' ? calendarPage() : page === 'obsidian' ? notesPage() : page === 'obsidian-sync' ? obsidianSyncPage() : page === 'review' ? reviewPage() : page === 'assistant' ? assistantPage(state, assistant) : page === 'global-board' ? globalBoardPage() : page === 'experiments' ? experimentsPage() : page === 'experiment-templates' ? experimentTemplatesPage() : page === 'operation-history' ? operationHistoryPage() : page === 'notifications' ? notificationsPage() : page === 'search' ? searchPage() : page === 'trash' ? trashPage() : settingsPage()}</div><footer>FocusOS · 项目有方向，行动有记录</footer></main>`;
  const bulkToolbar = app.querySelector('.bulk-tools');
  if (bulkToolbar) {
    const items = [...app.querySelectorAll('[data-bulk-id], [data-board-bulk-id], [data-other-id]')];
    const count = items.filter(input => input.checked).length;
    const selectAll = bulkToolbar.querySelector('input');
    selectAll.indeterminate = count > 0 && count < items.length;
    selectAll.disabled = !items.length;
    for (const action of bulkToolbar.querySelectorAll('button:not([data-action="bulk-close"])')) action.disabled = !count;
  }
}
function openForm(title, body, type, id = '', submitLabel = '') {
  mode = type; editing = id;
  form.innerHTML = `<div class="dialog-heading"><h2 id="editor-title">${esc(title)}</h2>${button('×', 'close', '', 'close-button')}</div>${body}<p id="form-error" class="error-message" role="alert"></p><div class="dialog-actions">${button('取消', 'close')}<button class="primary" type="submit">${submitLabel || (['pause', 'resume'].includes(type) ? '确认' : '保存')}</button></div>`;
  if (!dialog.open) dialog.showModal();
  form.querySelector('input:not([type=checkbox]),textarea,select')?.focus();
}
function openTaskImport() {
  taskImport = { loading: false };
  openForm('从 Obsidian 导入每日任务', `
    <p class="section-copy">选择 diary 总文件夹或一个年份文件夹，例如 diary/2026/November.md。也可以单独选择月度 Markdown 文件。</p>
    ${window.showDirectoryPicker
      ? button('选择 diary 或年份文件夹', 'pick-diary', '', 'pill') + '<details class="import-group"><summary>使用浏览器的文件夹选择</summary><label>任务文件夹<input type="file" id="obsidian-directory" webkitdirectory multiple></label></details>'
      : '<label>任务文件夹<input type="file" id="obsidian-directory" webkitdirectory multiple></label>'}
    <label>月度 Markdown 文件<input type="file" id="obsidian-month-files" accept=".md,text/markdown" multiple></label>
    <label>独立月文件的年份<input name="fallbackYear" type="number" min="1000" max="9999" placeholder="例如 2026"></label>
    <p class="section-copy">仅当文件名和文件夹都无法确定年份时使用此值。确认前可以检查日期和勾选状态。</p>`, 'obsidian-source', '', '预览任务');
}
async function loadTaskPreview(useDiaryPicker = false) {
  const request = taskImport;
  if (request.loading) return;
  const folder = [...(form.querySelector('#obsidian-directory')?.files || [])];
  const individual = [...form.querySelector('#obsidian-month-files').files];
  if (!useDiaryPicker && !folder.length && !individual.length) throw new Error('请选择任务文件夹或月文件。');
  const fallbackYear = form.elements.fallbackYear.value;
  const submit = form.querySelector('button[type="submit"]');
  const picker = form.querySelector('[data-action="pick-diary"]');
  submit.disabled = true;
  if (picker) picker.disabled = true;
  request.loading = true;
  try {
    const diaryFiles = useDiaryPicker ? await readDiaryFiles(await window.showDirectoryPicker({ mode: 'read' })) : [];
    const preview = await prepareMonthlyImport([...diaryFiles, ...folder, ...individual], fallbackYear);
    if (taskImport !== request || !dialog.open || mode !== 'obsidian-source') return;
    if (pendingExternal) return;
    if (!preview.entries.length) {
      throw new Error('未识别到每日任务。请选择 diary 总目录或年份目录，并确认月文件包含 Markdown 勾选项。');
    }
    showTaskPreview(preview);
  } finally {
    request.loading = false;
    submit.disabled = false;
    if (picker) picker.disabled = false;
  }
}
function showTaskPreview(preview) {
  const known = importedTaskKeys(state), today = dateKey();
  const groups = new Map([
    ['current', { label: '今日未完成', selected: true, items: [] }],
    ['completed', { label: '已完成记录', selected: true, items: [] }],
    ['past', { label: '历史未完成', selected: false, items: [] }],
    ['future', { label: '未来日期', selected: false, items: [] }],
    ['undated', { label: '原文未标日期', selected: false, items: [] }]
  ]);
  const entries = preview.entries.filter(row => !known.has(row.key));
  for (const row of entries) groups.get(importGroup(row, today)).items.push(row);
  taskImport = { entries };
  const sections = [...groups].filter(([, group]) => group.items.length).map(([key, group]) => `
    <details class="import-group" ${['current', 'past', 'undated'].includes(key) ? 'open' : ''}>
      <summary>${group.label} · ${group.items.length} 项${group.selected ? ' · 默认选中' : ''}</summary>
      <label class="inline-check"><input type="checkbox" data-select-import="${key}" ${group.selected ? 'checked' : ''}> 全选本组</label>
      <div class="import-list">${group.items.map(row => `<label class="inline-check import-row">
        <input type="checkbox" name="taskKey" value="${row.key}" data-import-group="${key}" ${group.selected ? 'checked' : ''}>
        <span>${esc(row.title)}<small>${row.start ? esc(row.start) + (row.end !== row.start ? ' 至 ' + esc(row.end) : '') : '无日期'} · ${row.done ? '已勾选' : '未勾选'} · ${esc(row.path)} · 第 ${row.line} 行</small>${row.notes ? '<small>含附注或链接</small>' : ''}</span>
      </label>`).join('')}</div>
    </details>`).join('');
  const warnings = preview.warnings.length ? `<details class="import-group"><summary>${preview.warnings.length} 项无法识别</summary><ul class="import-list">${preview.warnings.slice(0, 30).map(w => `<li>${esc(w)}</li>`).join('')}</ul>${preview.warnings.length > 30 ? '<p class="section-copy">仅显示前 30 项。</p>' : ''}</details>` : '';
  const skipped = preview.skippedFiles ? ` · 已跳过 ${preview.skippedFiles} 个非月度文件或未识别年份的文件` : '';
  openForm('确认导入每日任务', `
    <p class="section-copy">识别到 ${entries.length} 项新任务 · 已导入 ${preview.entries.length - entries.length} 项${skipped}。</p>
    ${sections}${warnings}
    ${groups.get('undated').items.length ? `<label>为选中的无日期任务指定日期<input name="undatedDate" type="date"></label>
      <p class="section-copy">无日期任务默认不选中。勾选后，导入日期用于查看记录；已勾选的任务也会使用该日期作为完成日期。</p>` : ''}
    ${groups.get('past').items.length || groups.get('undated').items.some(row => !row.done) ? `<label>选中的历史未完成任务<select name="pastAction">
      <option value="backlog">移入待办库，下周提醒</option><option value="today">安排到今天</option>
    </select></label>` : ''}
    <p class="section-copy">已勾选的任务使用日期分组的第一天作为完成日期。再次选择同一记录时会跳过已导入的任务。</p>
    ${button('重新选择文件', 'obsidian-source')}`, 'obsidian-preview', '', '导入所选任务');
  form.querySelector('button[type="submit"]').disabled = !entries.length;
}
function saveImportedTasks(values) {
  const selected = new Set(values.getAll('taskKey'));
  if (!selected.size) throw new Error('请至少选择一项任务。');
  const tasks = dailyTasksFromImport(state, taskImport.entries.filter(row => selected.has(row.key)), values.get('pastAction'), dateKey(), values.get('undatedDate'));
  if (!tasks.length) throw new Error('所选任务已经导入。');
  if (!save({ ...state, entities: [...state.entities, ...tasks] })) throw new Error(storageError || '无法保存导入任务。');
  dialog.close();
  navigate('day');
  toast(`已导入 ${tasks.length} 项每日任务。可在对应日期或待办库查看。`);
}
function projectStepSelect(selected='') {
  return `<label>所属项目子分类（可选）
    <select name="projectStepId" id="project-step-select" data-initial-value="${esc(selected)}">
      ${option('','请先选择关联项目','')}
    </select>
    <small id="project-step-help">选择项目后，可关联该项目下的任务子分类。</small>
  </label>`;
}
function refreshProjectStepSelect() {
  const select=form.querySelector('#project-step-select');
  if(!select)return;
  let projectId=form.elements.projectId?.value||'';
  if(mode==='entity'&&!projectId&&form.elements.parentId?.value)
    projectId=projectOf(state,entity(form.elements.parentId.value))?.id||'';
  if(mode==='board-task'&&form.elements.dailyTaskId?.value) {
    const dailyProject=boardTaskContext(state,form.elements.dailyTaskId.value).project?.id||'';
    if(dailyProject&&form.elements.projectId)form.elements.projectId.value=dailyProject;
    projectId=dailyProject||projectId;
  }
  const project=state.entities.find(row=>row.id===projectId&&row.kind==='project');
  const steps=project?taskStepRows(project):[];
  const previouslySelected=select.value||select.dataset.initialValue||'';
  select.dataset.initialValue='';
  const label=!project?'请先选择关联项目':
    !steps.length?'该项目尚未创建任务子分类':'不关联项目子分类';
  select.replaceChildren(new Option(label,''));
  for(const step of steps)
    select.add(new Option(taskStepPath(state,project.id,step.id).join(' / '),step.id));
  select.value=steps.some(step=>step.id===previouslySelected)?previouslySelected:'';
  select.disabled=!steps.length;
  const help=form.querySelector('#project-step-help');
  if(help)help.textContent=!project?'请先选择关联项目，或选择已有项目的上级计划。':
    !steps.length?'该项目尚未创建任务子分类，可在项目详情中添加。':
    '仅展示「'+project.title+'」下的任务子分类。';
}
function editEntity(kind, id = '', parentId = '', inboxId = '', projectIdOverride='', projectStepIdOverride='', shoppingId='', dateOverride='', insightId='') {
  const old = entity(id), incoming = state.inbox.find(i => i.id === inboxId);
  const insightSource=insightId?(state.insightEntries||[]).find(x=>x.id===insightId):null;
  if(insightId&&!insightSource)throw Error('感悟记录不存在。');
  const insightParent=insightSource&&entity(insightSource.entityId||insightSource.relatedIds[0]);
  const insightProject=insightParent?.kind==='project'?insightParent:projectOf(state,insightParent);
  const shoppingSource=shoppingId?(state.shoppingItems||[]).find(i=>i.id===shoppingId):null;
  if(shoppingId&&!shoppingSource)throw Error('购物物品不存在。');
  const shoppingLinked=shoppingSource?.entityId?entity(shoppingSource.entityId):null;
  const shoppingProject=shoppingLinked?.kind==='project'?shoppingLinked:
    shoppingLinked?projectOf(state,shoppingLinked):null;
  const priorKind=kinds[kinds.indexOf(kind)-1];
  const shoppingParent=shoppingLinked&&shoppingLinked.kind===priorKind?shoppingLinked.id:'';
  const linked = incoming && entity(incoming.entityId);
  const originalLink = incoming && !old ? inboxConversionLink(state, inboxId, kind) : {};
  const shoppingNotes=shoppingSource?
    [shoppingSource.notes,shoppingSource.quantity+' '+shoppingSource.unit,
      shoppingSource.url?'商品链接：'+shoppingSource.url:''].filter(Boolean).join('\n'):'';
  const item = old || { kind, title: incoming?.title || shoppingSource?.title || insightSource?.title || '', parentId: originalLink.parentId || shoppingParent || (insightParent&&insightParent.kind===kinds[kinds.indexOf(kind)-1]?insightParent.id:'') || parentId,
    projectId: projectIdOverride || originalLink.projectId || (kind!=='project'?shoppingProject?.id||insightProject?.id||'':''),
    projectStepId: projectStepIdOverride || '', sourceEntityId: originalLink.sourceEntityId || '',
    sourceStepId: originalLink.sourceStepId || '', notes: incoming?.notes || shoppingNotes || insightSource?.body || '',
    period: period(kind, dateOverride || viewPeriod || dateKey()), priority: '一般', category: incoming?.category || shoppingSource?.category || insightSource?.category || '' };
  const parentKind = kinds[kinds.indexOf(item.kind) - 1];
  const projects = state.entities.filter(e => e.kind === 'project' && (!e.archived || e.id === item.projectId));
  newProjectDraft = item.kind === 'project' && !old ? { parent: null, choosing: false, saving: false } : null;
  openForm(`${old ? '编辑' : '新建'}${labels[item.kind]}`, `${field('标题', 'title', item.title, 'text', true)}${categoryEditorFields(item.category || '')}${item.kind === 'project' && !old ? projectCreationFields() : ''}<input type="hidden" name="kind" value="${item.kind}"><input type="hidden" name="inboxId" value="${inboxId}"><input type="hidden" name="shoppingId" value="${esc(shoppingId)}"><input type="hidden" name="insightId" value="${esc(insightId)}"><input type="hidden" name="sourceEntityId" value="${esc(item.sourceEntityId || '')}"><input type="hidden" name="sourceStepId" value="${esc(item.sourceStepId || '')}">${linked ? `<p class="section-copy">原收集记录关联：${esc(associationLabel(incoming))}。来源关联会保留，可根据需要调整下方规划归属。</p>` : ''}${item.kind !== 'project' ? `<label>关联项目（可选）<select name="projectId">${option('', '继承上级项目或暂不关联', item.projectId || '')}${projects.map(p => option(p.id, p.title, item.projectId || '')).join('')}</select></label>` : ''}${parentKind ? `<label>关联${labels[parentKind]}（可选）<select name="parentId">${option('', '独立事项', item.parentId)}${state.entities.filter(e => e.kind === parentKind && !e.archived).map(e => option(e.id, `${e.title}${e.status === 'paused' ? '（已暂缓）' : ''}`, item.parentId)).join('')}</select></label>` : ''}${item.kind !== 'project' ? projectStepSelect(item.projectStepId||'') : ''}${item.kind === 'month' ? field('所属月份', 'month', item.period.slice(0, 7), 'month', true) : item.kind === 'week' ? field('所属周（选择该周任意日期）', 'period', item.period, 'date', true) : item.kind === 'day' ? field('任务日期', 'period', item.period, 'date', true) : ''}<label>规划与说明<textarea name="notes" rows="5">${esc(item.notes)}</textarea></label><div class="form-row"><label>优先级<select name="priority">${['重要', '一般', '随手'].map(v => option(v, v, item.priority)).join('')}</select></label>${field('截止日期（可选）', 'deadline', item.deadline || '', 'date')}</div>${reminderEditor([...(item.reminders||[]),...(item.remindAt?[item.remindAt]:[])])}${item.kind === 'project' ? `${old ? field('本地目录路径（用于复制，可选）', 'folderPath', item.folderPath || '') : ''}<label>手动进度（可选）<input name="manualProgress" type="number" min="0" max="100" step="0.1" placeholder="留空不显示" value="${esc(manualTaskProgress(item)??'')}"></label>` : ''}`, 'entity', id);
  refreshProjectStepSelect();
}
function pauseForm(id) {
  const e = entity(id), list = descendants(state, id).filter(x => x.status === 'active' && !x.archived);
  openForm('移入待办库', `<p>默认一起暂缓下属未完成事项，停止自动顺延。勾选需要继续执行的事项。</p><strong>${esc(e.title)}</strong><div class="selection-list">${list.map(x => `<label class="inline-check"><input type="checkbox" name="keep" value="${x.id}">${esc(x.title)} · ${labels[x.kind]}</label>`).join('')}</div>`, 'pause', id);
}
function resumeForm(id) {
  const e = entity(id), list = descendants(state, id).filter(x => x.status === 'paused' && !x.archived);
  openForm('重新安排', `<p>事项将回到当前对应周期，原有关联和进度保留。选择一起恢复的下级事项。</p><strong>${esc(e.title)}</strong><div class="selection-list">${list.map(x => `<label class="inline-check"><input type="checkbox" name="resume" value="${x.id}" checked>${esc(x.title)} · ${labels[x.kind]}</label>`).join('')}</div>`, 'resume', id);
}
function confirm(title, text, callback, submitLabel = '') {
  confirmLabel = title;
  confirmAction = callback; openForm(title, `<p class="long-text">${esc(text)}</p>`, 'confirm', '', submitLabel);
}
function deleteRecords(collection, ids) {
  if (!save(moveToTrash(state, collection, ids))) throw new Error(storageError || '无法移入回收站。');
  if (collection === 'entities' && ids.includes(selectedEntity)) {
    selectedEntity = '';
    history.replaceState(null, '', location.pathname);
  }
  bulkSelected.clear();
  boardSelected.clear();
  otherSelected.clear();
  render();
  toast(`已将 ${ids.length} 条记录移入回收站`);
}
async function scanVault(id, request = true) {
  if (busy) return;
  const handle = handles.get(`vault-${id}`);
  if (!await permission(handle, request)) { toast('请在当前设备重新连接该 Vault 并授予只读访问权限。'); return; }
  busy = true; render();
  try {
    const { files, warnings } = await readMarkdownDirectory(handle);
    const updated = reconcileNotes(notes, files, id);
    for (const n of updated) await put('notes', n);
    notes = [...notes.filter(n => n.vaultId !== id), ...updated];
    const vault = state.vaults.find(v => v.id === id); if (vault) vault.scannedAt = new Date().toISOString();
    for (const link of state.links) { const n = notes.find(n => n.id === link.noteId); if (n && !n.missing) link.path = n.path; }
    save(); toast(`索引已更新：${files.length} 篇${warnings.length ? `，${warnings.length} 个大文件未索引` : ''}`);
  } catch (error) { toast(`索引未完成：${error.message}`); }
  finally { busy = false; render(); }
}
async function connectVault() {
  if (!window.showDirectoryPicker) { toast('请使用支持目录授权的 Chrome 或 Edge。'); return; }
  try {
    const handle = await window.showDirectoryPicker({ mode: 'read' });
    let existing;
    for (const v of state.vaults) { const stored = handles.get(`vault-${v.id}`); if (stored && await handle.isSameEntry(stored)) existing = v; }
    const id = existing?.id || uid();
    handles.set(`vault-${id}`, handle); await put('handles', { id: `vault-${id}`, handle });
    if (!existing) state.vaults.push({ id, name: handle.name });
    save(); await scanVault(id, false);
  } catch (error) { if (error.name !== 'AbortError') toast(`连接未完成：${error.message}`); }
}
async function connectFolder(id) {
  if (!window.showDirectoryPicker) { folderPathForm(id); return; }
  try {
    const handle = await window.showDirectoryPicker({ mode: 'read' });
    const key = `project-${id}`;
    const previous = handles.get(key);
    const sameFolder = previous ? await handle.isSameEntry(previous) : false;
    const project = entity(id);
    if (!project) return;
    await put('handles', { id: key, handle });
    handles.set(key, handle);
    const currentProject = entity(id);
    if (!currentProject) { await remove('handles', key); handles.delete(key); return; }
    if (currentProject.folderName && !sameFolder) currentProject.folderPath = '';
    currentProject.folderName = handle.name;
    commit('文件夹关联已保存。可填写 Windows 完整路径以便复制。');
  } catch (error) { if (error.name !== 'AbortError') toast(error.message); }
}
function newFolderProjectForm() {
  projectFolderDraft = { handle: null, saving: false };
  openForm('从文件夹新建项目', `
    ${window.showDirectoryPicker ? `<div class="tool-actions">
      ${button('选择现有文件夹', 'pick-new-project-folder', '', 'pill')}
      <span id="chosen-project-folder" role="status">尚未选择</span>
    </div>` : ''}
    <label>Windows 完整路径<input name="folderPath" maxlength="2048"></label>
    <p class="section-copy">可选择现有文件夹，也可直接粘贴路径。FocusOS 保存项目规划和目录关联。</p>
    ${field('项目名称', 'title', '', 'text', true)}
    <label>规划与说明<textarea name="notes" rows="4"></textarea></label>`,
    'folder-project', '', '创建项目');
}
async function pickNewProjectFolder() {
  const draft = projectFolderDraft;
  const picker = form.querySelector('[data-action="pick-new-project-folder"]');
  const errorMessage = form.querySelector('#form-error');
  picker.disabled = true;
  errorMessage.textContent = '';
  try {
    const handle = await window.showDirectoryPicker({ mode: 'read' });
    if (draft !== projectFolderDraft || !dialog.open) return;
    draft.handle = handle;
    form.querySelector('#chosen-project-folder').textContent = handle.name;
    if (!form.elements.title.value.trim()) form.elements.title.value = handle.name.slice(0, 200);
  } catch (error) {
    if (error.name !== 'AbortError') errorMessage.textContent = '无法选择文件夹。可以填写 Windows 完整路径。';
  } finally {
    picker.disabled = false;
  }
}
async function createFolderProject(data) {
  const draft = projectFolderDraft;
  if (draft.saving) return;
  const folderPath = data.folderPath.trim();
  if (!draft.handle && !folderPath) throw new Error('请选择现有文件夹或填写完整路径。');
  const project = validateEntity(state, {
    id: uid(), kind: 'project', title: data.title, notes: data.notes,
    folderName: draft.handle?.name || '', folderPath
  });
  await saveFolderProjects(draft, [{ project, handle: draft.handle }]);
  dialog.close();
  showProjectFolder(project.id);
  toast('项目和文件夹关联已保存');
}
async function saveFolderProjects(draft, entries) {
  draft.saving = true;
  const submit = form.querySelector('button[type="submit"]');
  submit.disabled = true;
  const records = entries.filter(entry => entry.handle).map(({ project, handle }) => ({ id: `project-${project.id}`, handle }));
  let stored = false;
  try {
    if (records.length) {
      await updateProjectHandles(records);
      stored = true;
    }
    if (pendingExternal) throw new Error('另一个页面已更新数据。请取消后重新打开。');
    const next = {
      ...state,
      entities: [...state.entities, ...entries.map(entry => entry.project)],
      logs: [...state.logs]
    };
    for (const { project } of entries) log(next, project.id, `创建项目：${project.title}`, 'plan');
    if (!save(next)) throw new Error(storageError || '无法保存项目。');
    for (const { id, handle } of records) handles.set(id, handle);
  } catch (error) {
    if (stored) await updateProjectHandles([], records.map(record => record.id));
    throw error;
  } finally {
    draft.saving = false;
    submit.disabled = false;
  }
}

function openFolderBatch() {
  folderBatchDraft = { choosing: false, saving: false, rows: [] };
  const picker = window.showDirectoryPicker
    ? button('选择项目总目录', 'pick-project-parent', '', 'pill')
    : '<p class="section-copy">请使用支持文件夹选择的 Chrome 或 Edge。</p>';
  openForm('批量导入项目文件夹', `
    <p class="section-copy">选择 projects 这样的总目录，再选择要导入的直接子文件夹。FocusOS 只读取这一层的文件夹名称，跳过普通文件和以点开头的文件夹。</p>
    ${picker}
    <p id="project-parent-name" role="status"></p>
    <div id="project-folder-options"></div>
    <label>总目录的 Windows 完整路径（可选）<input name="parentPath" maxlength="2048" placeholder="用于生成每个项目的可复制路径"></label>`,
    'folder-batch', '', '导入所选项目');
  form.querySelector('button[type="submit"]').disabled = true;
}
async function chooseProjectParent() {
  const draft = folderBatchDraft;
  if (draft.choosing || draft.saving) return;
  const picker = form.querySelector('[data-action="pick-project-parent"]');
  const submit = form.querySelector('button[type="submit"]');
  const error = form.querySelector('#form-error');
  draft.choosing = true;
  picker.disabled = submit.disabled = true;
  error.textContent = '';
  try {
    const parent = await window.showDirectoryPicker({ mode: 'read' });
    const rows = await listProjectFolders(parent);
    const projects = state.entities.filter(item => item.kind === 'project');
    const stored = new Map((await getAll('handles')).map(row => [row.id, row.handle]));
    for (const row of rows) row.linked = await findLinkedProject(row, projects, stored, form.elements.parentPath?.value);
    if (folderBatchDraft !== draft || !dialog.open || pendingExternal) return;
    draft.rows = rows;
    form.querySelector('#project-parent-name').textContent = `${parent.name} · ${rows.length} 个文件夹`;
    form.querySelector('#project-folder-options').innerHTML = rows.length ? `
      <label class="inline-check"><input type="checkbox" id="select-project-folders">全选可导入的文件夹</label>
      <div class="selection-list">${rows.map((row, index) => `<label class="inline-check import-row">
        <input type="checkbox" name="folderIndex" value="${index}" ${row.linked ? 'disabled' : 'checked'}>
        <span>${esc(row.name)}${row.linked ? `<small>已关联：${esc(row.linked.title)}</small>` : ''}</span>
      </label>`).join('')}</div>` : '<p class="section-copy">此目录下没有可导入的子文件夹。</p>';
    updateFolderBatchSelection();
  } catch (failure) {
    if (failure.name !== 'AbortError') error.textContent = '无法读取目录，请重新选择。';
  } finally {
    draft.choosing = false;
    picker.disabled = false;
    if (folderBatchDraft === draft && dialog.open) updateFolderBatchSelection();
  }
}
function updateFolderBatchSelection(reset = false) {
  const choices = [...form.querySelectorAll('[name="folderIndex"]:not(:disabled)')];
  const selectAll = form.querySelector('#select-project-folders');
  if (reset) for (const choice of choices) choice.checked = selectAll.checked;
  const count = choices.filter(choice => choice.checked).length;
  if (selectAll) {
    selectAll.checked = count > 0 && count === choices.length;
    selectAll.indeterminate = count > 0 && count < choices.length;
    selectAll.disabled = !choices.length;
  }
  form.querySelector('button[type="submit"]').disabled = !count || folderBatchDraft.choosing || folderBatchDraft.saving;
}
async function importFolderBatch(data, values) {
  const draft = folderBatchDraft;
  if (draft.saving || draft.choosing) return;
  draft.saving = true;
  updateFolderBatchSelection();
  let entries;
  let skipped = 0;
  try {
    const selected = values.getAll('folderIndex').map(index => draft.rows[Number(index)]).filter(Boolean);
    const projects = state.entities.filter(item => item.kind === 'project');
    const stored = new Map((await getAll('handles')).map(row => [row.id, row.handle]));
    entries = [];
    for (const row of selected) {
      if (await findLinkedProject(row, projects, stored, data.parentPath)) { skipped++; continue; }
      const project = validateEntity(state, {
        id: uid(), kind: 'project', title: row.name.slice(0, 200),
        folderName: row.name, folderPath: childFolderPath(data.parentPath, row.name)
      });
      entries.push({ project, handle: row.handle });
    }
    if (!entries.length) throw new Error('所选文件夹均已关联。');
    if (pendingExternal) throw new Error('另一个页面已更新数据。请取消后重新打开。');
    await saveFolderProjects(draft, entries);
  } finally {
    draft.saving = false;
    updateFolderBatchSelection();
  }
  dialog.close();
  navigate('project');
  toast(`已导入 ${entries.length} 个项目${skipped ? `，跳过 ${skipped} 个已关联目录` : ''}。`);
}

function showProjectFolder(id) {
  page = 'project';
  selectedEntity = id;
  history.replaceState(null, '', '#item=' + encodeURIComponent(id));
  render();
  document.querySelector('#project-folder')?.focus();
}
function folderPathForm(id) {
  openForm('Windows 项目文件夹路径', `<label>完整路径<input name="folderPath" maxlength="2048" value="${esc(entity(id).folderPath)}" placeholder="D:\\Projects\\FocusOS"></label>
    <p class="section-copy">可在文件资源管理器中复制地址并粘贴到这里。</p>`, 'folder-path', id);
}
function download(value, name) {
  const url = URL.createObjectURL(new Blob([typeof value === 'string' ? value : JSON.stringify(value, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a'); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function eventForm(id = '', chosenDate = '') {
  const e = state.events.find(e => e.id === id) || {};
  openForm(id ? '编辑日程' : '新建日程', `${field('标题', 'title', e.title, 'text', true)}${field('日期', 'date', e.date || chosenDate || dateKey(), 'date', true)}${field('时间（留空为全天）', 'time', e.time, 'time')}${field('地点或会议链接', 'location', e.location)}${field('提前提醒（分钟）', 'minutes', e.minutes ?? 15, 'number')}<label>说明<textarea name="notes">${esc(e.notes)}</textarea></label>`, 'event', id);
}
function noteLinkForm(id) {
  openForm('关联 Obsidian 笔记', `<label>选择笔记<select name="noteId" required>${option('', '请选择一篇笔记', '')}${notes.filter(n => !n.missing).map(n => option(n.id, `${state.vaults.find(v => v.id === n.vaultId)?.name || ''}/${n.path}`, '')).join('')}</select></label><p>移动或重命名的文件会按唯一内容匹配保留关联；无法确定时可以解除后重新关联。</p>`, 'note-link', id);
}
function milestoneForm(parent, milestoneId = '') {
  const e = entity(parent), m = e.milestones.find(m => m.id === milestoneId) || {};
  openForm(milestoneId ? '编辑里程碑' : '新建里程碑', `<input type="hidden" name="parentId" value="${parent}">${field('阶段名称', 'title', m.title, 'text', true)}${field('目标日期（可选）', 'date', m.date, 'date')}<label>权重<input name="weight" type="number" min="1" max="100" step="1" required value="${m.weight || 1}"></label>`, 'milestone', milestoneId);
}
function capture(id = '') {
  const i = state.inbox.find(item => item.id === id) || {};
  const target = i.entityId || '';
  const association = associationFields(target, i.stepId || '');
  openForm(id ? '编辑收集记录' : '快速记录',
    `${field('标题', 'title', i.title || '', 'text', true)}
     <label>内容<textarea name="notes" rows="5">${esc(i.notes || '')}</textarea></label>${categoryEditorFields(i.category || '')}${association}`,
    'capture', id, '保存记录');
}
let dashboardResize = null;
const resizeLimits=(value,min,max)=>Math.max(min,Math.min(max,value));
app.addEventListener('pointerdown',event=>{
  const handle=event.target.closest('[data-dashboard-resize]');
  if(!handle||!dashboardEditing||page!=='home'||event.button!==0)return;
  const shell=handle.closest('.wb-widget-shell');
  const grid=shell?.closest('.wb-smart-grid');
  if(!grid)return;
  const id=handle.dataset.dashboardResize;
  const cfg=dashboardConfig(state);
  const columns=window.innerWidth<=970?6:12;
  const gap=parseFloat(getComputedStyle(grid).columnGap)||14;
  const unit=(grid.clientWidth-gap*(columns-1))/columns+gap;
  dashboardResize={
    id,pointerId:event.pointerId,handle,shell,
    startX:event.clientX,startY:event.clientY,
    columns:cfg.widths[id]||6,
    height:cfg.heights[id]||0,
    initialHeight:Math.round(shell.getBoundingClientRect().height),
    unit,changed:false
  };
  handle.setPointerCapture(event.pointerId);
  shell.classList.add('wb-resizing');
  event.preventDefault();
});
app.addEventListener('pointermove',event=>{
  const drag=dashboardResize;
  if(!drag||event.pointerId!==drag.pointerId)return;
  const changeX=event.clientX-drag.startX,changeY=event.clientY-drag.startY;
  const columns=resizeLimits(drag.columns+Math.round(changeX/drag.unit),3,12);
  const height=Math.abs(changeY)>8?resizeLimits(Math.round((drag.initialHeight+changeY)/20)*20,140,900):drag.height;
  drag.nextColumns=columns;
  drag.nextHeight=height;
  drag.changed=drag.changed||columns!==drag.columns||height!==drag.height;
  drag.shell.style.setProperty('--wb-cols',columns);
  drag.shell.style.setProperty('--wb-height',height?height+'px':'auto');
  event.preventDefault();
});
function finishDashboardResize(event){
  const drag=dashboardResize;
  if(!drag||event.pointerId!==drag.pointerId)return;
  dashboardResize=null;
  drag.shell.classList.remove('wb-resizing');
  if(drag.handle.hasPointerCapture(event.pointerId))drag.handle.releasePointerCapture(event.pointerId);
  if(!drag.changed)return;
  try{
    const cfg=dashboardConfig(state);
    const widths={...cfg.widths,[drag.id]:drag.nextColumns};
    const heights={...cfg.heights};
    if(drag.nextHeight)heights[drag.id]=drag.nextHeight;
    else delete heights[drag.id];
    beginHistory('调整模块尺寸');
    if(!save(updateDashboard(state,{widths,heights})))throw Error(storageError);
    refreshDashboardLayout();
  }catch(error){toast(error.message);refreshDashboardLayout();}
}
app.addEventListener('pointerup',finishDashboardResize);
app.addEventListener('pointercancel',finishDashboardResize);
app.addEventListener('dragstart', event => {
  const module=dashboardEditing && page==='home' ? event.target.closest('[data-dashboard-drag]') : null;
  if (!module || !event.dataTransfer) return;
  dashboardDragged=module.dataset.dashboardDrag;
  event.dataTransfer.effectAllowed='move';
  event.dataTransfer.setData('text/plain',dashboardDragged);
});
app.addEventListener('dragover', event => {
  if(!dashboardDragged || !dashboardEditing || page!=='home' || !event.dataTransfer)return;
  const target=event.target.closest('[data-dashboard-drop]');
  if(!target)return;
  event.preventDefault();
  event.dataTransfer.dropEffect='move';
  for(const row of app.querySelectorAll('.wb-drop-over'))row.classList.remove('wb-drop-over');
  target.classList.add('wb-drop-over');
});
app.addEventListener('dragend', () => {
  dashboardDragged='';
  for(const row of app.querySelectorAll('.wb-drop-over'))row.classList.remove('wb-drop-over');
});
app.addEventListener('drop', event => {
  if(!dashboardDragged || !dashboardEditing || page!=='home')return;
  const target=event.target.closest('[data-dashboard-drop]');
  if(!target)return;
  event.preventDefault();
  const source=dashboardDragged;dashboardDragged='';
  for(const row of app.querySelectorAll('.wb-drop-over'))row.classList.remove('wb-drop-over');
  try {
    const after=event.clientY>target.getBoundingClientRect().top+target.getBoundingClientRect().height/2;
    beginHistory('移动首页模块');
    if(!save(reorderDashboard(state,source,target.dataset.dashboardDrop,after)))throw Error(storageError);
    refreshDashboardLayout();
  }catch(error){toast(error.message);}
});
app.addEventListener('dragstart', event => {
  const item = event.target.closest('[data-drag-task]');
  if (!item || !event.dataTransfer) return;
  draggedTask = item.dataset.dragTask;
  event.dataTransfer.effectAllowed = 'move';
  event.dataTransfer.setData('text/plain', draggedTask);
});
app.addEventListener('dragover', event => {
  const column = event.target.closest('[data-daily-column]');
  if (!draggedTask || !column || !event.dataTransfer) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = 'move';
  highlightDrop(column);
});
app.addEventListener('dragleave', event => {
  if (dropColumn && !dropColumn.contains(event.relatedTarget)) highlightDrop();
});
app.addEventListener('dragend', clearDailyDrag);
app.addEventListener('drop', event => {
  const column = event.target.closest('[data-daily-column]');
  if (!draggedTask || !column) return;
  event.preventDefault();
  const id = draggedTask;
  clearDailyDrag();
  try { beginHistory('移动看板任务');saveDailyMove(id, column.dataset.dailyColumn); }
  catch (error) { toast(error.message);historyContext=null; }
});
app.addEventListener('click', async event => {
  const el = event.target.closest('[data-action],[data-wiki]'); if (!el) return;
  const action = el.dataset.action, id = el.dataset.id;
  const directHistoryLabels={
    'guide-finish':'完成周期规划','defer':'推迟待办提醒','dashboard-toggle':'调整首页模块',
    'dashboard-reset':'重置工作台布局','dashboard-move':'移动工作台模块','daily-group':'修改任务分类展示',
'view-remove':'删除保存的视图',
    'notify-read':'标记通知为已读','notify-snooze':'延后通知提醒',
    'unlink-folder':'解除项目目录关联','unlink-note':'解除笔记关联','trash-restore':'恢复已删除记录',
    'reimbursement-status':'更新报销状态','reimbursement-ready':'更新报销材料状态'
  };
  if(directHistoryLabels[action])beginHistory(directHistoryLabels[action]);
  try {
    if (el.dataset.wiki) {
      const target = el.dataset.wiki.split('#')[0].replace(/\.md$/i, '');
      const current = notes.find(n => n.id === selectedNote);
      const found = notes.filter(n => !n.missing && n.vaultId === current?.vaultId && (n.path.replace(/\.md$/i, '') === target || n.title === target));
      if (found.length === 1) { selectedNote = found[0].id; render(); } else toast(found.length ? '存在重名笔记，请通过搜索选择完整路径。' : '未找到对应笔记。');
    } else if (action === 'nav') navigate(id);
    else if(action==='history-undo'||action==='history-redo'){
      const direction=action==='history-undo'?'undo':'redo';
      historyContext=null;
      const previous=journal.peek(direction,state);
      if(!previous)throw Error('没有可以处理的操作。');
      if(!save(validateState(previous.state)))throw Error(storageError);
      journal.complete(direction);
      if(selectedEntity&&!entity(selectedEntity))selectedEntity='';
      render();
      toast((direction==='undo'?'已撤销：':'已重做：')+previous.label);
    }
    else if(action==='plan-summary'){
      if(!['all','done','open'].includes(id))throw Error('任务筛选条件无效。');
      planMetricFilter=id;resetBulkSelection();render();
    }
    else if(action==='task-view-mode'){
      const [kind,view]=id.split('|');
      beginHistory('切换任务展示方式');
      if(!save(saveTaskDisplay(state,{kind:'view',key:kind,value:view})))throw Error(storageError);
      render();
    }
    else if(action==='task-colors-reset'){
      beginHistory('恢复任务颜色');
      if(!save(saveTaskDisplay(state,{kind:'reset-colors'})))throw Error(storageError);
      render();
    }
    else if(action==='software-new')softwareProjectForm();
    else if(action==='software-edit')softwareProjectForm(id);
    else if(action==='software-open'){
      selectedSoftware=id;softwareSection='overview';softwareTimelineOpen=false;
      page='software';selectedEntity='';render();void loadSoftwareHistory(id);
    }
    else if(action==='software-back'){
      selectedSoftware='';softwareSection='overview';softwareTimelineOpen=false;render();
      loadSoftwareOverviewHistories();
    }
    else if(action==='software-section'){
      softwareSection=id;softwareTimelineOpen=false;render();
    }
    else if(action==='software-feature-new')softwareFeatureForm();
    else if(action==='software-feature-edit')softwareFeatureForm(id);
    else if(action==='software-feature-status'){
      const [softwareId,featureId,status]=id.split('|');
      beginHistory('调整开发需求状态');
      if(!save(saveSoftwareFeature(state,softwareId,{id:featureId,status})))throw Error(storageError);
      render();
    }
    else if(action==='software-feature-delete'){
      const software=softwareRecord(),feature=software?.features.find(x=>x.id===id);
      if(feature)confirm('删除功能需求','确认删除「'+feature.title+'」？',()=>{
        if(!save(deleteSoftwareFeature(state,software.id,id)))throw Error(storageError);
        render();
      },'确认删除');
    }
    else if(action==='software-delete'){
      const software=softwareRecord(id);
      if(software)confirm('删除软件记录','将「'+software.title+'」移入回收站？',()=>{
        selectedSoftware='';softwareTimelineOpen=false;
        deleteRecords('softwareProjects',[id]);
      },'移入回收站');
    }
    else if(action==='software-timeline-open'){
      softwareTimelineOpen=true;softwareHistoryMode='timeline';render();
      void loadSoftwareHistory(selectedSoftware);
    }
    else if(action==='software-timeline-back'){softwareTimelineOpen=false;render();}
    else if(action==='software-history-refresh')await loadSoftwareHistory(id,true);
    else if(action==='software-range'){
      softwareRange=id;render();void loadSoftwareHistory(selectedSoftware);
    }
    else if(action==='software-history-mode'){softwareHistoryMode=id;render();}
    else if(action==='software-summary-edit')softwareSummaryForm();
    else if(action==='software-summary-reset'){
      const {from,to}=softwarePeriod(),record=softwareRecord();
      beginHistory('恢复自动生成的开发总结');
      const next={...state,softwareProjects:state.softwareProjects.map(x=>x.id===record.id?
        {...x,summaries:x.summaries.filter(z=>z.from!==from||z.to!==to)}:x)};
      if(!save(next))throw Error(storageError);render();
    }
    else if(action==='reminder-settings'){
      const [kind,recordId,stepId='']=id.split('|');
      deadlineRemindersForm(kind,recordId,stepId);
    }
    else if(action==='experiment-new')experimentTemplatePicker(id||'');
    else if(action==='experiment-template-use'){
      const [templateId,projectId='']=id.split('|');
      if(dialog.open)dialog.close();
      experimentForm('',projectId,templateId==='blank'?'':templateId);
    }
    else if(action==='experiment-edit')experimentForm(id);
    else if(action==='experiment-template-new')experimentTemplateForm();
    else if(action==='experiment-template-edit')experimentTemplateForm(id);
    else if(action==='experiment-template-delete'){
      const t=customExperimentTemplates(state).find(x=>x.id===id);
      if(t)confirm('删除科研实验模板','删除模板「'+t.name+'」？已有实验记录及自定义字段仍然保留。',()=>{
        if(!save(deleteCustomTemplate(state,id)))throw Error(storageError);
        render();toast('实验模板已删除');
      },'确认删除');
    }
    else if(action==='experiment-delete'){
      const record=(state.experiments||[]).find(item=>item.id===id);
      if(record)confirm('删除实验记录','将「'+record.title+'」移入回收站？',
        ()=>deleteRecords('experiments',[id]),'确认删除');
    }
    else if(action==='obsidian-sync-select'){
      if(!window.showDirectoryPicker)throw Error('当前浏览器不支持文件夹访问，请使用 HTTPS 下的 Edge 或 Chrome。');
      const vault=await window.showDirectoryPicker({mode:'readwrite'});
      await put('handles',{id:'obsidian-sync',handle:vault});
      handles.set('obsidian-sync',vault);
      persistObsidianConfig({...obsidianConfig,vaultName:vault.name});
      obsidianStatus.error='';
      await runObsidianExport(true);
      render();
    }
    else if(action==='obsidian-sync-now'){
      await runObsidianExport(true);
    }
    else if(action==='obsidian-sync-backup'){
      if(!obsidianStatus.conflicts.length)throw Error('当前没有需要处理的同步冲突。');
      confirm('备份并继续 Obsidian 同步',
        '将先备份以下冲突文件，再用 FocusOS 当前任务内容更新同步目录中的同名文件：'+
        obsidianStatus.conflicts.join('、')+'。请确认已检查需要保留的修改内容。',
        async()=>{await runObsidianExport(true,true);},'备份并同步');
    }

    else if (action === 'workspace-connect') openForm('连接同步服务器', `${field('服务地址', 'address', services.address || location.origin, 'url', true)}${field('同步口令', 'token', '', 'password', true)}`, 'workspace-connect', '', '连接并同步');
    else if (action === 'workspace-sync') await services.runSync();
    else if (action === 'workspace-disconnect') services.disconnect();
    else if (action === 'workspace-choice') await services.runSync({ preference: id });
    else if (action === 'workspace-restore') confirm('恢复同步版本', '此操作会将选中的历史版本发布到其他设备。恢复前会备份当前本机数据。', () => {
      setTimeout(() => void services.runSync({ restore: Number(id) }), 0);
    }, '恢复此版本');
    else if (action === 'desktop-toggle') await services.updateReminders(!services.desktop.enabled);
    else if (action === 'assistant-key-open') assistantKeyForm();
    else if (action === 'idea-filter') { ideaCategoryFilter=id;render(); }
    else if(action==='insight-new')insightForm('',id);
    else if(action==='insight-edit')insightForm(id);
    else if(action==='insight-delete'){
      const record=(state.insightEntries||[]).find(row=>row.id===id);
      if(record)confirm('删除感悟','将「'+record.title+'」移入回收站？',()=>deleteRecords('insightEntries',[id]),'确认删除');
    }
    else if(action==='insight-view'){
      if(!['cards','rows','timeline'].includes(id))throw Error('未知感悟展示方式。');
      beginHistory('切换感悟展示方式');
      if(!save({...state,settings:{...state.settings,insightView:id}}))throw Error(storageError);
      render();
    }
    else if(action==='insight-metric'){
      if(!['total','projects','tasks','important'].includes(id))throw Error('未知感悟筛选条件。');
      insightFilters.metric=id;
      insightFilters.important=id==='important';
      render();
    }
    else if(action==='insight-convert-task'){
      const entry=(state.insightEntries||[]).find(row=>row.id===id);
      if(!entry)throw Error('感悟记录不存在。');
      if(entry.convertedTaskId&&entity(entry.convertedTaskId)){selectedEntity=entry.convertedTaskId;render();return;}
      openForm('将感悟整理为任务',
        '<input type="hidden" name="insightId" value="'+esc(id)+'"><label>放入<select name="kind">'+
        ['month','week','day'].map(k=>option(k,labels[k],'day')).join('')+'</select></label>',
        'insight-convert');
    }
    else if(action==='insight-convert-idea'){
      const entry=(state.insightEntries||[]).find(row=>row.id===id);
      if(!entry)throw Error('感悟记录不存在。');
      if(entry.convertedIdeaId&&state.inspirations.some(i=>i.id===entry.convertedIdeaId)){
        inspirationForm(entry.convertedIdeaId);return;
      }
      const ideaId=uid();
      beginHistory('将感悟整理为灵感');
      const withIdea=saveInspiration(state,{
        id:ideaId,title:entry.title,body:entry.body,category:entry.category,entityId:entry.entityId||''
      });
      if(!save(saveInsight(withIdea,{id:entry.id,convertedIdeaId:ideaId})))throw Error(storageError);
      render();toast('已整理为灵感并保留原感悟');return;
    }
    else if (action === 'idea-new') inspirationForm('', id);
    else if (action === 'idea-edit') { save(recordVisit(state,'inspirations',id)); inspirationForm(id); }
    else if (action === 'idea-delete') {
      const idea = state.inspirations.find(row => row.id === id);
      if (idea) confirm('删除灵感', `将「${idea.title}」移入回收站？`, () => deleteRecords('inspirations', [id]), '确认删除');
    }
    else if (action === 'trash-restore') {
      const entry = state.trash.find(item => item.id === id);
      if (!entry || !save(restoreRecord(state, id))) throw new Error(storageError || '无法恢复记录。');
      render();
      (app.querySelector('[data-action="trash-restore"]') || app.querySelector('[data-action="nav"][data-id="settings"]'))?.focus();
      toast(`已恢复「${entry.record.title}」`);
    }
    else if (action === 'assistant-intent') chooseAssistantIntent(id);
    else if (action === 'assistant-open-review') chooseAssistantIntent('review', reviewKind, viewPeriod);
    else if (action === 'assistant-use-review' && assistant.result?.draft) {
      const { draft, scope, start } = assistant.result;
      reviewForm(draft, scope, start);
    }
    else if (action === 'assistant-set-reminder') assistantReminderForm(id);
    else if (action === 'assistant-apply-operations' && Array.isArray(assistant.result?.operations)) {
      const operations=assistant.result.operations;
      const preview=operations.map(op=>(entity(op.id)?.title||'')+'：'+op.action).join('、');
      confirm('应用 AI 修改','即将修改 '+operations.length+' 条内容：'+preview+'。会先保存本机版本供恢复。',async()=>{
        await saveSnapshot();
        if(!save(applyAssistantOperations(state,operations)))throw Error(storageError||'AI 修改未保存');
        assistant.result=null;render();toast('AI 修改已应用');
      },'确认修改');
    }
    else if (action === 'assistant-example') {
      assistant.question = assistantQuestions[assistant.scope];
      const question = app.querySelector('#assistant-form textarea[name="question"]');
      if (question) { question.value = assistant.question; question.focus(); }
    }

    else if(action==='reimbursement-new')reimbursementForm('',id);
    else if(action==='reimbursement-edit')reimbursementForm(id);
    else if(action==='reimbursement-open'){
      selectedReimbursement=id;selectedEntity='';page='reimbursements';render();
    }
    else if(action==='reimbursement-back'){selectedReimbursement='';page='reimbursements';render();}
    else if(action==='reimbursement-filter'){
      reimbursementStatusFilter=id;reimbursementSelected.clear();render();
    }
    else if(action==='reimbursement-bulk-toggle'){
      reimbursementBulkMode=!reimbursementBulkMode;reimbursementSelected.clear();render();
    }
    else if(action==='reimbursement-status'){
      const [recordId,status]=id.split('|');
      if(!save(saveReimbursement(state,{id:recordId,status})))throw Error(storageError);
      render();toast('报销状态已更新');
    }
    else if(action==='reimbursement-ready'){
      const row=(state.reimbursements||[]).find(e=>e.id===id);
      if(!row)throw Error('报销记录不存在。');
      if(!save(saveReimbursement(state,{id,materialsPrepared:!row.materialsPrepared})))throw Error(storageError);
      render();toast('材料准备状态已更新');
    }
    else if(action==='reimbursement-bulk-status'){
      const ids=[...reimbursementSelected].filter(key=>(state.reimbursements||[]).some(e=>e.id===key));
      if(!ids.length)throw Error('请先选择报销记录。');
      confirm('批量修改报销状态','将选中的 '+ids.length+' 项报销记录修改为「'+
        (reimbursementStatuses.find(([k])=>k===id)?.[1]||id)+'」？',()=>{
        if(!save(batchReimbursementStatus(state,ids,id)))throw Error(storageError);
        reimbursementSelected.clear();render();
      },'确认修改');
    }
    else if(action==='reimbursement-delete'||action==='reimbursement-bulk-delete'){
      const ids=action==='reimbursement-delete'?[id]:[...reimbursementSelected];
      if(!ids.length)throw Error('请先选择报销记录。');
      confirm('删除报销记录','将选中的 '+ids.length+' 项报销记录移入回收站？本地文件夹及其中材料将保留。',()=>{
        selectedReimbursement='';deleteRecords('reimbursements',ids);
        reimbursementSelected.clear();reimbursementFolderFiles.clear();
      },'确认删除');
    }
    else if(action==='reimbursement-folder')await reimbursementPickFolder(id);
    else if(action==='reimbursement-folder-files')await reimbursementReadFolder(id);
    else if(action==='reimbursement-file-open')await reimbursementOpenFile(id);
    else if(action==='reimbursement-copy-path'){
      const path=(state.reimbursements||[]).find(e=>e.id===id)?.folderPath;
      if(!path)throw Error('尚未填写本地材料文件夹路径。');
      await navigator.clipboard.writeText(path);
      toast('文件夹路径已复制');
    }
    else if(action==='reimbursement-unlink-folder'){
      const row=(state.reimbursements||[]).find(e=>e.id===id);
      if(!row)throw Error('报销记录不存在。');
      confirm('解除文件夹关联','只解除报销记录与本地文件夹的关联，原始材料会继续保留。',async()=>{
        await remove('handles','reimbursement-'+id);
        handles.delete('reimbursement-'+id);
        reimbursementFolderFiles.delete(id);
        if(!save(saveReimbursement(state,{id,folderName:'',folderPath:''})))throw Error(storageError);
        render();
      },'解除关联');
    }
    else if (action === 'new' || action?.startsWith('new-')) editEntity(id || action.slice(4));
    else if (action === 'board-new') boardTaskForm('', id);
    else if(action==='progress-add')taskProgressForm(id);
    else if(action==='progress-edit'){
      const [kind,ownerId,stepId,entryId]=id.split('|');
      taskProgressForm([kind,ownerId,stepId].join('|'),entryId);
    }
    else if(action==='progress-history'){
      const [kind,ownerId,stepId='']=id.split('|');
      const owner=kind==='board'?state.boardTasks.find(x=>x.id===ownerId):entity(ownerId);
      const row=kind==='step'?owner?.steps?.find(x=>x.id===stepId):owner;
      if(!row)throw Error('任务不存在。');
      openForm('进展历史：'+row.title,`<div class="progress-history-list">${enteredProgress(row)}${datedProgressRows(row,kind,ownerId,stepId)}</div>`,'progress-history','','关闭');
    }
    else if(action==='progress-delete'){
      const [kind,ownerId,stepId,entryId]=id.split('|');
      confirm('删除进展记录','确定删除这条任务进展记录吗？',()=>{
        if(!save(deleteTaskProgress(state,kind,ownerId,stepId,entryId)))throw Error(storageError);
        render();
      },'删除记录');
    }
    else if(action==='activity-filter'&&['all','progress','operation'].includes(id)){
      activityFilter=id;render();
    }
    else if (action === 'board-edit') { save(recordVisit(state,'boardTasks',id)); boardTaskForm(id); }
    else if (action === 'edit') editEntity(entity(id).kind, id);
    else if (action === 'detail') { activityFilter='all';save(recordVisit(state,'entities',id)); selectedEntity = id; history.replaceState(null,'','#item='+encodeURIComponent(id)); render(); }
    else if(action==='copy-link'){const url=new URL(location.href);url.hash='item='+encodeURIComponent(id);await navigator.clipboard.writeText(url.href);toast('事项链接已复制，可粘贴到 Obsidian。');}
    else if (action === 'back') { selectedEntity = '';history.replaceState(null,'',location.pathname);render(); }
    else if (action === 'child') { const e = entity(id); editEntity(kinds[kinds.indexOf(e.kind) + 1], '', id); }
    else if (action === 'prev' || action === 'next') { resetBulkSelection(); viewPeriod = shiftPeriod(page, viewPeriod, action === 'prev' ? -1 : 1); render(); }
    else if (action === 'current') { resetBulkSelection(); viewPeriod = period(page); render(); }
    else if (action === 'guide-open') { guideKind = id; guidePeriod = period(id, viewPeriod); guideStep = 0; render(); }
    else if (action === 'guide-period') { const [kind, selected] = id.split('|'); page = kind; selectedEntity = ''; viewPeriod = selected; guideKind = kind; guidePeriod = selected; guideStep = 0; render(); }
    else if (action === 'guide-next') { guideStep = Math.min(3, guideStep + 1); render(); }
    else if (action === 'guide-prev') { guideStep = Math.max(0, guideStep - 1); render(); }
    else if (action === 'guide-close') { guideKind = ''; render(); }
    else if (action === 'guide-finish') { finishPlanning(state, guideKind, guidePeriod); guideKind = ''; commit('本期规划已保存'); }
    else if (action === 'review-kind') { reviewKind = id; viewPeriod = period(id); render(); }
    else if (action === 'review-period') { const [kind, selected] = id.split('|'); reviewKind = kind; viewPeriod = selected; page = 'review'; selectedEntity = ''; render(); }
    else if (action === 'review-edit') reviewForm();
    else if (action === 'archive-view') { archiveView = !archiveView; resetBulkSelection(); statusFilter = 'all'; render(); }
    else if (action === 'reset-filter') { resetBulkSelection(); query = ''; statusFilter = 'all'; priorityFilter = 'all'; parentFilter = ''; categoryFilter = ''; render(); }
    else if (action === 'pause') pauseForm(id);
    else if (action === 'resume') resumeForm(id);
    else if (action === 'defer') { deferReview(state, id); commit('下个规划周期再提醒'); }
    else if (action === 'review-date') openForm('修改待办提醒日期', field('提醒日期', 'date', entity(id).reviewAt, 'date', true), 'review-date', id);
    else if (action === 'archive') confirm(entity(id).archived ? '恢复归档事项' : '归档事项', '将同时处理下属事项，历史和关联信息会保留。', () => { archive(state, id, !entity(id).archived); rollForward(state); commit(); });
    else if (action === 'delete-entity') {
      const target = entity(id);
      if (!target) throw new Error('事项不存在');
      const title = target.kind === 'project' ? '删除项目' : '删除任务';
      const message = target.kind === 'day' ? '关联的看板卡片会保留。' : '下级任务会保留，已关联的本地文件会留在原目录。';
      confirm(title, `将「${target.title}」移入回收站？${message}`, () => deleteRecords('entities', [id]), '确认删除');
    }
    else if (action === 'bulk-open' || action === 'bulk-close') {
      resetBulkSelection();
      if (action === 'bulk-open') bulkScope = id;
      render();
      app.querySelector(action === 'bulk-open' ? '.bulk-tools input' : '[data-action="bulk-open"]')?.focus();
    }
    else if (action?.startsWith('other-bulk-')) {
      const type = id;
      const ids = new Set(visibleSelection('otherId', true).map(key => key.slice(type.length + 1)));
      if (!ids.size) throw new Error('请先选择记录。');
      const deleting = action === 'other-bulk-delete';
      const label = type === 'event' ? '日程' : '收集记录';
      confirm(deleting ? '批量删除' : '批量完成', `将选中的 ${ids.size} 条${label}${deleting ? '移入回收站' : '标记为已完成'}？`, () => {
        if (deleting) return deleteRecords(type === 'event' ? 'events' : 'inbox', [...ids]);
        if (!save({ ...state, events: state.events.map(item => ids.has(item.id) ? { ...item, done: true } : item) })) {
          throw new Error(storageError || '保存失败');
        }
        otherSelected.clear();
        render();
      }, deleting ? '确认删除' : '确认完成');
    }
    else if (action?.startsWith('board-bulk-')) {
      const ids = visibleSelection('boardBulkId', true);
      if (!ids.length) throw new Error('请先选择看板任务。');
      const stage = action.slice('board-bulk-'.length);
      const deleting = stage === 'delete';
      confirm(deleting ? '批量删除看板任务' : '更改看板状态', `将选中的 ${ids.length} 张看板卡片${deleting ? '移入回收站' : '移至所选状态'}？`, () => {
        if (deleting) return deleteRecords('boardTasks', ids);
        let next = state;
        for (const taskId of ids) next = moveBoardTask(next, taskId, stage);
        if (!save(next)) throw new Error(storageError || '保存失败');
        boardSelected.clear();
        render();
      }, deleting ? '确认删除' : '确认更改');
    }
    else if (action?.startsWith('bulk-')) {
      const ids = visibleSelection('bulkId', true);
      if (!ids.length) throw new Error('请先选择事项。');
      const operation = action.slice(5);
      if (operation === 'delete') {
        confirm('批量删除', `将选中的 ${ids.length} 项移入回收站？下级任务、看板卡片和本地文件会保留。`,
          () => deleteRecords('entities', ids), '确认删除');
        return;
      }
      const label = { archive: '归档', restore: '取消归档', done: '完成', pause: '暂缓' }[operation];
      const descendantsText = operation === 'done' ? '' : '符合条件的下级事项也会一起处理。';
      confirm('批量' + label, `对选中的 ${ids.length} 项执行${label}？${descendantsText}`, () => {
        const next = structuredClone(state);
        for (const item of next.entities.filter(item => ids.includes(item.id))) {
          if (operation === 'archive' || operation === 'restore') archive(next, item.id, operation === 'archive');
          else if (operation === 'done' && item.status === 'active') setDone(next, item.id, true);
          else if (operation === 'pause' && item.status === 'active') suspend(next, item.id);
        }
        if (operation === 'restore') rollForward(next);
        if (!save(next)) throw new Error(storageError || '保存失败');
        bulkSelected.clear();
        render();
      }, '确认' + label);
    }
    else if (action === 'capture' || action === 'capture-edit') capture(id);
    else if(action==='shopping-new')shoppingItemForm('',id);
    else if(action==='shopping-edit')shoppingItemForm(id);
    else if(action==='shopping-convert'){
      const source=(state.shoppingItems||[]).find(row=>row.id===id);
      if(!source)throw Error('购物物品不存在。');
      if(source.entityId&&entity(source.entityId)){selectedEntity=source.entityId;render();return;}
      openForm('整理为规划事项',
        `<input type="hidden" name="shoppingId" value="${esc(id)}">
        <label>放入<select name="kind">${kinds.map(k=>option(k,labels[k],'day')).join('')}</select></label>`,
        'shopping-convert');
    }
    else if(action==='shopping-related'){shoppingTaskFilter=id;page='shopping';selectedEntity='';render();}
    else if(action==='shopping-task-clear'){shoppingTaskFilter='';render();}
    else if(action==='shopping-status'){shoppingStatusFilter=id;shoppingSelected.clear();render();}
    else if(action==='shopping-category'){shoppingCategoryFilter=id;shoppingSelected.clear();render();}
    else if(action==='shopping-group-toggle'){shoppingGrouped=!shoppingGrouped;render();}
    else if(action==='shopping-view'){
      beginHistory('切换购物清单展示');
      if(!save({...state,settings:{...state.settings,shoppingView:id==='rows'?'rows':'cards'}}))throw Error(storageError);
      render();
    }
    else if(action==='shopping-bulk-toggle'){shoppingBulkMode=!shoppingBulkMode;shoppingSelected.clear();render();}
    else if(action==='shopping-delete')confirm('删除购物物品','将此物品移入回收站？',()=>{
      beginHistory('删除购物物品');
      if(!save(moveToTrash(state,'shoppingItems',[id])))throw Error(storageError);
      shoppingSelected.delete(id);render();
    },'确认删除');
    else if(action==='shopping-bulk-category'){
      if(!shoppingSelected.size)throw Error('请先选择购物物品。');
      openForm('批量修改购物分类',categoryEditorFields(''),'shopping-category','','保存分类');
    }
    else if(['shopping-bulk-done','shopping-bulk-open','shopping-bulk-delete'].includes(action)){
      const ids=[...shoppingSelected].filter(itemId=>(state.shoppingItems||[]).some(row=>row.id===itemId));
      if(!ids.length)throw Error('请先选择购物物品。');
      const removing=action==='shopping-bulk-delete';
      confirm(removing?'批量删除购物物品':'批量更新购买状态',
        removing?'将选中的 '+ids.length+' 项物品移入回收站？':'更新选中的 '+ids.length+' 项物品状态？',()=>{
        beginHistory(removing?'删除购物物品':'批量更新购买状态');
        const next=removing?moveToTrash(state,'shoppingItems',ids):
          setShoppingPurchased(state,ids,action==='shopping-bulk-done');
        if(!save(next))throw Error(storageError);
        shoppingSelected.clear();render();
      },'确认操作');
    }
    else if (action === 'inbox-filter') { inboxCategoryFilter=id; render(); }
    else if (action === 'inbox-delete') confirm('删除收集记录', '将这条收集记录移入回收站？', () => deleteRecords('inbox', [id]), '确认删除');
    else if (action === 'inbox-convert') openForm('整理为规划事项', `<input type="hidden" name="inboxId" value="${id}"><label>放入<select name="kind">${kinds.map(k => option(k, labels[k], 'day')).join('')}</select></label>`, 'convert');
    else if (action === 'dashboard-config') { dashboardEditing = !dashboardEditing; render(); if(dashboardEditing)app.querySelector('.wb-editor-header [data-action="dashboard-config"]')?.focus(); else app.querySelector('.wb-settings-trigger')?.focus(); }
    else if (action === 'dashboard-toggle') {
      const cfg=dashboardConfig(state);
      if(!cfg.order.includes(id))throw Error('所选模块不存在');
      const hasContent=dashboardWidgets.some(([wid])=>dashboardWidgetData(wid).length>0);
      const visible=!cfg.hidden.includes(id)&&(id==='reimbursements'?cfg.pinned.includes(id):
        cfg.showEmpty||cfg.pinned.includes(id)||(id==='today'&&hasContent)||dashboardWidgetData(id).length>0);
      const hidden=visible?[...cfg.hidden,id]:cfg.hidden.filter(item=>item!==id);
      const pinned=visible?cfg.pinned.filter(item=>item!==id):[...new Set([...cfg.pinned,id])];
      if(!save(updateDashboard(state,{hidden,pinned})))throw Error(storageError);
      refreshDashboardLayout();
    }
    else if (action === 'dashboard-reset') { if(!save(updateDashboard(state,{order:[...defaultDashboard],hidden:[],pinned:[],widths:{},heights:{},showEmpty:false,limit:5})))throw Error(storageError);refreshDashboardLayout(); }
    else if (action === 'dashboard-move') { const [wid,delta]=id.split('|'); const cfg=dashboardConfig(state),order=[...cfg.order],at=order.indexOf(wid),next=at+Number(delta);if(at>=0&&next>=0&&next<order.length){[order[at],order[next]]=[order[next],order[at]];if(!save(updateDashboard(state,{order})))throw Error(storageError);refreshDashboardLayout();} }
    else if (action === 'global-group') {globalBoardGrouping=id;render();}
    else if (action === 'notify-read'||action === 'notify-snooze') {commitNotification(id,action==='notify-read'?'read':'snooze');}
    else if (action === 'view-save') openForm('保存当前视图',field('视图名称','name','', 'text',true),'save-view');
    else if (action === 'view-open') openSavedView(id);
    else if (action === 'view-remove') { if(!save(removeView(state,id)))throw Error(storageError);render(); }
    else if (action === 'bulk-edit') bulkChangeForm();
    else if (action === 'task-dependencies') taskDependenciesForm(id);
    else if (action === 'command-open') showCommand();
    else if (action === 'connection-check') await checkConnections();
    else if (action === 'profile') openForm('修改显示名称', '<label>显示名称<input name="name" required maxlength="40" value="' + esc(state.settings.name || 'weiwei') + '"></label>', 'profile');
    else if (action === 'category-add') categoryAddForm();
    else if (action === 'category-remove') {
      if (['生活','科研','工作','学习','其他'].includes(id)) throw new Error('内置分类无法删除。');
      const used = [...state.entities, ...state.inspirations, ...state.inbox, ...state.boardTasks].some(row => row.category === id || row.category?.startsWith(id + '/'));
      if (used) throw new Error('请先调整引用此分类的记录，再删除分类。');
      confirm('删除分类', '将移除分类“' + id + '”及其未使用的下级分类，现有记录内容保持不变。', () => {
        const next = structuredClone(state); next.settings.categories = (next.settings.categories || []).filter(path => path !== id && !path.startsWith(id + '/'));
        if (!save(next)) throw new Error(storageError); render();
      }, '确认删除');
    }
    else if (action === 'obsidian-import') openTaskImport();
    else if (action === 'folder-project-new') newFolderProjectForm();
    else if (action === 'project-directory-new') projectDirectoryForm(id);
    else if (action === 'project-material-refresh') await refreshProjectMaterials(id);
    else if (action === 'folder-batch-open') openFolderBatch();
    else if (action === 'project-folder') showProjectFolder(id);
    else if (action === 'folder') await connectFolder(id);
    else if (action === 'folder-path') folderPathForm(id);
    else if (action === 'copy-path') { const path = entity(id).folderPath; if (!path) toast('请在编辑项目时填写 Windows 完整目录路径。'); else { await navigator.clipboard.writeText(path); toast('路径已复制，可粘贴到文件资源管理器地址栏。'); } }
    else if (action === 'unlink-folder') {
      const key = `project-${id}`;
      if (handles.has(key)) { await remove('handles', key); handles.delete(key); }
      const project = entity(id);
      if (project) { project.folderName = ''; project.folderPath = ''; commit('已解除文件夹关联'); }
    }
    else if (action === 'task-step-add') taskStepForm(id);
    else if(action==='project-step-task-new'){
      const [projectId,stepId]=id.split('|');
      if(!taskStep(state,projectId,stepId)||entity(projectId)?.kind!=='project')throw Error('项目子分类不存在');
      editEntity('day','','','',projectId,stepId);
    }
    else if (action === 'task-step-child') { const [ownerId, stepId] = id.split('|'); taskStepForm(ownerId, '', stepId); }
    else if (action === 'task-step-edit') { const [ownerId, stepId] = id.split('|'); taskStepForm(ownerId, stepId); }
    else if (action === 'task-step-delete') {
      const [ownerId, stepId] = id.split('|');
      const step = taskStep(state, ownerId, stepId);
      if (step) confirm(entity(ownerId)?.kind==='project'?'删除任务子分类':'删除任务环节',
        `删除「${step.title}」及其全部下级内容？已关联的任务和记录将自动改为关联上一级子分类或所属项目。`,
          () => {
          const next=removeTaskStep(state, ownerId, stepId);
          if(entity(ownerId)?.kind==='project')log(next,ownerId,'删除任务子分类：'+step.title,'plan');
          if (!save(next)) throw new Error(storageError);
          render();
        }, '确认删除');
    }
    else if (action === 'milestone') milestoneForm(id);
    else if (action === 'edit-milestone') milestoneForm(selectedEntity, id);
    else if (action === 'delete-milestone') confirm('删除里程碑', '确认移除这个里程碑？项目进度将重新计算。', () => { entity(selectedEntity).milestones = entity(selectedEntity).milestones.filter(m => m.id !== id); commit(); });
    else if (action === 'log' || action === 'edit-log') { const old = state.logs.find(l => l.id === id); openForm(old ? '编辑日志' : '新增日志', `<label>内容<textarea name="text" rows="6" required>${esc(old?.text || '')}</textarea></label><input type="hidden" name="entityId" value="${old?.entityId || id}">`, 'log', old?.id || ''); }
    else if (action === 'delete-log') confirm('删除日志', '确认移除这条记录？', () => { state.logs = state.logs.filter(l => l.id !== id); commit(); });
    else if (action === 'calendar-day' && validDate(id)) {
      if (viewPeriod.slice(0, 7) !== id.slice(0, 7)) resetBulkSelection();
      viewPeriod = id;
      render();
      app.querySelector(`[data-action="calendar-day"][data-id="${id}"]`)?.focus();
      if (event.detail && window.matchMedia('(max-width: 950px)').matches) {
        app.querySelector('#calendar-detail-title')?.scrollIntoView({ block: 'nearest' });
      }
    }
    else if (action === 'calendar-task-new') editEntity('day','','','','','','',validDate(viewPeriod)?viewPeriod:dateKey());
    else if (action === 'event-new' || action === 'event-edit') eventForm(id, page === 'calendar' ? viewPeriod : '');
    else if (action === 'event-delete') confirm('删除日程', '将这条日程移入回收站？', () => deleteRecords('events', [id]), '确认删除');
    else if (action === 'vault-connect') await connectVault();
    else if (action === 'vault-scan') await scanVault(id);
    else if (action === 'vault-disconnect') confirm('断开 Vault', '清除当前设备的访问句柄和笔记索引，原文件不变，规划中的关联信息保留。', async () => {
      for (const n of notes.filter(n => n.vaultId === id)) await remove('notes', n.id);
      notes = notes.filter(n => n.vaultId !== id); handles.delete(`vault-${id}`); await remove('handles', `vault-${id}`);
      state.vaults = state.vaults.filter(v => v.id !== id); commit();
    });
    else if (action === 'note') { selectedNote = id; selectedEntity = '';history.replaceState(null,'',location.pathname);page = 'obsidian'; render(); }
    else if (action === 'link-note') noteLinkForm(id);
    else if (action === 'unlink-note') { state.links = state.links.filter(l => l.id !== id); commit(); }
    else if (action === 'export') download(state, `FocusOS-${dateKey()}.json`);
    else if (action === 'export-raw') download({ current: localStorage.getItem(KEY), previous: localStorage.getItem('focusos.v1') }, `FocusOS-raw-${dateKey()}.json`);
    else if (action === 'import') document.querySelector('#import-file').click();
    else if (action === 'checkpoint') { await saveSnapshot(); render(); toast('本机备份已保存'); }
    else if (action === 'restore-backup') confirm('恢复本机备份', '恢复前会保存当前数据。笔记索引和目录权限不受影响。', async () => {
      const b = backups.find(b => b.id === id); const recovered = validateState(b.state);
      await saveSnapshot();
      state = recovered; loadError = ''; rollForward(state); commit('备份已恢复');
    });
    else if (action === 'clear-notes') confirm('清除笔记索引', '只清除浏览器中的笔记缓存，之后可重新扫描。不会修改原文件。', async () => { for (const n of notes) await remove('notes', n.id); notes = []; commit(); });
    else if (action === 'notification') { if (!('Notification' in window)) toast('此浏览器不支持系统通知。'); else toast(await Notification.requestPermission() === 'granted' ? '通知已启用，请保持页面打开。' : '系统通知未开启，页面内提醒仍可使用。'); }
  } catch (error) { toast(error.message); }
  finally { historyContext=null; }
});
form.addEventListener('click', event => {
  const action = event.target.closest('[data-action]')?.dataset.action;
  if(mode==='board-task'&&action==='reimbursement-new'){
    const relation=event.target.closest('[data-action]').dataset.id;
    dialog.close();reimbursementForm('',relation);return;
  }
  if(mode==='board-task'&&action==='reimbursement-open'){
    selectedReimbursement=event.target.closest('[data-action]').dataset.id;
    dialog.close();selectedEntity='';page='reimbursements';render();return;
  }
  if(mode==='reimbursement'&&action==='reimbursement-folder-pick'){
    if(pendingExternal)return;
    void reimbursementPickFolder().catch(error=>{
      if(error.name!=='AbortError')form.querySelector('#form-error').textContent=error.message;
    });
    return;
  }
  if(['task-progress','progress-history'].includes(mode)&&action==='progress-new'){
    taskProgressForm(event.target.closest('[data-action]').dataset.id);
    return;
  }
  if(['task-progress','progress-history'].includes(mode)&&action==='progress-edit'){
    const [kind,ownerId,stepId,entryId]=event.target.closest('[data-action]').dataset.id.split('|');
    taskProgressForm([kind,ownerId,stepId].join('|'),entryId);
    return;
  }
  if(['task-progress','progress-history'].includes(mode)&&action==='progress-delete'){
    const [kind,ownerId,stepId,entryId]=event.target.closest('[data-action]').dataset.id.split('|');
    confirm('删除进展记录','确定删除这条任务进展记录吗？',()=>{
      if(!save(deleteTaskProgress(state,kind,ownerId,stepId,entryId)))throw Error(storageError);
      render();
    },'删除记录');
    return;
  }
  if(mode==='template-picker'&&action==='experiment-template-use'){
    const [templateId,projectId='']=event.target.closest('[data-action]').dataset.id.split('|');
    dialog.close();experimentForm('',projectId,templateId==='blank'?'':templateId);
    return;
  }
  if(['deadline-reminders','entity','board-task','task-step','reimbursement'].includes(mode)&&action==='reminder-add'){
    const list=form.querySelector('#task-reminder-list');
    if(list.querySelectorAll('input[name="reminders"]').length>=20){form.querySelector('#form-error').textContent='每项任务最多设置 20 次提醒。';return;}
    list.insertAdjacentHTML('beforeend',reminderInput());
    list.lastElementChild.querySelector('input').focus();
  }
  if(['deadline-reminders','entity','board-task','task-step','reimbursement'].includes(mode)&&action==='reminder-remove')event.target.closest('.reminder-date-row')?.remove();
  if (!pendingExternal && ['capture', 'inspiration'].includes(mode) && action === 'association-select') {
    form.elements.stepId.value = event.target.closest('[data-action]').dataset.id;
    renderAssociationExplorer();
  }
  if (!pendingExternal && ['capture', 'inspiration'].includes(mode) && action === 'association-add') {
    try {
      const ownerId = form.elements.entityId.value, parentId = form.elements.stepId.value;
      const title = form.elements.newStep?.value.trim() || '';
      associationDraft = saveTaskStep(associationDraft, ownerId, { title, parentId });
      form.elements.stepId.value = associationDraft.entities.find(item => item.id === ownerId).steps.at(-1).id;
      renderAssociationExplorer();
      form.querySelector('#form-error').textContent = '';
    } catch (error) { form.querySelector('#form-error').textContent = error.message; }
  }
  if (action === 'close' && !formSaveInProgress()) dialog.close();
  if (action === 'assistant-key-remove' && !pendingExternal && mode === 'assistant-key') {
    const provider = form.elements.keyProvider.value;
    const choice = assistant.configuration?.providers.find(item => item.id === provider && item.savedLocally);
    if (choice) confirm('移除本机密钥', `移除本机保存的 ${choice.label} 密钥？`,
      () => updateAssistantKey(provider, null), '移除密钥');
  }
  if (action === 'pick-new-project-folder' && !pendingExternal && !projectFolderDraft.saving) void pickNewProjectFolder();
  if (action === 'pick-project-creation-parent' && !pendingExternal) void pickProjectCreationParent();
  if (action === 'pick-project-parent' && !pendingExternal) void chooseProjectParent();
  if (action === 'pick-diary' && !pendingExternal) {
    const error = form.querySelector('#form-error');
    error.textContent = '';
    void loadTaskPreview(true).catch(failure => {
      if (failure.name !== 'AbortError' && dialog.open && mode === 'obsidian-source') error.textContent = failure.message;
    });
  }
  if (action === 'obsidian-source' && !pendingExternal) openTaskImport();
  if (action === 'board-delete' && !pendingExternal) deleteBoardTask(event.target.closest('[data-action]').dataset.id);
});
form.addEventListener('change', event => {
  const input = event.target;
  if(input.matches('[data-category-picker]')){
    const categoryInput=form.elements.category;
    const customField=form.querySelector('.category-custom-field');
    const custom=input.value==='__custom__';
    if(customField)customField.hidden=!custom;
    if(categoryInput){
      categoryInput.value=custom?'':input.value;
      categoryInput.dispatchEvent(new Event('input',{bubbles:true}));
      if(custom)categoryInput.focus();
    }
    return;
  }
  if(mode==='reimbursement'&&input.name==='projectId')refreshReimbursementChoices('project');
  if(mode==='reimbursement'&&input.name==='taskLink'){
    const selected=reimbursementTaskChoices().find(x=>x.id===input.value);
    if(selected?.projectId &&form.elements.projectId.value!==selected.projectId){
      form.elements.projectId.value=selected.projectId;
      refreshReimbursementChoices();
    }
  }
  if (mode === 'entity' && input.name === 'projectStorageMode') updateProjectCreationControls();
  if ((mode==='entity'&&['projectId','parentId'].includes(input.name))||
      (mode==='board-task'&&['projectId','dailyTaskId'].includes(input.name)))refreshProjectStepSelect();
  if (['capture', 'inspiration'].includes(mode) && input.name === 'entityId') {
    form.elements.stepId.value = '';
    renderAssociationExplorer();
  }
  if (mode === 'assistant-key' && input.name === 'keyProvider') {
    form.elements.apiKey.value = '';
    form.querySelector('[data-action="assistant-key-remove"]').hidden =
      !assistant.configuration?.providers.some(item => item.id === input.value && item.savedLocally);
  }
  if (mode === 'board-task' && input.name === 'stage') {
    const followUp = form.querySelector('#board-follow-up-fields');
    followUp.hidden = followUp.disabled = input.value !== 'waiting';
  }
  if (mode === 'board-task' && input.name === 'dailyTaskId') {
    form.querySelector('#board-link-summary').textContent = boardLinkSummary(input.value);
  }
  if (input.id === 'select-project-folders' || input.name === 'folderIndex') {
    updateFolderBatchSelection(input.id === 'select-project-folders');
    return;
  }
  const group = input.dataset.selectImport || input.dataset.importGroup;
  if (!group) return;
  const rows = [...form.querySelectorAll(`[data-import-group="${group}"]`)];
  if (input.dataset.selectImport) {
    for (const row of rows) row.checked = input.checked;
    input.indeterminate = false;
  } else {
    const toggle = form.querySelector(`[data-select-import="${group}"]`);
    const count = rows.filter(row => row.checked).length;
    toggle.checked = count === rows.length;
    toggle.indeterminate = count > 0 && count < rows.length;
  }
});
form.addEventListener('submit', async event => {
  event.preventDefault(); const data = Object.fromEntries(new FormData(form)), values = new FormData(form);
  if(pendingExternal){document.querySelector('#form-error').textContent='另一个页面已更新数据。请先取消并重新打开编辑，以使用最新内容。';return;}
  try {
    if(mode!=='assistant-key'&&mode!=='workspace-connect'&&mode!=='convert'&&mode!=='obsidian-source'&&mode!=='obsidian-preview'&&mode!=='template-picker'){
      const descriptions={reimbursement:'保存报销记录',entity:'保存项目或任务', 'task-step':'保存任务环节', 'board-task':'保存看板任务',
        experiment:'保存科研实验','experiment-template':'保存实验模板','deadline-reminders':'修改截止日期与提醒',
        'bulk-change':'批量修改任务'};
      beginHistory(mode==='confirm'?(confirmLabel||'确认操作'):(descriptions[mode]||'保存：'+mode));
    }
    if(mode==='insight'){
      const record={
        id:editing||uid(),title:data.title,body:data.body,
        category:data.category||'',date:data.date,
        tags:String(data.tags||'').split(/[,，]/).map(tag=>tag.trim()).filter(Boolean),
        important:data.important==='important',entityId:data.entityId||'',
        relatedIds:values.getAll('relatedIds').filter(id=>id!==data.entityId)
      };
      if(!save(saveInsight(state,record)))throw Error(storageError);
      dialog.close();render();toast('感悟已保存');return;
    }
    if(mode==='shopping-item'){
      const next=saveShoppingItem(state,{id:editing||uid(),title:data.title,category:data.category||'',quantity:data.quantity,
        unit:data.unit,notes:data.notes||'',url:data.url||'',entityId:data.entityId||''});
      if(!save(next))throw Error(storageError);
      dialog.close();render();toast('购物物品已保存');return;
    }
    if(mode==='shopping-category'){
      const ids=[...shoppingSelected].filter(id=>(state.shoppingItems||[]).some(row=>row.id===id));
      if(!ids.length)throw Error('请先选择购物物品。');
      if(!save(changeShoppingCategory(state,ids,data.category||'')))throw Error(storageError);
      shoppingSelected.clear();dialog.close();render();toast('分类已更新');return;
    }
    if(mode==='software-project'){
      const id=editing||uid();
      const next=saveSoftwareProject(state,{
        id,title:data.title,description:data.description,status:data.status,
        repository:data.repository,branch:data.branch,projectId:data.projectId||''
      });
      if(!save(next))throw Error(storageError);
      dialog.close();selectedSoftware=id;
      softwareSection='overview';softwareTimelineOpen=false;page='software';
      render();void loadSoftwareHistory(id);return;
    }
    if(mode==='software-feature'){
      const software=softwareRecord();
      const commits=String(data.commits||'').split(/[,，\s]+/).map(x=>x.trim()).filter(Boolean);
      const next=saveSoftwareFeature(state,software.id,{
        id:editing||uid(),title:data.title,description:data.description,
        status:data.status,priority:data.priority,taskRef:data.taskRef||'',
        commits,notes:data.notes
      });
      if(!save(next))throw Error(storageError);
      dialog.close();softwareSection=data.status;render();return;
    }
    if(mode==='software-summary'){
      const next=saveSoftwareSummary(state,selectedSoftware,
        {from:data.from,to:data.to,text:data.text});
      if(!save(next))throw Error(storageError);
      dialog.close();softwareHistoryMode='summary';render();return;
    }
    if(mode==='reimbursement'){
      const [kind,taskId='']=String(data.taskLink||'').split(':');
      const existing=(state.reimbursements||[]).find(row=>row.id===editing);
      const chosenFolder=reimbursementFolderDraft;
      const next=saveReimbursement(state,{
        id:editing||uid(),title:data.title,amount:data.amount,currency:data.currency,
        expenseDate:data.expenseDate,status:data.status,
        deadline:data.deadline,reminders:values.getAll('reminders').filter(Boolean),
        projectId:data.projectId||'',projectStepId:data.projectStepId||'',
        entityId:kind==='entity'?taskId:'',
        boardTaskId:kind==='board'?taskId:'',
        folderName:data.folderName||'',folderPath:data.folderPath||'',
        materialsPrepared:values.has('materialsPrepared'),notes:data.notes
      });
      if(!save(next))throw Error(storageError);
      const recordId=next.reimbursements.find(row=>row.id===(editing||next.reimbursements.at(-1).id)).id;
      if(chosenFolder) {
        try{
          await put('handles',{id:'reimbursement-'+recordId,handle:chosenFolder});
          handles.set('reimbursement-'+recordId,chosenFolder);
        }catch(error){toast('报销记录已保存；当前浏览器未能保存文件夹授权：'+error.message);}
      }else if(existing?.folderName&&!data.folderName){
        await remove('handles','reimbursement-'+recordId);
        handles.delete('reimbursement-'+recordId);
      }
      reimbursementFolderDraft=null;
      dialog.close();selectedEntity='';selectedReimbursement=recordId;page='reimbursements';
      render();toast('报销记录已保存');return;
    }
    if(mode==='template-picker')throw Error('请先选择一个实验模板。');
    if (mode === 'confirm') { await confirmAction?.(); dialog.close(); return; }
    if(mode==='deadline-reminders'){
      const [kind,recordId,stepId='']=editing.split('|');
      const reminders=values.getAll('reminders').filter(Boolean);
      const next=saveDeadlineReminders(state,kind,recordId,stepId,{deadline:data.deadline,reminders});
      if(!save(next))throw Error(storageError);
      dialog.close();render();toast('截止日期与提醒已保存');return;
    }
    if(mode==='progress-history'){historyContext=null;dialog.close();return;}
    if(mode==='task-progress'){
      const [kind,ownerId,stepId='',entryId='']=editing.split('|');
      const next=saveTaskProgress(state,kind,ownerId,stepId,data,entryId);
      if(!save(next))throw Error(storageError);
      dialog.close();render();toast('进展记录已保存');return;
    }
    if(mode==='experiment-template'){
      const defaults=Object.fromEntries(['objective','dataset','codeRef','parameters','results','conclusion']
        .map(key=>[key,String(data['default-'+key]||'')]));
      const customFields=String(data.customFields||'').split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
      const next=saveCustomTemplate(state,{id:editing||uid(),name:data.name,description:data.description,defaults,customFields});
      if(!save(next))throw Error(storageError);
      dialog.close();render();toast('实验模板已保存');return;
    }
    if(mode==='experiment'){
      const previous=(state.experiments||[]).find(item=>item.id===editing);
      const template=templateById(state,data.templateId);
      const extraFields=previous?.extraFields||experimentFromTemplate(template).extraFields;
      const custom=extraFields.map(row=>({...row,value:String(data['extra-'+row.id]||'')}));
      const next=saveExperiment(state,{...data,id:editing||uid(),extraFields:custom,
        completedAt:data.status==='completed'?(data.completedAt||dateKey()):''});
      if(!save(next))throw Error(storageError);
      dialog.close();render();toast('科研实验记录已保存');return;
    }
    if (mode === 'save-view') {const filters={project:page==='global-board'?globalBoardProject:parentFilter,status:statusFilter,priority:priorityFilter,category:page==='global-board'?globalBoardCategory:categoryFilter,query:page==='global-board'?globalBoardSearch:query};if(!save(saveView(state,{name:data.name,page,filters})))throw Error(storageError);dialog.close();render();return;}
    if (mode === 'bulk-change') {const ids=visibleSelection('bulkId',true); const field=data.field;const value=data[field]; if(!save(bulkChange(state,ids,{field,value})))throw Error(storageError);resetBulkSelection();dialog.close();render();return;}
    if (mode === 'task-dependencies') {if(!save(setDependencies(state,editing,values.getAll('dependsOn'))))throw Error(storageError);dialog.close();render();return;}
    if (mode === 'assistant-key') {
      const submit = form.querySelector('button[type=submit]');
      if (submit.disabled) return;
      submit.disabled = true;
      try {
        await updateAssistantKey(data.keyProvider, data.apiKey);
        dialog.close();
      } finally {
        submit.disabled = false;
      }
      return;
    }
    if (loadError) throw new Error(loadError);
    if (mode === 'board-task') {
      const id = editing || uid();
      const previous = state.boardTasks.find(task => task.id === editing);
      const stage = data.stage || previous?.stage || 'todo';
      const completedAt = stage === 'done' ? previous?.completedAt || dateKey() : '';
      const next = saveBoardTask(state, { ...data, id, stage, completedAt, reminders:values.getAll('reminders').filter(Boolean), remindAt:'' });
      if (!save(next)) throw new Error(storageError || '无法保存看板任务。');
      dialog.close();
      render();
      toast('看板任务已保存');
      return;
    }
    if (mode === 'folder-batch') { await importFolderBatch(data, values); return; }
    if (mode === 'folder-project') { await createFolderProject(data); return; }
    if (mode === 'project-directory') { await confirmCreateProjectDirectory(data, editing); return; }
    if (mode === 'obsidian-source') { await loadTaskPreview(); return; }
    if (mode === 'obsidian-preview') { saveImportedTasks(values); return; }
    if (mode === 'workspace-connect') {
      const submit = form.querySelector('button[type=submit]');
      submit.disabled = true;
      try { await services.connect(data.address, data.token); }
      finally { submit.disabled = false; }
      form.elements.token.value = '';
      dialog.close();
      render();
      return;
    }
    if (mode === 'category-add') {
      const path = normalizeCategory([data.parentCategory, data.name].filter(Boolean).join('/'));
      if (!path || path === unclassifiedCategory) throw new Error('请填写有效分类名称。');
      const next = structuredClone(state); registerCategory(next, path);
      if (!save(next)) throw new Error(storageError);
      dialog.close(); render(); toast('分类已添加'); return;
    }
    if (mode === 'profile') {
      const name = data.name.trim();
      if (!name || name.length > 40) throw new Error('请填写 1 至 40 个字符的显示名称。');
      state.settings = { ...state.settings, name };
    } else if (mode === 'folder-path') {
      entity(editing).folderPath = data.folderPath.trim();
    } else if (mode === 'entity') {
      if (data.kind === 'project' && !editing && data.projectStorageMode === 'create') {
        await confirmCreateProjectDirectory(data);
        return;
      }
      const old = entity(editing);
      const { projectStorageMode, ...record } = data;
      record.reminders=values.getAll('reminders').filter(Boolean);
      record.remindAt='';
      const manual=data.kind==='project'?(data.manualProgress===''?null:Number(data.manualProgress)):old?.progressPercent??null;
      const item = upsert(state, { ...old, ...record, id: editing || uid(),
        period: data.month ? data.month + '-01' : data.period,
        ...(data.kind==='project'?{manualProgress:manual??'',progressPercent:manual}:{}) });
      if (data.inboxId) state.inbox = state.inbox.filter(i => i.id !== data.inboxId);
      if(data.shoppingId)state=saveShoppingItem(state,{id:data.shoppingId,entityId:item.id});
      if(data.insightId)state=saveInsight(state,{id:data.insightId,convertedTaskId:item.id});
      if (item.kind !== 'day') log(state, item.id, `${old ? '更新' : '创建'}${labels[item.kind]}：${item.title}`, 'plan');
    } else if (mode === 'task-step') {
      const next = saveTaskStep(state, data.entityId, { id: editing, title: data.title, parentId: data.parentId, notes:data.notes, deadline:data.deadline||'',reminders:values.getAll('reminders').filter(Boolean) });
      if(entity(data.entityId)?.kind==='project')
        log(next,data.entityId,(editing?'更新任务子分类：':'新增任务子分类：')+data.title.trim(),'plan');
      if (!save(next)) throw new Error(storageError || '环节未保存');
      dialog.close(); render(); toast(entity(data.entityId)?.kind==='project'?'任务子分类已保存':'任务环节已保存'); return;
    } else if (mode === 'assistant-reminder') {
      const next = scheduleTaskReminder(state, editing, data.time);
      if (!save(next)) throw new Error(storageError || '无法保存提醒。');
      dialog.close();
      render();
      toast('任务提醒已保存');
      return;
    } else if (mode === 'period-review' || mode === 'assistant-review') {
      const [kind, start] = editing.split('|');
      const next = structuredClone(state);
      savePeriodReview(next, kind, start, data);
      if (!save(next)) throw new Error(storageError || '无法保存复盘。');
      dialog.close();
      if (mode === 'assistant-review') {
        reviewKind = kind;
        page = 'review';
        viewPeriod = start;
        selectedEntity = '';
      }
      render();
      toast('复盘已保存');
      return;
    }
    else if (mode === 'pause') suspend(state, editing, values.getAll('keep'));
    else if (mode === 'resume') resume(state, editing, values.getAll('resume'));
    else if (mode === 'review-date') { if (!validDate(data.date)) throw new Error('请选择有效日期'); for (const e of state.entities.filter(e => e.id === editing || e.suspendedBy === editing)) e.reviewAt = data.date; }
    else if (mode === 'inspiration') {
      const prepared = prepareAssociation(data);
      const next = saveInspiration(prepared.next, { ...data, ...prepared.relation, id: editing || uid() });
      if (!save(next)) throw new Error(storageError);
      dialog.close();
      render();
      toast('灵感已保存');
      return;
    }
    else if (mode === 'capture') {
      const prepared = prepareAssociation(data);
      state = saveInbox(prepared.next, { ...data, ...prepared.relation, id: editing || uid() });
    } else if (mode === 'convert') { dialog.close(); editEntity(data.kind, '', '', data.inboxId); return; }
    else if(mode==='insight-convert'){
      if(!['day','week','month'].includes(data.kind))throw Error('请选择有效的任务类型。');
      const entry=(state.insightEntries||[]).find(row=>row.id===data.insightId);
      if(!entry)throw Error('感悟记录不存在。');
      dialog.close();
      editEntity(data.kind,'','','','','','','',data.insightId);
      return;
    }
    else if (mode === 'shopping-convert') {
      if(!kinds.includes(data.kind))throw Error('请选择有效的任务类型。');
      if(!(state.shoppingItems||[]).some(row=>row.id===data.shoppingId))throw Error('购物物品不存在。');
      dialog.close();editEntity(data.kind,'','','','','',data.shoppingId);return;
    }
    else if (mode === 'event') {
      if (!validDate(data.date) || !data.title.trim()) throw new Error('请填写标题和有效日期');
      const minutes = Number(data.minutes); if (!Number.isInteger(minutes) || minutes < 0 || minutes > 10080) throw new Error('提醒分钟数应在 0 到 10080 之间');
      const old = state.events.find(e => e.id === editing), item = { ...old, ...data, id: editing || uid(), title: data.title.trim(), minutes, done: old?.done || false };
      const i = state.events.findIndex(e => e.id === item.id); if (i < 0) state.events.push(item); else state.events[i] = item;
    } else if (mode === 'milestone') {
      const parent = entity(data.parentId), weight = Number(data.weight);
      if (!data.title.trim() || !Number.isFinite(weight) || weight <= 0 || weight > 100 || data.date && !validDate(data.date)) throw new Error('请填写有效里程碑和权重');
      const old = parent.milestones.find(m => m.id === editing), item = { id: editing || uid(), title: data.title.trim(), date: data.date, weight, done: old?.done || false };
      const i = parent.milestones.findIndex(m => m.id === item.id); if (i < 0) parent.milestones.push(item); else parent.milestones[i] = item;
      log(state, parent.id, `更新里程碑：${item.title}`, 'milestone');
    } else if (mode === 'log') {
      if (!data.text.trim()) throw new Error('请填写进展内容');
      const old = state.logs.find(l => l.id === editing); if (old) old.text = data.text.trim(); else log(state, data.entityId, data.text.trim());
    } else if (mode === 'note-link') {
      const note = notes.find(n => n.id === data.noteId && !n.missing); if (!note) throw new Error('请选择已索引的笔记');
      if (!state.links.some(l => l.entityId === editing && l.noteId === note.id)) state.links.push({ id: uid(), entityId: editing, noteId: note.id, vaultId: note.vaultId, path: note.path });
    }
    dialog.close(); rollForward(state); commit('已保存');
  } catch (error) { historyContext=null;if (dialog.open) document.querySelector('#form-error').textContent = error.message; }
});
app.addEventListener('submit', event => {
  if(event.target.id==='obsidian-sync-settings'){
    event.preventDefault();
    const formData=new FormData(event.target);
    try{
      const enabled=event.target.elements.enabled.checked;
      const intervalMinutes=Number(formData.get('intervalMinutes'));
      if(!Number.isInteger(intervalMinutes)||intervalMinutes<1||intervalMinutes>1440)
        throw Error('同步周期必须介于 1 到 1440 分钟。');
      persistObsidianConfig({...obsidianConfig,enabled,relativePath:String(formData.get('relativePath')||''),intervalMinutes,lastAt:''});
      obsidianStatus.error='';
      render();scheduleObsidianExport();toast('Obsidian 同步设置已保存');
    }catch(error){obsidianStatus.error=error.message;render();}
  }
  else if (event.target.id === 'assistant-form') { event.preventDefault(); void askAssistant(event.target); }
  else if(event.target.id==='global-board-filters'){event.preventDefault();const values=new FormData(event.target);globalBoardSearch=String(values.get('search')||'');globalBoardProject=String(values.get('project')||'');globalBoardCategory=String(values.get('category')||'');render();}
  else if(event.target.id==='global-search'){event.preventDefault();resetBulkSelection();globalQuery=String(new FormData(event.target).get('query')).trim();page='search';selectedEntity='';render();}
  else if (event.target.id === 'filters') { event.preventDefault(); resetBulkSelection(); const data = new FormData(event.target); query = String(data.get('query')); statusFilter = String(data.get('status')); priorityFilter=String(data.get('priority')); parentFilter = String(data.get('project')); categoryFilter=String(data.get('categoryFilter')||''); render(); }
  else if (event.target.id === 'note-search') { event.preventDefault(); noteQuery = String(new FormData(event.target).get('query')); render(); }
});
const selectionFields = { bulkId: 'data-bulk-id', boardBulkId: 'data-board-bulk-id', otherId: 'data-other-id' };
function visibleSelection(field, checked = false) {
  return [...app.querySelectorAll(`input[${selectionFields[field]}]${checked ? ':checked' : ''}`)].map(input => input.dataset[field]);
}

app.addEventListener('input', event => {
  const input = event.target;
  if(page==='insights'&&input.id==='insight-search'){
    const position=input.selectionStart;
    insightFilters.search=input.value;
    render();
    const target=app.querySelector('#insight-search');
    target?.focus();target?.setSelectionRange(position,position);
    return;
  }
  if(page==='shopping'&&input.id==='shopping-search'){
    const pos=input.selectionStart;
    shoppingSearch=input.value;render();
    const next=app.querySelector('#shopping-search');
    next?.focus();next?.setSelectionRange(pos,pos);
    return;
  }
  if (input.form?.id === 'assistant-form' && ['question', 'token'].includes(input.name)) {
    assistant[input.name] = input.value;
  }
});

app.addEventListener('change', async event => {
  const el = event.target;
  if(page==='insights'&&['insight-category','insight-source','insight-from','insight-to'].includes(el.id)){
    insightFilters[{'insight-category':'category','insight-source':'source','insight-from':'from','insight-to':'to'}[el.id]]=el.value;
    render();
    return;
  }
  if(el.dataset.done||el.dataset.step||el.dataset.milestone||el.dataset.dailyStage||
     el.dataset.dashboardWidth||el.dataset.dashboardHeight)
    beginHistory('更新任务或模块状态');
  if (el.form?.id === 'assistant-form') {
    if (el.name === 'scope' && Object.hasOwn(assistantScopes, el.value) || el.name === 'date' && validDate(el.value) || el.name === 'provider') {
      assistant[el.name] = el.value;
      assistant.result = null;
      assistant.error = '';
      renderAssistant();
      app.querySelector(`#assistant-form [name="${el.name}"]`)?.focus();
    }
    return;
  }
  try {
    if(page==='shopping'&&el.hasAttribute('data-shopping-done')){
      beginHistory('更新购物状态');
      if(!save(setShoppingPurchased(state,[el.dataset.shoppingDone],el.checked)))throw Error(storageError);
      render();return;
    }
    if(page==='shopping'&&el.hasAttribute('data-shopping-select')){
      if(el.checked)shoppingSelected.add(el.dataset.shoppingSelect);
      else shoppingSelected.delete(el.dataset.shoppingSelect);
      render();return;
    }
    if(page==='shopping'&&el.hasAttribute('data-shopping-select-all')){
      for(const input of app.querySelectorAll('[data-shopping-select]')){
        if(el.checked)shoppingSelected.add(input.dataset.shoppingSelect);
        else shoppingSelected.delete(input.dataset.shoppingSelect);
      }
      render();return;
    }
    if(page==='reimbursements'&&el.hasAttribute('data-reimbursement-advance')){
      const recordId=el.dataset.reimbursementAdvance;
      const row=(state.reimbursements||[]).find(item=>item.id===recordId);
      if(!row)throw Error('报销记录不存在。');
      const status=nextReimbursementStatus(row.status);
      if(!status)return;
      beginHistory('推进报销状态');
      if(!save(saveReimbursement(state,{id:recordId,status})))throw Error(storageError);
      render();
      toast(status==='submitted'?'已标记为已提交':'已标记为已报销');
      return;
    }
    if(el.dataset.taskTypeColor||el.dataset.taskCategoryColor){
      beginHistory('修改任务展示颜色');
      const change=el.dataset.taskTypeColor?
        {kind:'type-color',key:el.dataset.taskTypeColor,value:el.value}:
        {kind:'category-color',key:el.dataset.taskCategoryColor,value:el.value};
      if(!save(saveTaskDisplay(state,change)))throw Error(storageError);
      render();return;
    }
    if(page==='software'&&el.id==='software-date-from'){
      softwareFrom=el.value;render();void loadSoftwareHistory(selectedSoftware);return;
    }
    if(page==='software'&&el.id==='software-date-to'){
      softwareTo=el.value;render();void loadSoftwareHistory(selectedSoftware);return;
    }
    if(page==='reimbursements'&&el.dataset.reimbursementSelect){
      if(el.checked)reimbursementSelected.add(el.dataset.reimbursementSelect);
      else reimbursementSelected.delete(el.dataset.reimbursementSelect);
      render();return;
    }
    if(page==='reimbursements'&&el.hasAttribute('data-reimbursement-select-all')){
      for(const checkbox of app.querySelectorAll('[data-reimbursement-select]')){
        if(el.checked)reimbursementSelected.add(checkbox.dataset.reimbursementSelect);
        else reimbursementSelected.delete(checkbox.dataset.reimbursementSelect);
      }
      render();return;
    }
    if(page==='reimbursements'&&el.id?.startsWith('reimbursement-filter-')){
      const key=el.id.slice('reimbursement-filter-'.length);
      if(key==='project')reimbursementProjectFilter=el.value;
      if(key==='search')reimbursementSearch=el.value.trim();
      if(key==='start')reimbursementDateStart=el.value;
      if(key==='end')reimbursementDateEnd=el.value;
      reimbursementSelected.clear();render();return;
    }
    if(page==='home'&&dashboardEditing&&el.dataset.dashboardWidth){
      const cfg=dashboardConfig(state);
      const widths={...cfg.widths,[el.dataset.dashboardWidth]:Number(el.value)};
      if(!save(updateDashboard(state,{widths})))throw Error(storageError);
      refreshDashboardLayout();
      return;
    }
    if(page==='home'&&dashboardEditing&&el.dataset.dashboardHeight){
      const cfg=dashboardConfig(state);
      const heights={...cfg.heights};
      if(el.value.trim())heights[el.dataset.dashboardHeight]=Number(el.value);
      else delete heights[el.dataset.dashboardHeight];
      if(!save(updateDashboard(state,{heights})))throw Error(storageError);
      refreshDashboardLayout();
      return;
    }
    if(el.id==='dashboard-show-empty'&&page==='home'){
      if(!save(updateDashboard(state,{showEmpty:el.checked})))throw Error(storageError);
      render();
      return;
    }
    if (el.id === 'dashboard-limit' && page === 'home') {
      const limit = Number(el.value);
      if (!save(updateDashboard(state,{limit}))) throw Error(storageError);
      render();
      return;
    }
    const selection = [
      ['otherId', 'otherSelectAll', otherSelected],
      ['boardBulkId', 'boardSelectAll', boardSelected],
      ['bulkId', 'selectAll', bulkSelected]
    ].find(([field, selectAll]) => field in el.dataset || selectAll in el.dataset);
    if (selection) {
      const [field, selectAll, selected] = selection;
      const single = el.dataset[field];
      for (const id of single ? [single] : visibleSelection(field)) {
        if (el.checked) selected.add(id); else selected.delete(id);
      }
      const selector = single ? `[${selectionFields[field]}="${CSS.escape(single)}"]`
        : ({ otherSelectAll: '[data-other-select-all]', boardSelectAll: '[data-board-select-all]', selectAll: '[data-select-all]' })[selectAll];
      render();
      app.querySelector(selector)?.focus();
    }
    else if(el.dataset.step){
      const e=entity(el.dataset.owner),step=e.steps.find(s=>s.id===el.dataset.step);
      step.done=el.checked;
      if(e.kind==='project')log(state,e.id,
        (step.done?'完成任务子分类：':'重新开始任务子分类：')+
        taskStepPath(state,e.id,step.id).join(' / '),'status');
      commit();
    }
    else if (el.dataset.dailyStage) saveDailyMove(el.dataset.dailyStage, el.value, true);
    else if (el.dataset.done) {
      const id = el.dataset.done;
      const next = structuredClone(state);
      setDone(next, id, el.checked);
      const saved = save(next);
      render();
      app.querySelector(`[data-done="${CSS.escape(id)}"]`)?.focus();
      if (saved) toast(el.checked ? '已标记完成' : '已取消完成');
    }
    else if (el.dataset.milestone) { const e = entity(el.dataset.parent), m = e.milestones.find(m => m.id === el.dataset.milestone); m.done = el.checked; log(state, e.id, `${m.done ? '完成' : '重新开始'}里程碑：${m.title}`, 'milestone'); commit(); }
    else if (el.dataset.eventDone) { state.events.find(e => e.id === el.dataset.eventDone).done = el.checked; commit(); }
    else if (el.id === 'day-date' && validDate(el.value)) { resetBulkSelection(); viewPeriod = el.value; render(); }
    else if (el.id === 'calendar-month' && validDate(el.value + '-01')) {
      resetBulkSelection();
      const today = dateKey();
      viewPeriod = today.startsWith(el.value) ? today : el.value + '-01';
      render();
      app.querySelector('#calendar-month')?.focus();
    }
    else if (el.id === 'review-period') { if (el.value) { viewPeriod = reviewKind === 'month' ? el.value + '-01' : period('week', el.value); render(); } }
    else if (el.id === 'import-file') {
      const file = el.files[0]; if (!file) return; if (file.size > 10 * 1024 * 1024) throw new Error('备份不能超过 10 MB');
      const imported = migrate(JSON.parse(await file.text()));
      confirm('恢复导入数据', '将保存当前数据作为本机备份，再恢复导入内容。目录权限不会随 JSON 转移。', async () => {
        await saveSnapshot();
        state = imported; loadError = ''; rollForward(state); commit('导入成功');
      });
    }
  } catch (error) { toast(error.message); }
});
function formSaveInProgress() {
  return mode === 'folder-project' && projectFolderDraft?.saving || mode === 'folder-batch' && folderBatchDraft?.saving ||
    ['assistant-key', 'workspace-connect'].includes(mode) && form.querySelector('button[type=submit]')?.disabled;
}
dialog.addEventListener('cancel', event => {
  if (formSaveInProgress()) event.preventDefault();
});
dialog.addEventListener('close',()=>{if (mode === 'assistant-key' && form.elements.apiKey) form.elements.apiKey.value = '';taskImport=null;projectFolderDraft=null;folderBatchDraft=null;reimbursementFolderDraft=null;if(pendingExternal){state=pendingExternal;pendingExternal=null;render();}services.scheduleSync();services.scheduleReminders();});
window.addEventListener('storage',event=>{
  if(event.key!==KEY||!event.newValue)return;
  try{const incoming=validateState(JSON.parse(event.newValue));if(dialog.open){pendingExternal=incoming;document.querySelector('#form-error').textContent='另一个页面已更新数据。请先取消并重新打开编辑。';}else{state=incoming;render();services.scheduleSync();services.scheduleReminders();}}catch{toast('另一个页面的数据未能加载，请先导出备份。');}
});
const notified = new Set();
function checkReminders() {
  const now = new Date();
  const tasks = dueTaskReminders(state, now);
  const events = state.events.filter(e => !e.done && new Date(`${e.date}T${e.time || '09:00'}`) - Number(e.minutes || 0) * 60000 <= now && e.date === dateKey()).map(e => ({ id: e.id, title: e.title, time: e.date + e.time }));
  const due = [...tasks, ...events,...dueReimbursementReminders(state,now)].filter(item => !notified.has(item.id + item.time));
  if (due.length) toast('到期提醒：' + due.slice(0, 3).map(item => item.title).join('、') + (due.length > 3 ? `等 ${due.length} 项` : ''));
  for (const e of due) {
    notified.add(e.id + e.time);
    if ((!services.desktop.enabled || services.desktop.error) && 'Notification' in window && Notification.permission === 'granted') try { new Notification('FocusOS 提醒', { body: e.title, tag: e.id }); } catch { /* Page reminders remain available. */ }
  }
}
let lastDay = dateKey();
function refreshDay() {
  if (loadError) return;
  const today = dateKey();
  if (today !== lastDay) { lastDay = today; rollForward(state); save(); checkpoint(); if (!dialog.open) render(); }
  checkReminders();
}
window.addEventListener('focus', () => { refreshDay(); services.scheduleSync(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) { refreshDay(); services.scheduleSync(); } });
setInterval(refreshDay, 30000);
setInterval(()=>{if(!document.hidden)scheduleObsidianExport();},60000);
setInterval(async () => {
  if (page !== 'obsidian' || busy || document.hidden) return;
  for (const v of state.vaults) if (await permission(handles.get(`vault-${v.id}`))) await scanVault(v.id, false);
}, 120000);
async function boot() {
  if (!loadError) { state=ensureFocusOSSoftware(state); rollForward(state); save(); checkpoint(); }
  const deepLink=location.hash.match(/^#item=(.*)$/);if(deepLink){const id=decodeURIComponent(deepLink[1]);if(entity(id)){selectedEntity=id;page=entity(id).kind;}}
  render();
  void services.setupDesktop();
  try {
    handles = new Map((await getAll('handles')).map(r => [r.id, r.handle])); notes = await getAll('notes');
    backups = (await getAll('backups')).sort((a, b) => b.at.localeCompare(a.at));
    obsidianStatus.ready=true;
    render();
    scheduleObsidianExport();
  } catch { localWarning = '本地文件索引存储不可用，规划仍可使用，建议导出 JSON 备份。'; render(); }
  checkReminders();
}
boot();
