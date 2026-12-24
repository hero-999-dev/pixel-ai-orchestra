# Pixel AI Orchestra · Adresteki parola ve "parçalara bölünür" PAO-54A

24 Aralık 2026 · `karar-PAO-52A.md` ve `karar-PAO-53A.md` içindeki iki açık madde.

## Kurallar

1. `şema://ad:değer@sunucu` biçimindeki adreste değer gizlenir; şema, ad ve sunucu kalır. Değerin içinde `@` ya da `#` olabilir.
2. Değer yalnız başvuruysa (`$PASS`, `${DB_PASS}`, `%PASS%`, `{{pass}}`) ya da yer tutucuysa (`password`, `parola`, `***`) gizlenmez. Bilinen sınır: gerçek parolası bu listedeki bir söz (`password`, `pass`, `pwd`, `pw`, `p`, `secret`, `parola`, `sifre`), yalnız harften oluşan `{söz}` ya da büyük harfli `$SÖZ` olan adres gizlenmez.
3. `localhost:3000?to=a@b` gibi port ve sorgu parola sayılmaz.
4. Böyle bir adres taşıyan dosyanın geri alma kaydı PAO-44A gereği tutulmaz ve adı uyarıda listelenir.
5. Küçük iş kuralında, kodun kendi verisini parçalara böldüğünü anlatan söz ("parçalara bölünür", "split into chunks") işi genişletmez. Emir ("böl", "bölünsün") ya da aynı cümlede dosya, modül, kod gibi bir söz varsa iş eskisi gibi küçük sayılmaz.

## Kontrol

- `tests/key-shapes.case.mjs` ve `tests/small-writer.case.mjs` sonundaki PAO-54A testleri.
- PAO-53A'nın `wrapText` isteği artık küçük iş sayılıyor.

## Denetim

Sonnet, PAO-52A'nın son düzeltmelerini ve bu değişikliği salt okunur inceledi; beş kusur yazdı. Beşi de çalıştırılarak doğrulandı ve düzeltildi:

- Çitte kapanmayan tırnaktan sonra çok sayıda ters eğik çizgi gelirse `lightWork` üstel yavaşlıyordu (24 çift 0,9 saniye, her iki çiftte dört kat).
- "Add a feature" gibi araya tek harfli "a" giren emir çitte görülmüyordu.
- "Dosya wrap.mjs parçalara bölünür" cümlesi dosya adındaki noktadan bölünüyor ve iş küçük sayılıyordu. "bölünmeli" de artık emir sayılır.
- `2024#Summer` gibi rakamla başlayan parola gizlenmiyordu. Port ayrımı artık yalnız `http`, `https`, `ws`, `wss` adreslerinde ve ad yeri `localhost` ya da noktalı bir sunucu adıysa yapılır.
- Kapanmayan çok sayıda `BEGIN PRIVATE KEY` satırı karesel yavaşlıyordu (8.000 satır 529 ms, şimdi 5 ms).

Yanlış alarm: bu depo ve Nebula'daki 1.636 dosyada tek yeni eşleşme, bu belgedeki örnek satır. 

İkinci bakışta üç kusur daha yazdı: dosya adıyla kurulan "wrap.mjs parçalara bölünür" cümlesinin küçük sayılması, `$uper1Secret` ve `{Tr0ub4dor}` gibi parolaların başvuru sanılması, `https://bob:2024;Summer@…` parolasının port sanılması. Üçü de düzeltildi ve teste girdi. Bu son üç düzeltmeyi başka bir model incelemedi.

Tam test: 941/941.
