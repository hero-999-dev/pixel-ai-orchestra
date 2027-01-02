# Pixel AI Orchestra 0.4.12

Kılavuz: [English](../../docs/office/guide/en.html) · [Türkçe](../../docs/office/guide/tr.html) · [Polski](../../docs/office/guide/pl.html) · [Deutsch](../../docs/office/guide/de.html) · [Français](../../docs/office/guide/fr.html) · [Italiano](../../docs/office/guide/it.html) · [Español](../../docs/office/guide/es.html) · [Português](../../docs/office/guide/pt.html) · [Teknik kaynaklar](../../docs/office/sources.md)

Bu sürümde sol panelden proje ve ekip seçilir, orta alanda Pixel Pomo Engine ile çizilen stüdyo, sağda sohbet bulunur. Üst çubukta **EN** veya **TR** ile dili değiştir. Uygulama açıkken **F1** kılavuzu açar.

## Akıllı dağılım ve proje hafızası

Yeni projelerde **Akıllı** seçilidir. Basit bir görev tek çağrıyla dönebilir. Bağımsız göz gereken işte iki çağrı, iki iş kolunda plan ve kontrol dahil beş çağrı, geniş bir tartışmada olağan ayarlarla on iki çağrı beklenir. Tahmin yazarken değişir. Tek model isteği veri kaybı, güvenlik, ödeme ve açık denetim gereksinimini kaldırmaz. Kol sayısı, onay adımı, uygun hesaplar ve tavan kararı etkiler.

**Ctrl + 6** ile projeye karar, tercih, mimari veya ders ekle. Göndermeden önce eklenecek notları gör. Canlı görevde bu notlar yöneticiye, çalışanlara, oylayanlara ve denetçiye aynı proje kapsamında gider. Bir notu kapatırsan sonraki çağrılardan düşer. Projesiz sohbet ve prova bu notları kullanmaz. Ekleme sayısı yalnızca notun istek metnine girdiğini gösterir. Doğrulama notları ayrı ve yereldir.

Bir çalışana tıkla. Solda ayarlar, sağda o çalışanın istekleri, görevleri, yanıtları ve dosyaları var. Sağ taraftan aynı modele yazabilir, eski bir çalışmaya dönebilir veya canlı akışı izleyebilirsin. Sağlayıcı açık metin gönderdiğinde canlı taslak görünür. Diğerlerinde durum ve süre görünür, yanıt tamamlanınca eklenir. Gizli düşünceler ve ham komut çıktısı gösterilmez.

**Ctrl + 7** ile son 30 gündeki canlı sonuçları karşılaştır. Öğrenme, proje, hesap, model, düşünme düzeyi ve çalışma aşaması aynı olduğunda en az üç uygun çağrıdan sonra sınırlı bir katkı yapar. Sonuçta kullanıcı değerlendirmesi, uygulanan ve yeniden yazılan öneriler, bağımsız görüş ve proje testleri ayrıdır. Haftalık ve aylık yenileme yaklaşırken kullanılabilir fazlaya öncelik verilir. Kısa pencere ve ayrılmış kota her zaman korunur.

**İş kolu ve oy sayısı** ayrı isteklerdir. “İşi beş kola böl, üç kişi oy versin” dediğinde proje ayarları, bütçe, uygun modeller ve eşzamanlı iş sınırı korunur. **Dağılımı gör** altında istenen ve planlanan sayıları karşılaştır. Benzer adımlarda en az üç başarılı ve ölçülmüş çağrı varsa son 30 günün ortancası ve orta yüzde 50 aralığı gösterilir. Yeterli veri olmayan adımlar toplamın dışında kalır.

**Yeni deneme** için başarısız CLI çağrısında **İsteği yeniden düzenle** seç. Bir not ya da sohbet geçmişi göndermeden önce ekrandaki paylaşımı kontrol et. Yeni çağrı ayrı ölçülür. İlk kayıt geçmişte korunur. Kartın sağ üstündeki **Ana sohbette göster** seçili görevi açar.

**Tekrar denenecek örnekler** girdi, beklenen ve öngörülen sonuçları gösterir. Proje testinin sonucu ayrı gösterilir. Bir denetçi teslimdeki dosyalardan birini yazdıysa bağımsız onay veremez. Düzeltme taslağında ortak notları paylaşmak için **Ekle** seç. Doğrulama notun yalnızca bilgisayarında kalır.

