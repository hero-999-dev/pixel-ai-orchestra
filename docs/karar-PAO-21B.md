# Pixel AI Orchestra · Sonraki adım kararı PAO-21B

21 Aralık 2026 · [Görev devri](../HANDOVER-FABLE-OPUS.md) · [Teslim kaydı PAO-21A](devir-PAO-21A.md)

**Durum: taslak sözleşme, yalnızca önizleme.** Bu belge `apps/office/lib/next-step.mjs` için Fable'ın sabitlediği karar tablosu ve girdi-çıktı sözleşmesidir. Fonksiyon çağrı yapmaz, kota ayırmaz, mevcut akışı değiştirmez. Canlı akışa bağlanması ayrı bir karar ve ayrı bir deneydir.

Yönetim: Fable 5.2 karar ve bağımsız değerlendirme, Opus 5.5 uygulama. Sahibin 21 Aralık kararıyla bu geliştirmede hiçbir ChatGPT/Codex modeli kullanılmaz. Diğer modeller yardımcı olabilir.

## İlke

Akıllı mod bugün ekip büyüklüğünü işin başında seçiyor (`decide`, `planned`). Yeni fonksiyon **üretilen sonuca** bakar:

1. Güvenilir kanıt varsa koordinasyon çağrısının yerini alır. Düşük riskte izinli yerel test geçtiyse denetim çağrısı yapılmaz.
2. Kanıt yoksa başlangıç planı (`planned`) geçerlidir. Eksik kanıt onaya dönüşmez.
3. Risk veya açık inceleme isteği varsa bağımsız denetim hiçbir bütçe gerekçesiyle düşmez. Karşılanamıyorsa iş **onaylanmadan bekler**.
4. Sahibin açık ekip, oylama veya plan onayı seçimi varsa fonksiyon geri çekilir (`keep`).

## Girdi

Yalnızca sabit kodlar ve sayılar. İstek metni, dosya adı, model yanıtı girmez. Hatalı veya eksik alan temkinli değere çekilir.

| Alan | Tür | Eksikse | Anlam |
|---|---|---|---|
| `risk` | boolean | `true` | Yalnızca `false` düşük risk sayılır |
| `planned` | solo, pair, squad, crew | pair | `decide` sonucundaki tür |
| `explicit` | `{ team, vote, plan, review, solo }` | hepsi false | Yalnızca `=== true` geçerli |
| `attempts` | tam sayı ≥ 0 | 0 | Üretilmiş teslim sayısı |
| `proposal` | boolean | false | Teslim dosya önerisi içeriyor |
| `modules` | tam sayı ≥ 1 | 1 | Ayrı modül sayısı |
| `test` | null veya `{ status, trusted }` | null | `testEvidence` durumu: passed, failed, stale, empty |
| `testable` | boolean | false | Proje testi var ama sahibin onayını bekliyor |
| `failures` | tam sayı ≥ 0 | 0 | Aynı teslim hattında art arda başarısız kontrol |
| `uncertain`, `disagreement` | boolean | false | Açık belirsizlik, çözülmemiş yöntem ayrılığı |
| `review` | null, pass, revise, uncertain, unavailable, stale | null | `qualityVerdict` |
| `specialist`, `council` | boolean | false | Uzmana danışıldı, kurul toplandı |
| `callsLeft` | tam sayı ≥ 0 | 0 | Tavana kalan çağrı |
| `quota` | ok, low, blocked, unknown | unknown | Adıma uygun hesapların özeti |
| `strict` | boolean | false | Güncel ölçüm şartı |
| `tokensLeft` | sayı ≥ 0 veya null | null | Kalan token bütçesi. null bilinmiyor demektir |
| `estimate` | `{ [adım]: { calls, low, high } }` | `{}` | Güvenli tam sayılar, `0 < low ≤ high`. Geçersiz kayıt yok sayılır |

Kanıt tanımları:

- **geçti** = `test.status === 'passed'` ve `test.trusted === true`
- **kaldı** = (`test.status === 'failed'` ve `test.trusted === true`) veya `review === 'revise'`
- stale, empty veya güvenilmeyen test kanıt değildir. Ne geçti ne kaldı.
- **denetim şart** = `risk` veya `explicit.review`

## Çıktı

```js
{ step, reason, wanted, required, verified, over, cost: { calls, tokens } }
```

