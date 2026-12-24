# Pixel AI Orchestra · Tek CLI: Grok ve Cursor PAO-41A

22 Aralık 2026. Neden: sahip eski Grok ve Cursor CLI'larını kaldırdı, yerine tek program geldi. Uygulama Cursor'u bulamıyordu, çünkü yalnız `cursor-agent` arıyordu.

## Kurallar

1. Eski `cursor-agent` kuruluysa önce o kullanılır. Yoksa yanında `agent-host` bulunan `grok` programı Cursor bağlantısı sayılır. Bir klasörde `agent-host` varsa o klasör birleşik program sayılır. Yalnız `grok` ve `agent` bulunan eski, herkese açık Grok kurulumu Cursor sayılmaz.
2. İstek metni komut satırına yazılmaz; geçici klasördeki `brief.md` ile verilir.
3. Yanıt düzeyinde plan modu ve yalnız yapılacaklar listesi aracı açıktır. Boş araç listesi CLI tarafından yok sayılıyor. Okuma düzeyinde plan modu ve `Read,Grep,Glob` açıktır. Yalnız tam erişim izin sormadan çalışır.
4. Model kimliği seçenek gibi okunamaz. Görsel kabul edilmez.
5. CLI bir Grok hesabıyla açıksa Cursor "oturum gerekli" görünür. Başarısız bir yeniden denetim bu uyarıyı kaldırmaz.
6. Model listesi `models` komutundan gelir. Düşünme düzeyli kimlikler CLI'nın kendi listesinden alınır; o dosyadan başka hiçbir alan okunup saklanmaz.
7. Aylık Cursor kullanımı CLI'nın `usage --json` komutundan okunur. Yalnız oran ve yenilenme zamanı tutulur. ClaWus'un güncel, elle girilmiş ya da kapatılmış satırı önceliklidir; 24 saatten eski ya da süresi dolmuş satır güncel CLI okumasının yerine geçemez. Okuma 15 dakikada bir, yenilenmeden sonra ya da hatada daha erken yapılır.

## Canlı deneme (uygulamanın kendi koduyla, CLI 2.0.25)

Yanıt, akışlı yanıt, okuma ve tam erişim çalıştı. Yanıt düzeyi proje dosyasını açamadı.

## Sınırlar

- Düşünme düzeyi son ekinin sonucu gerçekten değiştirdiği kanıtlanmadı; tek deneme çifti fark göstermedi.
- Her küçük çağrı en az 15 bin giriş tokenı taşıyor; bu CLI'nın kendi yükü.
- Açılıştaki ilk hesap denetimi bitmeden ya da denetim sonuçsuz kaldığında gönderilen iş engellenmez.
- "Grok CLI" bağlantısı da artık aynı Cursor hesabını harcar; ekipte kullanılmıyor.

## Durum

22:03Z paketi kuruldu; Cursor koltuğu uygulama içinden yanıt verdi, kota kaydedildi. Ardından Neon'un dört, ikinci Claude incelemesinin üç bulgusu düzeltildi: CLI kaldırılınca, yeniden kurulunca ya da hesap değişince eski durum sıfırlanır ve kota sonraki yenilemede okunur. Testler 801/801; denetleyici gerçek CLI ile ayrıca denendi. Bu paket de kuruldu. Son üç düzeltmeyi başka bir model incelemedi.
