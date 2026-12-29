# PAO-70A: Ultracode, Claude’un kendi düşünme düzeyi

Tarih: 26 Aralık 2026. Dayanak: sahibin isteği. Claude Code’un sunduğu en üst düzey, Codex’in kendi düzeyleri gibi mevcut düşünme listesinden seçilsin; ayrı bir kutu ya da ayar olmasın.

1. Düzey sabit yazılmaz, kurulu Claude Code’dan öğrenilir. Uygulama hesap ve model bilgisini tazelerken programı istemsiz ve boş girdiyle çalıştırır. Program düzeyi denetler, girdi olmadığı için durur; hiçbir modele ulaşılmaz. “Input must be provided” gelir ve “Unknown --effort value” gelmezse düzey vardır. “Unknown --effort value” gelirse yoktur. Başka her sonuç bilinmiyor sayılır ve son kesin yanıtı değiştirmez. Aynı program dosyası bir kez sorulur; yanıt alınamazsa en çok üç kez, sonra yalnızca sahip yenilediğinde. Son olumlu yanıt uygulama kapanınca da saklanır. Codex listesinin yenilenmesi onu silmez.
2. Ultracode listede en sondadır, adı her dilde aynıdır ve varsayılan orta düzey değişmez. Seçilmiş düzey, kurulu sürüm onu artık sunmasa da kişide kalır; o zaman çağrı XHigh ile yapılır ve bu yazılır. Sunulmadığı sürece yeniden seçilemez.
3. Aşama tavanları için Ultracode, Max’in üstünde sayılır ve aynı kurallarla düşürülür. Uygulama hiçbir kişiyi kendiliğinden bu düzeye çıkarmaz. Yerine geçen başka bir Claude çalışanı kendi düzeyiyle çalışır.
4. (Yedek düzey PAO-78A ile Medium oldu.) Alt ajanlar tam erişim ister. Çağrıda gerçekten kullanılan erişim tam değilse, istek dosya değiştirmiyorsa ya da kurulu sürümde düzey yoksa çağrı XHigh ile yapılır. Program çağrıda alt ajan aracını sunmadıysa kayıt yine XHigh olur. Kayıtta, mesajda ve analizde çalışmayan bir Ultracode yazmaz; nedeni işin akışında tek satırdır. Seçilen düzey ayrıca saklanır.
5. Ultracode çağrısı 60 dakika sürebilir. Program alt ajanlarını en çok 45 dakika bekler ve aynı anda en çok dördünü çalıştırır. İş başına sayı sınırı yoktur.
6. İstemin sonuna kısa bir kural eklenir: yalnızca bölünmeye değer iş bölünür, ajanlar yalnızca proje klasöründe çalışır, aynı dosyayı birlikte değiştirmez, dal, çalışma ağacı ve commit oluşturmaz, hepsi bitmeden son yanıt verilmez.
7. Alt ajanlı bir çalıştırma iki başlangıç ve iki sonuç yazar. Yanıt son sonuçtur. Kullanım, son sonuçtaki toplamdan bir kez okunur; bu toplam alt ajanları da içerir. Toplam yoksa kullanım tahmini olarak işaretlenir. Ekranda ara mesaj değil son turun metni kalır. Alt ajanlar bitmeden duran bir çalıştırma yanıt sayılmaz.
8. Diğer düzeylerin ve diğer bağlantıların komutu, ortamı ve süresi değişmez.

Ekran: kişi odasında yalnızca Ultracode seçiliyken düzey listesinin altında tek satır açıklama durur. Onay kutusu ve ek soru yoktur.

Bedel: alt ajanlar hesabın sınırını hızlı tüketir ve ne kadar tüketecekleri önceden bilinmez. Uygulamanın çağrı sayısı bir artar, ajanların sayısı görünmez.

Denendi (Claude Code 2.1.358, gerçek çalıştırma): düzey yardım metninde yazmadığı hâlde kabul ediliyor, küçük modelde de; bilinmeyen bir düzey yalnızca uyarı verip varsayılanla sürüyor; iki ajanlı bir çalışma, uygulamanın kullandığı seçeneklerle tek çağrının içinde bitiyor. Kaydedilen akışta iki sonuç sona birlikte geldi; iki sıra da testlidir.

Gerçek programla denenmedi: uygulamanın keşif sorusu, alt ajanlar çalışırken iptal, onaysız tam erişim, bir çalıştırmada birden çok model ve parça parça gelen metin. Bunlar sahte programla testlidir.

Yapılmadı: ajanları tek tek gösterme, ajan sayısı ayarı ve Ultracode’u uygulamanın seçmesi.
