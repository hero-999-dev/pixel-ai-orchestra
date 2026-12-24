// docs/karar-PAO-35A.md: a free look before any paid review. A file that cannot be
// parsed cannot work. Lenient on purpose: whatever some JavaScript host accepts passes.
import { parse } from '@babel/parser'
import { auditFiles } from './quality.mjs'

const KINDS = { mjs: 'module', cjs: 'script', js: 'unambiguous', jsx: 'unambiguous' }
const LIMIT = 400000

export function syntaxError(name, text) {
  const kind = KINDS[/\.([a-z]+)$/i.exec(name || '')?.[1].toLowerCase()]
  if (!kind || typeof text !== 'string' || text.length > LIMIT || /@flow\b/.test(text)) return null
  const read = (sourceType) => {
    try {
      parse(text, {
        sourceType,
        allowReturnOutsideFunction: true,
        allowAwaitOutsideFunction: sourceType !== 'script',
        allowNewTargetOutsideFunction: true,
        allowSuperOutsideMethod: true,
        allowUndeclaredExports: true,
        plugins: ['jsx', 'decorators', 'decoratorAutoAccessors', 'explicitResourceManagement', 'deprecatedImportAssert'],
      })
      return null
    } catch (e) {
      return e
    }
  }
  const e = read(kind)
  // In a plain script `await` is an ordinary name.
  if (!e?.loc || (kind === 'unambiguous' && !read('script'))) return null
  return {
    path: name,
    line: e.loc.line,
    message: String(e.message).split('\n')[0].replace(/\s*\(\d+:\d+\)$/, '').slice(0, 200),
    text: (text.split(/\r?\n/)[e.loc.line - 1] || '').trim().slice(0, 200),
  }
}
// The current version of every delivered file. A file that was already
// unreadable for this parser before the job is not this job's mistake.
export function deliveredErrors(j) {
  return auditFiles(j)
    .filter((f) => !f.deleted && !f.restricted)
    .map((f) => {
      const error = syntaxError(f.name, f.content)
      if (!error) return null
      const same = (x) => x.name.toLowerCase() === f.name.toLowerCase()
      // The first write of the job keeps the text it found on disk.
      const before = j.files.find((x) => same(x) && x.applied)?.saved ?? j.context?.find(same)?.text
      return before && syntaxError(f.name, before) ? null : error
    })
    .filter(Boolean)
}
