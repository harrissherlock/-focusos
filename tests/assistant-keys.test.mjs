import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assistantRequest } from '../api/assistant.js';
import { changeLocalAssistantKey, isDirectLocalRequest, localKeyStore } from '../server/assistant-keys.js';
import { assistantPage } from '../src/assistant.js';
import { emptyState } from '../src/domain.js';

const origin = 'http://localhost:3000';
const url = new URL('/api/assistant/key', origin);
const key = 'test-local-key';
function change(payload, headers = {}) {
  return new Request(url, {
    method: 'PUT',
    headers: { Origin: origin, 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(payload)
  });
}

test('local key configuration requires a direct same-origin browser request', async () => {
  const request = { headers: {}, socket: { remoteAddress: '127.0.0.1' } };
  assert.equal(isDirectLocalRequest(request, url), true);
  assert.equal(isDirectLocalRequest(request, new URL('http://192.0.2.5:3000')), false);
  assert.equal(isDirectLocalRequest({ ...request, headers: { 'x-forwarded-for': '192.0.2.5' } }, url), false);
  assert.equal(isDirectLocalRequest({ ...request, socket: { remoteAddress: '192.0.2.5' } }, url), false);
  const options = { direct: true, store: { write() { assert.fail('unexpected write'); } } };
  const payload = { provider: 'deepseek', apiKey: key };
  assert.equal((await changeLocalAssistantKey(change(payload, { Origin: 'http://unrelated.test' }), options)).status, 403);
  assert.equal((await changeLocalAssistantKey(change(payload, { 'Sec-Fetch-Site': 'same-site' }), options)).status, 403);
  assert.equal((await changeLocalAssistantKey(change(payload), { ...options, direct: false })).status, 403);
  assert.equal((await changeLocalAssistantKey(change({ ...payload, provider: '../outside' }), options)).status, 400);
  assert.equal((await changeLocalAssistantKey(change({ ...payload, apiKey: 'test\nkey' }), options)).status, 400);
  assert.equal((await changeLocalAssistantKey(change({ provider: 'deepseek' }), options)).status, 400);
});

test('the local UI can save, replace and remove a provider key without exposing it to the browser', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'focusos-local-key-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const settings = { direct: true, store: localKeyStore(directory) };
  assert.equal((await settings.store.read()).deepseek, '');
  const save = await changeLocalAssistantKey(change({ provider: 'deepseek', apiKey: key }), settings);
  assert.deepEqual(await save.json(), { savedLocally: true });
  assert.equal((await localKeyStore(directory).read()).deepseek, key);
  if (process.platform !== 'win32') assert.equal((await stat(join(directory, 'deepseek.key'))).mode & 0o777, 0o600);
  await settings.store.write('openai', 'second-service');
  await changeLocalAssistantKey(change({ provider: 'deepseek', apiKey: 'replacement-test-key' }), settings);
  const localKeys = await localKeyStore(directory).read();
  assert.deepEqual(localKeys, { openai: 'second-service', deepseek: 'replacement-test-key' });

  const config = await assistantRequest(new Request(origin + '/api/assistant'), { env: {}, allowWithoutToken: true, localKeys });
  const data = await config.json();
  assert.equal(data.canManageKeys, true);
  assert.equal(data.providers.find(item => item.id === 'deepseek').savedLocally, true);
  assert.doesNotMatch(JSON.stringify(data), /replacement-test-key|second-service/);

  const reply = await assistantRequest(new Request(origin + '/api/assistant', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider: 'deepseek', question: '测试', context: {} })
  }), {
    env: { DEEPSEEK_API_KEY: 'environment-key' }, allowWithoutToken: true, localKeys,
    fetchProvider: async (_url, request) => {
      assert.equal(request.headers.Authorization, 'Bearer replacement-test-key');
      return Response.json({ choices: [{ message: { content: '测试回复' } }] });
    }
  });
  assert.equal((await reply.json()).answer, '测试回复');
  await changeLocalAssistantKey(change({ provider: 'deepseek', apiKey: null }), settings);
  assert.deepEqual(await settings.store.read(), { openai: 'second-service', deepseek: '' });
  const hosted = await assistantRequest(new Request(origin + '/api/assistant'), { env: {} });
  const hostedConfiguration = await hosted.json();
  assert.equal(hostedConfiguration.canManageKeys, false);
  const view = { scope: 'day', date: '2026-11-18', question: '', token: '' };
  assert.match(assistantPage(emptyState(), { ...view, configuration: data }), /设置 API 密钥/);
  assert.doesNotMatch(assistantPage(emptyState(), { ...view, configuration: hostedConfiguration }), /设置 API 密钥/);
});
