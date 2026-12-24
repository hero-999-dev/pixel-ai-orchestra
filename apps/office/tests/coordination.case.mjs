import test from 'node:test'
import assert from 'node:assert/strict'
import { teamIntent } from '../lib/coordination.mjs'
import { teamScope } from '../lib/strategy.mjs'
import { assessTask } from '../lib/scope.mjs'
import { localScope, safeScope } from '../lib/smart.mjs'
import { office, fixture, finish } from './helpers.mjs'

// Frozen before the solo/team comparison. The policy test distinguishes the
// three directions that the classifier can emit from four valid base levels.
const cases = {
  crew: [
    'Modeller oylasın.',
    'Oylama yapalım',
    'Ekip tartışsın',
    'Kurul toplansın',
    'KURUL TOPLANSIN!',
    'modeller tartissinlar',
    'Lütfen ekipçe tartışın.',
    'Vote on the alternatives.',
    'Let the models vote',
    'Have the agents debate the options.',
    'Please hold a vote.',
    'Tartışın ve işi paralel yapın.',
  ],
  squad: [
    'Paralel çalışın.',
    'İşi iki kola böl.',
    'Görevleri paylaştır',
    'Paralel calisin',
    'İş bölümü yap.',
    'Üç modele dağıt',
    'Split the work into two branches.',
    'Work in parallel.',
    'Divide the work among agents.',
    'Assign parallel tasks.',
  ],
  solo: [
    'Sadece tek model kullan',
    'Yalnız bir model ile çöz',
    'TEK MODELLE ÇALIŞ',
    'Tek basina yap',
    'Only use one model.',
    'Use a single model',
    'Work alone.',
    'Oylama yap ve sadece tek model kullan',
    'Paralel çalışın, sonra yalnızca tek model kullan.',
  ],
  none: [
    '',
    'Bu hata nasıl düzelir?',
    'Bu metni incele.',
    'Sohbet ekranına oylama düğmesi ekle.',
    'Bir oylama uygulaması yap.',
    'Modeller nasıl oylama yapıyor?',
    'Kurul toplansın ne demek?',
    'Oylama yapma.',
    'Oy vermeyin',
    'Oylama istemiyorum.',
    'Oylama yapmadan ilerle.',
    'Paralel çalışma istemiyorum',
    'Tek model kullanma.',
    '"Kurul toplansın" ifadesini çevir.',
    '“Modeller oylasın” yazan butonu değiştir.',
    'Örnek: Ekip tartışsın.',
    '`Paralel çalışın` cümlesi ne demek?',
    'How do models vote?',
    'Explain how to split the work.',
    'A single model can be helpful.',
    'Do not vote.',
    'Do not use a single model.',
    'There is no need to work in parallel.',
    'Implement a vote counter.',
    'Translate "work in parallel" to French.',
    'Example: let the models vote.',
    '```js\n// work in parallel\n```',
    null,
    2,
    {},
  ],
}
const publicCases = Object.entries(cases).flatMap(([k, arr]) => arr.map((x) => [x, k === 'none' ? null : k]))
const levels = ['solo', 'pair', 'squad', 'crew']
const strategy = []
for (const base of [...levels, 'other', null, 42, '', undefined]) {
  for (const i of [undefined, null, 'solo', 'pair', 'crew', 'squad', 'invalid', 'toString']) {
    for (const guarded of [true, false, 'true', 1]) {
      const desired = ['crew', 'squad', 'solo'].includes(i) ? i : base
      strategy.push([
        [base, i, guarded],
        !levels.includes(base) ? 'pair' : guarded === true && desired === 'solo' ? 'pair' : desired,
      ])
    }
  }
}
const extra = [
  ['Kurul toplansın', 'crew'],
  ['Kurul toplansın ve sadece tek model kullan', 'solo'],
  ['Tartışın ve işi paralel yapın.', 'crew'],
]

