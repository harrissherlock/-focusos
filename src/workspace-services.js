import { emptyState } from './domain.js';
import { desktopReminderPlan } from './desktop-reminders.js';
import { applySyncSnapshot, checkSyncSnapshot, mergeSyncSnapshots, sameSnapshot, syncSnapshot } from './workspace-sync.js';

const configKey = 'focusos.workspace-sync.v1';
const empty = syncSnapshot(emptyState());

function syncUrl(address) {
  const url = new URL(address || location.origin);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.username || url.password || url.search || url.hash || (url.protocol !== 'https:' && !(local && url.protocol === 'http:'))) {
    throw new Error('请输入 HTTPS 服务器地址。本机 localhost 可使用 HTTP。');
  }
  return url.href.replace(/\/$/, '') + '/api/workspace-sync';
}

export function workspaceServices({ getState, apply, backup, change, canApply }) {
  let config = null;
  try { config = JSON.parse(localStorage.getItem(configKey)); } catch { /* Configuration can be re-entered. */ }
  const sync = { busy: false, conflict: null, versions: [], error: '', at: '', backend: '', automatic: false };
  const desktop = { ready: false, supported: false, enabled: false, count: 0, error: '', busy: false };
  let syncTimer, reminderTimer, reminderRequest, lastPlan = '', pendingToggle;
  let queuedSync = false;
  const persist = (value) => {
    if (value) localStorage.setItem(configKey, JSON.stringify(value));
    else localStorage.removeItem(configKey);
    config = value;
  };
  async function request(current, query = '', value) {
    const headers = { Authorization: 'Bearer ' + current.token };
    if (value !== undefined) headers['Content-Type'] = 'application/json';
    const response = await fetch(current.url + '?recycle=1' + (query ? '&' + query.slice(1) : ''), {
      credentials: 'omit', redirect: 'error', headers, signal: AbortSignal.timeout(12000),
      ...(value !== undefined ? { method: 'PUT', body: JSON.stringify(value) } : {})
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data) {
      const error = new Error(data?.error || '无法访问同步服务。');
      error.status = response.status;
      throw error;
    }
    return data;
  }
  const scheduleSync = (delay = 650) => {
    if (!config || sync.conflict) return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(() => void runSync(), delay);
  };

  async function runSync({ preference = '', restore = 0 } = {}) {
    const current = config;
    if (!current) return;
    if (sync.busy || !canApply()) { if (!restore && !preference) queuedSync = true; return; }
    if (sync.conflict && !preference && !restore) return;
    sync.busy = true;
    sync.error = '';
    change();
    const local = syncSnapshot(getState());
    const conflictAt = sync.conflict?.revision;
    const unchanged = () => canApply() && sameSnapshot(local, syncSnapshot(getState()));
    try {
      const remote = await request(current);
      let result = local;
      if (local.trash.length && !remote.recycle) throw new Error('请升级同步服务器，以同步回收站记录。');
      if (remote.snapshot) remote.snapshot = checkSyncSnapshot(remote.snapshot);
      if (preference && conflictAt !== remote.revision) {
        sync.conflict = null;
        queuedSync = true;
        return;
      }
      if (restore) {
        if (remote.revision !== current.revision || sync.conflict) throw new Error('请先同步当前版本，再恢复历史版本。');
        result = checkSyncSnapshot((await request(current, '?revision=' + restore)).snapshot);
      } else if (remote.revision && !sameSnapshot(local, remote.snapshot)) {
        let base = empty;
        if (current.revision === remote.revision) base = remote.snapshot;
        else if (current.revision) {
          try { base = checkSyncSnapshot((await request(current, '?revision=' + current.revision)).snapshot); }
          catch (error) { if (error.status !== 404) throw error; base = null; }
        }
        const merged = base && mergeSyncSnapshots(base, local, remote.snapshot, preference);
        if (!unchanged()) { queuedSync = true; return; }
        if (!preference && (!merged || merged.structural || merged.conflicts.length)) {
          sync.conflict = { revision: remote.revision, entire: !merged || merged.structural, rows: merged?.conflicts || [] };
          return;
        }
        result = merged?.snapshot ?? (preference === 'remote' ? remote.snapshot : local);
      }
      if (!unchanged()) { if (restore) throw new Error('本机数据已更新，请重新选择要恢复的版本。'); queuedSync = true; return; }
      const replace = !sameSnapshot(local, result);
      if (replace || restore) await backup();
      if (!unchanged()) { if (restore) throw new Error('本机数据已更新，请重新选择要恢复的版本。'); queuedSync = true; return; }

      const publish = restore || (!remote.revision ? !sameSnapshot(result, empty) : !sameSnapshot(result, remote.snapshot));
      const written = publish ? await request(current, '', { revision: remote.revision, snapshot: result }) : remote;
      if (!unchanged()) { queuedSync = true; sync.conflict = null; return; }
      if (replace) {
        if (!apply(applySyncSnapshot(getState(), result))) throw new Error('无法写入本机数据。');
        scheduleReminders();
      }
      persist({ ...current, revision: written.revision });
      sync.at = written.at;
      sync.conflict = null;
      sync.versions = (await request(config, '?history')).versions;
    } catch (error) {
      if (error.status === 409 && !restore) { sync.conflict = null; queuedSync = true; }
      else sync.error = error.message || '同步失败。';
    } finally {
      sync.busy = false;
      change();
      if (queuedSync) { queuedSync = false; scheduleSync(); }
    }
  }

  async function setupServerStorage() {
    try {
      const response = await fetch('/api/workspace-storage', {
        headers: { Accept: 'application/json' },
        credentials: 'same-origin', signal: AbortSignal.timeout(4000)
      });
      if (!response.ok) return;
      const info = await response.json();
      if (info?.backend !== 'sqlite') return;
      sync.backend = 'sqlite';
      sync.automatic = info.automatic === true;
      const address = syncUrl(location.origin);
      if (sync.automatic && !config) {
        persist({ url: address, token: '', revision: 0, automatic: true });
        await runSync();
      } else if (config) {
        if (config.url === address && !config.token && !sync.automatic) {
          sync.error = '当前服务端需要手动连接并输入同步口令。';
        } else {
          scheduleSync(0);
        }
      }
    } catch {
      // Hosted static previews and older FocusOS servers have no SQLite status endpoint.
    } finally {
      change();
    }
  }
  async function connect(address, token) {
    if (sync.busy) throw new Error('请等待当前同步结束。');
    const next = { url: syncUrl(address.trim()), token: token.trim(), revision: 0 };
    if (!next.token && !(sync.automatic && next.url === syncUrl(location.origin))) throw new Error('请输入同步口令。');
    // Preserve the merge base when reconnecting to the same server.
    if (config?.url === next.url) next.revision = config.revision;
    await request(next);
    persist(next);
    Object.assign(sync, { conflict: null, error: '', versions: [], at: '' });
    scheduleSync(0);
  }
  function disconnect() {
    if (sync.busy) return;
    clearTimeout(syncTimer);
    persist(null);
    Object.assign(sync, { conflict: null, error: '', versions: [], at: '' });
    change();
  }
  async function setupDesktop() {
    try {
      const response = await fetch('/api/windows-reminders', { signal: AbortSignal.timeout(4000) });
      if (response.ok) Object.assign(desktop, await response.json());
    } catch { /* Browser notifications still work. */ }
    desktop.ready = true;
    change();
    scheduleReminders(0);
  }
  async function updateReminders(enabled) {
    if (!desktop.supported) return;
    if (reminderRequest) { pendingToggle = enabled; return; }
    const body = JSON.stringify({ enabled, reminders: enabled ? desktopReminderPlan(getState()) : [] });
    if (lastPlan === body && desktop.enabled === enabled) return;
    desktop.busy = true;
    change();
    reminderRequest = (async () => {
      try {
        const response = await fetch('/api/windows-reminders', {
          method: 'PUT', headers: { 'Content-Type': 'application/json' }, body,
          keepalive: new TextEncoder().encode(body).byteLength < 60000
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error);
        Object.assign(desktop, data, { error: '' });
        lastPlan = body;
      } catch (error) { desktop.error = error.message || '未能更新 Windows 桌面提醒。'; }
    })();
    await reminderRequest;
    reminderRequest = null;
    desktop.busy = false;
    change();
    if (pendingToggle !== undefined) {
      const next = pendingToggle;
      pendingToggle = undefined;
      await updateReminders(next);
    }
  }
  function scheduleReminders(delay = 120) {
    if (!desktop.enabled) return;
    clearTimeout(reminderTimer);
    reminderTimer = setTimeout(() => void updateReminders(desktop.enabled), delay);
  }
  return {
    sync, desktop, connect, disconnect, runSync, setupServerStorage, setupDesktop, updateReminders, scheduleReminders, scheduleSync,
    get address() { return config?.url.slice(0, -'/api/workspace-sync'.length) || ''; }
  };
}
