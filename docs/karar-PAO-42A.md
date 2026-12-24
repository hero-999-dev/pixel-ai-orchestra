# Pixel AI Orchestra · Tek Opus ve ekip ölçümü PAO-42A

23 Aralık 2026 · Sahip onayı: "aynı işleri tek Opus'la ve ekiple yeniden ölçmek" → "evet".

## Yöntem

- Altı yeni iş: iki test yazma, iki hata düzeltme, iki yeni modül işi. İstekler, gizli testler ve bozuk kopyalar sonuçlardan önce sabitlendi (gorevler.json sha256 935e9ec1…).
- Gizli testler önce doğrulandı: referans çözümler 209/209 geçti, hatalı asıl kodlar kaldı, denetim testleri 27/27 bozuk kopyayı yakaladı.
- Tek kol: Opus 5.6, orta düşünme, ayrı ölçüm projesi. Ekip kolu: ai-orchestra projesi, sahibin gerçek ayarları (lider, otomatik devir, yerel testler açık). İşler sırayla, kol sırası değiştirilerek çalıştı. Önceki konuşma taşınmadı.
- Token = giriş (önbellek dahil) + çıkış. Süre = çağrıların etkin süresi.

## Sonuç

| İş | Tek Opus | Ekip | Oran | Ekipte yazar / denetçi |
|---|---:|---:|---:|---|
| 1 test yazma | 72.176 | 114.292 | 1,6 | GLM / Grok |
| 2 test yazma | 51.164 | 42.769 | 0,8 | GLM / Grok |
| 3 hata düzeltme | 47.535 | 37.888 | 0,8 | Opus / GLM |
| 4 hata düzeltme | 46.636 | 89.417 | 1,9 | GLM / Grok, sonra GLM düzeltmesi |
| 5 yeni modül | 50.404 | 160.552 | 3,2 | GLM / Grok |
| 6 iki yeni modül | 95.090 | 1.071.361 | 11,3 | GLM / Google Opus 5.5 |
| **Toplam** | **363.005** | **1.516.279** | **4,2** | |

| Ölçü | Tek Opus | Ekip |
|---|---:|---:|
| Önbellek dışı token | 94.963 | 268.212 (2,8 kat) |
| Claude aboneliğindeki Opus tokenı | 363.005 | 50.444 (%86 az) |
| Süre | 261 sn | 812 sn (3,1 kat) |
| Gizli test | 209/209 | 209/209 |
| Yakalanan bozuk kopya | 27/27 | 26/27 |

6. iş dışarıda bırakılırsa toplam 267.915'e karşı 444.918, 1,7 kat.

## Okuma

- Bu işlerde ekip daha kaliteli sonuç vermedi; tek Opus zaten tam puan aldı. Ekip Claude kotasını koruyor, toplam tüketimi ve süreyi artırıyor.
- Denetim bir gerçek hatayı yakaladı: 4. işte GLM taslağı Number.IsInteger yazmıştı, gizli testlerin 16'sı kalıyordu; Grok buldu, GLM düzeltti. Diğer beş denetim değişiklik getirmedi.
- Fazlanın ana kaynağı GLM'in uzun araçlı çalışması: 6. işte tek yazma çağrısı 1.033.442 token (964.096'sı önbellekten).
- 1. işte ekip testleri max varsayılanının değişmesini yakalamadı; denetçi de belirtmedi.
- Sonradan bakılan, puana katılmayan nokta: ekibin evaluate.mjs dosyası \r\n satır sonunda SyntaxError veriyor, tek Opus'unki kabul ediyor. Denetçi bunu belirsiz nokta olarak yazdı.

## Sınırlar

- Kol başına tek deneme, küçük ve kendi başına duran altı iş. Tek Opus tavana vurduğu için kalite farkı ölçülemez.
- Kollar ayrı projelerde çalıştı; ekip projesi daha büyük.
- Ölçülemeyen çağrı yok. İstekleri ve testleri Opus 5.6 hazırladı.
- 2. ve 3. işte yerel kontrol çalışmadı (checks none); nedeni araştırılmadı.

## Öneri

GLM yazar çağrısına adım ve token sınırı koymak; sınır aşılırsa işi bitirip denetime vermek. Sonra 5. ve 6. işi yinelemek.
