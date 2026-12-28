import { steerTexts } from './steer.mjs'
import { tx, say, intl, language, percent, countLabel } from './i18n.mjs'
import { auditorRoute, auditVersions, exampleResult, qualityLabel, qualityVerdict } from './quality.mjs'
import { displayModel } from './model-labels.mjs'
import { optionsText, stanceNames, voiceRoute, VOTE } from './discuss.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { createTwoFilesPatch } from 'diff'
import { OfficeError } from './capacity.mjs'
import { caps, providers, periods, titles } from './catalog.mjs'

const ignore =
  /^(?:\.|node_modules$|vendor$|__pycache__$|build$|dist$|bin$|out$|coverage$|target$|release$|packages-lock|venv$)/i
const privateName =
  /(?:password|secrets?|credentials?|private[-_]?key|api[-_]?key|access[-_]?token|auth\.json|settings\.json|service[-_]?account|sifreler|şifreler|\.pem$|\.key$)/i
const textFile =
  /\.(md|txt|html?|json|css|scss|svg|tsx?|jsx?|mjs|cjs|mts|py|rb|dart|kt|java|swift|cpp|h|c|cs|rs|go|toml|ya?ml|sql|vue|svelte|xml|csv|tsv|tex|ini|r|lua|php|gradle|sh|ps1|gd|jsx|graphql)$/i
