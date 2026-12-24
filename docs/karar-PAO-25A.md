# Pixel AI Orchestra · Aşamaya göre düşünme düzeyi PAO-25A

21 Aralık 2026 · Amaç (sahip): orkestranın tüketimini tek modelin ~3 katından ~2 katına yaklaştırmak; başarı düşmeden.

## Ölçüm (test profili, bildirilen çağrılar, küçük örnek)

| Aşama · düzey | Çağrı | Ortalama çıktı tokeni | Ortalama süre |
|---|---:|---:|---:|
| final · high | 1 | 85.248 | 703 sn |
| final · medium | 5 | 6.566 | 65 sn |
| quality · high | 4 | 26.647 | 219 sn |
| quality · medium | 1 | 6.732 | 72 sn |
| branch · high | 9 | 9.645 | 80 sn |
| branch · medium | 3 | 8.385 | 80 sn |
| vote | 2 | 1.619 | 24 sn |

Kaydedilen dosya metni ortalama ~3.100–3.600 karakter (yaklaşık 1.000 token). Çıktının büyük kısmı dosya metni değil, düşünme. Örnek küçük ve sağlayıcılar karışık; yön göstergesidir, kanıt değildir.

## Kurallar

1. Her çağrının düşünme düzeyi = çalışanın kendi düzeyi ile aşamanın tavanından düşük olanı. Düzey hiçbir zaman çalışanın kendi düzeyinin üstüne çıkmaz.
2. Proje kuralı `stageEffort`: `off` | `balanced` (varsayılan) | `lean`.
   - `off`: her aşama çalışanın kendi düzeyiyle çalışır; komut satırı bu işten önceki ile aynıdır.
   - `balanced`: plan ve vote tavanı low; review, reply ve final tavanı medium; branch, chat, repair ve quality çalışanın düzeyinde kalır.
   - `lean`: balanced + quality tavanı medium.
3. Bağımsız denetim `balanced` kipinde zayıflamaz: quality çağrısının düzeyi değişmez.
4. Tavan yalnız o modelin gerçekten kabul ettiği bir düzeye iner. Kabul edilen düzey yoksa en yakın alt geçerli düzey, o da yoksa çalışanın kendi düzeyi kullanılır. Tahminle düzey gönderilmez.
5. Düzeyi model kimliğine gömülü çalışanlar (Google, Cursor, Grok havuzları): daha düşük düzey ancak gerçek CLI ile doğrulanmış bir yolla (CLI bayrağı ya da var olduğu doğrulanmış model kimliği) uygulanır. Doğrulanamayan çalışan olduğu gibi kalır ve kayıtta bu yazar.
6. Kullanılan düzey çağrı kaydına (`effort`) yazılır; analiz ve performans ölçümü gerçekte kullanılan düzeyi görür.
7. İş kaydında aşama başına tek satır not: hangi aşama hangi düzeyle çalıştı (yalnız düzey düşürüldüyse).
8. Yönlendirme, kota, oylama, yeniden deneme, tahmin (çağrı sayısı), `lib/next-step.mjs`, PAO-22A ve PAO-24B davranışı değişmez. İstem metni değişmez.
9. Proje ayarlarında tek seçim (TR + EN): "Aşamaya göre düşünme" · Kapalı / Dengeli / Tutumlu.
10. Testler gerçek model çağırmaz; mevcut testlerin beklenen değerleri değişmez.

## Sonuç

21 Aralık 2026. Opus yazdı (PAO-25A, 25B), Neon bağımsız inceledi, Opus düzeltti (PAO-25C). İşlerin hepsi uygulama içinden verildi.

- Testler: 605/605. `next-step.mjs` ayrı tutulan testleri geçti. Paket derlendi.
- Kural 5, gerçek CLI ile (yönetici ölçtü): Google'ın altı temel kimliğinde `-low` ve `-medium` yanıt verdi, bilinmeyen kimlik reddedildi. Tek bir akıl yürütme sorusunda Neon'un düşünme tokenı high 4.678, medium 3.394, low 792; üçü de aynı doğru yanıtı verdi. Cursor ve Grok doğrulanmadı, oldukları gibi kalır ve iş kaydına not düşer. `-fast` kimlikleri de kalır.
- İnceleme: 2 yüksek, 2 orta, 3 düşük bulgu. Yüksekler: düzey düşünce performans profili ve tahmin referansı koltukla eşleşmiyordu. Karar: profil, tahmin ve analiz anahtarı her zaman koltuğun kendi modeli ve düzeyi; kullanılan düzey yalnız çağrı kaydındaki `effort` alanında, koltuğunki `seatEffort` alanında.
- Bilinmeyen Vibe model kimliğinde düzey artık tahmin edilmez (kural 4).
- Not aşama başına tek satır; aynı aşamanın çalışanları o satırda birleşir.
- Karar verildi: `stageEffort` alanı olmayan eski duraklatılmış işler `balanced` ile sürer.

Görülmeyen: gerçek modelle tam bir işte token ve doğruluk etkisi; ayarın ekrandaki hali; tahminin baştan sona çalışması (testi kaynak okur). Düşünme tokenı ölçümü tek soru, tek modeldir.
