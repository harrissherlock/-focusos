import test from 'node:test';
import assert from 'node:assert/strict';
import { assistantRequest } from '../api/assistant.js';
import { assistantContext, assistantPage, reminderCandidates } from '../src/assistant.js';
import { emptyState, upsert, dueTaskReminders, scheduleTaskReminder, validateState } from '../src/domain.js';

const endpoint = 'http://localhost:3000/api/assistant';
const env = { OPENAI_API_KEY: 'test-openai-key', DEEPSEEK_API_KEY: 'test-deepseek-key', FOCUSOS_AI_ACCESS_TOKEN: 'test-access-token' };

function post(data, headers = {}) {
  return new Request(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer test-access-token', ...headers },
    body: JSON.stringify(data)
  });
}

const question = { provider: 'openai', question: '哪些任务完成了？', context: { scope: '按日查任务', groups: [] } };

test('assistant exposes only configuration metadata and requires an access token on hosted deployments', async () => {
  const result = await assistantRequest(new Request(endpoint), { env });
  assert.equal(result.headers.get('cache-control'), 'no-store');
  const config = await result.json();
  assert.equal(config.requiresToken, true);
  assert.equal(config.providers.find(p => p.id === 'openai').configured, true);
  assert.doesNotMatch(JSON.stringify(config), /test-openai-key|test-deepseek-key|test-access-token/);

  const locked = await assistantRequest(post(question), { env: { OPENAI_API_KEY: 'test-key' } });
  assert.equal(locked.status, 503);
  assert.equal((await assistantRequest(post(question, { Authorization: 'Bearer wrong' }), { env })).status, 401);
  assert.equal((await assistantRequest(post(question, { Origin: 'https://other.example' }), { env })).status, 403);
});

test('assistant calls the configured OpenAI or DeepSeek endpoint using server credentials', async () => {
  for (const [provider, url, key, model, maximum] of [
    ['openai', 'https://api.openai.com/v1/chat/completions', 'test-openai-key', 'gpt-test', 'max_completion_tokens'],
    ['deepseek', 'https://api.deepseek.com/chat/completions', 'test-deepseek-key', 'deepseek-test', 'max_tokens']
  ]) {
    let called = 0;
    const res = await assistantRequest(post({ ...question, provider, baseUrl: 'https://other.example' }), {
      env: { ...env, OPENAI_MODEL: 'gpt-test', DEEPSEEK_MODEL: 'deepseek-test' },
      fetchProvider: async (endpoint, init) => {
        called++;
        assert.equal(endpoint, url);
        assert.equal(init.headers.Authorization, 'Bearer ' + key);
        assert.equal(init.redirect, 'error');
        const body = JSON.parse(init.body);
        assert.equal(body.model, model);
        assert.ok(body[maximum] > 0);
        assert.equal(body.tools, undefined);
        assert.deepEqual(JSON.parse(body.messages[1].content), { question: question.question, context: question.context });
        return Response.json({ choices: [{ message: { content: '完成测试。' }, finish_reason: 'stop' }] });
      }
    });
    assert.equal(called, 1);
    assert.deepEqual(await res.json(), { answer: '完成测试。', model, truncated: false });
  }
});

test('assistant rejects malformed, large, and unconfigured requests before any provider call', async () => {
  let calls = 0;
  const fetchProvider = async () => { calls++; };
  const invalidProviders = ['__proto__', 'other', { toString: null }];
  for (const provider of invalidProviders) {
    assert.equal((await assistantRequest(post({ ...question, provider }), { env, fetchProvider })).status, 400);
  }
  assert.equal((await assistantRequest(post({ ...question, question: ' ' }), { env, fetchProvider })).status, 400);
  assert.equal((await assistantRequest(post({ ...question, context: { text: '中'.repeat(24_000) } }), { env, fetchProvider })).status, 400);
  assert.equal((await assistantRequest(post(question), { env: {}, allowWithoutToken: true, fetchProvider })).status, 503);
  assert.equal(calls, 0);
});

test('assistant reports provider errors and timeouts without echoing provider details', async () => {
  const blocked = await assistantRequest(post(question), {
    env, fetchProvider: async () => new Response('private upstream response', { status: 401 })
  });
  assert.equal(blocked.status, 502);
  assert.doesNotMatch(await blocked.text(), /private upstream response/);

  const timeout = await assistantRequest(post(question), {
    env, timeout: 5,
    fetchProvider: async (_url, { signal }) => new Promise((resolve, reject) => {
      const delayed = setTimeout(() => resolve(new Response()), 250);
      signal.addEventListener('abort', () => { clearTimeout(delayed); reject(signal.reason); }, { once: true });
    })
  });
  assert.equal(timeout.status, 504);
});

test('assistant uses the selected date and omits descriptions, credentials and file paths', () => {
  const state = emptyState();
  upsert(state, { id: 'day', kind: 'day', title: '整理试验数据', notes: 'private note', completedAt: '2026-11-17', status: 'done' }, '2026-11-17');
  upsert(state, { id: 'project', kind: 'project', title: '试验项目', manualProgress: 45, folderPath: 'private path' }, '2026-11-17');
  state.inbox.push({ id: 'private-entry', title: 'private inbox' });
  const day = assistantContext(state, 'day', '2026-11-17');
  assert.equal(day.start, '2026-11-17');
  assert.match(JSON.stringify(day), /整理试验数据/);
  assert.doesNotMatch(JSON.stringify(day), /private|试验项目/);
  assert.doesNotMatch(JSON.stringify(assistantContext(state, 'day', '2026-11-18')), /整理试验数据/);
  const projects = assistantContext(state, 'projects', '2026-11-17');
  assert.match(JSON.stringify(projects), /试验项目.*45%/);
  assert.doesNotMatch(JSON.stringify(projects), /private path/);
});

