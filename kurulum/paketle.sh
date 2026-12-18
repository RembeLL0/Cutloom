#!/bin/sh
# Arkadaşa gönderilecek kurulum zip'ini üretir: cikti/Cutloom-Kurulum-<sürüm>.zip
set -e
cd "$(dirname "$0")/.."
SURUM=${1:-$(date +%Y.%m.%d)}
npx vite build >/dev/null
P=cikti/Cutloom-Kurulum
rm -rf cikti && mkdir -p $P/eklenti
cp -r dist $P/app
cp -r comfyui/editlab_sicaklik $P/eklenti/
# büyük motor dosyaları zip'e girmez, kurulum npm'den indirip doğrular
python - "$P" <<'PY'
import sys, os, json, hashlib, glob
P = sys.argv[1]
ver = lambda m: json.load(open(f'node_modules/{m}/package.json'))['version']
kaynak = {
  'ffmpeg-core-': f"https://cdn.jsdelivr.net/npm/@ffmpeg/core@{ver('@ffmpeg/core')}/dist/esm/ffmpeg-core.wasm",
  'ort-wasm-simd-threaded.asyncify-': f"https://cdn.jsdelivr.net/npm/onnxruntime-web@{ver('onnxruntime-web')}/dist/ort-wasm-simd-threaded.asyncify.wasm",
}
liste = []
for f in glob.glob(f'{P}/app/assets/*.wasm'):
    ad = os.path.basename(f)
    on = next((k for k in kaynak if ad.startswith(k)), None)
    if not on: continue
    liste.append({'ad': ad, 'url': kaynak[on], 'sha256': hashlib.sha256(open(f, 'rb').read()).hexdigest()})
    os.remove(f)
json.dump(liste, open(f'{P}/motorlar.json', 'w'), indent=1)
print('ayrılan:', [x['ad'] for x in liste])
PY
cp kurulum/Cutloom-Kurulum.bat kurulum/kurulum.ps1 kurulum/cutloom.pyw kurulum/cutloom.ico kurulum/OKUBENI.txt $P/
powershell -NoProfile -Command "Compress-Archive -Path 'cikti/Cutloom-Kurulum' -DestinationPath 'cikti/Cutloom-Kurulum-$SURUM.zip' -Force"
ls -la cikti/*.zip
