import { emptyState, keepDeletedRecords, validateState } from './domain.js';

const fields = ['entities', 'boardTasks', 'events', 'inbox', 'logs', 'inspirations', 'experiments', 'experimentTemplates', 'reimbursements', 'softwareProjects', 'periodReviews', 'planningSessions', 'trash'];
const localFields = ['folderName', 'folderPath', 'obsidianTask', 'noteIds'];

function withoutLocalFields(record) {
  const item = { ...record };
  for (const field of localFields) delete item[field];
  return item;
}

export function syncSnapshot(workspace) {
  const result = { version: 2 };
  for (const field of fields) result[field] = (workspace[field] || []).map(row => {
    if (['entities','reimbursements','softwareProjects'].includes(field)) return withoutLocalFields(row);
    if (field === 'trash') {
      const { links, ...entry } = row;
      return { ...entry, record: ['entities','reimbursements','softwareProjects'].includes(row.collection) ? withoutLocalFields(row.record) : row.record };
    }
    return { ...row };
  });
  return result;
}

export function checkSyncSnapshot(value) {
  if (value?.version !== 2 || fields.some(field => (!['trash','experiments','experimentTemplates','reimbursements','softwareProjects'].includes(field) || Object.hasOwn(value, field)) &&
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
  const localReimbursements = new Map((local.reimbursements||[]).map(row=>[row.id,row]));
  const localSoftware = new Map((local.softwareProjects||[]).map(row=>[row.id,row]));
  for (const entry of local.trash || []) {
    if (entry.collection === 'softwareProjects') {
      if(!localSoftware.has(entry.record.id))localSoftware.set(entry.record.id,entry.record);
      continue;
    }
    if (entry.collection === 'reimbursements') {
      if(!localReimbursements.has(entry.record.id))localReimbursements.set(entry.record.id,entry.record);
      continue;
    }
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
  const reimbursementLocal = row => ({
    folderName:'',folderPath:'',...row,
    ...Object.fromEntries(['folderName','folderPath']
      .filter(key => Object.hasOwn(localReimbursements.get(row.id)||{},key))
      .map(key=>[key,localReimbursements.get(row.id)[key]]))
  });
  const reimbursements=next.reimbursements.map(reimbursementLocal);
  const softwareLocal = row=>({
    folderName:'',folderPath:'',...row,
    ...Object.fromEntries(['folderName','folderPath']
      .filter(key=>Object.hasOwn(localSoftware.get(row.id)||{},key))
      .map(key=>[key,localSoftware.get(row.id)[key]]))
  });
  const softwareProjects=next.softwareProjects.map(softwareLocal);
  const entities = next.entities.map(withLocalFields);
  const trash = next.trash.map(entry => entry.collection === 'entities'
    ? { ...entry, record: withLocalFields(entry.record), links: notes.get(entry.record.id) || [] }
    : entry.collection === 'reimbursements'
      ? { ...entry, record: reimbursementLocal(entry.record) }
      : entry.collection === 'softwareProjects'
        ? { ...entry,record: softwareLocal(entry.record) } : entry);
  return validateState({ ...local, ...next, entities, reimbursements, softwareProjects, trash, links: entities.flatMap(item => notes.get(item.id) || []) });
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
      new Map((workspace[field]||[]).map(row => [recordKey(field, row), row])));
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
  try {
    next.trash = keepDeletedRecords(next);
    checkSyncSnapshot(next);
    return { snapshot: next, conflicts, structural: false };
  } catch {
    return { snapshot: preference === 'remote' ? remote : local, conflicts, structural: true };
  }
}
