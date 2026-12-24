# Pixel AI Orchestra · Hafif işi hafif modele ver PAO-30B

22 Aralık 2026 · Sahip kararı: "Daha zayıf modelleri daha kolay işlere (test vb.) yönlendir. Maksadımız en güçlü modellerin limit tüketimini azaltmak, onlara destek çıkmak." Bu belge yalnız bu amaçla devir belgesindeki "yönlendirme kurallarını yeniden yazma" maddesinin önüne geçer. Dayanak: `docs/model-karsilastirma.html`.

## Kademeler (`lib/tiers.mjs`, yeni)

Anahtar `familyOf` sonucudur. Bilinmeyen model: kademe yok, etki 0.

| Kademe | Modeller |
|---|---|
| strong | claude-opus-5-6, claude-fable-5-2, gemini-4-neon, gpt-6.3-astra |
| mid | claude-opus-5-5, gemini-4-carbon, gemini-helium, gpt-6.2-sol, gpt-6.2-astra, gpt-6.1-terra |
| support | claude-sonnet-5-5, gemini-4-hydrogen, mistral-large-4-0-3, mistral-large-4, grok-4.7, glm-5-3, composer-2.5 |
| light | claude-haiku-5-5, gpt-6-luna |

## Kurallar

1. **Hafif iş.** `lightWork(text)` (`scope.mjs`) isteğin tamamı şu türlerden biriyse kodunu döndürür, değilse `null`: `tests` (test yazma/ekleme), `docs` (README, doküman, yorum satırı, değişiklik günlüğü), `summary` (özetleme), `translate` (çeviri), `format` (biçimleme, yazım hatası). TR ve EN. İş tek cümlelik tek emirdir: ikinci cümle, yeni satır, virgül ya da bağlaç (ve, sonra, ayrıca, -ip, after…) varsa hafif değildir; yalnız özet ve çeviride iki noktadan sonrası malzeme sayılır. Şüphede `null`: tanınan ifade metinden çıkarılınca geriye özellik, değişiklik, hata düzeltme ya da tasarım fiili kalıyorsa, metin 1500 karakterden uzunsa veya BIG eşleşiyorsa hafif değildir.
2. **Hafif sayılmayanlar.** Risk, inceleme isteği, açık ekip/paralel/tek model isteği, plan onayı, çok alanlı (squad/crew) iş ve revizyon hiçbir zaman hafif değildir. `benchmarks` kapalıysa hafif iş yoktur. Riskli işin revizyonu riskli kalır.
3. **Taşıma.** `assessTask` sonucu ve `safeScope` yalnız sabit kodu taşır (`work`). `decide` bunu `smart.work` olarak saklar. Metin taşınmaz. Tahmin (`forecast`) aynı kodla aynı dağıtımı gösterir.
4. **Hafif işte yazar.** Akıllı modda `smart.work` varsa `chat` ve `final` çağrıları yöneticiye sabitlenmez (`force` yok); `rank` kademeyi kullanarak seçer. Yönetici kendisi destek/hafif kademedeyse yönetici cezası (−22) uygulanmaz. Hazır destek/hafif model yoksa iş yine yöneticiye gidebilir. Devir (`autoHandoff`) kapalıysa bugünkü gibi yönetici yazar.
5. **Kademe puanı.** `rank` içinde yalnız: canlı iş, `job.smart` var, `rules.benchmarks !== false`, `force` yok. Puanlar (ağırlıkla çarpılmaz):

| Çağrı | strong | mid | support | light |
|---|---:|---:|---:|---:|
| Hafif iş yazımı; `vote` | −18 | −4 | +12 | +12, `tests` için −6 |
| Riskli işte `quality`, `review` | +10 | +6 | −8 | −20 |
| Risksiz `quality`, `review` | −6 | +8 | 0 | −14 |
| Diğer | 0 | 0 | 0 | 0 |

   Hafif işin denetimi "Risksiz" satırındadır. Bir kol (`branch`) başlığı ve özeti `lightWork` ise ve iş riskli değilse ilk satır geçerlidir.
6. **Üstünlük yok.** Kademe hazır olmayan hesabı hazır yapmaz; bağımsızlık (`exclude`), ücretli API sırası, kota yedeği ve açık seçim aynen kalır.
7. **Yükseltme.** Hafif işte güvenilir yerel test başarısızsa tek düzeltme çağrısını (`repair`) yönetici yapar: yönetici ekipte, açık, bu işte kapatılmamış, tam erişimli ve kotası hazırsa. Değilse bugünkü gibi yazar. Çağrı sayısı ve tavan değişmez.
8. **Görünürlük.** Rota satırındaki `why` sonuna, puan artıysa kısa neden eklenir (eksi puanda yazılmaz; satır seçilen modeli yanlış övmesin): "Hafif iş · güçlü model limiti korunuyor", "Riskli iş · güçlü denetçi", "Denetim · orta kademe yeter". `evidence` içine `tier` yazılır. Önizleme nedenlerine `light_work` ("Hafif iş, destek model yazar") eklenir. TR ve EN tam.
9. **Değişmeyen.** Akıllı olmayan projeler, deneme (demo) modu, tek koltuk sohbeti ve `next-step.mjs` aynıdır.
10. **Ölçüler.** `benchmarks.mjs`: claude-opus-5-6 için yalnız CursorBench 4.1 `max: 63.9` eklenir. Başka düzey uydurulmaz.

## Bitti sayılması

Her kural için test (`tests/tiers.case.mjs`). Eski test beklentisi yalnız bir kural gerektiriyorsa, kural numarası yazılarak değişir. Testler gerçek model çağırmaz.

## Canlı deneme · 22 Aralık 2026

Görev: verilen küçük fonksiyon için tek birim test dosyası (açıklama + kod bloğu, birkaç cümle). Birer deneme.

| | Token | Yazan | Denetleyen |
|---|---:|---|---|
| Ekip | 34.872 | Opus | GLM |
| Tek Opus | 99.150 | Opus | yok |

- **Hafif iş kuralı devreye girmedi.** İş "feature" sayıldı ve yöneticiye sabitlendi; kural 1'in dili bilerek dar (tek cümle, tek emir). Bir test görevinin doğal yazımı bu dile sığmıyor.
- Tek Opus daha çok harcadı, çünkü tam erişimle testleri çalıştırdı; ekip çalıştırmadı ve bunu bildirdi. İki sonuç eşdeğer iş değildir, oran tasarruf kanıtı sayılmaz.
