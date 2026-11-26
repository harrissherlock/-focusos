import { emptyState, keepDeletedRecords, validateState } from './domain.js';

const fields = ['entities', 'boardTasks', 'events', 'inbox', 'logs', 'inspirations', 'periodReviews', 'planningSessions', 'trash'];
const localFields = ['folderName', 'folderPath', 'obsidianTask', 'noteIds'];
const sharedSettingsKeys = ['name', 'categories', 'dailyLayout', 'dailyGroupByCategory', 'dashboard', 'views'];
function sharedSettings(settings) {
  const source = settings && typeof settings === 'object' && !Array.isArray(settings) ? settings : {};
  const result = { name: source.name ?? emptyState().settings.name, categories: source.categories ?? [] };
  for (const key of sharedSettingsKeys.slice(2)) {
    if (Object.hasOwn(source, key)) result[key] = structuredClone(source[key]);
  }
  return result;
}

function withoutLocalFields(record) {
  const item = { ...record };
  for (const field of localFields) delete item[field];
  return item;
}

export function syncSnapshot(workspace) {
  const result = { version: 2 };
  result.settings = sharedSettings(workspace.settings);
  for (const field of fields) result[field] = (workspace[field] || []).map(row => {
    if (field === 'entities') return withoutLocalFields(row);
    if (field === 'trash') {
      const { links, ...entry } = row;
      return { ...entry, record: row.collection === 'entities' ? withoutLocalFields(row.record) : row.record };
    }
    return { ...row };
  });
  return result;
}

export function checkSyncSnapshot(value) {
  if (value?.settings !== undefined && (!value.settings || typeof value.settings !== 'object' || Array.isArray(value.settings))) throw new Error('同步的工作台设置无效。');
  if (value?.version !== 2 || fields.some(field => (field !== 'trash' || Object.hasOwn(value, field)) &&
      !Array.isArray(value[field]))) throw new Error('同步版本的数据格式无效。');
  const snapshot = syncSnapshot(value);
  validateState({
    ...emptyState(), ...snapshot,
    entities: snapshot.entities.map(item => ({ ...item, noteIds: [] })),
    trash: snapshot.trash.map(entry => entry.collection === 'entities'
      ? { ...entry, record: { ...entry.record, noteIds: [] } } : entry)
  });
  return snapshot;
}

export function applySyncSnapshot(local, snapshot) {
  const previous = new Map(local.entities.map(item => [item.id, item]));
  const notes = new Map();
  for (const entry of local.trash || []) {
    if (entry.collection !== 'entities') continue;
    previous.set(entry.record.id, entry.record);
    notes.set(entry.record.id, entry.links || []);
  }
  for (const link of local.links) {
    if (!notes.has(link.entityId)) notes.set(link.entityId, []);
    notes.get(link.entityId).push(link);
  }
  const withLocalFields = item => ({
    ...item, noteIds: [],
    ...Object.fromEntries(localFields.filter(key => Object.hasOwn(previous.get(item.id) || {}, key)).map(key => [key, previous.get(item.id)[key]]))
  });
  const next = checkSyncSnapshot(snapshot);
  const entities = next.entities.map(withLocalFields);
  const trash = next.trash.map(entry => entry.collection === 'entities'
    ? { ...entry, record: withLocalFields(entry.record), links: notes.get(entry.record.id) || [] } : entry);
  return validateState({ ...local, ...next, settings: { ...local.settings, ...next.settings }, entities, trash, links: entities.flatMap(item => notes.get(item.id) || []) });
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
  return value;
}

export const sameSnapshot = (a, b) => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
const recordKey = (field, row) => field === 'periodReviews' || field === 'planningSessions' ? row.kind + '/' + row.period : row.id;

export function mergeSyncSnapshots(base, local, remote, preference = '') {
  const next = { version: 2 }, conflicts = [];
  for (const field of fields) {
    const [prior, ours, theirs] = [base, local, remote].map(workspace =>
      new Map(workspace[field].map(row => [recordKey(field, row), row])));
    const ids = new Set([...ours.keys(), ...theirs.keys()]);
    next[field] = [];
    for (const id of ids) {
      const old = prior.get(id), left = ours.get(id), right = theirs.get(id);
      let chosen;
      if (sameSnapshot(left, right) || sameSnapshot(right, old)) chosen = left;
      else if (sameSnapshot(left, old)) chosen = right;
      else {
        conflicts.push({ field, id, title: left?.title || right?.title || id });
        chosen = preference === 'remote' ? right : left;
      }
      if (chosen) next[field].push(chosen);
    }
  }
  next.settings = {};
  for (const key of sharedSettingsKeys) {
    const old = base.settings?.[key];
    const left = local.settings?.[key];
    const right = remote.settings?.[key];
    let choice;
    if (sameSnapshot(left, right) || sameSnapshot(right, old)) choice = left;
    else if (sameSnapshot(left, old)) choice = right;
    else {
      conflicts.push({ field: 'settings', id: key, title: '工作台设置：' + key });
      choice = preference === 'remote' ? right : left;
    }
    if (choice !== undefined) next.settings[key] = structuredClone(choice);
  }
  try {
    next.trash = keepDeletedRecords(next);
    checkSyncSnapshot(next);
    return { snapshot: next, conflicts, structural: false };
  } catch {
    return { snapshot: preference === 'remote' ? remote : local, conflicts, structural: true };
  }
}
