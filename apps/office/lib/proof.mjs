// docs/karar-PAO-40A.md: a delivered test file can show its own worth. It runs in
// the closed sandbox against the source it is about, then against copies of that
// source with one deliberate fault each. Whatever cannot be tried is "no proof",
// and the paid audit goes on as before.
import fs from 'node:fs'
import path from 'node:path'
import { parse } from '@babel/parser'
import { auditFiles } from './quality.mjs'
import { standalone, outside, moduleFolder } from './probe.mjs'
import { runProcess, publicEnv } from './runner.mjs'
import { under } from './workspace.mjs'
import { orderLines, conditionLines, foldWord } from './scope.mjs'

const TEST_LIMIT = 200000
const MAX_FAULTS = 80
const MIN_FAULTS = 4
const TEST_FILE = /(?:^|[/._-])(?:test|spec)s?\.m?js$/i
const RUNNER = { 'node:test': 'test', 'node:assert/strict': 'strict', 'assert/strict': 'strict', 'node:assert': 'assert', assert: 'assert' }
// The sandbox runner answers only these; any other import has no answer there.
const RUNNER_NAMES = new Set(['default', 'test', 'it', 'describe', 'suite'])
// Words a test may use although a source module may not.
const TEST_WORDS = new Set(['import', 'async', 'await'])
// A test that reaches for these could change how it is judged.
const DEEP = new Set(['prototype', '__proto__', 'defineProperty', 'defineProperties', 'setPrototypeOf', 'Reflect', 'Proxy', 'constructor', 'stack', 'this', 'then', 'catch', 'finally'])

const PART = String.raw`[\p{L}\p{N}_@./\\-]`
const EXT = String.raw`\.[cm]?[jt]sx?\b`
// "a.test.mjs", "test.mjs" and "test-a.mjs" are all names of a test file.
const ANY_TEST = new RegExp('(?<!' + PART + ')(?:' + PART + '*[._/\\\\-])?(?:test|spec)s?(?:[._-]' + '[\\p{L}\\p{N}_.-]*)?' + EXT, 'giu')
const ANY_FILE = new RegExp(PART + '+' + EXT, 'giu')
const filesIn = (text) => (text.match(ANY_FILE) || []).filter((x) => !/^node\.js$/i.test(x))
const norm = (name) => path.posix.normalize(name.replace(/\\/g, '/')).toLowerCase()
const last = (name) => norm(name).split('/').pop()
// A bare name in the request means the file wherever it is; a path means that path.
const isAsked = (asked, name) => (/[\\/]/.test(asked) ? norm(asked) === norm(name) : last(asked) === last(name))

const read = (text) => {
  try {
    return parse(text, { sourceType: 'module', tokens: true })
  } catch {
    return null
  }
}
function walk(node, visit, parents = []) {
  if (!node || typeof node.type !== 'string') return
  if (visit(node, parents) === false) return
  const next = [...parents, node]
  for (const key of Object.keys(node)) {
    if (key === 'loc' || key === 'tokens' || key === 'comments' || key === 'errors' || /Comments$/.test(key)) continue
    const value = node[key]
    if (Array.isArray(value)) value.forEach((x) => x && walk(x, visit, next))
    else if (value && typeof value === 'object') walk(value, visit, next)
  }
}

