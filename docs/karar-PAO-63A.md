# PAO-63A: Çalışan işe talimat eklenir

Tarih: 25 Aralık 2026. Dayanak: 25 Aralık karşılaştırmasının "Göreve anında müdahale" eksiği; bugün çalışan işe yalnızca Duraklat ve İptal vardı. PAO-22A (adım dosya yazdıysa yerel test yeniden çalışır), PAO-30A (tek düzeltme karşılanmamış talimat için de başlar) ve PAO-62A (ilk denetim talimatı görmediyse ikinci denetim yapılır) bu ölçüde değişir; kalanları geçerlidir.

1. Sahip, çalışan canlı işe durdurmadan talimat ekler. Çalışan çağrı kesilmez ve talimatı görmez; **sonraki** çağrılar görür. İstek, başlık ve kapsam değişmez.
2. Kabul: iş çalışıyor olmalı. Doğrudan sohbet, CLI sekmesi, prova, sahibin başlattığı denetim, başlamış düzeltme ve bitmiş denetim kabul etmez. Denetim sürerken yalnızca düzeltme hakkı olan akıllı ekip işi kabul eder. Reddedilen taslak silinmez.
3. Sınır: iş başına 5 talimat, her biri en çok 2.000 karakter, toplam 8.000 bayt. Gizli bilgiye benzeyen metin ve henüz karşılanmamış bir talimatın aynısı reddedilir.
4. Sonraki her istek bütün talimatları taşır; lider seçimi, test onarımı ve söz dizimi düzeltmesi taşımaz. Çelişkide en yeni talimat geçerlidir. Talimat erişimi, ekibi, çağrı sınırını ve onayı değiştirmez. Talimat yoksa istekler bayt bayt eskisi gibidir. Yer darsa talimat kısaltılmaz.
5. Teslimden sonra talimat kaldıysa teslimin yazarı bir ek adım yapar: tek deneme, devir yok, yalnızca işin onaylı çağrı sınırı içinde ve denetimin çağrısı ayrıldıktan sonra. Gönderilmiş adım durdurma veya yeniden açmadan sonra tekrar gönderilmez.
6. Bir talimat, onu taşıyan son teslim, düzeltme veya ek adım başarıyla bitince "verildi" sayılır. Uygulandığını kanıtlamaz; arayüz de öyle demez. Yalnızca seçilmemiş bir dosya öneren ek adım sayılmaz.
7. Ek adım dosya yazdıysa eski test sonucu düşer ve test yeniden çalışır.
8. Talimat alan iş denetimini yerel testle atlayamaz.
9. Denetim sırasında gelen talimatı tek otomatik düzeltme taşır; denetim geçse, emin olmasa veya bulguları yerelde görülmese bile. Denetim talimatı görmediyse ikinci denetim yapılır.
10. Denetimin görmediği talimat varsa denetim güncel sayılmaz. Verilemeyen talimat varsa iş uyarıyla biter: onay uyarıyı kabul etmeyi ister, toplu onay almaz, bildirim söyler, düzeltme isteğine hazır gelir.
11. Talimat riskli bir işe benziyorsa iş riskli sayılır; tek kişilik işe, çağrı kaldıysa denetim eklenir. Bu yalnızca sıkılaştırır: sınır artmaz, hiçbir denetim kalkmaz.
12. Kayıt başarısız olursa talimat alınmamış sayılır ve her şey eski hâline döner.

Bedel: talimat ancak çalışan adım bitince okunur; tam erişimli bir adım 30 dakika sürebilir. Hemen durdurmak için Duraklat kullanılır. Ek adım, devir için ayrılan boş çağrıyı kullanır. Kelimeye bakan risk ölçüsü boşuna alarm verebilir. Ek adım istatistikte düzeltme sayılır.

Yapılmadı: çalışan Claude sürecine canlı ileti. Bunun için her çağrıda giriş açık kalmalı; kaçan bir sonuç satırı çağrıyı süre sınırına kadar asar ve kullanım kaydını kaybettirir. Gerçek modelle denenmeden eklenmez.

Denetim sonrası (25 Aralık 2026): dört bağımsız inceleme ve çürütme turu. Kesinleşenler düzeltildi:

- Başarısız veya yarım kalan test onarımından sonra yazan ek adımda test yeniden çalışır. Ek adım sürerken uygulama kapanırsa eski test sonucu düşer (kural 7).
- "Tek model" isteyen riskli iş denetim sırasında talimat almaz, çünkü düzeltme hakkı yoktur (kural 2).
- Lider veya devir denetimi zorunlu kılarsa denetimin çağrısı yeniden ayrılır (kural 5).
- Kaydedilemediği için hiç gönderilmeyen ek adım denenmiş sayılmaz.
- Dosyasız teslimde ek adıma artık "aynen geri ver" denmez. Denetim istemediyse düzeltmeye "denetçi istedi" denmez. Talimat teslimin biçimini değiştirebilir, yanıt şemasını değiştiremez.
- Denetçi ek adımların notunu dosya çıkmasa da okur; küçük denetim ölçüsü bu notu sayar.
- Ekran: boş çağrı yoksa denetim ve ek adım sırasında da baştan söyler. Vazgeçilen veya gönderilen taslak geri gelmez. Yetişmeyen talimat denetçinin açık bulgularını düzeltme isteğinden silmez.
