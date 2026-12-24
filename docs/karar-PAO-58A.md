# Pixel AI Orchestra · PAO-58A: Hedefte dur ve sor, test kanıtı olmadan onay yok

Tarih: 24 Aralık 2026

## Kurallar

1. `tokenStop` varsayılan olarak kapalıdır; açmak sahibin kararıdır (PAO-23A).
2. Açıksa ve token hedefi doluysa, ölçülen harcama hedefi geçince iş bir sonraki ücretli
   çağrıdan önce `limit` durumuna geçer. Süren çağrı kesilmez, bitmiş adım yinelenmez.
3. Sahip sürdürürse o ana kadarki harcama artı bir hedef kadar izin verilir; sonra yeniden sorar.
4. Ölçülemeyen çağrılar sayılmaz. Sahibin kendi istediği denetim durdurulmaz.
5. Yerel test kalmışsa veya sonuç vermemişse, denetçi "uygun" dese de onay uyarı ister.
   Sahip testi yeniden koşup geçtiyse uyarı kalkar. Testi olmayan iş uyarılmaz.

## Denetim

Sonnet iki parça hâlinde inceledi. Düzeltilenler: sohbet işlerinde kaybolan test uyarısı,
hata verebilen adımdan önce yazılan izin, şifreli anahtar başlığı, İngilizce ve büyük harfli
istisna sözleri. Bu son düzeltmeleri başka bir model incelemedi.
