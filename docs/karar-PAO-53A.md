# Pixel AI Orchestra · Küçük iş kuralının ölçümü PAO-53A

24 Aralık 2026 · `karar-PAO-49A.md` kuralı ("küçük işi GLM yazsın, Sonnet denetlesin") şimdiye kadar tek bir gerçek işte görüldü.

## Yöntem (sonuçlardan önce sabitlendi)

- Olcum-Ekip projesinde beş küçük iş: duration, groupBy, compareVersions, wrapText, mergeRanges. Her biri tek yeni dosya ve 1.200 karakterin altında istek.
- Kurulu sürüm ve uygulamanın kendi seçimi; koltuk elle verilmez.
- 67 gizli test yanıtlar görülmeden yazıldı (`.pixel-office-work/reach-smoke-20261221/chk53.mjs`) ve modellere gösterilmez.
- Ölçüt: beş işi de GLM yazıp Sonnet denetler, bütün işler tamamlanır, gizli testlerin hepsi geçer. Token ve süre bilgi olarak yazılır. Süreler başka testler çalışırken ölçüldü, kesin değildir.

## Sonuç

| İş | Yazan | Denetleyen | Denetim | Gizli test | Yazarın token'ı (düzeltme dahil) | Denetim token'ı |
|---|---|---|---|---|---|---|
| duration | GLM | Sonnet | geçti | 17/17 | 12.666 | 7.160 |
| groupBy | GLM | Sonnet | geçti | 10/10 | 9.932 | 6.045 |
| compareVersions | GLM | Sonnet | düzeltme istedi | 14/14 | 79.152 | 8.531 |
| mergeRanges | GLM | Sonnet | düzeltme istedi | 13/13 | 20.070 | 7.149 |
| wrapText | **Opus** | GLM | geçti | 13/13 | 23.240 | 14.009 |

- Teslim edilen beş dosya 67/67 testi geçti. GLM token'larının çoğu önbellekten okundu.
- **Ölçüt tutmadı:** beş işin dördünü GLM yazdı. `wrapText` isteğindeki "parçalara bölünür" sözü, işi birden çok dosyaya bölme isteği sanıldı (`small-writer.mjs`, WIDE). Kuralın "şüphede küçük değildir" ilkesine uygun, güvenli yönde bir yanlış alarm; kural değiştirilmedi.
- İki düzeltmeden önceki sürümler gizli testlerle ölçülmedi, yani Sonnet denetiminin testlere katkısı bilinmiyor.
- Opus'la yan yana bir karşılaştırma yapılmadı; "GLM daha ucuz ya da daha iyi" sonucu buradan çıkmaz.
