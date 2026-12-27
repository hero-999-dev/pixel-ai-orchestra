import fs from 'node:fs'
import path from 'node:path'
import { distinctModels, isPaid } from './catalog.mjs'
import { rank } from './capacity.mjs'
import { addAudit } from './leader.mjs'
import { writesSmall } from './tiers.mjs'
import { instructionText } from './coordination.mjs'
import { under, walk } from './workspace.mjs'

// docs/karar-PAO-49A.md: GLM writes a small job. In doubt a job is not small.
export const SMALL_REQUEST = 1200
export const SMALL_TARGET = 16000
// The writer, the manager who takes over from it (rule 4) and the audit (rule 5).
const MIN_CALLS = 3
// Rule 2: the owner already decided these. An independent check is not among them.
const DECIDED = ['full_team', 'parallel_work', 'one_model', 'plan', 'planned', 'revision', 'multi_domain', 'multi_component']

const EXT =
  '(?:mdx?|markdown|rst|adoc|txt|html?|json[c5l]?|s?css|sass|less|svg|[cm]?[jt]sx?|vue|svelte|astro|py[iw]?|ipynb|rb|dart|kts?|java|scala|swift|cpp|cc|hpp|cs|c|h|rs|go|php|lua|r|sql|toml|ya?ml|xml|csv|tsv|tex|ini|cfg|conf|properties|gradle|sh|bash|ps1|psm1|gd|graphql|proto|tf|lock|log|bat|cmd|exe|dll|wasm|png|jpe?g|gif|webp|ico|pdf|docx?|xlsx?|pptx?|zip|tar|gz|ejs|hbs|twig|erb|cshtml|prisma|zig|fish|config|csproj|sln|xaml|hs|exs|liquid|vb|glsl|sqlite|db|mp[34]|wav|ttf|woff2?)'
const FILE = new RegExp('\\.' + EXT + '$', 'i')
// "a.mjs/b.mjs", "a.mjs-b.mjs" and "a.mjs+b.mjs" name two files in one word.
const JOINED = new RegExp('\\.' + EXT + '[-/+_~@:]', 'i')
// "utils.jsdeki": a Turkish ending without its apostrophe.
const GLUED = new RegExp('\\w\\.' + EXT + '(?:[dt][ae](?:n|ki)?|y?[iıuüae]|n?[iıuü]n|y?l[ae])$', 'i')
// 'my file.js': the words below would see only its last part. The apostrophe of
// "app.py'deki" opens nothing.
const SPACED = new RegExp('(?<![\\p{L}\\p{N}])(["\'`])[^"\'`\\n]*\\s[^"\'`\\n]*\\.' + EXT + '\\1', 'iu')
const BARE =
  /^(?:dockerfile|makefile|jenkinsfile|procfile|gemfile|rakefile|license|readme|changelog|\.(?:env|git\w+|npmrc|\w+rc|editorconfig|dockerignore)(?:\.\w+)*)$/i
const PRODUCT =
  /^(?:node|next|nuxt|vue|react|preact|angular|ember|backbone|express|nest|three|d3|chart|p5|alpine|moment|day|socket|able|matter|pixi|discord|electron|solid|knockout)\.js$/i
// `res.json(` is a call; "big.mjs(12,3)" is a compiler's way to name a line.
const CALL = /^[^/]+\.(?:json|log|html|css|go|db|lock|zip|r|c|h|rs|text)$/i
const OUTSIDE = /^(?:~|%\w+%|\$\w+)(?:\/|$)|^\.\.(?:\/|$)|^[a-z]:\/|^\/[^/]|^\/\/./i

