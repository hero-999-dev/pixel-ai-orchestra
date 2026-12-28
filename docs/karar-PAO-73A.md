# PAO-73A: Yarıda kalan emek kaybolmasın, sorular araya girmesin

Tarih: 28 Aralık 2026. Dayanak: 0.4.3 sonrası inceleme. Durdurulan bir sohbetin yazdıkları siliniyordu, Claude’un bildirdiği yenilenme saati her zaman okunamıyordu, kota sorusu ofisin üstünü örtüyordu.

## Ortak hafıza

1. Gelen kutusundan gelen ekip işleri ve tartışma planından başlatılan işler de bir proje notu önerebilir. Koşullar aynı kaldı: canlı iş, seçili proje, açık denetim ve açık ortak hafıza gerekir. Tek çalışana verilen iş, tek model işi ve prova not önermez.
2. Denetim düzeltmesi, sonradan eklenen talimat ya da başarısız testin onarımı teslimi değiştirirse veya dosya yazarken yarıda kalırsa eski not önerisi silinir. Sonraki denetim geçse de geri gelmez, çünkü not eski teslimi anlatır.
3. Gelen kutusu işinde “Onaylarken ortak hafızaya ekle” kapalı başlar, diğer işlerde açık. Sahibin seçimi ikisinde de geçerlidir.
4. Toplu onay yine not kaydetmez (PAO-51A kural 5). Gelen kutusu işlerine not gönderilmez, çünkü gönderilecek notları önceden gören kimse yoktur.

## Limit bilgisi ve devir

5. Başarısız bir Claude çağrısında programın kendi limit bildirimi (`rate_limit_event`) ve 429 kodu da okunur. Bildirim tanınmazsa eskisi gibi hata metnine bakılır. Başarılı çağrıdaki bildirim hesabı uyutmaz.
6. Şu durumlarda bildirim kota bitti sayılmaz: ek kullanım hâlâ açıksa, bildirim ek kullanımın kendi sınırıysa, sonuç başka bir hata kodu taşıyorsa ya da metin harcama sınırından söz ediyorsa.
7. “resets Dec 30, 5pm (Zone)” gibi tarihli metinler de okunur; yıl, dakika, yılbaşı ve saat değişimi hesaba katılır. Saat biliniyorsa hesap o ana kadar uyur, bilinmiyorsa 15 dakika. Metin iki yenilenme saati veriyorsa ilk yazılan geçerlidir. Devir kuralları değişmedi (PAO-59A kural 3).

## Yarıda kalan sohbet

8. Canlı bir sohbet durdurulursa, uygulama kapatılırsa ya da süre veya çıktı sınırı dolarsa önce bitmiş bir sonuç aranır (Claude, Cursor, Google). Sınır dolduysa bu sonuç gerçek kullanımıyla olağan teslim olur. Sahip durdurduysa iş durmuş kalır; yanıtın tamamı ve gerçek kullanım saklanır, ama teslim sayılmaz. Bu yanıt olağan teslim gibi yalnızca bilinen anahtar biçimlerinden arındırılır; kural 9’daki süzgeç yarım metin içindir.
9. Bitmiş sonuç yoksa görünen metnin son 8.000 karakteri `j.unfinished` içinde saklanır, hiçbir zaman `final` içinde değil. Son sözcük yalnızca yazılırken kesildiyse atılır. Cursor’ın araç kullanırken yinelediği bölümler bir kez saklanır. Gizlilik süzgeci metnin herhangi bir yerinde özel bilgi görürse hiçbir şey saklanmaz.
10. Metin “Tamamlanmadı” etiketiyle görünür. Metin yoksa bunu söyleyen tek satır çıkar; Mistral ve GLM çalışırken metin göstermediği için onlarda hep böyledir. Bildirilmeyen kullanım bilinmiyor olarak kalır, sıfır yazılmaz.
11. Bu metin onaylanmaz, öğrenmeye ve denetime girmez, sonraki mesaja eklenmez. İş sonradan tamamlanırsa silinir. Ekip adımları yarım metin saklamaz. “Tekrar gönder” ve süre sınırları değişmedi.
12. Gelen kutusu sonuç dosyasına ayrı bir `unfinished` alanı eklendi. `answer` yarım metni taşımaz. Bu, PAO-21D kural 4’ü genişletir. Duraklatılmış ve çağrı hakkı biten iş de bu alanı yazar; onların dosyasında eskisi gibi `answer` yoktur.

