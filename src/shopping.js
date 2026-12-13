import { normalizeCategory, registerCategory } from './domain.js';

const validId = value => typeof value === 'string' && /^[a-zA-Z0-9-]+$/.test(value);
const validTime = value => typeof value === 'string' && !Number.isNaN(Date.parse(value));
const validDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  new Date(value + 'T12:00:00Z').toISOString().slice(0, 10) === value;
const clock = () => new Date().toISOString();
const today = () => {
  const date = new Date();
  return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') +
    '-' + String(date.getDate()).padStart(2, '0');
};

export function validateShoppingItems(state, source) {
  if (!Array.isArray(source) || source.length > 10000) throw Error('购物清单数据无效。');
  const ids = new Set();
  return source.map(input => {
    if (!input || !validId(input.id) || ids.has(input.id) ||
      typeof input.title !== 'string' || !input.title.trim() || input.title.length > 200 ||
      typeof input.category !== 'string' || normalizeCategory(input.category) !== input.category ||
      typeof input.unit !== 'string' || input.unit.length > 30 ||
      typeof input.notes !== 'string' || input.notes.length > 5000 ||
      typeof input.url !== 'string' || input.url.length > 2048 ||
      (input.url && !/^https?:\/\//i.test(input.url)) ||
      !Number.isFinite(input.quantity) || input.quantity <= 0 || input.quantity > 10000000 ||
      Math.abs(input.quantity * 1000 - Math.round(input.quantity * 1000)) > 1e-7 ||
      typeof input.done !== 'boolean' ||
      typeof input.entityId !== 'string' || (input.entityId &&
        !state.entities.some(item => item.id === input.entityId)) ||
      typeof input.createdAt !== 'string' || !validTime(input.createdAt) ||
      typeof input.updatedAt !== 'string' || !validTime(input.updatedAt) ||
      typeof input.purchasedAt !== 'string' || (input.purchasedAt && !validDate(input.purchasedAt)) ||
      (input.done !== Boolean(input.purchasedAt))) throw Error('购物物品内容无效。');
    ids.add(input.id);
    return input;
  });
}

export function saveShoppingItem(state, input, now = clock(), date = today()) {
  const previous = (state.shoppingItems || []).find(row => row.id === input.id);
  if (!validTime(now) || !validDate(date)) throw Error('购物日期无效。');
  const item = {
    id: previous?.id || input.id || crypto.randomUUID(),
    title: String(input.title ?? previous?.title ?? '').trim(),
    category: normalizeCategory(input.category ?? previous?.category ?? ''),
    quantity: Number(input.quantity ?? previous?.quantity ?? 1),
    unit: String(input.unit ?? previous?.unit ?? '个').trim(),
    notes: String(input.notes ?? previous?.notes ?? '').trim(),
    url: String(input.url ?? previous?.url ?? '').trim(),
    entityId: String(input.entityId ?? previous?.entityId ?? ''),
    done: input.done ?? previous?.done ?? false,
    purchasedAt: String(input.purchasedAt ?? previous?.purchasedAt ?? ''),
    createdAt: previous?.createdAt || now,
    updatedAt: now
  };
  if (item.done && !item.purchasedAt) item.purchasedAt = date;
  if (!item.done) item.purchasedAt = '';
  const next = { ...state, shoppingItems: previous ?
    state.shoppingItems.map(row => row.id === item.id ? item : row) :
    [...(state.shoppingItems || []), item] };
  validateShoppingItems(next, next.shoppingItems);
  registerCategory(next, item.category);
  return next;
}
export function setShoppingPurchased(state, ids, done, date = today(), now = clock()) {
  if (!Array.isArray(ids) || !ids.length || new Set(ids).size !== ids.length ||
      typeof done !== 'boolean') throw Error('购物物品选择无效。');
  let next = state;
  for (const id of ids) {
    const item = (next.shoppingItems || []).find(row => row.id === id);
    if (!item) throw Error('购物物品不存在。');
    next = saveShoppingItem(next, { id, done, purchasedAt: done ? date : '' }, now, date);
  }
  return next;
}
export function changeShoppingCategory(state, ids, category, now = clock()) {
  if (!Array.isArray(ids) || !ids.length || new Set(ids).size !== ids.length)
    throw Error('购物物品选择无效。');
  let next = state;
  for (const id of ids) next = saveShoppingItem(next, { id, category }, now);
  return next;
}
export function shoppingCounts(items) {
  const done = items.filter(row => row.done).length;
  return { total: items.length, done, open: items.length - done };
}
