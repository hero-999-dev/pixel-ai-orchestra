# Pixel AI Orchestra · Denetim süre sınırı ve ölçüm PAO-31A

22 Aralık 2026 · Sebep: ölçümde bir denetçi (Grok, akıllı mod, risksiz iş) 15 dakika çalıştı, sonuç vermeden genel süre sınırına takıldı.

## Kural

1. Risksiz akıllı işte (`smart` var, `smart.risk !== true`) `quality` çağrısının CLI süre sınırı 6 dakikadır. Aynı ölçümdeki başarılı denetimler 114, 146 ve 222 saniye sürdü.
2. Riskli iş, akıllı olmayan iş, elle istenen denetim ve diğer aşamalar 15 dakikada kalır.
3. Sınır aşılınca bugünkü yol değişmez: hata kodu `timeout`, devir açıksa başka uygun denetçi, değilse "Kontrol yapılamadı". Sonuç hiçbir zaman geçti sayılmaz.
4. Ücretli API yolu değişmez.
5. Durdurulan çağrı 5 saniye içinde kapanmazsa süreç zorla sonlandırılır ve çıktı boruları kapatılır. Başlatıcısı ölmüş bir alt süreç arkada kalabilir, ama çağrıyı askıda tutamaz.

## İnceleme

Neon (Gemini) 1–4. maddeleri uyumlu buldu. 5. madde onun bulgusundan geldi.

## Durum

22 Aralık 2026'da kuruldu; `ai-orchestra` projesinde akıllı mod açıldı. Testler 711/711. Süreç numarası koruması (`alive`) ikinci bir modelce incelenmedi.
