import pl from './lang/pl.mjs'
import de from './lang/de.mjs'
import fr from './lang/fr.mjs'
import it from './lang/it.mjs'
import es from './lang/es.mjs'
import pt from './lang/pt.mjs'
// The same lessons power F1 in the app and the eight standalone, offline guides.
export const copy = {
  pl,
  de,
  fr,
  it,
  es,
  pt,
  tr: {
    start: [
      'İlk görev',
      'Çalışma şeklini sen seç.',
      [
        'Projeni bağla',
        'Sol panelde + ile bir klasör bağla veya boş bir proje aç. Klasörü olmayan işler için Projesiz sohbeti seç. Her projenin ekibi, yöneticisi, modu ve görev geçmişi ayrı tutulur.',
      ],
      [
        'Önce prova yap',
        'Sağdaki Prova sekmesinde bir görev gönder. Örnek yanıtlarla plan, kota molası, devir, toplantı ve teslim akışını görebilirsin. Prova hesaplarını kullanmaz ve proje dosyalarını değiştirmez.',
      ],
      [
        'Canlı çalışmaya geç',
        'Limit ve bağlantılar bölümünde modelleri ve kotaları incele. Sağdaki yönetici düğmesinden lideri seç, ekibi düzenle ve Canlı modunu aç. Gönderdiğin içerik seçilebilir sağlayıcılara gider. Canlı istekler abonelik hakkı tüketebilir.',
      ],
      [
        'İlk görev örneği',
        '“Eklediğim tasarımı erişilebilirlik, mobil kullanım ve metin açısından inceleyin. Üç ayrı yaklaşım önerip oylayın. Sonuçta tek dosyalık bir HTML önerisi ve test planı hazırlayın.”',
      ],
    ],
    crew: [
      'Yönetici ve ekip',
      'İş bölümünü ve kararları denetle.',
      [
        'Projenin ekibini seç',
        'Ofisin üstündeki “kişilik ekip” düğmesine bas. Çalışacak modelleri tek tek işaretle ya da bir hesabın adına basıp o hesabın tüm modellerini ekle veya çıkar. **Yalnız yönetici kalsın** listeyi boşaltır, sonra yalnız istediklerini seçersin. Yöneticiyi değiştirmek için başka birinin taç simgesine bas. Seçim o projede kalır. Yeni proje eklediğinde bu pencere kendiliğinden açılır.',
      ],
      [
        'Tek model',
        'Doğrudan yanıt için tek model seç. Otomatik devir açıksa bağlantı sorunu olduğunda başka bir üye yanıtlayabilir. Yalnızca seçtiğin modelle görüşmek için otomatik devri kapat. Önemli bir mesajı göndermeden önce mesaj kutusunun üstündeki “İkinci model denetlesin” düğmesini açabilirsin. O mesaj iki çağrı kullanır ve sonuç onayını bekler. Sonraki mesaj yine tek modelle gider.',
      ],
      [
        'Üret + denetle',
        'Küçük ve sınırları belli bir görevde yönetici yanıtı hazırlar. İkinci model cevabı ve iletilebilen dosyaları inceler. Plan, ara turlar ve oylama yoktur. Her aşama en fazla bir çağrı yapar. Akıllı modda Önce lider karar versin açıksa yönetici önce isteği okur, işin hafif mi riskli mi olduğuna ve kimin yazacağına karar verir. Bu bir kısa çağrı ekler. Son karar sende.',
      ],
      [
        'Ekip çalışması',
        'Yönetici isteği en fazla beş kola böler. İş akışında önce planı görmeyi seçersen her kolun başlığını, kapsamını ve öncelikli çalışanını değiştirebilirsin. Kota ve erişim kuralları son seçimde de geçerlidir.',
      ],
      [
        'Eleştiri ve yanıt',
        'Bir çalışan başka birinin çıktısını inceler. Yazar yanıt verir veya işi bir başkası devralır. Her iş kolunu incele seçeneği bütün kolları kapsar. Doğrudan görüşmeler ve geri taşınan notlar sahnede bu adımları gösterir.',
      ],
      [
        'Bağımsız oylama',
        'Katılımcılar önceki oyları görmeden oy verir. Yönetici sonucu, ayrışan görüşleri ve gerekçeleri değerlendirir. Görev ayrıntılarında iş koluna göre konuşmaları ve oyları açabilirsin.',
      ],
      [
        'Çağrı tavanı',
        'Beş kol, iki inceleme ve bir turla 13 çağrı gerekir. Tüm kolları incelemek aynı ayarlarda 19 çağrı kullanır. Varsayılan bağımsız kontrol bir çağrı daha kullanır. Böylece toplam 14 veya 20 olur. Tekrarlar da tavandan düşer.',
      ],
    ],
    discuss: [
      'Tartış ve planla',
      'İşe başlamadan önce ekibin konuşsun.',
      [
        'Ne yapar',
        'Büyük bir işten önce mesaj kutusunun üstündeki listeden Tartış’ı seç ve konuyu yaz. Hiçbir dosya değişmez. Sonunda tek bir ortak plan ve kararını bekleyen soruları görürsün.',
      ],
      [
        'Birinci tur: bağımsız görüşler',
        'Her model konuyu diğerlerinin yanıtını görmeden inceler. Aynı modelin iki bağlantısı varsa tek ses sayılır. İkinci bağlantı yedek kalır. Proje klasörünü okuyabilen modelden önce ilgili dosyaları açması istenir. Görüşünü hiç dosya açmadan yazdığı kesinse yanında Dosya açmadı yazar.',
      ],
      [
        'İkinci tur: karşılıklı eleştiri',
        'Modeller birbirinin görüşünü okur ve Katılıyor, Kısmen ya da Karşı der. İtirazlarını yazarlar. Herkes itirazsız katılırsa tartışma erken biter. İş akışında üçüncü turu açabilirsin.',
      ],
      [
        'Ortak plan',
        'Yönetici kararları, adımları, riskleri ve kalan görüş ayrılıklarını yazar. Çözülmeyen bir itirazı atlarsa uygulama onu plana ekler. Konuşamayan modeli de yanıtların altında görürsün.',
      ],
      [
        'Oylama ile bitir',
        'İş akışı ayarlarında Tartışmanın sonu için Oylama seçersen yönetici tek plan yerine 2-5 seçenek yazar. Her model diğerlerinin oyunu görmeden bir oy verir, oyları uygulama sayar. Kazanan seçenek hazır gelir ama başka birini de başlatabilirsin. Eşitlikte seçimi sen yaparsın. Oylama, model başına bir çağrı ekler: dört model ve iki turla en fazla on üç. Herkes önceden anlaşırsa oylama yapılmaz, ortak plan yazılır.',
      ],
      [
        'Plandan işe geç',
        'Soruları yanıtla, çalışma biçimini seç ve Bu planla işe başla düğmesine bas. Yeni iş bu planı alır ve plan bir kez başlatılır. Seçtiğin biçim yalnızca o iş için geçerlidir.',
      ],
      [
        'Çağrı sayısı',
        'Dört model ve iki turla en fazla dokuz çağrı planlanır: sekiz görüş ve bir plan. Sayı proje sınırını aşarsa gönder düğmesi onu gösterir ve tartışma yalnızca sen onaylarsan başlar. Yöneticinin yerine başkası geçerse bir çağrı daha gerekebilir.',
      ],
    ],
    intelligence: [
      'Akıllı dağılım',
      'Sohbette Akıllı seç. Metin, kaynak sayısı, risk ve hazır ekip üyelerine bakarak planı bu bilgisayarda oluşturur. Göndermeden önce Dağılımı gör ile modelleri ve limit tahminini kontrol et.',
      [
        'Kaç çağrı yapılır?',
        'Kısa bir iş çoğu zaman tek çağrı kullanır. Yeni bir özellik veya riskli değişiklik bir yazar ve ayrı bir denetçi gerektirir. Tipik küçük ekip beş çağrıda planı kurar, iki iş kolunu yürütür, sonuçları birleştirir ve denetler. Üç iş kollu tam ekibin tipik akışı karşılıklı inceleme ve oylamayla 12 çağrıdır. Özel iş akışı ayarları bu sayıları değiştirebilir. “İşi beş kola böl” komutuyla beş kol isteyebilirsin. Oylama için ayrıca “üç kişi oy versin” yaz. Dağılımı gör düğmesi istenen ve planlanan sayıları gösterir. Beş kol en fazla proje ayarlarındaki eşzamanlı iş sayısı kadar paralel çalışır.',
      ],
      [
        'Tahmin ve tavan',
        'Otomatik devir açıksa tavan, çağrı sınırın içinde tek model ve ikili için bir, küçük ve tam ekip için iki ek denemeye yer ayırabilir. Denetçi sorun bulursa yazar bir kez düzeltir ve düzeltilen sürüm yeniden denetlenir. Bu iki çağrı yalnızca sorun çıkınca ve sınırın içinde yapılır. Başarılı adımlar tekrarlanmaz. Yeterli ekip yoksa plan küçülebilir. Bağımsız denetçi veya zorunlu plan onayı atlanmaz. Yönetici seçimini ve ödeme ayarlarını sen kontrol edersin.',
      ],
      [
        'Geçmiş sonuçlar',
        'Ctrl + 7 ile proje performansını aç. Son 30 günde aynı proje, iş türü, aşama, abonelik, model ve düşünme düzeyinde en az üç değerlendirilebilir canlı çağrıdan sonra sonuçlar seçimi etkileyebilir. Kullanıcı değerlendirmesi, uygulanan ve yeniden yazılan öneriler, kesin sonuçlu testler ve denetim kararları hesaba katılır. Düzeltme istemek tek başına hatanın doğrulandığı anlamına gelmez. Önizlemede aynı koşullarda en az üç başarılı ve ölçülmüş çağrı varsa ortanca token ve orta yüzde 50 aralığı da görünür. Ölçümü olmayan adımlar toplama girmez.',
      ],
      [
        'Limitleri zamana yay',
        'Yenileme takviminde kalan süre ve günlük kullanım payına bak. Haftalık veya aylık hakkı yenilenmek üzere olan bir bağlantı öne çıkabilir. Beş saatlik veya başka bir ortak limit darsa bu avantaj kalkar. Günlük pay bir tahmindir. Bağlantı ve kota kuralları her seçimde yeniden değerlendirilir.',
      ],
      [
        'Çalışanı izle',
        'Sol listeden ya da ofisten bir çalışana tıkla. Sağda o projeye ait görev akışı ve mesajlar, solda ölçümler ve ayarlar açılır. Çalışma satırını genişleterek görevi, seçim nedenini ve paylaşılan not sayısını gör. Modele yaz ile doğrudan tek CLI çağrısı yapabilirsin. Devir kapalıdır. Bu mesaj açık görevden sonra çalışır. Ana sohbette göster düğmesi seçtiğin görevi açar. Başarısız tek çağrıdaki İsteği yeniden düzenle düğmesi ayrı bir taslak oluşturur. Göndermeden önce notları gözden geçir. Açık bir taslak varsa korunur.',
      ],
      [
        'Canlı taslak ve kalıcı yanıt',
        'Kısmi metin veren bağlantılarda modelin paylaştığı taslağı görürsün. Diğerlerinde durum, geçen süre ve gelen veri görünür. İş bitince doğrulanmış yanıt ve öneriler eklenir. Modelin gizli düşünceleri, ham komutlar ve araç parametreleri kartta gösterilmez. Akışta yukarı kaydırarak otomatik takibi durdurabilirsin.',
      ],
    ],
    memory: [
      'Ortak hafıza',
      'Ctrl + 6 ile etkin projenin notlarını aç. Buraya mimariyi, kararları, tercihleri ve geçmiş hatalardan öğrendiklerini yazabilirsin. Yerel notları sadece sen görürsün.',
      [
        'Kim ne okur?',
        'Proje paylaşımı açıkken hem sohbet hem doğrudan model mesajı ilgili notları otomatik seçer. Dosya adı ve istek metni cihazda eşleştirilir. Sabit ortak tercihler önceliklidir. Göndermeden önce ortak not sayısına tıkla veya Bu kez çıkar ile paylaşımı atla.',
      ],
      [
        'Ekip hangi notları alır?',
        'Bir canlı görev için en fazla dört not ve 1.400 karakter seçilir. Yönetici, iş kolları, eleştirmenler, oy verenler ve bağımsız denetçi aynı listeyi kullanır. Bir not sığmazsa kesilmeden atlanır. Provalar ve ayrıca istenen yeniden denetimler not almaz. Sonradan eklenen not sıradaki işe eklenmez. Düzeltme ekranında ortak notlar için Ekle düğmesini kullan. Seçtiğin öneri ve kaynak adları da eşleşmeye katılır.',
      ],
      [
        'Teslimden karar kaydet',
        'Bağımsız denetimden geçen çalışmada yönetici kısa bir karar önerebilir. Metni oku. Onaylarken ortak hafızaya ekle seçeneğini kapatırsan yalnızca teslim onaylanır. Teslimi yeniden açarsan ya da silersen ona bağlı karar geri çekilir. Metnini değiştirdiğin not bağımsız kalır. Gelen kutusundan gelen işlerde bu seçenek kapalı başlar.',
      ],
      [
        'Paylaşımı durdur',
        'Bir notu düzenlemek, silmek veya paylaşımı kapatmak sonraki çağrılarda o sürümün gönderilmesini durdurur. Gönderilmiş bir isteği geri alamazsın. Gizli bilgi ekleme. Geçmiş sohbetler, denetim notların ve yerel dosyalar hafızaya kendiliğinden kopyalanmaz.',
      ],
    ],
    accounts: [
      'Bağlantılar',
      'Model ile onu çalıştıran hesabı birlikte düşün.',
      [
        'GLM ve Mistral',
        'GLM 5.3, Mistral Vibe içindeki glm-5-3 seçeneğini kullanır. Mistral 4 ile aynı abonelik kotasını paylaşır. Ayrı Z.ai Coding Plan ve GLM API satırlarını yalnızca bu hesapları kullanacaksan etkinleştir.',
      ],
      [
        'Model listesi',
        'Çalışan ayrıntısında Listeden seç ile model kimliklerini ara. Bağlantının sunduğu listeyi yenileyebilir ve çalışana farklı bir ofis adı verebilirsin. Aynı hesapta aynı kimliği iki kez adlandırmak ek bir oy vermez. Çalışan kendi işini başka bir adla inceleyemez.',
      ],
      [
        'Cursor ve Grok',
        'Grok, Composer ve isteğe bağlı Astra, Fable, Opus aynı Cursor hesabını paylaşır. ClaWus, Cursor CLI oturumunu önceliklendirir. Aylık toplam, Auto ve API yüzdeleri çakışabilir. Parasal kullanım yalnızca toplamda sayılır. Eksik veri sıfır kullanım sayılmaz. Sistem korumalı oturumda Cursor çalışırken aylık bakiye eksik kalabilir. Güncel ölçüm şartı açıksa bu hesap ölçüm gelene kadar yeni iş almaz.',
      ],
      [
        'Model gücü ve efor',
        'Çalışana tıklayarak sürüm, hesap ve bildirilen düşünme düzeyini gör. Gemini listesinde Neon, Carbon, Helium ve Hydrogen bulunur. BenchLM ve CursorBench 4.1 verileri 20 Aralık 2026 tarihli yerel bir özettir. CursorBench puanı yalnızca aynı efor için gösterilir. Kotalar yeterliyken işin türü ve model becerisi seçimde daha etkili olur. Bütçe ve erişim kuralları her zaman önceliklidir.',
      ],
      [
        'Ultracode',
        'Claude Code’un kurulu sürümü sunuyorsa Claude çalışanının düşünme listesinde en sonda Ultracode görünür. Claude işi kendi alt ajanlarına böler; bu daha uzun sürer ve limitini daha hızlı tüketir. Tartışma gibi yalnız okuyan adımlarda alt ajanlar da yalnız okur. Projeyi okuyamayan adımlarda ve tam erişimli olup dosya değiştirmeyen isteklerde, ayrıca oylama ve sıradan iş denetimi gibi kısa adımlarda çağrı Medium ile yapılır ve kayıtta Medium yazar. Önce projenin “Aşamaya göre düşünme” ayarı uygulanır: kapalı değilse tartışma görüşleri, ortak plan, oylama ve sıradan iş denetimi o aşamanın daha düşük düzeyiyle, alt ajansız çalışır. Uygulama bu düzeyi hiçbir zaman kendisi seçmez. İşi iptal edersen Claude ve başlattığı programlar durdurulur. Yazılmış dosyalar kesilmiş sayılır ve geri alınabilir. Claude’dan ayrılıp kendi başına çalışan bir yardımcı program ise dosya yazmayı sürdürebilir. Geri alma, sonradan değişen dosyalara dokunmaz.',
      ],
      [
        'Kim molada?',
        'Molada düğmesi moladaki herkesin adlarını, hesapları, nedenleri ve dönüş zamanlarını gösterir. Aynı model birkaç hesapta varsa masasında bağlantısı da yazar. Örneğin Opus C, Claude Code üzerinden, Opus G ise Google üzerinden çalışır. Birinin kotası dolduğunda diğeri işi alabilir. Aynı model iki hesapta da çalışsa yalnızca bir oy kullanabilir ve kendi yanıtını denetleyemez.',
      ],
      [
        'Google, Claude ve Codex',
        'Aynı abonelik altındaki çalışanlar ortak sınırlara tabidir. Google ayrı model grupları bildiriyorsa ilgili pencereyi kullanırız. Model adını değiştirirken sağlayıcının kabul ettiği kimliği kullan. Bir aracın kurulu olması belirli bir modele erişimi kanıtlamaz.',
      ],
      [
        'Görev başına harcama',
        'İş akışında önce abonelikleri kullanabilir, API’leri de dağılıma katabilir veya ücretli API’leri kapatabilirsin. Doğrudan seçilen yönetici ve yanıtı düzelten yazar önceliklidir. USD tavanı aynı görevin denemeleri ile ayrılan payları kapsar. Sıfır ek tavan koymaz. Aylık sınır geçerlidir.',
      ],
      [
        'Ücretli API',
        'Ücretli API kullanımı başlangıçta kapalıdır. Anahtar, model kimliği, aylık bütçe ve bir milyon giriş ve çıkış tokenı için USD fiyatı gerekir. Çağrıdan önce pay ayrılır. Eksik ölçüm varsa bu tutar ayrılmış olarak kalır. Faturayı sağlayıcından kontrol et.',
      ],
    ],
    limits: [
      'Kota ve devir',
      'Beş saatlik, haftalık ve aylık pencereleri birlikte izle.',
      [
        'Canlı dağılım tahmini',
        'Mesaj kutusundaki rota simgesini aç. Model çağırmadan iş dağılımını, kota engellerini ve API rezervini kontrol et. Önizleyici taslağı yerel olarak Kod veya Genel diye sınıflandırır. Sadece sınıf ve görsel sayısı hesaplamaya katılır. Aboneliği açarak son kullanımı, Adımları göster ile seçim gerekçesini gör. Yönetici planı ve yeni ölçümler dağılımı değiştirebilir.',
      ],
      [
        'Planı karşılaştır',
        'Önizlemede güncel ölçümü zorunlu kıl veya her iş koluna inceleme ekle. Çağrı ve bağlantı dağılımını karşılaştır. Sarı uyarı, ölçüm bulunmayan hesabı gösterir. Kuralları uyguladığında seçimler sonraki görevlerde geçerli olur.',
      ],
      [
        'Kalan pay',
        'ClaWus veri sağladığında en dar geçerli pencere ve devam eden çağrılar hesaba katılır. Bir abonelik ancak tamamen bitince veya sen karar verince molaya girer. Kalan pay %5’in altına inince ofis sana sorar. Yanıt verene kadar çalışmaya devam eder, kararını limitler penceresinde değiştirebilirsin. Yoğun kullanılan hesaplar daha az öncelik alır.',
      ],
      [
        'Ölçüm gelmiyorsa',
        'Yenile ile yeniden oku. Güncel ölçüm şartı açıksa modelin kullandığı her kota penceresi güncel olmalı. Haftalık süre bittiğinde beş saatlik ölçüm tek başına yeterli olmaz. Otomatik ölçüm için yaklaşık on dakika boyunca yeniden kontrol edilir. Elle girilen ölçümü kendin güncelle. Eksik veri sıfır kullanım anlamına gelmez.',
      ],
      [
        'Dinlenme ve devir',
        'Kota dolunca çalışan uyur. ≈ işareti sağlayıcının kesin bir süre bildirmediğini gösterir. Uygun biri varsa son kaydedilen adımı ve görevin bağlamını alır. Tamamlanmamış yanıt kaydedilmiş sonuç sayılmaz.',
      ],
      [
        'Erken yenilenme',
        'ClaWus yeni bir ölçüm yayınladığında ofis bunu otomatik okur. Geçerli bir yenilenme bekleme süresini kısaltabilir. Sağlayıcının açıkça bildirdiği bekleme süresi korunur. Duraklattığın bir görev kendiliğinden başlamaz.',
      ],
      [
        'Ofis sırası',
        'Görevler içindeki Ofis sırası tüm projelerdeki açık işleri listeler. Üç proje aynı anda çalışabilir. Aynı projedeki görevler sırayla ilerler. Kota bekleyen bir görev zamanı geldiğinde uygulama açıksa yeniden değerlendirilir. Duraklatırsan otomatik sürmez.',
      ],
      [
        'Çalışan işe talimat',
        'Canlı bir ekip işi sürerken sohbetteki **Talimat ekle** ile isteğe ek yapabilirsin. İş durmaz. O anda çalışan adım talimatı görmez, sonraki adım görür. Tam erişimli uzun bir adımda bu 30 dakikayı bulabilir. Hemen durdurmak için Duraklat’ı kullan. Teslimden sonra gelen talimat, işin çağrı sınırında yer varsa yazan modele bir ek adım olarak verilir. Yer yoksa iş uyarıyla biter ve **Düzeltme iste** metni hazır getirir. **Adıma verildi** talimatın modele iletildiğini söyler, uygulandığını kanıtlamaz. Doğrudan CLI mesajları ve denemeler talimat almaz.',
      ],
      [
        'Yarıda kalan sohbet',
        'Sohbeti durdurursan, uygulamayı kapatırsan ya da süre veya çıktı sınırı dolarsa ekranda görünen metnin son bölümü “Tamamlanmadı” etiketiyle saklanır. Durdurduğunda yanıt zaten bitmişse tamamı saklanır. Bu metin teslim değildir. Onaylanmaz ve sonraki mesaja eklenmez. İş sonradan tamamlanırsa bu metin kaldırılır. Mistral ve GLM gibi çalışırken metin göstermeyen bağlantılarda metin saklanamaz. Yarım bir metin özel bilgiye benziyorsa o da saklanmaz. Her iki durumda bunu söyleyen bir satır görürsün. Uygulama çökerse ya da bilgisayar birden kapanırsa yarım metin kaybolur.',
      ],
    ],
    input: [
      'Sohbet ve ses',
      'Gönderilecek içeriği kontrol et.',
      [
        'Geçmiş ve taslak',
        'Tek model aynı konuşmadan son sekiz tamamlanmış mesaj çiftinin kısaltılmış halini kullanabilir. Ekip önceki teslimin özetini alır. Bağlam satırını kapatıp mesajı ayrı gönderebilirsin. Gönderilmemiş taslaklar pencere kapanana kadar bellekte kalır.',
      ],
      [
        'Geçmişte arama',
        'Görevler bölümünde konuşma başlığını ara. Konuşmalar görünümünden dizinin tüm tüketimini, Tek tek görünümünden tek bir mesajı incele. Sohbetin başında daha eski mesajları yükleyebilirsin. Bu, modele gönderilen bağlamı genişletmez.',
      ],
      [
        'Görseller',
        'Sürükle, yapıştır veya görsel ekle düğmesini kullan. PNG, JPEG ve WebP biçiminde, her biri en fazla 4 MB olan dört görsel seçebilirsin. Ekip işinde görseli destekleyen yönetici görür, açıklamasını diğer çalışanlara aktarır.',
      ],
      [
        'Kaynak dosyaları',
        'Ataç ile en fazla 12 metin dosyası seç. Toplam sınır 30 KB. Klasör bağlamak bütün projeyi sağlayıcılara göndermez. Yine de paylaşmadan önce dosyaları ve görselleri özel bilgiler açısından incele.',
      ],
      [
        'Konuşarak yaz',
        'Mikrofona basıp konuş. Yaklaşık beş saniyelik sessizlikte kayıt biter. Yerel Whisper sesi yazıya çevirip taslağa ekler. Göndermeden önce düzenleyebilirsin. Ses dili arayüz dilinden bağımsızdır. İptal etmek kaydı sonlandırır. Ekran kilitlenirse veya bilgisayar uykuya geçerse kayıt iptal edilir. Yeniden başlatmak için mikrofon düğmesine bas.',
      ],
    ],
    delivery: [
      'Teslim ve dosyalar',
      'Önerileri incele, değişiklikleri kendin uygula.',
      [
        'Önizle',
        'Teslimi incele ile yanıtı, önerileri ve test durumunu aç. HTML önizlemesi betikleri ve dış kaynakları çalıştırmaz. PDF sayfalarını yakınlaştırabilir, raporu HTML veya PDF olarak kaydedebilirsin.',
      ],
      [
        'Sohbet belgeleri',
        'Tek modelden eksiksiz bir HTML belgesi iste. Yanıtın sonundaki kartı açıp önizle, HTML olarak kaydet veya PDF önizlemesi üzerinden PDF kaydet. Bu kartlar proje klasörünü değiştirmez. Kod bloklarını ayrı kopyalayabilirsin.',
      ],
      [
        'Düzeltme iste',
        'Geri bildirimini yazıp her dosya için bir sürüm seç. Yeni görevde seçtiğin öneriler ve yeniden okunan kaynaklar paylaşılır. Önceki sürüm ayrı kalır.',
      ],
      [
        'Uygula ve geri al',
        'Canlı klasör projesinde farkları kontrol et. Seçtiklerini açıkça uygula. Mevcut bir dosyanın değişebilmesi için başlangıçta kaynak olarak paylaşılmış olması gerekir. Dosya sonradan değiştiyse yazma ve geri alma durur. Yalnız onaylamak dosyaları değiştirmez. Dosyaları yaz ve onayla ikisini birlikte yapar ve önce yazılacak dosyaları gösterir.',
      ],
      [
        'Test et',
        'Tanınan bir test komutu varsa onu incele ve yalnızca güvendiğin projelerde çalıştır. Sonuçta çalıştırılmamış, boş veya geçersiz testleri kontrol et. Bu durumların hiçbiri başarılı test sayılmaz. Test kalırsa iş Test kaldı olarak durur; düzeltme iste, testi yeniden çalıştır veya uyarıyı okuyup kararını ver.',
      ],
      [
        'Bildirim al',
        'Pencere önde değilken bir iş bittiğinde veya kararını beklediğinde Windows bildirimi gelir. Bildirimde yalnızca iş ve proje adı yazar. Tıklayınca iş açılır. Ofis ayarlarındaki Windows bildirimleri ile kapatabilirsin.',
      ],
      [
        'Kontrol ve düzeltme',
        'Teslim ekranında denetçinin bulgularını incele. Ek denetim seçtiğin farklı bir CLI modeline bir çağrı yapar. Düzeltme iste ile seçilen önerileri veya güncel dosyaları paylaş. İki modelle düzelt seçeneğinde yazarı ve denetçiyi sen belirle. Proje ayarları korunur. Diskte değişen bir dosyanın önceki denetimini yenile. Denetçi bir dosya yazdıysa kendi teslimine bağımsız onay veremez. Tekrar denenecek örnekler girdi, beklenen sonuç ve denetçinin öngörüsünü gösterir. Proje testlerini ayrıca çalıştır.',
      ],
      [
        'Dosya önerisini düzenle',
        'Öneriyi aç ve Düzenle sekmesinde metni değiştir. Bul ile tek bir eşleşmeyi değiştirip yeni sürüm kaydedebilirsin. Model çağrısı yapılmaz. Kaynak öneri korunur. Yeni sürümü proje klasörüne yazmak için Teslim ekranında sürümü seçip Uygula düğmesine bas. Değişen dosyaları test et ve denetim tarihini kontrol et.',
      ],
      [
        'Denetim geçmişi ve yerel not',
        'Teslim ekranının üstünden kalite kontrolüne, yanıta, dosyalara veya teste git. Son ve önceki denetimlerde sürüm numaralarını karşılaştır. Ok, denetlenen sürümden güncel sürüme gider. Yeni test sonucu ayrı görünür. İnceleme sırasında Not ekle ile doğruladığın bulguları yaz. Not yalnızca bu bilgisayarda kalır, denetçinin kararını değiştirmez ve yeni çağrı yapmaz. İnceleme değişince eski not işaretlenir.',
      ],
    ],
    analytics: [
      'Analiz',
      'Hangi projenin hangi hesaptan ne tükettiğini gör.',
      [
        'Piksel grafikler',
        'Token ve çağrı sekmelerinin yanında yeterli veri geldikçe Kota ve Tutar sekmeleri belirir. Ayrı bir hesap, süre ve para birimi seç. İlgili günün veya saatin ayrıntısını görmek için o sütuna tıkla.',
      ],
      [
        'Zaman ve kapsam',
        'Analiz ekranında Canlı ve Prova ayrı tutulur. Ayı veya dönemi seç. Proje, projesiz sohbet, model, abonelik ve aşama filtrelerini birlikte kullan. Tek bir görevi incelemek için o görevin Kullanım bölümünden aç.',
      ],
      [
        'Token sayısı',
        'Modelin bildirdiği tokenlar, metinden tahmin edilenler ve ölçülemeyen istekler ayrı gösterilir. Canlı çağrı başlayınca kayıt açılır, tamamlanınca sayaçlar yenilenir. Çalışma verimini açıp denetimin ve başarısız çağrıların token paylarına bak. Başarısız bir denetim iki göstergede görünür, toplamda bir kez sayılır.',
      ],
      [
        'Bilgisayarın tamamı',
        '“Bu bilgisayardaki tüm kullanım” bölümü ClaWus’un saydığı tokenları abonelik abonelik gösterir. Orchestra’nın payı aynı satırda ayrıca yazar ve toplama yeniden eklenmez. Bölüm seçili döneme uyar; proje, model veya aşama filtresi açıkken görünmez. ClaWus 2.15.0 veya sonrası gerekir. Sayım en çok on dakikada bir yenilenir.',
      ],
      [
        'Kota etkisi',
        'Hesap ölçümünün iki okuması arasındaki artış ilgili çağrılara token paylarına göre dağıtılır. Örneğin %60’tan %62’ye artış iki yüzde puanıdır. Hesabı kullanan başka araçlar da artışa neden olabilir. Farklı süreleri birbirine ekleme.',
      ],
      [
        'Ölçüm zamanı',
        'Bir ölçüm çağrı sürerken gelirse ofis yanıtın bitmesini bekler. Aynı aralığa katılan çağrılardan birinin token sayısı eksikse artışı modele yazmaz. Kesin kullanım için sağlayıcının hesap özeti geçerlidir.',
      ],
      [
        'Kullanım raporu',
        'Dönemi, projeyi ve grafiği seç. Sağ üstteki belge simgesi bir anlık rapor oluşturur. Aboneliği, modeli, projeyi ve aşamayı ayrı tablolarda incele. Açılan raporun HTML ve PDF kopyaları aynı verileri kullanır. Mesaj metinleri rapora alınmaz. Tablolar en fazla 120 satır gösterir.',
      ],
      [
        'Tutarlar ve dışa aktarma',
        'Abonelik tutarları kaynak para biriminde gösterilir. API tahminleri kaydettiğin fiyatları kullanır. Farklı para birimleri birleştirilmez. Filtrelenmiş dökümü CSV olarak kaydedebilirsin. Mesaj metinleri CSV’ye eklenmez.',
      ],
      [
        'Çalışma verimi',
        'Analizde Çalışma verimi satırını aç. Tek model, üretim ve denetim ikilisi, küçük ekip ve tam ekip için süre, yanıt ve token sayılarını karşılaştır. Eşzamanlı süreler bir kez sayılır. Yanıt oranı başarılı çağrıları ölçer. Kalite için dosyalar, testler ve denetçi bulgularını birlikte incele.',
      ],
      [
        'Çalışan kartını oku',
        'Model ölçümlerinin altında son 150 denemeden aynı abonelik, model ve düşünme düzeyine ait canlı çağrılar yer alır. Ortanca süre başarılı çağrılara aittir. Token ortancası yalnızca sağlayıcının sayaç bildirdiği başarılı çağrıları içerir. Düşünme tokenları toplama dahildir. CLI sekmesinde her çağrının süresini ve son çıktıdan bu yana geçen zamanı izleyebilirsin.',
      ],
    ],
    keys: [
      'Kısayollar',
      'Ofiste gezin, yerel kayıtları yönet.',
      [
        'Klavye',
        'Ctrl + 1 ofisi, Ctrl + 2 görevleri, Ctrl + 3 dosyaları, Ctrl + 4 analizi, Ctrl + 5 CLI sekmesini, Ctrl + 6 ortak hafızayı ve Ctrl + 7 performansı açar. F1 kılavuzu açar. Enter gönderir. Shift + Enter yeni satır ekler. Esc açık paneli kapatır.',
      ],
      [
        'Projeye bağlı CLI',
        'Arka plandaki model çağrılarının adımlarını, süreç numarasını, veri akışını ve çıkış kodunu izle. Etkin bir çalışan seçip doğrudan tek mesaj gönderebilirsin. Bu ayrı bir model çağrısıdır. Ana görev, seçili yönetici ve yazdığın taslak korunur. Canlı işlem aboneliği tüketebilir. Sistem komutu çalıştırılamaz.',
      ],
      [
        'Sahne',
        'Tekerlekle yakınlaş, sürükleyerek taşı, çift tıklayarak ortala. Tüm ekip tek katta, en fazla 21 kişi görünür. Çalışana tıklayarak modelini ve durumunu gör. Oynatma hızı modelin çalışma hızını değiştirmez.',
      ],
      [
        'Dinlenme köşesi ve tekrar',
        'Ofis tek kattır. Boşta olanlar sağdaki dinlenme köşesinde kitap, kahve, müzik, gazete veya telefonla vakit geçirir. Çağrı alan, evrak getiren, alan veya söz alan çalışan masasına yürür. Boşta olmak iş sayılmaz. Tamamlanmış bir işi tekrar izlemek yeni çağrı yapmaz. İş ve tekrar yoksa iki dakikalık hareketsizlikten sonra çizim durur. Fareyi oynatınca veya yeni iş başlayınca devam eder.',
      ],
      [
        'Yerel geçmiş',
        'Görevler, seçili kaynaklar, görseller ve geri alma kopyaları bu bilgisayarda tutulur. Biten veya iptal edilen görevi ayrıntılarından silebilirsin. Uygulanmış dosyalar ile kullanım ve bütçe kayıtları korunur.',
      ],
      [
        'Kaydetme sorunu',
        'Diskte yer kalmazsa pencereyi açık tut. Yer açıp Yeniden kaydet düğmesine bas. Bellekteki yanıtı saklamadan kapanırsan kaydedilmeyen kısım kaybolur.',
      ],
      [
        'Kesinti sonrası',
        'Uygulama yeniden açıldığında yarıda kalan işler duraklatılır. Bağlantıları kontrol edip sürdür. Tamamlanan adımlar tekrar çalıştırılmaz. Kesilen bir çağrı sağlayıcının hesabında yine de kullanım oluşturmuş olabilir.',
      ],
    ],
  },

  en: {
    start: [
      'First task',
      'Choose how you want to work.',
      [
        'Connect a project',
        'Use + in the left panel to link a folder or start an empty project. Use General chat for work without a project. Each project keeps its own team, manager, mode and task history.',
      ],
      [
        'Try a rehearsal',
        'Send a task in Rehearsal mode on the right. Sample responses take you through the plan, quota break, handoff, meeting and delivery. A rehearsal leaves your accounts and project files untouched.',
      ],
      [
        'Go live',
        'Check your models and quotas under Limits and connections. Select a manager on the right, edit the team and switch to Live. Eligible providers receive your submitted content. Live calls may consume your subscription allowance.',
      ],
      [
        'An example brief',
        '“Assess the attached design for accessibility, mobile use and copy. Propose three approaches and vote on them. Deliver a single HTML file and a test plan.”',
      ],
    ],
    crew: [
      'Manager and team',
      'Supervise planning and decisions.',
      [
        'Choose the project team',
        'Press the “team members” button above the office. Tick the models that should work, or press an account name to add or remove all of its models. **Keep only the manager** empties the list so you can pick just the ones you want. To change the manager, press the crown icon of someone else. The choice stays with that project. This window opens by itself when you add a new project.',
      ],
      [
        'Single model',
        'Pick one model for a direct answer. With automatic handoff enabled, another member can answer if the connection fails. Turn it off to speak only to your chosen model. Before sending an important message, you can turn on “Have a second model check it” above the message box. That message uses two calls and its result waits for your approval. The next message goes to one model again.',
      ],
      [
        'Create + check',
        'For a small, well-defined task, the lead answers directly. A second model checks the answer and the files that fit. Planning, rounds and voting are skipped. Each step uses at most one call. You make the final decision.',
      ],
      [
        'Teamwork',
        'The manager divides the request into up to five branches. Enable plan review to edit the title, scope and preferred worker for each branch. Availability and quota checks still apply.',
      ],
      [
        'Critique and reply',
        'One worker reviews another person’s contribution. The author responds or a colleague takes over. Turn on Review every branch to cover the full set. Visits and paper deliveries on the floor represent these exchanges.',
      ],
      [
        'Independent voting',
        'Voters cannot see earlier ballots. The manager considers the result and resolves disagreements. Open task details to follow the conversation for each branch and see the votes.',
      ],
      [
        'Call ceiling',
        'Five branches, two reviews and one round take 13 calls. Reviewing every branch at those settings takes 19. The default independent check adds one more for 14 or 20 calls. Retries also count towards the ceiling.',
      ],
    ],
    discuss: [
      'Discuss and plan',
      'Let your team talk before the work starts.',
      [
        'What it does',
        'Before a large task, choose Discuss from the list above the message box and enter the topic. No file changes. At the end you see one shared plan and the questions that need your decision.',
      ],
      [
        'Round one: independent opinions',
        'Every model studies the topic without seeing the other answers. Two connections to the same model count as one voice. The second connection stays as a backup. A model that can read the project folder is asked to open the relevant files first. If it certainly wrote its opinion without opening any, Opened no files appears next to it.',
      ],
      [
        'Round two: critiquing each other',
        'The models read each other’s opinions and say Agrees, Partly or Disagrees. They write down their objections. If everyone agrees without objections, the discussion ends early. You can add a third round in the workflow settings.',
      ],
      [
        'The shared plan',
        'The manager writes the decisions, steps, risks and open disagreements. If an unresolved objection is left out, the app adds it to the plan. Models that could not take part are listed below the answers.',
      ],
      [
        'End with a vote',
        'If you choose Vote under How the discussion ends in the workflow settings, the manager writes 2-5 options instead of one plan. Every model votes once without seeing the other votes, and the app counts them. The winner is preselected, but you can start another option. You decide a tie. A vote adds one call per model: up to thirteen with four models and two rounds. If everybody agrees beforehand, there is no vote and a shared plan is written.',
      ],
      [
        'From plan to work',
        'Answer the questions, choose how to work and press Start work with this plan. The new task receives this plan, and a plan can be started once. The way of working you choose applies to that task only.',
      ],
      [
        'Number of calls',
        'Four models and two rounds need up to nine planned calls: eight opinions and one plan. If the number is above the project limit, the send button shows it and the discussion starts only with your approval. One more call may be needed if someone else takes over from the manager.',
      ],
    ],
    intelligence: [
      'Auto routing',
      'Choose Auto in chat. Pixel AI Orchestra looks at your request, source count, risk and available team on this computer. Open the forecast before sending to inspect models and estimated quota use.',
      [
        'How many calls?',
        'A short task usually takes one call. A new feature or risky change calls for an author and an independent reviewer. A typical small team makes five calls for planning, two branches, consolidation and a final check. A full team with three branches usually needs 12 calls including peer feedback and voting. Custom settings can change these figures. Ask to split the work into five branches and, separately, have three models vote. The forecast shows requested and planned counts. The project concurrency cap determines how many branches run at once.',
      ],
      [
        'Forecast and ceiling',
        'Automatic handoff can reserve room for one retry in single or paired work and two in small or full teams within the call ceiling. When the audit finds a problem, the author fixes it once and the fixed version is audited again. These two calls are made only when a problem is found and the ceiling has room. Successful steps stay complete. Fewer available models may mean a smaller team. Required approval and independent checks stay in place. You control the manager and billing preferences.',
      ],
      [
        'Past results',
        'Ctrl + 7 opens project performance. Results can affect routing after at least three eligible live calls in 30 days with the same project, task type, stage, subscription, model and reasoning effort. Ratings, applied and rewritten files, conclusive test results and reviews contribute. A request for changes still needs verification. The preview uses the median and interquartile range when it has three successful metered calls with the same settings. Only covered steps contribute to the subtotal.',
      ],
      [
        'Plan quota use over time',
        'Check time left and daily allowance on the renewal calendar. An account with unused weekly or monthly capacity near renewal may rank higher. A tight five-hour or shared window removes that advantage. Daily allowances are estimates. Connections and limits are checked again at each step.',
      ],
      [
        'Watch a team member',
        'Click a person on the floor or in the left panel. The right side shows activity in this project. The left keeps measurements and settings. Expand a step for the assignment, routing reason and shared note count. Message model sends a single CLI call to that model with handoff off. It queues behind ongoing work. Show in main chat opens the chosen task. Reopen a failed single call as a draft and review its note selection before sending. Existing unsent drafts are preserved.',
      ],
      [
        'Live draft and final reply',
        'When a provider sends partial text, the visible draft appears as it arrives. Otherwise you see status, elapsed time and data received. Validated replies and proposals appear on completion. Private reasoning, raw commands and tool arguments stay out of the card. Scroll up to pause automatic following.',
      ],
    ],
    memory: [
      'Shared memory',
      'Press Ctrl + 6 to open notes for the current project. Record architecture, decisions, preferences and lessons here. Local notes are visible only to you.',
      [
        'Choose what to share',
        'When project sharing is on, chat and direct model messages select relevant notes using local matches on the request and filenames. Pinned shared preferences come first. Click the note count to review the selection or omit notes for just this message.',
      ],
      [
        'What the team reads',
        'One live task can use up to four notes and 1,400 characters. The manager, workers, critics, voters and independent reviewer share the same selection. A note that does not fit is skipped in full. Rehearsals and separate follow-up audits omit notes. Queued work cannot pick up new notes. Use Add in the revision dialog to include matching shared notes. The names of selected proposals and sources also contribute to matching.',
      ],
      [
        'Keep a decision from a delivery',
        'When independent review passes, the manager can suggest a short decision. Read it before approving. Uncheck Add to shared memory on approval to approve the delivery alone. Reopening or deleting a delivery withdraws its linked decision. Editing the text turns it into an independent note. For jobs that came through the inbox, this option starts switched off.',
      ],
      [
        'Stop sharing',
        'Editing, deleting or disabling a note stops subsequent calls from sending that version. Requests already sent cannot be recalled. Keep secrets out of notes. Past conversations, local review notes and project files are never automatically copied to memory.',
      ],
    ],
    accounts: [
      'Connections',
      'Check both the model and the account that hosts it.',
      [
        'GLM and Mistral',
        'GLM 5.3 uses the glm-5-3 alias in Mistral Vibe. It shares a subscription quota with Mistral 4. Enable the separate Z.ai Coding Plan and GLM API entries only if you intend to use those accounts.',
      ],
      [
        'Model list',
        'Open a team member and use Choose from list to search for a model ID. You can refresh the connection’s catalogue and set an office name. Giving one model two names on the same account does not grant another vote or let the author review their own work.',
      ],
      [
        'Cursor and Grok',
        'Grok, Composer and the optional Astra, Fable and Opus seats share one Cursor account. ClaWus prefers the Cursor CLI session. Monthly total, Auto and API percentages can overlap. Only the total contributes to spending. Missing data stays unknown. With an OS-managed session, Cursor can answer while the monthly balance is unknown. A project that requires fresh readings will skip this account until a reading is available.',
      ],
      [
        'Model strength and effort',
        'Select a worker to see its version, account and reported reasoning level. Gemini includes Neon, Carbon, Helium and Hydrogen. BenchLM and CursorBench 4.1 are local snapshots dated 20 December 2026. A CursorBench result requires a matching effort. With ample quota the task and model fit have more influence. Budget and access rules always take priority.',
      ],
      [
        'Ultracode',
        'If the installed Claude Code offers it, Ultracode appears last in the thinking list of a Claude worker. Claude splits the work among its own sub-agents; this takes longer and uses up your limit faster. In steps that only read, such as a discussion, the sub-agents can only read too. In steps that cannot read the project, and with full access on a request that changes no file, as well as in short steps such as a vote or the audit of ordinary work, the call runs at Medium and the record says Medium. The project setting “Effort by stage” comes first: unless it is off, discussion opinions, the joint plan, votes and the audit of ordinary work run at the lower level of that stage, without sub-agents. The app never chooses this level by itself. If you cancel the job, Claude and the programs it started are stopped. Files already written are marked as interrupted and can be undone. A helper program that detached itself from Claude may go on writing files. Undo leaves files alone that changed later.',
      ],
      [
        'Who is resting?',
        'Open the rest list to see names, accounts, reasons and wake times of everyone on a break. Desks show the host when a model uses several accounts. Opus C uses Claude Code and Opus G uses Google. One can take over when the other is out of quota. The same model still gets a single vote and cannot review its own answer.',
      ],
      [
        'Google, Claude and Codex',
        'Workers on one subscription share its limits. When Google reports separate model groups, the office uses the relevant quota window. Enter an identifier supported by the provider when changing a model. An installed tool alone cannot confirm access to a specific model.',
      ],
      [
        'Per-task spending',
        'Workflow lets you prefer subscriptions, include paid APIs in balancing or turn off paid APIs. A selected manager or returning author has priority when eligible. A task cap in USD covers retries and holds on that task. Zero leaves only the monthly cap.',
      ],
      [
        'Paid APIs',
        'Paid APIs start off. You need a key, a model ID, a monthly budget and USD prices per million input and output tokens. A reservation is made before the call. Incomplete readings keep that amount on hold. Check your provider for the final invoice.',
      ],
    ],
    limits: [
      'Quota and handoff',
      'Watch five-hour, weekly and monthly windows together.',
      [
        'Preview live allocation',
        'Select the route icon in the message box to preview assignments, quota bottlenecks and API reserves without making a model call. The draft is classified locally as Code or General. Only this category and the image count enter the calculation. Expand a subscription for recent usage. Show steps explains each choice. Planning and fresh readings may change the result.',
      ],
      [
        'Compare plans',
        'In the preview, require recent readings or add a review for every branch. Compare the projected calls and accounts. A yellow warning identifies missing readings. Apply the rules to use your selection on future tasks.',
      ],
      [
        'Remaining capacity',
        'When ClaWus reports usage, the office considers the tightest applicable window and outstanding calls. A subscription rests only when it is used up or when you decide so. Below 5% left, the office asks you. Work continues until you answer, and you can change the answer under Limits. Accounts with heavy recent use receive lower priority.',
      ],
      [
        'Missing readings',
        'Select Refresh to check again. With current readings required, every applicable window must be up to date. A five-hour reading cannot confirm a weekly reset. Automatic sources are checked again for about ten minutes. Update manual readings yourself. Missing data tells you nothing about actual usage.',
      ],
      [
        'Rest and handoff',
        'A worker sleeps when its quota runs out. The ≈ symbol marks an estimated time. When eligible, a colleague takes over the current step with its context. Interrupted answers do not count as completed steps.',
      ],
      [
        'Early resets',
        'The office automatically reads new ClaWus snapshots. A confirmed reset can shorten a wait. An explicit provider retry time is preserved. A paused task stays paused.',
      ],
      [
        'Office queue',
        'Open Tasks and select Office queue to see open work across projects. Up to three projects can run at once. Tasks in one project run in order. With the app open, a waiting task is checked again when its time comes. Pausing prevents automatic resumption.',
      ],
      [
        'Instructions for a running job',
        'While a live team job runs, use **Add instruction** in the chat to add to your request. The job does not stop. The step running at that moment does not see the instruction, the next one does. In a long full-access step this can take up to 30 minutes. To stop at once, use Pause. An instruction that arrives after the delivery goes to the author as one extra step if the job’s call limit has room. If not, the job ends with a warning and **Request revision** has the text ready. **Given to a step** says the model received the instruction, not that it was carried out. Direct CLI messages and rehearsals take no instructions.',
      ],
      [
        'A chat that was cut short',
        'If you stop a chat, close the app, or the time or output limit is reached, the last part of the text on screen is kept and marked “Not finished”. If the answer was already complete when you stopped, all of it is kept. It is not a delivery. It cannot be approved and is not added to your next message. If the job is completed later, this text is removed. Connections that show no text while they work, such as Mistral and GLM, leave nothing to keep. A partial text that looks like private information is not kept either. In both cases a line tells you so. If the app crashes or the computer shuts down suddenly, the partial text is lost.',
      ],
    ],
    input: [
      'Chat and voice',
      'Review the content before sending it.',
      [
        'History and drafts',
        'A single model can use shortened versions of the last eight completed exchanges. A team gets a summary of the last delivery. Toggle the context line to send an independent message. Unsent drafts stay in memory until you close the window.',
      ],
      [
        'Search history',
        'Search by title in Tasks. Use Conversations to inspect usage across a thread or Individual messages for one turn. Load older messages at the top of the chat. Displaying older messages keeps the same model context limit.',
      ],
      [
        'Images',
        'Drag, paste or use the image button. Attach up to four PNG, JPEG or WebP images, each at most 4 MB. In a team request, an image-capable manager sees them and describes them to other workers.',
      ],
      [
        'Source files',
        'Use the paperclip to select up to 12 text files totalling at most 30 KB. Linking a folder leaves unselected files out of the request. Review files and images for sensitive information before sharing.',
      ],
      [
        'Dictation',
        'Click the microphone and speak. Recording ends after about five seconds of silence. Local Whisper adds the transcript to your draft. Edit it before sending. Speech and interface languages are independent. Cancel to stop a recording. Locking the screen or putting the computer to sleep cancels dictation. Click the microphone to start again.',
      ],
    ],
    delivery: [
      'Delivery and files',
      'Review the work and choose what to apply.',
      [
        'Preview',
        'Open Review delivery to see the response, files and test status. HTML previews block scripts and remote resources. Zoom in on PDF pages or save the delivery report as HTML or PDF.',
      ],
      [
        'Chat documents',
        'Ask a single model for a complete HTML document. Open the card below its answer, save the HTML, or preview the PDF and save it from there. Chat attachments leave the project folder untouched. You can also copy individual code blocks.',
      ],
      [
        'Ask for changes',
        'Describe the changes and select one version of each file. The next task shares your chosen proposals and re-reads selected sources. The original delivery stays available.',
      ],
      [
        'Apply and undo',
        'In a live folder project, read the diffs and explicitly apply your selections. Existing files must have been included as sources. A change on disk blocks writing or undoing. Approve only leaves the files untouched. Write files & approve does both and first shows the files to be written.',
      ],
      [
        'Test',
        'If a recognized test command is available, review it and run it only in a project you trust. Check for skipped, empty or stale results. None of those count as a successful test. When a test fails, the job is held as Test failed. Request a revision, run the test again, or read the warning and decide.',
      ],
      [
        'Get notified',
        'When the window is in the background, Windows tells you that a job has finished or needs your decision. The notification shows only the job and project names. Click it to open the job. Turn it off with Windows notifications in the office settings.',
      ],
      [
        'Check and revise',
        'Read the findings in the delivery. Each extra check sends one call to a different CLI model you select. Request a revision and share chosen proposals or current files. For a two-model revision, pick the author and reviewer. Project settings stay the same. Check again if files change on disk. A reviewer who wrote a file cannot independently approve that delivery. Examples to reproduce show inputs, expectations and predicted behavior. Run project tests separately.',
      ],
      [
        'Edit a proposal',
        'Open a proposal and choose Edit. Use Find to replace a unique match or edit the text directly. Saving creates a new version locally and keeps the original response. No model call is made. Select the version in Delivery and choose Apply to write it to the project folder. Run tests and check whether the review is still current.',
      ],
      [
        'Review history and local notes',
        'Use the links at the top of Delivery to jump to the quality check, response, files or test. Compare the latest and earlier reviews. Arrows point from the reviewed version to the current one. Test results appear separately. During review, choose Add note to record what you verified. The note stays on this device, leaves the verdict intact and triggers no model call. When the evidence changes, the note is marked as historical.',
      ],
    ],
    analytics: [
      'Analytics',
      'See what each project used on each account.',
      [
        'Pixel charts',
        'Quota and Cost appear next to Tokens and Calls when matching readings exist. Select an account, window and currency. Click a column to inspect that day or hour.',
      ],
      [
        'Period and scope',
        'Live and rehearsal data stay separate. Choose a month or period. Combine project, general chat, model, subscription and stage filters. Use the Usage section of a task to inspect that task alone.',
      ],
      [
        'Token totals',
        'The view separates reported tokens, text estimates and unmeasured calls. A live call appears as it starts. Counters update on completion. Expand efficiency to compare the share of tokens used by reviews and failed calls. A failed review appears in both indicators and counts once toward the total.',
      ],
      [
        'The whole computer',
        '“All use on this computer” shows the tokens that ClaWus counted for each subscription. Orchestra’s own share stands in the same row and is not added to the total again. The section follows the chosen period and is hidden while a project, model or stage filter is on. It needs ClaWus 2.15.0 or later. The count refreshes at most every ten minutes.',
      ],
      [
        'Quota impact',
        'The increase between account readings is shared among relevant calls according to their token counts. A rise from 60% to 62% is two percentage points. Other tools on the account can contribute. Keep different window lengths separate.',
      ],
      [
        'Timing of readings',
        'When a reading arrives while calls are running, the office waits for those calls to finish. An increase stays unallocated if a participating call has no token count. Check your account statement for final usage.',
      ],
      [
        'Usage report',
        'Select a period, project and chart. The document icon at the top right takes a snapshot. Inspect separate subscription, model, project and stage tables. The HTML and PDF copies use that same snapshot. The report excludes message text and displays up to 120 rows per table.',
      ],
      [
        'Amounts and export',
        'Subscription spending stays in the source currency. API estimates use your saved rates. Different currencies remain separate. Save a filtered CSV to inspect the numbers without exporting message text.',
      ],
      [
        'Performance',
        'Expand the performance row in Analytics to compare time, responses and tokens for single models, pairs, small teams and full teams. Overlapping calls count once for active time. The valid response rate measures successful calls. Evaluate quality using actual files, tests and review findings together.',
      ],
      [
        'Read a team member’s card',
        'Below the benchmarks, the card shows matching live calls from the last 150 attempts for the selected subscription, model and reasoning level. Time medians use successful calls. Token medians use successful calls with reported totals. Reasoning tokens count toward the total. The CLI tab shows elapsed time and time since the last output.',
      ],
    ],
    keys: [
      'Shortcuts',
      'Navigate the office and manage local records.',
      [
        'Keyboard',
        'Ctrl + 1 opens the office, Ctrl + 2 tasks, Ctrl + 3 files, Ctrl + 4 analytics, Ctrl + 5 the CLI, Ctrl + 6 shared memory and Ctrl + 7 performance. F1 opens this guide. Enter sends a message. Shift + Enter adds a line. Esc closes an open panel.',
      ],
      [
        'Project CLI',
        'Follow calls, process IDs, data flow and exit codes. Select an available worker and send one direct message. This starts a separate model call. Your main task, lead and draft stay intact. Live messages can consume subscription quota. System shell commands are unavailable.',
      ],
      [
        'Floor',
        'Use the wheel to zoom, drag to move and double-click to center. The whole team shares one floor, up to 21 people. Select a worker to see its model and status. Playback speed affects the animation only.',
      ],
      [
        'Leisure corner and replay',
        'The office has a single floor. Free workers spend time in the leisure corner on the right with a book, coffee, music, a newspaper or their phone. When called, delivering or receiving papers or speaking, a worker walks to the desk. Being free never counts as work. Replaying a completed task makes no new model calls. An idle office stops drawing after two minutes without interaction. Moving the pointer or starting work wakes it immediately.',
      ],
      [
        'Local history',
        'Tasks, selected sources, images and undo copies stay on this computer. Delete completed or cancelled tasks from task details. Applied files, usage and budget records remain in place.',
      ],
      [
        'Trouble saving',
        'Keep the window open if a disk write fails. Free some space, then retry saving. Closing before saving loses any answer that is still in memory.',
      ],
      [
        'After an interruption',
        'Unfinished calls are paused when the app reopens. Check your connections and resume. Completed steps stay complete. A provider may still charge for a call that was interrupted.',
      ],
    ],
  },
}
const actions = {
  start: 'team',
  crew: 'rules',
  discuss: 'rules',
  intelligence: 'performance',
  memory: 'memory',
  accounts: 'limits',
  limits: 'limits',
  input: 'settings',
  delivery: 'history',
  analytics: 'analytics',
  keys: 'settings',
}
export function lessons(ui = 'tr') {
  return Object.entries(copy[ui] || copy.en).map(([id, [title, intro, ...steps]]) => ({
    id,
    title,
    intro,
    steps,
    action: actions[id],
  }))
}
