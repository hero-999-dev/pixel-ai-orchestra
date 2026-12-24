# Pixel AI Orchestra · Fable ve Opus’a devir

21 Aralık 2026 · Windows x64 · Başlangıç sürümü **0.4.0** · Devir kaydı **PAO-21A**

**Öncelik, kullanıcı tarafından kabul edilen iş başına harcanan tokenı ve süreyi azaltırken kaliteyi korumak.** Kullanıcı bundan sonraki çalışmayı Fable ve Opus’a devretti. İlk ortak iş, aynı istek için tek modelle başlama ve gerektiğinde uzman ekleme kararını sınayan küçük bir deney tasarlamak.

## Sorumlular

| Sorumlu | İlk teslim | Diğerine devredeceği bilgi |
|---|---|---|
| **Fable 5.2 Medium** · karar politikası ve bağımsız değerlendirme | Her görev sınıfında ne zaman devam edileceğini, ne zaman durulacağını ve hangi kanıtın ekip gerektirdiğini gösteren karar tablosu. Yeni test vakaları ile kabul ölçütlerini uygulamadan önce sabitle. | Opus’a girdileri, çıktı sözleşmesini, bütçe kurallarını ve açık testleri ver. Ayrı değerlendirme örneklerini karşılaştırma sonuna kadar sakla. |
| **Opus 5.5 Medium** · uygulama ve entegrasyon | Mevcut yürütücüyü kullanarak önce çevrimdışı bir karşılaştırma üret. Hangi aşamanın hangi gerekçeyle eklendiğini ve kaç çağrıya mal olduğunu kaydet. | Fable’a değişiklik özeti, çalıştırılmış test sonuçları, çağrı dökümü ve bilinen açıkları ver. Kendi değişikliğine bağımsız onay verme. |

İkisi de Claude Code üzerinden aynı aboneliği kullanıyor. İki koltuk için iki ayrı kota varsayma. Ortak kararları proje hafızasına yalnızca kullanıcı onayıyla kaydet. Paylaşıma açık notları çağrı öncesi tekrar doğrula. İki model aynı dosyayı eşzamanlı düzenlemesin.

## Neden bu çalışma gerekiyor?

20 Aralık’ta kurulu uygulamanın `Akilli-Ofis` pilotunda aynı yöneticiye aynı istek ve proje notu verildi. İlk üretilen kodlar önceden hazırlanmış 61 Türkçe ve İngilizce örnekte karşılaştırıldı.

| Yöntem | Doğru | Deneme | Ölçülen token | Etkin süre |
|---|---:|---:|---:|---:|
| 4. görev · yalnız Opus | 53/61 | 1 | 23.625 | 3 dk 05 sn |
| 5. görev · Opus yönetiminde ekip | 56/61 | 7 | en az 169.424 | 12 dk 37 sn |

- Ekibin net katkısı üç doğru örnek oldu. Ölçülen tüketim **en az 7,17 kat**, etkin süre **4,09 kat**. Aynı görevdeki bu farkı genel model sıralaması olarak kullanma.
- Ekipte ilk birleştirme geçersizdi ve 19.641 token tüketti. Cursor üzerinden denenen Grok ölçüm vermedi. Kaydedilmiş iki iş kolu korunarak birleştirmeye devam edildi. Güncelleme arası etkin süreye girmedi. Son Carbon denetimi 67.078 token kullandı.
- On pilot görevinde 24 denemenin 20’si geçerli yanıt verdi. 21 sayaçta 521.692 token ölçüldü. Üç denemede token sayısı bilinmiyor. Beş denetim 202.910 token kullandı ve dördü düzeltme istedi. **%38,9 bütün pilotun denetim payıdır.** Bir denetçinin görüşü, çalıştırılan test veya kullanıcı kabulü yerine geçmez.
- Düzeltilen sürüm 61/61 dil örneğini, 288 politika vakasını, 12 denetçi örneğini ve son canlı görevden gelen 9 örneği geçti. Bu vakalar artık regresyon testidir. İlk iki ham çözümü yeni sürümle karşılaştırırken aynı bilgi ve test koşullarını sağla.

## Önce mevcut yapıyı koru