| Alan | Anlam |
|---|---|
| `step` | keep, produce, fix, specialist, review, council, stop, wait, ask |
| `reason` | Aşağıdaki sabit kodlardan biri |
| `wanted` | wait veya ask bir adımı engellediyse o adım, yoksa null |
| `required` | Yalnızca `review` ve denetim şartken true (wanted için de aynı) |
| `verified` | Yalnızca stop ve (geçti veya `review === 'pass'`) iken true |
| `over` | Şart olan denetim token bütçesini aşarak sürüyor |
| `cost` | `wanted ?? step` adımının ek maliyeti |

Maliyet: çağrı adımları produce, fix, specialist, review, council. Geçerli tahmin varsa `{ calls, tokens: { low, high } }`. Tahmin yoksa `tokens: null` ve `calls` 1, kurulda `null`. **Bilinmeyen sıfır değildir.** Çağrı gerektirmeyen sonuçta `{ calls: 0, tokens: { low: 0, high: 0 } }`.

## Karar sırası

İlk uyan satır seçilir.

| # | Koşul | Adım · gerekçe |
|---|---|---|
| 1 | `explicit.team`, `vote` veya `plan` | keep · `user_choice` |
| 2 | `attempts === 0` | produce · `start_single` |
| 3 | kaldı, `failures ≤ 1` | fix · `fix_part` |
| 4 | kaldı, uzman yok | specialist · `repeat_failure` |
| 5 | kaldı, uzman var, kurul yok | council · `unresolved` |
| 6 | kaldı, ikisi de var | ask · `unresolved` |
| 7 | ayrılık, kurul yok, (`modules > 1` veya uzman var) | council · `method_split` |
| 8 | ayrılık, kurul yok, tek modül, uzman yok | specialist · `method_split` |
| 9 | ayrılık, kurul toplandı | ask · `method_split` |
| 10 | belirsizlik, uzman yok | specialist · `ambiguity` |
| 11 | belirsizlik, uzman var | ask · `ambiguity` |
| 12 | denetim şart, `review === 'pass'` | stop · `reviewed` |
| 13 | denetim şart, `review === 'uncertain'` | ask · `review_uncertain` |
| 14 | denetim şart, diğer | review · `review_floor` |
| 15 | geçti | stop · `checks_passed` |
| 16 | `review === 'pass'` | stop · `reviewed` |
| 17 | `planned === 'solo'` | stop · `baseline_solo` |
| 18 | `testable` | ask · `test_permission` |
| 19 | `review` null veya stale | review · `no_evidence` |
| 20 | diğer | ask · `no_evidence` |

`explicit.solo` denetim şartını kaldırmaz. Uzman veya kurul seçilirse sonuç `ask · user_solo` olur ve `wanted` o adımı gösterir. Bu kontrol bütçe kapısından önce yapılır.

## Bütçe kapısı

Seçilen adım çağrı gerektiriyorsa sırayla uygulanır. Engellenen adım `wanted` içinde kalır. Gereken çağrı `cost.calls`, kurulda bilinmiyorsa 2 kabul edilir.

| # | Koşul | Şart olan adım | Diğer adım |
|---|---|---|---|
| a | `quota === 'blocked'` | wait · `quota` | wait · `quota` |
| b | `strict` ve `quota === 'unknown'` | wait · `unmeasured` | wait · `unmeasured` |
| c | `callsLeft` yetmiyor | wait · `no_calls` | ask · `no_calls` |
| d | `quota === 'low'` | wait · `reserve` | ask · `reserve` |
| e | tahmin `high > tokensLeft` | adım sürer, `over: true` | ask · `budget` |

**Geçici karar (sahip onayı bekliyor):** yüksek risk, test geçmiş, kota düşük ise sonuç `wait · reserve`, `wanted: review`, `verified: false`. Taslak sahibe "bağımsız denetim bekliyor" olarak gösterilebilir, onaylanmış sayılmaz.

## Sağlanacak özellikler

- Saf fonksiyon. Girdiyi değiştirmez, saat, rastgelelik, disk, ağ kullanmaz. Aynı girdi aynı çıktıyı verir.
- Çıktı yalnızca yukarıdaki alanları ve sabit kodları içerir. Girdideki serbest metin çıktıya geçmez.
- `verified: true` yalnızca tanımdaki iki kanıtla oluşur. wait ve ask hiçbir zaman onay değildir.
- Denetim şartken `stop` yalnızca `review === 'pass'` ile mümkündür.

