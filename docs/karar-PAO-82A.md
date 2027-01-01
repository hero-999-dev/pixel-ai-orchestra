# PAO-82A: Başarısız Vibe çağrısının hata metni iş kaydına eklenir

Tarih: 1 Ocak 2027. Dayanak: 31 Aralık 2026 denemesinde Vibe'ın 139 saniye sonra 2 koduyla kapanması. Kayıtta yalnız genel uyarı vardı, neden bulunamadı.

## Kurallar

1. Vibe çağrısı hata koduyla biterse, Vibe hata bildirirse ya da süre veya çıktı sınırında durdurulursa hata metni uyarının yanında ayrı bir alanda saklanır. Sahibin durdurduğu ve başarılı çağrılarda saklanmaz.
2. Önce Vibe'ın bildirdiği neden, sonra yazdırdığı metnin sonu alınır. Toplam en çok 600 karakterdir.
3. Kısaltmadan önce temizlenir: anahtar, parola, oturum ve hesap kimliği, e-posta, IP adresi, uzun kimlik dizileri, dosya yolları ve adreslerin sunucu adından sonrası gizlenir. Denetim karakterleri ve her çalışmada yazılan anahtarlık satırı atılır.
4. Modelin yarım yanıtı hata metni sayılmaz.
5. Metin başka modellere gönderilmez; uyarının kendi metnini, hata sınıfını ve devir kararını değiştirmez.
6. Ekranda uyarının altında "Programın hata metni" satırı kapalı gelir; sahip açar. Tartışmada, katılmayan sesin satırındadır.

## Sınırlar

- Yalnız Vibe ile çalışan modelleri kapsar.
- Vibe hiçbir şey yazmazsa satır görünmez.
- Temizleme bilinen biçimleri tanır; hiçbir biçime uymayan gizli bir sözcüğü tanıyamaz.