Depo `ai-orchestra`. Asıl uygulama `apps/office`. Git tabanı devir anında `01a4720`. Çalışan özelliklerin önemli bölümü henüz Git’e eklenmemiş dosyalarda. Başlamadan önce `git status --short` ile incele ve yerel değişiklikleri koru. Yalnızca son commit üzerinden devam etmek çalışan ofisi kaybettirir.

| Mevcut özellik | Önce incelenecek dosyalar, `apps/office` altında |
|---|---|
| Türkçe ve İngilizce niyet, risk, kol ve oy sayısı, tek model, ikili, küçük ekip, tam ekip | `lib/coordination.mjs`, `lib/scope.mjs`, `lib/strategy.mjs`, `lib/smart.mjs` |
| Tahmin, kota, yenilenme, rol ve model seçimi | `lib/forecast.mjs`, `lib/capacity.mjs`, `lib/pace.mjs`, `lib/benchmarks.mjs`, `lib/call-estimates.mjs` |
| Çalıştırma, kayıtlı aşamadan devam, gönderilen bağlam, denetim | `lib/controller.mjs`, `lib/workflow.mjs`, `lib/protocol.mjs`, `lib/quality.mjs`, `lib/response-shape.mjs` |
| Öğrenme, proje notları ve ölçüm | `lib/performance.mjs`, `lib/track.mjs`, `lib/project-notes.mjs`, `lib/ledger.mjs`, `lib/efficiency.mjs`, `lib/analytics.mjs` |
| Kullanıcıya gösterilen karar ve sonuç | `renderer/smart.jsx`, `renderer/forecast.jsx`, `renderer/analytics.jsx`, `renderer/person.jsx`, `lib/en.mjs`, `guide/topics.mjs` |

Akıllı mod bugün işin başında ekip büyüklüğünü seçiyor. Önerilen sonraki adım, **üretilen sonuca bakarak** gerektiğinde ek uzman çağırmak. Var olan tahmin, onay, oylama, tekrar deneme ve bağımsız denetim kurallarını yeniden yazma.

## İlk iş paketi

1. **Fable** önce düşük riskli kısa yanıt, tek dosyalık düzenleme, çok modüllü çalışma ve yüksek riskli değişiklik için birer karar satırı yazsın. Kullanıcının açık model, oylama, inceleme veya plan onayı tercihi önceliklidir.
2. **Opus** mevcut akışa dokunmadan, önerilen bir sonraki adımı hesaplayan saf bir fonksiyon ve çevrimdışı deneme eklesin. Girdiler risk, eldeki test kanıtı, bağımsız kontrol gereği, kalan çağrı hakkı, kota ve tahmini token aralığı olsun. Çıktı seçilen adım, gerekçe ve tahmini ek maliyeti içersin. Önizleme çağrı yapmasın ve kota ayırmasın.
3. Düşük riskte tek üreticiyle başla. Güvenilir, izinli yerel kontroller yeterliyse dur. Başarısız kontrolde yalnızca ilgili parçayı yazara geri gönder. Tekrarlanan hata veya açık belirsizlik için uzman ekle. Çözülmeyen yöntem ayrılıklarında kurul düşün. Yüksek riskte bağımsız denetimi koru. Proje komutlarını kullanıcı onayı olmadan çalıştırma.
4. Uzmanlara ilgili değişiklikleri, gereken kaynakları ve test kanıtını ver. Tam içerik gerekli olduğunda erişilebilir olmalı. Zaten aynı yol ve içerikteki denetim kopyaları birleştiriliyor. Eksik kanıt onaya dönüşmesin. Özel akıl yürütme, kimlik bilgileri ve ham CLI kayıtları paylaşılmasın.
5. Bütçe ve öğrenmeyi aynı proje, iş türü, aşama, abonelik, model ve düşünme düzeyi içinde karşılaştır. Mevcut 30 günlük pencereyi ve üç uygun örnek eşiğini gözet. Yeni metrik olarak ilk seferde kabulü, yeniden işleme payını, doğrulanmış kusurları ve kabul başına toplam tokenı izle. Eksik sayaçları ayrı göster.
6. **Fable** iki yöntemi yeni, birbirinden bağımsız görevlerde aynı girdiler ve kabul testleriyle değerlendirsin. Maliyet hesabına başarısız denemeler ve denetimler de girsin. Etkin süre eşzamanlı çağrıları bir kez saysın. Sonuç yeterliyse Opus davranışı Türkçe ve İngilizce önizlemeye bağlasın.

