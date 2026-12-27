# PAO-68A: Token kullanımı iki yönlü paylaşılır

Tarih: 26 Aralık 2026. Dayanak: sahibin isteği. Orchestra token kullanımını ClaWus’tan alır, kendi harcadığını da ona bildirir.

1. ClaWus 2.15.0 ve sonrası günlük token toplamlarını `office-usage-v1.json` dosyasındaki `tokens` alanına yazar. Her gün ve abonelik için üç sayı vardır: girdi, önbellek, çıktı.
2. Orchestra bu toplamları Analiz ekranındaki “Bu bilgisayardaki tüm kullanım” bölümünde gösterir. Bölüm seçili döneme uyar. Alan yoksa bölüm görünmez.
3. Orchestra’nın harcadığı tokenlar kendi kullanım kaydındadır. ClaWus bu kaydı salt okunur açar. Yalnızca bitmiş, canlı ve sayacı sağlayıcıdan gelen çağrıları alır. Ayrı bir aktarım dosyası yoktur.
4. Mistral çağrıları Vibe’ın kendi kaydında zaten vardır. ClaWus onları Orchestra’dan ikinci kez almaz.
5. İki toplam birbirine eklenmez. ClaWus toplamı Orchestra çağrılarını içerir. Orchestra’nın payı aynı satırda ayrıca yazar.
6. Sayaç bildirmeyen çağrı toplama girmez ve sıfır sayılmaz.
7. İki yönde de yalnızca sayılar geçer. Görev metni, proje adı, yanıt ve anahtar geçmez.

Bedel: ClaWus bu sayımı en çok on dakikada bir yeniler, son çağrılar bölümde geç görünebilir. ClaWus kurulu veya açık değilse bölüm boş ya da eski kalır; saati başlıkta yazar.
