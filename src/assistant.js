import { boardColumns, dateKey, dayTaskOverview, labels, progress, reviewOverview, shiftPeriod, validDate } from './domain.js';
import { escape as esc } from './markdown.js';

export const assistantScopes = {
  day: '按日查任务', week: '周度任务与复盘', month: '月度任务与复盘', projects: '项目进度'
};

export const assistantQuestions = {
  day: '这一天完成了什么？还有哪些任务没有完成？',
  week: '根据这周的完成和顺延情况，给我一份复盘和下周建议。',
  month: '总结这个月的成果，列出下个月可以优先安排的事项。',
  projects: '哪些项目需要优先推进？请根据已有进度给出建议。',
  reminders: '请从候选任务中找出最值得提醒的事项，并说明原因。',
  operations: '请根据当前任务记录提出可执行的优先级、项目归属、说明或暂缓调整建议。'
};

export const assistantIntents = { query: '辅助查询', review: 'AI 复盘', reminders: '提醒建议', operations: '批量修改建议' };
const statuses = { active: '进行中', done: '已完成', paused: '已暂缓' };

function group(title, records, maximum = 12) {
  return { title, total: records.length, records: records.slice(0, maximum) };
}

export function reminderCandidates(state, today) {
  const soon = shiftPeriod('day', today, 7);
  const deadlinePriority = item => item.deadline && item.deadline <= soon ? item.deadline : '9999-12-31';
  return state.entities.filter(item => !item.archived && item.status === 'active' && !item.remindAt)
    .sort((a, b) => deadlinePriority(a).localeCompare(deadlinePriority(b)) ||
      Number(b.priority === '重要') - Number(a.priority === '重要') ||
      (b.rollovers || 0) - (a.rollovers || 0) || a.period.localeCompare(b.period));
}