## İlk kullanım

1. **Projesiz sohbet** ile doğrudan bir modele yaz veya sol paneldeki + ile bir proje ekle. Klasörsüz projelerin de kendine ait geçmişi vardır.
2. **Prova** ile bir akış dene. Ekrandaki durumlar örnek yanıtlarla değişir. Model çağrısı, ücret ve proje yazımı yoktur.
3. **Limit ve bağlantılar** bölümünde abonelikleri kontrol et. Kurulu komut satırı aracı, açık oturum, model erişimi ve kota ölçümü ayrı bilgilerdir.
4. Ofisin üstündeki **kişilik ekip** düğmesinden projede çalışacak modelleri seç. Sağ panelde yöneticiyi seç. Akıllı kararı kullanabilir veya elle seçim yapabilirsin. **Tek model** doğrudan yanıt verir; önemli bir mesajda **İkinci model denetlesin** düğmesi yalnızca o mesajı iki çağrıyla denetletir. **Üret + denetle** için bir model teslimi üretir, ikincisi bağımsız kontrol yapar. **Ekip** seçeneğinde önce plan, paralel iş kolları, eleştiri, yanıt ve oylama gelir.
5. Mesaj kutusundaki rota simgesiyle **Canlı dağılım tahmini** ekranını aç. Tahmin, mevcut hesapları, kotaları, görsel sayısını ve taslaktan yerel olarak belirlenen görev türünü kullanır. Model çağrısı yapılmaz. Bir aboneliği açıp son kullanımı incele. **Adımları göster** ile model, sürüm, düşünme düzeyi, hesap ve seçim gerekçesini gör. Yönetici planı ve yeni ölçümler atamaları değiştirebilir.
6. **Canlı** modunda gönderdiğin içerik seçilebilir sağlayıcılara gider. Yalnızca istediğin hesapları ekibe dahil et. Tek bir modelde kalmak için otomatik devri kapat.

## Hesap eşleştirmesi

| Bağlantı | Ofisteki roller | Hesap sınırı |
|---|---|---|
| ChatGPT · Codex | Astra, Sol, Terra ve ek Codex modelleri | Aynı Codex hesabı. Sadece bildirilen pencereler kullanılır. |
| Claude Code | Fable, Opus, Sonnet, Haiku | Ortak limitler ve varsa modele özgü limitler birlikte işler. |
| Google · Antigravity | Gemini 4 Neon, Gemini 4 Carbon, Gemini Helium, Gemini 4 Hydrogen, Google üzerinden Opus ve Sonnet | Gemini ve dış modellerin kota grupları ayrı izlenir. Helium kimliği bir sürüm numarası bildirmiyor. |
| Mistral · Vibe | Mistral 4 ve **GLM 5.3** | İki model aynı Vibe kotasını tüketir. GLM için kullanılan takma ad `glm-5-3`. |
| Cursor | Grok, Composer ve isteğe bağlı Astra, Fable, Opus | ClaWus 2.1.4, CLI oturumunu önceliklendirir. Aylık tutar doğrulanırsa yalnızca toplamda sayılır. Sistem korumalı oturumda CLI çalışırken tutar bilinmeyebilir. |
| ClaWus | Claude, Codex, Google, Mistral, Cursor | GLM ve Grok ayrı abonelik olarak ölçülmez. |
| Ücretli API | OpenAI, Anthropic, Google, Mistral, Z.ai, xAI | Her sağlayıcı için anahtar, model, USD birim fiyat ve aylık tavan gerekir. Başlangıçta kapalıdır. |

Çalışan ayrıntısında **Listeden seç** ile kimlikleri ara, gerekirse listeyi yenile. Modelin ofisteki adını değiştirebilirsin. Aynı abonelikte bir kimliğe ikinci ad vermek yeni oy hakkı sağlamaz. Bir yazar farklı bir adla kendi işini inceleyemez. Hesabının sağladığı model kimlikleri değişebilir. Bilinmeyen limitleri doldurmak için eldeki dolar bakiyesinden bir kota yüzdesi türetilmez. Elle belirlenen çağrı tavanı, sağlayıcının ölçtüğü yüzdeden ayrı işler.

