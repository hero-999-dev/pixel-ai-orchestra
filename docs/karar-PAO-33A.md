# Pixel AI Orchestra · Koşullu hafif iş PAO-33A

22 Aralık 2026 · PAO-30B kural 1'in dilini genişletir. Neden: canlı denemede "birim testleri yaz" isteği, yanında iki koşul cümlesi ve yapıştırılmış kod olduğu için hafif sayılmadı; testi yine en güçlü model yazdı.

1. **Tek emir kalır.** Metinde tam bir hafif emir cümlesi bulunur; o cümle PAO-30B'nin dar kuralına aynen uyar. İkinci emir, aynı türden olsa bile şüphedir.
2. **Koşul cümlesi.** Diğer her cümle, bütün olarak `CONDITIONS` ya da `FORBIDS_TR` kalıplarından birine uyar (yasak, araç, dosya adı, uzunluk, dil, kapsanacak sınır durum). Sözcük listesi yetmez: "Modül typescript olsun" tek tek zararsız sözcüklerle yeniden yazım ister.
3. **Dosya adı.** Test, spec ve `.md` dışındaki bir dosya yalnız yasaklanabilir ya da yeri söylenebilir ("export edilmiş", "is exported from"). Maddeli listede Türkçe "-me/-ma" iş adı da olabilir; şüphedir.
4. **Kod malzemedir.** Çoğu satırı koda benzeyen çitli blok ya da sona yapıştırılmış, her satırı kod olan bölüm emir aranırken atlanır. Risk, BIG, inceleme ve ekip isteği kontrolleri kodu da içeren tam metne uygulanır.
5. **Sınır.** Kod dışı metin 1500, toplam 10.000 karakter.
6. PAO-30B'nin diğer kuralları (risk, plan, revizyon, puanlar, yükseltme) değişmez. Şüphede `null`.
7. **Emir cümlesi daraldı.** Üçüncü kişi ("özetlesin"), emirden sonra gelen ek söz, "ama/but/until", parantez ve tire şüphedir. Çeviri ve biçimde uygulama, ekran, sayfa ya da buton geçmesi de şüphedir.

## İnceleme

İlk sürüm sözcük listesi kullanıyordu. Üç saldırı ajanı ve Neon gerçek işleri hafif saydırabildi; örnekler `tests/tiers.case.mjs` içinde kalıcı testtir. Bedeli: tanınmayan koşul hafif işi güçlü modelde bırakır.

**İkinci inceleme** (Neon) 25 yeni örnek verdi; hepsi kapatıldı ve teste eklendi. Eklenen korumalar: çeviride kaynak dosya adı şüphedir; "-meli/should/when/-ken" özellik anlatır; araç koşulu yalnız test işinde geçer; madde listesi içeren çit kod sayılmaz; belge ekleme de ürün ekranına yapılıyorsa şüphedir.

**Bilinen sınır.** Kural dil kalıplarına dayanır; her cümleyi doğru okuyacağı kanıtlanamaz. Kaçan bir iş destek modeline gider; yerel test, denetim ve yönetici düzeltmesi yine çalışır.

**Üçüncü inceleme** (Neon) beş kaçak ve beş gereksiz ret buldu. Kaçakların hepsi, retlerin dördü düzeltildi; İngilizce emir artık fiiliyle başlamak zorunda. Açık kalan ret: iki noktadan sonra yapıştırılan metinde iş fiili ("oluşturdu") geçerse istek hafif sayılmaz. Bu son düzeltmeleri ikinci bir model incelemedi. Testler 718/718.
