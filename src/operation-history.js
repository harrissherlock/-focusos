const storageKey = 'focusos.operation-history.v1';

function digest(value) {
  const text = JSON.stringify(value);
  let first = 2166136261, second = 5381;
  for (let index = 0; index < text.length; index++) {
    const char = text.charCodeAt(index);
    first = Math.imul(first ^ char, 16777619);
    second = Math.imul(second, 33) ^ char;
  }
  return text.length + ':' + (first >>> 0).toString(16) + ':' + (second >>> 0).toString(16);
}
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const rowId = (row, index) => typeof row?.id === 'string' ? row.id : '#' + index;

function changes(from, to) {
  const output = { values: {}, arrays: {} };
  const keys = new Set([...Object.keys(from), ...Object.keys(to)]);
  for (const key of keys) {
    const before = from[key], after = to[key];
    if (eq(before, after)) continue;
    if (Array.isArray(before) && Array.isArray(after)) {
      const first = new Map(before.map((row, i) => [rowId(row, i), row]));
      const second = new Map(after.map((row, i) => [rowId(row, i), row]));
      const changed = {};
      for (const id of new Set([...first.keys(), ...second.keys()])) {
        if (!eq(first.get(id), second.get(id))) changed[id] = second.has(id) ? second.get(id) : null;
      }
      const firstOrder = [...first.keys()], secondOrder = [...second.keys()];
      output.arrays[key] = { rows: changed,
        ...(eq(firstOrder, secondOrder) ? {} : { order: secondOrder }) };
    } else {
      output.values[key] = after === undefined ? { omitted: true } : { value: after };
    }
  }
  return output;
}
function apply(current, patch) {
  const next = structuredClone(current);
  for (const [key, change] of Object.entries(patch.values)) {
    if (change.omitted) delete next[key];
    else next[key] = structuredClone(change.value);
  }
  for (const [key, change] of Object.entries(patch.arrays)) {
    const rows = new Map((next[key] || []).map((row, i) => [rowId(row, i), row]));
    for (const [id, value] of Object.entries(change.rows)) {
      if (value === null) rows.delete(id);
      else rows.set(id, structuredClone(value));
    }
    const order = change.order || [...rows.keys()];
    next[key] = order.filter(id => rows.has(id)).map(id => rows.get(id));
  }
  return next;
}
export function operationJournal(storage, limit = 12) {
  let history = [], cursor = 0;
  try {
    const data = JSON.parse(storage.getItem(storageKey) || '{}');
    if (Array.isArray(data.history) && Number.isInteger(data.cursor) &&
      data.history.length <= limit && data.cursor >= 0 && data.cursor <= data.history.length &&
      data.history.every(row => row && typeof row.label === 'string' && typeof row.at === 'string' &&
        typeof row.beforeHash === 'string' && typeof row.afterHash === 'string' && row.undo && row.redo)) {
      history = data.history;
      cursor = data.cursor;
    }
  } catch { /* Invalid history starts empty. */ }
  const persist = () => storage.setItem(storageKey, JSON.stringify({ history, cursor }));
  return {
    entries: () => history.map((row, index) => ({
      id: row.id, label: row.label, at: row.at, applied: index < cursor
    })).reverse(),
    get canUndo() { return cursor > 0; },
    get canRedo() { return cursor < history.length; },
    record(before, after, label) {
      if (eq(before, after)) return false;
      const next = history.slice(0, cursor);
      next.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
        label: String(label).slice(0, 100), at: new Date().toISOString(),
        beforeHash: digest(before), afterHash: digest(after),
        undo: changes(after, before), redo: changes(before, after) });
      const previous = { history, cursor };
      history = next.slice(-limit); cursor = history.length;
      try {
        persist();
      } catch {
        // Prefer retaining the latest reversals when storage space is limited.
        let written = false;
        while (!written && history.length > 1) {
          history.shift(); cursor--;
          try { persist(); written = true; } catch { /* Reclaim older history. */ }
        }
        if (!written) { history = previous.history; cursor = previous.cursor; return false; }
      }
      return true;
    },
    peek(direction, current) {
      const index = direction === 'undo' ? cursor - 1 : cursor;
      if (index < 0 || index >= history.length) return null;
      const row = history[index];
      if (digest(current) !== (direction === 'undo' ? row.afterHash : row.beforeHash))
        throw new Error('工作台数据已发生变化，请先检查当前内容。');
      return { state: apply(current, direction === 'undo' ? row.undo : row.redo), label: row.label };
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
