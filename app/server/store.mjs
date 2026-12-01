import { DatabaseSync } from 'node:sqlite';

export function createStore(file) {
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY, title TEXT NOT NULL, format TEXT NOT NULL,
      kind TEXT NOT NULL, premise TEXT NOT NULL DEFAULT '', step INTEGER NOT NULL DEFAULT 0,
      updated INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS scenes (
      id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id),
      title TEXT NOT NULL, asset_id TEXT, created INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS assets (
      id TEXT PRIMARY KEY, scene_id TEXT NOT NULL REFERENCES scenes(id),
      name TEXT NOT NULL, mime TEXT NOT NULL, bytes INTEGER NOT NULL, created INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS jobs (
      id TEXT PRIMARY KEY, scene_id TEXT NOT NULL REFERENCES scenes(id),
      name TEXT NOT NULL, state TEXT NOT NULL, stage TEXT NOT NULL, done INTEGER,
      total INTEGER, created INTEGER NOT NULL, updated INTEGER NOT NULL, detail TEXT
    );
    CREATE UNIQUE INDEX IF NOT EXISTS job_one_import
      ON jobs(scene_id) WHERE state = 'running';
    CREATE TABLE IF NOT EXISTS notices (
      id TEXT PRIMARY KEY, job_id TEXT NOT NULL REFERENCES jobs(id),
      title TEXT NOT NULL, detail TEXT NOT NULL, created INTEGER NOT NULL,
      seen INTEGER NOT NULL DEFAULT 0
    );
  `);
  const get = (sql, ...params) => db.prepare(sql).get(...params);
  const all = (sql, ...params) => db.prepare(sql).all(...params);
  const run = (sql, ...params) => db.prepare(sql).run(...params);
  const tx = (fn) => {
    db.exec('BEGIN IMMEDIATE');
    try { const result = fn(); db.exec('COMMIT'); return result; }
    catch (err) { db.exec('ROLLBACK'); throw err; }
  };
  return { get, all, run, tx, exec:sql=>db.exec(sql), close: () => db.close() };
}
