// This worker has no provider, command, secret or project-file access. Reports
// read one consistent snapshot even while other applications update the office.
import { parentPort, workerData } from 'node:worker_threads'
import { DatabaseSync } from 'node:sqlite'
import { UsageReader } from './usage-reader.mjs'
import { analytics, csvReport } from './analytics.mjs'
import { setLanguage } from './i18n.mjs'
import { OfficeError } from './capacity.mjs'
const db = new DatabaseSync(workerData.file, { readOnly: true })
db.exec('PRAGMA query_only=ON; PRAGMA busy_timeout=3500;')
const ledger = new UsageReader(db)
parentPort.on('message', ({ op, projectNames, query, language, revision, now }) => {
  try {
    setLanguage(language)
    ledger.revision = revision
    db.exec('BEGIN')
    const report = op === 'usageCsv' ? csvReport : analytics
    const value = report(ledger, projectNames, query, now)
    db.exec('COMMIT')
    parentPort.postMessage({ ok: true, value })
  } catch (e) {
    if (db.isTransaction) db.exec('ROLLBACK')
    parentPort.postMessage(
      e instanceof OfficeError
        ? { ok: false, code: e.code, message: e.message }
        : { ok: false, code: 'report' },
    )
  }
})
parentPort.once('close', () => db.close())
