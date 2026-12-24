# Pixel AI Orchestra · Önce yerel kontrol PAO-22A

21 Aralık 2026 · Sahip kararı: "Proje başına bir kez izin verince yerel kontroller sonraki işlerde sorulmadan çalışsın." Sözleşme: Fable. Uygulama: Opus. Bağımsız inceleme: Claude dışı bir model.

Amaç: kalite kontrolünün token maliyetini düşürmek. Bilgisayarın ücretsiz yapabildiği kontrol önce çalışır; AI denetimi yalnız gerektiğinde çağrılır.

## Kurallar

1. **İzin.** Proje kuralı `autoTest` (boolean, varsayılan `false`). `normalizeRules` içinde doğrulanır, proje başına saklanır. Proje ayarlarında tek anahtar: "Yerel testleri sormadan çalıştır". Yalnız sahibi arayüzden açar; gelen kutusu ve çalışanlar değiştiremez.
2. **Ne çalışır.** Yalnız `testSpec(p.dir)` sonucundaki komut, mevcut `projectTest` ile. Başka komut, model önerisi komut, paket kurma yok. Süre sınırı, çıktı sınırı, gizleme (`redact`) aynen kalır.
3. **Ne zaman.** Canlı (`live`) işte, proje klasörü bağlıyken, `autoTest` açıkken, `testSpec` varken ve **bu iş proje klasöründe en az bir dosyayı gerçekten değiştirmişken** (uygulanmış dosya; tam erişimle yazılan dahil). Son teslimden (final / sohbet yanıtı) sonra, kalite aşamasından önce, iş başına en çok bir kez (+ 6. maddedeki tek yeniden koşu). Demo, önizleme/tahmin, smoke ve yalıtılmış kipte asla.
4. **Kayıt.** Sonuç mevcut `j.test` biçiminde tutulur (`revision`, `tracked`, `signature`, `count`, `empty`, `stale` aynı mantıkla) ve `auto: true` eklenir. Mevcut `test` olayı yazılır; metne " · Otomatik" eklenir. İş durdurulursa test de durur. Aynı projede aynı anda tek test kuralı korunur.
5. **Kanıt.** Güvenilir kanıt = uygulamanın kendi koşturduğu (elle ya da otomatik) test, `stale` değil, `empty` değil. Bayat, boş ya da çalıştırılamayan test kanıt değildir; ne geçti ne kaldı sayılır.
6. **Kaldıysa (güvenilir başarısız).** Kalite denetçisine gitmeden önce, yalnız teslimin yazarı bu işte **tam erişimle** çalıştıysa ve çağrı tavanında yer varsa: yazara **tek** düzeltme çağrısı yapılır. İstem yalnız şunları içerir: komut, çıkış kodu, test çıktısının son en çok 4000 karakteri, bu işin değiştirdiği dosya adları, "yalnız bu hatayı düzelt" talimatı. Tam dosya ya da bütün konuşma gönderilmez. Sonra test bir kez daha koşar. İkinci düzeltme yoktur. Çağrı tavana ve kullanım defterine olağan çağrı gibi yazılır; onay, yeniden deneme, kota ve tek yazar kilidi kuralları değişmez.
7. **Denetimi atlama (yalnız Akıllı mod).** Kalite aşaması şu koşulların **hepsi** sağlanırsa çağrılmaz: iş akıllı modda; `nextStep` gerçek kanıtla çağrıldığında sonuç `stop · checks_passed`; sahibi elle denetim istememiş (`qualityPending` yok). `nextStep` girdisi: `risk` ve `explicit` işin `smart` kaydından (`previewStep` ile aynı eşleme), `attempts: 1`, `test: { status, trusted }` 5. maddeye göre, `review: null`. Atlanınca not olayı: "Yerel test geçti · denetim çağrısı yapılmadı". `j.quality` uydurulmaz; teslim "denetlendi" olarak işaretlenmez.
8. **Atlanmayan durumlar.** Risk varsa, açık inceleme istenmişse, test kaldıysa, bayat/boşsa, hiç koşmadıysa ya da akıllı mod kapalıysa kalite aşaması bugünkü kurallarla aynen çalışır. Akıllı mod kapalıyken otomatik test yalnız koşar ve sonucu denetçinin istemine (mevcut `test` alanı) girer.
9. **Eksik kanıt onay değildir.** Test çalıştırılamazsa (çalıştırıcı yok, zaman aşımı, hata) iş bloke olmaz; kanıt yok sayılır ve akış bugünkü gibi sürer.
10. **Ölçüm.** İşe `j.checks = { auto, status, repaired, skippedQuality }` yazılır (yalnız sabit kodlar/boolean). İleride Verimlilik ekranı bunu okuyacak; bu görevde ekran yok.
11. **Dokunulmayanlar.** `lib/next-step.mjs`, tahmin, oylama, onay, yeniden deneme ve denetim kayıt kuralları; öneri dosyaları otomatik uygulanmaz; elle "Testi çalıştır" düğmesi aynen kalır.

