# PAO-77A: Yalnız okuyan adımlarda Ultracode

Tarih: 29 Aralık 2026. Dayanak: sahibin isteği. Opus 5.6 Ultracode seçiliyken beş tartışma işinin tüm çağrıları XHigh ile yapılmıştı. Neden CLI değil, PAO-70A'nın 4. kuralıydı: Ultracode yalnız tam erişimde açılıyordu. Bu kayıt o kuralı ve PAO-72A'daki “Ultracode tartışmada açılmaz” cümlesini değiştirir.

Yedek düzey aynı gün PAO-78A ile XHigh'dan Medium'a çekildi; aşağıdaki XHigh sözcükleri Medium okunur.

## Kurallar

1. Projeyi okuyabilen her Claude çağrısı Ultracode ile yapılabilir. Tartışma görüşleri ve ortak plan buna dahildir. Oylama ile sıradan iş denetimi kısa adımlardır ve XHigh ile kalır; bu, ekip işindeki oylama için de geçerlidir. Aşama tavanları (PAO-25A, PAO-70A kural 3) önce uygulanır: “Aşamaya göre düşünme” kapalı değilse bu adımlar tavan düzeyiyle, alt ajansız çalışır. Kurallar tavan düzeyi düşürmediğinde geçerlidir.
2. Okuma çağrısında yalnız Read, Grep, Glob ve Workflow sunulur; yalnız Workflow önceden onaylanır. Alt ajanlar da yalnız okur.
3. Çağrıya eklenen kanca, CLI'nin git worktree açmasını reddeder; yoksa alt ajan projede `.claude/worktrees` klasörü açabiliyor. Bu kanca başka ayarlardaki kancaların yerine geçmez. Kullanıcı ya da proje ayarı kancaları kapatmışsa, kendi WorktreeCreate kancası varsa ya da ayar dosyası okunamıyorsa çağrı XHigh ile yapılır. Kapatılmış kancalar açılmaz.
4. Okuma çağrısının süresi en çok 20 dakikadır. CLI alt ajanlarını en çok 15 dakika bekler. Aynı anda en çok 4 alt ajan çalışır.
5. Alt ajanlı çağrıda “projeye bakmadı” işareti son turun sayısına göre konmaz.
6. Şu durumlarda XHigh çalışır ve nedeni yazılır: adım projeyi okuyamıyor, adım kısa, kanca ayarları 3. kuralı güvenceye almıyor, kurulu sürümde düzey yok, ya da tam erişimli istek dosya değiştirmiyor.

## Ölçüm

Claude Code 2.1.358 ile, geçici klasörlerde ve küçük modelle denendi. Alt ajanların aracı Glob, Grep, Read ve StructuredOutput idi; ajan türü değişince de aynı kaldı. Hiçbir dosya yazılmadı. Proje dışındaki dosyayı okuma alt ajanda da reddedildi. Workflow önceden onaylanmazsa CLI onu reddediyor.

## Sınırlar

Eklentilerin ve kurum yönetiminin kanca ayarları denetlenmez. Ultracode tartışmayı uzatır ve Claude limitini daha hızlı tüketir. Alt ajan açıp açmamaya Claude karar verir.
