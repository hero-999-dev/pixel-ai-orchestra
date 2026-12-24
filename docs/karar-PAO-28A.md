# Pixel AI Orchestra · Seçilmeyenler dinlenir PAO-28A

21 Aralık 2026 · Sahip isteği: "Onları sen kenara al, seçilmeyenler dinlenmeye geçsin." Yöneticinin (Fable) sözleşmesi.

## Kurallar

1. Proje ekibinde seçili olmayan çalışanlar ofis sahnesinde görünür ve yalnız dinlenme köşesinde (`leisure`) durur. Ekipten çıkarılan kişi sahneden kaybolmaz, köşeye geçer; geri eklenen kişi ekipteki kurala döner.
2. Bu yalnız çizimdir. Ekip, yönlendirme, tahmin, oy, denetim, CLI seçimi, "Proje ekibi" sayısı ve "Molada" sayacı değişmez; seçilmeyen kişiye hiçbir yerde görev verilmez.
3. Seçilmeyen kişi hesabı molada, bağlı değil ya da ölçümsüz olsa da `leisure` çizilir; uyanma saati ya da mola etiketi almaz. Canlı bir çağrısı sürüyorsa (kadro iş sırasında değiştiyse) ya da oynayan olayda adı geçiyorsa ekiptekiler gibi masada gösterilir.
4. Sıra: yönetici, ihtiyaç duyulan kişiler, ekibin kalanı, en sonda seçilmeyenler. 21 sınırı aşılırsa önce seçilmeyenler düşer.
5. Kayıtlı işin kadrosu (`recorded`) doğru kalır: o işte çalışanlar işin kendi kaydından gelir, güncel ekip ya da model bilgisi onları ezmez; kimse iki kez çizilmez. Tekrar izlemede kaydı olmayan kişi yalnız köşede durur.
6. Sahnedeki ayrıntı metninde durum açıkça yazar: "Ekipte değil · dinleniyor" / "Not on the team · resting". Tıklanınca bugünkü kişi ayrıntısı açılır.
7. Sol listede "Proje ekibi" aynı kalır. Altına, seçilmeyen varsa, tek satırlık "Dinlenenler · n" düğmesi gelir; bugünkü "Ekibi düzenle" penceresini açar. Tüm çalışanlar seçiliyse görünmez.
8. Kadro değişince sahne sıfırlanmaz; kişi yürüyerek yer değiştirir (aynı proje ve iş için). Boştaki sahne bugünkü gibi durağanlaşır; sürekli çizim eklenmez.
9. Motor (Pixel Pomo Engine) değişmez; mevcut `leisure` durumu kullanılır.
10. Testler: ekipten çıkan kişi köşede; molada/bağlı olmayan seçilmeyen kişi; çağrısı süren seçilmeyen kişi; 21 sınırı; kayıtlı iş ve tekrar; yinelenen kimlik yok; ekip/mola sayaçları değişmez; sol liste satırı TR/EN ve boş hali.
11. Ekipte olmayan ücretli API koltukları (CLI'ı olmayan) köşede çizilmez ve "Dinlenenler" sayısına girmez.

## İnceleme sonrası (Neon, 5 bulgu)

- Kural 3: oynayan olayda adı geçen, ekipte olmayan kişi hesabı ne durumda olursa olsun masadadır; mola etiketi almaz.
- Kural 11: ekip penceresinin gizlediği hesaplar da köşede çizilmez ve sayılmaz. O an çağrıda ya da oynayan olayda olan kişi bu süzgeçten geçer.
- Sürdürülen işte ekipten çıkarılmış katılımcı köşededir ve "Molada" sayısına girmez.
- Köşedekiler ekiptekilerin masa etiketini değiştirmez.

## Yönetici değişikliği

Sahip isteği (21 Aralık 2026): orkestrada işin başında Fable değil Opus 5.6 olsun. Kurulu uygulamada Opus koltuğunun modeli `claude-opus-5-6` olarak ayarlanır; katalogdaki varsayılan 5.5 kalır. Opus 5.6 için yayımlanmış ölçüm kayıtlı değildir; 5.5'in puanı kopyalanmaz. Opus kendi değişikliğini tek başına onaylamaz; inceleme başka bir modeldedir.

## Sonuç

- Neon iki tur inceledi. İkinci turda kalan iki kenar durum (ekipten çıkarılan eski yönetici; tekrarda gizli koltuk) düzeltildi; bu son düzeltme ikinci bir modele inceletilmedi.
- Ekrandaki görünüm görülmedi.
