# Pixel AI Orchestra · Kod yazma süre sınırı PAO-55A

24 Aralık 2026 · Sebep: 17 engellenmiş işin 10'u süre sınırına takıldı. Beşi tam erişimle kod yazan Opus işiydi (PAO-25A, 28A, 30A, 43A, 49A); hepsi 15 dakikada kesildi. Sahibi 30 dakikayı seçti.

## Kural

1. Tam erişimle çalışan ve dosya yazabilen aşamaların (`chat`, `branch`, `final`, `fix`, `repair`, `syntax`) CLI süre sınırı 30 dakikadır.
2. İstek işin tamamı için dosya değiştirmeyi yasaklıyorsa ("hiçbir dosyayı değiştirme", "salt okunur denetim") sınır 15 dakikada kalır. "apps/office dışında (hariç, diğer) hiçbir dosyayı değiştirme" ve "salt okunur denetim modu ekle" yazma işidir.
3. Denetim, lider, plan, inceleme ve oylama sınırları değişmez. Okuma ve yalnız yanıt erişimi de değişmez.
4. Sınır aşılınca izlenen yol değişmez.

## Bilinen sınır

- İkinci kural sözden anlar. Tanımadığı bir denetim isteği 30 dakika alır; yanlış tanıdığı bir yazma işi eski 15 dakikada kalır.
- Kesilen işlerin ne kadar daha süreceği kayıtlı değildi. 30 dakikaya takılan iş çıkarsa sınır yeniden değerlendirilir.

## Denetim

Sonnet, 24 Aralık 2026, üç salt okunur denetim. Bulguların hepsi koda karşı doğrulandı.

- PAO-55A: 1, 3 ve 4. kural sağlanıyor. 2. kuralda üç kusur bulundu ve düzeltildi: "hariç", "diğer" ve "anything else" biçimleri yazma işini 15 dakikada bırakıyordu; özellik adı olan "salt okunur denetim" denetim sayılıyordu; kıvrık kesme işareti ve "değiştirmeyin" tanınmıyordu.
- PAO-35A: altı düzeltme kapanmış. Yeni kusur: `test2.js`, `tests1/a.js` gibi adlar test sayılmıyor, denetim atlanabiliyordu. Düzeltildi.
- PAO-32A: kusur bulunmadı. Denetçinin kanıtlayamadığı iki risk yönetici tarafından koddan incelendi.

Bu turun düzeltmelerini ikinci bir model incelemedi.
