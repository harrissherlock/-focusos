import test from 'node:test';
import assert from 'node:assert/strict';
import { listProjectFolders, childFolderPath, findLinkedProject } from '../src/project-folders.js';

test('enumerates only visible direct child directories without inspecting their contents', async () => {
  const unvisited = { kind: 'directory', entries: () => assert.fail('opened a child directory') };
  const parent = {
    async *entries() {
      yield ['Project 10', unvisited];
      yield ['readme.md', { kind: 'file', getFile: () => assert.fail('read a project file') }];
      yield ['.git', unvisited];
      yield ['Project 2', unvisited];
    }
  };
  const rows = await listProjectFolders(parent);
  assert.deepEqual(rows.map(row => row.name), ['Project 2', 'Project 10']);
  assert.equal(rows[0].handle, unvisited);
  assert.deepEqual(await listProjectFolders({ async *entries() {} }), []);
});

test('recognizes directories by handle identity and does not merge same-name projects', async () => {
  const realHandle = {};
  const differentHandle = {};
  const sameName = { id: 'other', title: 'Project', folderPath: 'D:\\Other\\Project' };
  const linked = { id: 'same', title: 'Renamed in FocusOS', archived: true };
  const row = { name: 'Project', handle: { isSameEntry: async handle => handle === realHandle } };
  const handles = new Map([['project-other', differentHandle], ['project-same', realHandle]]);
  assert.equal(await findLinkedProject(row, [sameName], handles), null);
  assert.equal(await findLinkedProject(row, [sameName, linked], handles), linked);
});

test('finds path-only associations when the supplied Windows parent path matches', async () => {
  const project = { id: 'path-only', folderPath: 'D:/Projects/Example/' };
  const row = { name: 'Example' };
  assert.equal(await findLinkedProject(row, [project], new Map(), ' d:\\projects\\ '), project);
  assert.equal(await findLinkedProject(row, [project], new Map(), 'D:\\Other'), null);
  assert.equal(await findLinkedProject(row, [project], new Map()), null);
  assert.equal(childFolderPath(' C:\\ ', '项目'), 'C:\\项目');
  assert.equal(childFolderPath('\\\\nas\\projects\\', '项目'), '\\\\nas\\projects\\项目');
});
