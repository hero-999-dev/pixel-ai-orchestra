# Pixel AI Orchestra · Testin kendi kanıtı PAO-40A

22 Aralık 2026. Sahip onayı: PAO-39A'nın önerisi. Risksiz test yazma işinde ücretli denetimin yerine ücretsiz deneme geçer; deneme tam sonuç vermezse bugünkü denetim sürer.

1. **Ne zaman:** akıllı mod, canlı iş, risk yok; iş türü kelime kuralına göre "test yazma". Liderin hafif dediği işler kapsam dışı: içinde kod değişikliği de istenmiş olabilir. Sahip denetim, oylama, tam ekip ya da plan onayı istediyse, denetim elle istendiyse veya kaydedilmemiş yazma varsa denenmez. "Yerel testleri sormadan çalıştır" izni gerekir.
2. **Hangi teslim:** yalnız bir dosya, adı test dosyası adı, işten önce yoktu ve istekte adı geçen test dosyasıyla aynı (yol yazıldıysa yolu da). Diske yazıldıysa diskteki hali aynı kalmış olmalı.
3. **Hangi kaynak:** testin içe aktardığı tek modül. Projedeki dosya, yoksa isteğe yapıştırılan kod. Kod yapıştırılmadıysa istek dosyayı uzantısıyla söylemelidir ("clamp.mjs"); yalnız fonksiyon adı yetmez. İstekte tanınmayan başka dosya adı (color.py), test sayısı ya da yeni dosya yasağı varsa denetim sürer. Koşullar **izin listesiyle** okunur: tek dosya, `node:test` / `node:assert`, kaynağın nereden geldiği, kaynağı değiştirmeme ve bağımlılık eklememe dışındaki her koşul (sayı, uzunluk, dil, üslup, kapsanacak girdiler) denetimi sürdürür. Fonksiyon başına ayrı dosya, var olan test dosyasına ekleme, yeni kod ve "X'i kullanan kod" istekleri de öyle. Adı yazılan `node:` modülü testte gerçekten içe aktarılmış olmalı. Yapıştırılan kod yalnız istekte adı geçen dosya ya da testin yanındaki aynı adlı dosya sayılır. İkisi çelişirse denenmez. Kaynak tek başına çalışan, dış dünyaya dokunmayan bir modül olmalı (PAO-37A kuralı).
4. **Nerede:** PAO-37A'nın kapalı süreci; dosya, ağ, alt süreç ve ortam sırrı yok. `node:test` ve `node:assert` yerine küçük ve katı karşılıkları kullanılır. Beklenmeyen asenkron çağrı, fonksiyon metnini okumak ve üst düzey `await` kabul edilmez. Karşılığı olmayan her şey "kanıt yok" demektir; hata konumu (`stack`) okuyan kod da böyledir. Takılan ya da yüklenemeyen kopya bir kez daha denenir.
5. **Kanıt:** testler asıl kaynakta geçer ve kaynağın tek kusurlu kopyalarının **hepsinde** kalır. 4 ile 80 arasında kopya gerekir. İstekte adı geçen ama testin içe aktarmadığı bir dışa aktarım varsa ya da test edilen bir dışa aktarımdan hiç bozuk kopya çıkmıyorsa kanıt yoktur.
6. **Sonuç:** tam kanıtta denetim çağrısı atlanır ve olay kaydına sayı yazılır. Eksikse not düşülür, denetim sürer. Testler asıl kaynakta kalırsa kalan testlerin adı denetçiye verilir ve denetçinin "geçti" kararı "belirsiz" sayılır; eski sonuç her yeni değerlendirmede silinir. Sahibin istediği denetimde deneme bilgi verir, denetimi atlatmaz. İş yine sahibin kararını bekler.
7. Projenin kendi testi kaldıysa, boşsa ya da bayatsa deneme onu geçersiz kılmaz.

## Ölçüm

