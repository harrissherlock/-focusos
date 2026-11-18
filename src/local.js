let database;
export function db() {
  database ||= new Promise((resolve, reject) => {
    const request = indexedDB.open('focusos-local', 1);
    request.onupgradeneeded = () => { for (const name of ['handles', 'notes', 'backups']) request.result.createObjectStore(name, { keyPath: 'id' }); };
    request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
  });
  return database;
}
export async function getAll(store) {
  const d = await db(); return new Promise((resolve, reject) => {
    const transaction = d.transaction(store), request = transaction.objectStore(store).getAll();
    request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
  });
}
export async function put(store, value) {
  const d = await db(); return new Promise((resolve, reject) => {
    const t = d.transaction(store, 'readwrite'); t.objectStore(store).put(value);
    t.oncomplete = () => resolve(); t.onerror = () => reject(t.error); t.onabort = () => reject(t.error);
  });
}
export async function remove(store, id) {
  const d = await db(); return new Promise((resolve, reject) => {
    const t = d.transaction(store, 'readwrite'); t.objectStore(store).delete(id);
    t.oncomplete = () => resolve(); t.onerror = () => reject(t.error);
  });
}
export async function updateProjectHandles(add = [], removeIds = []) {
  const database = await db();
  const transaction = database.transaction('handles', 'readwrite');
  const store = transaction.objectStore('handles');
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
    try {
      for (const entry of add) store.put(entry);
      for (const id of removeIds) store.delete(id);
    } catch (error) {
      transaction.abort();
      reject(error);
    }
  });
}
export async function hash(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join('');
}
export async function readMarkdownDirectory(handle, prefix = '', result = [], warnings = []) {
  for await (const [name, child] of handle.entries()) {
    if (name.startsWith('.')) continue;
    const path = prefix + name;
    if (child.kind === 'directory') await readMarkdownDirectory(child, path + '/', result, warnings);
    else if (/\.md$/i.test(name)) {
      if (result.length >= 5000) throw new Error('笔记超过 5000 篇，请选择更小的目录');
      const file = await child.getFile();
      if (file.size > 2 * 1024 * 1024) { warnings.push(path); continue; }
      const body = await file.text();
      result.push({ path, title: name.replace(/\.md$/i, ''), body, hash: await hash(body), modified: file.lastModified, size: file.size });
    }
  }
  return { files: result, warnings };
}
export function reconcileNotes(previous, files, vaultId, makeId = () => crypto.randomUUID()) {
  const old = previous.filter(n => n.vaultId === vaultId), paths = new Set(files.map(f => f.path));
  const missing = old.filter(n => !paths.has(n.path));
  const result = files.map(file => {
    const samePath = old.find(n => n.path === file.path);
    if (samePath) return { ...file, id: samePath.id, vaultId, missing: false };
    const candidates = missing.filter(n => n.hash === file.hash);
    const sameHash = files.filter(f => f.hash === file.hash && !old.some(n => n.path === f.path));
    const moved = candidates.length === 1 && sameHash.length === 1 ? candidates[0] : null;
    return { ...file, id: moved?.id || makeId(), vaultId, missing: false };
  });
  const used = new Set(result.map(n => n.id));
  return [...result, ...old.filter(n => !used.has(n.id)).map(n => ({ ...n, missing: true }))];
}
export function obsidianUri(vault, path) {
  return `obsidian://open?vault=${encodeURIComponent(vault)}&file=${encodeURIComponent(path)}`;
}
export async function permission(handle, request = false) {
  if (!handle) return false;
  const status = await handle.queryPermission({ mode: 'read' });
  return status === 'granted' || request && await handle.requestPermission({ mode: 'read' }) === 'granted';
}
