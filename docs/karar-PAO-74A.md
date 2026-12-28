# PAO-74A: Tek model sohbetinde bir mesajı ikinci modele denetletme

Tarih: 28 Aralık 2026. Dayanak: 0.4.4 sonrası inceleme. Tek modelle konuşurken bir yanıtı denetletmek için projenin modunu değiştirmek, sonra geri almak gerekiyordu.

## Kurallar

1. Tek model modunda, canlı çalışmada mesaj kutusunun üstünde “İkinci model denetlesin” düğmesi vardır. Provada, diğer modlarda ve tek bir CLI bağlantısıyla süren konuşmada görünmez. Kapalı başlar. Alçak pencerede başka bir seçeneğin yanındaysa yalnız simgesi, açıkken bir de çağrı sayısı görünür; böylece üstteki yanıta yer kalır.
2. Açıkken yalnız o mesaj “Üret + denetle” yolundan gider: seçilen model yanıtlar, farklı bir model denetler, toplam iki çağrı. Yeni istem, sınıflandırıcı ya da otomatik öneri yoktur. Projenin kayıtlı ayarı değişmez.
3. Kararı sunucu verir. `secondCheck` yalnızca tam olarak `true` ise ve proje canlı tek model modundaysa işler. CLI bağlantısı, düzeltme, tartışma planı ve gelen kutusuyla başlayan işlerde yok sayılır. Gelen kutusu dosyasında bu alan bilinmeyen alan olarak reddedilir.
4. Ekipte en az iki farklı model gerekir. Yoksa düğme kapalıdır ve nedenini söyler. Düğme açıkken ekip küçülürse seçim açık kalır ve gönderim var olan iletiyle reddedilir; mesaj denetimsiz gönderilmez, taslak silinmez.
5. Seçim taslağın parçasıdır. Gönderilmemiş metnin altında kendiliğinden kapanmaz, başarılı gönderimden sonra kapanır. Gelen kutusu taslağın altına bir CLI konuşması açarsa açık seçim orada da görünür ve geçerli kalır.
6. Açıkken dağılım tahmini, üst satır, yardım satırı ve gönder düğmesi iki çağrıyı söyler.
7. Denetlenen iş, düz sohbetten farklı olarak onay bekler. Sonraki mesaj, ekip teslimlerinde olduğu gibi onayı beklemeden de ona bağlanabilir ve düğme yeniden açılmadıkça yine tek modelle gider.
8. Denetim düzeltme isterse “Düzeltme iste” tek model projesinde de çalışır, ama yalnızca iki model seçilerek. Önceden bu pencere tek model modunda hep reddediyordu; denetlenen iş çıkmaza girerdi.

Değişmeyenler: “Üret + denetle” kuralları, denetçi seçimi, gelen kutusu ve düz sohbet. Denetçi molada ya da hazır değilse bugünkü “Üret + denetle” davranışı geçerlidir.

## Yapılmayanlar

- **Token sorusu ve otomatik ekip önerisi eklenmedi.** Tek modelle yapılan 198 işin 188’i gelen kutusundan geldi, yalnız 10’unu sahip yazdı. Öneri, kayıtlı 10 projenin hiçbirinde görünmeyecekti. Böyle bir soru ya da öneri neredeyse hiç işe yaramadan ekranda yer kaplardı.

## Bilinen sınırlar

- Konuşmanın ortasında denetlenen mesaj, ekip işleri gibi yalnız bir önceki işin özetini görür; düz sohbetin taşıdığı önceki mesajları görmez. Ondan sonraki düz mesaj da yalnız denetlenen işin özetini alır.
- Bu iki çağrıda otomatik devir ve gizli tekrar yoktur. Denetçi yanıt veremezse yanıt denetimsiz olarak onaya düşer ve ekran bunu söyler.
- Denetlenen iş karar kuyruğunda görünür ve ekip işlerinin koşullarıyla proje notu önerebilir.

Denendi: sahte model yanıtlarıyla sunucu yolu, taslak kuralları, mesaj kutusundan sunucuya gönderim, sekiz dilde üretilen sayfa ve gizli pencerede 940x660 yerleşim ölçümü. Açık deneme penceresinde düğme açılıp kapatıldı, dağılım tahmini ve mod değiştirme denendi. Denenmedi: gerçek model çağrısı ve gerçek fare.
