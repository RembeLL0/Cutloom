# EditLab

Ekip içinde kullandığımız küçük video aracı. Her şey tarayıcıda çalışıyor, dosyalar bir sunucuya yüklenmiyor.

## Neler var

**Video Üret:** Fotoğraftan ya da yazıdan kısa video üretiyor. Üretim, bilgisayarda çalışan ComfyUI ve Wan 2.2 modelleriyle yapılıyor. İki seçenek var: Kaliteli (14B) insanlı ve hareketli sahneler için, fotoğraf gerekir, istenirse bitiş karesi de verilebilir. Hızlı (5B) ürün, yemek ve mekân için. Kredi yok, sınır yok. Kamera, ışık ve tarz seçimleri prompta İngilizce olarak ekleniyor. Biten video tek tıkla Edit'e ya da Altyazı'ya gönderiliyor.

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

Bilgisayarda ComfyUI açık olmalı ve şu modeller yüklü olmalı.

Ortak:
- `text_encoders/umt5_xxl_fp8_e4m3fn_scaled.safetensors` (Comfy-Org/Wan-2.2)

Hızlı (5B):
- `diffusion_models/wan2.2_ti2v_5B_fp16.safetensors`
- `vae/wan2.2_vae.safetensors`

Kaliteli (14B), [ComfyUI-GGUF](https://github.com/city96/ComfyUI-GGUF) eklentisiyle:
- `unet/Wan2.2-I2V-A14B-HighNoise-Q4_K_M.gguf` ve `unet/Wan2.2-I2V-A14B-LowNoise-Q4_K_M.gguf` (QuantStack/Wan2.2-I2V-A14B-GGUF)
- `loras/wan2.2_i2v_lightx2v_4steps_lora_v1_high_noise.safetensors` ve `..._low_noise.safetensors`
- `vae/wan_2.1_vae.safetensors`

Sıcaklık koruması için `comfyui/editlab_sicaklik` klasörü ComfyUI'nin `custom_nodes` klasörüne kopyalanmalı. Kart 85°C'yi geçince üretimi durdurur. Sınır `EDITLAB_TEMP_LIMIT` ortam değişkeniyle değiştirilebilir.

ComfyUI şu şekilde başlatılmalı (sayfanın bağlanabilmesi için):

```
python main.py --listen 127.0.0.1 --port 8188 --enable-cors-header *
```

En az 8 GB belleği olan bir NVIDIA ekran kartı gerekiyor. RTX 5060 Laptop'ta 480p süreleri: 5B ile 2 sn yaklaşık 1,5 dk. 14B ile 2 sn yaklaşık 3 dk, 5 sn yaklaşık 5 dk.

## Notlar

- Kısa kliplerde (1-3 dakika) en iyi sonucu veriyor. Uzun ve 4K videolarda tarayıcının belleği yetmeyebilir.
- Altyazı modeli ilk kullanımda bir kez iniyor (~250 MB), sonra tarayıcıda saklanıyor.
