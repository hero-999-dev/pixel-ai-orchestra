# Pixel AI Orchestra · Tek kat ve dinlenme köşesi PAO-26A

21 Aralık 2026 · Sahip isteği: "alt katı yok edelim, boş AI'lar ve kullanılmayanlar sağ köşede olsunlar, takılsınlar; boş vakitte insanlar nasıl zaman geçiriyorsa (kitap okuma, kahve içme, müzik dinleme, gazete okuma, telefona bakma vb.) o tarz animasyonlar eklensin; bunlar yapılırken Pixel Pomo Engine de geliştirilsin."

Yönetici okuması: "alt kat" = sahnedeki "Kat 1 / 2" sayfalaması. Sözleşmeyi Fable yazdı; kodu uygulama içindeki çalışanlar yazar; kabulü ve çizim parmak izlerini Fable verir.

## Kurallar

1. **Tek kat.** Sahne ekipteki herkesi (en çok 21 kişi) aynı anda gösterir. Uygulamadaki "Kat n / m" düğmesi ve sayfalama kalkar.
2. **Masalar yerinde.** 9 masa (yönetici + 8), toplantı odası ve mevcut 9 kanepe yeri bugünkü piksel koordinatlarında kalır.
3. **Dinlenme köşesi sağda.** Oda sağa doğru genişler: WIDTH 416 → 520, sütun 40 → 50; HEIGHT 380 ve 50 satır aynı. Sağ kanatta 12 yeni yer vardır; mevcut 9 kanepe yeriyle toplam 21 dinlenme yeri. Hiçbir yer duvar değildir, hepsi her masadan yürünerek ulaşılır, iki slot aynı yeri paylaşmaz.
4. **Slotlar.** 0–8 masalıdır (0 yönetici). 9–20 masasızdır: evleri kendi dinlenme yerleridir.
5. **Yeni kalıcı durum `leisure`** (TR "Boşta", EN "Free"). Kişi kendi dinlenme yerine yürür ve orada bir uğraş yapar.
6. **Uğraşlar.** En az: `read` (kitap), `coffee` (kahve), `music` (kulaklık), `news` (gazete), `phone` (telefon). En çok üç özgün uğraş daha eklenebilir. Her birinin TR ve EN adı vardır ("Kitap okuyor" / "Reading" gibi).
7. **Uğraş seçimi deterministiktir.** Kişinin kimliği ve sahne saatinin dilimine (24–40 sn) göre seçilir; aynı girdi aynı uğraşı verir, rastgele sayı üreteci kullanılmaz. Bir yer yalnız kendine uyan uğraşları sunabilir (kahve tezgâhı → kahve).
8. **Uğraş yalnız görseldir.** Olay kuyruğuna, `onAction`'a, iş kaydına hiçbir şey yazmaz; kimseyi "çalışıyor" göstermez. Fare üstündeki etiket "ad · Boşta · Kitap okuyor" biçimindedir.
9. **Hareket kapalıyken** (`motion=false`) uğraş tek sabit karedir. Uğraş animasyonu sahneyi "hareketli" saymaz: boşta kare aralığı (75 ms, odak dışı 250 ms) korunur.
10. **Kim nerede (uygulama).** Çağrısı süren, ya da oynatılan olayda adı geçen kişi masada. Kota molasındaki kişi bugünkü gibi `sleep` (kanepede, uyanma etiketiyle). Etkin ekibin geri kalanı `leisure`. Yönetici uyumuyorsa her zaman masasındadır. İş yokken: yönetici masada, diğerleri köşede.
11. **Işınlanma yok.** Köşedeki biri gerekince bir masa slotuna alınır ve oraya yürür; işi bitince köşeye yürür. Slot değişimi kişinin konumunu korur. Konum yalnız kişi sahneye ilk girdiğinde ya da `clear`/`reset` ile sıfırlanır.
12. **Dokuzdan fazla kişi aynı anda gerekliyse** ilk dokuzu masada, kalanı köşede kalır; durumu etikette doğru yazar (uydurma masa yok).
13. **Çizim özgündür.** Bütün yeni çizimler `office/art.js` içinde prosedürel Canvas çizimidir. Dış görsel yok. ArtKit, DevKit, Pixel Pomo oyunu ve başka bir çizerin çizimleri kullanılmaz; bu klasörlerdeki görsel ve çizim dosyaları açılmaz.
14. **Parmak izleri.** `art.js`, `scene.js`, `actors.dart` parmak izlerini (`engine/office_assets.py`, `apps/office/studio.mjs`) yalnız Fable, farkın tamamını okuduktan sonra elle günceller. Uygulayıcı bu iki dosyaya dokunmaz; denemeyi geliştirme derlemesiyle yapar.
15. **Sürüm.** Motor 0.3.0 olur; arayüz sürümü 2 kalır ve eklemelidir: dokuz kişilik `setActors`, `play`, `setRoster`, `clear`, `inspectRoutes` bugünkü gibi çalışır.
16. **Belgeler.** Motor değişince beş bakım belgesi (README, handover, log, prompt, test), üretilen kılavuz ve atölye (index.html, lab.js) birlikte güncellenir.
17. **Testler** gerçek model çağırmaz, pencere açmaz. Yeni kurallar testlidir; değişen eski beklentiler gerekçesiyle güncellenir.
18. **Metinler** TR ve EN tamdır.

