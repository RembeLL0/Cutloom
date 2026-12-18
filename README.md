# EditLab

Ekip içinde kullandığımız küçük video aracı. Her şey tarayıcıda çalışıyor, dosyalar bir sunucuya yüklenmiyor.

## Neler var

Tek ekranlı bir stüdyo: solda medya, ortada önizleme ve zaman çizelgesi, sağda Üret, Altyazı ve Dışa aktar panelleri.

**Medya:** Video, fotoğraf ve müzik sürükleyip bırakılır. Üretilen ve dışa aktarılan videolar da buraya düşer. Her şey tarayıcının kendi veritabanında durur, sayfa kapanınca kaybolmaz.

**Zaman çizelgesi:**
- Çift tıklayarak ya da sürükleyerek klip eklenir, sürükleyerek sıralanır.
- Kenarlarından çekilerek kısaltılır, `S` ile oynatma çizgisinden ikiye bölünür, `Delete` ile silinir.
- "Sessizlikleri sil" konuşmasız kısımları bulup klipleri parçalara ayırır.
- Altyazı ve müzik ayrı izlerde görünür. `Boşluk` oynatır/durdurur.

**Üret:** Fotoğraftan ya da yazıdan kısa video. Üretim bilgisayarda çalışan ComfyUI ve Wan 2.2 modelleriyle yapılıyor, kredi ya da sınır yok. Kaliteli (14B) insanlı sahneler için, fotoğraf gerekir, istenirse bitiş karesi de verilir. Hızlı (5B) ürün, yemek ve mekân için. Birden fazla iş sıraya konabilir. Biten video kütüphaneye kendiliğinden eklenir, uygulama kapalıyken bitenler de sonraki açılışta alınır.

**Altyazı:** Zaman çizelgesindeki konuşmayı Türkçe yazıya döker. Satırlar elle düzeltilir, SRT olarak indirilebilir.

**Dışa aktar:** Reels, YouTube, kare ya da hızlı taslak boyutunda MP4. Kenarlar bulanık arka planla ya da kırparak doldurulur. Müzik ve altyazı videoya eklenir.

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

Sıcaklık koruması için `comfyui/editlab_sicaklik` klasörü ComfyUI'nin `custom_nodes` klasörüne kopyalanmalı. Kart 90°C'yi geçince üretimi durdurur. Sınır `EDITLAB_TEMP_LIMIT` ortam değişkeniyle değiştirilebilir.

ComfyUI şu şekilde başlatılmalı (sayfanın bağlanabilmesi için):

```
python main.py --listen 127.0.0.1 --port 8188 --enable-cors-header *
```

En az 8 GB belleği olan bir NVIDIA ekran kartı gerekiyor. RTX 5060 Laptop'ta 480p süreleri: 5B ile 2 sn yaklaşık 1,5 dk. 14B ile 2 sn yaklaşık 3 dk, 5 sn yaklaşık 5 dk.

## Notlar

- Kısa kliplerde (1-3 dakika) en iyi sonucu veriyor. Uzun ve 4K videolarda tarayıcının belleği yetmeyebilir.
- Altyazı modeli ilk kullanımda bir kez iniyor (~250 MB), sonra tarayıcıda saklanıyor.