// The files a request names, pasted code included. Null when that is in doubt.
// `maybe` receives words that are a target only if the project knows them.
export function namedFiles(input, maybe = new Set()) {
  const text = input.replace(/[“”«»]/g, '"').replace(/[‘’]/g, "'")
  if (SPACED.test(text) || /\\ \S*\.\w/.test(text)) return null
  const found = new Set()
  for (const m of text.matchAll(/[\p{L}\p{N}_$@~%+*.\-\/\\:]+/gu)) {
    const before = text[m.index - 1] || '',
      after = text.slice(m.index + m[0].length)
    const word = m[0]
      .replaceAll('\\', '/')
      .replace(/[.:]+$/, '')
      .replace(/(?::\d+){1,2}$/, '')
    if (/^[A-Z]:$/.test(m[0])) return null
    if (/^\((?!\d)/.test(after) && CALL.test(word)) continue
    if (/^console\.log$/i.test(word)) continue
    if (PRODUCT.test(word)) {
      maybe.add(word)
      continue
    }
    const file = FILE.test(word)
    // A place outside the project, named without a file. "</b>" is a tag.
    // "\n" and "\d+" are escapes.
    if (!file && before !== '<' && !/^\\[a-z](?![a-z])/i.test(m[0]) && OUTSIDE.test(word)) return null
    if (!file && GLUED.test(word)) return null
    if (!file && !BARE.test(word.split('/').at(-1))) {
      if (/[^/.]\/[^/]|[\p{L}_]\.[\p{L}]/u.test(word) && !/^[a-z]{2,}:/i.test(word)) maybe.add(word)
      continue
    }
    // ".mjs" is a kind of file, unless it is the end of a name like "[id].mjs".
    if (/^\.\w+$/.test(word) && file) {
      if (/[\])}]/.test(before)) return null
      continue
    }
    if (word.includes('*') || JOINED.test(word)) return null
    found.add(word)
  }
  return [...found]
}

// Rule 1: one file is named, but the work is wider. Read without accents and quotes.
const COUNT =
  '(?:[2-9]|[1-9]\\d+|iki|uc|dort|bes|alti|yedi|sekiz|dokuz|on|two|three|four|five|six|seven|eight|nine|ten|several|birkac|bircok|cok sayida)'
