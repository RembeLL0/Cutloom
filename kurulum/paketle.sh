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
cp kurulum/Cutloom-Kurulum.bat kurulum/kurulum.ps1 kurulum/cutloom.pyw kurulum/cutloom.ico kurulum/OKUBENI.txt $P/
powershell -NoProfile -Command "Compress-Archive -Path 'cikti/Cutloom-Kurulum' -DestinationPath 'cikti/Cutloom-Kurulum-$SURUM.zip' -Force"
ls -la cikti/*.zip
