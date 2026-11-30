import { mkdir, readdir, readFile, writeFile, link, rm } from 'node:fs/promises';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import { join } from 'node:path';
import { readPayload } from '../api/assistant.js';
import { keepDeletedRecords } from '../src/domain.js';
import { checkSyncSnapshot } from '../src/workspace-sync.js';

const retained = 30;
const kind = /^([1-9]\d*)\.json$/;
const initial = { revision: 0, at: '', snapshot: null };

export function workspaceStore(directory) {
  const pathFor = revision => join(directory, revision + '.json');
  async function revisions() {
    await mkdir(directory, { recursive: true, mode: 0o700 });
    return (await readdir(directory)).flatMap(name => {
      const match = name.match(kind);
      return match && Number.isSafeInteger(Number(match[1])) ? [Number(match[1])] : [];
    }).sort((a, b) => b - a);
  }
  async function get(revision) {
    if (revision === 0) return initial;
    try { return JSON.parse(await readFile(pathFor(revision), 'utf8')); }
    catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  }
  async function latest() {
    for (const revision of await revisions()) {
      const row = await get(revision);
      if (row) return row;
    }
    return initial;
  }
  return {
    get, latest,
    async history() {
      const versions = await Promise.all((await revisions()).slice(0, retained).map(get));
      return versions.filter(Boolean).map(({ revision, at }) => ({ revision, at }));
    },
    async write(expected, snapshot) {
      const current = await latest();
      if (current.revision !== expected) return null;
      const row = { revision: expected + 1, at: new Date().toISOString(), snapshot };
      const temporary = join(directory, randomUUID() + '.tmp');
      try {
        await writeFile(temporary, JSON.stringify(row), { flag: 'wx', mode: 0o600 });
        // Linking a complete file creates the revision only if no other request has published it.
        await link(temporary, pathFor(row.revision));
      } catch (error) {
        if (error.code === 'EEXIST') return null;
        throw error;
      } finally {
        await rm(temporary, { force: true });
      }
      const obsolete = (await revisions()).slice(retained);
      await Promise.allSettled(obsolete.map(revision => rm(pathFor(revision), { force: true })));
      return row;
    }
  };
}

export async function workspaceSyncRequest(request, { store, token }) {
  const headers = {
    'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type'
  };
  const json = (data, status = 200) => Response.json(data, { status, headers });
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (!token) return json({ error: '请先在同步服务器设置 FOCUSOS_SYNC_TOKEN。' }, 503);
  const actual = Buffer.from(request.headers.get('authorization') || '');
  const expected = Buffer.from('Bearer ' + token);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return json({ error: '同步口令不正确。' }, 401);

  const params = new URL(request.url).searchParams;
  const recycle = params.get('recycle') === '1';
  const revisionResult = row => {
    if (recycle) return json({ ...row, recycle: true });
    if (!row.snapshot) return json(row);
    const { trash, ...snapshot } = row.snapshot;
    return json({ ...row, snapshot });
  };
  if (request.method === 'GET') {
    if (params.has('history')) return json({ versions: await store.history() });
    if (!params.has('revision')) return revisionResult(await store.latest());
    const revision = Number(params.get('revision'));
    if (!Number.isSafeInteger(revision) || revision < 1) return json({ error: '版本编号无效。' }, 400);
    const row = await store.get(revision);
    return row ? revisionResult(row) : json({ error: '该历史版本已不在保留范围。' }, 404);
  }

  if (request.method !== 'PUT') return json({ error: '不支持此请求。' }, 405);
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') return json({ error: '请求需要使用 JSON。' }, 415);
  const payload = await readPayload(request, 10 * 1024 * 1024);
  if (!Number.isSafeInteger(payload?.revision) || payload.revision < 0) return json({ error: '版本编号无效或数据超过 10 MB。' }, 400);
  let snapshot;
  try { snapshot = checkSyncSnapshot(payload.snapshot); }
  catch { return json({ error: '同步的数据格式或关联关系无效。' }, 400); }
  if (!recycle && !Object.hasOwn(payload.snapshot, 'trash')) {
    const current = await store.latest();
    if (current.revision !== payload.revision) return json({ error: '服务器有更新的版本，请先同步。' }, 409);
    snapshot.trash = keepDeletedRecords({ ...snapshot, trash: current.snapshot?.trash || [] });
  }
  const written = await store.write(payload.revision, snapshot);
  return written ? revisionResult(written) : json({ error: '服务器有更新的版本，请先同步。' }, 409);
}
