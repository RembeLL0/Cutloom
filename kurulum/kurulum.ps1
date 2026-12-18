param(
  [string]$Hedef = "$env:USERPROFILE\Cutloom",
  [string]$Secim = "",          # 1 hepsi, 2 kaliteli, 3 hızlı (boşsa sorar)
  [string]$ModelKaynak = "",    # modeller zaten bu bilgisayarda varsa (ör. C:\AI\ComfyUI\models) indirmek yerine bağlar
  [switch]$KisayolYok
)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch {}
$Paket = $PSScriptRoot

function Baslik($t) { Write-Host ""; Write-Host "== $t" -ForegroundColor Yellow }
function Bilgi($t) { Write-Host "   $t" }
function Uyari($t) { Write-Host "   ! $t" -ForegroundColor Red }

function Indir($url, $dosya) {
  if (Test-Path $dosya) { Bilgi "Zaten var: $(Split-Path $dosya -Leaf)"; return }
  New-Item -ItemType Directory -Force (Split-Path $dosya) | Out-Null
  $part = "$dosya.part"
  Bilgi "İndiriliyor: $(Split-Path $dosya -Leaf)"
  for ($i = 1; $i -le 5; $i++) {
    & curl.exe -L --fail --retry 10 --retry-delay 5 --retry-all-errors -C - --progress-bar -o $part $url
    if ($LASTEXITCODE -eq 0) { Move-Item -Force $part $dosya; return }
    Uyari "Bağlantı koptu, kaldığı yerden devam ediliyor ($i/5)..."
    Start-Sleep 5
  }
  throw "İndirilemedi: $url  (İnterneti kontrol edip kurulumu yeniden çalıştır, kaldığı yerden devam eder.)"
}

$HF = 'https://huggingface.co'
$C = "$HF/Comfy-Org/Wan-2.2/resolve/main/split_files"
$Q = "$HF/QuantStack/Wan2.2-I2V-A14B-GGUF/resolve/main"
$ORTAK = @(
  @{ k = 'text_encoders'; d = 'umt5_xxl_fp8_e4m3fn_scaled.safetensors'; u = "$C/text_encoders/umt5_xxl_fp8_e4m3fn_scaled.safetensors"; gb = 6.3 }
)
$KALITELI = @(
  @{ k = 'unet'; d = 'Wan2.2-I2V-A14B-HighNoise-Q4_K_M.gguf'; u = "$Q/HighNoise/Wan2.2-I2V-A14B-HighNoise-Q4_K_M.gguf"; gb = 9.0 },
  @{ k = 'unet'; d = 'Wan2.2-I2V-A14B-LowNoise-Q4_K_M.gguf'; u = "$Q/LowNoise/Wan2.2-I2V-A14B-LowNoise-Q4_K_M.gguf"; gb = 9.0 },
  @{ k = 'loras'; d = 'wan2.2_i2v_lightx2v_4steps_lora_v1_high_noise.safetensors'; u = "$C/loras/wan2.2_i2v_lightx2v_4steps_lora_v1_high_noise.safetensors"; gb = 1.1 },
  @{ k = 'loras'; d = 'wan2.2_i2v_lightx2v_4steps_lora_v1_low_noise.safetensors'; u = "$C/loras/wan2.2_i2v_lightx2v_4steps_lora_v1_low_noise.safetensors"; gb = 1.1 },
  @{ k = 'vae'; d = 'wan_2.1_vae.safetensors'; u = "$C/vae/wan_2.1_vae.safetensors"; gb = 0.3 }
)
$HIZLI = @(
  @{ k = 'diffusion_models'; d = 'wan2.2_ti2v_5B_fp16.safetensors'; u = "$C/diffusion_models/wan2.2_ti2v_5B_fp16.safetensors"; gb = 9.3 },
  @{ k = 'vae'; d = 'wan2.2_vae.safetensors'; u = "$C/vae/wan2.2_vae.safetensors"; gb = 1.3 }
)

Clear-Host
Write-Host ""
Write-Host "   CUTLOOM KURULUMU" -ForegroundColor Yellow
Write-Host "   Video üretme ve kurgu, tamamen bu bilgisayarda, ücretsiz."
Write-Host ""

