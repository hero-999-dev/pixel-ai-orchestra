# Pixel AI Orchestra · Denetim ne zaman işe yaradı PAO-39A

22 Aralık 2026. Yalnız inceleme; kural değişmedi. Kayıttaki 22 tamamlanmış denetimin taslakları yeniden çalıştırıldı, bulgular isteğe karşı yargılandı, sonra ikinci bir inceleme yargıları çürütmeye çalıştı.

| İş türü | Denetim | Ana kusur yakaladı | Yalnız uç durum | Gerçek kusur yok | Ana kusuru kaçırdı | Denetim tokenı |
|---|---:|---:|---:|---:|---:|---:|
| Yeni modül | 11 | 2 | 6 | 2 | 1 | 548.122 |
| Test yazma | 6 | 1 | 2 | 3 | 0 | 116.896 |
| Hata düzeltme | 3 | 0 | 1 | 2 | 0 | 76.772 |
| Metin | 1 | 0 | 1 | 0 | 0 | 46.703 |
| Çizim | 1 | 0 | 0 | 1 | 0 | 19.438 |
| Toplam | 22 | 3 | 10 | 8 | 1 | 807.931 |

- Denetimler bu işlerin 2.341.806 tokenının %34'ü, düzeltme çağrıları (152.491) %7'si.
- Üç ana kusurun ikisi (363a0a33, 63ccb623) dosyanın hiç yüklenmemesiydi. PAO-35A'nın ücretsiz ayrıştırması bunları artık denetimden önce görür. 363a0a33'te ayrıştırmanın göstermeyeceği ikinci bir ana kusur da vardı.
- Ücretsiz kontrolün göstermeyeceği ana kusur: 332b76ab (yeni modül, denetçi Fable).
- Beş düzeltme çağrısının ikisi taslağı iyileştirdi; üçünün belirgin yararı olmadı, birinde (18535f6f) bir modül kötüleşti.
- "Geçer" diyen dokuz denetimin hiçbiri teslimi değiştirmedi; ikisi küçük bir eksiği isteğe bağlı not olarak yazdı.

## Sınırlar

Örnek küçük, işlerin çoğu ölçüm denemesi ve birbirinin tekrarı. Yargıçlar Claude modelleriydi; taslakların çoğunu da Claude yazdı. Bu kayıttan denetçi modeller arasında sıralama yapılamaz. İlk işler eski kurallarla çalıştı.

## Öneri (onay bekliyor)

Risksiz test yazma işinde, teslim edilen testler kapalı süreçte kaynak koda karşı çalıştırılsın ve kaynağın kasıtlı bozulmuş kopyalarını yakalayıp yakalamadığına bakılsın. İkisi de geçerse denetim çağrısı atlansın; biri geçmezse ya da çalıştırılamazsa bugünkü denetim sürsün. Yeni modül ve riskli işte denetim kalır.

## Güncel durum

22 Aralık 2026: sahip öneriyi onayladı. Risksiz test yazma işleri için uygulandı, ayrıntı `karar-PAO-40A.md` dosyasında. Yukarıdaki "onay bekliyor" ifadesi artık geçerli değil.