## Kabul

- Her kural için test (gerçek model ve gerçek test süreci yok; `options.test` ve sahte çalışanlar).
- En az: izin kapalı → test yok; dosya değişmedi → test yok; düşük risk + geçti → kalite çağrısı yok ve not var; yüksek risk + geçti → kalite çağrılır; kaldı + tam erişim → tek düzeltme, tek yeniden test; kaldı + tam erişim yok → düzeltme yok, kalite çağrılır; bayat/boş → atlama yok; demo/önizleme → test yok; çağrı tavanı doluyken düzeltme yok.
- TR ve EN metinler tam.

## Sonuç

- Uygulayan: Opus (uygulama içinden, gelen kutusu işi PAO-22A). Bağımsız inceleme: Neon (PAO-22A inceleme). Düzeltme: Opus (PAO-22B). ChatGPT modeli kullanılmadı.
- İnceleme 8 bulgu verdi (2 yüksek, 3 orta, 3 düşük); yönetici altısını koda karşı doğruladı, B-3 ve B-5'i uygulayan testle doğruladı. Hepsi düzeltildi:
  - B-1/B-3: iş başında `j.checkBase` (package.json özeti, test türü, test komutu); her otomatik koşudan önce diskle karşılaştırma. Fark ya da bilinmeyen başlangıç → test çalışmaz, `skipped`, denetim atlanmaz.
  - B-2: çıkış 0 ve sayılan test 0 → `empty`, kanıt değil.
  - B-4: düzeltme çağrısı yazıp hata verirse sonuç `stale`.
  - B-5: denetimi atlama kararından önce bayatlık diskten yeniden okunur; ayrıca `checks.status === 'passed'` şartı.
  - B-6: devam yolunda `repaired` eşitlenir. B-7: sohbet işinde denetim için yer ayrılmaz. B-8: düzeltme sırasında aşama `repair`; atlama notu yinelenmez.
- Sözleşmeden okuma farkları (kabul edildi): package.json'u değiştiren işte otomatik test yok; Python'da imza yerine komut karşılaştırması; bu sürümden önce başlayıp teslimden sonra süren işlerde otomatik test yok.
- Yönetici doğrulaması: `office:build` + `office:test` 518/518; ayrı tutulan next-step testleri geçti; `lib/next-step.mjs` değişmedi.
- Doğrulanmayan: gerçek model ile düzeltme çağrısı, gerçek yeniden başlatma, ayar anahtarının ve "Test düzeltmesi" başlığının ekrandaki görünümü.

### Aynı turda: Mistral koltuklarında düşünme düzeyi

- `levelsFor('mistral', model)`: GLM için low/high/max, Mistral modelleri için low/medium/high, tanınmayan model için low/high. Değerler 21 Aralık 2026'da Vibe CLI ile tek tek denenerek ölçüldü; diğerlerini sağlayıcı reddediyor.
- Seçilen düzey üç erişim düzeyinde de `--thinking` ile gider; "Varsayılan" bayrak göndermez, CLI'ın kendi ayarı geçerli olur.
