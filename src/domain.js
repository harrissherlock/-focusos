import { validateProgressFields, progressSummary } from './task-progress.js';
import { validateReimbursement, reconcileReimbursementLinks } from './reimbursements.js';
import { validateSoftwareProject, reconcileSoftwareReferences } from './software-development.js';
import { validateShoppingItems } from './shopping.js';
import { validateInsights } from './insights.js';

export const defaultCategories = ['生活', '科研', '工作', '学习', '其他'];
export const unclassifiedCategory = '未分类';

export function normalizeCategory(value = '') {
  if (typeof value !== 'string') throw new Error('分类名称无效');
  const category = value.trim();
  if (!category) return '';
  const parts = category.split('/').map(part => part.trim());
  if (category.length > 120 || parts.length > 6 ||
      parts.some(part => !part || part.length > 24 || /[\\\u0000-\u001f]/u.test(part) ||
        part === '.' || part === '..')) {
    throw new Error('分类最多支持六级，每级名称为 1 至 24 个字符，使用 / 分隔。');
  }
  return parts.join('/');
}
export function registerCategory(state, raw) {
  const category = normalizeCategory(raw);
  if (!category || category === unclassifiedCategory) return state;
  state.settings ||= {};
  state.settings.categories ||= [];
  const parts = category.split('/');
  for (let i = 1; i <= parts.length; i++) {
    const path = parts.slice(0, i).join('/');
    if (!defaultCategories.includes(path) && !state.settings.categories.includes(path)) state.settings.categories.push(path);
  }
  return state;
}
export function categoryOf(state, record, visited = new Set()) {
  if (!record) return unclassifiedCategory;
  if (record.category?.trim()) return record.category.trim();
  if (visited.has(record.id)) return unclassifiedCategory;
  visited.add(record.id);
  const entities = state?.entities || [];
  for (const linked of [record.entityId, record.dailyTaskId, record.projectId, record.parentId].filter(Boolean)) {
    const parent = entities.find(item => item.id === linked);
    if (!parent) continue;
    const inherited = categoryOf(state, parent, new Set(visited));
    if (inherited !== unclassifiedCategory) return inherited;
  }
  return unclassifiedCategory;
}
export function categoryPaths(state) {
  const known = new Set(defaultCategories);
  for (const path of state?.settings?.categories || []) {
    if (typeof path === 'string' && path.trim()) known.add(path.trim());
  }
  for (const collection of ['entities', 'inbox', 'inspirations', 'boardTasks', 'shoppingItems', 'insightEntries']) {
    for (const record of state?.[collection] || []) {
      if (record.category?.trim()) known.add(record.category.trim());
    }
  }
  for (const path of [...known]) {
    const parts = path.split('/');
    for (let i = 1; i < parts.length; i++) known.add(parts.slice(0, i).join('/'));
  }
  return [
    ...defaultCategories.flatMap(root => [...known].filter(path => path === root || path.startsWith(root + '/')).sort((a, b) => a.length - b.length || a.localeCompare(b, 'zh-CN'))),
    ...[...known].filter(path => !defaultCategories.some(root => path === root || path.startsWith(root + '/')) && path !== unclassifiedCategory)
      .sort((a, b) => a.localeCompare(b, 'zh-CN')),
    unclassifiedCategory
  ];
}
export function categoryMatches(category, selected = '') {
  return !selected || category === selected || category.startsWith(selected + '/');
}
export function categoryGroups(state, records) {
  const map = new Map();
  for (const record of records) {
    const path = categoryOf(state, record), root = path.split('/')[0];
    if (!map.has(root)) map.set(root, new Map());
    const group = map.get(root);
    if (!group.has(path)) group.set(path, []);
    group.get(path).push(record);
  }
  const order = [...defaultCategories, ...[...map.keys()].filter(x => !defaultCategories.includes(x) && x !== unclassifiedCategory).sort((a,b)=>a.localeCompare(b,'zh-CN')), unclassifiedCategory];
  return order.filter(root => map.has(root)).map(root => ({
    root, count: [...map.get(root).values()].reduce((sum, list) => sum + list.length, 0),
    sections: [...map.get(root)].sort(([a], [b]) => a.localeCompare(b, 'zh-CN')).map(([path, items]) => ({ path, items }))
  }));
}

export const kinds = ['project', 'month', 'week', 'day'];
export const labels = { project: '项目', month: '月度目标', week: '每周计划', day: '每日任务' };
export const boardColumns = [
  ['todo', '待开始'], ['doing', '进行中'], ['waiting', '等待中'], ['done', '已完成']
];
const workingDailyColumns = boardColumns.slice(0, 3).map(([id]) => id);

