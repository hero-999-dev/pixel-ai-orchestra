# Pixel AI Orchestra · İş sonu değerlendirmesi PAO-27A

21 Aralık 2026 · Vizyon belgesi madde 8 ("Orkestranın kendisini geliştirmesi"). Yönetici: Fable. Uygulayan: Opus. Denetçi: Neon.

## Amaç

Tamamlanan her ekip işi için uygulama, kimin ne kadar harcadığını ve harcamanın işe yarayıp yaramadığını kısa bir değerlendirme olarak göstersin. Değerlendirme yalnız kayıtlı sayılardan hesaplanır: **hiç model çağrısı yapmaz, hiç token harcamaz.**

## Kurallar

1. Yeni saf modül `apps/office/lib/retro.mjs`: `jobRetro(job, calls)` → `null` ya da `{ members, notes, measured }`. Dosya, ağ, saat, rastgele sayı kullanmaz; girdilerini değiştirmez.
2. `null` döner: iş `done` değilse, `job.direct` ise (tek koltuk sohbeti), prova işiyse (`mode !== 'live'`) ya da hiç çağrı yoksa.
3. `calls`: o işin defter satırları (`runUsage` ile aynı kaynak). Süren çağrı (`busy`) sayılmaz.
4. `members`: çağrı almış her ekip üyesi için bir satır: `{ agent, calls, tokens, share, stages, used }`.
   - `tokens`: yalnız `meter.source === 'reported'` ve pozitif sonlu toplamlar. Ölçülmeyen çağrı toplamı sıfır saymaz; satırda `unmetered` sayısı tutulur.
   - `share`: ölçülen iş toplamına oran (0–1); toplam 0 ise `null`.
   - `stages`: üyenin çağrı aldığı aşama adları, sıralı ve tekil.
   - `used`: `true` üyenin çıktısı sonuca girdiyse: son teslimi o yazdıysa (`job.final.agent`), bir dosyası uygulandıysa (`files[].applied` ve `from`), ya da geçerli (eskimemiş) kalite kararı ondan geldiyse. `false` hiçbiri yoksa. Yalnız oy veren üye `used: null` (oy bir katkıdır ama ölçülemez).
5. `measured`: `{ tokens, calls, unmetered }` iş toplamı.
6. `notes`: sabit kodlardan oluşan sıralı liste; metin içermez. Kodlar ve koşulları:
   - `first-time`: `signals(job)` teslim satırında `firstTime > 0`.
   - `unused-member`: en az bir üyede `used === false`; not `{ code, agents: [...] }` taşır.
   - `audit-clean`: geçerli kalite kararı `pass` ve hiç `revise` kararı yok.
   - `audit-found`: geçmişte ya da şimdi en az bir `revise` kararı var.
   - `audit-skipped`: `cleanChecks(job.checks)?.skippedQuality`.
   - `repair`: `cleanChecks(job.checks)?.repaired`.
   - `smaller-team`: `first-time` var, `audit-found` yok, en az 3 farklı üye çağrı almış ve `unused-member` var. Yalnız bir gözlemdir.
   - `unmeasured`: `measured.unmetered > 0`.
   `audit-clean` ile `audit-found` birlikte bulunmaz.
7. Değerlendirme **hiçbir kuralı değiştirmez**: yönlendirme, tahmin, onay, oylama, yeniden deneme, denetim ve `lib/next-step.mjs` aynı kalır. `retro.mjs` yalnız görünüm ve analiz tarafından okunur.
8. İsteme, ortak hafızaya, CSV'ye ve günlüğe yazılmaz. İstem, yol, dosya adı ve yanıt metni taşımaz; yalnız üye kimliği, sayılar ve kodlar.
9. Görünüm: tamamlanmış ekip işinin kullanım bölümünde (`RunUsage`, kompakt olmayan hali) "Değerlendirme" başlığı altında: her not için tek cümle ve üye satırlarında pay yüzdesi ile "sonuca girdi / sonuca girmedi / oy verdi" etiketi. Not yoksa başlık da çizilmez.
10. Cümleler (TR → EN, `lib/en.mjs`):
    - first-time: "İlk seferde kabul edildi." → "Accepted first time."
    - unused-member: "{adlar} çağrıldı ama çıktısı sonuca girmedi." → "{names} was called but the output did not reach the result."
    - audit-clean: "Bağımsız denetim sorun bulmadı." → "The independent audit found no problem."
    - audit-found: "Bağımsız denetim düzeltme istedi." → "The independent audit asked for a fix."
    - audit-skipped: "Yerel testler geçtiği için denetim çağrısı atlandı." → "The audit call was skipped because local tests passed."
    - repair: "Yerel testler bir düzeltme çağrısından sonra geçti." → "Local tests passed after one repair call."
    - smaller-team: "Benzer bir iş daha küçük bir ekiple başlayabilirdi." → "A similar task could have started with a smaller team."
    - unmeasured: "Bazı çağrıların token sayısı ölçülemedi." → "Some calls reported no token count."
11. `controller` durumu: `usage` yanında `retro` alanı (`jobRetro` sonucu). Hesap her durum üretiminde yapılır; kaydedilmez.
12. Erişilebilirlik: etiketler yalnız renkle ayrılmaz; metin taşır.

## Kabul

