# Pixel AI Orchestra · İstem diyeti PAO-24B

21 Aralık 2026 · Sahip hedefi: tek modele göre ~3 kat olan token tüketimini, başarıyı düşürmeden 2 kata yaklaştırmak. Vizyon belgesi madde 3 ("AI'ler birbirine daha az veri göndermeli"). Yönetici: Fable. İnceleme (PAO-24A): Neon. Uygulayan: Opus.

## Ölçüm (test kurulumu, 67 ekip çağrısı; az örnek)

- Çağrı başına girdi: Claude ~6.000, Mistral ~9.000, Cursor ~17.000, Google ~20.000.
- Çıktı: Google final 47.600, Mistral final 54.200, Google kalite kontrolü 26.600 (düşünme tokenleri çıktıya dahil).

## PAO-24A bulguları (koda karşı)

- Her aşamada tüm kaynak ve revizyon dosyalarının tam metni gidiyor; oylamada da.
- Öneriler için saklanan birleşik fark (`f.diff`) istemde hiç kullanılmıyor: 1 satırı değişen dosya hem kaynak hem öneri olarak tam gidiyor.
- Finalde aynı dosyayı değiştiren her dalın tam kopyası gidiyor; tekilleştirme yalnız kalite kontrolünde ve yalnız bayt bayt aynı dosyada.
- Aşamaya göre düşünme düzeyi yok; Google modelleri "-high" sabit.
- Google ve Cursor CLI'ları sabit sistem/araç yükünü kapatacak bayrak sunmuyor.

## Bu turun kuralları (yalnız istem içeriği)

1. **Bilgi kaybı yok.** Bir aşamaya giden kanıtın bilgi içeriği azalmaz: tam kaynak bir kez + ona karşı fark, tam kaynak + tam öneri ile eşdeğerdir. Kaynağı istemde olmayan öneri her zaman tam gider.
2. **Fark olarak öneri.** review, reply, final ve quality aşamalarında, kaynağı aynı istemde tam bulunan bir öneri tam metin yerine birleşik fark olarak gider; fark tam metnin %60'ından büyükse ya da fark üretilemiyorsa tam metin gider. Satır açıkça etiketlenir (tam mı fark mı, hangi kaynağa karşı).
3. **Finalde tekilleştirme.** Aynı yol için birden çok dalın önerisi: aynı içerik bir kez gider ve hangi dalların önerdiği yazılır; farklı içerikler ayrı ayrı (kural 2'ye göre fark olarak) gider.
4. **Oylamada dosya yok.** vote aşamasına kaynak, revizyon ve öneri dosya metinleri gitmez; dosya adları ve paket yanıtları kalır. (Mevcut talimat zaten "dosyalar ayrıca denetlenir" diyor.)
5. **Bağımsız denetim zayıflamaz.** quality aşamasında denetçi her değişen dosya için tam kaynağı ve değişikliğin tamamını görür; kaynak sığmıyorsa bugünkü davranış aynen kalır. Hiçbir kırpma sırası denetim kanıtını bugünkünden önce düşürmez.
6. **Yanıt biçimi, karar ve akış değişmez.** readReply, oylama, onay, çağrı sayısı, next-step, PAO-22A, yönlendirme ve düşünme düzeyi bu turda değişmez. `lib/next-step.mjs`'e dokunulmaz.
7. **Ölçülebilir kazanç.** Testte sabit bir iş (15 KB kaynak, 3 dal, her biri 1–3 satır değiştirir): vote, final, review ve quality istemlerinin bayt boyu önce/sonra ölçülür; final ve vote en az %40, review ve quality en az %25 küçülür. Rakamlar sonuç bölümüne yazılır.
8. **Geri dönüş.** Eski davranış tek bir proje kuralıyla (`fullEvidence`, varsayılan kapalı) geri açılabilir; arayüzde tek anahtar, TR ve EN.
9. **Testler** gerçek model çağırmaz; her kural için en az bir test; mevcut testlerin beklenen değerleri değişmez, değişmesi gerekiyorsa uygulayan durur ve yazar.

## Sonuç

- İnceleme: Neon (PAO-24A). Uygulayan: Opus (PAO-24B). Bağımsız inceleme: Neon. Düzeltme: Opus (PAO-24C). Hepsi uygulama içinden; ChatGPT modeli kullanılmadı.
- Sabit test işi (15 KB kaynak, 3 dal, her biri 1–3 satır), istem baytı önce → sonra:

| Aşama | Önce | Sonra | Küçülme |
|---|---:|---:|---:|
| vote | 17.638 | 1.506 | %91,5 |
| final | 53.046 | 22.144 | %58,3 |
| review | 34.071 | 18.779 | %44,9 |
| quality | 34.910 | 20.390 | %41,6 |

- İnceleme iki yüksek bulgu verdi, ikisi düzeltildi: fark satırı zarfıyla tam satırdan büyük olabiliyordu (sınır aşımı, denetim alıntısının düşmesi); tekilleştirilmiş manifest onayı reddediliyordu. Fark satırı artık yalnız tam satırdan kesin küçükse kullanılır; hiçbir istem sınırı aşmaz.
- Yönetici kararı: aynı içerikli iki dalda yalnız yol ile verilen onay, mevcut testin dediği gibi belirsiz sayılmaya devam eder (eski davranış korunur).
- Eski davranış "Tam dosya kanıtı gönder" anahtarıyla geri açılır; o kipte istem eski kodla bayt bayt aynı (2.760 karşılaştırma, uygulayanın bildirimi).
- Yönetici doğrulaması: `office:build` + `office:test` tests 589 | pass 589 | fail 0; ayrı tutulan next-step testleri geçti; paket derlendi.
- Doğrulanmayan: gerçek modellerin fark satırıyla aynı başarıyı verdiği; gerçek token kazancı (ölçüm bayt, tek sabit iş); anahtarın ekrandaki görünümü.
- Sıradaki ölçülmüş kaçaklar (bu turda dokunulmadı): aşamaya göre düşünme düzeyi (Google kalite kontrolü 26.600, final 47.600 çıktı tokeni); Google ve Cursor CLI'larının çağrı başına sabit ~17.000–20.000 girdisi.
