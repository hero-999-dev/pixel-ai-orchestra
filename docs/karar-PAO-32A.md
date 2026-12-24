# Pixel AI Orchestra · Açılışta herkes yerinde PAO-32A

22 Aralık 2026 · Sahip isteği: uygulama açılınca herkes koltuğa yürümesin, yerinde başlasın.

1. Uygulama açılınca, proje değişince, tekrar izleme başlayınca ve duraklatılmış canlı sahne uyanınca herkes ilk karede kendi masasında ya da koltuğundadır.
2. Sonradan gelen iş, çağrı ve kadro değişikliği eskisi gibi yürüyüşle gösterilir. Aynı projede yeni iş (`flush`) kimseyi oynatmaz.
3. Değişiklik motorda yeni `PixelStage.settle()` ile yapılır; `clear()`, canlı sahnenin uyanışı ve tekrar izlemenin ilk kadrosu onu çağırır. Süren bir hareketi kesmez. Çizim değişmedi. `scene.js` parmak izi, farkın tamamı okunarak elle güncellendi. Arayüz sürümü 2 kalır.
4. Test: `Engine/office/test.cjs` (ilk karede yerinde, sonra yürüme, uyanma).
