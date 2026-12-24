# Pixel AI Orchestra · Gelen kutusu PAO-21D

21 Aralık 2026 · Sahip isteği: dışarıdaki yöneticinin (Fable) verdiği işler uygulamada görünsün, geliştirme uygulamanın içinden yürüsün.

## Amaç

Uygulama, kendi profil klasöründeki `inbox` klasörüne bırakılan görev dosyalarını okuyup olağan iş olarak başlatır. İş, elle verilmiş bir işle aynı yoldan (`newRun`) geçer; sahibi onu ofiste canlı izler.

## Görev dosyası

`<profil>/inbox/<ad>.json`, UTF-8, en çok 64 KB:

```json
{ "project": "<eklenmiş projenin klasörü veya kimliği>", "request": "<görev metni>", "seat": "<çalışan kimliği, isteğe bağlı>", "from": "<gönderen adı, isteğe bağlı, en çok 40 karakter>" }
```

- `seat` varsa tek çalışanla sohbet (`cliSend` yolu), yoksa ekip işi (`run` yolu).
- Başka alan kabul edilmez; bilinmeyen alan dosyayı reddettirir.

## Kurallar

1. **Kapalı başlar.** `general.inbox !== true` iken klasör izlenmez, okunmaz, oluşturulmaz. Ayar yalnız Ayarlar ekranından açılır; görev dosyası hiçbir ayarı değiştiremez.
2. **Yalnız eklenmiş proje.** `project` uygulamada kayıtlı bir projeyle eşleşmezse dosya reddedilir. Gelen kutusu proje eklemez, mod değiştirmez, erişim düzeyi yükseltmez, model/efor seçmez.
3. **Bir kez.** Dosya işlenmeden önce `inbox/taken/` altına taşınır (yeniden adlandırma başarısızsa işlenmez). Aynı dosya iki kez iş başlatamaz; uygulama yeniden açılınca `taken` içindekiler yeniden çalıştırılmaz.
4. **Sonuç dosyası.** Her dosya için `inbox/result/<ad>.json`: `{ ok, job, message, stage, answer }`. Kabulde `{ ok: true, job, stage }` yazılır; iş bitince (inceleme, tamam, hata, iptal) aynı dosya son aşama ve en çok 20.000 karakterlik yanıt metniyle güncellenir. Redde `{ ok: false, message }`.
5. **Görünürlük.** İşin üzerinde `via: 'inbox'` ve `from` durur; arayüzde iş kartında "Gelen kutusu" etiketi ve gönderen adı görünür. Olay akışına bir not düşer.
6. **Olağan kurallar aynen.** Kuyruk sınırı, kapalı sağlayıcı, kota, onay, öneri/uygulama, tek yazar, gizli dosya kuralları `newRun` üzerinden değişmeden işler. Gelen kutusu hiçbir denetimi atlamaz.
7. **Sınırlar.** Yalnız klasörün doğrudan altındaki olağan `.json` dosyaları; bağlantı (symlink/junction/hardlink) ve 64 KB üstü reddedilir. Aynı anda en çok 20 bekleyen dosya; fazlası reddedilir. İki başlatma arasında en az 1 sn.
8. **Deneme modunda yok.** `--office-self-test` ve yalıtılmış profilde gelen kutusu hiç başlamaz.
9. **Hata sessiz kalmaz.** Bozuk JSON, eksik alan, bilinmeyen proje/çalışan: `ok: false` ve Türkçe/İngilizce açık neden. İzleyici hatası uygulamayı düşürmez; izleme durursa ayar ekranında "izlenmiyor" görünür.
10. **Kapatınca durur.** Ayar kapatılınca izleyici kapanır; bekleyen dosyalara dokunulmaz.

## Kabul

- Her kural için en az bir test (`tests/inbox.case.mjs`); testler gerçek model çağırmaz.
- Mevcut 431 test geçmeye devam eder.
- TR ve EN metinler tamdır.

## Sonuç (21 Aralık 2026)

- Uygulama: Opus. İnceleme: Fable (on kuralın her biri koda karşı okundu). ChatGPT modeli kullanılmadı, gerçek model çağrısı yapılmadı.
- Ofis test takımı: 451/451 (19 gelen kutusu testi, 1 Mistral takma ad testi).
- Okumalar: açık proje değişmez, iş kendi projesinde başlar; neden metni arayüz dilinde yazılır; reddedilen dosya da `taken/` altına taşınır; kullanılmış dosya adı reddedilir; ayar kapalıyken sonuç dosyaları güncellenmez, açılınca kaldığı yerden sürer.
- İnceleme düzeltmesi: ileri tarihli dosya kuyruğu sonsuza kadar bekletmesin diye yerleşme beklemesi sınırlandı.
- Mistral 4: Vibe modeli takma adla seçtiği için CLI'a `mistral-large-4-0` gönderilir; gerçek denemede okuma ve yazma geçti.
- Doğrulanmayan: Electron içinde ayar düğmesi ve izleyici canlı görülmedi; canlı modda gelen kutusu işi çalıştırılmadı.
- Not: profil klasörüne yazabilen her yerel program açıkken iş başlatabilir; bu yüzden kapalı başlar.
