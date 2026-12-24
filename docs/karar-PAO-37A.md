# Pixel AI Orchestra · Denetçinin örneğini önce yerelde dene PAO-37A

22 Aralık 2026 · Sahip kararı: denetçinin bulgusu, düzeltme turundan önce ücretsiz denensin.

## Kurallar

1. Yalnız akıllı, canlı işte, denetim "düzelt" dediğinde ve düzeltme çağrısından hemen önce çalışır. İzin, projedeki "Yerel testleri sormadan çalıştır" ayarıdır. Projenin test komutu olması gerekmez.
2. Komut çalışmaz. Bir örnek yalnız iki biçimde okunur: dışa açık bir işlevin sabit değerlerle tek çağrısı ya da `import('./dosya.mjs')`. Beklenen ve öngörülen sonuç sabit bir değer ya da hata adıdır. Denetçinin metni programa hiç yapıştırılmaz; yalnız çözümlenen değerler yeniden yazılır. Yorum içeren ya da yalnız anahtar sırası farklı olan örnek denenmez. `import` örneğinde beklenen yalnız "loads" olabilir. İkinci çağrı, değişen girdi ya da eksik export gibi tek dönüş değerinde görünmeyen sorunlar denenmez. Başka her şey "denenemedi" kalır.
3. Yalnız tek başına duran modül denenir (.js yalnız en yakın package.json `type: module` diyorsa): import, async, Promise, saat, rastgelelik, yerel ayar ya da ortam nesnesi kullanan dosya denenmez.
4. Kısa ömürlü ayrı süreç: dosya okuma, alt süreç ve worker kapalı, ortamda anahtar yok, 128 MB bellek ayarı, örnek adımı başına 1 sn, toplam 10 sn. Kod boş bir vm bağlamında çalışır; ağ nesnesi verilmez.
5. Sonuç örneğe yazılır: beklenen geldi, gelmedi (gerçek sonuçla) ya da çalıştırılmadı. Düzeltmeyi yapan model bunu görür.
6. Düzeltme çağrısı ancak şunların hepsi doğruysa atlanır: denetçi her sorun için örnek verdiğini bildirdi (`allShown`), hiçbir örnek elenmedi, hepsinde beklenen sonuç geldi, iş riskli değil, inceleme istenmedi, test başarısız ya da eski değil, dosyalar çözümleniyor, sürüm kesin. Test ve uygulanmış dosyalar atlamadan hemen önce diskten yeniden okunur.
7. Atlama onay değildir. Karar "düzelt" kalır, not düşülür, seçim sahibindir.
8. Deneme bir kez yapılır ve kaydedilir. Durdurma her zamanki gibi işler.

## Sınırlar

- Node izin modeli ağı kapatmaz; ağı kapatan, bağlama ağ nesnesi verilmemesidir. vm tek başına güvenlik sınırı sayılmaz, izin modeli ikinci halkadır.
- Denetçinin beklentisi yanlış olabilir; "gelmedi" yalnız beklentiyle farkı gösterir.
- Metinden kod üretme alt süreçte tümüyle kapalıdır; bu üçüncü halkadır.
- Adı parçalardan kurulan bir ortam nesnesi (`Math['ran' + 'dom']`) süzgeçten geçebilir; sonucu yanıltabilir, makineye erişim vermez.
- Yerelde görülmeyen bulgu, performans kayıtlarında hâlâ "düzelt" sayılır.
