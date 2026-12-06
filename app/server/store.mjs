import { DatabaseSync, backup } from 'node:sqlite';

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
  // title_custom: 1 when the user typed the title (kept as is); 0 when it follows the creative plan. Existing projects count as custom.
  if (!db.prepare('PRAGMA table_info(projects)').all().some(c => c.name === 'title_custom'))
    db.exec('ALTER TABLE projects ADD COLUMN title_custom INTEGER NOT NULL DEFAULT 1');
  // Versioned, idempotent migrations (PRAGMA user_version). v2: five workflow steps -> four.
  // Old 0 Create and 1 Creative Studio -> 0 Creative Studio; old 2 Visuals -> 1; old 3 Compose -> 2; old 4 Export -> 3.
  if (db.prepare('PRAGMA user_version').get().user_version < 2) {
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec('UPDATE projects SET step = CASE WHEN step <= 1 THEN 0 ELSE step - 1 END');
      db.exec('PRAGMA user_version = 2');
      db.exec('COMMIT');
    } catch (err) { db.exec('ROLLBACK'); throw err; }
  }
  // Assets are retained independently when a project is removed. Existing assets stay scene-linked.
  const assetsInfo=db.prepare('PRAGMA table_info(assets)').all();
  if(!assetsInfo.some(column=>column.name==='project_id'))db.exec('ALTER TABLE assets ADD COLUMN project_id TEXT REFERENCES projects(id)');
  if(db.prepare('PRAGMA user_version').get().user_version<3){
    db.exec('PRAGMA foreign_keys=OFF');
    db.exec('BEGIN IMMEDIATE');
    try{
      db.exec(`CREATE TABLE assets_new(id TEXT PRIMARY KEY,scene_id TEXT REFERENCES scenes(id),project_id TEXT REFERENCES projects(id),name TEXT NOT NULL,mime TEXT NOT NULL,bytes INTEGER NOT NULL,created INTEGER NOT NULL);
        INSERT INTO assets_new(id,scene_id,name,mime,bytes,created) SELECT id,scene_id,name,mime,bytes,created FROM assets;
        DROP TABLE assets;
        ALTER TABLE assets_new RENAME TO assets;
        PRAGMA user_version=3;`);
      db.exec('COMMIT');
    }catch(error){db.exec('ROLLBACK');db.exec('PRAGMA foreign_keys=ON');throw error;}
    db.exec('PRAGMA foreign_keys=ON');
  }
  const get = (sql, ...params) => db.prepare(sql).get(...params);
  const all = (sql, ...params) => db.prepare(sql).all(...params);
  const run = (sql, ...params) => db.prepare(sql).run(...params);
  const tx = (fn) => {
    db.exec('BEGIN IMMEDIATE');
    try { const result = fn(); db.exec('COMMIT'); return result; }
    catch (err) { db.exec('ROLLBACK'); throw err; }
  };
  return { get, all, run, tx, backup:destination=>backup(db,destination), exec:sql=>db.exec(sql), close: () => db.close() };
}
