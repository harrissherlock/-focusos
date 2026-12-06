import { dateKey, reviewDate, validDate, validateEntity, uid } from './domain.js';
import { hash } from './local.js';

const months = 'january february march april may june july august september october november december'.split(' ');
const maxFileSize = 2 * 1024 * 1024;
const maxTasks = 10000;
const monthName = /^(?:0?[1-9]|1[0-2])(?:月)?$/;

export function monthlyNote(path, fallbackYear = '') {
  const parts = path.replaceAll('\\', '/').split('/');
  if (parts.some(part => part.startsWith('.') || /^attachments$/i.test(part))) return null;
  const filename = parts.pop();
  if (!/\.md$/i.test(filename)) return null;
  const stem = filename.slice(0, -3).trim().toLowerCase();
  const named = /^([1-9]\d{3})[-_ ]+(0?[1-9]|1[0-2]|[a-z]+)(?:月)?$/.exec(stem);
  const monthToken = named?.[2] || stem;
  const month = monthName.test(monthToken)
    ? Number.parseInt(monthToken, 10)
    : months.findIndex(name => name === monthToken || name.slice(0, 3) === monthToken) + 1;
  const year = named?.[1] || [...parts].reverse().find(part => /^[1-9]\d{3}$/.test(part)) || String(fallbackYear);
  return month && /^[1-9]\d{3}$/.test(year) ? { year, month, filename, path } : null;
}