## Ultracode iptali

13. Davranış değişmedi, testle doğrulandı: iptal ve duraklatma Claude’u ve başlattığı programları bitirir, çağrı bir kez sayılır, başka çalışan devralmaz, yazılan dosyalar yarım sayılır ve iptal edilen işte geri alınabilir.

## Kota sorusu ve adlar

14. Kota sorusu artık kart değil, başlık çubuğu ile sayfa arasında tek satırdır. Bütün sekmelerde görünür, hiçbir şeyi örtmez ve üstüne bir iletişim kutusu açılınca kaybolmaz. **PAO-65A kural 2’deki “kart” böylece “satır” oldu.** Windows bildirimi ve limitler penceresi aynı kaldı.
15. Satır her seferinde tek hesabın tek süresini sorar, en az payı kalan önce gelir, birden çok soru varsa “1/n” yazar. Gösterilen soru yanıtlanana, kapatılana ya da geçerliliği bitene kadar yerinde kalır. Çarpı yalnızca o soruyu kapatır; PAO-65A kural 9 artık her süre için ayrı işler. Çift tıklamanın ikinci tıklaması sıradaki hesabı yanıtlamaz; satır kapanıp sayfa yukarı kayınca altta kalan düğmeye de basmaz. Kalan pay hesabın adından hemen sonra gelir. En küçük pencerede ad, kalan pay ve soru sekiz dilde de sığar; yenilenme saati ve “çalışmaya devam eder” cümlesi kesilebilir, ikisi de satırın üzerine gelince görünür.
16. Molada olanın kısa etiketi, ekipte aynı ilk sözcüğü taşıyan başka biri yoksa yalnızca ilk sözcüktür. Aynı modelin başka hesabı da ekipteyse hesap harfi eskisi gibi kalır. Masadaki ad ve üzerine gelince çıkan tam ad değişmedi.

## Antigravity programı

17. `agy` önce PATH içinde, sonra kendi kurucusunun kullandığı iki klasörde aranır: `%LOCALAPPDATA%\agy\bin` ve `~/.local/bin`.

Değişmeyenler: kota sorusu yanıtlanmadıkça iş sürer ve biten kota sorulmadan molaya girer (PAO-71A).

Bedel: soru beklerken sayfa 46 piksel aşağı iner; büyük pencerede ofis yaklaşık %7 küçülür.

## Bilinen sınırlar

- Uygulama çökerse ya da bilgisayar birden kapanırsa yarım metin kaybolur.
- Kendini Claude’dan ayıran bir yardımcı program iptalden sonra da dosya yazabilir. Uygulama onu izlemez. Geri alma, sonradan değişen dosyaya dokunmaz.
- Limit bildiriminin adları kurulu programda görüldü, biçimi gerçek bir reddedilmiş çağrıda görülmedi; testler uydurma çıktı kullanır. Canlı akış olmadan çalışan Claude bildirim yazmaz, o zaman yalnızca hata kodu ve metin vardır.
- Yalnızca bir modele ait haftalık limitte hesap günlerce uyumaz; 15 dakika dinlenip yeniden denenir. Limit sürerse her deneme bir ret alır.
- Not önerisi, teslimi değiştiren her adımda silinir: denetim düzeltmesi, sonradan eklenen talimat ve başarısız testin onarımı. Yeni öneri istenmez.
- Kısa etiket kesilen adların hepsini çözmez. Varsayılan ekipte yalnızca Mistral ve GLM’in etiketi kısalır.

Denendi: sahte programlar ve geçici klasörlerle testler; kota satırı gizli bir deneme penceresinde üç pencere boyunda ve dört dilde. Denenmedi: gerçek model çağrısı, paketlenmiş uygulama ve gerçek fare. Yarım metin ile not kutusu yalnızca üretilen sayfada denetlendi, açık pencerede değil.
