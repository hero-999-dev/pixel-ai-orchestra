# Pixel AI Orchestra · Devir teslim kaydı PAO-21A

21 Aralık 2026 · `ai-orchestra` · [İki modelin okuduğu görev devri](../HANDOVER-FABLE-OPUS.md)

**Fable ve Opus devri aldı.** Fable’ın karar önerisi ikinci mesajda Opus’a iletildi. Her iki yanıt da uygulamanın aynı projesinde ayrı canlı sohbetler olarak kayıtlı. Bu aşamada karar taslağı hazırlandı. Uygulama kodu değişmedi ve yeni karşılaştırma henüz çalıştırılmadı.

| Sorumlu | Yerel saat (UTC+1) | Görev | Ölçülen token | Belgeden doğruladığı bilgi |
|---|---|---|---:|---|
| Fable 5.2 Medium | 03:12:12–03:12:24 | `66666666` | 11.448 | PAO-21A ve üç eksik ölçüm |
| Opus 5.5 Medium | 03:13:17–03:13:28 | `77777777` | 9.870 | PAO-21A, tek model 23.625 ve ekip en az 169.424 token |

İki Claude Code çağrısında toplam **21.318 token** ölçüldü. İki çağrı da ilk denemede yanıt verdi. Otomatik devir ve ücretli API geçişi kapalıydı. Bu çağrılar önceki 24 denemelik pilotun dışındadır. Her iki kayıttaki tek kaynağın metni ve SHA-256 değeri devir dosyasıyla birebir eşleşti.

## Fable’ın karar önerisi

| Durum | Önerilen adım |
|---|---|
| Düşük risk | Tek üreticiyle başla. İzinli yerel kontroller yeterliyse ve geçerse dur. |
| Tek dosya | Sorunlu parçayı yazara geri ver. Hata tekrarlanırsa veya açık belirsizlik varsa uzman çağır. |
| Çok modül | Tek üreticiyle başla. Yöntem ayrılığı çözülemezse kurulu değerlendir. |
| Yüksek risk | Bağımsız denetimi koru. Eksik kanıtla onay verme. |

Kullanıcının açık model, oylama, inceleme ve plan onayı tercihleri öncelikli. Fable’ın önerdiği deney eşiği ayrı örneklerde en az %95 doğruluk, sıfır yeni kritik hata ve kabul başına tek modelin en çok iki katı token. Bu eşikler henüz sınanmadı.

## Opus’un uygulama taslağı

Önerilen `apps/office/lib/next-step.mjs` modülü çağrı yapmadan ve kota ayırmadan bir sonraki adımı, gerekçesini ve ek maliyet aralığını hesaplayacak. Risk, test kanıtı, tekrarlayan hata, belirsizlik, modül sayısı, yöntem ayrılığı, denetim gereği, kullanıcı tercihi ve bütçe birlikte değerlendirilecek.

İlk sınır örneğinde yerel testler geçmiş, risk yüksek ve kota düşük. Opus bağımsız denetimin gerekli kalmasını önerdi. Denetim için yeterli hak yoksa onay vermeden bekleme durumunun nasıl gösterileceği netleştirilmeli.

## İlk ortak çalışma

1. **Fable** karar tablosunu ve açık testleri sabitler. Bağımsız son değerlendirme örneklerini ayrı tutar.
2. **Opus** mevcut akışı değiştirmeden çevrimdışı bir deneme hazırlar. Fable’a değişiklik özetini, çalıştırılmış test sonuçlarını, çağrı dökümünü, kabul başına tokenı ve bilinen açıkları verir.
3. **Fable** iki yöntemi aynı koşullarda değerlendirir. Başarısız denemeler ve denetimler hesaba girer. Eksik sayaçlar ayrıca raporlanır.

Teslim anındaki dosyanın SHA-256 değeri `4537fb4f345db8a60a0ec5fe48ce3c39399441f4d88f5a455ea7b61e751fb036`.
