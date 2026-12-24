// From Neon and the Opus control run in Akilli-Ofis. Apply Carbon's
// review before the main process makes a routing decision. These rules
// recognize explicit directions. Mentions in quoted material are evidence.
const EXAMPLE_TAIL =
  /\b(?:ornegin|mesela|ornek(?:ler|leri|lerim)?(?: olarak| cumle)?|(?:for )?examples?|such as|sample (?:text|prompt)|alinti|quote)\b[\s\S]*$/
const QUESTION =
  /\?|\b(?:mi|mu|misin|musun|misiniz|musunuz|midir|mudur|nasil|ne demek|ne ise yarar|nedir|what (?:is|are|does)|how (?:does|do|to|can)|explain how|describe how)\b/
const NEGATIVE =
  /\b(?:don'?t|do not|never|no|not|cannot|(?:can|should|would|must|won|could|does|did|is)n?'?t|without|avoid|skip|cancel|disable|yapma|etme|kullanma|istemem|istemiyorum|isteme|gerek yok|gereksiz|degil|olmaz|yetmez|calismaz|yapilmaz|istenmez|hayir|sakin|asla|olmadan|(?:oylama|tartisma|kurul|paralel) yok)\b|\b[a-z]+(?:mayin|meyin|mayiniz|meyiniz|masin|mesin|masinlar|mesinler|mayalim|meyelim|mamali|memeli|miyor|miyorum|miyoruz)\b|\b(?:oyla|tartis|bolus|paylas|calis|kullan|yap|bol|dagit)(?:madan|meden)\b/
const QUOTED_INTENT =
  /\b(?:ifadesi\w*|cumlesi\w*|soz(?:u|leri)\w*|kelimesi\w*|yazan|dedi|diye|denilen|dugmesi\w*|buton\w*|etiketi\w*|means?|meaning|label|button|counter|said|phrase|sentence|for instance)\b/
const SOLO_TR =
  /\b(?:(?:tek (?:bir )?|(?:sadece|yalnizca|yalniz) (?:bir |1 ))(?:model|ajan|llm)(?:i|e|le|den|de)?|(?:yalnizca|yalniz|sadece) sen|(?:tek|kendi) basina)(?: (?:ile|olarak|kendin))? (?:kullan|calis|coz|yeter|yap|yanitla|ilerle|yurut|tamamla|ver|bitir|cevapla|olsun|istiyorum|gonder|se[c]|ure[t])\w*\b/
const SOLO_SHORT =
  /^(?:lutfen )?(?:(?:tek (?:bir )?|(?:sadece|yalnizca|yalniz) (?:bir |1 ))(?:model|ajan|llm)(?:le)?|(?:yalnizca|yalniz|sadece) sen|(?:tek|kendi) basina)(?: ile)?(?: lutfen)?$/
const SOLO_EN =
  /\b(?:(?:use|pick|choose|ask|run|work (?:with|as)|stick (?:to|with)) (?:only |just |a )?(?:one|1|single) (?:model|agent|llm)|(?:work|do it|run|answer|solve it) (?:alone|solo|on your own|by yourself)|go solo)\b|^(?:only |just |a )?(?:one|1|single) (?:model|agent|llm)(?: only)?$/
const CREW_TR =
  /\b(?:oyla(?:yin|yiniz|sin|sinlar|yalim)?|oy (?:ver|verin|versin|versinler|kullanin|kullansinlar)|(?:oylama|tartisma)(?: da| de)? (?:yap|yapin|yapsin|yapsinlar|yapalim|olsun|baslat|baslatin|istiyorum|ile karar ver)|oylamaya (?:sun|gec)\w*|tartis(?:in|iniz|sin|sinlar|alim)|kurul(?: da| de)? (?:toplansin|topla|toplayin|karar versin|oylasin|tartissin)|kurulu (?:topla|toplayin)|(?:tam|tum|butun) ekip(?:le|i| ile)?(?:$| (?:calis|topla|kullan|gorevlendir|devreye|katil|istiyorum)\w*))\b/
