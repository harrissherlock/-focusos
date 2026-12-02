export async function listProjectFolders(parent) {
  const rows = [];
  for await (const [name, handle] of parent.entries()) {
    if (handle.kind === 'directory' && !name.startsWith('.')) rows.push({ name, handle });
  }
  return rows.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN', { numeric: true }));
}

export function childFolderPath(parentPath, name) {
  const parent = parentPath.trim().replace(/[\\/]+$/, '');
  return parent ? parent + '\\' + name : '';
}

function windowsPathKey(value) {
  return (value || '').trim().replaceAll('/', '\\').replace(/\\+$/, '').toLowerCase();
}

export async function findLinkedProject(row, projects, handles, parentPath = '') {
  const path = windowsPathKey(childFolderPath(parentPath, row.name));
  for (const project of projects) {
    const linked = handles.get(`project-${project.id}`);
    if (linked) {
      if (await row.handle.isSameEntry(linked)) return project;
    } else if (path && path === windowsPathKey(project.folderPath)) {
      return project;
    }
  }
  return null;
}