## Kabul ve deney

1. Açık testler `apps/office/tests/next-step.case.mjs`. Uygulamadan önce yazıldı.
2. Ayrı değerlendirme kümesi depo dışında tutulur ve uygulayan modele gösterilmez. SHA-256: `2314726c08b7efdfb3834f221bd155bdbb86e620c59c8a4ea5d2e682ac667360`.
3. Çevrimdışı deneme `apps/office/tests/next-step-trial.mjs`: senaryo yürüyüşleri, başlangıç planına göre çağrı ve token farkı. **Sayaç ölçümü değil, karşı-olgusal tahmindir** ve öyle etiketlenir.
4. Canlı karşılaştırma sahibin açık isteğiyle yapılır. Eşik: ayrı örneklerde en az %95 doğruluk, sıfır yeni kritik hata, kabul başına tek modelin en çok iki katı token. Başarısız denemeler ve denetimler maliyete girer, eksik sayaçlar ayrı gösterilir.

## Pilot kaydından görülen

24 denemelik CSV'de 5. görevin 169.424 tokenı: plan 9.433, Neon kolu 50.490, GLM kolu 9.844, geçersiz birleştirme 19.641, geçerli birleştirme 12.938, Carbon denetimi 67.078. Denetim ve tek bir kol toplamın %69'u. İkisinde de düşünme tokenı baskın (39.805 ve 25.319). Düşünme düzeyi ve denetime giden bağlam, ekip büyüklüğünden ayrı bir tasarruf başlığıdır.

## Sonuç · 21 Aralık 2026

| Kontrol | Sonuç |
|---|---|
| Açık testler | 18 / 18 |
| Ayrı değerlendirme (mühür doğrulandı) | 7 / 7, 5,9 milyon girdi birleşiminde kural ihlali yok |
| Ofis test takımı | 420 / 420 (önce 402) |
| Tahmin matrisi, çevrimdışı kılavuz, `git diff --check` | temiz |
| Electron açılış denemesi | çalıştırılmadı, fonksiyon uygulamaya bağlı değil |

Opus `lib/next-step.mjs` (153 satır) ve `tests/next-step-trial.mjs` dosyalarını yazdı, test ve sözleşmeye dokunmadı. Fable kodu karar tablosunun 20 satırı ve bütçe kapısının 5 satırıyla tek tek karşılaştırdı, sapma yok. Opus'un iki yorumu kabul edildi: `tokensLeft` sonlu ve ≥ 0 herhangi bir sayı, tahmin kaydında `calls ≥ 1`.

Çevrimdışı deneme, **sayaç ölçümü değil karşı-olgusal tahmin**:

| Senaryo | Plan çağrısı | Yeni çağrı |
|---|---:|---:|
| Düşük risk, test ilk seferde geçti | 2 | 1 |
| Düşük risk, bir hata, sonra geçti | 2 | 2 |
| Yüksek risk, test ve denetim geçti | 2 | 2 |
| Yüksek risk, denetim bir düzeltme istedi | 2 | 4 |
| Yinelenen hata, kurula kadar | 5 | 3 + kurul (bilinmiyor) |
| Test yok, ikili plan | 2 | 2 |
| Test var, sahip onayı bekliyor | 2 | 1, sonra sorar |
| Yüksek risk, kota düşük | 2 | 1, denetim bekler |

Kazanç yalnızca **güvenilir yerel test** olduğunda doğuyor. Sıradaki darboğaz bu yüzden fonksiyon değil, testin ne zaman güvenilir sayılacağı ve sahibin onayı olmadan hangi kontrollerin çalışabileceği.

### Sahibin kararını bekleyenler

1. Proje başına bir kez verilen izinle yerel kontroller (sözdizimi, tip, birim test, derleme) sonraki işlerde sorulmadan çalışsın mı?
2. Yüksek risk ve düşük kota: iş denetimi bekler ve onaylanmaz. Bu geçici karar kalıcı olsun mu?
3. Önizlemeye bağlama: Akıllı mod önizlemesinde "sonraki adım" satırı gösterilsin mi (çağrı yok, kota ayrılmaz)?
