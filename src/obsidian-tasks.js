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
  const text = plainText(line).replace(/^\s*(?:(?:#{1,6}|[-*+•])\s+){0,2}/, '').trim();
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
  let section = null, fence = null;
  const text = body.replace(/^\uFEFF/, '').replace(/^---\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)(?=\r?\n|$)/, '');
  for (const [index, line] of text.split(/\r?\n/).entries()) {
    const marker = /^\s*(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()) fence = null;
      continue;
    }
    if (marker) { fence = marker[1]; continue; }
    const checkbox = /^\s*(?:[-*+]|\d+[.)])\s+\[([ xX])\]\s+(.+)$/.exec(line);
    if (!checkbox) {
      const heading = dateSection(line, note);
      if (heading !== null) section = heading;
      else if (/^\s*(?:[-*+•]\s+)?(?:#{1,6}\s+|(?:周|星期)[一二三四五六日天])/.test(line)) section = null;
      continue;
    }
    const title = plainText(checkbox[2]);
    if (!section || !title) { warnings.push(`${note.path} 第 ${index + 1} 行`); continue; }
    const identity = JSON.stringify([note.year, note.filename.toLowerCase(), section.start, section.end, title.replace(/\s+/g, ' ')]);
    const occurrence = (counts.get(identity) || 0) + 1;
    counts.set(identity, occurrence);
    tasks.push({ ...section, title, done: checkbox[1].toLowerCase() === 'x', path: note.path, identity: JSON.stringify([identity, occurrence]) });
  }
  return { tasks, warnings };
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
  if (task.start > today) return 'future';
  if (task.done) return 'completed';
  return task.end < today ? 'past' : 'current';
}

export function importedTaskKeys(state) {
  return new Set(state.entities.map(item => item.obsidianTask?.key).filter(Boolean));
}

export function dailyTasksFromImport(state, selected, pastAction, today = dateKey()) {
  const known = importedTaskKeys(state);
  const items = [];
  for (const task of selected) {
    if (known.has(task.key)) continue;
    const group = importGroup(task, today);
    const paused = group === 'past' && pastAction !== 'today';
    const activeToday = !task.done && (group === 'current' || group === 'past' && !paused);
    const id = uid();
    items.push(validateEntity(state, {
      id, kind: 'day',
      title: task.title.slice(0, 200),
      notes: task.title.length > 200 ? task.title : '',
      period: activeToday ? today : task.start,
      originalPeriod: task.start,
      status: task.done ? 'done' : paused ? 'paused' : 'active',
      completedAt: task.done ? task.start : '',
      reviewAt: paused ? reviewDate('day', today) : '',
      suspendedBy: paused ? id : '',
      obsidianTask: { key: task.key, path: task.path, start: task.start, end: task.end },
      history: [{ action: 'obsidian-import', period: task.start, at: today }]
    }, today));
    known.add(task.key);
  }
  return items;
}
