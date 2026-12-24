# Pixel AI Orchestra · Küçük işin denetimi önce GLM ve Mistral'e PAO-47A

23 Aralık 2026 · Sahip kararı: küçük işlerin denetimi önce GLM ve Mistral'e verilsin, riskli işlerde Opus ya da Sonnet kalsın. Amaç güçlü modellerin ve Claude aboneliğinin sınırını korumak. Dayanak: `karar-PAO-46A.md` (GLM ve Mistral 9/10, boş alarm yok). O sınav kalite sıralaması yapmaya yetmez; bu yüzden puan değil, yalnız küçük işe özel bir sıra konur.

## Kurallar

1. **Küçük iş.** Yalnız şunların hepsi doğruysa: canlı iş, `job.smart` var, `rules.benchmarks !== false`, `smart.risk !== true`, lider yükü `risky` değil, `smart.kind` `solo` ya da `pair`, işte görsel yok, kesilen çağrıdan kalan dosya yok (`j.cut` / kayıp adlar), denetlenecek malzeme **en çok 8.000 karakter**. Malzeme: denetçinin teslimat olarak göreceği yanıt metni ile denetlenen dosyaların içeriği; aynı içerik iki kez sayılmaz. Boyutu bilinmeyen, kaydı eksik ya da kısaltılmış dosya varsa iş küçük değildir. Şüphede küçük değildir. 8.000 sınırı sınavdaki en büyük istek boyundan gelir (7.680 bayt).
2. **Sıra.** Küçük işin `quality` aşamasında (ilk denetim ve `recheck`) hazır olan `glm-5-3`, `mistral-large-4` ve `mistral-large-4-0-3` aileleri öbür hazır denetçilerden önce gelir. Kendi aralarında bugünkü puan geçerlidir. Bu bir sıralama ölçütüdür, puan tablosu değişmez.
3. **Daha güçlü kurallar.** Şunlar aynen kalır ve yeni sıradan önce gelir: sahibin seçtiği denetçi ve `force`, yazardan bağımsızlık (`exclude`), işe daha önce katılmamış olanı tercih (`usedIds`), abonelik önce/ücretli API sırası, kota yedeği, hazır olmama. Ücretli API üzerinden gelen GLM ya da Mistral bu sıradan yararlanmaz. Yeni sıra liderin denetçi önerisinden (`prefer`) önce gelir.
4. **İkinci deneme.** Küçük iş denetiminde ilk denetçi başarısız olursa (süre, kota, sağlayıcı…) ikinci deneme bu sıradan yararlanmaz ve bugünkü puanla seçilir. İki Mistral aboneliği modelinin art arda denenmesi bu kuraldan doğmamalıdır.
5. **Riskli iş.** Hiçbir şey değişmez: `risk` satırı geçerlidir.
6. **Görünürlük.** Seçilen denetçi bu sırayla öne geçtiyse rota nedeni "Küçük iş · denetim destek modelde" olur ve "Denetim · orta kademe yeter" yazılmaz. Sıra sonucu değiştirmediyse (zaten birinciydi) neden bugünkü gibi kalır. TR ve EN tam.
7. **Tahmin.** İş başlamadan teslimatın boyu bilinmez; tahmin ve önizleme değişmez, kesin denetçi sözü vermez.
8. **Değişmeyen.** `review`, `vote` ve öbür aşamalar, akıllı olmayan projeler, demo, tek koltuk sohbeti, elle istenen denetim, süre sınırları, `next-step.mjs`, varsayılan ayarlar.

## Bitti sayılması

Her kural için `tests/small-audit.case.mjs` içinde test: sınırın iki yanı (8.000 / 8.001), eksik dosya, risk, lider önerisi, yazar GLM iken Mistral, ikisi de hazır değilken bugünkü seçim, ilk deneme düşünce ikinci deneme, ücretli API, elle seçim, `recheck`, neden metni TR/EN. Testler gerçek model çağırmaz. Eski bir test beklentisi yalnız bir kural gerektiriyorsa kural numarası yazılarak değişir.

## Durum

23 Aralık 2026: kod yazıldı, 878 test geçti. Bağımsız inceleme (Grok ve üç salt okunur inceleme) madde 1'de altı boşluk buldu. Şu durumlar artık küçük iş sayılmıyor:

- Teslimdeki bir dosya reddedildiyse.
- Dosya kısaltılmış kanıttan üretildiyse.
- Diskteki sürüm kayıttan farklıysa.
- Aynı adım iki kez tam erişimle çalıştıysa (yeniden başlatmada kayıt eksik kalabilir).
- İstek, GLM ya da Mistral'in kendi adı ve rolüyle sığmıyorsa. Önceden ekibin ilk üyesiyle ölçülüyordu.

Bilinen sınırlar:

- 8.000 karakter yalnız teslimi ölçer, projeden eklenen kaynakları değil.
- Değişiklik kaydı, bilerek gizlenen adları (örneğin parola dosyaları, .github, dist) görmez. Böyle bir değişiklik iş boyutuna katılmaz ve denetçiye de bildirilmez. Bu eski davranıştır.
- Tekrar denetimde (recheck) ikinci deneme yoktur. GLM ya da Mistral orada başarısız olursa ikinci denetim yapılmaz.
- Çok kısa satırlı büyük dosyalarda ve kayıtlı fark uymadığında ölçüm uygulamayı birkaç saniye bekletebilir.

Kurulum: 23 Aralık 2026, 15:21Z (geri alma: `npm run office:install -- --restore=2026-12-23T15-21-29.990Z`).

Canlı deneme: iki küçük işi de GLM denetledi ve geçirdi; yazılan iki dosya ayrıca çalıştırılıp doğrulandı. İkisinde de GLM eski puanla zaten öndeydi, bu yüzden yeni sıranın sonucu değiştirdiği bir canlı iş henüz görülmedi. Denetimler 9.857 ve 9.497 token, yazan Opus 67.731 ve 67.195 token (çoğu önbellek).

Geçmiş: önceki 23 küçük canlı işin 9'unu GLM ya da Mistral, 14'ünü Grok, Google ve Cursor koltukları denetlemiş; Claude aboneliği hiçbirinde denetçi değildi. Bu değişiklik Claude'u değil, Google ve Cursor sınırlarını korur. Claude tüketimi yazar adımındadır.
