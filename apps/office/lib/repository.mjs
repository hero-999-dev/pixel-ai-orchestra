import { Ledger } from './ledger.mjs'
import { PerformanceIndex } from './performance.mjs'
import { prepareHistory, historyPage, markHeld } from './history.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

export class Repository {
  constructor(folder) {
    if (folder) fs.mkdirSync(folder, { recursive: true })
    this.file = folder ? path.join(folder, 'office.sqlite') : null
    this.db = new DatabaseSync(this.file || ':memory:')
    this.db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=3500; PRAGMA foreign_keys=ON;')
    this.db.exec(
      'CREATE TABLE IF NOT EXISTS prefs(key TEXT PRIMARY KEY, value TEXT NOT NULL);' +
        'CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY, project TEXT NOT NULL, created INTEGER, status TEXT, title TEXT, mode TEXT, steps INTEGER, data TEXT NOT NULL);' +
        'CREATE INDEX IF NOT EXISTS project_time ON jobs(project, created DESC);' +
        "CREATE INDEX IF NOT EXISTS work_time ON jobs(created DESC) WHERE status NOT IN ('done','cancelled');" +
        'CREATE TABLE IF NOT EXISTS images(job TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE, idx INTEGER NOT NULL, mime TEXT, data BLOB, PRIMARY KEY(job,idx));',
    )
    this.atomic(() => prepareHistory(this.db))
    this.db.exec(
      'CREATE TABLE IF NOT EXISTS consoleTurns(job TEXT PRIMARY KEY REFERENCES jobs(id) ON DELETE CASCADE,project TEXT NOT NULL,mode TEXT NOT NULL,seat TEXT NOT NULL,created INTEGER);' +
        'CREATE INDEX IF NOT EXISTS console_history ON consoleTurns(project,mode,seat,created DESC);' +
        'CREATE TABLE IF NOT EXISTS consoleRetries(source TEXT PRIMARY KEY REFERENCES consoleTurns(job) ON DELETE CASCADE,child TEXT NOT NULL UNIQUE REFERENCES consoleTurns(job) ON DELETE CASCADE);',
    )
    this.ledger = new Ledger(this)
    this.atomic(() => {
      this.performance = new PerformanceIndex(this.db)
    })
    this.historyRevision = 0
  }
  get(key, fallback) {
    const row = this.db.prepare('SELECT value FROM prefs WHERE key=?').get(key)
    return row ? JSON.parse(row.value) : fallback
  }
  set(key, value) {
    this.db.prepare('INSERT OR REPLACE INTO prefs(key,value) VALUES(?,?)').run(key, JSON.stringify(value))
  }
  atomic(fn) {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const res = fn()
      this.db.exec('COMMIT')
      return res
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
  }
  saveBook(book) {
    const changed = this.atomic(() => this.ledger.persist(book))
    this.ledger.committed(changed)
  }
  checkpoint(j, book, pictures, onCommit) {
    const changed = this.atomic(() => {
      this.db
        .prepare(
          'INSERT INTO jobs(id,project,created,status,title,mode,steps,data,thread,direct) VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,status=excluded.status,steps=excluded.steps',
        )
        .run(
          j.id,
          j.projectId,
          j.created,
          j.status,
          j.title,
          j.mode,
          j.used,
          JSON.stringify(j),
          j.thread || j.id,
          j.direct ? 1 : 0,
        )
      if (j.consoleSeat)
        this.db
          .prepare('INSERT OR IGNORE INTO consoleTurns(job,project,mode,seat,created) VALUES(?,?,?,?,?)')
          .run(j.id, j.projectId, j.mode, j.consoleSeat, j.created)
      if (pictures)
        for (const [i, p] of pictures.entries()) {
          this.db.prepare('INSERT INTO images(job,idx,mime,data) VALUES(?,?,?,?)').run(j.id, i, p.mime, p.bytes)
        }
      this.performance.save(j)
      onCommit?.()
      return this.ledger.persist(book, j.id)
    })
    this.ledger.committed(changed)
    this.historyRevision++
  }
  count(project) {
    return this.db.prepare('SELECT COUNT(*) AS n FROM jobs WHERE project=?').get(project).n
  }
  consoleHeads(project, mode) {
    return this.db
      .prepare(
        "SELECT c.job,c.seat,json_extract(j.data,'$.team[0].model') as model,json_extract(j.data,'$.team[0].pool') as pool,json_extract(j.data,'$.team[0].effort') as effort FROM consoleTurns c JOIN jobs j ON c.job=j.id WHERE c.project=? AND j.project=? AND c.mode=? AND j.status='done' AND c.rowid=(SELECT x.rowid FROM consoleTurns x JOIN jobs a ON x.job=a.id WHERE x.project=c.project AND x.mode=c.mode AND x.seat=c.seat AND a.status='done' ORDER BY x.created DESC,x.rowid DESC LIMIT 1)",
      )
      .all(project, project, mode)
  }
  history(project, options) {
    return historyPage(this.db, project, options)
  }
  list(project, limit = 250) {
    return this.db
      .prepare(
        'SELECT id,project as projectId,created,status,title,mode,steps FROM jobs WHERE project=? ORDER BY created DESC, rowid DESC LIMIT ?',
      )
      .all(project, limit)
  }
  linkRetry(source, child) {
    // Called inside the new job checkpoint. Neither turn, its note selection,
    // nor its usage is overwritten. Forgetting either removes only the link.
    this.db.prepare('INSERT INTO consoleRetries(source,child) VALUES(?,?)').run(source, child)
  }
  replacement(id) {
    return this.db.prepare('SELECT child FROM consoleRetries WHERE source=?').get(id)?.child
  }
  workItems() {
    const rows = this.db
      .prepare(
        "SELECT id,project as projectId,created,status,title,mode,steps,json_extract(data,'$.via') as via,json_extract(data,'$.from') as \"from\" FROM jobs WHERE status NOT IN ('done','cancelled') AND NOT EXISTS (SELECT 1 FROM consoleRetries r WHERE r.source=jobs.id) ORDER BY created DESC,rowid DESC",
      )
      .all()
    return markHeld(this.db, rows)
  }
  reviews() {
    return this.db
      .prepare(
        "SELECT id,project FROM jobs WHERE status='review' AND status NOT IN ('done','cancelled') AND direct=0 ORDER BY created DESC,rowid DESC",
      )
      .all()
  }
  // docs/karar-PAO-51A.md rule 7: jobs closed without approval that are still closed, newest closing first.
  closed() {
    return this.db
      .prepare(
        "WITH c AS (SELECT id,project,title,created,json_extract(data,'$.closed') AS at FROM jobs WHERE status='cancelled' AND direct=0) SELECT id,project,title,at FROM c WHERE at>0 ORDER BY at DESC,created DESC",
      )
      .all()
  }
  active() {
    return this.db
      .prepare(
        "SELECT id FROM jobs WHERE status IN ('queued','running','stopping','waiting') ORDER BY created ASC, rowid ASC",
      )
      .all()
      .map((row) => this.load(row.id))
  }
  load(id) {
    const row = this.db.prepare('SELECT data FROM jobs WHERE id=?').get(id)
    return row ? JSON.parse(row.data) : null
  }
  photos(id) {
    return this.db
      .prepare('SELECT mime,data FROM images WHERE job=? ORDER BY idx')
      .all(id)
      .map((v) => ({ mime: v.mime, bytes: Buffer.from(v.data) }))
  }
  // PAO-69A rule 10: the job a discussion plan was started as, also after a stop
  // between saving that job and saving the discussion.
  startedFrom(project, id) {
    return (
      this.db
        .prepare(
          // A revision carries the plan of its first job on, but was not started from it.
          "SELECT id FROM jobs WHERE project=? AND json_extract(data,'$.basePlan.id')=? AND json_extract(data,'$.basePlan.inherited') IS NULL LIMIT 1",
        )
        .get(project, id)?.id || null
    )
  }
  has(id) {
    return !!this.db.prepare('SELECT 1 FROM jobs WHERE id=?').get(id)
  }
  forget(id) {
    // PAO-69A rule 10: without its job the plan can be started again.
    this.db
      .prepare(
        "UPDATE jobs SET data=json_remove(data,'$.startedJob') WHERE id=(SELECT json_extract(data,'$.basePlan.id') FROM jobs WHERE id=?) AND json_extract(data,'$.startedJob')=?",
      )
      .run(id, id)
    if (this.db.prepare('DELETE FROM jobs WHERE id=?').run(id).changes) {
      this.historyRevision++
      this.ledger.revision++
    }
  }
  close() {
    this.db.close()
  }
}
export function legacyProjects(filename) {
  if (!filename || !fs.existsSync(filename)) return []
  let db
  try {
    db = new DatabaseSync(filename, { readOnly: true })
    return db.prepare('SELECT name,path FROM projects ORDER BY updated_at DESC LIMIT 200').all()
  } catch {
    return []
  } finally {
    db?.close()
  }
}