const CREW_EN =
  /\b(?:(?:let|have|make|ask) (?:the )?(?:models?|them|team|agents?|llms?) (?:to )?(?:vote|debate|discuss)|let'?s (?:vote|debate|discuss)|(?:models?|agents?) (?:should|must) (?:vote|debate|discuss)|(?:take|hold|run|start|do|call) a (?:vote|debate)|put (?:it|this) to a vote|(?:vote|debate|deliberate) (?:it|this|on|together|now|among|between)|convene (?:a|the) (?:council|panel|board)|(?:use|run|involve|ask|assemble|bring in|work with) (?:the )?(?:full team|whole team|entire team|crew|all hands))\b|^(?:please )?(?:vote|debate|full team|all hands)$/
const SPLIT_TR =
  /\b(?:(?:isi|isleri|gorevi|gorevleri|paketleri|calismayi|is yukunu) (?:paralel )?(?:bolus|bolustur|bol|paylas|paylastir|dagit|ayir)(?:un|in|sun|sin|alim|elim)?|(?:iki|uc|dort|bes|[2-9]) (?:ayri )?(?:kola|parcaya|modele|ajana|kisiye|ekibe|gruba|dala) (?:ayir|bol|dagit|ver|paylastir)(?:in|un)?|paralel (?:olarak )?(?:calis|yurut|ilerle|bolus|paylas|yap)(?:in|un|yin|sin|sinlar|alim|elim)?|is bolumu (?:yap|yapin|yapalim|olsun)|bolusun|bolusturun|paylastirin)\b/
const SPLIT_EN =
  /\b(?:(?:split|divide|share|distribute|partition|assign) (?:the |this )?(?:parallel |independent )?(?:work|tasks?|jobs?|packages?|effort)|(?:work|run|execute|proceed|do it) (?:in parallel|concurrently)|parallelize (?:the |this )?(?:work|tasks?)|use (?:the )?squad)\b/

export function instructionText(input) {
  return input
    .slice(0, 10000)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ı/g, 'i')
    .replace(/(?:```|~~~)[\s\S]*?(?:```|~~~|$)/g, ' ')
    .replace(/`[^`\n]*(?:`|$)|"[^"\n]*"|“[^”]*”|«[^»]*»/g, ' ')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/(^|[^a-z0-9_])'(?:[^'\n]|(?<=[a-z0-9_])'(?=[a-z0-9_]))*'(?=$|[^a-z0-9_])/g, '$1 ')
    .replace(/^\s*>[^\n]*/gm, ' ')
    .replace(/[^\S\n]+/g, ' ')
    .replace(/\be\.g\./g, 'for example')
    .replace(/\bwithout delay\b/g, ' ')
}

// Only an explicit work-allocation instruction sets a branch count.
// The number of examples, files, tests or alternatives is not a budget.
const trCounts = { iki: 2, uc: 3, dort: 4, bes: 5, alti: 6, yedi: 7, sekiz: 8, dokuz: 9, on: 10 }
const enCounts = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 }
const caseCounts = {
  ikiye: 2,
  uce: 3,
  dorde: 4,
  bese: 5,
  altiya: 6,
  yediye: 7,
  sekize: 8,
  dokuza: 9,
  ona: 10,
}
const countPattern = (words) => '(' + Object.keys(words).join('|') + '|[2-9]|[1-9][0-9])'
const trNumber = countPattern(trCounts),
  enNumber = countPattern(enCounts)
const partNames =
  '(?:branches|parts|tracks|teams|streams|workstreams|agents|models|workers|groups|work packages|parallel tasks)'
const numericDirections = [
  // Live pilot examples from the Turkish and English specialists. A
  // translation or a file count on its own does not indicate parallel work.
  new RegExp(
    '\\b(' +
      Object.keys(caseCounts).join('|') +
      "|(?:[2-9]|[1-9][0-9])'?(?:ye|ya|e|a)) (?:bolup|bolusturup|ayirip) (?:paylasin|dagitin|dagitalim|paylastirin|paylasalim|paralel calisin)\\b",
  ),
  new RegExp(
    '\\b(?:split|divide|distribute|share|assign|partition) (?:[a-z]+ ){1,6}(?:across|among|between|to) ' +
      enNumber +
      ' (?:different |parallel |independent )?(?:workers|teams|agents|models|experts)\\b',
  ),
  new RegExp(
    '\\b' +
      trNumber +
      ' (?:(?:ayri|farkli|paralel|bagimsiz) )?(?:kola|parcaya|modele|ajana|kisiye|ekibe|gruba|dala|is koluna|is paketine) (?:ayir|bol|dagit|ver|paylastir|bolustur)(?:in|un|elim|alim)?\\b',
  ),
  new RegExp(
    '\\b' +
      trNumber +
      ' (?:ayri |paralel |farkli )?(?:model|ajan|kisi|ekip|is kolu|is paketi) (?:(?:ile )?(?:paralel )?calis(?:in|sin|sinlar|alim)?|kullan(?:in)?|istiyorum|olustur(?:un)?)\\b',
  ),
  new RegExp(
    '\\b(?:isi|gorevi|isleri|calismayi|bunu) (' +
      Object.keys(caseCounts).join('|') +
      "|(?:[2-9]|[1-9][0-9])'?(?:ye|ya|e|a)) (?:bol|ayir|paylastir)(?:un|in)?\\b",
  ),
  new RegExp(
    '\\b(?:split|divide|distribute|partition|share|assign|break) (?:up )?(?:(?:this|the|our) )?(?:(?:work|workload|effort|tasks?|jobs?|project|it|this) )?(?:into|among|across|between|to) ' +
      enNumber +
      ' (?:(?:independent|separate|distinct|parallel) )?' +
      partNames +
      '\\b',
  ),
  new RegExp(
    '\\b(?:use|assign|enlist|work with|distribute (?:work|tasks) to) ' +
      enNumber +
      ' (?:different |parallel )?(?:workers|agents|models|teams|workstreams)\\b',
  ),
  new RegExp('\\b(?:let|have) ' + enNumber + ' (?:agents|models|teams|workers) (?:work|run|collaborate)\\b'),
]
const voterDirections = [
  new RegExp(
    '\\b' +
      trNumber +
      ' (?:uzman|ajan|model|kisi|ekip uyesi)(?:la|le|yle|yla| ile)? (?:(?:kurul )?toplansin|oylama (?:yap|yapin|yapsin|yapsinlar|yapilsin)|oyla(?:sin|sinlar|yin)|oy ver(?:sin|sinler|in)|tartis(?:sin|sinlar|in))\\b',
  ),
  new RegExp(
    '\\b(?:let|have|ask|make) (?:the )?' +
      enNumber +
      ' (?:team members|experts|agents|models|reviewers|workers) (?:to )?(?:vote|debate|discuss)\\b',
  ),
  new RegExp(
    '\\b(?:hold|run|start) a (?:vote|debate) (?:with|among) ' +
      enNumber +
      ' (?:team members|experts|agents|models|reviewers|workers)\\b',
  ),
]
function extractCount(clause, patterns) {
  for (const re of patterns) {
    const word = re.exec(clause)?.[1]
    if (word) return trCounts[word] || enCounts[word] || caseCounts[word] || Number.parseInt(word, 10)
  }
}
const askCouncil =
  /\b(?:(?:modellerin|ajanlarin|ekibin|ekip uyelerinin|llm'lerin) (?:birlikte |kendi aralarinda )?(?:oylamasini|oylamalarini|tartismasini|tartismalarini|oy vermesini|oy vermelerini) (?:istiyorum|sagla)|kurulun toplanmasini istiyorum|oylama ile (?:karar ver|sec)\w*|i want (?:the )?(?:agents|models|team) to (?:vote|debate|discuss))\b/
const askSplit =
  /\b(?:(?:paralel )?is bolumu (?:istiyorum|yapilsin)|paralel (?:calisma istiyorum|calismanizi istiyorum|calismalarini istiyorum))\b/
const described =
  /\b(?:varsayalim|diyelim|ornektir|ornegini|denirse|dedigimde|dedigim|acikla|tercume|cevir|translate|explain|describe|example of|suppose|what if|if i say|if i ask|if the user|if someone)\b/

// Resolve conflicting positive orders across the entire request, not by
// the last clause seen. A risk or review floor is applied by teamScope.
export function teamRequest(text) {
  if (typeof text !== 'string' || !text.trim()) return { intent: null }
  let crew = false,
    squad = false
  const parts = new Set()
  const voters = new Set()
  for (const raw of instructionText(text).split(/(?<=[!?])|(?<=\.)(?=\s|$)|\n+/)) {
    const sentence = raw.replace(EXAMPLE_TAIL, '').trim()
    if (!sentence || sentence.endsWith('?')) continue
    for (const part of sentence.split(
      /[,;]+|\b(?:ama|fakat|ancak|lakin|but|however|ve sonra|and then|sonra da)\b/,
    )) {
      if (QUESTION.test(part)) continue
      const clause = part.replace(/^[\s>*-]+|[.!\s]+$/g, '')
      if (!clause || NEGATIVE.test(clause) || QUOTED_INTENT.test(clause) || described.test(clause)) continue
      const bare =
        SOLO_SHORT.test(clause) &&
        !/\b(?:etiket\w*|modlari|secenek\w*|listele|sirala|karsilastir|farki|ayir|adlari|terim\w*)\b/.test(
          sentence,
        )
      if (bare || SOLO_TR.test(clause) || SOLO_EN.test(clause)) return { intent: 'solo' }
      if (CREW_TR.test(clause) || CREW_EN.test(clause) || askCouncil.test(clause)) crew = true
      if (SPLIT_TR.test(clause) || SPLIT_EN.test(clause) || askSplit.test(clause)) squad = true
      const count = extractCount(clause, numericDirections)
      if (count) parts.add(count)
      const attendees = extractCount(clause, voterDirections)
      if (attendees) {
        voters.add(attendees)
        crew = true
      }
    }
  }
  const intent = crew ? 'crew' : squad || parts.size ? 'squad' : null
  return {
    intent,
    ...(parts.size ? { requestedParts: Math.min(...parts) } : {}),
    ...(voters.size ? { requestedVoters: Math.min(...voters) } : {}),
    ...(parts.size > 1 ? { conflict: true } : {}),
  }
}
export function teamIntent(text) {
  return teamRequest(text).intent
}
