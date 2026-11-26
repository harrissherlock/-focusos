import { DatabaseSync, backup as backupSqlite } from 'node:sqlite';
import { mkdir, stat } from 'node:fs/promises';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { checkSyncSnapshot } from '../src/workspace-sync.js';

const maxVersions = 30;
const initial = { revision: 0, at: '', snapshot: null };

export function sqliteWorkspaceStore(filename) {
  if (!filename || filename === ':memory:') throw new Error('请提供有效的 SQLite 数据库文件路径。');
  const path = resolve(filename);
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS workspace_versions (
      revision INTEGER PRIMARY KEY CHECK(revision > 0),
      created_at TEXT NOT NULL,
      snapshot_json TEXT NOT NULL
    );`);
  const latestStatement = db.prepare(
    'SELECT revision, created_at AS at, snapshot_json FROM workspace_versions ORDER BY revision DESC LIMIT 1');
  const getStatement = db.prepare(
    'SELECT revision, created_at AS at, snapshot_json FROM workspace_versions WHERE revision = ?');
  const historyStatement = db.prepare(
    'SELECT revision, created_at AS at FROM workspace_versions ORDER BY revision DESC LIMIT ?');
  const insertStatement = db.prepare(
    'INSERT INTO workspace_versions (revision, created_at, snapshot_json) VALUES (?, ?, ?)');
  const pruneStatement = db.prepare('DELETE FROM workspace_versions WHERE revision <= ?');
  const parse = row => row
    ? { revision: row.revision, at: row.at, snapshot: JSON.parse(row.snapshot_json) }
    : null;
  const latest = () => parse(latestStatement.get()) || initial;
  const get = revision => revision === 0 ? initial : parse(getStatement.get(revision));
  let closed = false;
  return {
    path,
    latest,
    get,
    history: () => historyStatement.all(maxVersions),
    write(expected, snapshot) {
      if (!Number.isSafeInteger(expected) || expected < 0) throw new Error('版本编号无效。');
      const clean = checkSyncSnapshot(snapshot);
      db.exec('BEGIN IMMEDIATE');
      try {
        const current = latest();
        if (current.revision !== expected) {
          db.exec('ROLLBACK');
          return null;
        }
        const row = { revision: expected + 1, at: new Date().toISOString(), snapshot: clean };
        insertStatement.run(row.revision, row.at, JSON.stringify(clean));
        pruneStatement.run(row.revision - maxVersions);
        db.exec('COMMIT');
        return row;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    importLegacy(rows) {
      if (!Array.isArray(rows)) throw new Error('历史版本无效。');
      db.exec('BEGIN IMMEDIATE');
      try {
        if (latestStatement.get()) { db.exec('ROLLBACK'); return 0; }
        const sorted = [...rows].sort((a, b) => a.revision - b.revision);
        let imported = 0;
        for (const row of sorted) {
          if (!Number.isSafeInteger(row?.revision) || row.revision < 1 ||
              typeof row.at !== 'string' || !Number.isFinite(Date.parse(row.at))) {
            throw new Error('历史版本信息无效。');
          }
          const snapshot = checkSyncSnapshot(row.snapshot);
          insertStatement.run(row.revision, row.at, JSON.stringify(snapshot));
          imported++;
        }
        if (sorted.length) pruneStatement.run(sorted.at(-1).revision - maxVersions);
        db.exec('COMMIT');
        return imported;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    async backup(filename) {
      if (!filename || resolve(filename) === path) throw new Error('备份文件路径无效。');
      await mkdir(dirname(resolve(filename)), { recursive: true, mode: 0o700 });
      const target = resolve(filename);
      try {
        await stat(target);
        throw new Error('备份文件已存在，请使用新的文件名。');
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
      await backupSqlite(db, target);
      return target;
    },
    close() {
      if (closed) return;
      closed = true;
      db.close();
    }
  };
}

export async function importLegacyWorkspace(store, legacyStore) {
  if (store.latest().revision > 0) return 0;
  const versions = await legacyStore.history();
  if (!versions.length) return 0;
  const rows = [];
  for (const { revision } of [...versions].reverse()) {
    const row = await legacyStore.get(revision);
    if (!row) throw new Error('旧同步版本缺失，已停止迁移。');
    rows.push(row);
  }
  return store.importLegacy(rows);
}
