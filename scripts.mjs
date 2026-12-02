import { cp, mkdir, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';
import { Readable } from 'node:stream';
import { assistantRequest } from './api/assistant.js';
import { changeLocalAssistantKey, isDirectLocalRequest, localKeyStore } from './server/assistant-keys.js';

import { workspaceStore, workspaceSyncRequest } from './server/workspace-sync.js';
import { windowsReminderStore, windowsReminderRequest } from './server/windows-reminders.js';
import { softwareGithubRequest } from './server/software-github.js';

if (process.argv[2] === 'build') {
  await rm('dist', { recursive: true, force: true });
  await mkdir('dist', { recursive: true });
  await cp('src', 'dist', { recursive: true });
  console.log('Built dist/');
} else {
  const args = process.argv.slice(3);
  const port = Number(args[args.indexOf('--port') + 1]) || Number(process.env.PORT) || 3000;
  const root = resolve('src');
  const keyStore = localKeyStore();
  const syncStore = workspaceStore(process.env.FOCUSOS_SYNC_DIR || (process.platform === 'win32'
    ? join(process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local'), 'FocusOS', 'workspace')
    : join(homedir(), '.local', 'share', 'focusos', 'workspace')));
  const reminderStore = windowsReminderStore();
  const apiRoutes = ['/api/assistant', '/api/assistant/key', '/api/workspace-sync', '/api/windows-reminders', '/api/software-github'];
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
          if (url.pathname === '/api/workspace-sync') reply = await workspaceSyncRequest(request, { store: syncStore, token: process.env.FOCUSOS_SYNC_TOKEN });
          else if (url.pathname === '/api/windows-reminders') reply = await windowsReminderRequest(request, { store: reminderStore, direct });
          else if (url.pathname === '/api/assistant/key') reply = await changeLocalAssistantKey(request, { store: keyStore, direct });
          else if (url.pathname === '/api/software-github') reply = await softwareGithubRequest(request,{direct});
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
  }).listen(port, '0.0.0.0', () => console.log(`http://localhost:${port}`));
}
