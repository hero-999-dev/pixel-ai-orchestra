# PAO-61A: Kalan test teslimi durdurur, biten iş haber verir

Tarih: 25 Aralık 2026. Dayanak: 25 Aralık karşılaştırmasının ilk ve dördüncü eksiği.

## Kalan test

1. En yeni yerel testi kalan ekip teslimi **tutulur** ("Test kaldı"). Kayıttaki durum `review` olarak kalır; tutulma testin sonucundan hesaplanır (`testHeld`).
2. Tutulan iş hiçbir yerde hazır görünmez: durum etiketi, ofis sırası, geçmiş, sohbet, son not ve gelen kutusu sonucu testin kaldığını söyler.
3. Sohbetteki ana düğme "Düzeltme iste" olur. Taslağa komut ve çıktının son 1.500 karakteri yazılır; sahip göndermeden önce düzenler.
4. Onay yine mümkündür, ama yalnız uyarı okunup açıkça kabul edilirse (PAO-58A).
5. Test yeniden çalışıp geçerse tutma kalkar.
6. Sonuç vermeyen test (boş, eskimiş, çalışmamış) işi tutmaz. Eski uyarı kuralı sürer, son not bunu söyler.
7. Otomatik test kapalı gelmeye devam eder, çünkü projenin kodunu çalıştırır. Test komutu tanınan projede teslim penceresi açmayı önerir ve onay ister.

## Windows bildirimi

1. Çalışma bitince ve pencere önde değilken gösterilir: onay bekleyen teslim, kalan test, plan onayı, hazır yanıt, duran iş, sınırda duran iş.
2. Sahibin duraklattığı veya iptal ettiği iş ile kendiliğinden sürecek kota beklemesi için gösterilmez.
3. Yalnız iş ve proje adı yazılır. Gizli bilgi süzgecinden geçer; yanıt, sorun metni ve dosya yolu girmez.
4. Tıklayınca pencere öne gelir ve iş açılır. Açık bir pencere varsa iş değiştirilmez, kısa bir ileti çıkar.
5. Ofis ayarlarındaki "Windows bildirimleri" ile kapatılır; açık gelir.
6. Bildirimdeki bir hata işi etkilemez. Kendi kendini sınama ve önizleme bildirim göstermez.

## Denetim sonrası

Altı ajanlık denetimde bulunup düzeltilenler:

- Sahibin başlattığı test, otomatik testin sonucunun yerini alır; sonra eskirse iş yeniden "Test kaldı" olmaz, "sonuç vermedi" uyarısı kalır. Eskiyen otomatik test kalmışsa iş yeni test çalışana kadar tutulur.
- Listeler proje sürümünü ve açık işin diskten okunan durumunu izler. Açık olmayan bir işin dosyası uygulama dışında değişirse liste, iş açılınca güncellenir.
- Düzeltme taslağında test çıktısı sınırı aşmaz; denetim notu kısalır.
- Otomatik test önerisi, düşük riskli işte denetimin atlanacağını da söyler.
- Bildirim, projenin uygulamada görünen adını kullanır.
- Kurulu uygulamada denenince görüldü: Windows'ta küçültülmüş pencere hâlâ önde sayılıyordu ve bildirim gelmiyordu. Küçültülmüş pencere artık önde sayılmaz.
