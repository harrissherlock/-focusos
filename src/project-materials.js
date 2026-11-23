import { projectOf, taskStepRows, categoryOf } from './domain.js';

export const projectSubdirectories = ['资料', '文档', '成果'];
const projectFileName = '项目资料.md';

export function projectFolderName(value) {
  const name = String(value || '').trim();
  if (!name || name.length > 200 || /[<>:"\/\\|?*\u0000-\u001f]/u.test(name) ||
      /[. ]$/u.test(name) || /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(\..*)?$/iu.test(name) ||
      name === '.' || name === '..') {
    throw new Error('项目名称无法作为 Windows 文件夹名称，请修改名称后重试。');
  }
  return name;
}

const notFound = error => error?.name === 'NotFoundError';
const clean = value => String(value ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f]/g, '').trim();
const singleLine = value => clean(value).replace(/\n/g, ' ').replace(/([\\`*_{}[\]()#+!.|>])/g, '\\$1');
const block = value => clean(value).split('\n').map(line => line ? '> ' + line : '>').join('\n') || '> （暂无说明）';
const marker = id => '<!-- FocusOS Project ' + id + ' -->';

function taskLine(item, state) {
  const completed = item.status === 'done';
  const kind = { month: '月度目标', week: '每周计划', day: '每日任务' }[item.kind] || '任务';
  const lines = ['### ' + kind + ' · ' + singleLine(item.title),
    '- 状态：' + (completed ? '已完成' : item.status === 'paused' ? '暂缓' : '进行中') +
      (item.period ? '，周期：' + item.period : ''),
    '- 分类：' + singleLine(categoryOf(state, item))];
  if (clean(item.notes)) lines.push(block(item.notes));
  const rows = taskStepRows(item);
  if (rows.length) lines.push('', ...rows.map(step =>
    '  '.repeat(Math.min(step.depth, 30)) + '- [' + (step.done ? 'x' : ' ') + '] ' + singleLine(step.title)));
  return lines.join('\n');
}

export function projectMaterialsMarkdown(project, state, exportedDate = new Date().toISOString().slice(0, 10)) {
  const tasks = (state.entities || []).filter(item =>
    item.kind !== 'project' && projectOf(state, item)?.id === project.id);
  const projectTaskIds = new Set(tasks.map(item => item.id));
  const belongs = record => record.entityId === project.id || projectTaskIds.has(record.entityId);
  const ideas = (state.inspirations || []).filter(belongs);
  const inbox = (state.inbox || []).filter(belongs);
  const header = [marker(project.id), '# ' + singleLine(project.title), '',
    '更新日期：' + exportedDate, '分类：' + singleLine(categoryOf(state, project)), '', '## 项目说明', '', block(project.notes), '', '## 项目目录', ''];
  if (project.steps?.length) {
    header.push(...taskStepRows(project).map(step =>
      '  '.repeat(Math.min(step.depth, 30)) + '- [' + (step.done ? 'x' : ' ') + '] ' + singleLine(step.title)));
  } else header.push('（暂无项目子分类）');
  header.push('', '## 关联任务', '');
  if (tasks.length) {
    const order = { month: 0, week: 1, day: 2 };
    header.push(...tasks.sort((a, b) => (order[a.kind] ?? 3) - (order[b.kind] ?? 3) ||
      String(a.period || '').localeCompare(String(b.period || ''))).map(task => taskLine(task, state)));

  } else header.push('（暂无关联任务）');
  header.push('', '## 灵感', '');
  if (ideas.length) header.push(...ideas.map(idea => {
    const source = idea.entityId === project.id ? project : state.entities.find(item => item.id === idea.entityId);
    const path = source?.steps?.find(step => step.id === idea.stepId);
    return '- ' + singleLine(idea.title) + '（' + singleLine(categoryOf(state, idea)) +
      (source ? '，关联：' + singleLine(source.title) : '') +
      (path ? ' / ' + singleLine(path.title) : '') + '）' +
      (clean(idea.body) ? '\n' + block(idea.body) : '');
  }));
  else header.push('（暂无灵感）');
  header.push('', '## 收集箱', '');
  if (inbox.length) header.push(...inbox.map(item => {
    const source = item.entityId === project.id ? project : state.entities.find(row => row.id === item.entityId);
    return '- ' + singleLine(item.title) + '（分类：' + singleLine(categoryOf(state, item)) + '）' + (source ? '（关联：' + singleLine(source.title) + '）' : '') +
      (clean(item.notes) ? '\n' + block(item.notes) : '');
  }));
  else header.push('（暂无收集记录）');
  header.push('');
  return header.join('\n');
}

async function getExistingFile(directory, name) {
  try { return await directory.getFileHandle(name); }
  catch (error) { if (notFound(error)) return null; throw error; }
}

async function saveTextFile(directory, name, value, expectedMarker = '') {
  const existing = await getExistingFile(directory, name);
  if (existing) {
    if (!expectedMarker) return false;
    const current = await (await existing.getFile()).text();
    if (!current.startsWith(expectedMarker + '\n')) {
      throw new Error('已存在同名的项目资料文件，FocusOS 不会覆盖其他应用或项目的内容。');
    }
  }
  const handle = existing || await directory.getFileHandle(name, { create: true });
  const writer = await handle.createWritable();
  try { await writer.write(value); await writer.close(); }
  catch (error) {
    try { await writer.abort?.(); } catch {}
    throw error;
  }
  return true;
}

export async function writeProjectMaterials(directory, project, state, today = new Date().toISOString().slice(0, 10)) {
  if (!directory || directory.kind !== 'directory') throw new Error('请选择可以写入的项目文件夹。');
  const metaDirectory = await directory.getDirectoryHandle('FocusOS', { create: true });
  const content = projectMaterialsMarkdown(project, state, today);
  await saveTextFile(metaDirectory, projectFileName, content, marker(project.id));
  await saveTextFile(directory, 'README.md', '# ' + singleLine(project.title) +
    '\n\n' + clean(project.notes) + '\n\n项目规划与关联记录保存在 `FocusOS/项目资料.md`。\n');
  for (const folder of projectSubdirectories) await directory.getDirectoryHandle(folder, { create: true });
  return { name: directory.name, updatedAt: today };
}

export async function createProjectDirectory(parent, project, state, today = new Date().toISOString().slice(0, 10)) {
  if (!parent || parent.kind !== 'directory') throw new Error('请先选择用于保存项目的父目录。');
  const name = projectFolderName(project.title);
  try {
    await parent.getDirectoryHandle(name);
    throw new Error('该父目录下已经存在同名文件夹，请选择已有文件夹进行关联，或修改项目名称。');
  } catch (error) {
    if (!notFound(error)) throw error;
  }
  const directory = await parent.getDirectoryHandle(name, { create: true });
  await writeProjectMaterials(directory, project, state, today);
  return directory;
}