export const uid = () => crypto.randomUUID();
export function dateKey(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function validDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s))) return false;
  const d = new Date(`${s}T12:00:00`);
  return !Number.isNaN(d.getTime()) && dateKey(d) === s;
}
export function period(kind, date = dateKey()) {
  if (!validDate(date)) throw new Error('日期无效');
  const d = new Date(`${date}T12:00:00`);
  if (kind === 'week') d.setDate(d.getDate() - (d.getDay() + 6) % 7);
  if (kind === 'month') d.setDate(1);
  return kind === 'project' ? '' : dateKey(d);
}
export function shiftPeriod(kind, value, amount = 1) {
  const d = new Date(`${value}T12:00:00`);
  if (kind === 'month') { d.setDate(1); d.setMonth(d.getMonth() + amount); }
  else d.setDate(d.getDate() + amount * (kind === 'week' ? 7 : 1));
  return period(kind, dateKey(d));
}
export function periodDistance(kind, from, to) {
  if (kind === 'month') return (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7));
  return Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86400000 / (kind === 'week' ? 7 : 1));
}
export const reviewDate = (kind, today = dateKey()) => shiftPeriod(kind === 'day' ? 'week' : 'month', period(kind === 'day' ? 'week' : 'month', today));
export function emptyState() {
  return { version: 2, entities: [], boardTasks: [], events: [], inbox: [], inspirations: [], experiments: [], experimentTemplates: [], reimbursements: [], softwareProjects: [], shoppingItems: [], insightEntries: [], trash: [], logs: [], vaults: [], links: [], periodReviews: [], planningSessions: [], settings: { name: 'weiwei', categories: [] }, legacy: null };
}
export function migrate(old, today = dateKey()) {
  if (old?.version === 2) return validateState(old);
  const s = emptyState();
  if (!old) return s;
  s.legacy = old;
  const map = { today: 'day', '短期': 'week', '中期': 'month', '长期': 'project' };
  s.entities = (old.tasks || []).map(t => {
    const kind = map[t.type] || 'day';
    return { id: String(t.id), kind, title: t.title, notes: t.notes || '', parentId: '', period: period(kind, validDate(t.date) ? t.date : today), originalPeriod: period(kind, validDate(t.date) ? t.date : today), status: t.done ? 'done' : 'active', completedAt: t.done ? today : '', createdAt: today, history: [], rollovers: 0, priority: t.priority || '一般', archived: false, noteIds: [], milestones: [], folderName: '', folderPath: '', remindAt: t.remindAt || '' };
  });
  s.inbox = (old.ideas || []).map(i => ({ id: `inbox-${i.id}`, title: i.title, notes: i.notes || '', createdAt: today }));
  return s;
}
export function children(s, id) { return s.entities.filter(e => e.parentId === id); }
export function taskStep(s, entityId, stepId) {
  return s.entities.find(item => item.id === entityId)?.steps?.find(step => step.id === stepId) || null;
}
export function taskStepRows(owner) {
  const steps = owner?.steps || [];
  const result = [], visited = new Set();
  const walk = (parentId, depth) => {
    for (const step of steps.filter(item => (item.parentId || '') === parentId)) {
      if (visited.has(step.id)) continue;
      visited.add(step.id);
      result.push({ ...step, depth });
      walk(step.id, depth + 1);
    }
  };
  walk('', 0);
  return result;
}
export function projectStepPath(state, projectId, stepId) {
  return taskStepPath(state, projectId, stepId).join(' / ');
}
export function projectStepFor(state, record) {
  if (!record?.projectStepId) return null;
  const project=record.kind==='project'?record:projectOf(state,record);
  return project?.steps?.find(step=>step.id===record.projectStepId)||null;
}
export function projectTasksInStep(state,projectId,stepId) {
  const project=state.entities.find(e=>e.id===projectId&&e.kind==='project');
  if(!project)return[];
  const descendants=new Set([stepId]);
  let size=-1;
  while(descendants.size!==size) {
    size=descendants.size;
    for(const step of project.steps||[])if(descendants.has(step.parentId))descendants.add(step.id);
  }
  return state.entities.filter(e=>e.kind!=='project'&&
    projectOf(state,e)?.id===projectId&&descendants.has(e.projectStepId));
}
export function taskStepPath(s, entityId, stepId) {
  const task = s.entities.find(item => item.id === entityId);
  if (!task || !stepId) return [];
  const result = [], visited = new Set();
  let current = taskStep(s, entityId, stepId);
  while (current && !visited.has(current.id)) {
    visited.add(current.id);
    result.unshift(current.title);
    current = current.parentId ? taskStep(s, entityId, current.parentId) : null;
  }
  return result;
}
export function saveTaskStep(s, entityId, input) {
  const owner = s.entities.find(item => item.id === entityId && kinds.includes(item.kind));
  if (!owner || owner.archived) throw new Error('请选择可编辑的任务');
  const title = String(input.title ?? '').trim();
  if (!title || title.length > 200) throw new Error('环节名称应为 1 至 200 个字符');
  const steps = owner.steps || [];
  const old = steps.find(step => step.id === input.id);
  if (input.id && !old) throw new Error('任务环节不存在');
  const id = old?.id || uid();
  const parentId = input.parentId === undefined ? (old?.parentId || '') : input.parentId;
  if (typeof parentId !== 'string' || parentId && !steps.some(step => step.id === parentId)) throw new Error('请选择有效的上级环节');
  const visited = new Set([id]);
  let next = parentId;
  while (next) {
    if (visited.has(next)) throw new Error('任务环节不能关联自身或其下级');
    visited.add(next);
    next = steps.find(step => step.id === next)?.parentId || '';
  }
  const notes = input.notes === undefined ? (old?.notes || '') : String(input.notes);
  if(notes.length>5000)throw new Error('子分类说明最多填写 5000 个字符');
  const step = { ...old, id, title, done: old?.done || false, parentId, notes,
    deadline: input.deadline ?? old?.deadline ?? '',
    reminders: input.reminders ?? old?.reminders ?? [] };
  checkTaskDates(step);
  return { ...s, entities: s.entities.map(item => item.id === entityId
    ? { ...item, steps: old ? steps.map(row => row.id === id ? step : row) : [...steps, step] }
    : item) };
}
export function removeTaskStep(s, entityId, stepId) {
  const owner = s.entities.find(item => item.id === entityId);
  const current = taskStep(s, entityId, stepId);
  if (!current) throw new Error('任务环节不存在');
  const removed = new Set([stepId]);
  let count = -1;
  while (removed.size !== count) {
    count = removed.size;
    for (const step of owner.steps || []) if (removed.has(step.parentId || '')) removed.add(step.id);
  }
  const fallback = current.parentId || '';
  const adjust = (row, relationField, phaseField) =>
    row[relationField] === entityId && removed.has(row[phaseField])
      ? { ...row, [phaseField]: fallback } : row;
  return {
    ...s,
    entities: s.entities.map(item => item.id === entityId
      ? { ...item, steps: (item.steps || []).filter(step => !removed.has(step.id)) }
      : owner.kind==='project' && removed.has(item.projectStepId) &&
          projectOf(s,item)?.id===entityId
        ? { ...adjust(item,'sourceEntityId','sourceStepId'), projectStepId:fallback }
        : adjust(item, 'sourceEntityId', 'sourceStepId')),
    boardTasks: (s.boardTasks||[]).map(row=>owner.kind==='project'&&
      removed.has(row.projectStepId)&&
      ((row.projectId||projectOf(s,s.entities.find(e=>e.id===row.dailyTaskId))?.id)===entityId)
      ? {...row,projectStepId:fallback}:row),
    inbox: s.inbox.map(row => adjust(row, 'entityId', 'stepId')),
    inspirations: s.inspirations.map(row => adjust(row, 'entityId', 'stepId')),
    reimbursements: (s.reimbursements||[]).map(row=>owner.kind==='project'&&row.projectId===entityId&&
      removed.has(row.projectStepId)?{...row,projectStepId:fallback}:row)
  };
}
export function descendants(s, id) {
  const result = [], visited = new Set([id]);
  const visit = parent => { for (const e of children(s, parent)) if (!visited.has(e.id)) { visited.add(e.id); result.push(e); visit(e.id); } };
  visit(id); return result;
}
export function projectOf(s, entity) {
  const visited = new Set();
  let e = entity;
  while (e && !visited.has(e.id)) { if (e.kind === 'project') return e; if (e.projectId) return s.entities.find(x => x.id === e.projectId && x.kind === 'project') || null; visited.add(e.id); e = s.entities.find(x => x.id === e.parentId); }
  return null;
}
export function checkTaskDates(input) {
  if (input.deadline != null && input.deadline !== '' && !validDate(input.deadline)) throw new Error('截止日期无效');
  if (input.remindAt != null && input.remindAt !== '' && (
    typeof input.remindAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d$/.test(input.remindAt) ||
    !validDate(input.remindAt.slice(0,10)))) throw new Error('提醒日期无效');
  if (input.reminders != null && (!Array.isArray(input.reminders) || input.reminders.length > 20 ||
    new Set(input.reminders).size !== input.reminders.length ||
    input.reminders.some(value => typeof value !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d$/.test(value) || !validDate(value.slice(0,10)))))
    throw new Error('提醒日期无效，每项最多 20 次');
  return input;
}
export function validateEntity(s, input, today = dateKey()) {
  const e = { priority: '一般', notes: '', parentId: '', status: 'active', archived: false, noteIds: [], milestones: [], history: [], rollovers: 0, createdAt: today, ...input };
  e.title = String(e.title || '').trim();
  if(typeof e.notes!=='string')throw new Error('说明内容无效');
  e.category = normalizeCategory(e.category || '');
  if (!e.title || e.title.length > 200 || !kinds.includes(e.kind)) throw new Error('请填写标题并选择有效类型');
  if (!['active', 'paused', 'done'].includes(e.status)) throw new Error('状态无效');
  if (e.dayStage != null && (e.kind !== 'day' || !workingDailyColumns.includes(e.dayStage))) {
    throw new Error('每日任务看板状态无效');
  }
  if (e.sourceEntityId && (e.sourceEntityId === e.id || !s.entities.some(item => item.id === e.sourceEntityId))) throw new Error('来源关联事项无效');
  if (e.sourceStepId && !taskStep(s, e.sourceEntityId, e.sourceStepId)) throw new Error('来源关联环节无效');
  if (e.steps != null) {
    if (!Array.isArray(e.steps) || new Set(e.steps.map(step => step?.id)).size !== e.steps.length ||
      e.steps.some(step => !step || typeof step.id !== 'string' || !/^[a-zA-Z0-9-]+$/.test(step.id) ||
        typeof step.title !== 'string' || !step.title.trim() || step.title.length > 200 ||
        typeof step.done !== 'boolean' || (step.parentId != null && typeof step.parentId !== 'string'))) {
      throw new Error('任务环节无效');
    }
    const lookup = new Map(e.steps.map(step => [step.id, step]));
    for (const step of e.steps) {
      let cursor = step, seen = new Set();
      while (cursor) {
        if (seen.has(cursor.id)) throw new Error('任务环节不能循环关联');
        seen.add(cursor.id);
        cursor = cursor.parentId ? lookup.get(cursor.parentId) : null;
        if (cursor === undefined) throw new Error('上级任务环节不存在');
      }
    }
  }
  if (e.steps) for (const step of e.steps) {
    checkTaskDates(step); validateProgressFields(step);
    if(step.notes!=null&&(typeof step.notes!=='string'||step.notes.length>5000))throw new Error('子分类说明无效');
  }
  validateProgressFields(e);
  if (e.projectId) {
    const project = s.entities.find(x => x.id === e.projectId && x.kind === 'project');
    if (e.kind === 'project' || !project) throw new Error('请选择有效的关联项目');
  }
  if (e.parentId) {
    const parent = s.entities.find(x => x.id === e.parentId);
    if (!parent || kinds.indexOf(parent.kind) !== kinds.indexOf(e.kind) - 1 || parent.id === e.id) throw new Error('请选择上一级关联事项');
  }
  e.projectStepId ||= '';
  if(e.projectStepId) {
    const project=projectOf(s,e);
    if(e.kind==='project'||!project||!project.steps?.some(step=>step.id===e.projectStepId))
      throw new Error('请选择所关联项目下的有效任务子分类');
  }
  e.period = e.kind === 'project' ? '' : period(e.kind, e.period || today);
  e.originalPeriod ||= e.period;
  checkTaskDates(e);
  if (e.manualProgress !== '' && e.manualProgress != null && (!Number.isFinite(Number(e.manualProgress)) || Number(e.manualProgress) < 0 || Number(e.manualProgress) > 100)) throw new Error('进度应在 0 到 100 之间');
  return e;
}
export function upsert(s, input, today = dateKey()) {
  const e = validateEntity(s, { ...input, id: input.id || uid() }, today);
  const index = s.entities.findIndex(x => x.id === e.id);
  if (index < 0) s.entities.push(e); else s.entities[index] = e;
  registerCategory(s, e.category);
  s.reimbursements=reconcileReimbursementLinks(s).reimbursements;
  s.softwareProjects=reconcileSoftwareReferences(s).softwareProjects;
  return e;
}
export function log(s, entityId, text, type = 'manual', at = new Date().toISOString()) {
  s.logs.push({ id: uid(), entityId, text, type, at });
}
export function rollForward(s, today = dateKey()) {
  let count = 0;
  for (const e of s.entities) {
    if (e.kind === 'project' || e.status !== 'active' || e.archived) continue;
    const target = period(e.kind, today);
    if (e.period >= target) continue;
    const from = e.period, steps = periodDistance(e.kind, from, target);
    e.history ||= []; e.history.push({ action: 'rollover', from, to: target, steps, at: today });
    e.rollovers = (e.rollovers || 0) + steps; e.period = target; count++;
  }
  for (const card of s.boardTasks || []) {
    if (card.stage !== 'done' && card.period < today) card.period = today;
  }
  return count;
}
export function setDone(s, id, done, today = dateKey()) {
  const e = s.entities.find(x => x.id === id); if (!e) return;
  e.status = done ? 'done' : 'active'; e.completedAt = done ? today : '';
  if (e.kind !== 'day') {
    e.history.push({ action: done ? 'complete' : 'reopen', at: today, period: e.period });
    log(s, id, done ? `完成：${e.title}` : `重新开始：${e.title}`, 'status');
  }
  if (!done) rollForward(s, today);
}
export function boardTaskContext(state, dailyTaskId) {
  const daily = state.entities.find(e => e.kind === 'day' && e.id === dailyTaskId);
  const week = daily && state.entities.find(e => e.kind === 'week' && e.id === daily.parentId);
  const month = week && state.entities.find(e => e.kind === 'month' && e.id === week.parentId);
  const project = daily ? projectOf(state, daily) : null;
  return { daily, week, month, project };
}

