# Pixel AI Orchestra · Küçük işi kim yazsın PAO-48A

23 Aralık 2026 · Sahip onayı: "küçük risksiz işleri GLM yazsın, Sonnet denetlesin; önce aynı 6 işle karşılaştır" → "baslat".

## Yöntem (sonuçlardan önce sabitlendi)

- İşler, gizli testler ve bozuk kopyalar PAO-42A ile aynı (gorevler.json sha256 935e9ec1…).
- Düzen A: bugünkü kurulu sürüm (PAO-47A), yönetici Opus 5.6, ekip ve seçim uygulamanın kendi kuralları.
- Düzen B: aynı sürüm; yazar GLM, denetçi Sonnet.
- İki düzen de Olcum-Ekip projesinde, sırayla. Aradaki dosyalar proje klasöründen çıkarılır ki B, A'nın çözümünü görmesin.
- Token = giriş (önbellek dahil) + çıkış; önbellek dışı ve abonelik başına ayrıca yazılır. Başarısız ve yarıda kalan çağrılar da sayılır.

## Karar ölçütü (sonuçlardan önce sabitlendi)

B ancak şunların hepsi tutarsa önerilir: gizli testlerde ve bozuk kopyalarda A'dan geri değil; bütün işler tamamlandı; Claude aboneliğindeki toplam token en az yarı yarıya az; toplam token A'nın en çok 1,5 katı.

## A sonucu (B çalışmadan yazıldı)

Gizli testler 209/209, bozuk kopyalar 27/27, altı iş de tamamlandı. Bütün işleri Opus yazdı; 1, 2 ve 6'yı GLM, 3'ü Google Opus denetledi. 4 ve 5 uygulamanın kuralıyla tek model sayıldı, denetlenmedi.

B için: Olcum-Ekip projesinin yöneticisi GLM, ekibi yalnız GLM ve Sonnet yapılır. 4 ve 5. işin isteğinin başına "Bağımsız kontrol ile: " eklenir, yoksa uygulama bu işlerde denetçi çağırmaz. Ölçümden sonra eski ekip geri konur.

## B sonucu

| Ölçü | A | B | Sınır | Sonuç |
|---|---:|---:|---:|---|
| Gizli testler | 209/209 | 209/209 | A'dan geri değil | tuttu |
| Bozuk kopyalar | 27/27 | 27/27 | A'dan geri değil | tuttu |
| Tamamlanan iş | 6 | 6 | 6 | tuttu |
| Claude tokeni | 249.216 | 167.088 | 124.608 | tutmadı |
| Toplam token | 328.872 | 1.293.060 | 493.308 | tutmadı |
| Çağrı süresi (sn) | 433 | 1.083 | yok | |

Önbellek dışı Claude tokeni A'da 51.192, B'de 99.916.

6. işte GLM 431.636 tokenda çağrı sınırına takıldı, işi Sonnet teslim etti (97.679 token). GLM'in yazdığı dosyalar diskte kaldı ve Sonnet onları değiştirmeden kabul etti; ardından denetçi olarak yine GLM çağrıldı ve geçerli bir yanıt vermedi. Yani GLM kendi yazdığını denetlemiş oldu.
5. işte GLM iki çağrıda 406.513 token harcadı.

Karar: ölçüt baştan yazıldığı gibi uygulandı, B kalıcı yapılmadı.
