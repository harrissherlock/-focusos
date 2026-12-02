import { scheduledReminders } from './focus-features.js';

export function desktopReminderPlan(state, now = new Date()) {
  const tasks = scheduledReminders(state, now, true).map(row => ({
    id: row.source === 'task' && state.entities.find(item => item.id === row.recordId)?.remindAt === row.time
      ? 'task:' + row.recordId
      : row.id,
    title: row.title, timestamp: row.timestamp
  }));
  const events = state.events.filter(item => !item.done).map(item => ({
    id: 'event:' + item.id,
    title: item.title,
    timestamp: new Date(item.date + 'T' + (item.time || '09:00')).getTime() - Number(item.minutes || 0) * 60000
  }));
  const reimbursements=(state.reimbursements||[]).filter(row=>row.status!=='reimbursed')
    .flatMap(row=>[
      ...(row.reminders||[]).map(at=>({
        id:'reimbursement:'+row.id+':'+at,title:'报销提醒：'+row.title,
        timestamp:new Date(at).getTime()
      })),
      ...(row.deadline?[{id:'reimbursement-deadline:'+row.id,
        title:'报销截止：'+row.title,
        timestamp:new Date(row.deadline+'T09:00').getTime()}]:[])
    ]);
  const cutoff = now.getTime() - 14 * 86400000;
  return [...tasks, ...events,...reimbursements].filter(item => Number.isFinite(item.timestamp) && item.timestamp >= cutoff)
    .sort((a,b)=>a.timestamp-b.timestamp || a.id.localeCompare(b.id))
    .map(({id,title,timestamp})=>({id,title,at:new Date(timestamp).toISOString()}));
}
