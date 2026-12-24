# Pixel AI Orchestra · Lider kararı PAO-36A

22 Aralık 2026 · Sahip isteği: "Bir yüksek AI (lider) isteği okuyup, harekete geçmeden önce kimlerin neler yapacağına karar verebilir; mesela hafifse karar verir."

## Neden
Kelime kuralları kapalı bir liste. 12 gerçek karar denemesinde Opus 5.6 (düşük düzey) 11 kez beklenen etiketi verdi; kelime kuralları dört hafif isteğin hiçbirini tanımadı. Karar başına yaklaşık 4.640 token, 2-3 saniye.

## Kurallar
1. Ayar: `rules.leader`, varsayılan kapalı. Yalnız akıllı ve canlı işte.
2. Lider, projenin yöneticisidir. Güçlü ya da orta kademe olmalıdır. Yönetici hazır değilse lider sorulmaz, iş beklemez.
3. Sorulmaz: doğrudan sohbet, CLI koltuğu, düzeltme işi, plan onayı, açık ekip/tek model/inceleme isteği, çok kollu iş, kelime kuralının zaten hafif ya da riskli bulduğu iş, otomatik devir veya görev türüne göre seçim kapalıyken, çağrı tavanı 5'ten küçükken, iki ayrı model yokken.
4. Lider yalnız isteği, dosya adlarını, önceki isteğin başını ve hazır koltukları (kademe, kalan kota) görür. Dosya içeriği gitmez. Dosya okuyamaz, yazamaz. En çok 90 saniye, tek deneme.
5. Ücretli API koltuğu önerilmez. Yöneticinin tam erişimi varsa yalnız tam erişimli koltuklar önerilir.
6. Karar: `light`, `normal`, `risky`; yazar, denetçi, yazara en çok 40 kelimelik not.
   - light: güçlü yazar kabul edilmez; yazar yoksa bugünkü hafif iş sıralaması seçer.
   - normal: seçilen yazar yazar. Güçlü değilse iş denetimli olur.
   - risky: yalnız güçlü yazar, yoksa yönetici. İş denetimli olur.
7. Lider denetimi kaldıramaz, kelime kuralının bulduğu riski silemez. Denetim yalnız bugünkü yerel test kuralıyla atlanır.
8. Denetçi önerisi yalnız tercihtir; bağımsızlık kuralları önce gelir. Risksiz işte güçlü denetçi önerisi kullanılmaz.
9. Yazarın notu isteğin yerine geçmez. İstek ile çelişirse istek geçerlidir.
10. Bütçe: cevap gelirse beklenen +1, tavan +1. Gönderilip başarısız olursa yalnız tavan +1. Gönderilmediyse değişmez.
11. Hata, süre aşımı ya da bozuk yanıt işi durdurmaz; olağan kurallar sürer. Durdurma ve iptal hemen uygulanır.
12. Karar kaydedilir. Yeniden başlatmada ikinci kez sorulmaz.
13. Tahmin ekranı lideri çağırmaz, "önce lider karar verir" diye yazar.
14. Lider çağrısı analizde planlama grubunda sayılır.

## İnceleme sonrası (Neon)

- Liderin `setup` ya da `model` hatası yöneticiyi işin kalanında kapatmaz. `auth` ve `billing` kapatır, çünkü bağlantının tamamı çalışmıyordur.
- Güçlü yazar yerine başka koltuk teslim ettiyse: olağan işe denetim eklenir; riskli işte devir önce güçlü koltuklara gider.
- Not 40 kelimede kesilir. Ücretli ya da hazır olmayan yönetici için tahmin ekranı liderden söz etmez.

## İkinci inceleme sonrası (Carbon)

- Riskli işte devir yalnız hazır güçlü koltuklara, yoksa yöneticiye gider. İkisi de yoksa hazır olan yazar; denetim kalır.
- Yerel test onarımını yönetici yalnız hafif işte yapar; diğer işlerde yazar kendi işini onarır.
- Sonradan eklenen denetim, sahibin verdiği ek çağrı hakkını geri almaz. Hak bitmişse denetim "yapılamadı" diye görünür.
- Tahmin ekranı, hazır ikinci bir model yoksa liderden söz etmez.

## Kurulum ve ölçüm (22 Aralık 2026)

Kuruldu; `ai-orchestra` projesinde lider açık. Aynı sürümde üç iş, kol başına birer deneme. İstekler ve gizli puanlama sonuçlardan önce sabitlendi. Token toplamlarına önbellek dahildir.

| İş | Tek Opus | Ekip, lider kapalı | Ekip, lider açık |
|---|---:|---:|---:|
| Test yazma (lider: hafif, yazar GLM) | 95.630 | 88.702 | 36.439 |
| Hata düzeltme (kelime kuralı riskli dedi, lidere sorulmadı) | 21.805 | 37.327 | 30.163 |
| İki modül (lider: olağan, yazar Sonnet) | 25.190 | 79.619 | 79.524 |
| Toplam | 142.625 | 205.648 | 146.126 |
| Bunun Opus 5.6 payı | 142.625 | 150.144 | 32.367 |

- Kalite: düzeltme 8/8 ve modüller 81/81, üç kolda da. Test yazmada yakalanan bozma: tek Opus 12/12, lider kapalı 12/12, lider açık 11/12 (kaçan: max < 1 yerine max < 0). İki kolda bir bozma sonsuz döngüyle zaman aşımına uğradı; yakalandı sayıldı.
- İkinci işteki fark liderden değil, farklı denetçi seçiminden gelir.
- Lider açıkken modüllerin ilk taslağı gizli testleri zaten geçiyordu; denetim ve düzeltme turu 47.053 token harcadı, ölçülen puanı değiştirmedi. Denetçinin bulguları yine de uç durumlar için gerçek olabilir.
- Lider kapalıyken GLM, Opus taslağında dosyanın yüklenmesini engelleyen bir regex hatası bildirdi. Bulgu yanlıştı: taslak sonradan çalıştırıldı, yüklendi ve doğru sonuç verdi. 26.004 token'lık düzeltme çağrısı hiçbir şeyi değiştirmedi.
- Sınır: üç iş, birer deneme. Genel sonuç değildir.
