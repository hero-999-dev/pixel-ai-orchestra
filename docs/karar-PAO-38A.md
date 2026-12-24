# Pixel AI Orchestra · Başarılı iş başına token PAO-38A

22 Aralık 2026. Neden: çağrı başına token, ekibin işe yarayıp yaramadığını göstermiyor. Asıl soru, kabul edilen bir işin toplamda kaç token tuttuğu. Boşa giden işler de bu sayıya girmeli.

## Kurallar

1. Ölçüm yalnız gösterimdir. Yönlendirme, bütçe, onay ve denetim onu okumaz.
2. Bir iş zinciri, ilk görev ile ondan açılan düzeltme görevleridir (`revisionOf`). Silinmiş üst görevde zincir durur.
3. Seçimdeki herhangi bir çağrısı bulunan canlı ekip zinciri bir kez ve bütün çağrılarıyla sayılır. Tek modele doğrudan verilen görevler ve provalar sayılmaz: onlarda onay adımı yok.
4. Zincirin durumu: açık bir görev varsa "karar bekliyor"; yoksa en az bir görev onaylandıysa "onaylandı"; yoksa "sonuçsuz". Onaylanmadan kapanan, iptal edilen ve engellenip duran görev sonuçsuzdur.
5. Başarılı iş başına token = (onaylanan + sonuçsuz zincirlerin tokenları) / onaylanan zincir sayısı. Karar bekleyenler hesaba girmez, sayısı yazılır.
6. Yalnız sağlayıcının bildirdiği sayaç toplanır. Ölçümsüz ya da süren çağrı varsa "en az" yazılır.
7. Onaylanan zincir üçten azsa oran gösterilmez, yalnız sayılar görünür. Tek modele göre kat hiçbir yerde yazılmaz.
8. Cursor kotası okunamadığında Limitler › Cursor sayfası bu ofisin son 7 gündeki Cursor çağrılarını ve bildirilen tokenlarını gösterir. Bu bir kota ya da para bilgisi değildir ve öyle yazılır.
9. Aylık yerel tavan bilgisayarın yerel takvimini izler; metin de bunu söyler.
