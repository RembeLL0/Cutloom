"""Cutloom başlatıcı.
Masaüstü kısayolu bunu çalıştırır:
  1. Cutloom sayfasını bu bilgisayarda yayınlar (127.0.0.1:5180, internet gerekmez)
  2. Video üretimi için ComfyUI'yi arka planda başlatır (zaten açıksa dokunmaz)
  3. Cutloom'u kendi penceresinde açar
Pencere kapanınca bu başlatıcının açtığı ComfyUI da kapanır, ekran kartı ve bellek boşalır.
"""
import functools, http.server, os, socket, socketserver, subprocess, sys, threading, time

KOK = os.path.dirname(os.path.abspath(__file__))
APP = os.path.join(KOK, "app")
PROFIL = os.path.join(KOK, "profil")
LOG = os.path.join(KOK, "comfyui.log")
PORT, COMFY_PORT = 5180, 8188
NO_WINDOW = 0x08000000
TARAYICILAR = [
    r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
    r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
]


def acik(port):
    with socket.socket() as s:
        s.settimeout(0.5)
        return s.connect_ex(("127.0.0.1", port)) == 0


class Sessiz(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map,
                      ".js": "text/javascript", ".mjs": "text/javascript", ".wasm": "application/wasm"}

    def log_message(self, *a):
        pass

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()


class Sunucu(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True


def sayfa_yayinla():
    srv = Sunucu(("127.0.0.1", PORT), functools.partial(Sessiz, directory=APP))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


def comfy_bul():
    """Kurulum paketiyle gelen taşınabilir ComfyUI ya da elle kurulmuş olan."""
    tasinabilir = os.path.join(KOK, "ComfyUI_windows_portable")
    adaylar = [
        (os.path.join(tasinabilir, "python_embeded", "python.exe"), os.path.join(tasinabilir, "ComfyUI", "main.py"), tasinabilir),
        (r"C:\AI\ComfyUI\venv\Scripts\python.exe", r"C:\AI\ComfyUI\main.py", r"C:\AI\ComfyUI"),
    ]
    return next(((py, main, cwd) for py, main, cwd in adaylar if os.path.exists(py) and os.path.exists(main)), None)


def comfy_baslat():
    bulunan = comfy_bul()
    if not bulunan:
        return None
    py, main, cwd = bulunan
    log = open(LOG, "w", encoding="utf-8")
    return subprocess.Popen(
        [py, "-s", main, "--windows-standalone-build", "--disable-auto-launch",
         "--listen", "127.0.0.1", "--port", str(COMFY_PORT), "--enable-cors-header", "*"],
        cwd=cwd, stdout=log, stderr=subprocess.STDOUT, creationflags=NO_WINDOW)


def main():
    srv = None if acik(PORT) else sayfa_yayinla()
    comfy = None if acik(COMFY_PORT) else comfy_baslat()

    tarayici = next((t for t in TARAYICILAR if os.path.exists(t)), None)
    if not tarayici:
        os.startfile(f"http://127.0.0.1:{PORT}/")
        while True:
            time.sleep(3600)

    pencere = subprocess.Popen([
        tarayici, f"--app=http://127.0.0.1:{PORT}/", f"--user-data-dir={PROFIL}",
        "--window-size=1280,900", "--no-first-run", "--no-default-browser-check",
        "--disable-features=Translate", "--lang=tr",
    ])
    pencere.wait()
    # Tarayıcı bazen ilk süreci hemen bırakır; profil kilidi kalktıysa pencere kapanmıştır
    kilit = os.path.join(PROFIL, "lockfile")
    while os.path.exists(kilit):
        try:
            os.remove(kilit)
            break
        except OSError:
            time.sleep(2)

    if comfy:
        comfy.terminate()
        try:
            comfy.wait(15)
        except subprocess.TimeoutExpired:
            comfy.kill()
    if srv:
        srv.shutdown()


if __name__ == "__main__":
    main()