- `tests/retro.case.mjs`: kural 2'nin dört `null` durumu; kural 4'ün her alanı (ölçülmeyen çağrı, sıfır toplam, yalnız oy veren üye, uygulanan dosya, kalite kararı); kural 6'nın her kodu için bir olumlu bir olumsuz örnek; `audit-clean`/`audit-found` birlikte olmaz; girdiler değişmez; çıktıda istem/yol/yanıt metni yok.
- Tüm takım ve saklı sonraki-adım testleri geçer. Testler gerçek model çağırmaz.

## Düzeltme · PAO-27B

İnceleme, ilk sözleşmenin kayıtlardan kanıtlanamayan cümleler kurdurduğunu gösterdi. Aşağıdakiler kural 4, 6, 9, 10 ve 11'in ilgili yerlerinin **yerine geçer**.

1. `used` kalkar; yerine `role` (tek kod, ilk uyan geçerli):
   - `final`: `job.final.agent` bu üye. Etiket "sonucu yazdı" / "wrote the result".
   - `applied`: bir dosyası uygulandı; sahibin düzenlediği sürüm uygulandıysa `editedFrom` zinciri asıl dosyaya kadar izlenir (döngüye ve eksik kayda dayanıklı). "dosyası uygulandı" / "file applied".
   - `audit`: `outcome === 'ok'` olan bir `quality` çağrısı var. Sonradan eskimesi rolü değiştirmez. "denetledi" / "audited".
   - `helped`: `vote` dışında başarılı bir çağrısı var. "ara çalışma yaptı" / "did interim work".
   - `voted`: yalnız başarılı `vote` çağrısı var. "oy verdi" / "voted".
   - `no-answer`: hiçbir çağrısı `ok` bitmedi. "yanıt alınamadı" / "no answer".
2. `unused-member` ve `smaller-team` kalkar: ara çalışmanın sonuca katkısı ve daha küçük ekibin yeteceği kayıtlardan bilinemez. Yerine `no-answer` notu `{ code, agents }`: "Yanıt alınamayan üye: {adlar}." / "No answer received from: {names}."
3. `first-time`: ek koşul, işte (başarılı ya da başarısız) hiç `repair` çağrısı yok. `performance.mjs` değişmez.
4. `repair`: `repaired` **ve** `status === 'passed'`.
5. `audit-skipped`: `skippedQuality` **ve** işte başarılı `quality` çağrısı yok.
6. `audit-clean`: geçerli karar `pass`, hiç `revise` yok (aynı). Karar eskiyse not çıkmaz, olumsuz bir not da doğmaz.
7. Not sırası: first-time, no-answer, audit-found | audit-clean, audit-skipped, repair, unmeasured.
8. Eski ya da bozuk kayıt (`files` yok, öğe `null`, `name` yok, `auditHistory` dizi değil) hata fırlatmaz: yardımcılara temizlenmiş sığ kopya verilir. `quality.mjs` ve `performance.mjs` değişmez.
9. `controller`: defter sorgusu yalnız iş `done`, `live` ve tek koltuk değilse yapılır.
10. Görünüm: üyenin ölçülen token'ı 0 ve `unmetered > 0` ise pay "—". Ad yerleştirme `replace` ile yapılıyorsa işlev biçiminde (`$` güvenli).
11. Testler: her rol ve her not için olumlu/olumsuz örnek; başarısız oy ve devir satırları; düzeltmeden sonra `failed`/`stale`; onaydan sonra eskiyen test ve denetim; elle istenen denetim; `editedFrom` zinciri; bozuk kayıtlar; `RunUsage` gerçekten çizilerek tam ve kompakt görünüm, etiketler, "—", TR ve EN; controller alanı kaynak taramasıyla değil gerçek `state()` çıktısıyla.

## İkinci düzeltme · PAO-27C

1. `audit-found` cümlesi denetçinin bağımsızlığını iddia etmez (`contributor` işaretli denetçi de `revise` verebilir): "Denetim düzeltme istedi." / "The audit asked for a fix."
2. `first-time`: bu işten bir düzeltme görevi açıldıysa (başka bir işin `revisionOf.id` değeri bu iş) not çıkmaz. `jobRetro(job, calls, { revised })`; `revised` bilgisini `controller` kayıtlardan verir, modül saf kalır.
3. `no-answer` metni, gelen ama reddedilen yanıtı da kapsar: etiket "geçerli yanıt alınamadı" / "no valid answer"; not "Geçerli yanıt alınamayan üye: {adlar}." / "No valid answer received from: {names}."
4. Temizlenmiş kopya `auditHistory[].checkedIds` (dizi değilse atılır) ve ekip/rota alanlarının türünü (metin olmayan `model`, `pool`, `effort`) de kapsar; bozuk kayıt hata fırlatmaz.

## Sonuç

21 Aralık 2026 · Kabul edildi, paketlendi; henüz kurulmadı.

- Uygulayan: Opus (uygulama içinden, üç tur). İnceleyen: Neon ve salt okunur iki bağımsız denetim. Son tur (PAO-27C) yöneticinin okuması ve testlerle kabul edildi, ayrıca ikinci bir modelce incelenmedi.
- Kontrol: 643/643 test, ayrı tutulan sonraki adım testleri geçti.
- Bilerek yapılmayan: "daha küçük ekip yeterdi" ve "katkısı olmadı" cümleleri. Kayıtlar bunu kanıtlamaz; kontrollü karşılaştırma gerekir.
- Bilinen sınır: tam erişimde bir üyenin dosyasını sonradan başka bir üye ezerse rol yine ilk yazanda kalabilir.
- Görülmeyen: canlı penceredeki görünüm; büyük veritabanında sorgu hızı.
