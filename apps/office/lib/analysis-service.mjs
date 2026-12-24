import { Worker } from 'node:worker_threads'
import { OfficeError } from './capacity.mjs'
import { tx } from './i18n.mjs'

// A single worker owns a read-only SQLite connection. Never hold a write
// transaction while waiting for a chart, and never grow an unbounded IPC queue.
export class AnalysisService {
  constructor(file) {
    this.file = file
    this.queue = []
    this.completed = 0
  }
  query(request) {
    if (this.closed) return Promise.reject(new OfficeError('state', tx('Ofis kapatılıyor.')))
    return new Promise((resolve, reject) => {
      // Only a superseded interactive chart may be dropped. Exports must finish.
      if (request.op === 'analytics' && request.query.interactive) {
        this.queue = this.queue.filter((item) => {
          if (item.request.op !== 'analytics' || !item.request.query.interactive) return true
          item.resolve(null)
          return false
        })
      }
      if (this.queue.length >= 12) {
        reject(new OfficeError('report', tx('Rapor sırası dolu. Biraz sonra tekrar dene.')))
        return
      }
      this.queue.push({ request, resolve, reject })
      this.pump()
    })
  }
  launch() {
    const worker = new Worker(new URL('./analysis-reader.mjs', import.meta.url), {
      workerData: { file: this.file },
      execArgv: [],
      env: process.env.TZ ? { TZ: process.env.TZ } : {},
    })
    this.worker = worker
    const crash = () => {
      if (worker !== this.worker) return
      this.worker = null
      this.finish({ ok: false })
    }
    worker.once('error', crash)
    worker.once('exit', crash)
    worker.on('message', (reply) => {
      if (worker === this.worker) this.finish(reply)
    })
  }
  pump() {
    if (this.active || !this.queue.length || this.closed) return
    this.active = this.queue.shift()
    try {
      if (!this.worker) this.launch()
      this.worker.postMessage(this.active.request)
    } catch {
      this.finish({ ok: false })
    }
  }
  finish(reply) {
    const task = this.active
    if (!task) return
    this.active = null
    if (reply.ok) {
      this.completed++
      task.resolve(reply.value)
    } else
      task.reject(
        reply.code === 'state'
          ? new OfficeError('state', reply.message)
          : new OfficeError('report', tx('Kullanım verileri okunamadı. Yeniden dene.')),
      )
    this.pump()
  }
  async close() {
    this.closed = true
    const worker = this.worker
    this.worker = null
    for (const task of [...this.queue, this.active])
      task?.reject(new OfficeError('state', tx('Ofis kapatılıyor.')))
    this.active = null
    this.queue = []
    if (worker) await worker.terminate()
  }
}