// A forgotten await fails a file in Node after the test has ended; here it would
// go unseen. So async code is only taken where the runner or an await waits for it.
function waited(tree, runners) {
  let fine = true
  const helpers = new Set()
  const refs = []
  const awaits = (call) => call?.type === 'CallExpression' && (runners.has(call.callee.name) || (call.callee.type === 'MemberExpression' && call.callee.property.name === 'test'))
  walk(tree.program, (n, parents) => {
    const parent = parents.at(-1)
    const inside = parents.some((p) => /Function|Method/.test(p.type))
    if ((n.type === 'AwaitExpression' || (n.type === 'ForOfStatement' && n.await)) && !inside) fine = false
    if (n.type === 'CallExpression' && n.callee.type === 'MemberExpression' && (n.callee.property.name ?? n.callee.property.value) === 'test') {
      if (n.arguments.some((a) => a.type !== 'Identifier' && /Function/.test(a.type)) && parent?.type !== 'AwaitExpression') fine = false
    }
    // Only the runner's own context may answer to .test().
    if (/^(?:Object|Class).*(?:Property|Method)$/.test(n.type) && (n.key?.name ?? n.key?.value) === 'test') fine = false
    if (n.type === 'AssignmentExpression' && (n.left.property?.name ?? n.left.property?.value) === 'test') fine = false
    if (n.async) {
      if (n.type === 'FunctionDeclaration') helpers.add(n.id?.name)
      else if (parent?.type === 'VariableDeclarator' && parents.at(-2)?.kind === 'const' && parent.id.name) helpers.add(parent.id.name)
      else if (!awaits(parent) || !parent.arguments.includes(n)) fine = false
    }
    // The runner's names stay the runner's: no alias, no shadow, no use of what it returns.
    if (n.type === 'Identifier' && runners.has(n.name) && !/^Import/.test(parent?.type) && !(parent?.type === 'MemberExpression' && parent.property === n && !parent.computed)) {
      const used = parents.at(-2)
      const plainUse = ['ExpressionStatement', 'AwaitExpression', 'ReturnStatement'].includes(used?.type) || (used?.type === 'ArrowFunctionExpression' && used.body === parent)
      if (parent?.type !== 'CallExpression' || parent.callee !== n || !plainUse) fine = false
    }
    if (n.type === 'Identifier') refs.push([n, parent, parents.at(-2), parents.at(-3)])
  })
  for (const [n, parent, above, outer] of refs) {
    if (!helpers.has(n.name) || parent?.id === n) continue
    // test('x', (t) => helper(t)) hands the promise to the runner, which waits.
    const handed = above?.type === 'ArrowFunctionExpression' && above.body === parent && awaits(outer) && outer.arguments.includes(above)
    if (parent?.type !== 'CallExpression' || parent.callee !== n || (above?.type !== 'AwaitExpression' && !handed)) fine = false
  }
  return fine
}
// The test file's own imports: the runner, the assertions and one source module.
export function readTest(file) {
  if (!file || file.deleted || file.restricted || file.incomplete || file.partialContext) return null
  if (!TEST_FILE.test(file.name) || typeof file.content !== 'string' || file.content.length > TEST_LIMIT || /stackTrace/i.test(file.content)) return null
  const tree = read(file.content)
  if (!tree) return null
  let source = null
  const names = []
  const runners = new Set()
  for (const n of tree.program.body) {
    if (n.type.startsWith('Export')) return null
    if (n.type !== 'ImportDeclaration') continue
    if (n.attributes?.length) return null
    const from = n.source.value
    if (Object.hasOwn(RUNNER, from)) {
      const picked = n.specifiers.map((s) => (s.type === 'ImportDefaultSpecifier' ? 'default' : (s.imported?.name ?? s.imported?.value ?? '*')))
      if (picked.includes('*') || (RUNNER[from] === 'test' && picked.some((x) => !RUNNER_NAMES.has(x)))) return null
      if (RUNNER[from] === 'test') for (const s of n.specifiers) runners.add(s.local.name)
      continue
    }
    if (!/^\.{1,2}\/.*\.m?js$/i.test(from) || (source && source !== from)) return null
    source = from
    for (const s of n.specifiers)
      names.push(s.type === 'ImportDefaultSpecifier' ? 'default' : s.type === 'ImportNamespaceSpecifier' ? '*' : (s.imported.name ?? s.imported.value))
  }
  if (!source || !names.length || !runners.size) return null
  let dynamic = false
  // A title is only text. Its test must not take the context, which carries the title.
  const titles = new Set()
  walk(tree.program, (n) => {
    const [title, body] = n.type === 'CallExpression' && n.arguments.length === 2 ? n.arguments : []
    if (title?.type === 'StringLiteral' && body.type === 'ArrowFunctionExpression' && !body.params.length && runners.has(n.callee.name)) titles.add(title.start)
    if (n.type === 'ImportExpression' || n.type === 'Import' || n.type === 'MetaProperty') dynamic = true
  })
  const bad = (t) => {
    if (titles.has(t.start)) return false
    const word = typeof t.value === 'string' ? t.value : (t.value?.cooked ?? t.type?.label)
    return DEEP.has(word) || String(word).startsWith('__proof') || (outside(t) && !TEST_WORDS.has(word))
  }
  return dynamic || tree.tokens.some(bad) || !waited(tree, runners) ? null : { source, names }
}

