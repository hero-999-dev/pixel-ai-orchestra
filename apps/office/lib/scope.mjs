import { teamRequest } from './coordination.mjs'
import { teamScope } from './strategy.mjs'

// Use only fixed reason codes, including for an explicit coordination request.
// Never returns task text, file names or user data.
const MAX = 10000
const KINDS = ['solo', 'pair', 'squad', 'crew']
const fold = (s) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ı/g, 'i')

const RISK = [
  [
    'risk_data',
    /\b(?:veri kayb\w*|data loss|delet\w*|drop\s+table|truncate(?!(?:\.\w+)*\.(?:[mc]?[jt]sx?|py)\b|\s*\()|migrat\w*|migrasyon\w*|veri(?:taban)?\w* (?:\w+ ){0,3}(?:tasi|donustur)\w*|sil(?:me\w*|in(?:iz|sin)?|ecek\w*|elim|ip|er\w*|en|iyor\w*)?|geri alinamaz|irreversible|production|canli ortam\w*)\b/,
  ],
  [
    'risk_security',
    /\b(?:guvenlik\w*|security|oauth|auth|authenticat\w*|authoriz\w*|kimlik dogrulama\w*|sifre\w*|parola\w*|password\w*|(?:access|auth|api|refresh|erisim) token\w*|secret\w*|encrypt\w*|yetki\w*|permission\w*|vulnerab\w*|zafiyet\w*)\b/,
  ],
  [
    'risk_payment',
    /\b(?:odeme\w*|payment\w*|billing|fatura\w*|invoice\w*|kredi kart\w*|credit card\w*|checkout|refund\w*|iade\w*)\b/,
  ],
]
// PAO-64A: the same three risks in the other interface languages. These only add checks.
// Tested on the folded text with the Polish l and the German double s spelled out.
const RISK_MORE = [
  [
    'risk_data',
    /\b(?:\w*datenverlust\w*|(?:ge)?losch(?:e|en|t|ung|ungen)?|migrier\w*|unwiderruflich\w*|produktivsystem\w*|usun\w*|usuwa\w*|skasuj\w*|kasowa\w*|utrat\w* danych|migracj\w*|nieodwracaln\w*|produkcyjn\w*|supprim\w*|perte de donnees|efface[rz]?|perdita di dati|elimin(?:a|ar|are|e|en|i|o|ad\w*|at[oa]|acion|azione|acao)|cancella(?:re|zione)?|migrazion\w*|irreversibil\w*|in produzione|borr(?:a|ar|ad\w*|e|en)|perdida de datos|en produccion|migracion\w*|exclu(?:a|am|ir|sao)|apag(?:a|ar|ue|uem)|perda de dados|migracao|irreversive\w*|em producao)\b/,
  ],
  [
    'risk_security',
    /\b(?:\w*sicherheit\w*|\w*passwort\w*|\w*passworter\w*|kennwort\w*|\w*authentifizier\w*|autorisier\w*|\w*berechtigung\w*|\w*verschlussel\w*|\w*schwachstelle\w*|zugangsdaten|bezpieczen\w*|hasl(?:o|a|em|u|ami)|uwierzyteln\w*|autoryzac\w*|uprawnien\w*|szyfr\w*|podatnosc\w*|securite|mots? de passe|authentifi\w*|autorisation\w*|chiffre(?:r|ment)|faille\w*|sicurezza|autentica\w*|autorizza\w*|crittograf\w*|cifratura|permess[oi]|credenzial\w*|seguridad|contrasena\w*|autorizac\w*|cifrado|permisos?|credencia\w*|seguranca|senhas?|permiss(?:ao|oes)|criptograf\w*)\b/,
  ],
  [
    'risk_payment',
    /\b(?:\w*zahlung\w*|bezahl\w*|rechnung(?:en|s\w*)?|kreditkarte\w*|\w*erstattung\w*|platnos\w*|faktur\w*|kart\w* kredytow\w*|zwrot\w* (?:pieniedzy|srodkow)|paiement\w*|factur(?:e|es|er|ation|a|as|ar|acion)|cartes? (?:de credit|bancaires?)|rembours\w*|pagament\w*|fattur(?:a|e|azione)|cart[ae] di credito|rimbors\w*|pagos?|tarjetas? de credito|reembols\w*|cart(?:ao|oes) de credito)\b/,
  ],
]
// PAO-50A: `seen.delete(key)` on a Map or Set the text itself creates empties
// nothing the owner keeps. Any other delete stays a data risk.
// Read before folding: `Cache.delete` is not `cache.delete`.
const MADE = /(?<![\w$#.])([\w$#.]{1,80})\s*(?::\s*[\w$.]{1,80}(?:<[^=;:()]{1,80}>)?)?\s*=\s*new\s+(?:Weak)?(?:Map|Set)\b/g
const dropped = (raw) => {
  const made = new Set()
  for (const [, name] of raw.matchAll(MADE)) made.add(name).add('this.' + name)
  return made.size
    ? raw.replace(/(?<![\w$#.])([\w$#.]{1,80})\.delete\s*\(/g, (all, name) => (made.has(name) ? name + '(' : all))
    : raw
}
const risks = (raw) => {
  const t = fold(dropped(raw)).replace(/\s+/gu, ' ')
  const more = t.replace(/ł/g, 'l').replace(/ß/g, 'ss')
  return RISK.filter(([, re], i) => re.test(t) || RISK_MORE[i][1].test(more)).map(([code]) => code)
}
const risky = (raw) => risks(raw).length > 0
const DOMAINS = [
  /\b(?:frontend|front-end|istemci\w*|arayuz\w*|ui|css|html|react)\b/,
  /\b(?:backend|back-end|api|sunucu\w*|server\w*|endpoint\w*)\b/,
  /\b(?:veri ?taban\w*|database\w*|sql|schema\w*|sema\w*)\b/,
  /\b(?:mobil\w*|android|ios)\b/,
  /\b(?:deploy\w*|docker|kubernetes|altyapi\w*|infra\w*|devops|dagitim\w*)\b/,
  /\b(?:test\w*|qa)\b/,
  /\b(?:dokuman\w*|documentation|docs)\b/,
]
const FEATURE =
  /\b(?:yeni ozellik\w*|feature\w*|implement\w*|gelistir\w*|build\w*|olustur\w*|ekle\w*|add|create\w*|tasarla\w*|design\w*|entegr\w*|integrat\w*|refactor\w*)\b/
const SMALL = /\b(?:ufak|kucuk|small|minor|tiny|typo|yazim hatasi|basit|simple|quick|tek satir|one line)\b/
const INDEP =
  /\b(?:bagimsiz|independent|separate|ayri)\s+(?:\w+\s+){0,3}(?:bilesen|modul|component|module|servis|service)/
const BIG =
  /\b(?:buyuk (?:bir )?proje\w*|(?:large|big) project|platform\w*|sifirdan|from scratch|end[ -]to[ -]end|uctan uca|mvp)\b/

// An existing design, API or feature in a question isn't itself an implementation request.
const EXPLAIN =
  /\b(?:summari[sz]\w*|describe|explain|what is|how does|translate|ozetle\w*|cevir\w*|acikla\w*|anlat\w*|nedir)\b/
const CHANGE =
  /\b(?:replace|implement\w*|change|refactor\w*|build|create|add|gelistir\w*|olustur\w*|degistir\w*|yapilandir\w*|ekle\w*|tasarla\w*|yenile\w*)\b/
const REVIEW =
  /\b(?:bagimsiz (?:kontrol|incele|denet)\w*|ikinci goz|kalite kontrol\w*|independent (?:review|audit|check)|second opinion|peer review)\b/
const count = (v) => (Number.isFinite(v) && v > 0 ? Math.floor(v) : 0)

// docs/karar-PAO-30B.md rules 1 and 2: is the whole request one kind of light
// work? Recognised phrases are removed; a change verb left over means it is
// not. Every doubt ends in null, so a missed light task only costs what it did.
export const works = Object.freeze(['tests', 'docs', 'summary', 'translate', 'format'])
const LIGHT_MAX = 1500
// Turkish endings of a request. A bare -ma/-me is also the negative: left out.
const V =
  "(?:(?:[iu]l|n)?s[iu]n(?:l[ae]r)?|y?[iu]n(?:[iu]z)?|[aeiu]?r(?: m[iu]s[iu]n\\w*)?|y?[ae]l[iu]m|m[ae]k|m[ae](?:n\\w+|l[iu]\\w*)|y?[iu]p|[iu]?yor\\w*)?\\b"
// "Uygulama notlari ozetlesin" describes a feature: an order is never third person.
const ASK =
  "(?:y?[iu]n(?:[iu]z)?|(?:y?[ae]b[iu]l)?[aeiu]?r m[iu]s[iu]n\\w*|y?[ae]l[iu]m|m[ae]k|m[ae]n\\w+)?\\b"
const MAKE = '(?:yaz|ekle|olustur|hazirla|guncelle|duzenle)' + ASK
const LANGS =
  '(?:ingilizce|turkce|almanca|fransizca|ispanyolca|italyanca|rusca|arapca|japonca|cince|korece|lehce|portekizce)'
const DET =
  '(?:(?:the|a|an|some|more|new|missing|short|brief|quick|concise|simple|basic|small|this|these|all|my|our|any|project|unit|integration|regression|smoke|e2e|end-to-end|automated|additional|extra|few) )*'
// "a test page" or "a comment field" is a feature: the noun must end the phrase.
const END =
  '(?=$| ?[.,;:!?)]| (?:for|to|in|into|of|on|that|which|covering|and|with|using|from|about|under|please|before|after|as|at|so|but|if|when)\\b)'
const README = "readme(?:\\.md)?(?:'?\\w+)?"
const DOCUMENT = '(?:' + README + '|dokuman(?!lar(?:im)?da)\\w*|kullanim kilavuzu\\w*|kod yorum\\w*|yorum satir\\w*|degisiklik gunlugu\\w*|changelog\\w*|surum not\\w*)'
const LIGHT = {
  tests: [
    '\\b(?:test|testler\\w*|test (?:dosya|senaryo|durumlar)\\w*|(?:birim|entegrasyon|regresyon|unit) test\\w*) (?:da |de )?' +
      MAKE,
    '\\btest\\w* yaz' + ASK,
    '\\b(?:write|add|create|extend) ' + DET + 'tests?(?: cases?| files?| suite| coverage)?' + END,
  ],
  docs: [
    '\\b' + DOCUMENT + '(?: dosyasin\\w*)? (?:da |de )?' + MAKE,
    "\\breadme(?:\\.md)?'?y?e (?:(?!(?:ve|sonra|ragmen|benzer|ozel|gore|uygun|bak\\w*|oku\\w*) )\\w+ ){1,5}" + MAKE,
    '\\b(?:write|add|create|update|improve|expand|edit) ' +
      DET +
      '(?:readme(?:\\.md)?|documentation|docs|changelog|release notes|code comments|doc comments|docstrings?|jsdoc|user guide)(?: file)?' +
      END,
    '\\badd (?:(?!and |then )[\\w-]+ ){1,6}to (?:the |our )?(?:readme(?:\\.md)?|changelog)' + END,
    '\\bdocument (?:the|this|these|all|every)\\b',
  ],
  summary: [
    '\\bozetle' + ASK,
    '\\bozet(?:i|ini)? (?:cikar|hazirla|yaz|ver|yap)' + ASK,
    '\\bsummari[sz]e\\b',
    '\\b(?:write|give|create|make|prepare|provide) (?:me )?' + DET + 'summary' + END,
  ],
  translate: [
    '\\b' + LANGS + "(?:'?\\w{0,5})? (?:diline |olarak )?(?:cevir|tercume et)" + ASK,
    '\\b' + LANGS + " (?:ceviri|tercume)\\w* (?:yap|hazirla|yaz)" + ASK,
    '\\btranslate\\b(?=.*\\b(?:english|turkish|german|french|spanish|italian|russian|arabic|japanese|chinese|korean|polish|portuguese)\\b)',
  ],
  format: [
    '\\b(?:kod|dosya|metin|metn|belge|tablo)\\w* (?:bicimle|bicimlendir)' + ASK,
    '\\b(?:yazim|imla|noktalama) (?:hata|yanlis)\\w* (?:duzelt|gider)' + ASK,
    '\\btypo\\w* duzelt' + ASK,
    '\\b(?:re)?format ' + DET + '(?:code|files?|documents?|text|markdown|json|readme|table)' + END,
    '\\b(?:fix|correct) ' +
      DET +
      '(?:typos?|spelling(?: mistakes?| errors?)?|grammar(?: mistakes?| errors?)?|punctuation|formatting)' +
      END,
  ],
}
const lightRules = works.map((work) => [work, new RegExp(LIGHT[work].join('|'), 'g')])
const LEFT = new RegExp(
  [
    '\\b(?:ekle(?!nti)|gelistir(?!ici)|olustur|degistir|duzelt|duzenle|tasarla|yenile|guncelle|kaldir|entegre|iyilestir|boya|ayikla|yayinla|sadelestir|buyut|kucult|kapat|baslat|optimiz|hizlandir|donustur|birlestir|refactor|kodla|ayarla|yapilandir)\\w*',
    '\\b(?:yap|yaz|coz|kur|sil|tasi|cikar|hazirla|uygula|gider|cevir|bagla|ayir|bol)' + V,
    '\\byeni (?:bir )?ozellik\\w*|\\bnew features?\\b',
    "\\b(?:don'?t|do not|never|need an?|want an?)\\b",
    // "the design" or "our build" is a noun here, "design" alone an order.
    '(?<!\\b(?:the|this|that|our) )\\b(?:implement|build|create|add|fix|design|remove|update|rename|migrate|integrate|optimi[sz]e|improve|develop|make|write|convert|replace|change|modify|delete|move|upgrade|redesign|rewrite|resolve|solve|debug|configure|install|extend|generate|enable|port|deploy|set up)\\b',
    '\\b(?:implementing|building|creating|adding|fixing|designing|removing|updating|changing|replacing|rewriting|refactoring)\\b',
  ].join('|'),
)
// Light work is one order in one sentence. Any joining word, a Turkish "-ip" or
// "-arak" form, a comma or a second sentence may carry another job whose verb no
// list knows ("butonu boyayip", "after switching to X"), so all of them are doubt.
const JOIN =
  /[,;&+(]| [/\u{2013}\u{2014}-] |\b(?:and|but|until|instead|ama|fakat|then|also|plus|after|before|once|while|when|by|ve|sonra|ayrica|ardindan|[a-z]{3,}[iu]p|[a-z]{2,}(?:arak|erek|inca|ince|unca|unce))\b/u
// More English orders. In pasted material they count only where a sentence starts.
const ACT =
  '(?:use|swap|bump|wire|hook|patch|rework|restart|publish|release|switch|refactor|apply|port|split|export|extract|expose|enable|disable|repair|then|ardindan|sonra|onar\\w*|temizle\\w*|aktar\\w*|bol|ayir|(?:fix|resolv|enabl|disabl|export|remov|replac|renam|mov|chang|rewritt?|handl|implement)(?:ed|en))\\b'
// "The app should summarize notes" and "onarirken" are about a feature or a second job.
const DESCRIBED = /\b(?:should|must|shall|will|would|when|whenever|automatically|on save|while)\b|\w(?:mel[iu]|mal[iu])(?:d[iu]r)?\b|\w[iuae]rken\b/
const SOURCE = /\w\.(?!md\b|mdx\b|txt\b|rst\b|pdf\b|docx?\b|csv\b|log\b)[a-z]{1,5}\b/
const ACTS = new RegExp('\\b' + ACT)
const ACTS_FIRST = new RegExp('(?:[\\n:]|[.!?] )\\s*' + ACT)
// Texts and tables inside a product are source code, not a document to work on.
const PRODUCT = /\b(?:uygulama|ekran|sayfa|arayuz|menu|buton|panel|pencere|bilesen|dashboard|widget)\w*|\b(?:hata|uyari) mesaj\w*|\b(?:error|warning) messages?\b|\b(?:app|ui|panel|component|dialog|window|interface|button|page|screen|website|site|menu)s?\b/
const REWORK =
  /\b(?:as|that|so|names?|from|into|identifiers?|variables?|functions?|keys?|exports?|exported|enums?|types?|routes?|endpoints?|constants?|class(?:es)?|(?:degisken|sabit|fonksiyon|sinif|alan|anahtar)\w*)\b/
const TR_ORDER = /(?:yaz|ekle|olustur|hazirla|guncelle|duzenle|ozetle|cikar|ver|yap|cevir|et|bicimle|bicimlendir|duzelt|gider)[a-z]*(?: m[iu]s[iu]n\w*)?$/
const SECOND = /[\n\r]|[.!?](?=\s+\S)/
// Does a short title ask for a change of its own?
export const asksChange = (text) => {
  const t = fold(String(text ?? ''))
  return LEFT.test(t) || REVIEW.test(t) || BIG.test(t) || risky(String(text ?? ''))
}
// PAO-33A: people add conditions to a light order ("Tek dosya: a.test.mjs.",
// "Use node:test.") and paste the code it is about. Pasted code is material. A
// condition must be, as a whole sentence, one of the forms below; anything else
// is doubt. Loose words are not enough: "Modul typescript olsun" is a rewrite.
const CODE_START =
  /^(?:export (?:default |const [\w$]+ ?=|let [\w$]+ ?=|(?:async )?function\*? ?\w*\(|class \w+[^.]*\{$|type \w+ ?=|interface \w+ ?\{|\{|\*)|import (?:[\w${}*, ]+ from )?['"]|import \w+$|(?:async )?function\*? ?\w*\(|(?:const|let|var) [\w${}[\], :]+ ?=|class \w+[^.]*[{:]$|(?:async )?def \w+\(|from [\w.]+ import |(?:type|interface) \w+ ?[={])/
const CODE_LINE =
  /^(?:[ \t]+(?!- )\S.*(?:[(){}=;]|:$)|[ \t]*[})\]](?:[)}\],; ]*|.*[(){};]|.*[^\p{L}],)$|[ \t]+(?:return|break|continue|pass)\b)/u
// Two plain words side by side, outside quotes and beside no code word, are a sentence.
const CODE_WORDS =
  /(?<!\p{L})(?:const|let|var|of|in|new|return|await|async|function|export|default|import|from|else|if|for|while|do|throw|typeof|instanceof|static|class|extends|case|try|catch|finally|yield|delete|void|public|private|interface|type|enum|def|fn|func|not|and|or|is|lambda|with|as|elif|except|raise)(?!\p{L})/gu
const sentence = (x) =>
  /\p{L}{2,} +(?:\p{L}{2,}|a +[\p{L};])/iu.test(x.replace(/(?<!\p{L})(["'`])(?:(?!\1).)*\1/gu, ';').replace(CODE_WORDS, ';'))
const codeLine = (x) => !/[.!?]\s*$/.test(x) && !sentence(x) && (CODE_START.test(x) || CODE_LINE.test(x))
function wholeCode(lines) {
  let depth = 0
  for (const x of lines) {
    if (!x.trim()) continue
    const bare = x.replace(/(["'`])(?:\\.|(?!\1)[^\\])*\1/g, '')
    const outside = depth === 0
    for (const c of bare) {
      if ('({['.includes(c)) depth++
      else if (')}]'.includes(c) && --depth < 0) return false
    }
    if (!codeLine(x)) return false
    // Outside a block a line opens one, imports, or visibly ends as code:
    // "function add(a, b) ekle" and "export default ekle" are orders.
    if (outside && !(CODE_START.test(x) && (depth > 0 || /[};]\s*$/.test(x) || /^import .*['"]\s*$/.test(x)))) return false
  }
  return depth === 0
}
// PAO-52A: "refactor cart.mjs (new API);" has code marks but is plain words, and no
// list knows every verb: any sentence in a fence is doubt. Comments, the text between
// tags and strings where code puts them belong to the pasted code; a quoted name
// between words ("Refactor `cart.mjs` (new API)") is a word of the sentence.
const proseInCode = (x) =>
  sentence(
    x
      .replace(/(?<!:)\/\/.*|\/\*.*|^\s*[*#].*|>[^<>]*</g, ';')
      .replace(/(?<=[(\[{=,:+?|&]\s*)(["'`])(?:\\.|(?!\1)[^\\])*\1/g, ';')
      .replace(/(["'`])(?:\\.|(?!\1)[^\\])*\1/g, (q) => (/\p{L}/u.test(q) ? 'quoted' : ';')),
  )
// A fence is material only when most of it looks like code; a pasted list of jobs is not.
function withoutCode(text) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const kept = []
  for (let i = 0; i < lines.length; i++) {
    const mark = /^[ \t]*(```|~~~)/.exec(lines[i])?.[1]
    const end = mark ? lines.findIndex((x, n) => n > i && x.trim() === mark) : -1
    if (end < 0) {
      if (mark) return text
      kept.push(lines[i])
      continue
    }
    const body = lines.slice(i + 1, end).filter((x) => x.trim())
    if (body.some((x) => /^\s*(?:[-*] |\d+[.)] )/.test(x))) return text
    if (body.filter((x) => /[(){}[\]=;<>]/.test(x)).length * 2 < body.length) return text
    if (body.some(proseInCode)) return text
    i = end
  }
  // Code pasted without a fence counts only when its brackets close and every
  // line outside them starts code of its own. After a fence, all the rest is words.
  const start = kept.length === lines.length ? kept.findIndex((x) => CODE_START.test(x)) : -1
  return (start > 0 && wholeCode(kept.slice(start)) ? kept.slice(0, start) : kept).join('\n')
}
const FILE = '[\\w@./-]*\\w\\.[a-z]{1,5}'
const OWN = '(?:(?:[\\w@./-]*[._/-])?(?:test|spec)s?(?:[._-][\\w.-]*)?\\.[a-z]{1,5}|[\\w@./-]*\\w\\.md)'
const TOOL = '(?:node:(?:test|assert)(?:/\\w+)?|jest|vitest|mocha|chai|pytest|unittest|junit|playwright)'
const TOOLS = '\\(?' + TOOL + '(?:(?:,| ve| and) ' + TOOL + ')*\\)?'
const NO_TR = '(?:olusturma|degistirme|duzenleme|dokunma|ekleme)(?:yin(?:iz)?)?'
const DO_EN = '(?:create|change|modify|edit|touch)'
const FORBIDS_TR = new RegExp(
  '^(?:lutfen )?(?:(?:baska|diger|hicbir|mevcut|kaynak|yeni) )*(?:' +
    FILE + "(?: dosyasin[ia]|'\\w{1,3})|dosya(?:yi|ya|lari|lara)?|kod(?:u|a|lari|lara)|fonksiyon(?:u|a)|modul(?:u|e)|anlam(?:i|ini)) (?:" +
    NO_TR + ' (?:veya|ya da) )?' + NO_TR + '$',
)
const TOPIC_TR = '(?:sinir|uc|kenar|hata|hatali|basarili|basarisiz|normal|olagan|bos|gecersiz|gecerli|ve|girdi\\w*|durum\\w*|deger\\w*|de|da)'
const TOPIC_EN = '(?:the|all|edge|boundary|error|empty|null|undefined|invalid|valid|and|cases?|inputs?|values?|errors?)'
const CONDITIONS = [
  "(?:please )?(?:do not|don't|never) " + DO_EN + '(?: or ' + DO_EN + ')? (?:(?:any|the|other|existing|source) )*(?:' + FILE + '|files?|code|function|module|implementation|meaning)(?: itself)?',
  "(?:please )?(?:do not|don't|never) (?:add|use) (?:(?:any|new|other|external|extra) )*(?:dependency|dependencies|files|packages|libraries)",
  'no (?:(?:new|external|extra|other) )*(?:dependencies|imports|packages|libraries)',
  '(?:(?:dis|yeni|ek|hicbir) )*(?:bagimlilik|paket|kutuphane) (?:yok|olmasin|ekleme|kullanma)',
  "(?:(?:yalniz|yalnizca|sadece) )?(?:\\w+'[nu]?[iu]n )?(?:yerlesik )?(?:test (?:arac|cerceve|kutuphane)\\w* )?" + TOOLS + ' (?:(?:arac|cerceve|kutuphane)\\w* )?kullan(?:in)?',
  "(?:only )?use (?:only )?(?:the )?(?:node's |node )?(?:built-in )?(?:test runner )?" + TOOLS + '(?: (?:test )?(?:runner|framework|library))?(?: only)?',
  '(?:(?:yalniz|yalnizca|sadece|tek|test) )*dosya(?:si| adi)?:? ' + OWN + '(?: olsun)?',
  '(?:(?:only|single|one|test|output) )*file(?: name)?:? ' + OWN,
  '(?:put|keep) (?:it|them|the tests|all tests) in ' + '(?:a single file|one file|' + OWN + ')',
  '(?:fonksiyon|modul|kod) ' + FILE + ' (?:dosyasin\\w* |icin\\w* )?(?:export edil(?:mis|ir|iyor)|duruyor|bulunuyor)(?: sayilir)?',
  '(?:assume )?(?:that )?(?:(?:the )?(?:function|module|code)|it) is (?:already )?(?:exported from|defined in|in) ' + FILE,
  '(?:en fazla|en cok|en az) \\d{1,4} (?:satir|cumle|madde|kelime|test)(?: olsun)?',
  '(?:at most|at least|under|max|no more than) \\d{1,4} (?:lines|sentences|words|bullets|bullet points|tests)',
  '(?:kisa|sade|net)(?: ve (?:kisa|sade|net))? (?:olsun|tut)',
  'keep (?:it|them) (?:short|brief|simple|concise|clear)(?: and (?:short|brief|simple|concise|clear))?',
  'keep it under \\d{1,4} (?:lines|sentences|words)',
  '(?:turkce|ingilizce) (?:olsun|yaz)',
  'write (?:it |them )?in (?:english|turkish)',
  '(?:' + TOPIC_TR + ',? )+kapsa(?:sin|yin)?',
  '(?:also )?(?:cover|include)(?: ' + TOPIC_EN + ',?)+',
  'mevcut (?:test )?(?:duzenine|stiline|bicimine) uy',
  'follow the (?:existing|current) (?:test )?style',
].map((x) => new RegExp('^(?:' + x + ')$'))
const unquoted = (s) => s.replace(/[`"*\u{201c}\u{201d}\u{ab}\u{bb}]/gu, '')
const condition = (s, bullet, work) => {
  const t = unquoted(s)
  // Tools belong to tests: "Use jest" beside a format order is a migration.
  if (work !== 'tests' && new RegExp('\\b' + TOOL).test(t)) return false
  // As a list item "X dosyasini duzenleme" can also name a job, so it is doubt.
  return CONDITIONS.some((re) => re.test(t)) || (!bullet && FORBIDS_TR.test(t))
}
// PAO-40A: the sentences of a request that are not a known condition, folded. What
// is left names the job itself. Pasted code is not part of it.
export const orderLines = (text) => sentences(text).filter((s) => !condition(s, false, 'tests'))
// The known conditions themselves, without quote marks: who drops them must know what they ask.
export const conditionLines = (text) => sentences(text).filter((s) => condition(s, false, 'tests')).map(unquoted)
const sentences = (text) =>
  withoutCode(String(text ?? ''))
    .split(/\n|[.!?;](?=\s|$)/)
    .map((x) => fold(x).replace(/[\u{2018}\u{2019}]/gu, "'").replace(/\s+/g, ' ').trim().replace(/^(?:[-*\u{2022}]|\d+[.)]) /u, '').replace(/ ?:$/, ''))
    .filter(Boolean)
export const foldWord = (s) => fold(s)
export function lightWork(text) {
  if (typeof text !== 'string' || text.length > MAX) return null
  const whole = oneOrder(text)
  if (whole) return whole
  const prose = withoutCode(text)
  const all = fold(text)
  if (prose.length > LIGHT_MAX || BIG.test(all) || REVIEW.test(all) || risky(text)) return null
  if (teamRequest(text).intent) return null
  let found = null
  const conditions = []
  for (const part of prose.split(/\n|[.!?;](?=\s|$)/)) {
    const line = fold(part).replace(/[\u{2018}\u{2019}]/gu, "'").replace(/\s+/g, ' ').trim()
    const s = line.replace(/^(?:[-*\u{2022}]|\d+[.)]) /u, '').replace(/ ?:$/, '')
    if (!s) continue
    const work = oneOrder(s)
    if (work && found) return null
    if (work) found = work
    else conditions.push([s, s !== line.replace(/ ?:$/, '')])
  }
  return found && conditions.every(([s, bullet]) => condition(s, bullet, found)) ? found : null
}
function oneOrder(text) {
  if (text.length > LIGHT_MAX) return null
  // Whose README it is does not matter.
  const plain = fold(text).replace(/\b(?:uygulamanin|app(?:.s)?) (?=readme)/g, '').replace(/[\u2018\u2019]/g, "'").trim()
  const t = plain.replace(/\s+/g, ' ')
  if (!t || BIG.test(t) || REVIEW.test(t) || risky(text)) return null
  let rest = t
  const found = []
  for (const [work, re] of lightRules) {
    const next = rest.replace(re, '\u0001')
    if (next !== rest) found.push(work)
    rest = next
  }
  if (found.length !== 1 || LEFT.test(rest)) return null
  // "Summarize this: ..." carries its own text after the colon.
  const colon = plain.indexOf(':')
  const head = colon < 0 ? '' : plain.slice(0, colon)
  // The order itself must stand before the colon: "Task: ..." is only a label.
  const material =
    ['summary', 'translate'].includes(found[0]) &&
    lightRules.some(([work, re]) => work === found[0] && head.replace(re, '') !== head)
  const order = material ? head : plain
  // "olarak" and "setup" only look like Turkish joining forms.
  const joins = order.replace(/\b(?:olarak|setup|group|backup|lookup|startup|cleanup|markup|popup)\b/g, 'x')
  if (SECOND.test(order) || JOIN.test(joins) || ACTS.test(order) || DESCRIBED.test(order)) return null
  if (material) {
    if (ACTS_FIRST.test(plain.slice(colon))) return null
    // "Ozetle: rapor.md" names its material; what follows is not part of it.
    if (/^:\s*[\w@./-]*\w\.[a-z]{1,5}\s+\S/.test(plain.slice(colon))) return null
  }
  if (['translate', 'format', 'docs'].includes(found[0]) && PRODUCT.test(order)) return null
  // Translating source is a port, or changes what the product says. Pasted text may be a
  // log that names files, so a summary is held to this only in its first line.
  if (found[0] === 'translate' && SOURCE.test(plain)) return null
  if (found[0] === 'summary' && material && /\b(?:then|ardindan|sonra)\b/.test(plain.slice(colon).split('\n')[0])) return null
  if (found[0] === 'format' && SOURCE.test(order) && /\b(?:typos?|spelling|yazim)\b/.test(order)) return null
  if (found[0] === 'format' && REWORK.test(order)) return null
  // A Turkish order ends with its verb: anything after it is another matter.
  const re = lightRules.find(([work]) => work === found[0])[1]
  for (const m of order.replace(/\s+/g, ' ').matchAll(re)) {
    const before = order.replace(/\s+/g, ' ').slice(0, m.index)
    // An English order starts with its verb: "Inject the clock to add tests" is not one.
    if (!TR_ORDER.test(m[0]) && !/^[ .:!?-]*(?:(?:please|now|just|can you|could you|i want you to|i need you to|help me) ?)*$/.test(before)) return null
    if (TR_ORDER.test(m[0]) && !/^(?: lutfen)?[ .:!?]*$/.test(order.replace(/\s+/g, ' ').slice(m.index + m[0].length))) return null
  }
  return teamRequest(text).intent ? null : found[0]
}

export function assessTask(text, opts) {
  const { files = 0, images = 0 } = opts ?? {}
  const t = fold(typeof text === 'string' ? text.slice(0, MAX) : '')
    .replace(/\s+/gu, ' ')
    .trim()
  const reasons = []
  let level = 0
  let risk = false
  const raise = (code, min) => {
    reasons.push(code)
    level = Math.max(level, min)
  }

  for (const code of risks(typeof text === 'string' ? text.slice(0, MAX) : '')) {
    risk = true
    raise(code, 1)
  }
  const domains = DOMAINS.filter((re) => re.test(t)).length
  const describe = EXPLAIN.test(t) && !CHANGE.test(t)
  const feat = !describe && FEATURE.test(t)
  const review = REVIEW.test(t)
  if (review) raise('review', 1)
  // A small tweak stays solo unless it is risky or spans several areas.
  if (
    feat &&
    (/\b(?:yeni ozellik\w*|(?:new )?feature\w*)\b/.test(t) || !(SMALL.test(t) && !risk && domains < 2))
  )
    raise('feature', 1)
  if (count(files) + count(images) >= (describe ? 10 : 3)) raise('many_files', 1)
  // PAO-30A rule 1: separable areas found in the text start at pair, never a team.
  // Only an explicit request (teamRequest below) or a big project goes further.
  if (!describe && (INDEP.test(t) || (feat && domains >= 3))) raise('multi_component', 1)
  if (!describe && ((feat && domains >= 5) || (domains >= 3 && BIG.test(t)))) raise('multi_domain', 3)
  const { intent, requestedParts, requestedVoters, conflict } = teamRequest(text)
  const kind = teamScope(KINDS[level], intent, risk || review)
  if (intent) {
    reasons.unshift({ solo: 'one_model', squad: 'parallel_work', crew: 'full_team' }[intent])
    if (conflict) reasons.push('count_conflict')
    if (intent === 'solo' && kind !== 'solo') reasons.push('review_floor')
  }
  if (!reasons.length) reasons.push('simple')
  // A plan with several branches is never light: its manager joins the parts.
  const work = risk || review || intent || ['squad', 'crew'].includes(kind) ? null : lightWork(text)
  return {
    kind,
    risk,
    reasons,
    ...(work ? { work } : {}),
    ...(requestedParts ? { requestedParts } : {}),
    ...(requestedVoters ? { requestedVoters } : {}),
  }
}