## İş akışı ve kontrol

Kotalar yeterliyken boş bir aylık hesaba verilen ek öncelik azalır. Böylece iş kolunun konusu ve bağımsız kontrol için modelin becerisi daha fazla önem taşır. Mola kararların, devam eden işlemler, bağlantı durumu ve ücretli API kuralları geçerliliğini korur. Kıyaslama, proje geçmişinden öğrenme ve yenilemeye göre dağıtma ayrı ayrı kapatılabilir.

Aynı model birden fazla hesapta açıkken masada hesap adı görünür. Mola etiketinde **Opus C** Claude Code, **Opus G** Google, **Opus Cu** Cursor anlamına gelir. Abonelikler arasında devir yapılabilir. Aynı modelin farklı hesapları ve düşünme seviyeleri bağımsız oy oluşturmaz. Son denetçi teslimin yazarından farklı bir modeldir. Mümkün olduğunda iş kollarını yazmamış bir model tercih edilir.

- Elle seçilen Ekip modu olağan ayarlarla beş iş kolu, en çok üç eşzamanlı adım, bir eleştiri turu, iki bağımsız oy ve son kalite kontrolüyle 14 çağrı yapar. **Her iş kolunu incele** aynı koşullarda 20 çağrı kullanır. Son kontrol kapalıysa 13 veya 19 çağrı gerekir. Varsayılan tavan 24. Yeniden denemeler bu tavandan düşer.
- **Üret + denetle** en fazla iki otomatik çağrı yapar. Üreticiye ve denetçiye aynı görseller gider. Akıllı mod, devralma açıksa ve proje tavanı izin verirse başarısız aşama için tekli ve ikili akışlarda bir, çok kollu akışlarda iki ek çağrıya yer ayırır. Denetçi sorun bulursa yazar bir kez düzeltir ve düzeltilen sürüm yeniden denetlenir. Bu iki çağrı yalnızca sorun çıkınca ve proje tavanının içinde yapılır, devralma kapalıyken de geçerlidir. Kullanılmayan hak harcanmaz. Aynı temel modelin başka bir sağlayıcısı veya efor seviyesi bağımsız denetçi olarak seçilemez.
- Teslim ekranında seçilen dosyalar, seçim yapılmadıysa her yolun son tam önerisi incelenir. Test çıkış kodu ve tanınan test sayısı kullanılabilir. Ham günlük yerelde kalır. Eksik içerik, boş veya geçersiz test, değişen seçim ya da diskle uyuşmayan dosya geçerli bir uygunluk sonucunu engeller. Kararı kullanıcı verir.
- **Düzeltme iste** önceki teslimi korur. Sürüm seçerek önerileri veya güncel dosyaları paylaş. **İki modelle düzelt** yalnızca bu iş için iki ayrı CLI modeli, ücretli API kapalı ve otomatik tekrar kapalı bir akış açar.
- Model ve efor isimlerinin yanında hesap yoluna bak. **Molada** moladaki herkesi ve dönüş zamanlarını gösterir. Ofis tek kattır: **Boşta** olanlar sağdaki dinlenme köşesinde kitap, kahve, müzik, gazete ve telefonla vakit geçirir, çağrılınca masasına yürür. Bir Claude Code kotasının dolması Google üzerinden Opus’u kapatmaz.
- Çalışan panelindeki [BenchLM](https://benchlm.ai/) ve [CursorBench 4.1](https://cursor.com/cursorbench) verileri 20 Aralık 2026 tarihli yerel bir özettir. Canlı dağıtımda isteğe bağlı bir tercih puanı verir. Model eforu eşleşmediğinde CursorBench alanı boş kalır. Hesap, bütçe, fotoğraf desteği ve kota sınırları her durumda geçerlidir.
- Yönetici planına müdahale etmek için **Önce planı göster** seçeneğini etkinleştir. Görev ayrıntılarında her kolun çıktısını, eleştiri ve yanıtlarını, yöntemleri, oyları, devralma gerekçelerini ve kullanımını incele.
- Aynı projedeki işler sıraya alınır. Aynı anda en fazla üç proje çalışır. Kotasını bekleyen görev bir çalışma yeri tutmaz. Uygulama kapalıyken çağrı yapılmaz.
- Tahmini molalarda **≈** görünür. Kesin süre gelmezse ilk kontrol 15 dakika sonra yapılır. Gerekli birden çok pencere kapalıysa ilgili hesabın bütün engelleri hesaba katılır.
- Ofiste yürüyüş, ziyaret, kâğıt teslimi, ortak toplantı ve dinlenme durumları kaydedilen olayları izler. Görsel oynatma hızını ayarlamak çalışma hızını değiştirmez. Çalışana tıklayarak ayrıntısını aç.
- Çalışan canlı ekip işine **Talimat ekle** ile ek yapılabilir. O anda çalışan adım talimatı görmez, sonraki adım görür. Yetişmeyen talimat uyarı olarak kalır ve düzeltme isteğine hazır gelir.
- Teslimi onaylamak proje dosyalarını değiştirmez. Değişikliği ayrıca seçip uygulamak gerekir. Geri alma yalnızca dosya uygulamadan sonra değişmediyse mümkündür. Test komutu proje kodu çalıştırır. Yalnızca güvendiğin projelerde, komutu inceleyerek başlat.

**Ücretli bağlantılar** için üç dağıtım seçeneği vardır. Varsayılan olarak uygun abonelikler önceliklidir. Dağılımı API’lerle dengeleyebilir veya proje için ücretli bağlantıları kapatabilirsin. Doğrudan seçilen uygun yönetici ve yanıtı düzelten yazar tercih edilir. Görev başına USD tavanı sıfırsa ayrıca görev sınırı uygulanmaz. Aylık tavan ve ayrılmış çağrı tutarları her zaman hesaba katılır. Canlı dağılım tahmininde ölçüm zorunluluğunu ve tüm kollarda incelemeyi geçici olarak karşılaştırabilirsin.

**Kayıt ve kesinti** durumunda bekleyen bir görev, ClaWus yeni bir ölçümle kotanın açıldığını doğrularsa erken başlayabilir. Sağlayıcının açık bekleme süresi varsa bu süre korunur. Duraklatılan işler otomatik başlamaz. Yerel kayıt başarısız olursa uygulamayı açık tut, disk sorununu gider ve **Yeniden kaydet** ile bellekteki cevapları kaydet.

**Yerel düzeltme** için dosya önerisini açıp **Düzenle** sekmesine geç. Metni doğrudan düzenleyebilir veya tek bir eşleşmeyi değiştirip yeni öneri olarak kaydedebilirsin. Komut modele gitmez. Önceki sürüm saklanır ve eski seçimler temizlenir. Yazılacak sürümleri Teslim ekranında seç, dosya adlarıyla yazarları kontrol et ve uygula. Önceki testlerin ve denetimlerin hangi sürüme ait olduğunu gözden geçir.

**Denetim geçmişi** kalite kontrolü bölümündedir. Sürüm oku, incelenen öneriyle güncel önerinin farklı olduğunu gösterir. En son proje testi ayrı bir kanıttır. **Not ekle** ile sonucu, kanıtı veya denetçiye katılmadığın noktaları yerel olarak kaydet. İçerik denetim kararını değiştirmez, rapora ve modele eklenmez. Uygulanan sürüm, test veya denetim değiştiğinde eski not işaretlenir.

**Güncel ölçüm şartı** açıksa modelin kullandığı her kota penceresi güncel olmalı. Örneğin haftalık süre dolunca beş saatlik ölçüm tek başına yeterli olmaz. Otomatik kaynaklar yaklaşık on dakika boyunca yeniden kontrol edilir. Daha erken gelen geçerli bir ölçüm işin başlamasına izin verebilir. Elle girilen ölçümü kendin yenile.

## Proje CLI sekmesi

**Ctrl + 5** ile seçili projenin çağrılarını aç. Süreç numarası, geçen süre, gelen ve giden veri miktarı, çıkış kodu, yönlendirme ve yayımlanmış yanıtlar burada yer alır. Kayıtlar var olan bilgiyle sınırlıdır. Parolalar ve özel akıl yürütme bu görünümün parçası değildir.

Çalışan ve eforu kontrol edip bir mesaj gönder. Bağlantı yalnızca seçtiğin CLI için tek çağrı yapar. Terminal işletim sistemi komutlarını kabul etmez. Kanalın geçmişi proje, çalışma modu ve modele bağlıdır. Ana görev, seçili yönetici ve ana sohbet taslağı korunur. İş arka planda sürerken model ofiste çalışır.

Canlı işlem satırında geçen süre, son çıktıdan beri geçen süre, gönderilen bayt sayısı ve zaman aşımına kalan süre bulunur. Uzun süre çıktı gelmemesi modelin düşünmediği anlamına gelmez. Özel düşünce metni ve oturum bilgileri gösterilmez.

## İçerik ve ses

En fazla 12 metin kaynağı, toplam 30 KB. Görsel sınırı dört dosya, dosya başına 4 MB. PNG, JPEG ve WebP kabul edilir. Ekip işinde görseli destekleyen ilk yönetici görseli açıklar. Sonraki çalışanlar açıklamayı kullanır. Klasör bağlamak bütün kaynak ağacını paylaşmaz.

Konuşarak yazma yerel Whisper kullanır. Mikrofon kullanıcı düğmesine basılınca açılır. Ses algılandıktan sonra yaklaşık beş saniyelik sessizlikte kayıt sonlanır. Metin düzenlenebilir taslağa eklenir. Otomatik gönderim yoktur. Arayüz dili ve ses dili bağımsızdır. Ekran kilidi veya sistem uykusu kaydı iptal eder ve çizimi duraklatır. Kilit açılınca mikrofonu yeniden başlatmak sana kalır. Bilgisayar çalışırken ekran kilidi, arka plandaki görevleri ve kota takibini durdurmaz. Boş ofiste iki dakika işlem yapılmazsa çizim beklemeye geçer. Fare hareketi, tuş veya yeni görev ofisi uyandırır. Görev ve tekrar izleme sırasında bu bekleme uygulanmaz.

HTML ve PDF içeriklerini uygulama içinde aç. HTML önizlemesi betikleri ve ağ erişimini engeller. Kayıtlı PDF, basılabilir durağan içeriği kullanır. Önerileri sürüm sürüm incele. Mevcut bir dosyanın üzerine yazılması için o dosyayı başlangıçta eksiksiz ve maskesiz paylaşmış olman gerekir.

Tek modelle konuşurken kod bloklarını kopyalayabilir, tablo ve listeleri doğrudan okuyabilirsin. Tam HTML belgesi döndüğünde yanıtın altındaki karttan HTML veya PDF olarak kaydet. Bu kartlar proje dosyalarına yazmaz. Geçmişte konuşmaları başlığa göre ara, eski mesajları yükle veya bir konuşmanın tüm kullanımını tek raporda incele. Geçmişi genişletmek, modele aktarılan son sekiz mesaj çiftinin sınırını değiştirmez.

## Analiz

**Denetim payı** seçili kayıtlardaki son kalite kontrollerinin token oranını gösterir. **Başarısız çağrı payı** geçerli yanıt üretemeyen denemeleri kapsar. İki göstergeyi toplama. Başarısız bir denetim her ikisine de girer ve toplamda bir kez sayılır. Örneğin dört başarısız denemenin yalnızca birinde sayaç geldiyse bu gösterge **Ölçülen çağrı 1/4** yazar. Kalan üçü için harcama bilinmiyor.

**Ctrl + 4** ile analizi aç. **Çalışma verimi** bölümünde tamamlanan çağrılar, geçerli yanıt oranı, kalite kontrolü kararları, görevler, teslim sayısı, etkin süre ve tokenlar görülebilir. Tek model, üretim ve denetim ikilisi, küçük ekip ve tam ekip ayrı gruplardır. Etkin süre, eşzamanlı çağrıların çakışmasını bir kez sayar. Koordinasyon payında plan, eleştiri, oy ve kalite kontrolü vardır. Ölçülemeyen çağrılar ayrıca gösterilir. Çıktı kalitesini karşılaştırmak için ortak ve bağımsız kabul testleri kullan.

Canlı ve prova kayıtları ayrı defterlerde gösterilir. Dönem, proje, abonelik, model, sohbet ve aşamayla süz. Bir işin **Kullanım** görünümü yalnızca o gönderime aittir. Aynı sohbetteki tüm işler için sohbet filtresini kullan.

- Token toplamı sağlayıcı sayacı ile metinden türetilen tahmini ayırır. Görsel ve araç maliyeti metin tahmininde yer almaz. Sonuçsuz çağrı bildirilen tüketimi varsa yine hesaba katılır.
- **Kota** ve **Tutar** grafikleri karşılaştırılabilir kayıtlar geldikçe görünür. Örneğin %37’den %39’a artış iki yüzde puanıdır. Hesabı aynı anda kullanan başka uygulamalar farkı etkileyebilir. Görev payları bu nedenle tahminidir.
- Abonelik, dönem ve para birimi ayrı tutulur. API rezervi ile kayda geçmiş fiyatlardan hesaplanan tutar farklıdır. CLI tarafından döndürülen referans tutarı ayrı bir borç oluşturduğu anlamına gelmez.
- Bir kota ölçümü yanıt bitmeden geldiyse zaman aralığına denk gelen çağrılar beklenir. O sırada kullanılan modellerin token sayıları kaydedildiğinde değişim paylaştırılır. Eksik sayaç diğer modele yüklenmez.
- Sağ üstteki belge simgesi seçili grafiği ve kapsamı **Kullanım raporu** olarak açar. HTML ve PDF aynı ölçüm anını korur. Abonelik, proje, model ve aşama tablolarının her biri en çok 120 satır gösterir. Tüm kayıtları CSV olarak alabilirsin.
- Mesaj metinleri CSV’ye yazılmaz. Dosyayı paylaşmadan önce proje ve model adlarını kontrol et. Hesap geçmişinin tamamı içe aktarılmaz.

Çalışan kartındaki son kullanım verileri, son 150 denemede aynı abonelik, model ve düşünme seviyesine ait tamamlanmış canlı çağrılardan gelir. Süre ortancası başarılı yanıtları, token ortancası da bunların sayaç bildirenlerini içerir. Son ölçümdeki düşünme tokenı toplamın parçasıdır. Limit tahmininde en az üç geçerli örnek gerekir.

## Kurulum ve saklama

Test sürümü Windows x64 için Electron 45.8.2 kullanır. Kurulum dosyasıyla kurulan sürümün yerel kayıtları `%APPDATA%\Pixel AI Orchestra\pixel-office` içindedir. Yerel Test kopyası ve kaynaktan çalıştırılan sürüm `%APPDATA%\Test Orchestra\pixel-office` kullanır. Kurulan sürüm ilk açılışta eski klasördeki ayarları ve görevleri bir kez kopyalar, eski klasöre dokunmaz. Bekleyen görevler kopyada duraklatılır. Gelen kutusunu başka bir araçla kullanıyorsan yeni klasör yolunu ver. Görevler, görseller ve geri alma kopyaları `office.sqlite` içinde tutulur. Normal Orchestra profili ayrıdır. Eski Test veritabanından yalnızca geçerli proje adları ve klasörleri ilk açılışta okunabilir.

ClaWus’un `%LOCALAPPDATA%\ClaWus\office-usage-v1.json` aktarımı birincil kaynaktır. Tepsi açık olsun. Taşınabilir okuyucu Python ve paketlenen üç modülle çalışır. Ek veri klasörü gerekirse `CLAWUS_ROOT` ile belirtilebilir. ClaWus 2.15.0 ve sonrası bu dosyaya günlük token toplamlarını da yazar, Orchestra çağrılarını da kendi toplamına katar ([PAO-68A](../../docs/karar-PAO-68A.md)). Gizli anahtar veya tam konuşma tepsi aktarımına eklenmez.

Yerel ses için Python 3.13, `faster-whisper` ve `%LOCALAPPDATA%\PixelOffice\models\small` altındaki model gereklidir. Uygulama modeli ağdan kendi kendine indirmez. Bu bilgisayardaki yerel model Windows kurulum dosyasına gömülmez.

Geliştirici komutları, geri dönüş ve kontrol adımları ana `handover.md` dosyasındadır.
