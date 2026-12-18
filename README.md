# EditLab

Ekip içinde kullandığımız küçük video aracı. Her şey tarayıcıda çalışıyor, dosyalar bir sunucuya yüklenmiyor.

## Neler var

**Video Üret:** Fotoğraftan ya da yazıdan kısa video üretiyor. Üretim, bilgisayarda çalışan ComfyUI ve Wan 2.2 (5B) modeliyle yapılıyor. Kredi yok, sınır yok. Kamera, ışık ve tarz seçimleri prompta İngilizce olarak ekleniyor. Biten video tek tıkla Edit'e ya da Altyazı'ya gönderiliyor.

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

## Video üretimi için

Bilgisayarda ComfyUI açık olmalı ve şu modeller yüklü olmalı (Comfy-Org/Wan-2.2):

- `diffusion_models/wan2.2_ti2v_5B_fp16.safetensors`
- `text_encoders/umt5_xxl_fp8_e4m3fn_scaled.safetensors`
- `vae/wan2.2_vae.safetensors`

ComfyUI şu şekilde başlatılmalı (sayfanın bağlanabilmesi için):

```
python main.py --listen 127.0.0.1 --port 8188 --enable-cors-header *
```

En az 8 GB belleği olan bir NVIDIA ekran kartı gerekiyor. 480p ve 2 saniyelik bir klip RTX 5060 Laptop'ta yaklaşık 1,5-2 dakika sürüyor.

## Notlar

- Kısa kliplerde (1-3 dakika) en iyi sonucu veriyor. Uzun ve 4K videolarda tarayıcının belleği yetmeyebilir.
- Altyazı modeli ilk kullanımda bir kez iniyor (~250 MB), sonra tarayıcıda saklanıyor.
