# Pixel AI Orchestra · Denetçi sınavı PAO-46A

23 Aralık 2026 · Sahip kararı: "denetçi sınavını başlat". Amaç: denetçiyi gerçekten yakaladığı hatalara göre seçebilmek için ilk ölçüm.

## Kurallar (cevaplar gelmeden yazıldı)

1. 5 modül, 3 tur, 15 dosya: 10'unda birer ekilmiş hata var, 5'i sağlam. Sağlam asıllar 209 gizli testin tamamından geçti. Her hata için, asıl ile bozuk kopyanın farklı sonuç verdiği bir örnek çalıştırılıp doğrulandı.
2. Her tur, görev metni 10.000 baytı aşamadığı için iki ayrı, geçmişsiz sohbettir (bus, csv, diff · split, evaluate). Aynı turda bir modülün tek hâli bulunur. Kaç dosyanın bozuk olduğu denetçiye söylenmez.
3. Denetçiler: Fable, Opus, Sonnet, Haiku, Mistral, GLM, Grok; hepsi projedeki kendi düşünme düzeyiyle ve "yalnız yanıt" işiyle. GPT modelleri katılmaz. Google modelleri bu ölçüme katılmaz.
4. **Yakaladı:** dosyaya HATALI dedi ve verdiği örnek, bozuk kopyada asıldan farklı sonuç verdi. Örnek makinede çalıştırılır.
5. **Kanıtsız:** bozuk dosyaya HATALI dedi ama örneği farkı göstermiyor. Yakalama sayılmaz.
6. **Boş alarm:** sağlam dosyaya HATALI dedi. Her biri elle okunur; şartname gerçekten çiğneniyorsa anahtar düzeltilir ve burada yazılır.
7. Token, uygulamanın kendi kaydından alınır.
8. Sınır: model başına 10 hata küçük bir örnektir. Bir iki hatalık fark sıralama kanıtı sayılmaz.

## Sonuç (23 Aralık 2026)

| Denetçi | Yakaladı (10) | Kaçtı | Boş alarm (5 sağlam dosya) | Ek gerçek kusur | Token | Önbellek dışı | Süre |
|---|---:|---:|---:|---:|---:|---:|---:|
| Opus 5.6 | 10 | 0 | 0 | 1 | 65.172 | 36.348 | 76 sn |
| Sonnet | 10 | 0 | 0 | 0 | 66.537 | 39.127 | 105 sn |
| Fable | 10 | 0 | 0 | 0 | 80.444 | 45.904 | 191 sn |
| Haiku | 10 | 0 | 0 | 1 | 121.926 | 90.501 | 299 sn |
| Grok | 10 | 0 | 1 | 0 | 197.694 | 182.334 | 719 sn |
| GLM | 9 | 1 | 0 | 0 | 115.663 | 77.071 | 593 sn |
| Mistral | 9 | 1 | 0 | 0 | 116.902 | 98.470 | 859 sn |

- Toplam 764.338 token (önbellek dışı 569.755). Sahibe söylenen kaba tahmin 300 bindi; 2,5 katı harcandı.
- GLM ve Mistral aynı hatayı kaçırdı: tur 1 `bus.mjs`, iç içe yayında `once` dinleyicisinin iki kez çalışması.
- Grok'un tur 1 ilk sohbeti yaklaşık 10 dakika sonra sağlayıcı hatasıyla bitti; bir kez yinelendi, tablo yinelemeyi sayar. Hatalı çağrının tüketimi bilinmiyor.
- Anahtar iki yerde düzeltildi (kural 6). "Sağlam" sayılan başvuru kodu da şartnameye aykırıydı: `splitAmount(10, [1, , 2])` boş ağırlığı reddetmiyor (Haiku buldu), `formatCsv([, ['a']])` boş satırda TypeError atmıyor (Opus buldu). İkisi boş alarm sayılmadı, ek gerçek kusur yazıldı. Diğer denetçilerin bunları anmaması kaçırma sayılmadı; dosya başına tek örnek istenmişti.
- Grok'un `evaluate('false && missing')` alarmı boş: kısa devre kuralı gereği `false` doğrudur.
- Elle okunan biçim farkları: GLM bazı dosya adlarını Türkçeye çevirdi (sıraya göre eşlendi); Mistral tur 2'de ifadenin ardına açıklama yazdı (yalnız ifade çalıştırıldı).
- Google modelleri sınava girmedi.

**Yorum:** sınav denetçileri ayıramayacak kadar kolay kaldı; 9 ile 10 arasındaki fark sıralama kanıtı değildir. Bu sonuçla kalite puanı verilmez. Desteklenen tek karar: bu boydaki işlerde denetçiyi kaliteye göre değil, kalan sınıra göre seçmek.