export function validateBoardTask(state, input) {
  if (!input || typeof input.id !== 'string' || !/^[a-zA-Z0-9-]+$/.test(input.id)) throw new Error('看板任务标识无效');
  const task = { notes: '', priority: '一般', dailyTaskId: '', stage: 'todo', completedAt: '', ...input };
  task.title = typeof task.title === 'string' ? task.title.trim() : '';
  if (!task.title || task.title.length > 200 || typeof task.notes !== 'string') throw new Error('请填写有效的任务标题和说明。');
  task.category = normalizeCategory(task.category || '');
  if (!validDate(task.period)) throw new Error('请选择有效的看板日期。');
  if (!boardColumns.some(([id]) => id === task.stage)) throw new Error('看板状态无效。');
  if (task.stage === 'done' ? !validDate(task.completedAt) : task.completedAt !== '') throw new Error('看板任务完成日期无效。');
  if (task.dailyTaskId !== '' && !boardTaskContext(state, task.dailyTaskId).daily) throw new Error('请选择一条每日任务关联。');
  task.projectId ||= '';
  task.projectStepId ||= '';
  const linkedProject=task.dailyTaskId?boardTaskContext(state,task.dailyTaskId).project:null;
  const project=task.projectId?state.entities.find(e=>e.id===task.projectId&&e.kind==='project'):linkedProject;
  if(task.projectId&&!project)throw new Error('关联项目无效');
  if(task.projectId&&linkedProject&&linkedProject.id!==task.projectId)
    throw new Error('看板任务的项目应与关联每日任务一致');
  if(task.projectStepId&&(!project||!project.steps?.some(e=>e.id===task.projectStepId)))
    throw new Error('请选择所关联项目下的有效任务子分类');
  if (task.waitingReason !== undefined) {
    if (typeof task.waitingReason !== 'string' || task.waitingReason.length > 200) throw new Error('等待原因最多可填写 200 个字符。');
    task.waitingReason = task.waitingReason.trim();
  }
  checkTaskDates(task);
  validateProgressFields(task);
  if (task.followUpDate !== undefined && task.followUpDate !== '' && !validDate(task.followUpDate)) {
    throw new Error('请选择有效的跟进日期。');
  }
  return task;
}

export function saveBoardTask(state, input, today = dateKey()) {
  const existing = state.boardTasks.find(task => task.id === input.id);
  const task = validateBoardTask(state, { period: today, ...existing, ...input, id: input.id || uid() });
  if (task.stage !== 'done' && task.period < today) task.period = today;
  const tasks = existing ? state.boardTasks.map(row => row.id === task.id ? task : row) : [...state.boardTasks, task];
  const next = { ...state, boardTasks: tasks };
  registerCategory(next, task.category);
  return reconcileSoftwareReferences(reconcileReimbursementLinks(next));
}

export function moveBoardTask(state, id, stage, today = dateKey()) {
  const task = state.boardTasks.find(row => row.id === id);
  if (!task || task.period !== today) throw new Error('只有今日看板上的卡片可以移动。');
  if (task.stage === stage) return state;
  return saveBoardTask(state, { id, stage, completedAt: stage === 'done' ? today : '' }, today);
}

export function dueBoardFollowUps(state, today = dateKey()) {
  return state.boardTasks.filter(task => task.stage === 'waiting' && task.followUpDate && task.followUpDate <= today)
    .sort((a, b) => a.followUpDate.localeCompare(b.followUpDate));
}

export function withoutBoardTask(state, id) {
  return { ...state, boardTasks: state.boardTasks.filter(task => task.id !== id) };
}

function migrateBoardTasks(state) {
  return state.entities
    .filter(task => task.kind === 'day' && task.dayStage && !task.archived && task.status !== 'paused')
    .map(task => ({
      id: 'board-' + task.id, dailyTaskId: task.id, title: task.title, notes: task.notes,
      priority: task.priority || '一般', period: task.period,
      stage: task.status === 'done' ? 'done' : task.dayStage,
      completedAt: task.status === 'done' ? task.completedAt || task.period : ''
    }));
}

