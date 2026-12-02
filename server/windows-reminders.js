import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { copyFile, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { readPayload } from '../api/assistant.js';

const directory = join(process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local'), 'FocusOS', 'reminders');
const scripts = ['register.ps1', 'notify.ps1'];

function runRegistration(path, plan) {
  return new Promise((resolve, reject) => {
    const exe = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const child = spawn(exe, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path, '-PlanPath', plan], {
      windowsHide: true, stdio: 'ignore', timeout: 60000
    });
    child.once('error', reject);
    child.once('exit', code => code === 0 ? resolve() : reject(new Error('Windows Task Scheduler registration failed.')));
  });
}

export function windowsReminderStore(root = directory, run = runRegistration) {
  const file = join(root, 'reminders.json');
  const read = async () => {
    try { return JSON.parse(await readFile(file, 'utf8')); }
    catch (error) { if (error.code === 'ENOENT') return { enabled: false, reminders: [] }; throw error; }
  };
  let updates = Promise.resolve();
  async function update(plan) {
    await mkdir(root, { recursive: true });
    const previous = await read();
    if (JSON.stringify(previous) === JSON.stringify(plan)) return previous;
    await Promise.all(scripts.map(name => copyFile(new URL('./windows/' + name, import.meta.url), join(root, name))));
    const nextPath = join(root, randomUUID() + '.json');
    await writeFile(nextPath, JSON.stringify(plan), { flag: 'wx' });
    try {
      await run(join(root, 'register.ps1'), nextPath);
      await rename(nextPath, file);
    } catch (error) {
      const rollbackPath = join(root, randomUUID() + '.json');
      try {
        await writeFile(rollbackPath, JSON.stringify(previous), { flag: 'wx' });
        await run(join(root, 'register.ps1'), rollbackPath);
      } catch { /* Keep the last published reminder plan. */ }
      finally { await rm(rollbackPath, { force: true }); }
      throw error;
    } finally { await rm(nextPath, { force: true }); }
    return plan;
  }
  return {
    read,
    write(plan) {
      const next = updates.then(() => update(plan));
      updates = next.catch(() => {});
      return next;
    }
  };
}

export async function windowsReminderRequest(request, { store, direct, supported = process.platform === 'win32' }) {
  const json = (data, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
  if (!direct || !supported) return json({ supported: false, enabled: false });
  if (request.method === 'GET') {
    const plan = await store.read();
    return json({ supported, enabled: plan.enabled, count: plan.reminders.length });
  }
  if (request.method !== 'PUT') return json({ error: '不支持此请求。' }, 405);
  if (request.headers.get('origin') !== new URL(request.url).origin) return json({ error: '请在 Windows 本机打开 FocusOS 后设置。' }, 403);
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') return json({ error: '请求需要使用 JSON。' }, 415);
  const plan = await readPayload(request, 1024 * 1024);
  if (typeof plan?.enabled !== 'boolean' || !Array.isArray(plan.reminders)) return json({ error: '提醒数据无效或超过 1 MB。' }, 400);
  const keys = new Set();
  for (const row of plan.reminders) {
    const at = new Date(row?.at);
    if (typeof row?.id !== 'string' || row.id.length > 300 || typeof row.title !== 'string' ||
        row.title.length > 200 || !Number.isFinite(at.getTime()) || at.toISOString() !== row.at) {
      return json({ error: '提醒日期或任务数据无效。' }, 400);
    }
    const key = row.id + '/' + row.at;
    if (keys.has(key)) return json({ error: '提醒记录重复。' }, 400);
    keys.add(key);
  }
  try {
    const saved = await store.write({
      enabled: plan.enabled,
      reminders: plan.enabled ? plan.reminders.map(({ id, title, at }) => ({ id, title, at })) : []
    });
    return json({ supported, enabled: saved.enabled, count: saved.reminders.length });
  } catch { return json({ error: 'Windows 任务计划程序未能更新提醒，请检查当前账号能否创建计划任务。' }, 500); }
}
