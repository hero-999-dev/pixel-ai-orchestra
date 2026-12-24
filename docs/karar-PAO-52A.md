# Pixel AI Orchestra · Yaygın anahtar biçimleri de gizlenir PAO-52A

24 Aralık 2026 · Sahibin "çalışmaya devam" isteği üzerine. Çıkış noktası `karar-PAO-44A.md` içindeki açık madde: kayda giren dosya metni denetçiye ve önizlemeye yeniden maskelenmeden gider.

## Bulgu

Kaydı tutulan dosya zaten `redact()` ile taranır; aynı süzgeci ikinci kez uygulamak yeni bir şey yakalamaz, yalnız izinli kod satırlarını (`secret = () => null`) bozar. Asıl açık süzgecin kendisindeydi: denenen 12 yaygın biçimin 12'sini de tanımıyordu.

## Kurallar

1. `redact()` yalnız sıkılaştırılır; önceden maskelenen her şey yine maskelenir.
2. Yayımlanmış anahtar biçimleri maskelenir: GitHub `github_pat_`, GitLab `glpat-`, Google `AIza`, AWS `AKIA`/`ASIA`, Slack `xox?-`, npm `npm_`, Hugging Face `hf_`, xAI `xai-`, Stripe `sk_live_`/`rk_test_` ve benzerleri, JWT. Büyük küçük harf ayrılır.
3. `const`/`let`/`var` ile tanımlanan ve adı password, secret, api key, access token ya da authorization ile biten değişkenin tırnaklı değeri maskelenir. Koşul: en az 16 karakter, boşluksuz, içinde harf ve rakam. Satırın kodu kalır.
4. `export AD=değer` ve `set AD=değer` satırlarında aynı adların değeri maskelenir.
5. PAO-44A'nın geri alma kaydı kuralları değişmez: bu biçimlerden birini taşıyan dosyanın kaydı tutulmaz ve adı uyarıda listelenir.

## Kontrol

- `tests/key-shapes.case.mjs`: her biçim, iki kez maskeleme, benzer görünen zararsız kod, uzun satırda hız.
- Yanlış alarm: bu depo, ClaWus ve Nebula'daki 930 dosyada yeni eşleşme sıfır.
- İlk JWT kalıbı `eyJ-` tekrarında çok yavaşlıyordu; hız testi yakaladı, düzeltildi.

## Bilinen sınır

Biçimi bilinmeyen ya da kısa bir gizli değer (`const password = 'kısa1'`), adres içindeki parola (`postgres://ad:parola@sunucu`) ve başka adla saklanan değer hâlâ geçer. Tam erişimli CLI dosyayı diskten kendisi okursa süzgeç devreye girmez.

## Aynı turda: denetimsiz kalan düzeltmelerin incelemesi

Sonnet, yazarı olmadığı dört yeri salt okunur inceledi.

- PAO-51A geri alma düzeltmesi: kusur bulunmadı (yalnız kod okundu).
- PAO-33A, `scope.mjs` `withoutCode()`: kod çiti içindeki düz yazı emir ("refactor cart.mjs (yeni API);") malzeme sayılıyor ve istek hafif iş oluyordu. Yeniden üretildi ve düzeltildi: çitte emir taşıyan bir cümle varsa istek hafif sayılmaz. Yorumlar, tırnak içi ve etiketler arası metin kod sayılmaya devam eder. Test: `tests/tiers.case.mjs` sonu.
- PAO-31A, `runner.mjs` `halt()`: Windows dışında, başlatıcı ilk sinyalle kapanıp alt süreci sinyali yok sayarsa alt süreç yaşayabilir. Windows'ta geçerli değil; düzeltilmedi, açık.
- PAO-40A, `proof.mjs` ORDER kümesi: denetlenmeyen bir koşulun geçebileceği yönünde tasarım notu. Somut girdi bulunamadı; değişiklik yapılmadı.

Tam test: 936/936 (üç parça hâlinde, 24 Aralık 13:27).

## İkinci tur

Sonnet bu değişikliğin kendisini de inceledi ve beş kusur yazdı. Beşi de çalıştırılarak doğrulandı ve düzeltildi:

- Eski anahtar kuralı art arda boş satırlarda karesel yavaşlıyordu (20.000 boş satır 5,3 saniye; şimdi 1 ms). Kusur bu değişiklikten eskiydi.
- `export API_KEY="$1"` gibi yalnız başka bir değeri gösteren kabuk satırları artık gizlenmiyor. `your-key-here` gibi örnek değerler eskisi gibi gizleniyor.
- Çitteki emirde dosya adı ters tırnak içindeyse, fiil listede yoksa ya da önünde adres varsa emir görülmüyordu. Artık çitteki her düz cümle şüphe sayılır. Bedeli: `static int add(int a, int b)` gibi iki yalın kelimeyle başlayan kod da hafif iş yolunu kapatabilir; o zaman istek olağan yoldan gider.

İkinci turdaki düzeltmeleri başka bir model incelemedi.

Tam test, ikinci turdan sonra: 937/937 (24 Aralık 13:35).