export function withoutDailyTask(state, id) {
  const task = state.entities.find(item => item.id === id);
  if (task?.kind !== 'day') throw new Error('每日任务不存在。');
  return {
    ...state,
    entities: state.entities.filter(item => item.id !== id),
    boardTasks: state.boardTasks.map(card => card.dailyTaskId === id ? { ...card, dailyTaskId: '' } : card),
    links: state.links.filter(link => link.entityId !== id),
    logs: state.logs.filter(entry => entry.entityId !== id),
    inspirations: (state.inspirations || []).map(idea => idea.entityId === id ? { ...idea, entityId: '', stepId: '' } : idea),
    inbox: (state.inbox || []).map(item => item.entityId === id ? { ...item, entityId: '', stepId: '' } : item)
  };
}

export function withoutEntities(state, ids) {
  const removed = new Set(ids);
  const removedProjects=new Set(state.entities.filter(e=>e.kind==='project'&&removed.has(e.id)).map(e=>e.id));
  for (const id of removed) {
    if (!state.entities.some(item => item.id === id)) throw new Error('存在无效事项');
  }
  return {
    ...state,
    entities: state.entities.filter(item => !removed.has(item.id)).map(item => ({
      ...item,
      ...(removed.has(item.parentId) ? { parentId: '' } : {}),
      ...(removed.has(item.projectId) ? { projectId: '' } : {}),
      ...(removedProjects.has(projectOf(state,item)?.id) ? { projectStepId: '' } : {}),
      ...(removed.has(item.suspendedBy) ? { suspendedBy: '' } : {}),
      ...(removed.has(item.sourceEntityId) ? { sourceEntityId: '', sourceStepId: '' } : {})
    })),
    boardTasks: (state.boardTasks || []).map(task => ({
      ...task,
      ...(removed.has(task.dailyTaskId) ? { dailyTaskId: '' } : {}),
      ...(removed.has(task.projectId) ? { projectId: '' } : {}),
      ...(removedProjects.has(task.projectId||
        projectOf(state,state.entities.find(e=>e.id===task.dailyTaskId))?.id)?
        {projectStepId:''}:{})
    })),
    softwareProjects: (state.softwareProjects||[]).map(software=>({
      ...software,
      ...(removed.has(software.projectId)?{projectId:''}:{}),
      features: software.features.map(feature=>removed.has(feature.taskRef?.slice(7))&&
        feature.taskRef?.startsWith('entity:')?{...feature,taskRef:''}:feature)
    })),
    shoppingItems: (state.shoppingItems||[]).map(row=>removed.has(row.entityId)?{...row,entityId:''}:row),
    insightEntries:(state.insightEntries||[]).map(row=>({...row,
      entityId:removed.has(row.entityId)?'':row.entityId,
      relatedIds:row.relatedIds.filter(id=>!removed.has(id))})),
    reimbursements: (state.reimbursements||[]).map(row=>({
      ...row,
      ...(removed.has(row.projectId)?{projectId:'',projectStepId:''}:{}),
      ...(removed.has(row.entityId)?{entityId:''}:{})
    })),
    experiments: (state.experiments || []).map(item => ({
      ...item,
      ...(removed.has(item.projectId) ? { projectId: '', taskId: '' } : {}),
      ...(removed.has(item.taskId) ? { taskId: '' } : {})
    })),
    links: state.links.filter(link => !removed.has(link.entityId)),
    logs: state.logs.filter(entry => !removed.has(entry.entityId)),
    inspirations: (state.inspirations || []).map(idea => removed.has(idea.entityId) ? { ...idea, entityId: '', stepId: '' } : idea),
    inbox: (state.inbox || []).map(item => removed.has(item.entityId) ? { ...item, entityId: '', stepId: '' } : item)
  };
}

const recoverable = ['entities', 'boardTasks', 'events', 'inbox', 'inspirations', 'experiments', 'reimbursements', 'softwareProjects', 'shoppingItems', 'insightEntries'];
const relations = {
  entities: { parentId: 'entities', projectId: 'entities', suspendedBy: 'entities', sourceEntityId: 'entities' },
  inbox: { entityId: 'entities' },
  boardTasks: { dailyTaskId: 'entities', projectId: 'entities' },
  inspirations: { entityId: 'entities' },
  experiments: { projectId: 'entities', taskId: 'entities' },
  reimbursements: {projectId:'entities',entityId:'entities',boardTaskId:'boardTasks'},
  softwareProjects: { projectId:'entities' },
  shoppingItems: { entityId:'entities' },
  insightEntries: { entityId:'entities' }
};
const itemKey = (collection, id) => collection + ':' + id;
const validRecordId = id => typeof id === 'string' && /^[a-zA-Z0-9-]+$/.test(id);

function detachUnavailable(state, collection, record) {
  const next = { ...record };
  for (const [field, target] of Object.entries(relations[collection] || {})) {
    if (next[field] && !(collection === target && next[field] === next.id) &&
        !state[target].some(item => item.id === next[field])) next[field] = '';
  }
  if(collection==='insightEntries')next.relatedIds=(next.relatedIds||[])
    .filter(id=>state.entities.some(entity=>entity.id===id)&&id!==next.entityId);
  if ('stepId' in next && !next.entityId) next.stepId = '';
  if ('sourceStepId' in next && !next.sourceEntityId) next.sourceStepId = '';
  if(collection==='softwareProjects') {
    next.features=(next.features||[]).map(feature=>{
      const [kind,id]=feature.taskRef?.split(':')||[];
      return kind==='entity'&&!state.entities.some(e=>e.id===id&&e.kind!=='project')||
        kind==='board'&&!state.boardTasks.some(e=>e.id===id)
        ? {...feature,taskRef:''}:feature;
    });
  }
  if(next.projectStepId){
    const project=collection='reimbursements'
      ? state.entities.find(x=>x.id===next.projectId)
      : collection==='boardTasks'
      ? state.entities.find(x=>x.id===next.projectId)||
          projectOf(state,state.entities.find(x=>x.id===next.dailyTaskId))
      : projectOf(state,next);
    if(!project?.steps?.some(step=>step.id===next.projectStepId))next.projectStepId='';
  }
  return next;
}

export function moveToTrash(state, collection, ids, deletedAt = new Date().toISOString()) {
  if (!recoverable.includes(collection)) throw new Error('该记录类型不支持移入回收站。');
  const selected = new Set(ids);
  const records = state[collection].filter(item => selected.has(item.id));
  if (!records.length || records.length !== selected.size) throw new Error('所选记录已不存在。');

  const references = new Map(records.map(item => [item.id, []]));
  if (collection === 'entities'||collection==='boardTasks') {
    for (const [source, fields] of Object.entries(relations)) {
      for (const item of state[source]) {
        if (source === collection && selected.has(item.id)) continue;
        for (const field of Object.keys(fields)) {
          references.get(item[field])?.push({ collection: source, id: item.id, field });
        }
      }
    }
  }
  const next = collection === 'entities'
    ? withoutEntities(state, records.map(item => item.id))
    : collection==='boardTasks'
      ? {...state,boardTasks:state.boardTasks.filter(row=>!selected.has(row.id)),
         reimbursements:(state.reimbursements||[]).map(row=>selected.has(row.boardTaskId)?
           {...row,boardTaskId:''}:row),
         softwareProjects:(state.softwareProjects||[]).map(software=>({
           ...software,features:software.features.map(feature=>
             feature.taskRef?.startsWith('board:')&&selected.has(feature.taskRef.slice(6))?
               {...feature,taskRef:''}:feature)
         }))}
      : { ...state, [collection]: state[collection].filter(item => !selected.has(item.id)) };
  const entries = records.map(record => ({
    id: itemKey(collection, record.id), collection, record: structuredClone(record), deletedAt,
    ...((collection === 'entities'||collection==='boardTasks') ? {
      references: references.get(record.id),
      stepLinks: collection==='entities'?['inbox', 'inspirations', 'entities'].flatMap(source => (state[source] || [])
        .filter(item => source === 'entities'
          ? item.sourceEntityId === record.id && item.sourceStepId
          : item.entityId === record.id && item.stepId)
        .map(item => ({ collection: source, id: item.id, stepId: source === 'entities' ? item.sourceStepId : item.stepId })))
        .concat(record.kind==='project'?[
          ...state.entities.filter(item=>item.id!==record.id&&item.projectStepId&&
            projectOf(state,item)?.id===record.id)
            .map(item=>({collection:'entities',id:item.id,stepId:item.projectStepId,field:'projectStepId'})),
          ...(state.boardTasks||[]).filter(item=>item.projectStepId&&
            (item.projectId||projectOf(state,state.entities.find(x=>x.id===item.dailyTaskId))?.id)===record.id)
            .map(item=>({collection:'boardTasks',id:item.id,stepId:item.projectStepId,field:'projectStepId'})),
          ...(state.reimbursements||[]).filter(item=>item.projectId===record.id&&item.projectStepId)
            .map(item=>({collection:'reimbursements',id:item.id,stepId:item.projectStepId,field:'projectStepId'}))
        ]:[]):[],
      logs: collection==='entities'?state.logs.filter(item => item.entityId === record.id):[],
      links: collection==='entities'?state.links.filter(item => item.entityId === record.id):[]
    } : {})
  }));
  return { ...next, trash: [...entries, ...(state.trash || [])] };
}