## Motor arayüzü (eklemeler)

- `plan()`: `home` 21 (9–20 için dinlenme yeri), `meeting` 9, `rest` 21, `walls`, `cols: 50`, `rows: 50`, `desks: 9`, `slots: 21`.
- `go(slot, 'leisure', -1, gecikme)` → `rest[slot]`. Slot 9–20 için masa isteyen her durumun hedefi kendi dinlenme yeridir.
- `swap(a, b)`: iki slotun konum ve yürüyüş durumunu değiştirir; sonraki `go` kişiyi bulunduğu yerden yeni hedefe yürütür.
- `tick(dt)` 21 kare döndürür; kare biçimi aynıdır.

## Aşamalar

1. Motor geometrisi ve hareket (`actors.dart`, `test.cjs` rota bölümü).
2. Çizim (`art.js`): geniş oda, köşe mobilyası, uğraş pozları.
3. Sahne (`scene.js`, `lab.js`, `index.html`) ve belgeler.
4. Uygulama (`floor.jsx`, `cues.mjs`, `common.jsx`, metinler, testler).
5. Fable: fark incelemesi, parmak izleri, sürüm derlemesi, bağımsız inceleme (Neon), kurulum.

## Sonuç · 21 Aralık 2026

- **Motor 0.3.0** (arayüz 2, eklemeli): 50 sütun / 520 piksel, 9 masa + 21 slot, sağda dinlenme kanadı, `leisure` durumu, beş uğraş, `swap`, `flush`. Aşama 1–3a'yı uygulama içinden Opus yazdı.
- **Parmak izleri:** üç kaynağın tam farkını Fable okudu (yalnız kendi tuvaline çizim, dış görsel yok, `Math.random` yok) ve iki kez elle güncelledi: ilk sürümden sonra ve inceleme düzeltmelerinden sonra.
- **Uygulama:** "Kat" sayfalaması kalktı; ekip tek sahnede (en çok 21, yönetici ve gereken üyeler önce). Çağrıda ya da olayda adı geçen → masa; kota → `sleep`; hazır olmayan ve boşta olan → köşe; yönetici her zaman masada. Kılavuz (TR/EN) ve README güncellendi.
- **Bağımsız inceleme (Neon):** 13 bulgu. Düzeltilenler: sürüm ve belgeler (1, 2), masasız slotta masa etiketi/sandalyesi (3), teslimat sırasında alıcının masa değişimi (4), yeni işte ışınlanma (5, `flush`), hazır olmayan üye (6), 21'den büyük ekipte çalışan (7), toplantı katılımcıları (8), kılavuz metinleri (9), tekrar izlemede saat (10), kanepe minder engelleri (11'in yarısı), tekrar izleme yarışı (12), devralan yönetici (13).
- **Bırakılan:** kanepe kolçakları yürünebilir sütunun kenarına biraz taşıyor (yalnız görsel); müzik baş sallaması sözleşmedeki 2–6 sn'den hızlı; yöneticisiz ekipte ilk üye yıldız alıyor.
- **Sözleşmeden sapma:** çalışanlar proje dışına yazmayı reddettiği için motor belgeleri, atölye sayfası, sürüm numarası ve motor tarafındaki inceleme düzeltmeleri Fable tarafından yazıldı; bu düzeltmeleri ikinci bir model incelemedi.
- **Denetimler:** motor `build.py --check` (46 Python testi, 2601 rota, 21 kişi, "One floor of 21 OK: 7 cuts", kare testi) geçti; uygulama 617/617; saklı sonraki-adım testleri geçti. Gerçek model çağrısı yok.
- **Görülmeyen:** canlı penceredeki görünüm; yalnız yazılım çizimiyle üretilen önizleme görüldü (düzeltmelerden önceki hali).
