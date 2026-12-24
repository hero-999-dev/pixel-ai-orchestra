# Pixel AI Orchestra · Küçük başla, gerekirse büyü PAO-30A

21 Aralık 2026 · Sahip onayı: akıllı modun yönlendirme ve denetim kuralları değişsin; en güçlü modellerin limit tüketimi azalsın. Dayanak: `karar-PAO-29A.md` ölçümü (ekip 7,4 kat token; yarıdan fazlası tek denetim çağrısı; iki küçük dosya gereksiz yere "küçük ekip" oldu).
Bu onay devir belgesindeki "yönlendirme ve denetim kurallarını yeniden yazma" maddesini yalnız aşağıdaki kurallar için kaldırır. Tahmin, plan onayı, oylama ve kota kuralları değişmez. `lib/next-step.mjs` değiştirilmez. Yeni sabit bağımlılık ve ücretli API yok.

## Kurallar

1. **Başlangıç ölçeği.** Akıllı modda metinden çıkarılan "ayrılabilir iş kolları" (`multi_component`) tek başına ekip kurmaz; üst sınırı "Üret + denetle" (`pair`) olur. Neden kodu kayıtta kalır.
2. **Değişmeyenler.** Kullanıcının açık isteği (paralel çalışma, tam ekip, oylama, iş kolu sayısı, plan onayı) aynen geçerlidir. Risk ve inceleme isteği en az `pair` ister. Büyük proje (`multi_domain`) bugünkü gibi `crew` kalır. Kısa ve basit iş `solo` kalır.
3. **Denetimin erişimi.** Otomatik denetim, denetlenecek bütün dosyalar isteğe eksiksiz sığıyorsa (kısmi, atlanan veya kısaltılan yok) koltuğun erişim ayarı ne olursa olsun `answer` düzeyinde çalışır. Sığmıyorsa `read` düzeyinde çalışır; hiçbir denetim `full` çalışmaz. Kullanıcının elle başlattığı denetim de bu kurala uyar. Diske tam erişimle yazılmış dosyalar da istekte tam içerikle veya değişen satırlarla görünmüyorsa "sığmıyor" sayılır.
4. **Denetimin turu.** `read` düzeyindeki denetimde tur sınırı olan CLI'larda (Mistral) sınır en çok 4 turdur; `answer` düzeyinde bugünkü 3 kalır. Tur sınırı bayrağı doğrulanmamış CLI'lara bayrak uydurulmaz.
5. **Denetimin düzeyi.** `balanced` ve `lean` modlarında denetimin düşünme üst sınırı `medium` olur; riskli işte (`smart.risk`) denetim düzeyi düşürülmez. `off` aynı kalır.
6. **Sorun çıkınca bir düzeltme.** Akıllı modda, `solo` olmayan ve doğrudan sohbet olmayan canlı bir işte otomatik denetim "düzeltme gerekiyor" derse teslimin yazarı en çok **bir** ek çağrıyla düzeltir. Bu çağrı orijinal isteği, denetlenen dosyaların güncel sürümünü ve denetim bulgularını alır. Talimat: yalnız isteğe, değişmez kurala veya testle görülen hataya dayanan bulguyu düzelt; dayanaksız bulguyu uygulama ve kısaca gerekçesini yaz.
7. **Düzeltme koşulları.** Çağrı tavanında yer yoksa, kullanıcı tek model istediyse, elle başlatılan denetimse, kota engelliyse veya yazar tam erişimle çalışamıyor ve öneri dosyası da üretemiyorsa düzeltme yapılmaz; bugünkü davranış sürer. Akıllı tavan, düzeltme için bir çağrı fazlasını ayırabilir ama kayıtlı `maxCalls` sınırını aşmaz; beklenen çağrı sayısı (`expected`) değişmez.
8. **Düzeltmeden sonra.** Yerel test izni varsa test, var olan güvenlik denetimleriyle bir kez yeniden çalışır. Riskli veya inceleme istenen işte bir kez daha bağımsız denetim yapılır (tavan yetiyorsa; yetmiyorsa eski denetim "güncel değil" görünür). Düşük riskte ikinci denetim yoktur ve ekranda eski denetim geçerli onay gibi gösterilmez. İkinci denetimden sonra düzeltme yoktur.
9. **Dayanıklılık.** Yeniden başlatma, duraklatma ve devam etme düzeltme veya ikinci denetimi tekrarlamaz; tamamlanan çağrı yeniden ödenmez. İptal, düzeltmenin yarım bıraktığı yazımı mevcut değişiklik kaydıyla izlenebilir bırakır.
10. **Görünürlük.** Düzeltme ve ikinci denetim olay akışında, kullanım tablosunda, verimlilikte ve iş sonu değerlendirmesinde doğru aşama ve kişiyle görünür. Token'ları iş toplamına girer. TR ve EN metinler tamdır.
11. **Ortak kapsam.** Akıllı mod dışındaki projelerde ölçek ve düzeltme davranışı aynı kalır. Kural 3–5 bütün projelerin denetimine uygulanır.

## Kabul testleri

- PAO-29A'daki iki ölçüm görevinin metni `pair` olur; açık "iki kola böl", "paralel", "oylama" istekleri bugünkü sonucu verir.
- Denetim erişimi: tam sığan → `answer`; kısmi veya atlanan → `read` ve 4 tur; koltuk `full` olsa da `full` yok.
- Düzeltme: revise → bir çağrı; pass/uncertain/unavailable → yok; tavan dolu → yok; devam ettirme tekrar etmez; riskte ikinci denetim, düşük riskte yok.
- Bütün eski testler geçer. Bir testin beklentisi bu karar yüzünden değiştiyse testte kural numarası yazılır; başka beklenti gevşetilmez.

Model katmanları ve aşama yönlendirmesi ayrı karar olacak (PAO-30B), burada yapılmaz.
