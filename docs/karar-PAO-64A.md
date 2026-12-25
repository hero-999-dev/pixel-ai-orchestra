# PAO-64A: Arayüz ve kılavuz sekiz dilde

Tarih: 25 Aralık 2026. Dayanak: sahibin isteği; diller ve sıraları sahibin proje haritası sayfasıyla aynıdır.

1. Diller: İngilizce, Türkçe, Lehçe, Almanca, Fransızca, İtalyanca, İspanyolca, Portekizce (Brezilya yazımı). Dil, üstteki menüden veya ofis ayarlarından seçilir.
2. İlk açılışta dil Windows dilinden gelir; desteklenmiyorsa varsayılan kullanılır. Seçilmiş dil değişmez.
3. Kaynak metin Türkçedir ve anahtar görevi görür. `lib/en.mjs` İngilizceyi, `lib/lang/*.mjs` ötekileri, `guide/lang/*.mjs` kılavuzu tutar. Eksik metin önce İngilizceye, sonra Türkçeye düşer.
4. Sayıyla kullanılan sözcükler dilin kendi çoğul kuralını izler (`counts`). Söz sırası değişen cümleler `{ad}` yer tutucularıyla kurulur; değerler çevrilmez ve taranmaz.
5. Model, işin başladığı arayüz dilinde yanıt verir. İş sürerken dil değişirse o işin dili değişmez.
6. Ad, ileti, dosya içeriği ve sağlayıcı yanıtı hiçbir zaman çevrilmez.
7. Ofis sahnesindeki durum yazıları da dile uyar; motor sözcükleri uygulamadan alır.
8. Test, bütün dillerde aynı metinleri, aynı yer tutucuları, eksiksiz çoğul biçimleri ve aynı kılavuz yapısını zorunlu tutar.
9. Akıllı mod güvenlik, ödeme ve veri silme risklerini sekiz dilde tanır. Bu yalnızca denetim ekler; var olan Türkçe ve İngilizce ölçü değişmez.

Bedel: yeni bir metin yedi dile çevrilmeden test geçmez. Çeviriler modelle yapıldı ve ayrı modellerle gözden geçirildi; anadili konuşan biri okumadı.

Yapılmadı: “beş kola böl”, “üç kişi oylasın” gibi ekip komutları ve hafif iş tanıma yalnızca Türkçe ve İngilizcedir. Öteki dillerin kılavuzu bu komutları İngilizce verir. Bu dillerde hafif iş tanınmazsa sıradan iş gibi yürür.
