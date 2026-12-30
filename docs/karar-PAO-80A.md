# PAO-80A: Arayüz örnek taslağa göre yenilendi

Tarih: 2026-12-30

## Karar

- Çalışma biçimi (Akıllı, Tek, Üret + denetle, Ekip, Tartış) sohbet başındaki beş düğme yerine mesaj kutusunun üstündeki tek listeden seçilir. Prova / Canlı aynı satırdadır.
- Üst çubuk 65 piksel, seçili sekme altı çizgili. ClaWus özeti yalnızca sol panel kapalıyken üst çubukta görünür. Açıkken sol alttaki "Limit ve bağlantılar" satırındadır.
- Projesiz sohbet, proje listesinin son satırıdır.
- Ofisin üstünde proje yolu, işin başlığı ve durumu yazar. Duraklat düğmesi de oradadır.
- Ofisin altında işin adımları numaralı görünür: biten, süren ve sıradaki. Adımları `lib/steps.mjs` işin kendisinden okur. İşte olmayan adım yazılmaz.
- Karakterlerin ofisteki yerleri değişmedi.

## Denetim

- Bütün testler geçti. Adımlar için `tests/steps.case.mjs` eklendi.
- Sekiz dil 1540, 1100 ve 940 piksel genişlikte ölçüldü: taşan veya kesilen denetim yok.
- Önizlemede denetimler tek tek tıklandı ve süreleri ölçüldü. Gerçek model çağrısıyla denenmedi.
