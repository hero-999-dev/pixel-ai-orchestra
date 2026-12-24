# Pixel AI Orchestra · "Projeye yazma, yanıtta ver" PAO-43A

23 Aralık 2026 · Sahip onayı: "yalnız öneri istenen işlerde GLM'in yazma ve komut araçlarını kapat, 5. ve 6. işi yeniden ölç" → "dene bakalim".

## Neden

PAO-42A 6. işte GLM tek yazma çağrısında 24 adım ve 27 araç çağrısı yaptı. Her adım konuşmanın tamamını yeniden gönderdi: 993.205 giriş tokenı (964.096'sı önbellekten). İstem "araç yok" derken çalışan tam erişimliydi ve öneri onaylanmadan proje klasörüne dosya yazdı.

İlk sürüm bunu istek metninden tahmin ediyordu. Bağımsız denetim yaklaşık 80 sıradan cümlenin ("Uygula.", "Testleri koş.") yanlış okunduğunu gösterdi. Tahmin kaldırıldı; yerine açık seçim geldi.

## Kurallar

1. Seçim iş verilirken yapılır: sohbet kutusundaki "Projeye yazma, yanıtta ver" düğmesi (kapalıyken "Çalışanların erişim ayarı geçerli" yazar) ya da gelen kutusundaki `answerOnly: true` alanı (yalnız true/false). İstek metni bu kararı hiç etkilemez. Seçim gönderilmemiş taslakla birlikte saklanır ve yalnız o iş içindir; o teslimin düzeltmesi seçimi korur, sonraki iş korumaz. Yalnız canlı işte geçerlidir.
2. Seçim açıksa bu işte kimse projeye yazmaz: mistral havuzu `answer`, diğer havuzlar en çok `read` düzeyinde çalışır. Bütün aşamalar için geçerlidir.
3. Sahibin erişim ayarı değiştirilmez. İş kaydında "istenen Tam erişim · kullanılan Yalnız yanıt (yanıtta teslim istendi)" görünür. TR ve EN metin tamdır.
4. Düzey hiçbir zaman yükseltilmez. Yazar ve denetçi seçimi bu seçimden etkilenmez.
5. Seçim kapalıysa her iş, doğrudan sohbet dahil, bugünkü gibi sürer. Açıksa doğrudan sohbette de geçerlidir.
6. Seçim işe kaydedilir; yeniden başlatmada aynı kalır.
7. Yerel test yapılmadıysa adı "none" kalır. Söz dizimi ve örnek kontrolü önerinin üstünde çalışır. Projede var olup kaynak olarak eklenmemiş dosyanın önerisi eskisi gibi uygulanamaz ve bu kontrollere girmez; düğmenin açıklaması dosyayı eklemeyi söyler. Teslim ya da düzeltme önceki bir sürüme dönerse denetlenen o sürümdür; yinelenen kol taslakları 40 öneri sınırını doldurmaz.

## Kabul

- Her kural en az bir testle sabitlenir; testler gerçek model çağırmaz. Mevcut 801 test değişmeden geçer.
- Ölçüm: PAO-42A'nın 5. ve 6. işi aynı sabit istek ve gizli testlerle yinelenir.

## Ölçüm · 23 Aralık 2026

Paket kuruldu, testler 813/813. PAO-42A'nın 5. ve 6. işi, istek metni değişmeden, seçim açık olarak yeniden çalıştı. Projelere dosya yazılmadı.

### Yalnız GLM çağrısı (araçsız, ikişer koşu)

| İş | Eski yazar çağrısı | Yeni a | Yeni b | Gizli test a | Gizli test b |
|---|---:|---:|---:|---:|---:|
| 5 | 122.729 | 15.626 | 11.461 | 59/59 | 56/59 |
| 6 | 1.033.442 | 27.989 | 38.340 | 110/110 | 101/110 |

Yeni koşular doğrudan sohbetti; yerel kontrol ve denetim yoktu. Araçsız GLM kendi hatasını çalıştırıp göremiyor: dört koşunun ikisi hatalı.

### Ekip, ai-orchestra projesi (birer koşu)

| İş | Eski ekip | Yeni ekip | Gizli test | Yazar / denetçi |
|---|---:|---:|---:|---|
| 5 | 160.552 | 61.599 | 59/59 | GLM / Opus (Cursor) |
| 6 | 1.071.361 | 66.704 | 110/110 | Opus (Cursor) / GPT Astra (Cursor) |

6. işin yazarı bu kez GLM değildi; fark yalnız bu değişikliğe bağlanamaz. Denetçi olarak GPT Astra seçildi; bu, sahibin "ChatGPT modeli yok" kuralına aykırıdır.

### Yazar Opus iken, ölçüm projesi (lider kapalı, ikişer koşu)

| İş | Token | Gizli test |
|---|---|---|
| 5 | 10.349 / 10.056 (tek Opus) | 59/59, 59/59 |
| 6 | 75.133 / 59.846 (Opus + GLM denetimi) | 110/110, 110/110 |

6. işte Opus'un ilk taslağı tek başına 13.746 / 13.598 token tuttu; gizli test 110/110 ve 110/110. Seçim tek Opus'u da ucuzlatıyor (5. iş: önce 50.404). Bu yüzden yeni ekip sayısı eski tek Opus sayısıyla karşılaştırılmamalı.
