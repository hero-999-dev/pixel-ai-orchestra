import { testHeld } from './decide.mjs'

// Search only the small, local title index. No prompt or attachment is
// duplicated, and the renderer receives one project's page of metadata.
const fold = (value) =>
  String(value || '')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/[ıİ]/g, 'i')
    .toLowerCase()
    .trim()
const fields = 'id,project AS projectId,created,status,title,mode,steps,thread,direct'
const cap = (value, low, high) => Math.max(low, Math.min(high, Math.trunc(Number(value) || 0)))
export function prepareHistory(db) {
  db.function('office_title_matches', { deterministic: true }, (title, query) =>
    fold(title).includes(query) ? 1 : 0,
  )
  const columns = db
    .prepare('PRAGMA table_info(jobs)')
    .all()
    .map((row) => row.name)
  if (!columns.includes('thread')) db.exec('ALTER TABLE jobs ADD COLUMN thread TEXT')
  if (!columns.includes('direct')) db.exec('ALTER TABLE jobs ADD COLUMN direct INTEGER NOT NULL DEFAULT 0')
  // Only pre-index versions need to inspect their original job data. Re-running
  // is safe if a previous upgrade ended between the schema and data updates.
  db.exec(
    "UPDATE jobs SET thread=COALESCE(NULLIF(json_extract(data,'$.thread'),''),id),direct=COALESCE(json_extract(data,'$.direct'),0) WHERE thread IS NULL;" +
      'CREATE INDEX IF NOT EXISTS project_thread ON jobs(project,thread,created DESC);',
  )
}
// docs/karar-PAO-61A.md: marks the list rows whose delivery is held by a failed test.
// Only rows under review are read, and only the test's result, never its output.
export function markHeld(db, rows) {
  const read = db.prepare(
    "SELECT json_extract(data,'$.test.code') AS code,(json_extract(data,'$.test.stale') OR json_extract(data,'$.test.revision') IS NOT CAST(COALESCE((SELECT value FROM prefs WHERE key='revision:'||project),'0') AS INTEGER)) AS stale,json_extract(data,'$.test.auto') AS auto,json_extract(data,'$.test.empty') AS empty,json_type(data,'$.test') AS test,json_extract(data,'$.checks.status') AS due FROM jobs WHERE id=?",
  )
  return rows.map((row) => {
    if (row.status !== 'review' || row.direct) return row
    const r = read.get(row.id)
    const held = testHeld({
      status: 'review',
      test: r?.test === 'object' ? { code: r.code, stale: !!r.stale, empty: !!r.empty, auto: !!r.auto } : null,
      checks: { status: r?.due },
    })
    return held ? { ...row, held } : row
  })
}
export function historyPage(db, project, options = {}) {
  const limit = cap(options.limit ?? 30, 1, 80)
  const where = ['project=?'],
    values = [project]
  const title = fold(String(options.query || '').slice(0, 160))
  const thread = typeof options.thread === 'string' ? options.thread.slice(0, 128) : ''
  if (thread) {
    where.push('thread=?')
    values.push(thread)
  }
  if (title) {
    where.push('office_title_matches(title,?)')
    values.push(title)
  }
  if (['live', 'demo'].includes(options.mode)) {
    where.push('mode=?')
    values.push(options.mode)
  }
  if (['chat', 'team'].includes(options.kind)) {
    where.push('direct=?')
    values.push(options.kind === 'chat' ? 1 : 0)
  }
  if (
    [
      'running',
      'stopping',
      'queued',
      'waiting',
      'paused',
      'planReview',
      'review',
      'done',
      'cancelled',
      'blocked',
      'limit',
    ].includes(options.status)
  ) {
    where.push('status=?')
    values.push(options.status)
  }
  const filter = ' FROM jobs WHERE ' + where.join(' AND ')
  // A text/status/type search always exposes the matching individual turns.
  const grouped =
    options.grouped === true && !thread && !title && where.every((x) => x === 'project=?' || x === 'mode=?')
  const count = grouped ? 'COUNT(DISTINCT thread)' : 'COUNT(*)'
  const { total } = db.prepare('SELECT ' + count + ' AS total' + filter).get(...values)
  const pages = Math.max(1, Math.ceil(total / limit))
  const page = cap(options.page, 0, pages - 1)
  const offset = page * limit
  const select = grouped
    ? 'WITH turns AS (SELECT ' +
      fields +
      ',rowid AS seq,' +
      'ROW_NUMBER() OVER (PARTITION BY thread ORDER BY created DESC,rowid DESC) AS position,' +
      'COUNT(*) OVER (PARTITION BY thread) AS turns,SUM(steps) OVER (PARTITION BY thread) AS calls' +
      filter +
      ') SELECT turns.*, (SELECT title FROM jobs j WHERE j.id=turns.thread AND j.project=turns.projectId) AS firstTitle ' +
      'FROM turns WHERE position=1 ORDER BY created DESC,seq DESC LIMIT ? OFFSET ?'
    : 'SELECT ' + fields + filter + ' ORDER BY created DESC,rowid DESC LIMIT ? OFFSET ?'
  const rows = db
    .prepare(select)
    .all(...values, limit, offset)
    .map((r) => ({
      id: r.id,
      thread: r.thread,
      created: r.created,
      title: r.title,
      firstTitle: r.firstTitle || r.title,
      turns: r.turns || 1,
      steps: r.steps,
      calls: r.calls ?? r.steps,
      projectId: r.projectId,
      status: r.status,
      mode: r.mode,
      direct: !!r.direct,
    }))
  return { page, limit, offset, pages, total, grouped, rows: markHeld(db, rows) }
}
