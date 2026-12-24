# Pixel AI Orchestra · Kod satırı gizli bilgi sayılmaz PAO-44A

23 Aralık 2026 · Sorun: tam erişimli çalışan `workflow.mjs` dosyasını değiştirdiğinde uygulama geri alma kaydı tutmuyor. Gizli bilgi süzgeci `secret = () => null,` satırını parola sanıyor. Aynı durum `controller.mjs` ve `runner.mjs` için de geçerli.

## Kurallar

1. `redact()` gevşetilmez; onu kullanan yerler bugünkü gibi maskeler. Tek değişiklik sıkılaştırmadır: düz `BEGIN PRIVATE KEY` bloğu da maskelenir (önce yalnız `RSA` gibi ek sözcükle yakalanıyordu).
2. `workspace.mjs` içine dışa açık `holdsPrivate(name, text)` eklenir. Yalnız `snapshotProject` ve `projectChanges` kullanır.
3. Varsayılan sonuç `redact(text) !== text` ile aynıdır. Tek istisna: dosya uzantısı js, mjs, cjs, jsx, ts veya tsx ise ve anahtar satırının değeri bütünüyle aşağıdaki kod biçimlerinden biriyse o satır gizli sayılmaz.
   - `this.` veya `options.` ile başlayan noktalı ad (`this.secret`), isteğe bağlı olarak `||` ya da `??` ve parantezli veya parantezsiz `() => null` ya da ikinci bir `this.` / `options.` adı ile sürebilir.
   - `() => null` ya da `() => undefined`.
   - Tam olarak `'Bearer ' + ad` (tek veya çift tırnak; ad düz bir değişken adıdır).
   Sonda virgül veya noktalı virgül olabilir. Başka tırnak, rakam, yorum veya ek metin varsa satır gizli sayılır.
4. Token biçimleri (sk-, gh*_, Bearer değeri, özel anahtar bloğu) istisnasız gizlidir; aynı dosyada izinli kod satırı bulunması bunu değiştirmez.
5. Dosyanın eski ya da yeni hâlinden biri gizliyse kayıt bugünkü gibi tutulmaz ve ad uyarıda listelenir.
   Değer alt satırda sürüyorsa satır gizli sayılır.
6. Kayda giren içerik değiştirilmeden saklanır; geri alma dosyayı bayt bayt eski hâline getirir.

## Kabul

- `lib/workflow.mjs`, `lib/controller.mjs` ve `lib/runner.mjs` dosyalarının bugünkü metni gizli sayılmaz.
- Testler: izinli her biçim, .env/.json/.md içinde aynı satır, kod dosyasında tırnaklı parola, izinli satırla gerçek tokenın birlikte olması, tam kayıt ve geri alma.

## Durum

Opus 5.6 uygulamada yazdı. İnceleme Grok'tan: iki kaçak bulundu ve kapatıldı (değerin `!=` ile alt satırda sürmesi, değerin tümüyle alt satırda olması). Grok kodu çalıştırmadı; düzeltmeler testle doğrulandı. Testler 822/822.

Açık kalan: kayda giren dosya metni denetçi istemine ve önizlemeye `redact()` uygulanmadan gider (`protocol.mjs`, `controller.mjs`). Kaydı tutulan dosyada bilinen gizli biçim bulunmaz, ama süzgecin tanımadığı biçimler geçebilir.

23 Aralık 2026'da kuruldu. Canlı deneme: Haiku, içinde `secret = () => null,` bulunan bir dosyayı tam erişimle değiştirdi; kayıt tutuldu, saklanan eski hâl dosyanın aslıyla birebir aynı, uyarı yok. Uygulamadaki geri alma düğmesine canlı basılmadı; geri alma testlerle doğrulandı.
