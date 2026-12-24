# Pixel AI Orchestra · PAO-57A: GLM ve Opus yan yana

Tarih: 24 Aralık 2026. `karar-PAO-53A.md` GLM'in küçük işi doğru yazdığını gösterdi, daha ucuz olduğunu göstermedi.

## Yöntem (sonuçlardan önce sabitlendi)

- PAO-53A'nın beş isteği aynen: duration, groupBy, compareVersions, wrapText, mergeRanges. Aynı 67 gizli test.
- Yazan elle seçilir (GLM 5.3, sonra Opus). Denetim yok; ölçülen ilk sürümdür. İkisi de aynı boş klasörde, tam erişimle, ayrı ayrı çalışır.
- Bakılanlar: gizli test, süre, token. Kota yüzdesi yalnız bilgi olarak yazılır, çünkü aynı Claude hesabını başka işler de kullanıyor.
- Karar ölçütü: GLM en az Opus kadar test geçerse küçük iş kuralı kalır. Geçemezse kural yeniden ele alınır.

## Sonuç (24 Aralık 2026)

Beş küçük iş, aynı istek metniyle bir kez GLM 5.3'e, bir kez Opus 5.6'ya yazdırıldı.

| | GLM 5.3 | Opus 5.6 |
|---|---|---|
| Gizli test | 67/67 | 67/67 |
| Toplam süre | 264 sn | 101 sn |
| Çıktı tokeni | 15.633 | 9.200 |
| Toplam token | 295.582 | 225.443 |

Baştan konan ölçüte göre kural kalır: GLM en az Opus kadar test geçti. GLM daha yavaş
ve daha çok token harcıyor, ama bu harcama Claude kotasından çıkmıyor. Claude kotasının
yüzde olarak ne kadar korunduğu ölçülmedi. Beş küçük iş, büyük işler için kanıt değildir.

## Bu turdaki denetim bulguları

Sonnet'in bulgularından koddan doğrulananlar düzeltildi: "hariç olmak üzere" ve virgüllü
istisnalar, `do not change` istisnaları, kapanışı kesilmiş anahtar gövdesi, portlu
adreslerde parola, ofiste komşunun hareketiyle kısalan konaklama. Bilerek bırakılanlar:
küçük harfli kabuk değişkeni, noktasız sunucu adında `&`/`#`, PGP blokları.
