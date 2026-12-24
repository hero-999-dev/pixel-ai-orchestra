# Pixel AI Orchestra · Gerçek ölçüm PAO-29A

22 Aralık 2026 (yerel saat) · Tek Opus 5.6 ile akıllı modun kurduğu ekip, iki görevde birer kez karşılaştırıldı. Ekipte ChatGPT yoktu, ücretli API kapalıydı. İki kola aynı istek metni gitti, testler hiçbir modele gösterilmedi.

| Ölçüm | A · Tek | A · Ekip | B · Tek | B · Ekip |
|---|---:|---:|---:|---:|
| Asıl test | 58/61 | 56/61 | 81/81 | 81/81 |
| Kural testi (A) | 288/288 | 277/288 | - | - |
| Ortak kural (A) | 3/3 | 3/3 | - | - |
| Token (önbellek dahil) | 33.907 | 234.560 | 24.726 | 202.208 |
| Denetim çağrısının payı | - | 124.774 | - | 108.335 |
| Etkin süre (sn) | 122 | 633 | 32 | 417 |

- Ekip / tek: A 6,9 kat, B 8,2 kat, toplam 7,4 kat. Eski deneyde en az 7,17 kattı; hedefe yaklaşılmadı.
- Denetim çağrısı olmasa oran A'da 3,2, B'de 3,8 olurdu.
- Akıllı mod iki işte de `multi_component` gerekçesiyle `squad` seçti: plan, iki kol, final, denetim.
- A'daki 11 kural kaybının görülen örnekleri `pair` niyetinden: istek metni bunun geçerli olup olmadığını açık söylemiyordu, plan geçerli saydı.

## Sınırlar

Görev başına tek deneme, iki küçük görev. Tek kol düz sohbet, ekip kolu ofis işi olarak çalıştı. Ekip sonucu, denetim bittikten sonra "inceleme" durumundaki dosyalardır; düzeltme turu çalıştırılmadı. A görevi eski deneyle aynı, B yeni. Eski deneyle modeller ve ekip aynı değil.

Ham kayıt: çalışma klasöründe `olcum-20261221`.

## İkinci ölçüm · PAO-30A ve 30B kurulduktan sonra

22 Aralık 2026 · Aynı iki istek ve aynı testler. İki iş de artık `pair`: final, denetim, gerekirse düzeltme.

| Deneme | Token | Süre (sn) | Asıl test | Kural | Ortak |
|---|---:|---:|---:|---:|---:|
| A tek, eski | 33.907 | 122 | 58/61 | 288/288 | 3/3 |
| A tek, yeni | 32.901 | 105 | 50/61 | 288/288 | 2/3 |
| A ekip 1 | 112.270 | 393 | 53/61 | 288/288 | 2/3 |
| A ekip 2 | 128.243 | 531 | 58/61 | 288/288 | 3/3 |
| B tek, eski | 24.726 | 32 | 81/81 | - | - |
| B tek, yeni | 25.171 | 31 | 81/81 | - | - |
| B ekip 1 | bilinmiyor (final 26.839) | 942 | 81/81 | - | - |
| B ekip 2 | 57.587 | 156 | 81/81 | - | - |

- Ekip / tek (ortalama): A 3,6 kat (önce 6,9), B 2,3 kat (önce 8,2). B ekip 1 maliyete katılmadı: Grok denetimi 15 dakikada kesildi, token'ı okunamadı.
- Denetim öncesi taslaklar: A ekip 1 53/61 idi, düzeltme değiştirmedi. A ekip 2'nin taslağı yüklenmiyordu (0/61); Carbon söz dizimi hatasını buldu, düzeltme 58/61 yaptı.
- Bu hatayı ücretsiz bir söz dizimi kontrolü de yakalardı.
- Az deneme var; tek modele göre kalite kazancı gösterilmedi. Görevler kod işi olduğu için hafif iş yönlendirmesi (30B) sınanmadı.