export function assistantContext(state, scope, date, candidates) {
  if (scope === 'operations') {
    const projects=state.entities.filter(x=>x.kind==='project'&&!x.archived).slice(0,40).map(x=>({id:x.id,title:x.title}));
    const items=state.entities.filter(x=>x.kind!=='project'&&!x.archived&&x.status==='active').slice(0,40)
      .map(x=>({id:x.id,kind:x.kind,title:x.title,priority:x.priority,projectId:x.projectId||'',period:x.period,notes:String(x.notes||'').slice(0,500)}));
    return {scope:'AI 修改候选',items,projects,groups:[
      {title:'可修改的事项',total:items.length,records:items.map(x=>x.title+' · '+x.id+(x.notes?' · 当前说明：'+x.notes:''))},
      {title:'可选项目',total:projects.length,records:projects.map(x=>x.title+' · '+x.id)}]};
  }
  if (scope === 'reminders') {
    const items = candidates ?? reminderCandidates(state, date);
    return {
      scope: '任务提醒建议', date,
      groups: [{ title: '提醒候选', total: items.length, records: items.slice(0, 12).map((item, index) =>
        [`编号 ${index + 1}`, labels[item.kind], item.title, item.priority, item.period && '所属周期 ' + item.period,
          item.deadline && '截止 ' + item.deadline, item.rollovers > 0 && '顺延 ' + item.rollovers + ' 次'].filter(Boolean).join(' · ')) }]
    };
  }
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

function assistantResult(state, result) {
  if (result.operations) {
    const names={priority:'修改优先级',project:'修改所属项目',notes:'修改说明',pause:'移入待办库'};
    return '<h3>待确认的 AI 修改建议</h3>'+
      (result.operations.map(op=>{
        const target=state.entities.find(e=>e.id===op.id);
        return '<p><strong>'+esc(target?.title||'记录已变更')+'</strong> · '+esc(names[op.action]||op.action)+
          (op.value===undefined?'':'：'+esc(String(op.value).slice(0,200)))+'</p>';
      }).join('')||'<p>当前没有需要修改的记录。</p>')+
      (result.operations.length?'<button type="button" class="pill" data-action="assistant-apply-operations">确认并应用修改</button>':'');
  }
  if (result.draft) {
    return `<p class="section-copy">${esc(result.start)} 至 ${esc(result.end)}</p>
      ${[['完成情况', 'summary'], ['问题与改进', 'challenges'], ['下一周期安排', 'nextSteps']].map(([label, key]) =>
        `<h3>${label}</h3><p class="long-text">${esc(result.draft[key])}</p>`).join('')}
      <button type="button" class="pill" data-action="assistant-use-review">编辑并保存 AI 初稿</button>`;
  }
  if (result.reminders) {
    return result.reminders.map(({ id, reason }) => {
      const task = state.entities.find(item => item.id === id);
      if (!task || task.archived || task.status !== 'active') return '';
      return `<div class="assistant-reminder"><h3>${esc(task.title)}</h3><p class="long-text">${esc(reason)}</p>
        ${task.remindAt ? `<span class="badge">已设置 ${esc(task.remindAt.replace('T', ' '))}</span>`
          : `<button type="button" class="text-button" data-action="assistant-set-reminder" data-id="${esc(id)}">设置提醒</button>`}
      </div>`;
    }).join('') || '<p class="section-copy">暂无需要添加提醒的事项。</p>';
  }
  return `<div class="long-text">${esc(result.answer)}</div>${result.truncated ? '<p class="section-copy">回复达到长度上限，可以缩小查询范围后重试。</p>' : ''}`;
}

function scheduledReminders(state) {
  const now = new Date();
  const upcoming = state.entities.filter(item => !item.archived && item.status === 'active' && item.remindAt && new Date(item.remindAt) > now)
    .sort((a, b) => a.remindAt.localeCompare(b.remindAt));
  return `<h3>即将到期的提醒</h3>${upcoming.length
    ? `<ul class="assistant-scheduled">${upcoming.slice(0, 8).map(task =>
      `<li><button type="button" class="list-link" data-action="detail" data-id="${esc(task.id)}">${esc(task.title)}</button><small>${esc(task.remindAt.replace('T', ' '))}</small></li>`).join('')}</ul>
      ${upcoming.length > 8 ? `<p class="section-copy">另有 ${upcoming.length - 8} 条。</p>` : ''}`
    : '<p class="section-copy">暂无待提醒事项。</p>'}`;
}

export function assistantPage(state, assistant) {
  const { scope, date, provider, configuration, configError, busy, error, result, question, token, intent = 'query' } = assistant;
  const reminding = intent === 'reminders';
  const context = assistantContext(state, reminding ? 'reminders' : intent === 'operations' ? 'operations' : scope, reminding ? dateKey() : date);
  const scopeOptions = intent === 'review' ? [['week', '周度复盘'], ['month', '月度复盘']] : Object.entries(assistantScopes);
  const choices = configuration?.providers || [];
  const available = choices.some(choice => choice.configured);
  const ready = available && !configuration.locked;
  const blocked = configuration?.locked && available;
  const disabled = busy || !ready ? 'disabled' : '';
  const noCandidates = reminding && !context.groups[0].total;
  const submitLabel = { query: '发送给 AI', review: '生成 AI 复盘', reminders: '生成提醒建议', operations: '生成修改建议' }[intent];
  const option = (id, label, selected) => `<option value="${id}" ${id === selected ? 'selected' : ''}>${esc(label)}</option>`;
  const details = context.groups.map(({ title, total, records }) =>
    `<section><h3>${esc(title)} <span class="badge">${total}</span></h3>
      ${records.length ? '<ul>' + records.map(record => '<li>' + esc(record) + '</li>').join('') + '</ul>' : '<p>暂无记录</p>'}
      ${total > records.length ? `<p class="section-copy">另有 ${total - records.length} 条，仅计入总数。</p>` : ''}</section>`).join('');
  return `<div class="page-heading"><div><h2>AI 助手</h2></div>
      ${configuration?.canManageKeys ? `<button type="button" class="${available ? 'text-button' : 'pill'}" data-action="assistant-key-open" ${busy ? 'disabled' : ''}>设置 API 密钥</button>` : ''}
    </div>
    <div class="tool-actions assistant-intents" role="group" aria-label="AI 功能">
      ${Object.entries(assistantIntents).map(([id, label]) => `<button type="button" class="${intent === id ? 'pill' : 'text-button'}"
        data-action="assistant-intent" data-id="${id}" aria-pressed="${intent === id}" ${busy ? 'disabled' : ''}>${label}</button>`).join('')}
    </div>
    <div class="assistant-layout">
      <section class="panel">
        <form id="assistant-form">
          ${reminding ? '<p class="section-copy">根据截止日期、优先级和顺延记录提出建议。选定时间并保存后，FocusOS 会检查到期提醒。</p>' : `<div class="form-row">
            <label>查询范围<select name="scope" ${busy ? 'disabled' : ''}>${scopeOptions.map(([id, label]) => option(id, label, scope)).join('')}</select></label>
            ${scope !== 'projects' ? `<label>查询日期<input name="date" type="date" value="${esc(date)}" required ${busy ? 'disabled' : ''}></label>` : ''}
          </div>`}
          <label>AI 服务<select name="provider" ${disabled}>${choices.filter(choice => choice.configured).map(choice => option(choice.id, choice.label + ' · ' + choice.model, provider)).join('') || '<option>等待配置</option>'}</select></label>
          ${ready && configuration.requiresToken ? `<label>FocusOS 访问口令<input name="token" type="password" autocomplete="off" value="${esc(token)}" required ${disabled}></label>` : ''}
          <label>${intent === 'query' ? '你的问题' : '重点关注（可选）'}<textarea name="question" rows="4" maxlength="1200" ${intent === 'query' ? 'required' : ''} placeholder="${intent === 'query' ? '用自然语言提问' : '例如重点关注临近截止的事项'}" ${busy ? 'disabled' : ''}>${esc(question)}</textarea></label>
          <details class="assistant-context"><summary>${esc(context.start ? (context.start === context.end ? context.start : context.start + ' 至 ' + context.end) : context.scope)} · 查看将发送的记录</summary>${details}</details>
          <p class="section-copy">发送时，问题和所列记录会交给所选 AI 服务。请先检查内容。</p>
          <div class="tool-actions"><button type="submit" class="pill" ${disabled || (noCandidates ? 'disabled' : '')}>${busy ? '正在处理…' : submitLabel}</button>
            ${intent === 'query' ? `<button type="button" class="text-button" data-action="assistant-example" ${busy ? 'disabled' : ''}>使用示例问题</button>` : ''}</div>
          ${noCandidates ? '<p class="section-copy">目前没有尚未设置提醒的进行中事项。</p>' : ''}
          ${configError ? '<p class="error-message" role="alert">' + esc(configError) + '</p>' : ''}
          ${configuration && (!available || blocked) ? `<p class="section-copy">${blocked ? '请在服务端配置 FOCUSOS_AI_ACCESS_TOKEN。' : configuration.canManageKeys ? '点击「设置 API 密钥」，选择服务并粘贴密钥。' : '请在服务端配置 OPENAI_API_KEY 或 DEEPSEEK_API_KEY，然后刷新页面。'}</p>` : ''}
          ${!configuration && !configError ? '<p class="section-copy" role="status">正在读取 API 配置…</p>' : ''}
          ${error ? '<p class="error-message" role="alert">' + esc(error) + '</p>' : ''}
        </form>
      </section>
      <section class="panel assistant-answer" aria-live="polite">
        <div class="panel-head"><h2>AI 回复</h2>${result ? `<span class="badge">${esc(result.model)}</span>` : ''}</div>
        ${result ? assistantResult(state, result)
          : `<p class="section-copy">${busy ? '等待模型回复。' : '发送问题后，回复会显示在这里。'}</p>`}
        ${reminding ? scheduledReminders(state) + '<p class="section-copy">页面打开时检查提醒。开启浏览器通知后，可同时接收系统通知。</p><button type="button" class="text-button" data-action="notification">启用浏览器通知</button>' : ''}
      </section>
    </div>`;
}
