# Pixel AI Orchestra · Tek ters bölü yüzünden iş yeniden yazılmaz PAO-34A

22 Aralık 2026 · Gerçek denemede GLM'in yanıtı, açıklama metnindeki tek bir `\s` yüzünden "geçerli JSON" sayılmadı. Dosyası sağlamdı. İş Mistral'e devredildi; yeniden yazım 135.570 token tuttu.

## Kurallar

1. Yanıt önce olduğu gibi okunur. Geçerli yanıtın okunuşu değişmez.
2. Okunamazsa JSON'da geçersiz olan kaçışlardaki (`\s`, `\d`, `\w` gibi) ters bölü, ters bölünün kendisi sayılır ve bir kez daha denenir.
3. Aynı hata `files` alanının içindeyse yanıt eskisi gibi reddedilir: orada `\b` ya da `\t` da yanlış yazılmış olabilir ve bu, dosyayı sessizce bozar.
4. Başka hiçbir JSON hatası onarılmaz. Ek model çağrısı yapılmaz.

## Sınır

Açıklama metnindeki yanlış bir `\b` ya da `\t` geçerli JSON'dur; onarılmaz. Yalnız görünen metni etkiler.

## İnceleme sonrası daraltma · 22 Aralık 2026

Neon ve Carbon ilk iki sürümde açık buldu. Geçerli kural artık şudur; yukarıdaki maddelerle çelişirse bu bölüm geçerlidir:

- Onarım gereken yanıtta yalnız satır sonu, tırnak ve çift ters bölü kaçışları kabul edilir. Başka her geçerli JSON kaçışı ve ikinci bir "files" alanı yanıtı reddettirir.
- Bilinen sınır: dosya içeriğinde yanlış yazılmış bir satır sonu, tırnak ya da çift ters bölü kaçışı ayırt edilemez. Aynı belirsizlik onarım gerekmeyen geçerli yanıtlarda da vardır; bunu yerel testler ve denetim yakalar.
- Çitsiz yapıştırılmış kod ancak ayraçları kapanıyorsa ve blok dışındaki her satır kod başlangıcıysa kod sayılır. Çitten sonra gelen her şey söz sayılır. Kuşkuda iş hafif sayılmaz.

## Hafif iş denemesi · 22 Aralık 2026

Otomatik devir açık deneme projesinde, iki test yazma işi, birer deneme:

| İş | Ekip token | Tek Opus token |
|---|---:|---:|
| clamp | 37.539 | 45.994 |
| wrap | 168.328 | 48.284 |

Ekip işlerinde Opus hiç çağrılmadı. Dört test dosyası da gerçek kodda geçti ve altışar bozuk sürümün hepsini yakaladı. wrap işinde GLM'in yanıtı tek ters bölü yüzünden reddedildi, iş Mistral'e geçti (135.570 token).

`ai-orchestra` projesinde otomatik devir 22 Aralık 2026 kurulumuyla açıldı. Ondan önce kapalıydı ve hafif işi orada yönetici yazıyordu.

Yeni sürümde wrap yinelendi: 76.906 token, ama teslim edilen dosya söz dizimi hatası yüzünden çalışmadı. Nedenleri ve düzeltmesi: karar-PAO-35A.md.
