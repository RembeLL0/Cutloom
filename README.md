# EditLab

Ekip içinde kullandığımız küçük video aracı. Her şey tarayıcıda çalışıyor, dosyalar bir sunucuya yüklenmiyor.

## Neler var

**Prompt Asistanı:** Ne istediğini Türkçe yazıyorsun, tarz, kamera ve ışık seçiyorsun. ChatGPT'ye yapıştırılacak hazır metni panoya kopyalıyor, oradan İngilizce prompt çıkıyor.

**Edit:**
- Videoları ve fotoğrafları sırayla birleştirir.
- Baştan ve sondan kesme yapılabilir.
- Sessiz kısımları otomatik atar.
- 9:16, 16:9, 1:1 ve 4:5 oranlarına çevirir (kırparak ya da bulanık arka planla).
- Yakınlaştırma, çözünürlük ve fps ayarı var.
- Arkaya müzik eklenebilir.

**Altyazı:** Konuşmayı Türkçe yazıya döker. Yanlış kelimeler elle düzeltilebilir. Sonuç videoya yakılır ya da SRT olarak indirilir.

## Çalıştırma

```
npm install
npm run dev
```

Sonra tarayıcıda `http://localhost:5180` adresini aç.

## Notlar

- Kısa kliplerde (1-3 dakika) en iyi sonucu veriyor. Uzun ve 4K videolarda tarayıcının belleği yetmeyebilir.
- Altyazı modeli ilk kullanımda bir kez iniyor (~250 MB), sonra tarayıcıda saklanıyor.