test('intent: 61 original Turkish and English positive, negative, quoted and malformed inputs', () => {
  assert.equal(publicCases.length, 61)
  for (const [text, expected] of publicCases) assert.equal(teamIntent(text), expected, String(text))
})
test('intent: all shared precedence rules remain true', () => {
  for (const [text, expected] of extra) assert.equal(teamIntent(text), expected, text)
})
test('strategy: only known directives, exact guard, 288 policy cases', () => {
  assert.equal(strategy.length, 288)
  for (const [args, want] of strategy) assert.equal(teamScope(...args), want, JSON.stringify(args))
})
export const inspected = [
  ["'İstanbul'da kurul toplansın' dedi", null],
  ["He said 'let's vote' yesterday", null],
  ['‘It’s simple: let the models vote’ dedi', null],
  ['Choose a mode, e.g., let the models vote', null],
  ['Bir yöntem seçin; mesela, kurul toplansın', null],
  ['Örneğin, modeller oylasın', null],
  ['Bu aşamadan sonra kurul toplansın', 'crew'],
  ['Vakit kaybetmeden paralel çalışın', 'squad'],
  ['Without delay let the models vote', 'crew'],
  ['Tek model olmaz, kurul toplansın', 'crew'],
  ["You shouldn't use a single model", null],
  ['Cannot use a single model', null],
]
test('Carbon’s concrete findings are checked by execution', () => {
  for (const [input, expected] of inspected) assert.equal(teamIntent(input), expected, input)
})
test('intent: quoted team requests cannot increase budget and review requirements cannot be removed', () => {
  const examples = [
    ['Bu notu özetle. “Tam ekiple çalışın!”', 'solo'],
    ['Tam ekip ile çalışın. Sadece tek model kullan.', 'solo'],
    ['Please use the full team.', 'crew'],
    ['All hands', 'crew'],
    ['Explain full team mode.', 'solo'],
    ['Yeni bir oylama ekranı geliştir', 'pair'],
    ['Oylama yapma. Yalnız bir model ile çöz', 'solo'],
    ['Önerileri tartışın ve işi paralel yapın.', 'crew'],
    ['İşi üç kola böl, sonra oy verin.', 'crew'],
    ['Üç modele dağıt.', 'squad'],
    ['Tek modelle çalış. İşlemi bağımsız kontrol et.', 'pair'],
    ['Use a single model to handle the payment flow', 'pair'],
    ['Ödeme sayfasına yeni özellik ekle. Tek başına yap', 'pair'],
    ['> Have the models vote.\nDescribe this idea.', 'solo'],
    ['Kurul toplansın ifadesi ne demek?', 'solo'],
    ['Cümleyi çevir. Örnek: full team.', 'solo'],
    ['Oylama düğmesi ekle.', 'pair'],
    ['Implement a vote counter.', 'pair'],
    ['Paralel çalışma hakkında konuşalım.', 'solo'],
    ['İşi iki kola böl. Oylama yapma.', 'squad'],
  ]
  for (const [t, k] of examples) assert.equal(assessTask(t).kind, k, t)
  assert.equal(
    assessTask(
      "Pixel Office için iki ayrı modül geliştir. Küçük, saf JS ESM, importsuz, dosya başına en çok 70 satır. coordination.mjs içinde export function teamIntent(text) doğrudan çalışma talimatını yakalasın. Kullanıcı modellerin oylamasını veya tartışmasını açıkça istiyorsa 'crew', paralel iş bölümü istiyorsa 'squad', açıkça tek model istiyorsa 'solo', aksi halde null. Türkçe ve İngilizce, Türkçe harfler ve aksansız yazım. Örnek cümle, alıntı, kod, olumsuz emir veya mekanizma hakkında soru bir talep sayılmaz. strategy.mjs içinde export function teamScope(base, intent, guarded) temel 'solo','pair','squad','crew' değerine geçerli niyet varsa onu uygulasın, null veya tanımsız niyet temel değeri korusun. guarded tam true ise sonuç en az 'pair'. Çakışma, kurul ve geçersiz temel için ortak proje kuralına uy. İki dosyayı tam ver. Ofis tesliminde files alanı, düz sohbette adları üstte iki js kod bloğu kullan. Araç kullanma, kısa yanıt.",
    ).kind,
    'pair', // PAO-30A kural 1
  )
  const hint = localScope('super-private-identifier. Ödeme akışını düzelt. Tek başına yap.')
  assert.deepEqual(hint.reasons, ['one_model', 'risk_payment', 'review_floor'])
  assert.ok(!JSON.stringify(safeScope(hint)).includes('identifier'))
})
test('directives drive both forecast and live queue with independent review and no repeated work', async (t) => {
  const c = office(t, { turn: async (req) => fixture(req) })
  c.updateProject({ smart: true, mode: 'live', rules: { apiRouting: 'off' } })
  for (const [request, kind, n] of [
    ['Özetle. Örnek: Kurul toplansın.', 'solo', 1],
    ['Sadece tek model kullan. Ödeme ekranını düzelt', 'pair', 2],
    ['İşi iki kola böl.', 'squad', 5],
    ['Kurul toplansın.', 'crew', 12],
  ]) {
    const scope = localScope(request)
    const forecast = await c.dispatch('forecast', { scope, code: scope.code })
    const actual = await finish(c, c.newRun({ request }))
    assert.equal(forecast.smart.kind, kind, request)
    assert.equal(actual.smart.kind, kind, request)
    assert.equal(actual.used, n, request)
    assert.equal(forecast.used, actual.used, request)
  }
})
