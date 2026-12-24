# Pixel AI Orchestra · Önizlemede "Sonraki adım" PAO-21E / 21F / 21G

21 Aralık 2026 · Yönetici: Fable. Bütün işler uygulamanın gelen kutusundan verildi. ChatGPT/Codex modeli kullanılmadı, ücretli API çağrılmadı.

## PAO-21E · Akıllı mod önizlemesinde "Sonraki adım" satırı

- Yapan: Opus (uygulama içinden, tam erişim).
- `lib/smart.mjs` `previewStep`, `quotaSummary`; `lib/forecast.mjs` yalnız akıllı modda `next` alanı; `renderer/smart.jsx`, `renderer/forecast.jsx`.
- Önizleme model çağırmaz, kota ayırmaz; eksik kanıt onaya dönüşmez (bağımsız incelemede bulgu yok).

## Bağımsız inceleme · Gemini Neon (yalnız okuma)

| # | Önem | Bulgu | Karar |
|---|---|---|---|
| 1 | yüksek | Ölçüm yokken (strict) "kota dolu" deniyordu | kabul |
| 2 | yüksek | "low" eşiğine gerçek pencerelerle ulaşılamıyordu | kabul |
| 3 | orta | Defterle ölçülen hazır ücretli API "ölçülmemiş" sayılıyordu | kabul |
| 4 | orta | Özet ilk adımın adaylarını değil bütün çalışanları kapsıyordu | kabul |
| 5 | düşük | `previewStep` girdi sınırları (oy ≥ 2, modül ≥ 1, dizi) | kabul |
| 6 | düşük | Satır üç satıra bölünüyordu (CSS) | kabul |

## PAO-21F · Düzeltmeler (Opus)

1. Ölçüm eksikliği kota doluluğu değildir: hazır hesap yok ve en az biri yalnız "Güncel ölçüm yok" yüzünden engelliyse özet `unknown`. `statusOf` çıktısına `unmeasured` alanı eklendi; hazır/engel kararı değişmedi.
2. `low`: ölçülmüş hazır hesapların hepsinde `rest <= reserve + LOW_MARGIN` (10).
3. `source: 'ledger'` ile ölçülen hazır hesap ölçülmüş sayılır.
4. Özet yalnız ilk adımı alabilecek adayları kapsar (görsel desteği, `autoHandoff` kapalıysa yalnız yönetici). Tahmin `blocked` ise `next` üretilmez.
5. Oy yalnız ≥ 2 tam sayıda açık; modül en az 1; dizi girdisi `null`.
6. `.decision .next-step b { display: inline }`.

Bilinen sınırlar: "Güncel ölçüm bekleniyor" (eski okuma) hâlâ `blocked` sayılır. CSS gözle denetlenmedi.

## PAO-21G · Gelen kutusu işleri arayüzde (Neon)

Kök neden: koltuklu gelen kutusu işi projede seçili iş yapılmıyordu; ekip sohbeti ve etkinlik paneli yalnız seçili işi çizer. CLI sekmesi de elle sabitlenmiş eski işte kalıyordu ve etiket alanları (`via`, `from`) oraya taşınmıyordu.

- Gelen kutusu işi kendi projesinde seçili iş olur; sahibin açık projesi değişmez.
- CLI sekmesi ve çalışan akışı yeni gelen kutusu işini bir kez otomatik izler; sahibi sonradan başka işe geçerse geri zorlanmaz. "Gelen kutusu · gönderen" etiketi orada da görünür.
- Sohbet kutusu aynı projede yeniden kurulmaz; yazılmakta olan metin ve ekler korunur, gelen kutusu işine bağlanmaz.
- Etiket kayıttan da okunur (inceleme/duraklama aşamalarında kaybolmaz).
- PAO-21D kuralları 1–10 ve `newRun` denetimleri değişmedi.

## Doğrulama (yönetici tarafından koşuldu)

- `npm run office:build`: çıkış 0.
- `npm run office:test`: 480/480 (önce 460).
- Opus'tan gizli `nextStep` testleri: geçti.
- `dist:win:test`: çıkış 0.
- Görülmeyen: canlı pencerede ekip sohbeti, CLI sekmesi ve tek satır akışı.
