const key = 'focusos.operation-history.v1';

export function operationJournal(storage, limit = 12) {
  let history = [], cursor = 0;
  try {
    const data = JSON.parse(storage.getItem(key) || '{}');
    if (Array.isArray(data.history) && Number.isInteger(data.cursor) &&
      data.history.length <= limit && data.cursor >= 0 && data.cursor <= data.history.length &&
      data.history.every(x => x && typeof x.label === 'string' && typeof x.at === 'string' &&
        typeof x.before === 'string' && typeof x.after === 'string')) {
      history = data.history;
      cursor = data.cursor;
    }
  } catch { /* Operation history may start empty. */ }
  const persist = () => storage.setItem(key, JSON.stringify({ history, cursor }));
  const matches = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const entries = () => history.map((entry, index) => ({
    id: entry.id, label: entry.label, at: entry.at, applied: index < cursor
  })).reverse();
  return {
    entries,
    get canUndo() { return cursor > 0; },
    get canRedo() { return cursor < history.length; },
    record(before, after, label) {
      if (matches(before, after)) return false;
      const next = history.slice(0, cursor);
      next.push({ id: String(Date.now()) + '-' + Math.random().toString(36).slice(2, 8),
        label: String(label).slice(0,100), at: new Date().toISOString(),
        before: JSON.stringify(before), after: JSON.stringify(after) });
      const replacement = next.slice(-limit), position = replacement.length;
      const old = { history, cursor };
      history = replacement; cursor = position;
      try { persist(); } catch {
        history = old.history; cursor = old.cursor;
        return false;
      }
      return true;
    },
    peek(direction, current) {
      const index = direction === 'undo' ? cursor - 1 : cursor;
      if (index < 0 || index >= history.length) return null;
      const entry = history[index];
      const expected = JSON.parse(direction === 'undo' ? entry.after : entry.before);
      if (!matches(expected, current)) throw new Error('工作台数据已发生变化，请先保存并检查当前内容。');
      return { state: JSON.parse(direction === 'undo' ? entry.before : entry.after),
        label: entry.label };
    },
    complete(direction) {
      if (direction === 'undo' ? cursor < 1 : cursor >= history.length)
        throw new Error('没有可执行的操作。');
      cursor += direction === 'undo' ? -1 : 1;
      persist();
    },
    clear() { history = []; cursor = 0; persist(); }
  };
}
