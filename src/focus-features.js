import { dateKey, validDate, projectOf, progress, uid, kinds } from './domain.js';

export function validReminder(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d$/.test(value) ||
    !validDate(value.slice(0,10))) return false;
  const date = new Date(value);
  return !Number.isNaN(date.getTime()) && dateKey(date) === value.slice(0,10) &&
    date.getHours() === Number(value.slice(11,13)) && date.getMinutes() === Number(value.slice(14,16));
}

export function validateDeadlineReminders(input) {
  const deadline = input.deadline || '';
  if (typeof deadline !== 'string' || deadline && !validDate(deadline)) throw new Error('截止日期无效。');
  const values = input.reminders ?? [];
  if (!Array.isArray(values) || values.length > 20 || values.some(time => !validReminder(time)))
    throw new Error('提醒日期无效，每项任务最多可设置 20 次提醒。');
  if (new Set(values).size !== values.length) throw new Error('提醒日期不能重复。');
  return { deadline, reminders: [...values].sort() };
}

export function saveDeadlineReminders(state, kind, id, stepId, input) {
  const { deadline, reminders } = validateDeadlineReminders(input);
  if (kind === 'step') {
    const owner = state.entities.find(x => x.id === id);
    if (!owner || !(owner.steps || []).some(x => x.id === stepId)) throw new Error('环节不存在。');
    return { ...state, entities: state.entities.map(item => item.id !== id ? item : {
      ...item, steps: item.steps.map(step => step.id === stepId ? { ...step, deadline, reminders } : step)
    }) };
  }
  const collection = kind === 'board' ? 'boardTasks' : 'entities';
  if (!(kind === 'board' || kind === 'entity')) throw new Error('未知任务类型。');
  if (!state[collection].some(item => item.id === id)) throw new Error('任务不存在。');
  return { ...state, [collection]: state[collection].map(item =>
    item.id === id ? { ...item, deadline, reminders, remindAt: '' } : item) };
}

export function scheduledReminders(state, now = new Date(), includePast = false) {
  const rows = [];
  const add = (source, record, time, title) => {
    const timestamp = new Date(time).getTime();
    if (!Number.isFinite(timestamp) || !includePast && timestamp > now.getTime()) return;
    rows.push({ id: source + ':' + record.id + ':' + time, title,
      time, timestamp, source, recordId: record.id });
  };
  for (const item of state.entities || []) {
    if (item.archived || item.status !== 'active') continue;
    for (const time of new Set([...(item.reminders || []), item.remindAt].filter(Boolean)))
      add('task', item, time, item.title);
    for (const step of item.steps || []) {
      if (step.done) continue;
      for (const time of step.reminders || [])
        add('step:' + item.id, step, time, item.title + ' / ' + step.title);
    }
  }
  for (const card of state.boardTasks || []) {
    if (card.stage === 'done') continue;
    for (const time of new Set([...(card.reminders || []), card.remindAt].filter(Boolean)))
      add('board', card, time, card.title);
  }
  return rows.sort((a,b) => a.timestamp-b.timestamp || a.id.localeCompare(b.id));
}

export function normalizeExperiment(state, input, now = new Date().toISOString()) {
  const previous = state.experiments?.find(item => item.id === input.id);
  const row = { id: input.id || uid(), projectId: '', taskId: '', title: '', objective: '',
    dataset: '', codeRef: '', parameters: '', results: '', conclusion: '', status: 'planned',
    plannedAt: '', completedAt: '', templateId: '', extraFields: [], createdAt: previous?.createdAt || now, updatedAt: now, ...previous, ...input,
    updatedAt: now };
  for (const field of ['title','objective','dataset','codeRef','parameters','results','conclusion'])
    if (typeof row[field] !== 'string' || row[field].length > (field === 'title' ? 200 : 10000))
      throw new Error('实验记录字段无效。');
  if (typeof row.templateId !== 'string' || !Array.isArray(row.extraFields) ||
      row.extraFields.length > 12 || new Set(row.extraFields.map(item=>item?.id)).size !== row.extraFields.length ||
      row.extraFields.some(field=>!field||typeof field.id!=='string'||!/^[a-zA-Z0-9-]+$/.test(field.id)||
        typeof field.label!=='string'||!field.label.trim()||field.label.length>60||
        typeof field.value!=='string'||field.value.length>10000))
    throw Error('实验自定义字段无效。');
  row.title = row.title.trim();
  if (!row.title) throw new Error('请填写实验名称。');
  if (!['planned','running','completed','paused'].includes(row.status)) throw new Error('实验状态无效。');
  if (row.projectId && !state.entities.some(item => item.id === row.projectId && item.kind === 'project'))
    throw new Error('关联项目不存在。');
  if (row.taskId && !state.entities.some(item => item.id === row.taskId &&
    (!row.projectId || projectOf(state,item)?.id === row.projectId) && kinds.includes(item.kind)))
    throw new Error('关联任务不属于该项目。');
  for (const field of ['plannedAt','completedAt'])
    if (row[field] && !validDate(row[field])) throw new Error('实验日期无效。');
  if (row.status === 'completed' && !row.completedAt) throw new Error('已完成实验需要填写完成日期。');
  if (!Number.isFinite(Date.parse(row.createdAt)) || !Number.isFinite(Date.parse(row.updatedAt)))
    throw new Error('实验时间记录无效。');
  if (typeof row.id !== 'string' || !/^[a-zA-Z0-9-]+$/.test(row.id)) throw new Error('实验编号无效。');
  return row;
}

export function saveExperiment(state, input) {
  const row = normalizeExperiment(state, input);
  const experiments = state.experiments || [];
  return { ...state, experiments: experiments.some(item => item.id === row.id)
    ? experiments.map(item => item.id === row.id ? row : item) : [...experiments, row] };
}

export function projectTimeline(state, projectId, today = dateKey()) {
  const project = state.entities.find(item => item.id === projectId && item.kind === 'project');
  if (!project) throw new Error('项目不存在。');
  const tasks = state.entities.filter(item => item.id !== projectId && projectOf(state, item)?.id === projectId);
  const events = [];
  const add = (kind, id, title, date, completed, item) => {
    if (!date) return;
    events.push({ kind, id, title, date, completed, overdue: !completed && date < today,
      ...(item ? { progress: progress(state, item).percent } : {}) });
  };
  add('project', project.id, project.title, project.deadline, project.status === 'done', project);
  for (const task of tasks) {
    add('task', task.id, task.title, task.deadline, task.status === 'done', task);
    for (const step of task.steps || []) add('step',task.id+'|'+step.id,
      task.title + ' / ' + step.title,step.deadline,step.done);
  }
  for (const step of project.steps || [])
    add('step', project.id+'|'+step.id,project.title + ' / ' + step.title,step.deadline,step.done);
  for (const milestone of project.milestones || [])
    add('milestone', milestone.id, milestone.title,milestone.date,milestone.done);
  for (const experiment of state.experiments || []) if (experiment.projectId === projectId) {
    add('experiment',experiment.id,experiment.title,
      experiment.completedAt || experiment.plannedAt,experiment.status === 'completed');
  }
  return { events:events.sort((a,b)=>a.date.localeCompare(b.date)||a.title.localeCompare(b.title,'zh-CN')),
    overdue:events.filter(row=>row.overdue).length,
    upcoming:events.filter(row=>!row.completed&&row.date>=today).length,
    completed:events.filter(row=>row.completed).length,
    tasks:tasks.length,
    percent:progress(state, project).percent };
}