export function restoreRecord(state, id) {
  const entry = state.trash.find(item => item.id === id);
  if (!entry) throw new Error('该记录已不在回收站。');
  const { collection, record } = entry;
  if (state[collection].some(item => item.id === record.id)) throw new Error('已有同一条记录，无法重复恢复。');
  const next = {
    ...state,
    trash: state.trash.filter(item => item.id !== id),
    [collection]: [...state[collection], detachUnavailable(state, collection, record)]
  };
  if (collection === 'entities'||collection==='boardTasks') {
    for (const source of Object.keys(relations)) {
      const fieldsByRecord = new Map();
      for (const ref of (entry.references||[]).filter(ref => ref.collection === source)) {
        fieldsByRecord.set(ref.id, [...(fieldsByRecord.get(ref.id) || []), ref.field]);
      }
      // Previously deleted records still carry any relationships they had at deletion.
      const reattach = item => {
        const fields = (fieldsByRecord.get(item.id) || []).filter(field => !item[field] &&
          (field !== 'suspendedBy' || (item.status === 'paused' && record.status === 'paused')));
        return fields.length ? { ...item, ...Object.fromEntries(fields.map(field => [field, record.id])) } : item;
      };
      next[source] = next[source].map(reattach).map(item => {
        const stepLink = (entry.stepLinks || []).find(link => link.collection === source && link.id === item.id);
        if (!stepLink || !taskStep(next, record.id, stepLink.stepId)) return item;
        if(stepLink.field==='projectStepId') {
          const projectId=source==='boardTasks'?(item.projectId||
            projectOf(next,next.entities.find(x=>x.id===item.dailyTaskId))?.id):
            projectOf(next,item)?.id;
          return projectId===record.id?{...item,projectStepId:stepLink.stepId}:item;
        }
        if (source === 'entities' && item.sourceEntityId === record.id) return { ...item, sourceStepId: stepLink.stepId };
        return item.entityId === record.id ? { ...item, stepId: stepLink.stepId } : item;
      });
      next.trash = next.trash.map(item => item.collection === source ? { ...item, record: reattach(item.record) } : item);
    }
    if(collection==='entities'){
      next.logs = [...state.logs, ...(entry.logs||[]).filter(row => !state.logs.some(item => item.id === row.id))];
      next.links = [...state.links, ...(entry.links || []).filter(row => !state.links.some(item => item.id === row.id))];
    }
  }
  // Keep references to items restored later, including items deleted in the same batch.
  for (const field of Object.keys(relations[collection] || {})) {
    const target = record[field];
    if (!target || next[collection].find(item => item.id === record.id)[field]) continue;
    next.trash = next.trash.map(item => item.id === itemKey(relations[collection][field], target) &&
      !item.references.some(ref => ref.collection === collection && ref.id === record.id && ref.field === field)
      ? { ...item, references: [...item.references, { collection, id: record.id, field }] } : item);
  }
  return validateState(reconcileSoftwareReferences(next));
}

export function keepDeletedRecords(state) {
  return state.trash.filter(entry => !state[entry.collection].some(item => item.id === entry.record.id));
}

function validateTrash(state) {
  if (!Array.isArray(state.trash)) throw new Error('回收站记录无效。');
  const keys = new Set();
  for (const entry of state.trash) {
    const { collection, record, id, deletedAt } = entry || {};
    if (!recoverable.includes(collection) || !validRecordId(record?.id) || id !== itemKey(collection, record.id) ||
        keys.has(id) || typeof deletedAt !== 'string' || !Number.isFinite(Date.parse(deletedAt)) ||
        typeof record.title !== 'string' || !record.title.trim() || state[collection].some(item => item.id === record.id)) {
      throw new Error('回收站记录无效。');
    }
    keys.add(id);
    const sample = emptyState();
    const detached = detachUnavailable(sample, collection, record);
    if (collection === 'entities'||collection==='boardTasks') {
      if (!Array.isArray(entry.references) || !Array.isArray(entry.logs) ||
          (entry.links != null && !Array.isArray(entry.links)) ||
          (entry.stepLinks != null && (!Array.isArray(entry.stepLinks) || entry.stepLinks.some(link =>
            !link || !['inbox', 'inspirations', 'entities', 'boardTasks', 'reimbursements'].includes(link.collection) ||
            !validRecordId(link.id) || !taskStep({ entities: [record] }, record.id, link.stepId)))) ||
          entry.references.some(ref => !ref || !validRecordId(ref.id) ||
            !Object.hasOwn(relations[ref.collection] || {}, ref.field)) ||
          entry.logs.some(log => log?.entityId !== record.id) ||
          (entry.links || []).some(link => link?.entityId !== record.id)) throw new Error('回收站关联记录无效。');
      sample.logs = entry.logs||[];
      sample.links = entry.links || [];
    }
    sample[collection] = [detached];
    validateState(sample);
  }
}

