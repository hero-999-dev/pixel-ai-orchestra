# PAO-81A: Claude ve Mistral model listeleri kurulu CLI'dan okunur

Tarih: 31 Aralık 2026. Dayanak: sahibin yeni Claude ve Mistral modellerini listede bulamaması. Önceden yalnız Codex, Cursor, Antigravity ve Grok listesi soruluyordu; Claude ve Mistral listesi elle yazılıydı.

## Kurallar

1. Claude listesi Claude Code'un açılış yanıtından, Mistral listesi Vibe'ın yerel katalog dosyasından gelir. İkisinde de model çağrısı yapılmaz, oturum açılmaz.
2. Yanıttaki hesap bilgisi saklanmaz. Yalnız model kimliği, diğer adları ve düşünme düzeyleri tutulur. Planın açmadığı modeller gösterilmez.
3. Düşünme düzeyleri listeden gelir. Listede olmayan model için ölçülmüş eski düzeyler geçerlidir. Ultracode yalnız XHigh destekleyen Claude modellerinde sunulur.
4. Son liste saklanır. Okuma başarısız olursa önceki liste kalır.
5. Liste altı saatte bir, seçici açılınca en çok on beş dakikada bir ve yenile düğmesiyle hemen okunur. Vibe dosyası altı saatten eskiyse Vibe'ın yenilemesi arka planda istenir.
6. Çalışanların seçili modeli ve varsayılanı kendiliğinden değişmez. Aynı modelin iki adı varsa çalışanın kullandığı ad kalır.
7. Model seçimi çalışan penceresinin en üstündedir ve liste açık gelir. Sahip, yeni modelleri kapalı bağlantının arkasında bulamamıştı.
8. Ekipteki hiçbir çalışanın kullanmadığı her listelenmiş model, Proje ekibi penceresinde "Hesabındaki diğer modeller" başlığı altında kendi satırıyla görünür. Kendiliğinden ekibe girmez; sahip seçer. Seçilmemiş model ofiste karakter olarak durmaz. Bu satırın modeli değiştirilemez. Bir projede seçiliyse model listeden kalksa da satırı kalır.

## Sınırlar

- Yeni modeller için puan ya da kademe uydurulmaz; ölçüm gelene kadar boş kalır.
- Vibe on dakikadan yeni listeyi yenilemez. Yenileme 10-30 saniye sürer.
- Liste anlık kotayı doğrulamaz.
