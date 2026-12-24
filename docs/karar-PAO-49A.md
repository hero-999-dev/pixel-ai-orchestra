# Pixel AI Orchestra · Küçük işi GLM yazsın PAO-49A

23 Aralık 2026 · Sahip kararı: "küçük işleri GLM yazsın, büyükler Opus'ta kalsın". Dayanak: `karar-PAO-48A.md`. Orada GLM + Sonnet doğrulukta Opus'a eşit çıktı; GLM uzun işlerde 400 bin tokena kadar gitti; ilk teslimlerinden ikisi hatalıydı ve ikisini de Sonnet'in denetiminden sonraki tur düzeltti. Bu hatalardan biri (iç içe yayında `once`), PAO-46A sınavında GLM ve Mistral'in kaçırdığı hatadır.

## Kurallar

1. **Ne küçüktür?** Yalnız şunların hepsi doğruysa: canlı iş, `job.smart` var, `smart.risk !== true`, `smart.kind` `solo` ya da `pair`, `smart.work` yok (hafif işin bugünkü yolu aynen kalır), görsel ya da ek yok, düzeltme/devam işi değil, istek (yapıştırılan kod dahil) **en çok 1.200 karakter**, ve istek **tam bir hedef dosya** adlandırıyor. Bir dosya ile onun test dosyası (`x.mjs` ve `x.test.mjs`) tek hedef sayılır. Hiç dosya adı yoksa ya da birden çok hedef varsa küçük değildir. Hedef dosya (ya da test edilen kaynak) projede varsa en çok 16.000 bayt olmalı; okunamıyorsa küçük değildir. Proje klasörü dışını gösteren yol küçük değildir. Şüphede küçük değildir.
   Neden 1.200: ölçümde GLM'in ucuz kaldığı işler 668, 886 ve 1.096 karakterdi; 1.439 ve 1.767 karakterlik işlerde 407 bin ve 432 bin token harcadı.
