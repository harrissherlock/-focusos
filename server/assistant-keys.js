import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { providers, readPayload } from '../api/assistant.js';

const keyFormat = /^[!-~]{1,512}$/;
const localHosts = new Set(['localhost', '127.0.0.1', '[::1]']);
const loopback = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

export function isDirectLocalRequest(request, url) {
  const headers = request.headers;
  return loopback.has(request.socket.remoteAddress) && localHosts.has(url.hostname) &&
    !headers.forwarded && !headers['x-forwarded-for'] && !headers['x-forwarded-host'];
}

export function localKeyStore(directory = process.platform === 'win32'
  ? join(process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local'), 'FocusOS', 'ai')
  : join(homedir(), '.config', 'focusos', 'ai')) {
  const fileFor = provider => join(directory, provider + '.key');
  return {
    async read() {
      const entries = await Promise.all(Object.keys(providers).map(async provider => {
        try {
          const key = (await readFile(fileFor(provider), 'utf8')).trim();
          return [provider, keyFormat.test(key) ? key : ''];
        } catch (error) {
          if (error.code === 'ENOENT') return [provider, ''];
          throw error;
        }
      }));
      return Object.fromEntries(entries);
    },
    async write(provider, key) {
      if (typeof provider !== 'string' || !Object.hasOwn(providers, provider)) throw new Error('未知的 API 服务。');
      const path = fileFor(provider);
      if (key === null) { await rm(path, { force: true }); return; }
      if (typeof key !== 'string' || !keyFormat.test(key)) throw new Error('无效的 API 密钥。');
      await mkdir(directory, { recursive: true, mode: 0o700 });
      const temporary = join(directory, randomUUID() + '.tmp');
      try {
        await writeFile(temporary, key, { flag: 'wx', mode: 0o600 });
        await rename(temporary, path);
      } finally {
        await rm(temporary, { force: true });
      }
    }
  };
}

export async function changeLocalAssistantKey(request, { store, direct }) {
  const headers = { 'Cache-Control': 'no-store' };
  const fail = (status, error) => Response.json({ error }, { status, headers });
  if (!direct || request.headers.get('origin') !== new URL(request.url).origin ||
      !['same-origin', null].includes(request.headers.get('sec-fetch-site'))) {
    return fail(403, '请在这台电脑的 localhost 页面设置密钥。');
  }
  if (request.method !== 'PUT') return fail(405, '仅支持保存本机密钥设置。');
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return fail(415, '请求需要使用 JSON。');
  }
  const { provider, apiKey } = await readPayload(request) || {};
  if (typeof provider !== 'string' || !Object.hasOwn(providers, provider)) return fail(400, '请选择有效的 AI 服务。');
  const key = typeof apiKey === 'string' ? apiKey.trim() : apiKey;
  if (key !== null && (typeof key !== 'string' || !keyFormat.test(key))) {
    return fail(400, '请粘贴有效的 API 密钥，密钥中间不能有空格或换行。');
  }
  try {
    await store.write(provider, key);
    return Response.json({ savedLocally: key !== null }, { headers });
  } catch {
    return fail(500, '无法更新本机 AI 设置，请检查当前用户的文件写入权限。');
  }
}