**Deney hedefi** benzer işte yaklaşık 35–50 bin token veya tek modelin 1,5–2 katı ve %95–98 doğruluk. Bunlar araştırılacak hedeflerdir. Kabul için her iki yöntemin gerçek sayıları, hata ağırlıkları, eksik ölçümleri ve ayrı test kümesi sunulsun. Daha ucuz sonuç kritik hata ekliyorsa varsayılanı değiştirme.

## Değişmeyecek sınırlar

- Ürün adı **Pixel AI Orchestra**. Klasik Orchestra ve mevcut kullanıcı profili ayrı kalacak. Modelin ürettiği dosyalar kullanıcı onayına kadar öneridir.
- **Pixel Pomo Engine 0.2.3** kamera ve hareket koduyla kullanılacak. Ofis çizimleri özgün kalacak. **ArtKit, Pixel Pomo oyunu ve DevKit görsellerini, özellikle başka bir çizerin işaretli çizimlerini hiçbir şekilde kullanma.** Kaynak doğrulamasını atlama. Motor değişirse beş bakım belgesi ve üretilen HTML birlikte güncellensin.
- **ClaWus 2.1.4** beş kaynak kullanır. GLM, Mistral Vibe üzerinden ve Grok, Cursor üzerinden çalışır. Ayrı Z.ai veya Grok aboneliği ekleme. Cursor CLI yanıt verdi ancak korumalı oturum aylık tutarı sağlamadı. Güncel ölçüm şartı açıksa bu hesap seçilmez. Bilinmeyen tüketimi sıfır sayma.
- Codex’in önceki geliştirme oturumu kullanıcı isteğiyle durdu. Bu devirde yalnızca Fable ve Opus hedeflenir. Ücretli API’ye veya diğer modellere otomatik geçiş yapma.
- Ofis sohbeti, verilen bağlamı okuyup yanıt ve öneri üretir. Mesajın alınması depoda dosya değiştirildiği veya arka planda sürekli çalışan bir süreç başlatıldığı anlamına gelmez.

## Doğrulama ve kayıtlar

Depo kökünden, kurulu bağımlılıklarla ve Node 24 ile çalıştır.

```powershell
npm run office:check
node --test apps/office/tests/forecast-matrix.mjs
node apps/office/tests/offline-guide.mjs
git diff --check
```

Son doğrulanmış temel 402 ofis testi, 6 ek dağıtım testi ve iki dilde 10 başlık ile 64 adım. Bunlar önceki sürümün sonuçlarıdır. Değişiklikten sonra yeniden ölç. Klasik uygulama etkilenirse `npm run typecheck` ve `npm test` de çalıştır.

- [Teknik devir ve geri alma](handover.md) · [Test kaydı](test.md) · [Bakım kuralları](prompt.md) · [Mimari](docs/ARCHITECTURE.md) · [Ürün](apps/office/README.md)
- [Yerel pilot raporu](../AI-Orchestra-Inceleme-2026-12-20/Pixel-Office/Pixel-AI-Orchestra-Dogrulama.html) · [24 denemelik CSV](../AI-Orchestra-Inceleme-2026-12-20/Pixel-Office/Pixel-AI-Orchestra-Canli-24.csv)
- Yerel karşılaştırma malzemeleri `../.pixel-office-work/smart-20261220/` altında. `intent-probe.mjs`, `probe-4.json` ve `probe-5.json` ilk deneyden kaldı. Bunlar yerel çalışma dosyalarıdır. Sonraki testleri eski pilotun kayıtlarına karıştırma.

**Devir alındığında** her sorumlu ilk teslimini, diğerinden beklediği bilgiyi ve başarıyı hangi ölçümle sınayacağını açıklasın. Yapılan ve henüz yapılmayan işleri açıkça ayır.