const plain = (s) => s.replace(/\r\n?/g, '\n').split('\n').map((x) => x.trimEnd()).join('\n').trim()
// Source code pasted into the request: one fenced block, or everything from the
// first line of code up to the end. Null when there is none, false when unsure.
const CODE = /^(?:export |(?:const|let|var) [\w$]+ ?=|(?:const|let|var) [{[]|(?:async )?function\b ?\*? ?[\w$]*\(|class [\w$]+[^.]*\{|import .*['"])/
export const pastedSource = (request) => {
  const found = pasted(request)
  return found && found.source
}
// The code, and the words of the request around it.
function pasted(request) {
  const text = String(request || '').replace(/\r\n?/g, '\n')
  const exportsIn = (s) => /^export /m.test(s)
  const fences = [...text.matchAll(/^[ \t]*(```|~~~)[^\n]*\n([\s\S]*?)^[ \t]*\1[ \t]*$/gm)].filter((m) => exportsIn(m[2]))
  if (fences.length > 1) return false
  if (fences.length) return read(fences[0][2]) ? { source: plain(fences[0][2]), words: text.replace(fences[0][0], () => '') } : false
  if (!exportsIn(text)) return null
  const all = text.split('\n')
  // A constant or a helper above the first export belongs to the module.
  const at = all.findIndex((x) => CODE.test(x))
  const lines = all.slice(at)
  const least = Math.max(1, lines.length - 20)
  for (let end = lines.length; end >= least; end--) {
    const part = lines.slice(0, end).join('\n')
    if (exportsIn(part) && read(part)) return { source: plain(part), words: [...all.slice(0, at), ...lines.slice(end)].join('\n') }
  }
  return false
}
// Everything an order for tests may say besides the names of what is tested. One
// other word ("clamp ile twice için") may be a second target, so it is doubt.
const ORDER = new Set(
  ('birim unit test tests testi testler testleri testlerini yaz yazin yazar yazabilir misin musun olusturur olusturabilir ekle ekler olustur hazirla lutfen icin bir bu su asagidaki verilen icindeki ' +
    'fonksiyon fonksiyona fonksiyonlara fonksiyonu fonksiyonun fonksiyonuna fonksiyonunu fonksiyonunun fonksiyonlar fonksiyonlari fonksiyonlarin fonksiyonlarina kod koda kodu kodun modul module modulu modulun modulune dosya dosyasi dosyasina dosyasinin dosyasindaki ' +
    've ile yeni write add create please now for the this these a an of ' +
    // Everyday conditions: none of them names another piece of code.
    'lazim gerek gerekiyor de da olsun tek sadece yalniz yalnizca adi kullan ' +
    'o dosyayi dosyasindan icinden geliyor duruyor export edilmis sayilir veya only use in to following given below function functions code file and new with using from covering ' +
    'can could you i want to some suite bana yazalim')
    .split(' '),
)
// Conditions that every accepted delivery meets: one new test file for node:test that
// imports only the source. Any other condition (a number, a length, a language, inputs
// to cover) is a wish nobody checked here, so the auditor reads the file.
const ANY = '[\\w@./-]*\\w\\.[a-z]{1,5}'
const NAMED = "(?!\\S*(?:test|spec))" + ANY
const KEEP_TR = '(?:degistirme|duzenleme|dokunma)(?:yin(?:iz)?)?'
const MAKE_TR = '(?:olusturma|degistirme|duzenleme|dokunma)(?:yin(?:iz)?)?'
const MET = [
  "(?:(?:yalniz|yalnizca|sadece) )?(?:node'[nu]?[iu]n )?(?:yerlesik )?(?:test (?:arac|cerceve|kutuphane)\\w* )?\\(?node:[\\w/]+(?:(?:,| ve| ile| \\+)? node:[\\w/]+)*\\)? (?:(?:arac|cerceve|kutuphane)\\w* )?kullan(?:in)?",
  "(?:only )?use (?:only )?(?:the )?(?:node's |node )?(?:built-in )?(?:test runner )?\\(?node:[\\w/]+(?:(?:,| and|, and| with| \\+)? node:[\\w/]+)*\\)?(?: only)?",
  '(?:(?:yalniz|yalnizca|sadece|tek|test) )*dosya(?:si| adi)?:? ' + ANY + '(?: olsun)?',
  '(?:(?:only|single|one|test|output) )*file(?: name)?:? ' + ANY,
  '(?:put|keep) (?:it|them|the tests|all tests) in (?:a single file|one file|' + ANY + ')',
  '(?:fonksiyon|modul|kod) ' + ANY + "(?:'\\w{1,4}| dosyasin(?:dan|da)| icin(?:den|de))? (?:export(?: edil(?:mis|iyor|ir))?(?: sayilir| sayilsin| kabul et)?|geliyor|gelir|duruyor|var)",
  '(?:assume )?(?:that )?(?:(?:the )?(?:function|module|code)|it) is (?:already )?(?:exported from|defined in|in) ' + ANY,
  // Nothing that exists is changed; only a file named by its name is also not made.
  '(?:lutfen )?(?:(?:baska|diger|hicbir|mevcut|kaynak) )*(?:dosya|kod|fonksiyon|modul)\\w* (?:' + KEEP_TR + ' (?:veya|ya da) )?' + KEEP_TR,
  '(?:lutfen )?(?:(?:mevcut|kaynak) )*' + NAMED + "(?: dosyasin[ia]|'\\w{1,3}) (?:" + MAKE_TR + ' (?:veya|ya da) )?' + MAKE_TR,
  "(?:please )?(?:do not|don't|never) (?:change|modify|edit|touch)(?: or (?:change|modify|edit|touch))? (?:(?:any|the|other|existing|source) )*(?:files?|code|function|module|implementation)(?: itself)?",
  "(?:please )?(?:do not|don't|never) (?:create|change|modify|edit|touch)(?: or (?:create|change|modify|edit|touch))? (?:(?:the|existing|source) )*" + NAMED + '(?: itself)?',
  "(?:please )?(?:do not|don't|never) (?:add|use) (?:(?:any|new|other|external|extra) )*(?:dependency|dependencies|packages|libraries)",
  'no (?:(?:new|external|extra|other) )*(?:dependencies|packages|libraries)',
  '(?:(?:dis|yeni|ek|hicbir) )*(?:bagimlilik|paket|kutuphane) (?:yok|olmasin|ekleme|kullanma)',
].map((x) => new RegExp('^(?:' + x + ')$'))
// "tek bir test", "a unit test": how many tests are wanted is not checked here.
const ONE_TEST = /\b(?:tek|bir|a|an|one|single) (?:(?:tek|bir|yeni|birim|unit|new|single) )*test(?:i)?\b(?! (?:dosya|file|suite))/
// One file per function, a file that is already there, or a folder: not one new file.
const ASKS_FILE = /\btest(?:i|leri|s)? (?:dosya|files?\b|suites?\b)/
const OTHER_FILE = /\b(?:her|each|every|all|tum|butun|bu|su|o|verilen|mevcut|this|these|given|existing|the|to|test dosya(?:si)?na|dosyalar\w*|files|suites)\b/
const IN_TESTS = /\bin (?:the )?tests?(?![\w.])/
// "yeni bir fonksiyon ve testleri": code is wanted too, not only tests.
const CODE_WORD = '(?:fonksiyon|modul|kod|dosya|functions?\\b|modules?\\b|code\\b|files?\\b)'
const WANTS_CODE = new RegExp('\\b(?:yeni|new) (?:bir |a )?' + CODE_WORD + '|\\b' + CODE_WORD + '\\w* (?:ve|ile|and|with) (?:[^ ]+ )?(?:unit )?test|\\btest(?:s|i|leri|lerini)? (?:ve|ile|and|with) (?:[^ ]+ )?' + CODE_WORD)
// "the functions using clamp.mjs" are its callers, not what is in it.
const CALLERS = /\busing (?!(?:the )?(?:node:|node\b))/
const OTHER_RUNNER = /\b(?:vitest|jest|mocha|chai|jasmine|ava|pytest|unittest|junit|playwright|cypress)\b/i
const JOIN = new Set('ile ve veya and or with'.split(' '))
const NOUN = /^(?:fonksiyon|dosya|modul|kod)|^(?:functions?|files?|module|code|the)$/
const WHOLE = new Set('butun tum tumu hepsi her all every each functions fonksiyonlar fonksiyonlara fonksiyonlari fonksiyonlarin fonksiyonlarina modul module modulu modulun modulune'.split(' '))
// "clamp dosyası" is a file called clamp, not the function clamp in this one.
const FILE_AFTER = /^(?:dosya(?:si\p{L}*)?|modul(?:u\p{L}*)?|files?|module)$/u
const FILE_BEFORE = /^(?:dosya|modul|file|module)$/
// Does the request clearly ask for tests of this one source file? Null when that is
// not certain; else whether it wants the whole module, and which bare names
// must not belong to another file.
function target(request, test, source, onDisk) {
  const tree = read(source.content)
  const paste = pasted(request)
  const words = paste ? paste.words : String(request)
  const lines = orderLines(words)
  if (!tree || !lines.length) return null
  const tests = new Set(words.match(ANY_TEST) || [])
  const bare = norm(source.name).replace(/\.m?js$/, '')
  const stem = last(bare)
  const own = new Set()
  for (const n of tree.program.body)
    if (n.type.startsWith('Export')) {
      for (const x of declared(n)) own.add(foldWord(x))
      for (const s of n.specifiers || []) own.add(foldWord(String(s.exported.name ?? s.exported.value)))
      if (n.declaration?.type === 'Identifier') own.add(foldWord(n.declaration.name))
    }
  // Another test tool was asked for: this trial only knows node:test.
  if (OTHER_RUNNER.test(words)) return null
  // "color.py", "Color.vue": a file this trial does not know.
  if (/[\p{L}\p{N}_-]\.\p{L}/u.test(words.replace(ANY_TEST, ' ').replace(ANY_FILE, ' '))) return null
  // A wish the trial cannot check needs a reader.
  if (!conditionLines(words).every((x) => MET.some((re) => re.test(x))) || lines.some((x) => ONE_TEST.test(x))) return null
  if (lines.some((x) => WANTS_CODE.test(x) || CALLERS.test(x) || IN_TESTS.test(x) || (ASKS_FILE.test(x) && !x.match(ANY_TEST) && OTHER_FILE.test(x)))) return null
  // A tool asked for by name is one the test file really imports.
  if ((words.match(/\bnode:[\w/]+/g) || []).some((x) => !new RegExp("['\"]" + x + "['\"]").test(test.content))) return null
  // Code that was not taken as the source is a second thing to test.
  if (words.split('\n').some((x) => /^\s*(```|~~~)/.test(x) || CODE.test(x.trim()))) return null
  let named = false
  let inside = false
  let whole = false
  let pathed = false
  // "clamp.mjs" says which file; "clamp" may also be a folder or clamp.py.
  let exact = false
  const bareNames = new Set()
  for (const line of lines) {
    let rest = line.replace(ANY_TEST, 'test')
    for (const x of filesIn(rest)) {
      if (!isAsked(x, foldWord(source.name))) return null
      named = exact = true
      if (/[\\/]/.test(x)) pathed = true
    }
    rest = rest.replace(ANY_FILE, (x) => (/^node\.js$/i.test(x) ? x : '$file')).replace(/\bnode:(?:test|assert(?:\/strict)?)\b/g, 'test').replace(/\busing (?:the )?node(?:\.js)?\b/g, ' ')
    const found = rest
      .replace(/(?<=[\p{L}\p{N}_$])'\p{L}+/gu, ' ')
      .replace(/[,&+]/g, ' ve ')
      .split(/[^\p{L}\p{N}_$./\\@-]+/u)
      .map((x) => x.replace(/^[.-]+|[.-]+$/g, ''))
      .filter(Boolean)
    const names = found.map((word) => {
      if (word === '$file') return 'file'
      if (/[\\/]/.test(word) && norm(word) === foldWord(bare)) return (named = true) && 'file'
      // "add" may be the order itself: then it names nothing and narrows nothing.
      if (ORDER.has(word) || WHOLE.has(word) || JOIN.has(word)) return false
      if (foldWord(stem) === word) return (named = true) && (own.has(word) ? 'own' : 'file')
      if (!own.has(word)) return false
      bareNames.add(word)
      return (inside = true) && 'own'
    })
    if (found.some((word, i) => !names[i] && !ORDER.has(word) && !WHOLE.has(word))) return null
    for (const [i, word] of found.entries()) {
      if (!FILE_AFTER.test(found[i + 1] ?? '') && !FILE_BEFORE.test(found[i - 1] ?? '')) continue
      if (bareNames.has(word)) return null
      if (names[i] && word === foldWord(stem)) names[i] = 'file'
    }
    // A line that names the file and no function in it asks for the file.
    if (found.some((word) => WHOLE.has(word)) || (names.includes('file') && !names.includes('own'))) whole = true
    // "clamp ile edge": what is joined to a name is a name, also when it looks like an everyday word.
    const beside = (i, step) => {
      for (i += step; i >= 0 && i < found.length; i += step) if (names[i] || !NOUN.test(found[i])) return names[i]
      return false
    }
    // A file joined to a function is two targets; two functions of this file are not.
    // "math.mjs için de clamp için de" joins them without a joining word.
    if (names.includes('file') && names.includes('own') && found.some((word) => word === 'de' || word === 'da')) return null
    if (found.some((word, i) => JOIN.has(word) && (beside(i, -1) !== beside(i, 1) || beside(i, 1) === 'file'))) return null
  }
  // Conditions name files too: "Fonksiyon a.mjs dosyasından export edilmiş sayılır".
  for (const x of filesIn(words)) {
    if (tests.has(x)) continue
    if (!isAsked(x, source.name)) return null
    named = exact = true
  }
  // Pasted code without a name is the file next to the test that is called after it.
  if (!onDisk && !named) named = bare === norm(test.name).replace(/[._-](?:test|spec)s?\.m?js$/, '')
  // A name without its file ("clamp için") may live in any file, in any language.
  if (!paste && !exact) return null
  if (!pathed) bareNames.add(foldWord(stem))
  return named || (onDisk && (inside || paste)) ? { whole: whole || !inside, bareNames, exact } : null
}
// Another code file with one of these names: which one was meant?
const SKIP = new Set(['node_modules', '.git', 'dist', 'build', 'out', 'release', 'coverage'])
const NOT_CODE = /\.(?:md|txt|json|map|snap|log|lock|ya?ml|csv|css|scss|less|png|jpe?g|gif|svg|webp|ico|pdf)$/i
const JS = /\.[cm]?[jt]sx?$/i
async function search(root, hit) {
  const todo = [root]
  for (let seen = 0; todo.length; ) {
    const dir = todo.pop()
    for (const e of await fs.promises.readdir(dir, { withFileTypes: true })) {
      if (++seen > 20000) return true
      const full = path.join(dir, e.name)
      if (e.isDirectory()) {
        if (SKIP.has(e.name)) continue
        todo.push(full)
      }
      if (hit(e, full)) return true
    }
  }
  return false
}
function elsewhere(root, name, { bareNames, exact }) {
  const self = norm(name)
  return search(root, (e, full) => {
    if (e.isDirectory()) return !exact && bareNames.has(foldWord(e.name))
    if (norm(path.relative(root, full)) === self) return false
    return (exact ? JS.test(e.name) : !NOT_CODE.test(e.name)) && bareNames.has(foldWord(e.name.replace(/\.[^.]+$/, '')))
  })
}
async function sourceOf(j, test, wanted, root) {
  const name = path.posix.join(path.posix.dirname(test.name.replace(/\\/g, '/')), wanted.source)
  if (name.startsWith('../') || path.posix.isAbsolute(name)) return null
  let disk = null
  if (root)
    try {
      disk = fs.readFileSync(under(root, name), 'utf8')
    } catch (e) {
      if (e.code !== 'ENOENT') return null
    }
  const pasted = pastedSource(j.request)
  if (pasted === false) return null
  // The owner showed one version and the disk holds another: which one counts?
  if (disk !== null && pasted && !plain(disk).includes(pasted)) return null
  const content = disk ?? pasted
  // Error positions are closed in the sandbox: such code would seem to fail.
  if (!content || /\bstack\b|stackTrace/i.test(content)) return null
  const file = { name, content }
  const asked = target(j.request, test, file, disk !== null)
  if (!asked || !standalone(file, { root, files: j.files })) return null
  if (disk === null) asked.bareNames.add(foldWord(last(name).replace(/\.m?js$/, '')))
  if (root && (await elsewhere(root, name, asked).catch(() => true))) return null
  return { ...file, whole: asked.whole }
}

const SWAP = {
  '<': ['<=', '>'], '<=': ['<', '>'], '>': ['>=', '<'], '>=': ['>', '<'], '===': ['!=='], '!==': ['==='], '==': ['!='], '!=': ['=='],
  '&&': ['||'], '||': ['&&'], '??': ['&&'], '+': ['-'], '-': ['+'], '*': ['/'], '/': ['*'], '%': ['*'],
}
const ASSIGN = { '+=': '-=', '-=': '+=', '*=': '/=', '/=': '*=' }
const ERRORS = { TypeError: 'RangeError', RangeError: 'TypeError', SyntaxError: 'TypeError', Error: null }
const TWIN = { min: 'max', max: 'min', floor: 'ceil', ceil: 'floor', every: 'some', some: 'every', trimStart: 'trimEnd', trimEnd: 'trimStart' }

const declared = (n) => {
  const d = n.type.startsWith('Export') ? n.declaration : n
  if (!d) return []
  if (d.type === 'VariableDeclaration') return d.declarations.map((x) => x.id.name).filter(Boolean)
  return d.id?.name ? [d.id.name] : []
}
// Top-level statements the imported names lean on, or null for the whole module.
function reach(tree, names, request) {
  // A file name does not name the function in it.
  const said = new Set((String(request).replace(ANY_FILE, ' ').match(/[\p{L}\p{N}_$]+/gu) || []).map(foldWord))
  const exported = new Map()
  for (const n of tree.program.body) {
    if (n.type === 'ExportDefaultDeclaration') exported.set('default', declared(n)[0] || n.declaration.name || 'default')
    if (n.type !== 'ExportNamedDeclaration') continue
    if (n.declaration?.declarations?.some((x) => x.id.type !== 'Identifier')) return false
    for (const name of declared(n)) exported.set(name, name)
    for (const s of n.specifiers) exported.set(s.exported.name ?? s.exported.value, s.local.name)
  }
  // The request names something this file never imports: that part is not tested.
  for (const [name, local] of exported)
    if (said.has(foldWord(name === 'default' ? local : name)) && !names.includes(name) && !names.includes('*')) return false
  const home = (name) => {
    const local = exported.get(name)
    const top = tree.program.body.find((n) => declared(n).includes(local)) || (name === 'default' && tree.program.body.find((n) => n.type === 'ExportDefaultDeclaration'))
    return (top?.declaration || top)?.declarations?.find((x) => x.id.name === local) || top
  }
  if (names.some((x) => x === '*' || x === 'default' || !said.has(foldWord(x)))) return { homes: [...exported.keys()].map(home) }
  const wanted = new Set(names.map((x) => exported.get(x)))
  const picked = new Set()
  for (let grew = true; grew; ) {
    grew = false
    for (const n of tree.program.body) {
      if (picked.has(n) || (declared(n).length && !declared(n).some((x) => wanted.has(x)))) continue
      picked.add(n)
      grew = true
      walk(n, (x) => {
        if (x.type === 'Identifier') wanted.add(x.name)
      })
    }
  }
  return { picked, homes: names.map(home) }
}
// One small fault at a time, always the same ones for the same text.
export function faults(content, names = ['*'], request = '') {
  const tree = read(content)
  if (!tree) return null
  const reached = reach(tree, names, request)
  if (!reached) return null
  const only = reached.picked
  const out = []
  const put = (n, text, kind) => out.push({ start: n.start, end: n.end, text, kind, line: n.loc.start.line })
  const text = (n) => content.slice(n.start, n.end)
  for (const top of tree.program.body) {
    if (only && !only.has(top)) continue
    walk(top, (n, parents) => {
      const parent = parents.at(-1)
      switch (n.type) {
        case 'BinaryExpression':
        case 'LogicalExpression': {
          for (const op of SWAP[n.operator] || []) put(n, '((' + text(n.left) + ') ' + op + ' (' + text(n.right) + '))', 'operator')
          break
        }
        case 'AssignmentExpression':
          if (ASSIGN[n.operator]) put(n, '(' + text(n.left) + ' ' + ASSIGN[n.operator] + ' ' + text(n.right) + ')', 'operator')
          break
        case 'IfStatement':
          put(n.test, '!(' + text(n.test) + ')', 'condition')
          break
        case 'ConditionalExpression':
          put(n.test, '(!(' + text(n.test) + '))', 'condition')
          break
        case 'ThrowStatement':
          put(n, ';', 'throw')
          break
        case 'ReturnStatement':
          if (n.argument) put(n, 'return;', 'return')
          break
        case 'NewExpression':
          if (parent?.type === 'ThrowStatement' && ERRORS[n.callee.name]) put(n.callee, ERRORS[n.callee.name], 'error')
          return
        case 'ArrowFunctionExpression':
          if (n.body.type !== 'BlockStatement') put(n.body, 'undefined', 'return')
          break
        case 'BooleanLiteral':
          put(n, String(!n.value), 'value')
          break
        case 'NumericLiteral':
          if (!['ObjectProperty', 'MemberExpression'].includes(parent?.type)) put(n, String(n.value + 1), 'value')
          break
        case 'MemberExpression':
          if (!n.computed && TWIN[n.property.name]) put(n.property, TWIN[n.property.name], 'call')
          break
      }
    })
  }
  // An export without a single fault of its own would go untested unseen.
  if (reached.homes.some((h) => !h || !out.some((f) => f.start >= h.start && f.end <= h.end))) return null
  return out.map((f) => ({ ...f, source: content.slice(0, f.start) + f.text + content.slice(f.end) })).filter((f) => read(f.source))
}

const ASSERT = String.raw`
const S = globalThis.__proofState
const is = Object.is, keys = Reflect.ownKeys, proto = Object.getPrototypeOf, arr = Array.isArray, enumerable = Object.prototype.propertyIsEnumerable
const tag = Object.prototype.toString
const odd = (why) => { S.odd = true; throw new Error('unsupported ' + why) }
class AssertionError extends Error { constructor(m) { super(typeof m === 'string' ? m : ''); this.name = 'AssertionError'; this.code = 'ERR_ASSERTION'; if (typeof m !== 'string') Object.defineProperty(this, 'message', { get: () => odd('message') }) } }
const no = (m) => { S.raised++; if (m instanceof Error) throw m; throw new AssertionError(m) }
const own = (v) => keys(v).filter((k) => enumerable.call(v, k))
const same = (a, b, d = 0) => {
  if (is(a, b)) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (d > 40) odd('depth')
  if (proto(a) !== proto(b)) { if (a.constructor === b.constructor) odd('prototype'); return false }
  const t = tag.call(a)
  if (t !== tag.call(b) || arr(a) !== arr(b)) return false
  if (t === '[object Error]' && (a.name !== b.name || a.message !== b.message)) return false
  if (t === '[object Error]') for (const k of ['cause', 'errors']) if (Object.hasOwn(a, k) !== Object.hasOwn(b, k) || !same(a[k], b[k], d + 1)) return false
  if (t === '[object RegExp]' && (String(a) !== String(b) || a.lastIndex !== b.lastIndex)) return false
  if (t === '[object Set]' || t === '[object Map]') {
    if (a.size !== b.size) return false
    for (const x of a.keys()) if (typeof x === 'object' && x !== null) odd('object key')
    for (const x of a.keys()) if (!b.has(x) || (t === '[object Map]' && !same(a.get(x), b.get(x), d + 1))) return false
  } else if (!['[object Object]', '[object Array]', '[object Error]', '[object RegExp]'].includes(t)) odd(t)
  if (arr(a) && a.length !== b.length) return false
  const ka = own(a), kb = own(b)
  return ka.length === kb.length && ka.every((k) => enumerable.call(b, k) && same(a[k], b[k], d + 1))
}
const count = () => { S.asserts++ }
export const ok = (...a) => { count(); if (!a.length || !a[0]) no(a[1]) }
export const strictEqual = (...a) => { count(); if (a.length < 2) odd('arguments'); if (!is(a[0], a[1])) no(a[2]) }
export const notStrictEqual = (...a) => { count(); if (a.length < 2) odd('arguments'); if (is(a[0], a[1])) no(a[2]) }
export const deepStrictEqual = (...a) => { count(); if (a.length < 2) odd('arguments'); if (!same(a[0], a[1])) no(a[2]) }
export const notDeepStrictEqual = (...a) => { count(); if (a.length < 2) odd('arguments'); if (same(a[0], a[1])) no(a[2]) }
export const match = (s, re, m) => { count(); if (!(re instanceof RegExp)) odd('pattern'); if (typeof s !== 'string' || !re.test(s)) no(m) }
export const doesNotMatch = (s, re, m) => { count(); if (!(re instanceof RegExp)) odd('pattern'); if (typeof s !== 'string' || re.test(s)) no(m) }
export const fail = (m) => { count(); no(m) }
export const throws = (fn, want, m) => {
  count()
  if (typeof fn !== 'function') odd('call')
  let error, threw = false
  try { fn() } catch (e) { error = e; threw = true }
  if (typeof want === 'string') { if (m !== undefined) odd('arguments'); m = want; want = undefined }
  if (!threw) no(m)
  // Node refuses a message that equals the error's own.
  if (typeof m === 'string' && want === undefined && (error === m || error?.message === m)) odd('message')
  if (want === undefined) return
  if (want instanceof RegExp) { if (!want.test(String(error))) no(m); return }
  if (typeof want === 'function') {
    if (want.prototype !== undefined && error instanceof want) return
    if (Error.isPrototypeOf(want) || want === Error) no(m)
    if (want.call({}, error) !== true) no(m)
    return
  }
  if (typeof want !== 'object' || want === null) odd('expectation')
  const names = Object.keys(want)
  if (want instanceof Error) names.push('name', 'message')
  if (!names.length) odd('expectation')
  if (typeof error !== 'object' || error === null) no(m)
  for (const k of names) {
    if (!(k in error)) no(m)
    if (want[k] instanceof RegExp && typeof error[k] === 'string') { if (!want[k].test(error[k])) no(m) }
    else if (!same(error[k], want[k])) no(m)
  }
}
export const doesNotThrow = (fn, ...rest) => {
  count()
  if (typeof fn !== 'function') odd('call')
  try { fn() } catch { no(rest.at(-1)) }
}
const all = { ok, strictEqual, notStrictEqual, deepStrictEqual, notDeepStrictEqual, match, doesNotMatch, fail, throws, doesNotThrow, AssertionError }
`
const STRICT = ASSERT + String.raw`
// A method without an answer here is no failed test.
const closed = (o) => new Proxy(o, { get: (x, k) => (Object.hasOwn(x, k) ? x[k] : odd('assert')) })
const inner = Object.assign((...a) => ok(...a), all, { equal: strictEqual, notEqual: notStrictEqual, deepEqual: deepStrictEqual, notDeepEqual: notDeepStrictEqual })
const strict = closed(inner)
inner.strict = strict
export { strict, strict as default, strictEqual as equal, notStrictEqual as notEqual, deepStrictEqual as deepEqual, notDeepStrictEqual as notDeepEqual }
`
// The loose comparisons of plain node:assert have no answer here.
const LOOSE = STRICT.replace(/export \{ strict,[^\n]*\n/, "export { strict }\nconst loose = (k) => [k, () => odd('loose ' + k)]\nexport default closed(Object.assign((...a) => ok(...a), all, { strict }, Object.fromEntries(['equal', 'notEqual', 'deepEqual', 'notDeepEqual'].map(loose))))\n")
const TEST = String.raw`
const S = globalThis.__proofState
const odd = (why) => { S.odd = true; throw new Error('unsupported ' + why) }
const parts = (a) => {
  let [name, options, fn] = a
  if (typeof name !== 'string') odd('name')
  if (typeof options === 'function' && a.length === 2) return { name, fn: options }
  if (a.length !== 3 || typeof fn !== 'function' || typeof options !== 'object' || options === null || Object.keys(options).length) odd('options')
  return { name, fn }
}
const queue = []
export const test = (...a) => { if (S.running) odd('late test'); queue.push(parts(a)) }
export const it = test
// Whatever else a test asks of its context has no answer here.
const closed = (o) => new Proxy(o, { get: (x, k) => (Object.hasOwn(x, k) ? x[k] : odd('context')) })
export const describe = (...a) => {
  if (S.running) odd('late suite')
  if (parts(a).fn(closed({})) !== undefined) odd('async suite')
}
export const suite = describe
export default test
const one = async (item) => {
  if (item.fn.length > 1) odd('callback')
  S.tests++
  let open = 0, over = false, broken = false
  const t = closed({ name: item.name, diagnostic: () => {}, test: async (...a) => {
    if (over || open) odd('subtest order')
    open++
    try { if (!(await one(parts(a)))) broken = true } finally { open-- }
  } })
  try { await item.fn(t) } catch { broken = true }
  over = true
  if (open) odd('unfinished subtest')
  if (broken) { S.failed++; if (S.failing.length < 8) S.failing[S.failing.length] = item.name }
  return !broken
}
export const __proofRun = async () => {
  S.running = true
  for (const item of queue) await one(item)
  S.done = true
}
`
// The child reads its program from stdin and no file at all, like the probe's.
const CHILD = String.raw`
import vm from 'node:vm'
const opts = { timeout: 1000 }
async function one(source) {
  const context = vm.createContext(vm.constants.DONT_CONTEXTIFY, { codeGeneration: { strings: false, wasm: false }, microtaskMode: 'afterEvaluate' })
  const run = (code) => new vm.Script(code).runInContext(context, opts)
  // Comparing a function's text, or where in it an error arose, is not testing it.
  const S = run('(() => { const S = { odd: false, running: false, done: false, tests: 0, failed: 0, failing: [], asserts: 0, raised: 0 }; globalThis.__proofState = S; const text = () => { S.odd = true; throw new Error("unsupported text") }; Object.defineProperty(Function.prototype, "toString", { get: () => text, set: () => { S.odd = true }, configurable: false }); Object.defineProperty(Error, "stackTraceLimit", { value: 0, writable: false, configurable: false }); return S })()')
  const make = (text) => new vm.SourceTextModule(text, { context })
  const parts = {}
  const link = (name) => {
    const key = Object.hasOwn(RUNNER, name) ? RUNNER[name] : name === WANTED ? 'source' : ''
    if (!key) throw new Error('import')
    return (parts[key] ??= make(key === 'source' ? source : SHIMS[key]))
  }
  const main = make(TEST_TEXT)
  await main.link(link)
  const state = () => ({ odd: +S.odd, done: +S.done, tests: S.tests, failed: S.failed, asserts: S.asserts, raised: S.raised, failing: Array.from({ length: S.failing.length }, (_, i) => String(S.failing[i])) })
  // The runner first; then its counters are out of the test file's reach.
  for (const key of ['test', 'strict', 'assert']) if (parts[key]) { parts[key].evaluate(opts).catch(() => {}); if (parts[key].status !== 'evaluated') throw new Error('runner') }
  run('delete globalThis.__proofState')
  // Loading the shims and the source is part of the test file's own evaluation.
  // A module that loads too long rejects; a plain call that runs too long throws.
  let late = false
  const slow = (e) => { late ||= e?.code === 'ERR_SCRIPT_EXECUTION_TIMEOUT' }
  try { main.evaluate(opts).catch(slow) } catch (e) { slow(e) }
  await new Promise((go) => setImmediate(go))
  if (late) return { hang: true, broken: true }
  if (main.status !== 'evaluated') return { broken: true, odd: state().odd }
  context.__proofGo = parts.test?.namespace.__proofRun
  try { run('void __proofGo()') } catch (e) { return { hang: e?.code === 'ERR_SCRIPT_EXECUTION_TIMEOUT', broken: true } }
  return state()
}
const out = []
for (const source of SOURCES) {
  let r
  // A busy computer can hold up one run for a second; a real endless loop stops twice.
  for (let turn = 0; turn < 2; turn++) {
    try { r = await one(source) } catch { r = { broken: true, link: true } }
    if (!r.hang && !r.link) break
  }
  out.push(r)
  // Nothing to compare with when the untouched source does not pass.
  if (out.length === 1 && !(r.done && !r.odd && !r.broken && !r.failed && !r.raised && r.tests && r.asserts)) break
}
process.stdout.write(JSON.stringify(out))
`

const passed = (r) => !!r && r.done === 1 && !r.odd && !r.broken && r.failed === 0 && r.raised === 0 && r.tests > 0 && r.asserts > 0
const caught = (r) => !!r && !r.odd && !r.link && (r.hang === true || !!r.broken || r.failed > 0)

// Editing a test that was already there may drop old checks: that needs a reader.
function isNew(j, test, root) {
  const same = (f) => f.name.toLowerCase() === test.name.toLowerCase()
  if (j.context?.some(same)) return false
  const first = j.files.find((f) => same(f) && f.applied)
  if (first) return first.saved === null
  try {
    return !root || !fs.existsSync(under(root, test.name))
  } catch {
    return false
  }
}
// Returns null when nothing could be tried, else what the trial showed.
export async function tryTests(j, signal, { root, run = runProcess, bin = process.execPath, timeout = 60000 } = {}) {
  const files = auditFiles(j)
  if (files.length !== 1 || j.files.some((f) => f.incomplete)) return null
  const test = files[0]
  // The request may name the file it wants.
  const asked = String(j.request).match(ANY_TEST) || []
  if (asked.some((x) => !isAsked(x, test.name)) || !isNew(j, test, root)) return null
  const wanted = readTest(test)
  if (!wanted || (/\.js$/i.test(test.name) && !moduleFolder(root, test.name, j.files))) return null
  const source = await sourceOf(j, test, wanted, root)
  const list = source && faults(source.content, wanted.names, source.whole ? '' : j.request)
  if (!list || list.length < MIN_FAULTS || list.length > MAX_FAULTS) return null
  const input =
    'const RUNNER = ' + JSON.stringify(RUNNER) + '\nconst WANTED = ' + JSON.stringify(wanted.source) +
    '\nconst SHIMS = ' + JSON.stringify({ test: TEST, strict: STRICT, assert: LOOSE }) +
    '\nconst TEST_TEXT = ' + JSON.stringify(test.content) +
    '\nconst SOURCES = ' + JSON.stringify([source.content, ...list.map((f) => f.source)]) + '\n' + CHILD
  const args = ['--permission', '--disallow-code-generation-from-strings', '--experimental-vm-modules', '--no-warnings', '--max-old-space-size=512', '--input-type=module', '-']
  try {
    const done = await run(bin, args, { signal, timeout, grace: 500, maxBytes: 200000, env: { ...publicEnv(), ELECTRON_RUN_AS_NODE: '1' }, input })
    const rows = JSON.parse(done.stdout)
    if (!Array.isArray(rows)) return null
    // Something the closed runner has no answer for says nothing about the tests.
    if (!rows[0] || rows[0].odd || rows[0].link) return null
    if (!passed(rows[0])) {
      // Which tests failed on the untouched source; empty when it was something else.
      const failing = rows[0].done === 1 && !rows[0].broken && rows[0].failed > 0 && Array.isArray(rows[0].failing) ? rows[0].failing.map((x) => String(x).slice(0, 120)) : []
      return { ran: false, tests: 0, caught: 0, total: 0, missed: [], failing }
    }
    if (rows.length !== list.length + 1) return null
    const missed = list.filter((_, i) => !caught(rows[i + 1]))
    return {
      ran: true,
      tests: rows[0].tests,
      caught: list.length - missed.length,
      total: list.length,
      missed: missed.map(({ kind, line, text }) => ({ kind, line, text: text.slice(0, 80) })),
    }
  } catch (e) {
    if (signal?.aborted) throw e
    return null
  }
}
