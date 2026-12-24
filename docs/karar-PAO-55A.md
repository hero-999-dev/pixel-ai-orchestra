# Pixel AI Orchestra · Kod yazma süre sınırı PAO-55A

24 Aralık 2026 · Sebep: 17 engellenmiş işin 10'u süre sınırına takıldı. Beşi tam erişimle kod yazan Opus işiydi (PAO-25A, 28A, 30A, 43A, 49A); hepsi 15 dakikada kesildi. Sahibi 30 dakikayı seçti.

## Kural

1. Tam erişimle çalışan ve dosya yazabilen aşamaların (`chat`, `branch`, `final`, `fix`, `repair`, `syntax`) CLI süre sınırı 30 dakikadır.
2. İstek işin tamamı için dosya değiştirmeyi yasaklıyorsa ("hiçbir dosyayı değiştirme", "salt okunur denetim") sınır 15 dakikada kalır. "apps/office dışında hiçbir dosyayı değiştirme" yazma işidir.
3. Denetim, lider, plan, inceleme ve oylama sınırları değişmez. Okuma ve yalnız yanıt erişimi de değişmez.
4. Sınır aşılınca izlenen yol değişmez.

## Bilinen sınır

- İkinci kural sözden anlar. Tanımadığı bir denetim isteği 30 dakika alır; yanlış tanıdığı bir yazma işi eski 15 dakikada kalır.
- Kesilen işlerin ne kadar daha süreceği kayıtlı değildi. 30 dakikaya takılan iş çıkarsa sınır yeniden değerlendirilir.
