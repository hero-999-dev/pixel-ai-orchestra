# Pixel AI Orchestra · Karar PAO-56A: Boştakiler yer değiştirir

Tarih: 24 Aralık 2026. İstek: ürün sahibi, "CLI'lar dinlenme yerinde aynı noktada bekliyorlar".

## Sorun

Yeşil köşedeki koltuklar 30 piksel arayla duruyor; dokuz kişi oturunca adlar ve yüzler birbirini örtüyordu. Boştaki herkes ayrıca hep aynı koltukta kalıyordu.

## Kurallar

1. Boştaki kişi 70-130 saniyede bir yer değiştirir. Sıradaki yer hep öncekinden farklıdır.
2. Masası olanın üç yeri vardır: kendi koltuğu, kendi toplantı sandalyesi, kendi ayakta durağı. Yan bölmedekinin iki yeri vardır: koltuğu ve durağı.
3. Her yer tek bir kişinindir. İki kişi aynı noktaya gidemez.
4. Yeşil köşede boştaki biri, oturan ya da uyuyan birinin hemen altına veya üstüne oturmaz.
5. Uyuyan, çalışan ve yönetici yerinden kalkmaz. Bir teslim ya da toplantı her zaman önceliklidir.
6. Yalnız çizimdir: olay, kuyruk, kayıt ya da kota kullanmaz. Hareket kapalıysa kimse yürümez.

## Yer

Pixel Pomo `Engine/office`: `actors.dart` (`stands`, `roam`), `scene.js` (`placesFor`, `wander`), `test.cjs`. İmzalar `office_assets.py` ve `studio.mjs` içinde yenilendi. Motorun önceki hâli: `.pixel-office-work/backups/engine-oncesi-PAO-56A`.

## Durum

Motor testleri ve uygulama testleri geçti. Çizim üç ayrı anda görüntüyle denetlendi. İkinci bir model incelemedi.

## Geri alındı · 25 Aralık 2026

Ürün sahibi dağılmayı beğenmedi: "eski lokasyonlarda durmaları daha iyiydi". Boştakiler yine hep kendi dinlenme koltuğunda durur; motor ve imzalar önceki hâline döndü. Gezinmeli sürüm `.pixel-office-work/backups/engine-PAO-56A-gezinmeli` içinde. Yürüyüş yeniden önerilmesin.
