# Pixel AI Orchestra · Toplu karar ekranı PAO-51A

23 Aralık 2026 · Sahip onayı: "olur" (toplu onay ekranı). Amaç: inceleme bekleyen işleri tek ekrandan onaylamak veya kapatmak. Kararı her zaman sahip verir. Uygulama hiçbir işi kendiliğinden onaylamaz veya kapatmaz, hiçbir satırı önceden seçmez.

## Kurallar

1. Liste bütün projelerdeki `review` durumundaki ekip işlerini gösterir (sohbetler ve testi süren işler hariç), en yeni önce, en çok 200 satır. Fazlası varsa toplam sayı yazılır.
2. Satır durumu: `pass` = denetim güncel ve temiz, yerel kontrol düşmemiş. `unchecked` = denetim yok, yerel kontrol düşmemiş. `warn` = denetim temiz değil veya güncel değil ya da yerel kontrol düştü.
3. Toplu onay `warn` satırını kabul etmez. O iş tek tek açılıp uyarı okunarak onaylanır (bugünkü yol değişmez).
4. Karar, görülen sürüme aittir: her satır `stamp` taşır. Damga değiştiyse o iş atlanır ve nedeni gösterilir.
5. Onay bugünkü tekil onayla aynı kaydı bırakır. Dosya uygulamaz, proje notu kaydetmez.
6. "Onaylamadan kapat": iş `cancelled` olur ve `closed` zamanı yazılır. Kapatma öğrenmeye başarı da başarısızlık da eklemez. Daha önce yeniden açılmış bir işin kayıtlı yeniden çalışması ise kapatmayla silinmez. Dosyalara dokunmaz, kaydı silmez.
7. Kapatma geri alınabilir: iş `review` durumuna döner ve `reopened` sayısı artmaz. Yalnız `closed` taşıyan işler geri açılabilir. Son kapatma grubu kayıttan okunur; ekran değişse de geri alınabilir.
8. Her iş ayrı işlenir. Birinin hatası ötekileri durdurmaz. Sonuç: `{ done: [id], failed: [{ id, error }] }`.
9. Bir istekte en çok 200 iş, yinelenen kimlik yok. Geçersiz istek bütünüyle reddedilir.
10. Karar model çağrısı yapmaz.

## Parçalar

| Parça | Dosyalar | Yazan |
|---|---|---|
| Kural | `lib/decide.mjs`, `tests/decide.case.mjs` | GLM |
| Ekran | `renderer/decide.jsx`, `renderer/decide.css`, `lib/en.mjs` sonu | Cursor Grok (Composer projenin ekibinde değildi) |
| Bağlantı | `lib/controller.mjs`, `lib/repository.mjs`, `renderer/history.jsx`, `renderer/floor.jsx`, `renderer/main.jsx`, `tests/decide-office.case.mjs` | Yönetici (Opus) |
| Denetim | hepsi, salt okunur | Yazmayan bir model |

## Denetim ve durum

Sonnet iki tur salt okunur denetledi. Düzeltilenler: geri alma yalnız ekran belleğindeydi; yeniden açılmış işin kapatılması eski başarısızlık kaydını siliyordu; silinmiş projedeki son kapatma, geri alınabilecek olanı gizliyordu. Mistral denetimi yarıda kesildi, sonuç sayılmadı.

| Çağrı | Toplam token | Önbellekten |
|---|---:|---:|
| GLM (kural) | 180.721 | 164.352 |
| Grok (ekran) | 1.060.944 | 919.680 |
| Sonnet (iki denetim) | 359.348 | 286.515 |
| Mistral (kesildi) | 25.218 | 18.944 |

Yöneticinin uygulama dışındaki kendi kullanımı bu tabloda yoktur.