export function suspend(s, id, keepIds = [], today = dateKey()) {
  const root = s.entities.find(e => e.id === id); if (!root) throw new Error('事项不存在');
  const kept = new Set(keepIds);
  for (const keep of keepIds) for (const e of descendants(s, keep)) kept.add(e.id);
  const next = reviewDate(root.kind, today);
  for (const e of [root, ...descendants(s, id)]) {
    if (kept.has(e.id) || e.status !== 'active' || e.archived) continue;
    e.status = 'paused'; e.suspendedBy = id; e.reviewAt = next;
    e.history.push({ action: 'pause', at: today, period: e.period });
  }
  if (root.kind !== 'day') log(s, id, `移入待办库：${root.title}`, 'status');
}
export function resume(s, id, selectedIds = null, today = dateKey()) {
  const root = s.entities.find(e => e.id === id); if (!root) throw new Error('事项不存在');
  const chosen = new Set(selectedIds || descendants(s, id).map(e => e.id)); chosen.add(id);
  for (const e of s.entities) {
    if (!chosen.has(e.id) || e.status !== 'paused' || e.archived) continue;
    e.status = 'active'; e.period = period(e.kind, today); e.reviewAt = ''; e.suspendedBy = '';
    e.history.push({ action: 'resume', at: today, period: e.period });
  }
  if (root.kind !== 'day') log(s, id, `重新安排：${root.title}`, 'status');
}
export function deferReview(s, id, today = dateKey()) {
  const root = s.entities.find(e => e.id === id); if (!root) return;
  for (const e of s.entities.filter(e => e.id === id || e.suspendedBy === id)) if (e.status === 'paused') e.reviewAt = reviewDate(root.kind, today);
}
export function archive(s, id, value = true) {
  for (const e of [s.entities.find(e => e.id === id), ...descendants(s, id)].filter(Boolean)) {
    if(e.archived===value)continue;
    e.archived=value;
    e.history ||= [];
    e.history.push({action:value?'archive':'unarchive',at:dateKey(),period:e.period});
  }
}
export function dueReviews(s, today = dateKey()) {
  return s.entities.filter(e => !e.archived && e.status === 'paused' && e.reviewAt <= today && (!e.suspendedBy || e.suspendedBy === e.id || !s.entities.some(p => p.id === e.suspendedBy && p.status === 'paused' && !p.archived)));
}
export function progress(s, e) {
  const list = children(s, e.id).filter(x => !x.archived);
  if (e.kind !== 'project' && e.steps?.length) {
    const total = list.length + e.steps.length;
    const completed = list.filter(child => child.status === 'done').length + e.steps.filter(step => step.done).length;
    return { percent: Math.round(completed / total * 100), label: '任务环节进度', completed, total,
      paused: list.filter(child => child.status === 'paused').length };
  }
  const completed = list.filter(x => x.status === 'done').length;
  const paused = list.filter(x => x.status === 'paused').length;
  if (e.kind === 'project' && e.manualProgress !== '' && e.manualProgress != null) return { percent: Number(e.manualProgress), label: '手动进度', completed, total: list.length, paused };
  if (e.kind === 'project' && e.milestones?.length) {
    const total = e.milestones.reduce((n, m) => n + Number(m.weight || 1), 0);
    const done = e.milestones.filter(m => m.done).reduce((n, m) => n + Number(m.weight || 1), 0);
    return { percent: Math.round(done / total * 100), label: '里程碑进度', completed, total: list.length, paused };
  }
  if (e.kind === 'project' && e.steps?.length) {
    const total = list.length + e.steps.length;
    const finished = completed + e.steps.filter(step => step.done).length;
    return { percent: Math.round(finished / total * 100), label: '任务环节与下级事项进度',
      completed: finished, total, paused };
  }
  return { percent: list.length ? Math.round(completed / list.length * 100) : e.status === 'done' ? 100 : 0, label: '下级事项进度', completed, total: list.length, paused };
}
export function wasInPeriod(e, value) {
  return e.period === value || e.originalPeriod === value || (e.history || []).some(h => h.period === value || h.from && h.to && value >= h.from && value <= h.to);
}
export function dayTaskOverview(s, date) {
  if (!validDate(date)) throw new Error('日期无效');
  const daily = [];
  for (const task of s.entities) {
    if (task.kind !== 'day') continue;
    const completedAt = task.status === 'done' ? task.completedAt || task.period : '';
    if (completedAt === date) {
      daily.push({ task, status: 'done', completedAt });
      continue;
    }
    if (task.archived || completedAt && completedAt < date || !wasInPeriod(task, date)) continue;
    const transitions = (task.history || []).filter(entry => entry.action === 'pause' || entry.action === 'resume');
    const lastChange = transitions.findLast(entry => entry.at <= date);
    const paused = lastChange?.action === 'pause' ||
      !transitions.length && task.status === 'paused' && task.period === date;
    daily.push({ task, status: paused ? 'paused' : 'open', completedAt });
  }
  const board = (s.boardTasks || []).filter(task => task.completedAt === date ||
    task.period === date && (!task.completedAt || task.completedAt > date));
  return { daily, board };
}
export function scheduleTaskReminder(s, id, time, now = new Date()) {
  const task = s.entities.find(item => item.id === id);
  if (!task || task.archived || task.status !== 'active' || task.remindAt) throw new Error('该任务已设置提醒或已不可安排。');
  const selected = new Date(time);
  const validTime = /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d$/.test(time) &&
    validDate(time.slice(0, 10)) && dateKey(selected) === time.slice(0, 10) &&
    selected.getHours() === Number(time.slice(11, 13)) && selected.getMinutes() === Number(time.slice(14, 16));
  if (!validTime || selected <= now) throw new Error('请选择有效且晚于当前时间的提醒。');
  return { ...s, entities: s.entities.map(item => item.id === id ? { ...item, remindAt: time } : item) };
}
export function dueTaskReminders(s, now = new Date()) {
  const rows = [];
  for (const item of s.entities) {
    if (item.archived || item.status !== 'active') continue;
    for (const time of new Set([...(item.reminders || []),item.remindAt].filter(Boolean)))
      if (new Date(time) <= now) rows.push({ id:item.id, title:item.title,time });
    for (const step of item.steps || []) if (!step.done)
      for (const time of step.reminders || []) if (new Date(time) <= now)
        rows.push({ id:item.id+':'+step.id,title:item.title+' / '+step.title,time });
  }
  for (const card of s.boardTasks || []) if(card.stage!=='done')
    for(const time of new Set([...(card.reminders || []),card.remindAt].filter(Boolean)))
      if(new Date(time)<=now)rows.push({ id:card.id,title:card.title,time });
  return rows;
}
export function saveInbox(state, {id = uid(),title,notes = '',entityId = '',stepId = '',category = ''}, today = dateKey()) {
  const clean = String(title ?? '').trim();
  if (!clean || clean.length > 200 || typeof notes !== 'string') throw new Error('请填写有效的收集记录标题和内容');
  if (typeof entityId !== 'string' || entityId && !state.entities.some(item => item.id === entityId)) throw new Error('关联事项不存在');
  if (typeof stepId !== 'string' || stepId && !taskStep(state, entityId, stepId)) throw new Error('关联任务环节不存在');
  const previous = state.inbox.find(item => item.id === id);
  const record = {id,title:clean,notes,entityId,stepId,category:normalizeCategory(category),createdAt:previous?.createdAt || today};
  const next = {...state,inbox:previous
    ? state.inbox.map(item => item.id === id ? record : item)
    : [...state.inbox,record]};
  registerCategory(next, record.category);
  return next;
}
export function inboxConversionLink(state, inboxId, kind) {
  if (!kinds.includes(kind)) throw new Error('请选择有效的规划类型');
  const incoming = state.inbox.find(row => row.id === inboxId);
  if (!incoming) throw new Error('收集记录不存在');
  const linked = state.entities.find(e => e.id === incoming.entityId);
  if (!linked) return {};
  const result = {sourceEntityId:linked.id, ...(incoming.stepId ? { sourceStepId: incoming.stepId } : {}), ...(incoming.category ? { category: incoming.category } : {})};
  if (linked.kind === 'project' && kind !== 'project') result.projectId = linked.id;
  else if (kinds.indexOf(kind) === kinds.indexOf(linked.kind) + 1) result.parentId = linked.id;
  if (kind !== 'project' && !result.projectId && !result.parentId) {
    const project = projectOf(state,linked);
    if (project) result.projectId=project.id;
  }
  return result;
}
export const defaultIdeaCategories = defaultCategories;
export const ideaCategoryOf = (idea, state) => state ? categoryOf(state, idea) : String(idea?.category || '').trim() || unclassifiedCategory;
export const ideaCategories = categoryPaths;
export function saveInspiration(state, { id = uid(), title, body = '', entityId = '', stepId = '', category }, now = new Date().toISOString()) {
  const clean = String(title ?? '').trim();
  if (!clean || clean.length > 200 || typeof body !== 'string' || body.length > 10000) throw new Error('请填写灵感标题，正文最多 10000 字。');
  if (typeof entityId !== 'string' || entityId && !state.entities.some(item => item.id === entityId)) throw new Error('关联事项不存在。');
  if (typeof stepId !== 'string' || stepId && !taskStep(state, entityId, stepId)) throw new Error('关联任务环节不存在。');
  const list = state.inspirations || [];
  const previous = list.find(idea => idea.id === id);
  if (category !== undefined && typeof category !== 'string') throw new Error('灵感分类无效');
  const normalized = normalizeCategory(category === undefined ? (previous?.category || '') : category);
  const idea = { id, title: clean, body: body.trim(), entityId, stepId, category: normalized, createdAt: previous?.createdAt || now, updatedAt: now };
  const next = { ...state, inspirations: previous ? list.map(row => row.id === id ? idea : row) : [...list, idea] };
  registerCategory(next, normalized);
  return next;
}
export function validateState(value) {
  if (value?.version !== 2 || !Array.isArray(value.entities)) throw new Error('请选择 FocusOS 备份');
  const s = structuredClone(value), ids = new Set();
  for (const field of ['events', 'inbox', 'logs', 'vaults', 'links']) if (!Array.isArray(s[field])) throw new Error('备份结构不完整');
  for (const e of s.entities) {
    if (typeof e.id !== 'string' || !/^[a-zA-Z0-9-]+$/.test(e.id) || ids.has(e.id)) throw new Error('事项标识无效');
    ids.add(e.id); validateEntity(s, e);
    if (!Array.isArray(e.history) || !Array.isArray(e.noteIds) || !Array.isArray(e.milestones)) throw new Error('事项记录无效');
    if (e.milestones.some(m => !m.title || !Number.isFinite(Number(m.weight)) || Number(m.weight) <= 0)) throw new Error('里程碑权重无效');
    if (e.status === 'paused' && !validDate(e.reviewAt)) throw new Error('待办提醒周期无效');
  }
  const validId = id => typeof id === 'string' && /^[a-zA-Z0-9-]+$/.test(id);
  for (const field of ['events', 'inbox', 'logs', 'vaults', 'links']) {
    const seen = new Set();
    for (const row of s[field]) { if(!row || !validId(row.id) || seen.has(row.id))throw new Error('记录标识无效');seen.add(row.id); }
  }
  for (const e of s.entities) {
    if(e.milestones.some(m=>!validId(m.id)))throw new Error('里程碑标识无效');
    if(e.completedAt&&!validDate(e.completedAt))throw new Error('完成日期无效');
    if (e.obsidianTask) {
      const { key, path, start, end } = e.obsidianTask;
      const hasSourceDates = validDate(start) && validDate(end) && start <= end;
      const hasNoSourceDate = start === '' && end === '';
      if (e.kind !== 'day' || typeof key !== 'string' || !/^[a-f0-9]{64}$/.test(key) ||
          typeof path !== 'string' || !path || !(hasSourceDates || hasNoSourceDate)) {
        throw new Error('Obsidian 任务来源无效');
      }
    }
  }
  s.inspirations ??= [];
  if (!Array.isArray(s.inspirations)) throw new Error('灵感记录无效');
  s.experiments ??= [];
  if (!Array.isArray(s.experiments)) throw new Error('实验记录无效');
  s.experimentTemplates ??= [];
  if (!Array.isArray(s.experimentTemplates) || s.experimentTemplates.length > 150)
    throw new Error('科研实验模板无效');
  const templateIds = new Set();
  for (const template of s.experimentTemplates) {
    if (!template || typeof template.id !== 'string' || !/^[a-zA-Z0-9-]+$/.test(template.id) ||
      templateIds.has(template.id) || typeof template.name !== 'string' || !template.name.trim() || template.name.length > 80 ||
      typeof template.description !== 'string' || template.description.length > 300 ||
      !template.defaults || Array.isArray(template.defaults) || typeof template.defaults !== 'object' ||
      Object.keys(template.defaults).some(key => !['objective','dataset','codeRef','parameters','results','conclusion'].includes(key)) ||
      Object.values(template.defaults).some(value => typeof value !== 'string' || value.length > 4000) ||
      !Array.isArray(template.customFields) || template.customFields.length > 12 ||
      template.customFields.some(name => typeof name !== 'string' || !name.trim() || name.length > 60) ||
      new Set(template.customFields).size !== template.customFields.length) throw new Error('科研实验模板无效');
    templateIds.add(template.id);
  }
  const experimentIds = new Set();
  for (const record of s.experiments) {
    if (!record || typeof record.id !== 'string' || !/^[a-zA-Z0-9-]+$/.test(record.id) ||
        experimentIds.has(record.id) || typeof record.title !== 'string' || !record.title.trim() ||
        record.title.length > 200 || !['planned','running','completed','paused'].includes(record.status) ||
        !['projectId','taskId'].every(key => typeof record[key] === 'string') ||
        (record.projectId && !s.entities.some(item => item.id === record.projectId && item.kind === 'project')) ||
        (record.taskId && !s.entities.some(item => item.id === record.taskId)) ||
        ['objective','dataset','codeRef','parameters','results','conclusion'].some(key =>
          typeof record[key] !== 'string' || record[key].length > 10000) ||
        (record.templateId != null && typeof record.templateId !== 'string') ||
        (record.extraFields != null && (!Array.isArray(record.extraFields) || record.extraFields.length > 12 ||
          record.extraFields.some(field => !field || typeof field.id !== 'string' || !/^[a-zA-Z0-9-]+$/.test(field.id) ||
            typeof field.label !== 'string' || !field.label.trim() || field.label.length > 60 ||
            typeof field.value !== 'string' || field.value.length > 10000))) ||
        ['plannedAt','completedAt'].some(key => record[key] && !validDate(record[key])) ||
        record.status === 'completed' && !record.completedAt ||
        !Number.isFinite(Date.parse(record.createdAt)) ||
        !Number.isFinite(Date.parse(record.updatedAt))) throw new Error('实验记录无效');
    experimentIds.add(record.id);
  }
  const inspirationIds = new Set();
  for (const idea of s.inspirations) {
    if (!idea || !validId(idea.id) || inspirationIds.has(idea.id) || typeof idea.title !== 'string' ||
        !idea.title.trim() || idea.title.length > 200 || typeof idea.body !== 'string' || idea.body.length > 10000 ||
        typeof idea.entityId !== 'string' || idea.entityId && !ids.has(idea.entityId) ||
        (idea.stepId != null && (typeof idea.stepId !== 'string' || idea.stepId && !taskStep(s, idea.entityId, idea.stepId))) ||
        (idea.category != null && (() => { try { return normalizeCategory(idea.category) !== idea.category; } catch { return true; } })()) ||
        !Number.isFinite(Date.parse(idea.createdAt)) || !Number.isFinite(Date.parse(idea.updatedAt))) throw new Error('灵感记录无效');
    inspirationIds.add(idea.id);
  }
  for(const l of s.logs)if(typeof l.text!=='string'||typeof l.at!=='string'||!validId(l.entityId))throw new Error('进展记录无效');
  for(const i of s.inbox) {
    if(typeof i.title!=='string'||typeof i.notes!=='string' ||
      i.entityId!=null && (typeof i.entityId!=='string'||i.entityId&&!ids.has(i.entityId)) ||
      i.stepId!=null && (typeof i.stepId!=='string'||i.stepId&&!taskStep(s,i.entityId,i.stepId)) ||
      i.category!=null && (() => { try { return normalizeCategory(i.category) !== i.category; } catch { return true; } })())
      throw new Error('收集记录无效');
  }
  for(const v of s.vaults)if(typeof v.name!=='string')throw new Error('笔记库信息无效');
  for(const l of s.links)if(!validId(l.entityId)||!validId(l.noteId)||!validId(l.vaultId)||typeof l.path!=='string')throw new Error('笔记关联无效');
  for (const event of s.events) if (!event.title || !validDate(event.date) || !event.id) throw new Error('日程无效');
  for (const [field, type] of [['periodReviews', '复盘'], ['planningSessions', '规划记录']]) {
    if (s[field] == null) s[field] = [];
    if (!Array.isArray(s[field])) throw new Error(type + '结构无效');
    const keys = new Set(), rowIds = new Set();
    for (const row of s[field]) {
      if (!row || !validId(row.id) || rowIds.has(row.id) || !['week', 'month'].includes(row.kind) || !validDate(row.period) || period(row.kind, row.period) !== row.period) throw new Error(type + '无效');
      const key = row.kind + ':' + row.period;
      if (keys.has(key)) throw new Error(type + '周期重复');
      keys.add(key); rowIds.add(row.id);
      if (field === 'periodReviews') {
        if (['summary', 'challenges', 'nextSteps'].some(k => typeof row[k] !== 'string' || row[k].length > 5000)) throw new Error('复盘内容无效');
        if (typeof row.updatedAt !== 'string') throw new Error('复盘更新时间无效');
      } else if (typeof row.completedAt !== 'string') throw new Error('规划完成时间无效');
    }
  }
  if (s.boardTasks == null) s.boardTasks = migrateBoardTasks(s);
  if (!Array.isArray(s.boardTasks)) throw new Error('看板任务结构无效');
  const cardIds = new Set();
  s.boardTasks = s.boardTasks.map(input => {
    const task = validateBoardTask(s, input);
    if (cardIds.has(task.id)) throw new Error('看板任务标识重复');
    cardIds.add(task.id);
    return task;
  });
  s.reimbursements ??= [];
  if(!Array.isArray(s.reimbursements)||s.reimbursements.length>10000)
    throw Error('报销记录结构无效。');
  const reimbursementIds=new Set();
  s.reimbursements=s.reimbursements.map(input=>{
    const row=validateReimbursement(s,input);
    if(reimbursementIds.has(row.id))throw Error('报销记录标识重复。');
    reimbursementIds.add(row.id);
    return row;
  });
  s.softwareProjects ??= [];
  if(!Array.isArray(s.softwareProjects)||s.softwareProjects.length>1000)
    throw Error('软件开发记录结构无效。');
  const softwareIds=new Set();
  s.softwareProjects=s.softwareProjects.map(item=>{
    const record=validateSoftwareProject(s,item);
    if(softwareIds.has(record.id))throw Error('软件记录标识重复。');
    softwareIds.add(record.id);
    return record;
  });
  s.shoppingItems ??= [];
  s.shoppingItems = validateShoppingItems(s,s.shoppingItems);
  s.insightEntries ??= [];
  s.insightEntries = validateInsights(s,s.insightEntries);
  s.trash ??= [];
  validateTrash(s);
  s.settings ||= { name: 'weiwei' };
  delete s.settings.dailyLayout;
  if (!Array.isArray(s.settings.categories)) s.settings.categories = [];
  if (s.settings.categories.some(path => typeof path !== 'string' || !path || normalizeCategory(path) !== path) ||
      new Set(s.settings.categories).size !== s.settings.categories.length) throw new Error('自定义分类无效');
  return s;
}
export function report(s, start, end) {
  const completed = s.entities.filter(e => e.kind === 'day' && e.status === 'done' && e.completedAt >= start && e.completedAt <= end);
  return { completed: completed.length, carried: s.entities.filter(e => e.kind === 'day' && e.status === 'active' && !e.archived && e.rollovers > 0).length, paused: s.entities.filter(e => e.status === 'paused' && !e.archived).length, projects: s.entities.filter(e => e.kind === 'project' && !e.archived).length };
}


