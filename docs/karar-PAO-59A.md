# PAO-59A · Yarım işin devri ve bir işin bütünüyle geri alınması

25 Aralık 2026 · Karşılaştırmada iki eksik kalmıştı: sınırda otomatik devir ve güvenilir geri alma.

## Kurallar

1. Tam erişimli bir adım hangi hatayla biterse bitsin, dokunduğu dosyalar `interrupted` olur. Adları `j.halts[adım]` içinde durur; adımı devralan model ve denetçi bunları `unfinishedFiles` olarak görür. Önceden yalnızca token sınırında böyleydi.
2. Uygulama, model dosya yazarken kapanırsa iş `unrecorded` olur ve uyarı yazılır. Önceki içerik bellekte olduğu için bu adım geri alınamaz.
3. Akıllı işte sağlayıcının reddettiği çağrı (kota, oturum, ödeme, kurulum, model) iş hakkından düşmez; sıradaki model sormadan devralır. Token harcanmışsa, tek modele bağlı çağrıda, denetimde ve 96 çağrıda geri verilmez.
4. "Değişiklikleri geri al" bir işin bütün yazdıklarını tek adımda geri alır. Aynı dosyanın birden çok kaydı birleşir: ilk yazımdan önceki içerik geri gelir.
5. İlk hâli saklanamamış dosyaya ve arada veya sonradan başkasının değiştirdiği dosyaya dokunulmaz, adı ve nedeni gösterilir. Yalnızca sahibin gördüğü liste geri alınır.
6. İnceleme, bitmiş, engellenmiş ve iptal edilmiş canlı işlerde çalışır. Çalışan, bekleyen ve duraklatılan işte çalışmaz.

## Sınırlar

- İkili dosya, 256 KB üstü ve gizli bilgi içeren dosya kaydedilmez, geri alınamaz. Pencere bunu söyler.
- Sahibin tek modele bağladığı iş devredilmez; bu onun seçimidir.

## Denetim

Sonnet, PAO-57A/58A'nın son düzeltmelerinde iki kusur buldu; ikisi de düzeltildi: kapanışsız anahtar metninde donma ve uzun istisna listesinin salt okunur sayılması.

PAO-59A'nın ilk hâlinde üç kusur buldu, üçü de düzeltildi: ilk hâli saklanamamış dosyanın ara sürüme dönmesi, yalnız girdi tokenı harcayan reddin geri verilmesi, geri alınacak dosya yokken yanlış ileti.