const WIDE = new RegExp(
  '\\b(?:(?:butun|tum|her|tamamen|bastan) (?:bir )?(?:proje|dosya|klasor|modul|sayfalar|kod tabani|uygulama|site|depo)\\w*' +
    '|proje\\w* (?:tamamen|bastan|yeniden|tumuyle)' +
    '|(?:whole|entire|all|every|each)(?: of)?(?: the| our| my)? (?:projects?|files?|codebase|modules?|pages|repo\\w*|apps?|application)' +
    '|' +
    COUNT +
    ' (?:ayri |farkli |yeni |different |separate |new |other |more )?(?:dosya|modul|sayfa|files?|modules?|pages?)\\w*' +
    '|(?:kullanan|cagiran|ilgili|diger|kalan) (?:butun |tum )?(?:dosya|modul|yer)\\w*' +
    '|(?:modullere|dosyalara|parcalara|bilesenlere) (?:bol|ayir|tasi)\\w*|ayri (?:bir )?dosya\\w*' +
    '|(?:separate|other|related|multiple) (?:files?|modules?)|split (?:it |this )?(?:up )?into)\\b',
)
// The same wish in everyday words, with something in between.
const WIDER = new RegExp(
  [
    'her (?:yer|sayfa)\\w*',
    '(?:kullanil|cagril|gec)\\w* (?:her |tum |butun )?yer\\w*',
    '(?:import eden|bagli|kullanan|cagiran) (?:tum |butun |her )?(?:dosya|yer)\\w*',
    '(?:tum|butun) (?:[\\w.-]+ ){0,2}(?:dosyalar|sayfalar|moduller|proje)\\w*|(?:tum|butun) kod\\w*',
    'projedeki (?:tum|butun|her|dosyalar)\\w*|projeyi|klasor\\w* (?:tum |butun )?dosyalar\\w*',
    "'[yn]?[iu] (?:\\w+ )?(?:bol|parcala|ayir)|dosya(?:yi|sini) (?:\\w+ )?(?:bol|parcala|ayir)|bilesen\\w* ayir\\w*",
    '(?:yeni|baska|kendi|ayri|farkli) (?:bir )?dosya\\w* (?:tasi|cikar|al|ayir|aktar)\\w*',
    'sayfalari olan|full.?stack|(?:backend|frontend) (?:and|ve) (?:backend|frontend)',
    '(?:react|vue|angular|svelte|next|electron|flutter|django) (?:uygulama\\w*|app|application)',
    'everywhere|(?:usages?|callers?|call sites?|references)|files? that (?:imports?|uses?|calls?)|described in',
    '(?:all|every|each|whole|entire)(?: [\\w.-]+){1,3} (?:project|files|codebase|modules|pages|repo|repository)',
    '(?:every|each) page|(?:across|throughout|convert|refactor|migrate|rewrite) (?:the |this |my |our )?(?:project|codebase|app|repo)',
    '(?:split|break)\\b[^\\n]{0,60}\\binto (?:[\\w-]+ ){0,2}(?:files|modules|components|parts)',
    '(?:move|extract)\\b[^\\n]{0,80}\\b(?:new|own|another|separate|different) (?:file|module)s?',
  ]
    .map((x) => (x[0] === "'" ? x : '\\b(?:' + x + ')\\b'))
    .join('|'),
)
// "Leave the other files alone" asks for less, not more.
const SPARED =
  /\b(?:diger|baska|oteki|other)\b[^.,;\n]{0,40}\b(?:dokunma(?:yin)?|degistirme(?:yin|den)?|elleme(?:yin)?)\b|\b(?:without (?:changing|touching|editing|modifying)|(?:do not|don't|dont|never) (?:change|touch|edit|modify)) [^.,;\n]{0,40}/g
// docs/karar-PAO-54A.md: "uzun kelime parçalara bölünür" tells what the code does with
// its data. An order ("böl", "bölünsün") or a clause about files or code stays wide.
const SPLITS =
  /\bparcalara bolun(?:ur|en|mus|erek|up|mez)\b|\b(?:is|are|gets?|be) split (?:up )?into (?=(?:[\w-]+ ){0,2}(?:pieces|chunks|parts|lines|segments|words)\b)/g
const CODE_THING =
  /\b(?:dosya|modul|bilesen|kod|sayfa|proje|sinif|fonksiyon|betik|uygulama)|\b(?:script|file|module|component|code|page|project|class|classes|function|app)s?\b/
const NAMED = new RegExp('\\w\\.' + EXT + '\\b', 'i')
const withoutSplits = (said) =>
  said
    .split(/([.;](?=\s|$)|\n)/)
    .map((clause) => (CODE_THING.test(clause) || NAMED.test(clause) ? clause : clause.replace(SPLITS, ' ')))
    .join('')
// A kind of file instead of its name: "index.html ve css dosyası".
const KINDS =
  /\b(css|stil|style|stylesheet|js|javascript|html|python|json)(?:(?:,| ve| and) \w+)* (?:dosya|files?\b)|\b(stylesheet)\b/g
const KIND = {
  css: 'css',
  stil: 'css',
  style: 'css',
  stylesheet: 'css',
  js: 'js',
  javascript: 'js',
  html: 'html',
  python: 'py',
  json: 'json',
}
// Rule 2: words the shared detector does not know. A false match keeps today's writer.
const ASKED =
  /\b(?:opus|sonnet|haiku|fable|gemini|neon|carbon|helium|hydrogen|grok|composer|glm|mistral|vibe|claude|gpt|codex|chatgpt)\b|\b(?:oylama|oylay\w*|oyla|oyla karar|(?:\d+|iki|uc|dort|bes) oy)\b|\bis kol\w*|\bparalel\w*|\bonce (?:bir |bana )?plan\w*|\bplan\w* (?:goster|onay|sun)\w*|\b(?:votes?|voting|workstreams?|in parallel|concurrently)\b|\b(?:plan first|show (?:me )?(?:the|a|your) plan)\b/
// A new file needs somebody to ask for it; "res.json yerine" names none.
const CREATES =
  /\b(?:olustur|yeni|ekle|yaz|yarat|hazirla|uret|dosya|modul|kaydet|create|add|new|write|make|file|module|save|generate|build|implement|yap|tasarla|kodla|design)/

// "x.test.mjs", "test_x.py" and "x_test.go" test x. Null for any other file.
export function testedName(name) {
  const at = name.lastIndexOf('/') + 1,
    base = name.slice(at)
  const tested =
    /^(.+)\.(?:test|spec)(\.[^.]+)$/i.exec(base) ||
    /^test_(.+)(\.py)$/i.exec(base) ||
    /^(.+)_(?:test|spec)(\.(?:py|go|rb))$/i.exec(base) ||
    /^(.+)Tests?(\.(?:java|kt|cs))$/.exec(base)
  if (tested) return tested[1] + tested[2]
  return /(?:^|\/)__tests__\//i.test(name) ? base : null
}
const FAMILY = /\.[cm]?[jt]sx?$/i
const folder = (name) => name.slice(0, name.lastIndexOf('/') + 1)
const base = (name) => name.slice(name.lastIndexOf('/') + 1)
const stem = (name) =>
  base(name)
    .replace(/\.[^.]+$/, '')
    .toLowerCase()
const same = (a, b) => a.toLowerCase() === b.toLowerCase()

// Rule 1, the part that reads the request and the disk. Reads sizes, sends nothing.
export function smallRequest({ request, sources = 0, follows = false }, root) {
  if (typeof request !== 'string' || request.length > SMALL_REQUEST) return false
  if (sources || follows || typeof root !== 'string' || !root) return false
  const maybe = new Set(),
    words = namedFiles(request, maybe)
  if (!words?.length) return false
  const said = withoutSplits(instructionText(request).replace(SPARED, ' '))
  if (WIDE.test(said) || WIDER.test(said) || ASKED.test(said)) return false
  const kinds = [...said.matchAll(KINDS)]
    .flatMap((m) => m[0].split(/[^a-z]+/))
    .map((x) => KIND[x])
    .filter(Boolean)
  if (kinds.some((kind) => !words.some((w) => w.toLowerCase().endsWith('.' + kind)))) return false
  try {
    let tree
    const files = () => {
      tree ??= walk(root, false)
      if (tree.truncated) throw new Error('too many files')
      return [...tree.names.keys()]
    }
    const exists = (name) => !!fs.lstatSync(under(root, name), { throwIfNoEntry: false })
    // A name may leave out the folders above it. Null: no such file, undefined: which one?
    const locate = (name) => {
      if (exists(name)) return name
      const hits = files().filter((f) => f.toLowerCase().endsWith('/' + name.toLowerCase()))
      return hits.length > 1 ? undefined : (hits[0] ?? null)
    }
    // A word of another kind, or a name with a space in it, that the project knows.
    for (const word of maybe) {
      const name = word.replace(/^\.\//, '').toLowerCase()
      const at = (f) =>
        ('/' + f.toLowerCase()).includes('/' + name) &&
        /^(?:$|\.|\/)/.test(('/' + f.toLowerCase()).split('/' + name).at(-1))
      if (files().some(at)) return false
    }
    const spoken = request.toLowerCase()
    for (const word of words) {
      const end = ' ' + base(word.replaceAll('\\', '/')).toLowerCase()
      if (
        spoken.includes(end) &&
        files().some((f) => base(f).toLowerCase().endsWith(end) && spoken.includes(base(f).toLowerCase()))
      )
        return false
    }
    // A file without an ending, such as Podfile, is only known by its presence.
    const plain = new Set(request.toLowerCase().match(/[\p{L}\p{N}_-]+/gu) || [])
    if (
      files().some(
        (f) =>
          /^[^.]+$/.test(base(f)) &&
          plain.has(base(f).toLowerCase()) &&
          !words.some((w) => same(base(w.replaceAll('\\', '/')), base(f))),
      )
    )
      return false
    // "app.js ile server": another project file, named without its ending.
    const beside = new Set(),
      plainText = ' ' + spoken.replace(/['’][\p{L}]+/gu, '') + ' '
    for (const m of plainText.matchAll(/(?<=[\s,])([\p{L}\p{N}_-]+)(?= (?:ve|ile|and|dosya|files?\b))/gu))
      beside.add(m[1])
    for (const m of plainText.matchAll(/(?:\b(?:ve|ile|and)|,) ([\p{L}\p{N}_-]+)(?![\p{L}\p{N}_\/-]|\.\p{L})/gu))
      beside.add(m[1])
    const own = new Set(words.map((w) => stem(w.replaceAll('\\', '/'))))
    if (files().some((f) => beside.has(stem(f)) && !own.has(stem(f)))) return false
    const targets = new Map()
    for (const word of words) {
      if (OUTSIDE.test(word) || /^[a-z]{2,}:/i.test(word)) return false
      const name = path.relative(root, path.resolve(root, word)).replaceAll('\\', '/')
      const known = locate(name)
      if (known === undefined) return false
      targets.set((known ?? name).toLowerCase(), {
        name: known ?? name,
        known: known !== null,
      })
    }
    let list = [...targets.values()]
    // A new file named once with its folder and once without is one file.
    list = list.filter(
      (x) => x.known || x.name.includes('/') || !list.some((y) => y !== x && !y.known && same(base(y.name), x.name)),
    )
    if (!CREATES.test(said) && list.every((x) => !x.known && !x.name.includes('/'))) return false
    const check = list.filter((x) => x.known).map((x) => x.name)
    if (list.length === 2) {
      const [test, source] = testedName(list[0].name) ? list : [list[1], list[0]]
      if (testedName(source.name) || !same(testedName(test.name) ?? '', base(source.name))) return false
      const apart = !same(folder(test.name), folder(source.name))
      // The same name in another folder may be another module's test.
      if (apart && test.name.includes('/') && !/(?:^|\/)(?:tests?|specs?|__tests__)\//i.test(folder(test.name)))
        return false
    } else if (list.length !== 1) return false
    else {
      const tested = testedName(list[0].name)
      if (tested) {
        const beside = folder(list[0].name) + tested
        const self = list[0].name.toLowerCase()
        const others = () => files().filter((f) => f.toLowerCase() !== self && !testedName(f))
        // The source may carry another ending: button.test.ts tests button.tsx.
        const hits = !same(beside, self) && exists(beside) ? [beside] : others().filter((f) => same(base(f), tested))
        const found = hits.length
          ? hits
          : others().filter((f) => stem(f) === stem(tested) && FAMILY.test(f) && FAMILY.test(tested))
        if (found.length > 1) return false
        check.push(...found)
      }
    }
    return check.every((name) => {
      const file = under(root, name),
        stat = fs.statSync(file)
      return stat.isFile() && stat.size <= SMALL_TARGET && fs.readFileSync(file).length <= SMALL_TARGET
    })
  } catch {
    return false
  }
}

// Rules 1, 2, 3, 5 and 8. Decided once, when the job is made. `cap` is the
// project's own call ceiling. The request itself is read by smallRequest.
export function smallWork(job, cap) {
  const { smart, rules } = job
  if (job.mode !== 'live' || !smart || job.direct || rules.smallWriter === false) return false
  if (!rules.autoHandoff || rules.benchmarks === false || rules.reviewPlan) return false
  if (!['solo', 'pair'].includes(smart.kind) || smart.work || smart.risk === true) return false
  if (job.attachments?.length || smart.requestedParts || smart.requestedVoters) return false
  if (smart.reasons.some((x) => DECIDED.includes(x))) return false
  return cap >= MIN_CALLS && distinctModels(job.team) > 1
}

// Rule 3: the ready subscription seats that may write it now.
export function smallSeats(ctx, job, exclude = []) {
  return rank(ctx, job, { stage: 'final', usePhotos: true, exclude })
    .filter((x) => x.q.ready && !isPaid(x.agent.pool) && writesSmall(x.agent))
    .filter((x) => !job.unavailable[x.agent.id] && !job.poolsOff[x.agent.pool])
    .map((x) => x.agent.id)
}

// Rules 4, 5 and 10, right before the delivery: does a GLM seat take it now? Only
// then does the job gain its audit. A seat that failed once is not asked again.
export function planSmallWriter(ctx, job) {
  const { smallWriter, rules, smart, lead } = job
  // Rule 2: the leader reads the request first. Only its "normal" leaves this rule in force.
  if (smart?.risk === true || (lead?.status === 'done' && lead.load !== 'normal')) return false
  if (!smallWriter || job.final || job.handoffs.final || !rules.autoHandoff || !smallSeats(ctx, job).length)
    return false
  const solo = smart.kind === 'solo'
  const calls = solo ? Math.max(rules.maxCalls, Math.min(smallWriter.cap, rules.maxCalls + 1)) : rules.maxCalls
  if (calls - job.used < 2) return false
  if (solo) addAudit(job, smallWriter.cap)
  return true
}

// Rule 6: chosen by this rule, and still the author of the delivery.
export const wroteSmall = (job) => !!job.smallWriter?.agent && job.final?.agent === job.smallWriter.agent