export function planningOverview(s, kind, date = dateKey()) {
  if (!['week', 'month'].includes(kind)) throw new Error('规划周期无效');
  const target = period(kind, date);
  const active = s.entities.filter(e => e.kind === kind && e.status === 'active' && !e.archived && e.period === target);
  const carried = active.filter(e => (e.history || []).some(h => h.action === 'rollover' && h.to === target));
  const reminders = dueReviews(s, date).filter(e => (e.kind === 'day' ? 'week' : 'month') === kind);
  const session = (s.planningSessions || []).find(x => x.kind === kind && x.period === target);
  return { target, active, carried, reminders, session };
}
export function finishPlanning(s, kind, date = dateKey()) {
  const current = planningOverview(s, kind, date);
  s.planningSessions ||= [];
  const completedAt = new Date().toISOString();
  const saved = current.session || { id: uid(), kind, period: current.target };
  saved.completedAt = completedAt;
  if (!current.session) s.planningSessions.push(saved);
  return saved;
}
export function reviewOverview(s, kind, date = dateKey()) {
  if (!['week', 'month'].includes(kind)) throw new Error('复盘周期无效');
  const start = period(kind, date);
  const end = shiftPeriod('day', shiftPeriod(kind, start), -1);
  const completed = s.entities.filter(e => e.status === 'done' && e.completedAt >= start && e.completedAt <= end);
  const boardCompleted = (s.boardTasks || []).filter(task => task.stage === 'done' && task.completedAt >= start && task.completedAt <= end);
  const rollovers = s.entities.filter(e => (e.history || []).some(h => h.action === 'rollover' && h.at >= start && h.at <= end));
  const paused = s.entities.filter(e => (e.history || []).some(h => h.action === 'pause' && h.at >= start && h.at <= end));
  const pending = s.entities.filter(e => {
    if (e.archived || e.status !== 'active' || kinds.indexOf(e.kind) < kinds.indexOf(kind)) return false;
    const first = period(e.kind, start), last = period(e.kind, end);
    const inRange = value => value >= first && value <= last;
    return inRange(e.period) || inRange(e.originalPeriod) || (e.history || []).some(h =>
      inRange(h.period) || h.action === 'rollover' && h.from <= last && h.to >= first);
  });
  const overdue = s.entities.filter(e => !e.archived && e.status === 'active' && e.kind === 'day' && (e.rollovers || 0) >= 3);
  const review = (s.periodReviews || []).find(r => r.kind === kind && r.period === start) || null;
  const taskProgress = progressSummary(s,start,end);
  return { kind, start, end, completed, boardCompleted, rollovers, paused, pending, overdue, taskProgress, review };
}
export function reviewDraft({ completed, boardCompleted, rollovers, paused, pending, taskProgress }) {
  const examples = (items, label) => {
    if (!items.length) return '';
    const titles = items.slice(0, 5).map(item => item.title.replace(/\s+/g, ' ').trim());
    const extra = items.length - titles.length;
    return `${label}：${titles.join('、')}${extra ? `，另有 ${extra} 项` : ''}。`;
  };
  const summary = [
    `本期完成 ${completed.length} 项事项，另有 ${boardCompleted.length} 张看板卡片完成。`,
    examples(completed, '已完成事项'),
    examples(boardCompleted, '已完成看板卡片'),
    taskProgress?.taskCount ? `本期有 ${taskProgress.taskCount} 项任务记录了执行进展。` : '',
    ...(taskProgress?.records||[]).slice().sort((a,b)=>b.entry.date.localeCompare(a.entry.date))
      .slice(0,8).map(record=>`${record.entry.date} · ${record.title}：${record.entry.text||record.entry.nextSteps||'已更新进度'}`)

  ].filter(Boolean).join('\n');
  const challenges = [
    `本期有 ${rollovers.length} 项事项顺延，${paused.length} 项事项移入待办库。`,
    examples(rollovers, '顺延事项'),
    examples(paused, '暂缓事项'),
    rollovers.length ? '复核顺延事项的优先级、所需时间和执行条件。' : ''
  ].filter(Boolean).join('\n');
  const important = [...pending.filter(item => item.priority === '重要'), ...pending.filter(item => item.priority !== '重要')];
  const nextSteps = [
    pending.length ? `本期还有 ${pending.length} 项进行中事项，可在下个周期重新安排。` : '根据下个周期的目标安排优先事项。',
    examples(important, '待安排事项'),
    paused.length ? '查看待办库中已到提醒日期的事项，决定是否重新安排。' : ''
  ].filter(Boolean).join('\n');
  return { summary, challenges, nextSteps };
}
export function savePeriodReview(s, kind, date, fields) {
  if (!['week', 'month'].includes(kind)) throw new Error('复盘周期无效');
  const start = period(kind, date);
  const content = Object.fromEntries(['summary', 'challenges', 'nextSteps'].map(key => [key, String(fields[key] || '').trim()]));
  if (Object.values(content).some(value => value.length > 5000)) throw new Error('每个复盘栏目最多填写 5000 字');
  s.periodReviews ||= [];
  const existing = s.periodReviews.find(r => r.kind === kind && r.period === start);
  const row = { id: existing?.id || uid(), kind, period: start, ...content, updatedAt: new Date().toISOString() };
  if (existing) Object.assign(existing, row); else s.periodReviews.push(row);
  return row;
}
