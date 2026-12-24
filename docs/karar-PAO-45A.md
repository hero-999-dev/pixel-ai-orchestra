# Pixel AI Orchestra · Aşırı tüketen çağrı durur PAO-45A

23 Aralık 2026 · Sahip onayı: "evet" (model başına bütçe; bir çağrı normalini çok aşarsa durdurulup iş başka modele devredilsin).

## Ölçülen

250 çağrı. Tek gerçek kaçak: GLM `final`, 1.033.442 token (964.096'sı önbellek, 214 sn), sonuç başarılı. Aynı havuzun ikinci en büyüğü 135.570. Doğrudan sohbetlerde Opus 5,6 milyona çıkıyor ve bu sağlıklı. Kaçak hızlıydı; süre sınırı onu yakalamazdı. Yarıda kesip devretmek yeniden başlama demek, bu yüzden tavan yüksek tutulur.
Vibe (GLM, Mistral) `--max-tokens` ve `--time-limit` bayraklarını destekliyor, kesince kullanım kaydını yazıyor. Diğer CLI'larda uygulama yalnız süreci öldürebilir ve kullanım kaybolur.

## Kurallar

1. Ayar: proje kuralı `callCeiling`, varsayılan açık, yeni işte sabitlenir. Alanı olmayan eski iş kapalı sayılır. Prova kipinde çalışmaz.
2. Yalnız `mistral` havuzunda ve plan, branch, review, reply, vote, final, quality aşamalarında durdurulur. Sohbet, lead, fix, syntax, onarım, tekrar denetim, `single` ve `noRetry` çağrıları hiç durdurulmaz.
3. Tavan bağlanmadan önce hepsi doğru olmalı; değilse çağrı tavansız çalışır:
   a. `autoHandoff` açık; işte daha önce kesilen çağrı yok; o an tavanlı başka çağrı çalışmıyor (iş başına en çok bir kesinti).
   b. Aynı seçim kurallarıyla (sabit seçim kalkmış, riskli finalde güçlü koltuk şartı dahil) bu modelden farklı, hazır ve ücretli API olmayan bir varis var. Seçim döngüsü ve bu kontrol aynı işlevi kullanır.
   c. Çağrı hakkı: akıllı işte kesinti hakkı kural 7 ile geri verilir. Akıllı olmayan işte `used + 1 < maxCalls` ve kalan zorunlu aşamalara yer kalıyor olmalı; hesaplanamıyorsa tavan yok.
   d. Çağrı tam erişimliyse iş bağımsız denetim içermeli (`rules.quality` veya `qualityPending`).
   e. Bayrak bu vibe kopyasının `--help` metninde var. Yoklama iş döngüsü dışında yapılır, yol + boyut + tarih ile saklanır, 10 sn sınırlıdır. Sonuç yoksa veya yoklama başarısızsa bugünkü gibi çalışır; çağrı bu yüzden asla başarısız olmaz. İki bayrak ayrı ayrı yoklanır.
4. Tavan, havuzun bildirdiği toplam tokendır (önbellek dahil; vibe da böyle sayar): `max(400.000, 3 × taban)`, 1.000'e yukarı yuvarlanır. Taban: aynı rota (`sameRoute`) ve aynı aşamanın, canlı, sonucu ok, kaynağı `reported` son 40 kaydı; en büyük `ceil(n/10)` tanesi atılır, kalanın en büyüğü tabandır. n < 5 ise taban yok, tavan 400.000. Kesilmiş (`budget`) kayıt harcadığı tokenla örnek sayılır; böylece sağlıklı büyüme tavanı yukarı taşır. Üst sınır yoktur.
5. Aynı rota ve aşamada son 10 biten çağrının 2'si `budget` ise tavan bağlanmaz, yalnız kayıt tutulur ve nedeni yazılır.
6. vibe `outcome: token_limit` → yeni, kurtarılabilir hata kodu `budget`; kullanım kaydı taşınır. `outcome`, `error` alanından önce okunur. Diğer sınır sonuçları bugünkü gibi `invalid`, `deadline` → `timeout`. Tavanı son yanıtta geçip biten çağrı başarıdır.
7. Kesinti: bilet gerçek tokenıyla kapanır, havuz kapanmaz, uyku yazılmaz, mevcut devir yolu çalışır. Akıllı işte `maxCalls` bir kez 1 artar (denetim ve düzeltme hakkı yenmesin). `j.cut = {key, agent, ticket, spent, ceiling, at}` işle birlikte kaydedilir. Varis ve işin geri kalanı tavansızdır; yeniden başlatma bunu değiştirmez.
8. Devam ettirilen işte kesilen model o adımda tekrar seçilmez. Başka hazır koltuk yoksa mevcut bekleme / engel davranışı geçerlidir; kesilen model kendiliğinden sınırsız koşturulmaz.
9. Tam erişimde yarım kalan dosyalar geri alınmaz; mevcut geri alma kaydı tutulur ve kayıt `interrupted: true` alır (yalnız kesilen biletin kayıtları). Varis istemine dosya adları (en çok 20) ve "yarım kalmış olabilir, diskteki güncel hali oku, tamamla veya düzelt" bilgisi girer; "SOURCE satırları güncel dosyadır" cümlesi bu dosyalar için geçersiz denir.
10. İşte `interrupted` kayıt veya kaydı tutulamamış değişiklik varsa denetim atlanamaz (`skipsQuality`, `provesTests` false). Denetçi, varisin dokunmadığı yarım dosyaları da görür.
11. Her canlı vibe çağrısı, bayrak varsa, `--time-limit = floor(yürürlükteki sınır / 1000) - 20` alır (en az 30). Uygulamanın sınırı yedek kalır. Amaç, süre dolunca token kaydının kaybolmaması. Bu kural `callCeiling` kapalıyken uygulanmaz.
12. Kayıt: bilete `reach`, `ceiling: {tokens, samples, enforced, why}` ve vibe dışa aktarımındaki `steps` eklenir (izin listesine de). Alt ajan kullanımı ayrı `sub` alanında durur, toplamı değiştirmez. İstem, yol ve dosya adı deftere yazılmaz.
13. Diğer havuzlar durdurulmaz. Verimlilik ekranında her model için "alışılmışın çok üstünde" çağrı sayısı gösterilir: önbellek dışı (giren + çıkan - önbellek) tokenı, aynı rota ve aşamanın kural 4 tabanının 3 katını ve 60.000'i aşan biten çağrılar; n < 5 ise sayılmaz. Alanlardan biri yoksa veya önbellek girenden büyükse kayıt dışarıda kalır.
14. Yönlendirme puanı: `budget` nötrdür (zayıf modeli haksız yere düşürmesin).
15. Görünen: çağrı satırında `Token sınırı 400.000`; kesintide bir uyarı `Token sınırı aşıldı · en az <harcanan> / <sınır>`, ardından devir satırı. Proje ayarında `Aşırı tüketen çağrıyı durdur`; açıklaması yalnız GLM ve Mistral ekip adımlarını durdurduğunu, sohbetlere dokunmadığını ve otomatik devir gerektirdiğini söyler. TR ve EN tam.

## Bilerek yapılmayan

Öğrenilmiş süre sınırı ve adım sınırı (adım geçmişi yok; şimdi kaydı başlar). Claude, Google, Cursor, Grok için kesme (önce canlı akış denenmeli).

## Doğrulama

Testler model çağırmaz. En az: tavan hesabı (n=0, 4, 5, 16, tek dev örnek, budget örneği), 3a-3e'nin her biri, üç paralel dalda tek tavan, bayraksız / yoklaması bozuk vibe, `token_limit` + `error` birlikte, kesinti sonrası devir ve çağrı hakkı, varis yokken bekleme, yeniden başlatma, tam erişimde yarım dosya + zorunlu denetim + denetçinin dosyayı görmesi, eski iş, kapalı ayar bugünkü argümanların aynısı, doğrudan sohbet dokunulmaz, sıra dışı çağrı sayımı.

## Düzeltme turu PAO-45A-2 (23 Aralık 2026)

Salt okunur inceleme yedi kusur ve test boşluğu doğruladı. Gerçek GLM çağrısı 500 tokenlık sınırla `budget` koduyla kesildi, kullanım kaydı geldi.

1. **Oylamada devralan:** gruplu aşamada (`source.group`) sınır yalnız, hazır ve bağımsız model sayısı henüz başlamamış oy sayısından fazlaysa konur. Kendi anahtarı zaten `inflight` içindedir. Aksi halde neden `heir`.
2. **Çağrı payı (3c):** `roomForHeir` plan dışı yanıtları (`syntax`, `repair`, `fix`, `recheck`) plan aşaması saymaz; kalan sayı sıfırın altına inmez. Plan dışı uçuştaki çağrı da kalan plandan düşülmez.
3. **Tam erişim:** kesilecek çağrı tam erişimliyse sınır yalnız, devralacak ilk hazır model de gerçekten tam erişimle çalışabilecekse konur. Aksi halde neden `heir`. Yazar kilidini kesilen çağrının kendisi tutuyorsa bu engel sayılmaz.
4. **Kaydedilemeyen dosyalar:** kesilen çağrının kayda giremeyen dosya adları işte saklanır ve devralana yarım olabilir diye bildirilir (toplam en çok 20 ad). Ad bilinmiyorsa ya da kayıt kesilmiş veya başarısızsa genel uyarı cümlesi yine gider. Yalnız adlar gider, içerik gitmez.
5. **Puan (14):** `signals()` `interrupted` kayıtlarını saymaz; uygulanma ve test sonucu devralana yazılır.
6. **"Alışılmışın çok üstünde" sayısı (13):** arayüze giden son 150 çağrıdan değil, tam defterden hesaplanır. Arayüz etiketi sayının kapsamını doğru söyler. `state()` sık çalıştığı için sonuç önbelleğe alınır.
7. **Testler:** yukarıdaki her madde için ayrı durum; ayrıca şunlar bozulunca düşen testler: sınırların `realTurn` üzerinden sahte bir vibe programına bayrak olarak ulaşması ve `token_limit` dışa aktarımının `budget` hatası vermesi; `halfDone` nedeniyle denetimin atlanmaması (geçen güvenilir yerel test, `provesTests` ve `j.unrecorded` ile); `spentOf` alt ajan tokenları; `ticket.sub`/`steps` ve defterin yeniden okunması; kesintide `j.smart.ceiling` +1; riskli işte tek aday zayıfsa `heir`; `personLog` satırında `ceiling`; önceki bir çağrının dosyasının yarım işaretlenmemesi ve devralana yarım diye bildirilmemesi.

Her yeni test, ilgili satır geçici olarak bozulunca düşmelidir. Bozma geri alınır.

## Durum

23 Aralık 2026: yedi düzeltme uygulandı, testler 856/856 (yönetici ayrıca koştu). Bağımsız inceleme: Grok, tek bulgu.

- **Bilinen sınır (Grok):** modeli boş bırakılmış ("CLI varsayılanı") Mistral koltuğunun geçmişi rota sayılmaz, tavanı 400.000 kalır. CLI varsayılanı değişebildiği için boş model uygulamanın hiçbir yerinde tek rota sayılmıyor; bilerek böyle bırakıldı.
- **Canlı:** gerçek GLM çağrısı 500 tokenlık sınırla ilk adımdan sonra `budget` koduyla durdu; 7.477 token kaydı geldi. Sınır adım aralarında denetlenir, tek adımlık çağrı sınırı aşsa da biter.
- PAO-45A-2 sürümü 23 Aralık 2026'da kuruldu.
- **Gerçek ekip işi** (geçici klasör, kaynak kod, taban yalnız bellekte 1.000 tokena indirildi): GLM tam erişimle `topla.mjs` yazdıktan sonra 9.277 tokenda kesildi, Sonnet yarım kalabilecek dosyanın adını alıp işi bitirdi, Haiku denetledi, çağrı payı bir arttı.
- **Bu denemede çıkan kusur:** denetçiye yarım dosyayı diskten okuması söyleniyor, ama dosyalar isteğe sığdığı için erişimi "Yalnız yanıt"a iniyordu; sonuç "Kanıt yetersiz". `auditFits` artık kesilen çağrının dosyası varken erişimi indirmiyor. Testler 857/857. Bu düzeltme ayrı pakette, henüz kurulmadı.
- **Denetim yapılmayacak tam erişimli küçük işlerde** sınır konmaz (kural 3d, neden `audit`); canlı koşuda görüldü.

**Ek (23 Aralık 2026, 13.04Z):** Denetçiye okuma izni veren düzeltme (`auditFits`) kuruldu; önceki "paketlendi, kurulmadı" notu geçersizdir.
