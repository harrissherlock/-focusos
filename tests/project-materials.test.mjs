import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { join, basename } from 'node:path';
import { tmpdir } from 'node:os';
import { emptyState, upsert, saveTaskStep, saveInspiration, saveInbox } from '../src/domain.js';
import { createProjectDirectory, projectFolderName, projectMaterialsMarkdown, projectSubdirectories, writeProjectMaterials } from '../src/project-materials.js';

const notFound = () => Object.assign(new Error('Not found'), { name: 'NotFoundError' });
const mismatch = () => Object.assign(new Error('Wrong entry type'), { name: 'TypeMismatchError' });

class NodeFileHandle {
  constructor(path) { this.path = path; this.name = basename(path); this.kind = 'file'; }
  async getFile() { return { text: async () => readFile(this.path, 'utf8') }; }
}
NodeFileHandle.prototype.createWritable = async function () {
  const file = this;
  let next = '';
  return {
    async write(value) { next = String(value); },
    async close() { await writeFile(file.path, next, 'utf8'); },
    async abort() { next = ''; }
  };
};
class NodeDirectoryHandle {
  constructor(path) { this.path = path; this.kind = 'directory'; this.name = basename(path); }
  async getDirectoryHandle(name, { create = false } = {}) {
    const target = join(this.path, name);
    try {
      const info = await stat(target);
      if (!info.isDirectory()) throw mismatch();
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      if (!create) throw notFound();
      await mkdir(target);
    }
    return new NodeDirectoryHandle(target);
  }
  async getFileHandle(name, { create = false } = {}) {
    const target = join(this.path, name);
    try {
      const info = await stat(target);
      if (!info.isFile()) throw mismatch();
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      if (!create) throw notFound();
      await writeFile(target, '', { flag: 'wx' });
    }
    return new NodeFileHandle(target);
  }
}

function workspace() {
  let s = emptyState();
  upsert(s, { id: 'p', title: '数据标注', kind: 'project', notes: '采集训练数据并准备标注工具' }, '2026-11-23');
  upsert(s, { id: 'm', title: '数据集准备', kind: 'month', projectId: 'p' }, '2026-11-23');
  upsert(s, { id: 'w', title: '整理标注流程', kind: 'week', parentId: 'm' }, '2026-11-23');
  upsert(s, { id: 'd', title: '制作标注软件', kind: 'day', parentId: 'w' }, '2026-11-23');
  s = saveTaskStep(s, 'p', { title: '调研' });
  const parentId = s.entities.find(e => e.id === 'p').steps[0].id;
  s = saveTaskStep(s, 'p', { title: '数据标注软件制作', parentId });
  s = saveInspiration(s, { id: 'idea', title: '尝试半自动标注', body: '使用预训练模型', category: '科研', entityId: 'p' });
  s = saveInbox(s, { id: 'inbox', title: '收集公开数据集', entityId: 'p' });
  return s;
}

test('new projects write actual directories and Markdown documents on disk', async t => {
  const root = await mkdtemp(join(tmpdir(), 'focusos-materials-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const state = workspace(), project = state.entities.find(e => e.id === 'p');
  const directory = await createProjectDirectory(new NodeDirectoryHandle(root), project, state, '2026-11-23');
  assert.equal(directory.kind, 'directory');
  assert.equal(directory.name, '数据标注');
  assert.deepEqual((await readdir(join(root, '数据标注'))).sort(),
    ['FocusOS', 'README.md', ...projectSubdirectories].sort());
  const exported = await readFile(join(root, '数据标注', 'FocusOS', '项目资料.md'), 'utf8');
  assert.match(exported, /<!-- FocusOS Project p -->/);
  for (const term of ['数据标注软件制作', '数据集准备', '整理标注流程', '制作标注软件', '尝试半自动标注', '收集公开数据集']) {
    assert.ok(exported.includes(term), term);
  }
  assert.match(await readFile(join(root, '数据标注', 'README.md'), 'utf8'), /项目规划与关联记录/);
});
test('existing project documents update without altering unrelated README material', async t => {
  const root = await mkdtemp(join(tmpdir(), 'focusos-existing-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const state = workspace(), project = state.entities.find(e => e.id === 'p');
  const directory = await createProjectDirectory(new NodeDirectoryHandle(root), project, state, '2026-11-23');
  await writeFile(join(root, '数据标注', 'README.md'), '私人项目说明，请勿覆盖');
  upsert(state, { ...project, notes: '更新后的科研任务', id: 'p' }, '2026-11-24');
  await writeProjectMaterials(directory, state.entities.find(e => e.id === 'p'), state, '2026-11-24');
  assert.equal(await readFile(join(root, '数据标注', 'README.md'), 'utf8'), '私人项目说明，请勿覆盖');
  assert.match(await readFile(join(root, '数据标注', 'FocusOS', '项目资料.md'), 'utf8'), /更新后的科研任务/);
});
test('existing same-name directories and invalid project names are rejected safely', async t => {
  const root = await mkdtemp(join(tmpdir(), 'focusos-collision-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const state = workspace(), project = state.entities.find(e => e.id === 'p');
  await mkdir(join(root, '数据标注'));
  await writeFile(join(root, '数据标注', 'README.md'), '已经存在的内容');
  await assert.rejects(createProjectDirectory(new NodeDirectoryHandle(root), project, state), /已经存在同名文件夹/);
  assert.deepEqual(await readdir(join(root, '数据标注')), ['README.md']);
  assert.equal(await readFile(join(root, '数据标注', 'README.md'), 'utf8'), '已经存在的内容');
  for (const value of ['../escape', 'A/B', 'CON', 'LPT1.txt', '包含:冒号', '']) {
    assert.throws(() => projectFolderName(value), /无法作为 Windows 文件夹名称/);
  }
  assert.equal(projectFolderName('科研 Project 01'), '科研 Project 01');
});
test('project material export never replaces files owned by another project', async t => {
  const root = await mkdtemp(join(tmpdir(), 'focusos-safe-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const state = workspace(), project = state.entities.find(e => e.id === 'p');
  const dir = await createProjectDirectory(new NodeDirectoryHandle(root), project, state);
  const document = join(root, '数据标注', 'FocusOS', '项目资料.md');
  await writeFile(document, '# 自行维护的项目文档\n');
  await assert.rejects(writeProjectMaterials(dir, project, state), /不会覆盖其他应用或项目/);
  assert.equal(await readFile(document, 'utf8'), '# 自行维护的项目文档\n');
});
test('Markdown exporter retains hierarchy and generates a compact project snapshot', () => {
  const s = workspace(), text = projectMaterialsMarkdown(s.entities.find(e => e.id === 'p'), s, '2026-11-23');
  assert.match(text, /更新日期：2026-11-23/);
  assert.match(text, /  - \[ \] 数据标注软件制作/);
  assert.match(text, /## 项目说明/);
  assert.match(text, /## 灵感/);
});
