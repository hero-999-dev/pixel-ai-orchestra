# Pixel AI Orchestra · İş başına token hedefi PAO-23A

21 Aralık 2026 · Vizyon belgesi madde 6 ("Yöneticiye bütçe yetkisi verelim"). Yönetici: Fable. Uygulayan: Opus. Bağımsız inceleme: Neon.

## Kapsam

Bu tur yalnız **ölçüm ve gösterim**. Mevcut kural ("referans tokenler harcama sınırına girdi olmaz", `lib/call-estimates.mjs`) korunur: hedef hiçbir çağrıyı durdurmaz, ertelemez, yönlendirmez. Hedef aşılınca ne olacağı (yalnız uyarı mı, isteğe bağlı adımdan önce sorma mı) sahibin kararıdır ve ayrı turda uygulanır.

## Kurallar

1. **Hedef sahibindir.** Proje kuralı `tokenTarget`: boş (varsayılan) ya da 1.000–5.000.000 arası tam sayı. Yalnız sahibi, proje ayarlarından. Gelen kutusu, çalışan ya da akıllı mod değiştiremez; uygulama kendisi hedef uydurmaz.
2. **İş başına ölçüm.** Her canlı iş için aşama grubu başına ölçülmüş token: planlama (plan, vote), geliştirme (branch, reply, final, chat), inceleme (review, quality), düzeltme (repair). Kaynak yalnız çağrı kaydındaki `meter`; `source === 'reported'` ölçülmüş, diğeri tahmin, yoksa ölçülmemiş.
3. **Bilinmeyen sıfır değildir.** Ölçülmemiş ya da tahmini çağrı varsa toplam "en az" diye işaretlenir ve kaç çağrının ölçülmediği yazılır.
4. **İşte gösterim.** İş görünümünde tek satır: "Token · kullanılan / hedef" (hedef yoksa yalnız kullanılan) ve açılınca dört aşama grubu. Hedef aşıldıysa satır uyarı rengi alır.
5. **Aşım notu.** Ölçülmüş toplam hedefi ilk kez aştığında işe bir kez not düşülür: "Token hedefi aşıldı · kullanılan / hedef". İş durmaz, sorulmaz, hiçbir çağrı atlanmaz.
6. **Önizlemede.** Canlı dağılım tahmininde plan referansı (tam ise `typical`) hedefin yanında gösterilir; `typical > hedef` ise "Bu plan hedefi aşabilir". Referans eksikse karşılaştırma yapılmaz, "Tahmin yok" yazılır.
7. **Analiz.** "Çalışma verimi"nde seçili dönem için: hedefi olan iş sayısı, hedef içinde biten, aşan, ölçülemeyen (ölçülmemiş çağrısı olup hedefin altında görünen iş "içinde" sayılmaz, "ölçülemeyen" sayılır).
8. **Yönlendirmeye etkisi yok.** `nextStep`'e `tokensLeft` verilmez; tahmin, oylama, onay, çağrı tavanı, PAO-22A akışı değişmez. `lib/next-step.mjs` dosyasına dokunulmaz.
9. **Prova ayrı**; istek metni, dosya adı, çıktı hiçbir yeni kayda girmez.
10. **Metinler** TR ve EN tam; yeni görsel yok.
11. **Testler** gerçek model çağırmaz; her kural için en az bir test; hedefi olmayan ve eski işler hata vermez.

## Sonuç

- Uygulayan: Opus (PAO-23A). Bağımsız inceleme: Neon. Düzeltme: Opus (PAO-23B). Hepsi uygulama içinden; ChatGPT modeli kullanılmadı.
- İnceleme kural 8'i (yönlendirmeye etki yok), kural 1'i ve kural 9'u temiz buldu; 5 bulgu ve test boşlukları verdi. Kararlar:
  - Aşım notu işin tüm çağrılarını sayar (bellekteki 34 günlük pencereden bağımsız).
  - "Hedef içinde biten" yalnız review ya da done. İptal, duraklatılmış, engelli, limit, bekleyen, plan onayında ve süren işler tek kalem: "Tamamlanmadı". Aşan iş her durumda "aşan".
  - Ölçülmemiş çağrı varsa not "en az" ile yazılır; hiçbir çağrı ölçülmediyse iş satırı "Ölçülmedi" yazar.
  - İş oluşturulamayan tahminde de hedef satırı "Tahmin yok" gösterir.
  - Hedef iş açılırken sabitlenir; ayar değişikliği yalnız yeni işleri etkiler.
- Uygulayan, mevcut test beklentisine takılan iki yerde durdu. Etiket değişikliğini ("Sürüyor" → "Tamamlanmadı") ve iki test beklentisini yönetici yaptı. İngilizce "token/tokens" çoğullaması yapılmadı: uygulamanın başka satırları da tekil yazıyor, düşük öncelikli.
- Kabul edilen sapma: paralel dalın süren çağrısı not anında sayılmaz; sonucu gelince sayılır.
- Yönetici doğrulaması: `office:build` + `office:test` 572/572; ayrı tutulan next-step testleri geçti; paket derlendi.
- Doğrulanmayan: ekrandaki görünüm, gerçek modelle hedef aşımı, uzun bekleyip sürdürülen gerçek iş.
- Açık sahip kararı: hedef aşılınca yalnız uyarı mı, isteğe bağlı adımdan önce sorma mı.