test('assistant retains accurate totals and escapes answers and preview records', () => {
  const state = emptyState();
  for (let index = 0; index < 17; index++) {
    upsert(state, { id: 'task-' + index, kind: 'day', title: '<img src=x>' + index }, '2026-11-17');
  }
  const day = assistantContext(state, 'day', '2026-11-17');
  const open = day.groups.find(group => group.title === '未完成任务');
  assert.equal(open.total, 17);
  assert.equal(open.records.length, 12);
  const html = assistantPage(state, {
    scope: 'day', date: '2026-11-17', question: '', configuration: null,
    result: { answer: '<script>alert(1)</script>', model: 'test', truncated: true }
  });
  assert.match(html, /另有 5 条，仅计入总数/);
  assert.doesNotMatch(html, /<img|<script>/);
});

test('structured assistant actions return only valid review fields or numbered reminder suggestions', async () => {
  const draft = { summary: '完成报告', challenges: '两项顺延', nextSteps: '整理数据' };
  for (const [intent, response, expected] of [
    ['review', { ...draft, extra: 'ignore' }, { draft }],
    ['reminders', { reminders: [{ number: 1, reason: '临近截止', time: '2026-11-19T09:00' }] },
      { reminders: [{ number: 1, reason: '临近截止' }] }]
  ]) {
    const reply = await assistantRequest(post({ ...question, intent }), {
      env,
      fetchProvider: async (_url, init) => {
        const body = JSON.parse(init.body);
        assert.deepEqual(body.response_format, { type: 'json_object' });
        assert.match(body.messages[0].content, /JSON/);
        return Response.json({ choices: [{ message: { content: JSON.stringify(response) } }] });
      }
    });
    assert.deepEqual(await reply.json(), { ...expected, model: 'gpt-5.4-mini' });
  }
});

test('structured assistant actions reject invalid, out-of-range and truncated results', async () => {
  for (const [intent, content, finish_reason] of [
    ['reminders', '{"reminders":[{"number":99,"reason":"紧急"}]}', 'stop'],
    ['review', '{"summary":"复盘","challenges":1,"nextSteps":"跟进"}', 'stop'],
    ['review', '{"summary":"复盘","challenges":"推迟","nextSteps":"跟进"}', 'length'],
    ['review', 'not JSON', 'stop']
  ]) {
    const reply = await assistantRequest(post({ ...question, intent }), {
      env, fetchProvider: async () => Response.json({ choices: [{ message: { content }, finish_reason }] })
    });
    assert.equal(reply.status, 502);
  }
});

test('reminder candidates exclude ineligible tasks and send only numbered task summaries', () => {
  const state = emptyState();
  const today = '2026-11-18';
  upsert(state, { id: 'important', kind: 'day', title: '重要任务', priority: '重要', notes: 'private description' }, today);
  upsert(state, { id: 'due', kind: 'week', title: '临近截止的任务', deadline: '2026-11-19' }, today);
  upsert(state, { id: 'archived', kind: 'day', title: '旧任务', archived: true }, today);
  upsert(state, { id: 'done', kind: 'day', title: '已完成', status: 'done' }, today);
  upsert(state, { id: 'already', kind: 'day', title: '有提醒', remindAt: '2026-11-19T09:00' }, today);
  assert.deepEqual(reminderCandidates(state, today).map(item => item.id), ['due', 'important']);
  const context = assistantContext(state, 'reminders', today);
  assert.match(context.groups[0].records[0], /编号 1.*临近截止的任务.*2026-11-19/);
  assert.doesNotMatch(JSON.stringify(context), /private description|有提醒|旧任务/);
});

test('saving a future reminder preserves existing data and makes it due at the selected minute', () => {
  const state = emptyState();
  upsert(state, { id: 'task', kind: 'day', title: '复核图表' }, '2026-11-18');
  const now = new Date('2026-11-18T09:00');
  assert.throws(() => scheduleTaskReminder(state, 'task', '2026-11-18T09:00', now), /晚于当前/);
  assert.throws(() => scheduleTaskReminder(state, 'task', '2026-11-31T11:00', now), /有效/);
  const changed = scheduleTaskReminder(state, 'task', '2026-11-18T09:05', now);
  assert.equal(state.entities[0].remindAt, undefined);
  assert.throws(() => scheduleTaskReminder(changed, 'task', '2026-11-18T09:10', now), /已设置提醒/);
  const reloaded = validateState(JSON.parse(JSON.stringify(changed)));
  assert.deepEqual(dueTaskReminders(reloaded, now), []);
  assert.deepEqual(dueTaskReminders(reloaded, new Date('2026-11-18T09:05')), [
    { id: 'task', title: '复核图表', time: '2026-11-18T09:05' }
  ]);
  reloaded.entities[0].status = 'done';
  assert.deepEqual(dueTaskReminders(reloaded, new Date('2026-11-18T09:05')), []);
});
