# Pixel AI Orchestra · Bozuk dosya denetime gitmez PAO-35A

22 Aralık 2026. Neden: otomatik devir açıkken yapılan wrap denemesi 168.328 token yerine 76.906 token tuttu, ama teslim edilen test dosyası çalışmadı. Tek tırnaklı başlıkların içinde kesme işareti vardı; denetçi hatayı buldu, yazar üç düzeltme gönderdi, uygulama yalnız sonuncusunu aldı.

## Kurallar

1. Bir yanıtta aynı dosyaya birden çok `find/replace` varsa her biri bir öncekinin sonucuna uygulanır.
2. Yanıtın son metninden sonra tam bir fazla kapanış ayracı (`]` ya da `}`) varsa o ayraç atılır. Kesik, eksik ayraçlı ya da başka biçimde bozuk yanıt yine reddedilir.
3. Canlı ekip işinde teslim edilen `.js .mjs .cjs .jsx` dosyaları denetimden ve yerel testten önce ücretsiz ayrıştırılır (`lib/syntax.mjs`, `@babel/parser`). İşten önce de ayrıştırılamayan dosya bu işin hatası sayılmaz.
4. Hata varsa yazara bir kez, yalnız bozuk dosyalar ve hata satırıyla düzeltme çağrısı gider (anahtar `syntax`). Denetim çağrısının yeri her zaman korunur; yer yoksa çağrı yapılmaz. Akıllı işte ayrılmış düzeltme çağrısı burada kullanılabilir. Başlamış çağrı durma ya da yeniden açılıştan sonra yinelenmez.
5. Dosya yine bozuksa, denetim düzeltmesinden sonra da, sahibe dosya ve satırla görünür uyarı çıkar.
6. Yerel test geçti diye denetim ancak şu durumda atlanır: test sayısı biliniyor; bütün teslim dosyaları uygulanmış ve eksiksiz; silinen ya da kaydedilmemiş değişiklik yok; test dosyası eklenmemiş ya da değiştirilmemiş; en az bir dosya belge değil. Eski koşullar (düşük risk vb.) ayrıca geçerlidir.

## Sınırlar

- TypeScript ve diğer diller ayrıştırılmaz. Söz dizimi doğru ama mantığı yanlış dosyayı bu kontrol yakalamaz.
- Ek model yalnız bozuk dosyada çağrılır.

## Durum

Testler 731/731, paket üretildi, kurulmadı. Neon altı kusur buldu, altısı da düzeltildi. Carbon'un ikinci incelemesi 15 dakikalık sınırda yanıtsız kesildi; düzeltmeleri ikinci bir model doğrulamadı.
