# Pixel AI Orchestra · Google token sayımı ve yanlış silme riski PAO-50A

23 Aralık 2026 · Sahibin "devam" isteği üzerine, geçmiş kullanım kayıtlarının incelenmesinden çıktı.

## 1. Google toplamları eksikti

Google CLI'ı önbellekten okunan tokenı ne girişe ne toplama katıyor. Ölçüm, tek çağrıda dört adım (Opus 5.5): giriş 15.384, çıkış 733, önbellek 99.340, bildirilen toplam 16.117. Gemini kayıtlarında da önbellek girişten büyük. Uygulama bu toplamı olduğu gibi alıyordu.

- Google için giriş ve toplam artık önbelleği içerir; diğer havuzlar değişmez.
- Eski canlı Google kayıtları, profil başına bir kez, tek işlemde düzeltilir. Eski toplamlardan öğrenilen Google kota oranları silinir ve yeniden öğrenilir. Geçmiş kota paylaştırmaları değişmez.
- Veritabanının kopyasında: 76 Google çağrısı 9.151.508 değil 70.139.424 token. Diğer havuzların toplamı aynı kaldı; ikinci açılış hiçbir şeyi değiştirmedi.
- Daha önceki ölçüm belgelerindeki Google tokenları da eksiktir; o belgeler değiştirilmedi.

## 2. Map ve Set üzerindeki delete veri riski değildir

`this.map.delete(k)` içeren küçük bir önbellek işi "veri silme" sayılıp GLM yerine Opus'a gidiyordu. Metnin kendisi adı `new Map/Set/WeakMap/WeakSet` ile kuruyorsa o adın `.delete(` çağrısı risk sayılmaz. Büyük küçük harf ayrılır. Başka her silme risk kalır.

## Denetim

Sonnet 5.5 bağımsız inceledi. Tür açıklamalı kodda gerçek `db.delete` çağrısının kaçtığını buldu; düzeltildi ve testi eklendi. Açık kalan: çok eski sürümden kalma, henüz tabloya taşınmamış çağrılar düzeltilmez (bu profilde yok).
