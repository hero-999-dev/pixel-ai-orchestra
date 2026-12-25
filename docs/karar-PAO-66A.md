# PAO-66A: Ofis motorunun sabit kopyası

Tarih: 25 Aralık 2026. Dayanak: sahibin isteği. Motor değişince Orchestra bozulmamalı.

1. Orchestra motorun çalışma klasörünü okumaz. Derleme ve testler yalnızca `apps/office/engine` içindeki kendi kopyasını kullanır.
2. Kopya, motorun “EXPORT OFFICE” işinin ürettiği sürümlü paketten gelir. Paket bir kez yazılır, sonradan değişmez.
3. Yeni sürüm yalnızca `npm run office:engine` ile alınır. `--dry-run` neyin değişeceğini gösterir, `--id=` eski bir pakete döner.
4. Kopyanın her dosyası `apps/office/engine.lock.json` içindeki parmak iziyle karşılaştırılır. Kayıt git'tedir, kopya değildir. Böylece paketle birlikte kendi listesi de değiştirilse fark edilir.
5. Çizim ve hareket kaynakları ayrıca `studio.mjs` içindeki elle onaylı parmak izleriyle eşleşmelidir. Bu onay otomatikleşmez.
6. Alma yarıda kalırsa önceki kopya geri gelir.
7. İki depo birbirine bağlanmaz: alt modül, git bağımlılığı, depo adresi veya ortak otomasyon yoktur.

Bedel: motordaki düzeltmeler Orchestra'ya kendiliğinden gelmez. Depoyu yeni kopyalayan biri, motor paketi olmadan ofis ekranını derleyemez; bu önceden de böyleydi. Kurulum dosyasını indiren kişi etkilenmez.