2. **Sahibin sözü önce gelir.** Tam ekip, paralel çalışma, tek model, plan onayı, iş kolu ya da oy sayısı isteği varsa bu kural işlemez. "Bağımsız kontrol" isteği kuralı kapatmaz. Liderli projede önce lider isteği okur: "normal" derse bu kural işler ve GLM yazar, "hafif" ya da "riskli" derse liderin kararı geçerlidir (23 Aralık'ta düzeltildi; ilk metin liderli projede kuralı tümden kapatıyordu, oysa sahibin ana projesinde lider açık).
3. **Yazar.** Küçük işin `final` ve `chat` aşamasını ekipteki, abonelikle bağlı, hazır `glm-5-3` koltuğu yazar. Ücretli API koltuğu sayılmaz. GLM ekipte yoksa, kapalıysa ya da hazır değilse bugünkü yazar yazar. `rules.autoHandoff` kapalıysa ya da `rules.benchmarks === false` ise kural işlemez.
4. **GLM bitiremezse** (süre, kota, token tavanı, hata) işi hazırsa yönetici devralır; hazır değilse bugünkü sıra geçerlidir.
5. **Denetim her zaman planlanır.** Yazarı bu kuralla seçilen iş `solo` ise liderdeki `addAudit` gibi `pair` olur ve çağrı payı buna göre artar; sahibin verdiği ek hak geri alınmaz, projenin kendi çağrı tavanı aşılmaz. Tavan denetime yetmiyorsa kural işlemez ve bugünkü yazar yazar. Yerel testin denetimi atlatabildiği bugünkü kurallar aynen kalır. `direct` (dosyasız sohbet) işinde denetim aşaması yoktur, bu yüzden kural orada işlemez.
6. **Denetçi.** Bu kuralla yazılan ve yazarı hâlâ GLM olan işte PAO-47A'nın "önce GLM ve Mistral" sırası uygulanmaz; hazır, abonelikli `claude-sonnet-5-5` öne geçer, o yoksa bugünkü puan. `recheck` için de aynıdır. PAO-47A madde 3'teki daha güçlü kurallar (sahibin seçimi, bağımsızlık, kota yedeği, ücretli API) yine önce gelir. Yönetici devraldıysa PAO-47A aynen geçerlidir.
7. **Kendi yazdığını denetleme.** Denetlenen dosyaların **hepsini** yazmış olan model (`contributorIdentity` ile, başka bağlantıdan gelse de) otomatik denetçi olamaz. Başka denetçi yoksa denetim "yapılamadı" yazar, çağrı harcanmaz. Sahibin elle seçtiği denetçi değişmez. Dosyasız teslimde ve sahibin düzenlediği dosyada bugünkü davranış sürer. Bu madde her iş için geçerlidir, yalnız küçük işler için değil.
8. **Ayar.** Proje kurallarına `smallWriter` anahtarı gelir: açık/kapalı, varsayılan açık; eski projelerde kayıt yoksa açık sayılır. `callCeiling` ayarının yanında, aynı biçimde görünür. Metin: "Küçük işi GLM yazsın".
9. **Görünürlük.** Rota nedeni yazarda "Küçük iş · GLM yazar", denetçi öne geçtiyse "Küçük iş · Sonnet denetler". TR ve EN tam.
10. **Karar bir kez verilir** ve işle birlikte saklanır; yeniden başlatınca ya da dosya bu arada değişince değişmez. Koltuğun hazır oluşu ise her çağrıda bakılır. İş başlamadan yapılan tahmin aynı karar işlevini kullanır.
11. **Değişmeyen.** `next-step.mjs`, puan tabloları, 400 bin token tavanı, düzeltme turunun kuralları, riskli iş, demo, akıllı olmayan projeler, tek koltuk sohbeti.

## Bitti sayılması

Her kural için `tests/small-writer.case.mjs` içinde test: 1.200 / 1.201 karakter, 16.000 / 16.001 bayt, sıfır / bir / iki dosya, dosya + testi, risk, görsel, düzeltme, lider, tek model isteği, bağımsız kontrol isteği, GLM yok / kapalı / hazır değil / yalnız ücretli API, GLM düşünce yönetici, yönetici de hazır değilken, solo işin denetim kazanması, yetmeyen çağrı tavanı, Sonnet denetçi ve Sonnet yokken, recheck, madde 7'nin iki yanı, ayar kapalı, eski proje, yeniden başlatma, tahmin, TR/EN metin. Testler gerçek model çağırmaz. Eski bir test beklentisi yalnız bir kural gerektiriyorsa kural numarası yazılarak değişir.

## Ölçüm

Bundan sonra başarı doğruluk, her aboneliğin kota yüzdesi ve süreyle ölçülür; toplam token yalnız bilgi olarak yazılır.

## İnceleme ve düzeltme

23 Aralık 2026. Salt okunur bağımsız inceleme ve Grok'un uygulama içi denetimi 13, yeniden yazılan kuralın ikinci kontrolü 7 gerçek açık buldu; hepsi düzeltildi, her örnek teste eklendi.

- **Madde 4:** Lider "normal" deyip bir yazar adı verdiyse, GLM yarıda kalınca o yazar değil yönetici devralır.
- **Madde 1, ikinci hedef:** tanınmayan uzantı (`.ejs`, `.prisma`, `.zig`), uzantısız ad (`Podfile`, `lib/index`), bitişik ek (`utils.jsdeki`), `+ _ ~ @ :` ile birleşen adlar, parantezli ve boşluklu adlar artık kaçmaz.
- **Madde 1, geniş iş:** "bütün projeyi", "12 dosyayı", "modüllere böl" gibi istekler küçük sayılmaz. Kütüphane adı (`node.js`) hedef sayılmaz. Proje dışı yollar (`/etc/hosts`, `C:`) küçük değildir.
- **Madde 2:** istekte model adı, oy, iş kolu, paralel çalışma ya da plan geçiyorsa bugünkü yazar kalır.
- **Madde 10:** tahmin, klasörü yalnız iş küçük olabilecekse okur; 19.000 dosyada 2-3,6 sn yerine yaklaşık 0,1 sn.
- **Madde 7** gerçek 6. iş kaydıyla sınandı: yazdığını denetleyen GLM artık otomatik denetçi olamıyor.

## Durum

23 Aralık 2026'da kuruldu (906 test geçti). Ölçüm projesinde üç gerçek iş çalıştırıldı:

| İş | Yazan | Denetleyen | Yazan tokeni | Denetim tokeni |
|---|---|---|---:|---:|
| ellipsis.mjs (tek dosya) | GLM | Sonnet | 9.859 | 6.446 |
| truncate.mjs (aynı iş, başka ad) | Opus | googleOpus | 22.281 | 25.151 |
| kebab.mjs + camel.mjs (iki dosya) | Opus | GLM | 45.582 | 9.726 |

ellipsis ve truncate teslimleri ayrı yazılmış 16 sınamanın hepsini geçti. İlk ikisi tek denemedir, genel oran çıkarılmaz.

Bulunan kusur: risk kuralı dosya ya da işlev adındaki "truncate" kelimesini veri silme sayıyordu, küçük iş bu yüzden Opus'a gitti. Ad olarak geçen "truncate" artık risk değil; "TRUNCATE users" ve "truncate.sql" hâlâ risk. Bu düzeltme kaynakta, kurulu sürümde değil.