PAO-39A'daki altı test işi: dördü tam kanıt (12/12, 12/12, 27/27, 33/33), biri 32/33 (denetim sürer), ayrıştırılamayan 63ccb623 denenmez. Beş dosyada 117 bozuk kopyanın hepsinde kapalı ortam ile gerçek Node aynı kararı verdi. Tam kanıt alan dört işin denetimleri 69.517 token harcamıştı ve hiçbiri ana kusur bulmamıştı.

## Sınırlar

Tam kanıt, testin her girdiyi düşündüğü anlamına gelmez: birbirini tekrarlayan testlerden biri silinince de kanıt tam kalabilir. Zayıf yön, kaynakta olmayan davranıştır.
- Mesajsız bir doğrulama hatasının metnini okuyan testlerde yakalanan kopya "kaçırıldı" sayılabilir. Sonuç yalnız gereksiz bir denetimdir.

## Durum

22 Aralık 2026: ilk sürüm 16:10Z'de, düzeltilmiş sürüm 18:32Z'de kuruldu. Dört canlı iş:

| İş | Sonuç | Token |
|---|---|---:|
| 1 | Tek modelle planlandı, bu adıma gelmedi | 55.063 |
| 2 | 22/23 yakalandı, denetim sürdü | 22.497 |
| 3 (shorten) | Bir test asıl kodda kaldı; Mistral denetçisi yine de onayladı. Gerçek Node: 11/12, testin beklentisi yanlış | 22.129 |
| 4 (chunk) | 16/16 yakalandı, denetim atlandı. Gerçek Node: 17/17 | 10.698 |

Üçüncü iş 6. maddedeki "kalan testler denetçiye verilir" kuralını getirdi.

18:32Z sürümünde bilinen haksız atlamalar: dosya ile fonksiyonu birlikte isteyen ya da dosyayı uzantısız anan bazı istekler, büyük/küçük harf farkı, aynı adlı iki dosya. Kaynakta düzeltildi. Neon bu düzeltmeleri inceledi ve beş kusur daha buldu; onlar da düzeltildi, ama son beş düzeltmeyi başka bir model incelemedi.

Testler 786/786. Eski altı işin sonuçları ve beş dosyada gerçek Node karşılaştırması değişmedi. Bu paket 19:15Z'de kuruldu.

19:15Z sürümünde bağımsız incelemenin bulduğu ve kaynakta düzeltilen kusurlar: yalnız fonksiyon adı verilen isteklerde başka dosyadaki aynı adlı fonksiyon görülmeyebiliyordu; test düzeltildikten sonra eski "kaldı" sonucu denetçiye gidebiliyordu; yoğun bilgisayarda takılan kopya "yakalandı" sayılabiliyordu; istenen test sayısı ve adıyla istenen girdiler denetlenmiyordu. Son grubun (test sayısı, yeni dosya, adı geçen girdi) düzeltmesini başka bir model incelemedi. Bilerek bırakılan: build, dist, out, release ve coverage klasörlerine bakılmaz.

Bu düzeltmelerle testler 790/790; 20:35Z'de kuruldu. Beşinci canlı iş (initials, yalnız GLM): 18/18 yakalandı, denetim atlandı, gerçek Node 17/17, 21.477 token.

20:35Z sürümünde bağımsız incelemenin bulduğu haksız atlamalar: "dosya oluşturma" yasağı, "tek bir test", "geçersiz girdiler", satır sınırı ve dil gibi koşullar denetlenmiyordu. Yasak listesi hep eksik kaldığı için kural izin listesine çevrildi (madde 3). İkinci Claude incelemesi ve Neon yeni kuralda da açıklar buldu; hepsi düzeltildi ve teste bağlandı. Neon'un son dört bulgusunun düzeltmesini başka bir model incelemedi. Yüklenirken takılan kopya artık yeniden denenir.

Bedeli: "boş, hatalı ve sınır girdiler" isteyen iki eski iş artık hiç denenmez, denetimleri sürer. Altı eski işten üçü tam kanıt alır (12/12, 12/12, 27/27).

Testler 792/792. Bu paket 22 Aralık 22:03Z'de kuruldu.
