import { cp, mkdir, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';
import { Readable } from 'node:stream';
import { assistantRequest } from './api/assistant.js';
import { changeLocalAssistantKey, isDirectLocalRequest, localKeyStore } from './server/assistant-keys.js';

import { workspaceStore, workspaceSyncRequest, workspaceStorageStatus } from './server/workspace-sync.js';
import { importLegacyWorkspace, sqliteWorkspaceStore } from './server/sqlite-workspace.js';
import { windowsReminderStore, windowsReminderRequest } from './server/windows-reminders.js';

const dataRoot = process.platform === 'win32'
  ? join(process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local'), 'FocusOS')
  : join(process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share'), 'focusos');
const sqlitePath = resolve(process.env.FOCUSOS_SQLITE_PATH || join(dataRoot, 'data', 'focusos.sqlite'));
const legacyDirectory = process.env.FOCUSOS_SYNC_DIR || join(dataRoot, 'workspace');
const sourceRoot = resolve('src');
if (sqlitePath === sourceRoot || sqlitePath.startsWith(sourceRoot + sep)) {
  throw new Error('SQLite 数据库文件必须存放在网页源代码目录之外。');
}

if (process.argv[2] === 'build') {
  await rm('dist', { recursive: true, force: true });
  await mkdir('dist', { recursive: true });
  await cp('src', 'dist', { recursive: true });
  console.log('Built dist/');
} else if (process.argv[2] === 'backup') {
  const store = sqliteWorkspaceStore(sqlitePath);
  try {
    await importLegacyWorkspace(store, workspaceStore(legacyDirectory));
    const name = 'focusos-' + new Date().toISOString().replace(/[:.]/g, '-') + '.sqlite';
    const target = resolve(process.argv[3] || join(dataRoot, 'backups', name));
    console.log('SQLite 备份已保存：' + await store.backup(target));
  } finally { store.close(); }
} else {
  const args = process.argv.slice(3);
  const port = Number(args[args.indexOf('--port') + 1]) || Number(process.env.PORT) || 3000;
  const root = resolve('src');
  const keyStore = localKeyStore();
  const syncStore = sqliteWorkspaceStore(sqlitePath);
  const imported = await importLegacyWorkspace(syncStore, workspaceStore(legacyDirectory));
  if (imported) console.log('已将历史同步版本迁移到 SQLite：' + imported + ' 个版本。');
  const reminderStore = windowsReminderStore();
  const apiRoutes = ['/api/assistant', '/api/assistant/key', '/api/workspace-sync', '/api/workspace-storage', '/api/windows-reminders'];
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
  createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://' + (req.headers.host || 'localhost'));
      if (apiRoutes.includes(url.pathname)) {
        const method = req.method;
        const init = { method, headers: req.headers };
        if (!['GET', 'HEAD'].includes(method)) Object.assign(init, { body: Readable.toWeb(req), duplex: 'half' });
        const loopback = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
        const localHost = ['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname);
        const request = new Request(url, init);
        const direct = isDirectLocalRequest(req, url);
        let reply;
        try {
          if (url.pathname === '/api/workspace-sync') reply = await workspaceSyncRequest(request, {
            store: syncStore, token: process.env.FOCUSOS_SYNC_TOKEN, direct
          });
          else if (url.pathname === '/api/workspace-storage') reply = workspaceStorageStatus(request, { direct });
          else if (url.pathname === '/api/windows-reminders') reply = await windowsReminderRequest(request, { store: reminderStore, direct });
          else if (url.pathname === '/api/assistant/key') reply = await changeLocalAssistantKey(request, { store: keyStore, direct });
          else reply = await assistantRequest(request, { allowWithoutToken: loopback && localHost, localKeys: direct ? await keyStore.read() : null });
        } catch {
          const headers = { 'Cache-Control': 'no-store' };
          if (url.pathname === '/api/workspace-sync') headers['Access-Control-Allow-Origin'] = '*';
          reply = Response.json({ error: '无法读取或保存服务数据。' }, { status: 500, headers });
        }
        res.writeHead(reply.status, Object.fromEntries(reply.headers));
        res.end(Buffer.from(await reply.arrayBuffer()));
        return;
      }
      const path = resolve(root, '.' + decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname));
      if (!path.startsWith(root + sep)) { res.writeHead(403).end(); return; }
      const data = await readFile(path);
      res.setHeader('Content-Type', types[extname(path)] || 'application/octet-stream');
      res.end(data);
    } catch {
      res.writeHead(404).end();
    }
  }).listen(port, '0.0.0.0', () => console.log(`http://localhost:${port} (SQLite: ${sqlitePath})`));
}
