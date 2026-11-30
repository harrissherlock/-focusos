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
  const cutoff = now.getTime() - 14 * 86400000;
  return [...tasks, ...events].filter(item => Number.isFinite(item.timestamp) && item.timestamp >= cutoff)
    .sort((a,b)=>a.timestamp-b.timestamp || a.id.localeCompare(b.id))
    .map(({id,title,timestamp})=>({id,title,at:new Date(timestamp).toISOString()}));
}
