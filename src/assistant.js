import { boardColumns, dayTaskOverview, labels, progress, reviewOverview, validDate } from './domain.js';
import { escape as esc } from './markdown.js';

export const assistantScopes = {
  day: '按日查任务', week: '周度任务与复盘', month: '月度任务与复盘', projects: '项目进度'
};

export const assistantQuestions = {
  day: '这一天完成了什么？还有哪些任务没有完成？',
  week: '根据这周的完成和顺延情况，给我一份复盘和下周建议。',
  month: '总结这个月的成果，列出下个月可以优先安排的事项。',
  projects: '哪些项目需要优先推进？请根据已有进度给出建议。'
};

const statuses = { active: '进行中', done: '已完成', paused: '已暂缓' };

function group(title, records, maximum = 12) {
  return { title, total: records.length, records: records.slice(0, maximum) };
}

export function assistantContext(state, scope, date) {
  if (!Object.hasOwn(assistantScopes, scope)) throw new Error('请选择有效的查询范围。');
  if (scope !== 'projects' && !validDate(date)) throw new Error('请选择有效日期。');
  if (scope === 'projects') {
    const projects = state.entities.filter(item => item.kind === 'project' && !item.archived);
    return {
      scope: assistantScopes[scope],
      groups: [group('项目', projects.map(item => {
        const p = progress(state, item);
        return [item.title, statuses[item.status], p.label + ' ' + p.percent + '%', item.deadline && '截止 ' + item.deadline]
          .filter(Boolean).join(' · ');
      }), 30)]
    };
  }

  if (scope === 'day') {
    const { daily, board } = dayTaskOverview(state, date);
    const stages = new Map(boardColumns);
    const dayRows = daily.map(({ task, status, completedAt }) => ({
      status, record: [task.title, task.priority, completedAt && completedAt !== date && '实际完成于 ' + completedAt]
        .filter(Boolean).join(' · ')
    }));
    return {
      scope: assistantScopes[scope], start: date, end: date,
      groups: [
        ...[['done', '已完成任务'], ['open', '未完成任务'], ['paused', '已暂缓任务']].map(([status, title]) =>
          group(title, dayRows.filter(row => row.status === status).map(row => row.record))),
        group('看板卡片', board.map(task => task.title + ' · ' +
          (task.completedAt === date ? '已完成' : task.stage === 'done' ? '当日未完成' : stages.get(task.stage))))
      ]
    };
  }

  const { start, end, completed, boardCompleted, rollovers, paused, pending } = reviewOverview(state, scope, date);
  const importantFirst = [...pending].sort((a, b) => Number(b.priority === '重要') - Number(a.priority === '重要'));
  const taskName = task => labels[task.kind] + ' · ' + task.title;
  return {
    scope: assistantScopes[scope], start, end,
    groups: [
      group('已完成事项', completed.map(task => taskName(task) + ' · ' + task.completedAt)),
      group('已完成看板卡片', boardCompleted.map(task => task.title + ' · ' + task.completedAt)),
      group('顺延事项', rollovers.map(taskName)),
      group('本期暂缓事项', paused.map(taskName)),
      group('仍在进行的本期事项', importantFirst.map(task => taskName(task) + ' · ' + task.priority))
    ]
  };
}

export function assistantPage(state, assistant) {
  const { scope, date, provider, configuration, configError, busy, error, result, question, token } = assistant;
  const context = assistantContext(state, scope, date);
  const choices = configuration?.providers || [];
  const available = choices.some(choice => choice.configured);
  const ready = available && !configuration.locked;
  const blocked = configuration?.locked && available;
  const disabled = busy || !ready ? 'disabled' : '';
  const option = (id, label, selected) => `<option value="${id}" ${id === selected ? 'selected' : ''}>${esc(label)}</option>`;
  const details = context.groups.map(({ title, total, records }) =>
    `<section><h3>${esc(title)} <span class="badge">${total}</span></h3>
      ${records.length ? '<ul>' + records.map(record => '<li>' + esc(record) + '</li>').join('') + '</ul>' : '<p>暂无记录</p>'}
      ${total > records.length ? `<p class="section-copy">另有 ${total - records.length} 条，仅计入总数。</p>` : ''}</section>`).join('');
  return `<div class="page-heading"><div><h2>AI 助手</h2><p>查询任务进度、梳理复盘或生成下一步建议。</p></div></div>
    <div class="assistant-layout">
      <section class="panel">
        <form id="assistant-form">
          <div class="form-row">
            <label>查询范围<select name="scope" ${busy ? 'disabled' : ''}>${Object.entries(assistantScopes).map(([id, label]) => option(id, label, scope)).join('')}</select></label>
            ${scope !== 'projects' ? `<label>查询日期<input name="date" type="date" value="${esc(date)}" required ${busy ? 'disabled' : ''}></label>` : ''}
          </div>
          <label>AI 服务<select name="provider" ${disabled}>${choices.filter(choice => choice.configured).map(choice => option(choice.id, choice.label + ' · ' + choice.model, provider)).join('') || '<option>等待配置</option>'}</select></label>
          ${ready && configuration.requiresToken ? `<label>FocusOS 访问口令<input name="token" type="password" autocomplete="off" value="${esc(token)}" required ${disabled}></label>` : ''}
          <label>你的问题<textarea name="question" rows="4" maxlength="1200" required placeholder="用自然语言提问" ${busy ? 'disabled' : ''}>${esc(question)}</textarea></label>
          <details class="assistant-context"><summary>${esc(context.start ? (context.start === context.end ? context.start : context.start + ' 至 ' + context.end) : context.scope)} · 查看将发送的记录</summary>${details}</details>
          <p class="section-copy">发送时，问题和所列记录会交给所选 AI 服务。请先检查内容。</p>
          <div class="tool-actions"><button type="submit" class="pill" ${disabled}>${busy ? '正在查询…' : '发送给 AI'}</button>
            <button type="button" class="text-button" data-action="assistant-example" ${busy ? 'disabled' : ''}>使用示例问题</button></div>
          ${configError ? '<p class="error-message" role="alert">' + esc(configError) + '</p>' : ''}
          ${configuration && (!available || blocked) ? `<p class="section-copy">${blocked ? '请在服务端配置 FOCUSOS_AI_ACCESS_TOKEN。' : '请在服务端配置 OPENAI_API_KEY 或 DEEPSEEK_API_KEY，然后刷新页面。'}</p>` : ''}
          ${!configuration && !configError ? '<p class="section-copy" role="status">正在读取 API 配置…</p>' : ''}
          ${error ? '<p class="error-message" role="alert">' + esc(error) + '</p>' : ''}
        </form>
      </section>
      <section class="panel assistant-answer" aria-live="polite">
        <div class="panel-head"><h2>AI 回复</h2>${result ? `<span class="badge">${esc(result.model)}</span>` : ''}</div>
        ${result ? `<div class="long-text">${esc(result.answer)}</div>${result.truncated ? '<p class="section-copy">回复达到长度上限，可以缩小查询范围后重试。</p>' : ''}`
          : `<p class="section-copy">${busy ? '等待模型回复。' : '发送问题后，回复会显示在这里。'}</p>`}
      </section>
    </div>`;
}