const forbid = (m) => {
  throw new OfficeError('file', m)
}
export const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')
// A recorded deletion is applied when the file is absent.
const appliedHash = (file) => (file.deleted ? null : digest(file.content))
export function canonical(dir) {
  if (typeof dir !== 'string' || !path.isAbsolute(dir) || !fs.statSync(dir).isDirectory())
    forbid(tx('Proje klasörü bulunamadı.'))
  const p = fs.realpathSync.native(dir)
  if (p === path.parse(p).root) forbid(tx('Proje olarak bir alt klasör seç.'))
  return p
}
export function normalizeName(s, allowPdf = false) {
  if (typeof s !== 'string' || s.length > 220) forbid(tx('Dosya adı geçersiz.'))
  const name = s.replaceAll('\\', '/'),
    parts = name.split('/')
  if (
    parts.length > 15 ||
    parts.some(
      (part) =>
        !part ||
        ignore.test(part) ||
        privateName.test(part) ||
        part.trim() !== part ||
        /[. ]$|[<>:"|?*\x00-\x1f]|^(con|nul|aux|prn|com\d|lpt\d)(\.|$)/i.test(part),
    )
  )
    forbid(tx('İzin verilmeyen dosya yolu.'))
  if (!textFile.test(name) && !(allowPdf && /\.pdf$/i.test(name))) forbid(tx('Desteklenmeyen dosya türü.'))
  return name
}
export function under(root, name, allowPdf = false) {
  const n = normalizeName(name, allowPdf)
  let p = root
  if (canonical(root) !== root) forbid(tx('Klasörün gerçek yolu değişti.'))
  for (const part of n.split('/')) {
    p = path.join(p, part)
    const stat = fs.lstatSync(p, { throwIfNoEntry: false })
    if (stat?.isSymbolicLink() || (stat?.nlink > 1 && stat.isFile()))
      forbid(tx('Bağlantılı dosyalar için işlem yapılamaz.'))
  }
  const rel = path.relative(root, p)
  if (!rel || rel === '..' || rel.startsWith('../') || rel.startsWith('..\\') || path.isAbsolute(rel))
    forbid(tx('Proje dışındaki yola erişilemez.'))
  return p
}
function baseline(p, limit = 262144) {
  const s = fs.statSync(p, { throwIfNoEntry: false })
  if (!s) return null
  if (!s.isFile() || s.size > limit) forbid(tx('Dosya boyutu düzenleme sınırını aşıyor.'))
  const b = fs.readFileSync(p)
  if (b.includes(0)) forbid(tx('İkili içerik düzenlenemez.'))
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(b)
  } catch {
    forbid(tx('Dosya UTF-8 biçiminde olmalı.'))
  }
  return { hash: digest(b), text: b.toString('utf8') }
}
export function appliedMatches(root, file) {
  if (!file.applied || !root) return undefined
  try {
    const current = baseline(under(root, file.name))
    if (file.deleted) return !current
    return !!current && current.hash === digest(file.content)
  } catch {
    return false
  }
}
export function inventory(root) {
  if (!root) return []
  const out = [],
    queue = ['']
  let count = 0
  while (queue.length && out.length < 1600 && count < 6000) {
    const from = queue.shift()
    let entries
    try {
      entries = fs.readdirSync(path.join(root, from), { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      if (++count > 6000 || out.length >= 1600) break
      if (ignore.test(entry.name) || privateName.test(entry.name) || entry.isSymbolicLink()) continue
      const rel = from ? from + '/' + entry.name : entry.name
      if (entry.isDirectory() && rel.split('/').length < 8) {
        queue.push(rel)
        continue
      }
      if (!entry.isFile()) continue
      try {
        const file = under(root, rel, true),
          size = fs.statSync(file).size
        const media = /\.(pdf|html?)$/i.test(rel)
        if (size <= (media ? 24 * 1024 * 1024 : 262144)) out.push({ name: rel, size, media })
      } catch {}
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, 'tr'))
}
// Every file the inventory rules admit, regardless of size or type. Full
// access uses it to tell a new file from an existing one it could not keep.
// Without `sizes` only the names are read, which is much faster.
export function walk(root, sizes = true) {
  const out = new Map(),
    queue = ['']
  let count = 0,
    truncated = false
  while (queue.length) {
    const from = queue.shift()
    let entries
    try {
      entries = fs.readdirSync(path.join(root, from), { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      if (++count > 20000) {
        truncated = true
        break
      }
      if (ignore.test(entry.name) || privateName.test(entry.name) || entry.isSymbolicLink()) continue
      const rel = from ? from + '/' + entry.name : entry.name
      if (entry.isDirectory()) {
        if (rel.split('/').length < 12) queue.push(rel)
        else truncated = true
        continue
      }
      if (!entry.isFile()) continue
      if (!sizes) {
        out.set(rel, null)
        continue
      }
      try {
        const st = fs.statSync(path.join(root, rel))
        out.set(rel, [st.size, st.mtimeMs])
      } catch {}
    }
    if (truncated) break
  }
  return { names: out, truncated }
}
const snapshotBytes = 32 * 1024 * 1024
// Owner-chosen full access lets a worker write the project itself. Keep the
// text files the app may manage (same ignore, private-name and size rules as
// a proposal) so each change can be shown, reviewed and undone.
export function snapshotProject(root) {
  const { names, truncated } = walk(root)
  const files = new Map()
  let bytes = 0
  for (const [name, stat] of names) {
    let data = null
    try {
      normalizeName(name)
      if (stat[0] <= 262144) data = baseline(under(root, name))
    } catch {}
    if (data) bytes += Buffer.byteLength(data.text)
    files.set(name, {
      stat,
      hash: data?.hash || null,
      text: data && bytes <= snapshotBytes && !holdsPrivate(name, data.text) ? data.text : null,
    })
  }
  return { at: Date.now(), files, truncated }
}
// Compare after the turn. Changes become already-applied records with the
// previous content, so the regular undo works. Anything the app could not keep
// (binary, too large, private-looking content) is listed, never guessed.
export function projectChanges(root, before, from) {
  const after = walk(root)
  const files = [],
    skipped = []
  const names = [...new Set([...before.files.keys(), ...after.names.keys()])].sort()
  for (const name of names) {
    const old = before.files.get(name)
    if (old && after.names.has(name) && old.stat[0] === after.names.get(name)[0] && old.stat[1] === after.names.get(name)[1])
      continue
    let now = null,
      readable = true
    try {
      normalizeName(name)
      now = baseline(under(root, name))
    } catch {
      readable = false
    }
    if (!old && !now && readable) continue
    if (old && old.hash && now && old.hash === now.hash) continue
    if (!readable || (old && old.text === null) || (now && holdsPrivate(name, now.text))) {
      skipped.push(name)
      continue
    }
    const previous = old ? old.text : ''
    const content = now ? now.text : ''
    const record = {
      id: randomUUID(),
      name,
      from,
      content,
      beforeHash: old ? old.hash : null,
      applied: Date.now(),
      saved: old ? old.text : null,
      reach: 'full',
      diff: createTwoFilesPatch('a/' + name, 'b/' + name, previous, content, '', '', { context: 3 }).slice(0, 100000),
    }
    if (!now) record.deleted = true
    files.push(record)
  }
  return { files, skipped, truncated: before.truncated || after.truncated }
}
// docs/karar-PAO-52A.md. Published key shapes, case-sensitive on purpose.
const keyShapes = new RegExp(
  '\\b(?:' +
    [
      'github_pat_\\w{30,}',
      'glpat-[\\w-]{20,}',
      'AIza[\\w-]{35}',
      '(?:AKIA|ASIA)[A-Z0-9]{16}\\b',
      'xox[abeoprs]-[\\w-]{16,}',
      'npm_[A-Za-z0-9]{36}',
      'hf_[A-Za-z0-9]{30,}',
      'xai-[A-Za-z0-9]{40,}',
      '[sr]k_(?:live|test)_[A-Za-z0-9]{16,}',
      '(?<![\\w-])eyJ[\\w-]{10,}\\.eyJ[\\w-]{10,}\\.[\\w-]{10,}',
    ].join('|') +
    ')',
  'g',
)
const keyName = '(?:password|secret|api[_-]?key|access[_-]?token|authorization)'
// const apiKey = '...': only a quoted value of 16+ characters with a letter and a digit.
const declaredKey = new RegExp(
  '\\b((?:const|let|var)[ \\t]+[\\w$]*' + keyName + '[ \\t]*(?::[ \\t]*string[ \\t]*)?=[ \\t]*)' +
    '(["\'`])(?=[^"\'`\\s]*[A-Za-z])(?=[^"\'`\\s]*\\d)[^"\'`\\s]{16,}\\2',
  'gi',
)
// export API_KEY=... in a shell or environment file.
const exportedKey = new RegExp('^([ \\t]*(?:export|set)[ \\t]+[\\w.-]*' + keyName + '=)(?=\\S)(.+)$', 'gim')
// $OTHER, "$1" and ${X:-} name a value, they do not hold one.
const shellReference = /^(["']?)\$(?:[A-Z_][A-Z0-9_]*|\d|\{[A-Za-z_]\w*(?::?-)?\})\1\s*$/
// docs/karar-PAO-54A.md. scheme://user:password@host. Every part has a bound, so a
// long line stays linear.
const addressKey =
  /(?<![a-z0-9+.-])([a-z][a-z0-9+.-]{1,30}:\/\/[^\s:\/@'"`<>?#]{0,100}:)([^\s'"`<>\/]{1,200})@(?=[\w[$%{-])/gi
const shellName = /^\$[A-Z_][A-Z0-9_]*$/
// "http://localhost:3000?to=a@b": a web address with a port and more text, no password.
const portOnly = (head, value) =>
  /^(?:https?|wss?):\/\/(?:localhost|[\w-]+(?:\.[\w-]+)+):$/i.test(head) && (/^\d{1,5}\?/.test(value) || (/localhost:$/i.test(head) && /^\d{1,5}[,;)]/.test(value)))
// A reference or a word that stands for the password holds none.
const noPassword =
  /^(?:\$\{[\w.]+(?:\([\w.]*\))?\}|\{[a-z_.]+\}|\{\{[\w.]+\}\}|%\w+%|\*+|x{3,}|\.{3}|p|pw|pwd|pass|passwd|password|parola|sifre|şifre|secret)$/i
// Walks forward once: when no end follows a beginning, none follows a later one. A block
// cut off before its end still hides its body (docs/karar-PAO-57A.md).
function withoutPem(text) {
  const begin = /-----BEGIN [^-]*PRIVATE KEY-----/gi,
    end = /-----END [^-]*PRIVATE KEY-----/gi,
    // An encrypted key starts with a few "Proc-Type: …" lines. A header takes its whole
    // line, or one word when the key was joined into one line: only one way to read it.
    body =
      /(?:(?:[ \t]*(?:[\r\n]|\\[rn]))+[ \t]*[A-Za-z-]{1,40}: [^\r\n\\]{0,200}(?=[\r\n\\])|[ \t]+[A-Za-z-]{1,40}: [^\s\\]{1,200}(?=[\s\\])){0,8}(?:(?:\s|\\[rn])*[A-Za-z0-9+/=]{16,})+/y
  let open = false,
    out = '',
    at = 0
  for (let m; (m = begin.exec(text)); ) {
    if (!open) {
      end.lastIndex = begin.lastIndex
      open = !end.exec(text)
    }
    if (open) {
      body.lastIndex = begin.lastIndex
      if (!body.exec(text)) continue
    }
    out += text.slice(at, m.index) + '[gizlendi]'
    at = begin.lastIndex = open ? body.lastIndex : end.lastIndex
  }
  return out + text.slice(at)
}
export const redact = (text) =>
  withoutPem(text)
    .replace(addressKey, (all, head, value) => (noPassword.test(value) || shellName.test(value) || portOnly(head, value) ? all : head + '[gizlendi]@'))
    .replace(keyShapes, '[gizlendi]')
    .replace(declaredKey, '$1$2[gizlendi]$2')
    .replace(exportedKey, (all, head, value) => (shellReference.test(value) ? all : head + '[gizlendi]'))
    .replace(
      /(?:sk-(?:[a-zA-Z]+-)?[a-zA-Z0-9_-]{18,}|gh[pousr]_[a-zA-Z0-9]{20,}|Bearer [\w_.~+/=-]{12,})/gi,
      '[gizlendi]',
    )
    .replace(
      /^([^\S\r\n\u2028\u2029]*["']?[\w.-]*(?:password|secret|api[_-]?key|access[_-]?token|authorization)["']?\s*[:=]\s*).+$/gim,
      '$1[gizlendi]',
    )
const codeFile = /\.(?:[cm]?js|jsx|tsx?)$/i
// The key half is the one redact() uses. If the two ever drift apart, the
// final redact() check in holdsPrivate still treats the line as private.
const keyLine =
  /^([^\S\r\n\u2028\u2029]*["']?[\w.-]*(?:password|secret|api[_-]?key|access[_-]?token|authorization)["']?)[ \t]*[:=][ \t]*(.+)$/gim
// A key line whose whole value is one of these only passes a reference along.
// Digits, other quotes, comments and extra text never match.
const codeValue = (() => {
  const ref = '(?:this|options)(?:\\.[A-Za-z_$]+)+',
    none = '\\(\\)[ \\t]*=>[ \\t]*null',
    fallback = '(?:' + none + '|\\([ \\t]*' + none + '[ \\t]*\\)|' + ref + ')'
  return new RegExp(
    '^(?:' +
      ref + '(?:[ \\t]*(?:\\|\\||\\?\\?)[ \\t]*' + fallback + ')?' +
      '|\\(\\)[ \\t]*=>[ \\t]*(?:null|undefined)' +
      '|([\'"])Bearer \\1 \\+ [A-Za-z_$]+' +
      ')[ \\t]*([,;]?)[ \\t]*$',
  )
})()
// Without a closing comma or semicolon the value may go on below the line.
const continues = (rest) =>
  /^[!|?&+\-*/%.<>=^([`,:]/.test(rest.replace(/^(?:\s|\/\/.*|\/\*[\s\S]*?\*\/)+/, ''))
// Whether a file must stay out of the undo record. Same answer as redact(),
// except that code files may hold key lines that carry no value of their own.
// Only for the undo record. Masking text for any other use stays with redact().
export function holdsPrivate(name, text) {
  if (redact(text) === text) return false
  if (!codeFile.test(name)) return true
  const rest = text.replace(keyLine, (line, key, value, at) => {
    const m = codeValue.exec(value)
    if (!m || redact(value) !== value || (!m[2] && continues(text.slice(at + line.length)))) return line
    return key + ';'
  })
  return redact(rest) !== rest
}
export function capture(root, names) {
  const files = []
  let bytes = 0
  for (const n of [...new Set(names)]) {
    if (!root || files.length >= 12) forbid(tx('En fazla 12 metin dosyası seçebilirsin.'))
    const name = normalizeName(n)
    const data = baseline(under(root, name))
    if (!data) forbid(tx('Seçili dosya bulunamadı.'))
    bytes += Buffer.byteLength(data.text)
    if (bytes > 30000) forbid(tx('Görev bağlamında en fazla 30 KB kaynak seçebilirsin.'))
    const safe = redact(data.text)
    files.push({ name, text: safe, hash: data.hash, masked: safe !== data.text })
  }
  return files
}
export function imageSize(bytes, type) {
  if (
    type === 'png' &&
    bytes.length >= 33 &&
    bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' &&
    bytes.toString('ascii', 12, 16) === 'IHDR'
  )
    return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)]
  if (
    type === 'webp' &&
    bytes.length >= 30 &&
    bytes.toString('ascii', 0, 4) === 'RIFF' &&
    bytes.toString('ascii', 8, 12) === 'WEBP'
  ) {
    switch (bytes.toString('ascii', 12, 16)) {
      case 'VP8X':
        return [1 + bytes.readUIntLE(24, 3), 1 + bytes.readUIntLE(27, 3)]
      case 'VP8 ':
        if (bytes.readUIntLE(23, 3) === 0x2a019d)
          return [bytes.readUInt16LE(26) & 16383, bytes.readUInt16LE(28) & 16383]
        break
      case 'VP8L':
        if (bytes[20] === 47)
          return [(bytes.readUInt16LE(21) & 16383) + 1, ((bytes.readUInt32LE(21) >>> 14) & 16383) + 1]
        break
    }
  }
  if (type === 'jpeg' && bytes[0] === 255 && bytes[1] === 216) {
    let i = 2
    while (i + 9 < bytes.length && bytes[i] === 255) {
      while (bytes[i] === 255) i++
      const code = bytes[i++]
      if (i + 7 >= bytes.length || code === 218 || code === 217) break
      if (code >= 208 && code <= 216) continue
      const len = bytes.readUInt16BE(i)
      if (len < 2 || i + len > bytes.length) break
      if ([192, 193, 194, 195, 197, 198, 199, 201, 202, 203, 205, 206, 207].includes(code) && len >= 7) {
        return [bytes.readUInt16BE(i + 5), bytes.readUInt16BE(i + 3)]
      }
      i += len
    }
  }
  return []
}
export function decodePhoto(photo) {
  if (typeof photo?.data !== 'string' || photo.data.length > 6 * 1024 * 1024) forbid(tx('Geçersiz görsel.'))
  const m = photo.data.match(/^data:image\/(jpeg|png|webp);base64,/)
  if (!m) forbid(tx('PNG, JPEG veya WebP seç.'))
  const bytes = Buffer.from(photo.data.slice(m[0].length), 'base64')
  if (bytes.length > caps.photoBytes || bytes.length < 12) forbid(tx('Görsel en fazla 4 MB olabilir.'))
  const type = m[1]
  const [width, height] = imageSize(bytes, type)
  if (!width || !height) forbid(tx('Görsel içeriği tanınmadı.'))
  if (width > 16384 || height > 16384 || width * height > 40000000)
    forbid(tx('Görsel en fazla 40 megapiksel olabilir.'))
  return { mime: 'image/' + type, bytes }
}
export function proposal(root, item, context, from) {
  const name = normalizeName(item.path)
  if (
    typeof item.content !== 'string' ||
    Buffer.byteLength(item.content) > caps.maxText ||
    item.content.includes('\0')
  )
    forbid(tx('Öneri metni geçersiz veya çok uzun.'))
  const f = context.find((x) => x.name === name)
  if (f?.masked) forbid(tx('Maskelenmiş dosyanın üzerine yazılamaz.'))
  const before = f?.text ?? ''
  let content = item.content
  if (f?.text.includes('\r\n')) content = content.replace(/\r?\n/g, '\r\n')
  if (f?.text.startsWith('\uFEFF') && !content.startsWith('\uFEFF')) content = '\uFEFF' + content
  const p = root ? under(root, name) : null
  const exists = p && fs.existsSync(p)
  const restricted = !!(exists && !f)
  return {
    id: randomUUID(),
    name,
    from,
    content,
    beforeHash: f?.hash || null,
    restricted,
    diff: createTwoFilesPatch('a/' + name, 'b/' + name, before, content, '', '', { context: 3 }).slice(
      0,
      100000,
    ),
  }
}
export function commitChanges(root, changes) {
  if (!root || !changes.length) forbid(tx('Değişiklik seçilmedi.'))
  const seen = new Set(),
    pending = []
  for (const file of changes) {
    if (file.restricted || file.applied) forbid(tx('Bu öneri uygulanamaz.'))
    const key = file.name.toLowerCase()
    if (seen.has(key)) forbid(tx('Aynı dosya için bir sürüm seç.'))
    seen.add(key)
    const p = under(root, file.name),
      prior = baseline(p)
    if ((prior?.hash || null) !== file.beforeHash)
      forbid(say('{file} değişmiş. Yeni içeriği inceleyerek tekrar çalıştır.', { file: file.name }))
    pending.push({ p, file, prior })
  }
  const done = []
  try {
    for (const { p, file, prior } of pending) {
      fs.mkdirSync(path.dirname(p), { recursive: true })
      const now = baseline(under(root, file.name))
      if ((now?.hash || null) !== (prior?.hash || null)) forbid(tx('Uygulama sırasında dosya değişti.'))
      if (file.deleted) {
        if (prior) fs.unlinkSync(p)
      } else if (prior) {
        const tmp = path.join(path.dirname(p), '.office-' + randomUUID() + '.tmp')
        try {
          fs.writeFileSync(tmp, file.content, { flag: 'wx', mode: fs.statSync(p).mode })
          fs.renameSync(tmp, p)
        } finally {
          if (fs.existsSync(tmp)) fs.unlinkSync(tmp)
        }
      } else fs.writeFileSync(p, file.content, { flag: 'wx' })
      done.push({ file, p, prior })
    }
  } catch (error) {
    for (const { p, prior, file } of done.reverse()) {
      if (file.deleted) {
        if (prior && !fs.existsSync(p)) fs.writeFileSync(p, prior.text, { flag: 'wx' })
        continue
      }
      if (baseline(p)?.hash !== digest(file.content)) continue
      if (prior) fs.writeFileSync(p, prior.text)
      else fs.unlinkSync(p)
    }
    throw error
  }
  for (const { file, prior } of done) {
    file.applied = Date.now()
    file.saved = prior?.text ?? null
  }
}
export function undoChanges(root, changes) {
  const targets = [],
    seen = new Set()
  for (const file of changes) {
    if (!file.applied || file.saved === undefined || seen.has(file.name.toLowerCase()))
      forbid(tx('Geri alınacak sürümü kontrol et.'))
    seen.add(file.name.toLowerCase())
    const p = under(root, file.name),
      current = baseline(p)
    if ((current?.hash || null) !== appliedHash(file))
      forbid(say('{file} uygulandıktan sonra değişti. Üzerine yazılmadı.', { file: file.name }))
    targets.push({ file, p })
  }
  const done = []
  try {
    for (const entry of targets) {
      const { file, p } = entry
      if ((baseline(under(root, file.name))?.hash || null) !== appliedHash(file))
        forbid(tx('İşlem sırasında dosya değişti.'))
      // Made and deleted again by the same job: nothing is on disk.
      if (file.saved === null && file.deleted) continue
      if (file.saved === null) fs.unlinkSync(p)
      else if (file.deleted) {
        fs.mkdirSync(path.dirname(p), { recursive: true })
        fs.writeFileSync(p, file.saved, { flag: 'wx' })
      } else {
        const tmp = path.join(path.dirname(p), '.office-' + randomUUID() + '.tmp')
        try {
          fs.writeFileSync(tmp, file.saved, { flag: 'wx', mode: fs.statSync(p).mode })
          fs.renameSync(tmp, p)
        } finally {
          if (fs.existsSync(tmp)) fs.unlinkSync(tmp)
        }
      }
      done.push(entry)
    }
  } catch (e) {
    for (const { file, p } of done.reverse()) {
      if (file.deleted) {
        if (baseline(p)?.hash === digest(file.saved)) fs.unlinkSync(p)
        continue
      }
      if (file.saved === null && !fs.existsSync(p)) fs.writeFileSync(p, file.content, { flag: 'wx' })
      if (file.saved !== null && baseline(p)?.hash === digest(file.saved)) fs.writeFileSync(p, file.content)
    }
    throw e
  }
  for (const { file } of targets) {
    markReverted(file)
  }
}
// docs/karar-PAO-59A.md. One job may have written the same file several times. The
// plan joins those records: the content before the first one, the state after the last.
// A file that somebody else changed in between, or since, is named and never touched.
export function undoPlan(root, job) {
  const groups = new Map()
  for (const f of job.files) {
    if (!f.applied) continue
    const key = process.platform === 'linux' ? f.name : f.name.toLowerCase()
    groups.set(key, [...(groups.get(key) || []), f])
  }
  const ready = [],
    blocked = []
  for (const list of groups.values()) {
    const first = list[0],
      last = list.at(-1)
    // Without the first content only a middle version could come back: leave the file.
    let reason = list.some((f) => f.saved === undefined)
      ? 'unsaved'
      : list.some((f, i) => i && (f.beforeHash || null) !== appliedHash(list[i - 1]))
        ? 'between'
        : ''
    if (!reason)
      try {
        if ((baseline(under(root, last.name))?.hash || null) !== appliedHash(last)) reason = 'changed'
      } catch {
        reason = 'unreadable'
      }
    if (reason) blocked.push({ name: last.name, reason })
    else
      ready.push({
        id: last.id,
        ids: list.map((f) => f.id),
        name: last.name,
        content: last.content,
        applied: last.applied,
        saved: first.saved,
        ...(last.deleted ? { deleted: true } : {}),
      })
  }
  return { ready, blocked }
}
export function testSpec(folder) {
  if (!folder) return null
  try {
    const p = under(folder, 'package.json')
    const data = baseline(p, 1024 * 1024)
    if (data) {
      const scripts = JSON.parse(data.text.replace(/^\uFEFF/, '')).scripts
      if (typeof scripts?.test === 'string' && scripts.test.trim()) {
        return { command: 'npm test', kind: 'npm', signature: data.hash }
      }
    }
  } catch {}
  for (const root of [false, true])
    try {
      const dir = root ? folder : path.join(folder, 'tests')
      if (!fs.lstatSync(dir).isDirectory() || canonical(folder) !== folder) continue
      const list = fs
        .readdirSync(dir, { withFileTypes: true })
        .filter((e) => e.isFile() && (root ? /^test(?:_[a-zA-Z0-9_]+)?\.py$/ : /^test.*\.py$/i).test(e.name))
        .sort((a, b) => a.name.localeCompare(b.name, 'en'))
      if (list.length) {
        // Only run the visible files. Discovering "." could import unrelated subpackages.
        if (root && (list.length > 100 || list.some((e) => e.name.length > 128))) return null
        const parts = list.slice(0, 2000).map((e) => {
          const stat = fs.statSync(path.join(dir, e.name))
          return [e.name, stat.size, stat.mtimeMs]
        })
        if (root) {
          const files = parts.map(([name]) => name)
          return {
            kind: 'python-root',
            files,
            command: 'python -m unittest ' + files.join(' '),
            signature: digest(JSON.stringify(['root', parts])),
          }
        }
        return {
          command: 'python -m unittest discover -s tests',
          kind: 'python',
          signature: digest(JSON.stringify(parts)),
        }
      }
    } catch {}
  return null
}

// PAO-22B: a fingerprint of package.json that sees every change, whatever
// its size or content. The change log may skip a large or private-looking file.
export function manifestDigest(root) {
  if (!root) return null
  try {
    const p = under(root, 'package.json')
    const s = fs.statSync(p, { throwIfNoEntry: false })
    if (!s) return 'missing'
    if (!s.isFile() || s.size > 16 * 1024 * 1024)
      return digest(JSON.stringify(['other', s.isFile(), s.size, s.mtimeMs, s.ctimeMs]))
    return digest(fs.readFileSync(p))
  } catch {
    return 'unreadable'
  }
}

export function markReverted(f, at = Date.now()) {
  f.reverted = at
  delete f.applied
  delete f.saved
  delete f.interrupted
}
export function changeJournal(root, job, changes, undo = false) {
  const rows = changes.map((f) => {
    const prior = baseline(under(root, f.name))
    if (
      undo
        ? !f.applied || f.saved === undefined || (prior?.hash || null) !== appliedHash(f)
        : f.restricted || f.applied || (prior?.hash || null) !== f.beforeHash
    )
      forbid(say('{file} değişmiş. Yeni içeriği inceleyerek tekrar çalıştır.', { file: f.name }))
    return { id: f.id, ...(f.ids ? { ids: f.ids } : {}), before: prior?.hash || null, saved: undo ? f.saved : (prior?.text ?? null) }
  })
  return { id: job.id, project: job.projectId, undo, at: Date.now(), rows }
}

// Recovery never writes to the project. Only mark an interrupted operation if the file on disk
// exactly matches the complete intended bytes. A manual edit wins and remains untouched.
export function reconcileChanges(root, job, record) {
  const matched = [],
    conflicts = []
  for (const row of record.rows) {
    const f = job.files.find((item) => item.id === row.id)
    if (!f) continue
    try {
      const data = baseline(under(root, f.name)),
        actual = data?.hash || null
      const intended = record.undo ? (row.saved === null ? null : digest(row.saved)) : appliedHash(f)
      if (actual === intended) {
        if (record.undo) {
          for (const item of row.ids ? job.files.filter((x) => row.ids.includes(x.id)) : [f]) markReverted(item, record.at)
        } else {
          f.applied = record.at
          f.saved = row.saved
        }
        matched.push(f.name)
      } else if (actual !== row.before) conflicts.push(f.name)
    } catch {
      conflicts.push(f.name)
    }
  }
  return { matched, conflicts }
}
export function trackedDigest(root, job) {
  if (!root) return ''
  const list = new Set([
    ...job.context.map((f) => f.name),
    ...job.files.filter((f) => f.applied).map((f) => f.name),
  ])
  const current = []
  for (const name of [...list].sort()) {
    try {
      const st = fs.lstatSync(under(root, name))
      current.push([name, st.size, st.mtimeMs, st.ctimeMs])
    } catch {
      current.push([name, 'missing'])
    }
  }
  return digest(JSON.stringify(current))
}
export const esc = (s) =>
  String(s ?? '').replace(
    /[<>"'&]/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )
const reportStyle = `
*{box-sizing:border-box}
body{font:15px/1.53 "Segoe UI",sans-serif;color:#232944;margin:0 auto;padding:32px;max-width:930px;overflow-wrap:anywhere;print-color-adjust:exact;-webkit-print-color-adjust:exact}
header{display:flex;align-items:center;gap:12px;padding:13px 15px;background:#1a2030;color:#e8efff;border-radius:8px}
header b{font:700 14px Consolas,monospace;letter-spacing:1.6px;color:#95f0d0}header span{margin-left:auto;font-size:12px}
.pixel{width:7px;height:7px;margin:6px 12px 6px 6px;box-shadow:-7px 0 #83ebcb,7px 0 #83ebcb,0 -7px #83ebcb,0 7px #83ebcb;background:#29544c}
p{white-space:pre-wrap}aside,small{font-size:12px;color:#526078}aside{margin-top:16px;font-weight:600;letter-spacing:.3px}
h1{font-size:25px;line-height:1.28;margin:10px 0}
h2{font-size:18px;margin:26px 0 8px;line-height:1.4;border-bottom:1px solid #d5dbec;padding-bottom:7px;color:#443995}
h3{font-size:15px}article{padding:10px 15px;border:1px solid #d5dbec;border-radius:8px;margin:10px 0}article p{margin:6px 0}
.reply{border-left:4px solid #28826a;background:#edf8f4;border-radius:0 6px 6px 0;padding:13px 16px}
pre{white-space:pre-wrap;font-size:12px}h1,h2,h3,aside,header{break-after:avoid}
p{orphans:3;widows:3}table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums;font-size:13px}
th,td{text-align:left;vertical-align:top;padding:9px 5px;border-bottom:1px solid #dfe4ef}th{color:#4d5270;background:#f2f4fc}tr{break-inside:avoid}
td small{display:block;font-size:11px}thead{display:table-header-group}
.gauge{width:100%;min-width:84px;display:flex;gap:2px;margin-top:3px}
.gauge i{height:7px;flex:1;background:#e6eaf2}.gauge i.on{background:#31806e}
@media print{body{padding:8px 18px;font-size:13px}header{font-size:12px}h2{font-size:16px;margin-top:18px}h1{font-size:21px}table{font-size:12px}aside,small{font-size:11px}}
@media screen and (max-width:500px){body{padding:14px}table{font-size:12px}td{padding:7px 3px}.gauge{min-width:46px;gap:1px}header{flex-wrap:wrap}}
`
function reportUsage(usage, mode) {
  const n = (v, d = 0) => (v == null ? '—' : Number(v).toLocaleString(intl(), { maximumFractionDigits: d }))
  const currency = (v, code = 'USD') =>
    new Intl.NumberFormat(intl(), { style: 'currency', currency: code, maximumFractionDigits: 6 }).format(v)
  const total = usage.total
  const tokens = (r) => (r.estimatedCalls || r.reportedCalls ? (r.estimated ? '≈ ' : '') + n(r.tokens) : '—')
  const impact = (r) => {
    const values = Object.values(r.limits).map((w) => {
      const scope = w.scope && w.scope !== 'all' ? ' / ' + esc(w.scope) : ''
      return (
        esc(periods[w.period] || w.period) +
        scope +
        ' ≈ ' +
        n(w.points, 4) +
        ' ' +
        tx('puan') +
        (w.amount != null ? ' · ≈ ' + esc(currency(w.amount, w.currency)) : '')
      )
    })
    if (r.priced) values.push('API ≈ ' + esc(currency(r.api)))
    if (r.held) values.push(tx('Ayrılan') + ' ' + esc(currency(r.held)))
    return values.join('<br>') || '—'
  }
  const lines = usage.models
    .map((r) => {
      const share = total.tokens ? (100 * r.tokens) / total.tokens : 0
      const pixels = Array.from(
        { length: 20 },
        (_, i) => '<i' + (i < Math.round(share / 5) ? ' class="on"' : '') + '></i>',
      ).join('')
      return (
        '<tr><td><b>' +
        esc(r.title) +
        '</b><small>' +
        esc(providers[r.pool]?.name || r.pool) +
        '</small><small>' +
        esc(r.model) +
        '</small></td>' +
        '<td>' +
        tokens(r) +
        '<small>' +
        countLabel(r.calls, 'çağrı', 'call') +
        '</small></td><td>' +
        (total.tokens ? percent(share, 1) : '—') +
        '<div class="gauge">' +
        pixels +
        '</div></td><td>' +
        impact(r) +
        '</td></tr>'
      )
    })
    .join('')
  const detail = [
    tx('Ölçülen') + ' ' + n(total.reportedCalls ? total.reported : null),
    tx('Tahmin') + ' ' + n(total.estimatedCalls ? total.estimated : null),
    tx('Girdi') + ' ' + n(total.inputs ? total.input : null),
    tx('Çıktı') + ' ' + n(total.outputs ? total.output : null),
  ]
  if (total.unmeasured) detail.push(tx('Ölçülmedi') + ' ' + countLabel(total.unmeasured, 'çağrı', 'call'))
  return (
    '<p><b>' +
    tokens(total) +
    ' token</b> · ' +
    detail.join(' · ') +
    '</p>' +
    '<table><thead><tr><th>' +
    tx('Model ve abonelik') +
    '</th><th>Token</th><th>' +
    tx('Token payı') +
    '</th><th>' +
    tx('Kota ve tutar') +
    '</th></tr></thead><tbody>' +
    lines +
    '</tbody></table>' +
    '<p><small>' +
    (mode === 'demo'
      ? tx('Prova sayıları örnektir. Aboneliğini ve canlı istatistiklerini etkilemez.')
      : tx(
          'Yüzde, bu görevdeki token payıdır. Kota değişimi ayrı hesaplanır. ≈ tahmini, çizgi ölçülmeyen değeri gösterir.',
        ) +
        ' ' +
        tx(
          'Kota etkisi aynı dönemdeki ClaWus ölçümlerinden paylaştırılır. Diğer uygulamaların kullanımı bu tahmini etkileyebilir.',
        )) +
    '</small></p>'
  )
}
// PAO-69A: a shared plan has headings, lists and step names. Everything else is plain text.
const planMarkup = (text, e) =>
  text
    .split('\n')
    .map((line) =>
      line.startsWith('## ')
        ? '<b>' + e(line.slice(3)) + '</b>'
        : line.startsWith('- ')
          ? '• ' + e(line.slice(2))
          : e(line).replace(/^(\d+\. )\*\*(.+?)\*\*/, '$1<b>$2</b>'),
    )
    .join('\n')
export function renderReport(job, usage = null) {
  const e = esc
  const section = (name, body) => '<h2>' + e(name) + '</h2>' + body
  const by = (id, row) => displayModel(row?.route || job.team.find((a) => a.id === id)) || id
  const audit = (q, historical = false) => {
    const route = auditorRoute(job, q)
    const name = route
      ? [displayModel(route), providers[route.pool]?.name].filter(Boolean).join(' · ')
      : q.agent
        ? by(q.agent)
        : ''
    const versions = auditVersions(job, q)
      .filter((f) => f.previous != null)
      .map((f) => e(f.name) + ' v' + f.previous)
    const stamp = Number.isFinite(q.at) ? new Date(q.at).toLocaleString(intl()) : ''
    return (
      '<article><b>' +
      e([historical ? qualityLabel(q.verdict) : '', name, stamp].filter(Boolean).join(' · ')) +
      '</b>' +
      (versions.length ? '<p><small>' + versions.join(' · ') + '</small></p>' : '') +
      '<p>' +
      e(q.answer) +
      '</p>' +
      (q.contributor
        ? '<p>' + e(tx('Denetçi teslimdeki dosyalardan birini yazdı. Bağımsız onay veremiyor.')) + '</p>'
        : '') +
      (q.conflict
        ? '<p>' + e(tx('Onay ile bildirilen karşı örnekler çelişiyor. İkinci bir kontrol gerekli.')) + '</p>'
        : '') +
      (q.examples?.length
        ? '<p><b>' +
          e(tx('Tekrar denenecek örnekler')) +
          '</b>' +
          (q.probed
            ? ''
            : '<br><small>' + e(tx('Denetçinin öngörüsü. Bu örnekler otomatik çalıştırılmadı.')) + '</small>') +
          '</p>' +
          q.examples
            .map(
              (row, i) =>
                '<p><b>#' +
                (i + 1) +
                e(row.path ? ' · ' + row.path : '') +
                '</b><br>' +
                e(tx('Girdi') + ' · ' + row.input) +
                '<br>' +
                e(tx('Beklenen') + ' · ' + row.expected) +
                '<br>' +
                e(tx('Öngörülen') + ' · ' + row.predicted) +
                (q.probed ? '<br>' + e(tx('Yerel sonuç') + ' · ' + exampleResult(row)) : '') +
                '</p>',
            )
            .join('')
        : '') +
      (q.checks || []).map((s) => '<p>• ' + e(s) + '</p>').join('') +
      '</article>'
    )
  }
  const test = job.test
  const direct = !!job.direct
  const status = test?.stale
    ? tx('Son değişiklikten önceki sonuç')
    : test?.empty
      ? tx('Çalışan test bulunamadı')
      : test?.code === 0
        ? tx('Geçti')
        : tx('Başarısız veya durduruldu')
  const reviews = job.events.filter(
    (m) => ['review', 'reply', 'vote'].includes(m.stage) && m.type === 'message',
  )
  const handovers = job.events.filter((m) => m.type === 'handoff')
  // PAO-69A: who said what in each round, and who could not answer.
  const opinions = job.discuss ? job.events.filter((m) => m.type === 'message' && m.stage === 'opinion') : []
  // The answer of a vote already lists every ballot and who did not vote.
  const missing = (job.discuss?.absent || []).filter((a) => a.round !== VOTE)
  const rounds = [...new Set([...opinions, ...missing].map((m) => m.round))].sort((a, b) => a - b)
  const voice = (id) => by(id, { route: voiceRoute(job, id) })
  const spoke = (id) => {
    const said = opinions.find((m) => m.voice === id)
    return said ? by(said.actor, said) : voice(id)
  }
  const answer = job.final?.answer || job.final?.summary || tx('Teslim bekleniyor.')
  return (
    '<!doctype html><html lang="' +
    language() +
    '"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
    "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'\">" +
    '<title>' +
    e(job.title) +
    '</title><style>' +
    reportStyle +
    '</style></head><body>' +
    '<header><i class="pixel"></i><b>PIXEL AI ORCHESTRA</b><span>' +
    (job.mode === 'demo' ? tx('PROVA · SİMÜLE YANITLAR') : tx('CANLI')) +
    '</span></header>' +
    '<aside>' +
    e(job.projectName) +
    ' · ' +
    e(new Date(job.created).toLocaleString(intl())) +
    ' · ' +
    countLabel(job.used, 'çağrı', 'call') +
    '</aside>' +
    '<h1>' +
    e(job.title) +
    '</h1>' +
    (job.request !== job.title ? '<p>' + e(job.request) + '</p>' : '') +
    steerTexts(job).map((text) => '<p>' + tx('Çalışırken eklenen talimat') + ': ' + e(text) + '</p>').join('') +
    section(
      (direct ? tx('Yanıt') + ' · ' : tx('Yönetici · ')) +
        by(job.final?.agent || job.manager || job.boss, job.final),
      '<p class="reply">' + (job.discuss ? planMarkup(answer, e) : e(answer)) + '</p>',
    ) +
    // Without a winner the answer itself lists the options.
    (job.final?.vote?.winner
      ? section(tx('Seçenekler'), '<p class="reply">' + planMarkup(optionsText(job.final.vote.options), e) + '</p>')
      : '') +
    (job.quality
      ? section(
          tx('Kalite kontrolü') + ' · ' + qualityLabel(qualityVerdict(job)),
          (qualityVerdict(job) === 'stale'
            ? '<p>' + e(tx('Önceki karar güncel sürüm için onay sayılmaz.')) + '</p>'
            : '') + audit(job.quality, qualityVerdict(job) === 'stale'),
        )
      : '') +
    (job.auditHistory?.length
      ? section(
          tx('Önceki denetimler'),
          [...job.auditHistory]
            .reverse()
            .map((q) => audit(q, true))
            .join(''),
        )
      : '') +
    (job.parts.length
      ? section(
          tx('İş bölümü'),
          job.parts
            .map(
              (p, i) =>
                '<article><b>' +
                (i + 1) +
                '. ' +
                e(p.title) +
                ' · ' +
                e(by(p.revised?.agent || p.agent) || tx('Bekliyor')) +
                '</b><p>' +
                e(p.revised?.answer || p.output?.answer || p.output?.summary || p.brief) +
                '</p></article>',
            )
            .join(''),
        )
      : '') +
    (handovers.length
      ? section(tx('Görev devirleri'), handovers.map((m) => '<p>' + e(m.text) + '</p>').join(''))
      : '') +
    (rounds.length
      ? section(
          tx('Görüşler'),
          rounds
            .map(
              (r) =>
                '<h3>' +
                e(say('{n}. tur', { n: r })) +
                '</h3>' +
                opinions
                  .filter((m) => m.round === r)
                  .map(
                    (m) =>
                      '<p><b>' +
                      e(by(m.actor, m)) +
                      (stanceNames[m.stance] ? ' · ' + e(stanceNames[m.stance]) : '') +
                      '</b><br>' +
                      e(m.text) +
                      (m.objections || [])
                        .map((o) => '<br>' + e((o.to ? '→ ' + spoke(o.to) + ': ' : '→ ') + o.text))
                        .join('') +
                      '</p>',
                  )
                  .join('') +
                missing
                  .filter((a) => a.round === r)
                  .map((a) => '<p><b>' + e(voice(a.voice)) + ' · ' + tx('Katılmadı') + '</b><br>' + e(a.reason) + '</p>')
                  .join(''),
            )
            .join(''),
        )
      : '') +
    (reviews.length
      ? section(
          tx('Değerlendirmeler'),
          reviews
            .map(
              (m) =>
                '<p><b>' +
                e(titles[m.stage]) +
                ' · ' +
                e(by(m.actor, m)) +
                (m.to ? ' → ' + e(by(m.to)) : '') +
                '</b><br>' +
                e(m.text) +
                '</p>',
            )
            .join(''),
        )
      : '') +
    (!direct || job.files.length
      ? section(
          tx('Karar ve teslim'),
          (job.tally?.description ? '<p>' + e(job.tally.description) + '</p>' : '') +
            '<p>' +
            job.files.map((f) => e(f.name) + (f.applied ? tx(' · uygulandı') : tx(' · öneri'))).join('<br>') +
            '</p>',
        )
      : '') +
    (usage?.total?.calls ? section(tx('Kullanım analizi'), reportUsage(usage, job.mode)) : '') +
    (!direct || test
      ? section(
          tx('Doğrulama'),
          test
            ? '<p>' + e(test.command) + ' · ' + e(status) + '</p><pre>' + e(test.output) + '</pre>'
            : tx('Proje testi çalıştırılmadı.'),
        )
      : '') +
    '</body></html>'
  )
}
