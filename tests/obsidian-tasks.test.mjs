import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, upsert, rollForward, resume, validateState } from '../src/domain.js';
import { monthlyNote, parseMonthlyTasks, prepareMonthlyImport, dailyTasksFromImport } from '../src/obsidian-tasks.js';

const sample = [
  '---', 'tags: daily', '---',
  '- **周五（13/11）**',
  '- [x] 归纳方案',
  '- [ ] 整理资料',
  '---',
  '- **周六-周日（14-15/11）**',
  '- [X] 休息',
  '## 周一（16/11）',
  '- [ ] 整理资料',
  '- ### 周三（18/11）',
  '- [ ] <font size=5><strong>检查项目 [[进度|记录]]</strong></font>',
  '~~~md',
  '- [ ] 示例',
  '~~~',
  '## 周四（19/11）',
  '- [ ] 查看草稿'
].join('\n');

function file(name, body, path = '') {
  const blob = new File([body], name);
  if (path) Object.defineProperty(blob, 'webkitRelativePath', { value: path });
  return blob;
}

test('Obsidian month files infer year and month without reading attachments', async () => {
  assert.equal(monthlyNote('任务/2025/April.md', '2026').year, '2025');
  assert.equal(monthlyNote('2026-11.md').month, 11);
  assert.equal(monthlyNote('11月.md', '2026').month, 11);
  assert.equal(monthlyNote('November.md'), null);
  const result = await prepareMonthlyImport([
    file('November.md', sample, '任务/2026/November.md'),
    { name: 'November.md', webkitRelativePath: '任务/2026/attachments/November.md', text: () => assert.fail('read attachment') },
    { name: 'project.pdf', text: () => assert.fail('read non-Markdown') }
  ]);
  assert.equal(result.entries.length, 6);
  assert.equal(result.skippedFiles, 2);
});

test('dated groups preserve ranges, checkboxes and text formatting safely', () => {
  const note = monthlyNote('任务/2026/November.md');
  const { tasks, warnings } = parseMonthlyTasks(sample, note);
  assert.equal(warnings.length, 0);
  assert.deepEqual(tasks.map(({ start, end, title, done }) => [start, end, title, done]), [
    ['2026-11-13', '2026-11-13', '归纳方案', true],
    ['2026-11-13', '2026-11-13', '整理资料', false],
    ['2026-11-14', '2026-11-15', '休息', true],
    ['2026-11-16', '2026-11-16', '整理资料', false],
    ['2026-11-18', '2026-11-18', '检查项目 记录', false],
    ['2026-11-19', '2026-11-19', '查看草稿', false]
  ]);
});

test('invalid dates and undated tasks are reported without inheriting a date', () => {
  const note = monthlyNote('2025/February.md');
  const text = '## 28/2\n- [X] 有效\n## 29/2\n- [x] 无效\n### 其他记录\n- [ ] 无日期';
  const found = parseMonthlyTasks(text, note);
  assert.equal(found.tasks.length, 1);
  assert.equal(found.warnings.length, 2);
  const crossYear = parseMonthlyTasks('## 31/12 - 1/1\n- [ ] 跨年任务', monthlyNote('2025/December.md'));
  assert.equal(crossYear.tasks[0].end, '2026-01-01');
});

test('import retains task history and does not replace existing plans', async () => {
  const state = emptyState();
  const today = '2026-11-18';
  upsert(state, { id: 'project-1', kind: 'project', title: '现有项目' }, today);
  const { entries } = await prepareMonthlyImport([file('November.md', sample)], '2026');
  const withBacklog = dailyTasksFromImport(state, entries, 'backlog', today);
  assert.equal(state.entities.length, 1);
  state.entities.push(...withBacklog);
  const restored = validateState(JSON.parse(JSON.stringify(state)));
  assert.equal(restored.entities[0].id, 'project-1');
  assert.equal(withBacklog.find(e => e.title === '归纳方案').completedAt, '2026-11-13');
  assert.equal(withBacklog.find(e => e.title === '休息').obsidianTask.end, '2026-11-15');
  const backlog = withBacklog.filter(e => e.title === '整理资料');
  assert.equal(backlog.length, 2);
  assert.deepEqual(backlog.map(e => [e.status, e.reviewAt]), [['paused', '2026-11-23'], ['paused', '2026-11-23']]);
  rollForward(restored, '2026-11-20');
  assert.equal(restored.entities.find(e => e.id === backlog[0].id).period, '2026-11-16');
  resume(restored, backlog[0].id, null, '2026-11-23');
  assert.equal(restored.entities.find(e => e.id === backlog[0].id).period, '2026-11-23');
  assert.equal(restored.entities.find(e => e.id === backlog[0].id).originalPeriod, '2026-11-16');
  const scheduled = dailyTasksFromImport(emptyState(), entries, 'today', today);
  assert.equal(scheduled.find(e => e.title === '查看草稿').period, '2026-11-19');
  assert.ok(scheduled.filter(e => e.title === '整理资料').every(e => e.status === 'active' && e.period === today));
});

test('re-import skips the same source even after reordering, edits in FocusOS or a changed checkbox', async () => {
  const first = await prepareMonthlyImport([file('November.md', sample, '任务/2026/November.md')]);
  const state = emptyState();
  state.entities.push(...dailyTasksFromImport(state, first.entries, 'today', '2026-11-18'));
  state.entities.find(e => e.title === '归纳方案').title = '更新后的标题';
  const edited = sample.replace('- [x] 归纳方案', '- [ ] 新事项\n- [ ] 归纳方案');
  const next = await prepareMonthlyImport([file('November.md', edited)], '2026');
  const additions = dailyTasksFromImport(state, next.entries, 'today', '2026-11-18');
  assert.deepEqual(additions.map(e => e.title), ['新事项']);
  assert.equal(state.entities.find(e => e.title === '更新后的标题').status, 'done');
});
