# Pixel AI Orchestra · Çalışan erişim düzeyi PAO-21C

21 Aralık 2026 · Sahip isteği: "CLI'ların hepsi tam erişimli olsun, çağrılan çalışanın erişim derecesi uygulamadan ayarlansın." Amaç: geliştirmenin uygulamanın içinden yapılabilmesi.

Yönetim: Fable sözleşme ve bağımsız değerlendirme, Opus uygulama. ChatGPT modeli kullanılmaz. Diğer abonelikler (Claude, Cursor, Google, Mistral) birlikte çalışır.

## Düzeyler

Alan adı `reach` (`access` adı model kataloğu durumunda kullanılıyor).

| Düzey | Çalışma klasörü | Yetki | Not |
|---|---|---|---|
| `answer` | geçici boş klasör | araç yok | Bugünkü davranış, varsayılan. Argümanlar bayt bayt aynı kalır |
| `read` | proje klasörü | yalnızca okuma | Paralel kollarda serbest |
| `full` | proje klasörü | dosya yazma ve komut | Proje başına aynı anda tek yazar |

## Kurallar

1. Varsayılan `answer`. Sahip her çalışanı ayrı ayrı veya tek düğmeyle hepsini değiştirir. Seçim görünür ve geri alınabilir.
2. `full` devir belgesindeki "dosyalar onaya kadar öneridir" ve "komut onaysız çalışmaz" kurallarının **sahip tarafından açıkça seçilen** istisnasıdır. Çalışanın kartında ve iş kaydında görünür.
3. Bir CLI istenen düzeyi desteklemiyorsa veya bayrak yalnızca tahminse, bir alt düzey kullanılır ve iş kaydına "istenen / kullanılan" yazılır. Sessiz yükseltme olmaz.
4. `full` tur başlamadan önce proje dosyalarının özeti alınır, tur bitince değişen, eklenen ve silinen dosyalar iş kaydına "uygulandı" olarak işlenir. Önceki içerik uygulama verisinde saklanır, geri al çalışır. Kalite denetimi bu değişiklikleri görür.
5. Aynı projede ikinci bir `full` tur yazar kilidini alamazsa `read` olarak çalışır.
6. Gizli dosya kuralları (`privateName`, `redact`) okuma düzeylerinde de bağlamı ve kaydı korur. Kullanıcı metni süreç argümanına girmez. Küresel CLI ayarı değiştirilmez.
7. Proje klasörü dışına yazma izni verilmez; CLI bunu sınırlayabiliyorsa sınırlanır.

## Kabul

- `reach` verilmediğinde veya `answer` iken mevcut 420 test değişmeden geçer.
- Her havuz ve düzey için argümanlar saf bir fonksiyonla üretilir ve testle sabitlenir. Bayraklar yalnızca kurulu CLI'ın `--help` çıktısıyla doğrulanmış olanlardır.
- Ayar doğrulaması, toplu ayar, yazar kilidi, değişiklik kaydı ve geri alma testlidir. Testler gerçek model çağırmaz.
- TR ve EN metinler tamdır.

## Sonuç (21 Aralık 2026)

- Uygulama: Opus. İnceleme ve bağımsız çalıştırma: Fable. ChatGPT modeli kullanılmadı.
- Ofis test takımı: 431/431. next-step ayrı testleri: 7/7.
- Gerçek CLI denemesi (boş deneme klasörü, kod sözcüğünü oku / out.txt yaz):

| Havuz | Model | Okuma | Tam erişim |
|---|---|---|---|
| claude | claude-haiku-5-5 | geçti | geçti |
| google | gemini-4-neon-high | geçti | geçti |
| cursor | composer-2.5 | geçti | geçti (ilk denemede bir kez sağlayıcı hatası) |
| mistral | glm-5-3 | geçti | geçti |
| mistral | mistral-large-4-0-3 | model kimliği hesapta yok | model kimliği hesapta yok |
| grok | (varsayılan) | CLI 1.0.5 eski, 1.0.13 istiyor | aynı |
| codex | — | denenmedi (geliştirmede kullanılmıyor) | denenmedi |

- Okuma düzeyinde hiçbir deneme dosya yazmadı.
- Sohbet (tek çalışanla konuşma) de erişim düzeyini kullanır.
- Açık noktalar: claude ve Windows'ta cursor tam erişimde klasör dışına yazmayı CLI düzeyinde sınırlayamıyor; nokta ile başlayan, yok sayılan, özel, ikili ve 256 KB üstü dosyalardaki değişiklik kayda girmez (uyarı olarak listelenir); Mistral 4 koltuğunun model kimliği "Yalnız yanıt" düzeyinde de reddediliyor (bu işten önce de böyleydi).
- Varsayılan "Yalnız yanıt" olarak kaldı; tam erişim Ayarlar'dan tek seçimle bütün çalışanlara verilir.