function plainText(text) {
  return text.replace(/<\/?(?:font|strong|b|em|i|span|mark|del|s|u|br|h[1-6])\b[^>]*>/gi, '')
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
    .replace(/\[\[([^\]]+)\]\]/g, '$1')
    .replace(/!?\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/(\*\*|__|~~|`)(.+?)\1/g, '$2').trim();
}

function isoDate(year, month, day) {
  return [year, String(month).padStart(2, '0'), String(day).padStart(2, '0')].join('-');
}

function dateSection(line, note) {
  const text = plainText(line).replace(/^\s*(?:(?:#{1,6}|[-*+•])\s+){0,2}/, '').replace(/^•\s*/, '').replace(/\s+#{1,6}$/, '').trim();
  const heading = text.replace(/[（(]\s*/g, ' ').replace(/\s*[）)]/g, '').trim();
  const content = heading.replace(/^(?:(?:周|星期)[一二三四五六日天](?:\s*[-–—至]\s*(?:周|星期)?[一二三四五六日天])?\s*)/, '');
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(content);
  const single = /^(\d{1,2})\s*\/\s*(\d{1,2})$/.exec(content);
  const range = /^(\d{1,2})(?:\s*\/\s*(\d{1,2}))?\s*[-–—至]\s*(\d{1,2})\s*\/\s*(\d{1,2})$/.exec(content);
  const chinese = /^(\d{1,2})月(\d{1,2})日$/.exec(content);
  if (!iso && !single && !range && !chinese) return null;
  let start, end;
  if (iso) start = end = content;
  else if (single) start = end = isoDate(note.year, single[2], single[1]);
  else if (chinese) start = end = isoDate(note.year, chinese[1], chinese[2]);
  else {
    const month = Number(range[2] || range[4]);
    start = isoDate(note.year, month, range[1]);
    const endMonth = Number(range[4]);
    const endYear = month === 12 && endMonth === 1 ? Number(note.year) + 1 : note.year;
    end = isoDate(endYear, endMonth, range[3]);
  }
  return validDate(start) && validDate(end) && start <= end ? { start, end } : false;
}

export function parseMonthlyTasks(body, note) {
  const tasks = [], warnings = [], counts = new Map();
  let section = null, fence = null, previous = null;
  const lines = body.replace(/^\uFEFF/, '').split(/\r?\n/);
  const firstProperty = lines.slice(1).findIndex(line => line.trim() && !line.trimStart().startsWith('#'));
  const yamlEnd = lines.findIndex((line, index) => index > 0 && /^(?:---|\.\.\.)\s*$/.test(line));
  const hasFrontMatter = lines[0] === '---' && firstProperty >= 0 && firstProperty + 1 < yamlEnd &&
    /^[\p{L}\p{N}_][^:\[\]{}]*:\s*(?:\S.*)?$/u.test(lines[firstProperty + 1]);
  for (let index = hasFrontMatter ? yamlEnd + 1 : 0; index < lines.length; index++) {
    const line = lines[index], trimmed = line.trim();
    const marker = /^(\x60{3,}|~{3,})(.*)$/.exec(trimmed);
    if (fence) {
      if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()) fence = null;
      continue;
    }
    if (marker) { fence = marker[1]; previous = null; continue; }
    const checkbox = /^(\s*)(?:[-*+]|\d+[.)])\s+\[([ xX])\]\s+(.+)$/.exec(line);
    if (checkbox) {
      const rawTitle = checkbox[3].trim();
      const title = plainText(rawTitle);
      if (!title) {
        warnings.push(`${note.path} 第 ${index + 1} 行缺少任务标题`);
        previous = null;
        continue;
      }
      const { start, end } = section || { start: '', end: '' };
      const identity = JSON.stringify([note.year, note.filename.toLowerCase(), start, end, title.replace(/\s+/g, ' ')]);
      const occurrence = (counts.get(identity) || 0) + 1;
      counts.set(identity, occurrence);
      const notes = /!?\[\[[^\]]+\]\]|\[[^\]]+\]\(/.test(rawTitle) ? rawTitle : '';
      const task = { start, end, title, notes, done: checkbox[2].toLowerCase() === 'x', path: note.path, line: index + 1, identity: JSON.stringify([identity, occurrence]) };
      tasks.push(task);
      previous = { task, indent: checkbox[1].length };
      continue;
    }
    const heading = dateSection(line, note);
    if (heading !== null || /^\s*(?:[-*+•]\s*)?(?:#{1,6}\s+|(?:周|星期)[一二三四五六日天])/.test(line) ||
        /^(?:-\s*){3,}$|^(?:\*\s*){3,}$|^(?:_\s*){3,}$/.test(trimmed)) {
      section = heading || null;
      previous = null;
      if (heading === false) warnings.push(`${note.path} 第 ${index + 1} 行的日期无效`);
      continue;
    }
    if (!trimmed || !previous || /^<!-- focusos-(?:id|info):/.test(trimmed)) continue;
    const reference = /^[-*+]?\s*(?:!?\[\[|!?\[[^\]]+\]\(|<?https?:\/\/)/i.test(trimmed);
    const indent = line.length - line.trimStart().length;
    if (reference || indent > previous.indent && !/^[-*+]\s+/.test(trimmed)) {
      previous.task.notes += (previous.task.notes ? '\n' : '') + trimmed;
    } else {
      previous = null;
    }
  }
  return { tasks, warnings };
}

export async function readDiaryFiles(root) {
  const sources = [];
  async function readYear(directory, prefix) {
    for await (const [name, entry] of directory.entries()) {
      const path = prefix + '/' + name;
      if (entry.kind !== 'file' || !monthlyNote(path)) continue;
      const file = await entry.getFile();
      sources.push({ name, webkitRelativePath: path, size: file.size, text: () => file.text() });
    }
  }
  if (/^[1-9]\d{3}$/.test(root.name)) {
    await readYear(root, root.name);
  } else {
    for await (const [name, entry] of root.entries()) {
      if (entry.kind === 'directory' && /^[1-9]\d{3}$/.test(name)) await readYear(entry, root.name + '/' + name);
    }
  }
  return sources;
}

export async function prepareMonthlyImport(files, fallbackYear = '') {
  const tasks = [], warnings = [];
  let skippedFiles = 0;
  for (const file of files) {
    const path = file.webkitRelativePath || file.name;
    const note = monthlyNote(path, fallbackYear);
    if (!note) { skippedFiles++; continue; }
    if (file.size > maxFileSize) { warnings.push(`${path} 超过 2 MB`); continue; }
    const parsed = parseMonthlyTasks(await file.text(), note);
    if (tasks.length + parsed.tasks.length > maxTasks) throw new Error('单次最多导入 10,000 项，请按年份分批选择。');
    tasks.push(...parsed.tasks);
    warnings.push(...parsed.warnings);
  }
  const unique = new Map();
  for (const { identity, ...task } of tasks) {
    if (!unique.has(identity)) unique.set(identity, task);
  }
  const entries = await Promise.all([...unique].map(async ([identity, task]) => ({ ...task, key: await hash(identity) })));
  entries.sort((a, b) => b.start.localeCompare(a.start));
  return { entries, warnings, skippedFiles };
}

export function importGroup(task, today) {
  if (!task.start) return 'undated';
  if (task.start > today) return 'future';
  if (task.done) return 'completed';
  return task.end < today ? 'past' : 'current';
}

export function importedTaskKeys(state) {
  return new Set(state.entities.map(item => item.obsidianTask?.key).filter(Boolean));
}

export function dailyTasksFromImport(state, selected, pastAction, today = dateKey(), undatedDate = '') {
  const known = importedTaskKeys(state);
  const items = [];
  for (const task of selected) {
    if (known.has(task.key)) continue;
    const start = task.start || undatedDate;
    if (!validDate(start)) throw new Error('请为选中的无日期任务指定导入日期。');
    if (!task.start && start > today && task.done) throw new Error('已完成的无日期任务不能使用未来日期。');
    const group = importGroup({ ...task, start, end: task.end || start }, today);
    const paused = group === 'past' && pastAction !== 'today';
    const activeToday = !task.done && (group === 'current' || group === 'past' && !paused);
    const id = uid();
    items.push(validateEntity(state, {
      id, kind: 'day',
      title: task.title.slice(0, 200),
      notes: [task.title.length > 200 ? task.title : '', task.notes].filter(Boolean).join('\n'),
      period: activeToday ? today : start,
      originalPeriod: start,
      status: task.done ? 'done' : paused ? 'paused' : 'active',
      completedAt: task.done ? start : '',
      reviewAt: paused ? reviewDate('day', today) : '',
      suspendedBy: paused ? id : '',
      obsidianTask: { key: task.key, path: task.path, start: task.start, end: task.end },
      history: [{ action: 'obsidian-import', period: start, at: today }]
    }, today));
    known.add(task.key);
  }
  return items;
}