# ---------- donanım ----------
Baslik "Bilgisayar kontrol ediliyor"
$smi = Get-Command nvidia-smi -ErrorAction SilentlyContinue
if (-not $smi) {
  Uyari "NVIDIA ekran kartı bulunamadı (ya da sürücüsü kurulu değil)."
  Uyari "Video üretimi için NVIDIA ekran kartı gerekir. Kurgu kısmı yine de çalışır."
  $cuda = 0; $vram = 0
} else {
  $g = (& nvidia-smi --query-gpu=name,memory.total,driver_version,compute_cap --format=csv,noheader,nounits | Select-Object -First 1).Split(',')
  $vram = [math]::Round([double]$g[1] / 1024, 1)
  $surum = [double](($g[2].Trim() -split '\.')[0])
  $mimari = [double]$g[3].Trim()
  # CUDA 13 derlemesi 580 ve üstü sürücü ister; 50 serisi (mimari 12) eski derlemeyle çalışmaz
  $cuda = if ($surum -ge 580) { 13 } else { 12 }
  if ($cuda -lt 13 -and $mimari -ge 12) { Uyari "Ekran kartı sürücün eski ($($g[2].Trim())). NVIDIA App'ten sürücüyü güncelle, sonra kurulumu yeniden çalıştır."; Read-Host "   Çıkmak için Enter"; exit 1 }
  Bilgi "Ekran kartı: $($g[0].Trim()) ($vram GB)"
}
$ram = [math]::Round((Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory / 1GB)
Bilgi "Bellek (RAM): $ram GB"
New-Item -ItemType Directory -Force $Hedef | Out-Null
$surucu = (Get-Item $Hedef).PSDrive
$bos = [math]::Round($surucu.Free / 1GB)
Bilgi "Kurulum yeri: $Hedef ($($surucu.Name): sürücüsünde $bos GB boş)"
if ($smi -and $vram -lt 6) { Uyari "Ekran kartı belleği az ($vram GB). Kaliteli model çok yavaş olur ya da çalışmaz; Hızlı'yı seç." }
if ($ram -lt 24) { Uyari "RAM $ram GB. Kaliteli model için en az 32 GB önerilir; Hızlı'yı seçmen daha güvenli." }

# ---------- seçim ----------
$ind = { param($l) $t = 2.1; foreach ($x in $l) { $t += $x.gb }; [math]::Round($t) }
$s1 = & $ind ($ORTAK + $KALITELI + $HIZLI); $s2 = & $ind ($ORTAK + $KALITELI); $s3 = & $ind ($ORTAK + $HIZLI)
if (-not $Secim) {
  Baslik "Hangi modeller kurulsun?"
  Bilgi "1) Hepsi: Kaliteli + Hızlı     (~$s1 GB indirme)  önerilen"
  Bilgi "2) Sadece Kaliteli (fotoğraftan, insanlı sahneler)  (~$s2 GB)"
  Bilgi "3) Sadece Hızlı (yazıdan ya da fotoğraftan, ürün/mekân)  (~$s3 GB)"
  do { $Secim = Read-Host "   Seçimin (1/2/3)" } until ($Secim -in '1', '2', '3')
}
$liste = switch ($Secim) { '1' { $ORTAK + $KALITELI + $HIZLI } '2' { $ORTAK + $KALITELI } '3' { $ORTAK + $HIZLI } }
$gerek = (& $ind $liste) + 6
if ($bos -lt $gerek) { Uyari "Diskte yer yetmeyebilir: yaklaşık $gerek GB gerekiyor, $bos GB boş." ; if ((Read-Host "   Yine de devam edilsin mi? (e/h)") -ne 'e') { exit 1 } }

$P = Join-Path $Hedef 'ComfyUI_windows_portable'
$Py = Join-Path $P 'python_embeded\python.exe'
$CU = Join-Path $P 'ComfyUI'

# ---------- ComfyUI ----------
Baslik "Video motoru (ComfyUI) kuruluyor"
if (Test-Path $Py) { Bilgi "Zaten kurulu." } else {
  $asset = if ($cuda -ge 13) { 'ComfyUI_windows_portable_nvidia.7z' } else { 'ComfyUI_windows_portable_nvidia_cu126.7z' }
  $tmp = Join-Path $Hedef '_indirilen'
  Indir 'https://www.7-zip.org/a/7zr.exe' (Join-Path $tmp '7zr.exe')
  Indir "https://github.com/Comfy-Org/ComfyUI/releases/latest/download/$asset" (Join-Path $tmp $asset)
  Bilgi "Açılıyor (birkaç dakika sürebilir)..."
  & (Join-Path $tmp '7zr.exe') x (Join-Path $tmp $asset) "-o$Hedef" -y | Out-Null
  if ($LASTEXITCODE -ne 0 -or -not (Test-Path $Py)) { throw "ComfyUI açılamadı." }
  Remove-Item -Recurse -Force $tmp
}

Baslik "Eklentiler kuruluyor"
$gguf = Join-Path $CU 'custom_nodes\ComfyUI-GGUF'
if (-not (Test-Path (Join-Path $gguf 'nodes.py'))) {
  $zip = Join-Path $env:TEMP 'comfyui-gguf.zip'
  Indir 'https://github.com/city96/ComfyUI-GGUF/archive/refs/heads/main.zip' $zip
  $ac = Join-Path $env:TEMP 'comfyui-gguf'
  if (Test-Path $ac) { Remove-Item -Recurse -Force $ac }
  Expand-Archive $zip $ac -Force
  if (Test-Path $gguf) { Remove-Item -Recurse -Force $gguf }
  Move-Item (Get-ChildItem $ac -Directory | Select-Object -First 1).FullName $gguf
  Remove-Item -Force $zip; Remove-Item -Recurse -Force $ac
}
& $Py -s -m pip install --disable-pip-version-check --no-warn-script-location -q -r (Join-Path $gguf 'requirements.txt')
if ($LASTEXITCODE -ne 0) { throw "GGUF eklentisinin paketleri kurulamadı." }
Copy-Item -Recurse -Force (Join-Path $Paket 'eklenti\editlab_sicaklik') (Join-Path $CU 'custom_nodes')
Bilgi "GGUF ve sıcaklık koruması (90°C) kuruldu."

# ---------- modeller ----------
Baslik "Modeller indiriliyor (en uzun kısım, internet hızına göre 1-3 saat)"
Bilgi "Bağlantı koparsa kurulumu yeniden çalıştır, kaldığı yerden devam eder."
foreach ($f in $liste) {
  $hedefDosya = Join-Path $CU "models\$($f.k)\$($f.d)"
  $yerel = if ($ModelKaynak) { Join-Path $ModelKaynak "$($f.k)\$($f.d)" } else { '' }
  if ($yerel -and (Test-Path $yerel) -and -not (Test-Path $hedefDosya)) {
    New-Item -ItemType Directory -Force (Split-Path $hedefDosya) | Out-Null
    try { New-Item -ItemType HardLink -Path $hedefDosya -Target $yerel | Out-Null } catch { Copy-Item $yerel $hedefDosya }
    Bilgi "Bu bilgisayardan alındı: $($f.d)"
  } else { Indir $f.u $hedefDosya }
}

# ---------- uygulama ----------
Baslik "Cutloom kuruluyor"
$app = Join-Path $Hedef 'app'
if (Test-Path $app) { Remove-Item -Recurse -Force $app }
Copy-Item -Recurse (Join-Path $Paket 'app') $app
$mf = Join-Path $Paket 'motorlar.json'
if (Test-Path $mf) {
  foreach ($m in (Get-Content -Raw -Encoding UTF8 $mf | ConvertFrom-Json)) {
    $d = Join-Path $app "assets\$($m.ad)"
    Indir $m.url $d
    if ((Get-FileHash $d -Algorithm SHA256).Hash -ne $m.sha256.ToUpper()) { Remove-Item -Force $d; throw "İndirilen dosya bozuk: $($m.ad). Kurulumu yeniden çalıştır." }
  }
  Bilgi "Kurgu ve altyazı motorları indirildi."
}
Copy-Item -Force (Join-Path $Paket 'cutloom.pyw'), (Join-Path $Paket 'cutloom.ico') $Hedef
$pyw = Join-Path $P 'python_embeded\pythonw.exe'
$bas = Join-Path $Hedef 'Cutloom.bat'
Set-Content -Encoding ASCII $bas "@start `"`" `"$pyw`" `"$(Join-Path $Hedef 'cutloom.pyw')`""
if (-not $KisayolYok) {
  $ws = New-Object -ComObject WScript.Shell
  foreach ($dir in [Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs')) {
    $l = $ws.CreateShortcut((Join-Path $dir 'Cutloom.lnk'))
    $l.TargetPath = $pyw
    $l.Arguments = "`"$(Join-Path $Hedef 'cutloom.pyw')`""
    $l.WorkingDirectory = $Hedef
    $l.IconLocation = "$(Join-Path $Hedef 'cutloom.ico'),0"
    $l.Description = 'Cutloom: video üretme ve kurgu'
    $l.Save()
  }
  Bilgi "Masaüstüne ve Başlat menüsüne Cutloom kısayolu kondu."
}

Baslik "Kurulum bitti"
Write-Host "   Masaüstündeki Cutloom simgesine çift tıkla." -ForegroundColor Green
Write-Host "   İlk açılışta video motorunun hazır olması 1-2 dakika sürebilir (sağ üstte 'Hazır' yazınca hazır)."
Write-Host "   Altyazı özelliği ilk kullanımda bir kere internetten küçük bir model indirir."
