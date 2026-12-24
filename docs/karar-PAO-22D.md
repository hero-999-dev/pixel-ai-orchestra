# Pixel AI Orchestra · Verimlilik ölçümü PAO-22D

21 Aralık 2026 · Vizyon belgesi madde 5 ("AI'lerin gerçek katkısını ölçelim"). Yönetici: Fable. Uygulayan: Opus. Bağımsız inceleme: Neon.

## Mevcut durum

"Kullanım analizi" içinde "Çalışma verimi" ve "Kalite kontrolü" kartları, ayrıca "Ekip performansı" penceresi zaten var (`lib/efficiency.mjs`, `lib/performance.mjs`). Yeni ekran açılmaz; eksik ölçümler bunlara eklenir.

## Kurallar

1. **Yerel kontrol kartı.** "Kullanım analizi"nde, "Kalite kontrolü" kartının yanında "Yerel kontrol" kartı: seçili dönem ve filtrede otomatik test koşan iş sayısı; ilk koşuda geçen; düzeltme çağrısıyla geçen; kalan; kanıt sayılmayan (stale, empty, error, skipped ayrı ayrı değil, tek "kanıt yok" sayısı); denetim çağrısı atlanan iş sayısı.
2. **Kaynak yalnız `j.checks`.** `{ auto, status, repaired, skippedQuality }`. Test çıktısı, komut, dosya adı, istek metni analize ya da CSV'ye girmez.
3. **Kazanç uydurulmaz.** "Atlanan denetim" yalnız sayı olarak gösterilir. Token karşılığı yalnız aynı dönem ve filtrede ölçülmüş (`meter.source === 'reported'`) en az 3 denetim çağrısı varsa, onların ortancası × atlanan sayı olarak ve "tahmini" etiketiyle verilir; yoksa "Ölçüm yok".
4. **İlk seferde başarı.** "Ekip performansı"nda her rota için: teslim ettiği işlerden kaçı düzeltme çağrısı, yeniden çalışma ve "Düzeltme gerekiyor" kararı olmadan kabul edildi. Payda 3'ten azsa oran yerine sayılar gösterilir.
5. **Kabul edilen iş başına token.** Aynı pencerede rota başına: o rotanın ölçülmüş tokenleri / kabul edilen teslim sayısı. Ölçülmemiş çağrı varsa sayı "en az" diye işaretlenir; kabul edilen teslim yoksa gösterilmez. Bilinmeyen kullanım sıfır sayılmaz.
6. **Prova ayrı.** Prova (demo) işleri canlı sayılara karışmaz; mevcut Canlı/Prova ayrımı geçerli.
7. **Yönlendirmeye etkisi yok.** Bu turda hiçbir ölçüm görev dağıtımını, tahmini, oylamayı ya da onayı değiştirmez. Yalnız gösterim ve CSV.
8. **Dokunulmayanlar.** `lib/next-step.mjs`, PAO-22A akışı (`localCheck`, `skipsQuality`), mevcut kartların sayıları.
9. **Metinler** TR ve EN tam. Yeni görsel yok; mevcut kart ve tablo bileşenleri.
10. **Testler** gerçek model çağırmaz: her kural için en az bir test; eski kayıtlarda `j.checks` yokken kart boş durumunu gösterir, hata vermez.

## Sonuç

- Uygulayan: Opus (PAO-22D). Bağımsız inceleme: Neon. Düzeltme: Opus (PAO-22E). Hepsi uygulama içinden; ChatGPT modeli kullanılmadı.
- İnceleme 2 yüksek, 5 orta, 3 düşük bulgu verdi; yönetici 3.1, 4.1 ve 5.1'i koda karşı doğruladı. Kararlar:
  - Yeniden çalışma yalnız teslim edenin kendi sürümü uygulanmadıysa sayılır; dal → final birleştirmesi yeniden çalışma değildir.
  - Kayıtlı bir düzeltme çağrısı (başarısız da olsa) ya da kalan yerel test ilk seferde başarıyı düşürür. `j.checks`'e alan eklenmedi.
  - Sahibi karar vermemiş işler paydaya girmez. Sonradan düzeltme işi açılan teslim "kabul edilen" sayılmaz; tokenleri payda kalır.
  - Düzeltme çağrılarının tokenleri "kabul edilen iş başına token"a girer; ölçülmemişse "en az". Yönlendirme puanı değişmedi (testli).
  - Tahmin tabanı: yalnız başarılı ve tokeni sıfırdan büyük ölçülmüş denetim çağrıları. Süren çağrı sayılmaz.
  - Eski kayıtlar: açılış başına en çok 200 satır, kaldığı yer işaretli, 31 gün penceresi başlangıç ya da bitişe göre. Daha eski işler kartta görünmez.
- Uygulayan iki test girdisine `reopened: 1` ekledi (4.3 kararının gereği); beklenen değerler değişmedi. Kabul edildi.
- Yönetici doğrulaması: `office:build` + `office:test` 546/546; ayrı tutulan next-step testleri geçti; paket derlendi.
- Doğrulanmayan: kartın ve yeni satırların ekrandaki görünümü, büyük veritabanında açılış süresi, gerçek model ile tam akış.
