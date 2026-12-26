# PAO-67A: Kurulan sürümün kendi veri klasörü

Tarih: 26 Aralık 2026. Dayanak: sahibin onayı. İndirilen uygulama ayarlarını “Test Orchestra” adlı klasörde tutmamalı.

1. Kurulum dosyasıyla kurulan sürüm `%APPDATA%\Pixel AI Orchestra\pixel-office` kullanır. Yerel Test kopyası ve kaynaktan çalıştırılan sürüm `%APPDATA%\Test Orchestra\pixel-office` içinde kalır.
2. Ayrımı `resources/orchestra-public.json` işareti yapar. İşaret yoksa eski klasör kullanılır. `office:install` işareti Test kopyasına taşımaz, işaretli bir kurulumu da güncellemez.
3. Yeni klasör yoksa ve eskisinde kayıt varsa, uygulama ilk açılışta veri tabanını, ayarları, anahtarların kilidini ve gelen kutusu geçmişini kopyalar. Önbellekler kopyalanmaz.
4. Eski klasöre yazılmaz, eski klasör silinmez. Kopya geçici klasörde hazırlanır, bütünlüğü denetlenir, tek adımda yerine konur. Yarım kopya kullanılmaz.
5. Aynı iş iki kopyada birden çalışmasın diye bekleyen görevler kopyada duraklatılır. Gelen kutusunda henüz okunmamış dosyalar kopyalanmaz.
6. Eski sürüm açıkken kopya alınmaz. Kullanıcıya kapatması söylenir ve yeni sürüm açılmaz. Kopya başarısız olursa da boş ayarlarla açılmaz.
7. Kurulum kimliği değişmez. Böylece 0.4.0 kullananlarda ikinci bir uygulama oluşmaz.

Bedel: kopyadan sonra iki klasör birbirinden ayrıdır, eşitlenmez. Gelen kutusunu dış bir araçla kullananların yeni yolu vermesi gerekir. Kurulum dosyası Test kopyasının üzerine kurulursa o kopya da yeni klasöre geçer.
