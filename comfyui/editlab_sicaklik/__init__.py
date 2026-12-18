"""EditLab sıcaklık koruması.
Ekran kartını birkaç saniyede bir okur; sınır aşılırsa çalışan üretimi durdurur.
GET /editlab/gpu -> {"temp": 71, "util": 98, "max": 81, "limit": 90, "stops": 0}
"""
import os, subprocess, threading, time
import server
import nodes  # noqa: F401  (ComfyUI yüklenme sırası için)
from aiohttp import web

LIMIT = int(os.environ.get("EDITLAB_TEMP_LIMIT", "90"))
STATE = {"temp": None, "util": None, "max": 0, "limit": LIMIT, "stops": 0}
NO_WINDOW = 0x08000000 if os.name == "nt" else 0


def read():
    out = subprocess.run(["nvidia-smi", "--query-gpu=temperature.gpu,utilization.gpu", "--format=csv,noheader,nounits"],
                         capture_output=True, text=True, timeout=10, creationflags=NO_WINDOW).stdout
    t, u = out.strip().splitlines()[0].split(",")
    return int(float(t)), int(float(u))


def loop():
    import comfy.model_management as mm
    while True:
        try:
            t, u = read()
            STATE.update(temp=t, util=u, max=max(STATE["max"], t))
            if t >= LIMIT:
                mm.interrupt_current_processing(True)
                STATE["stops"] += 1
                print(f"[EditLab] Ekran kartı {t}°C, üretim durduruldu (sınır {LIMIT}°C)")
                time.sleep(20)
        except Exception as e:
            STATE["temp"] = None
        time.sleep(3)


threading.Thread(target=loop, daemon=True).start()


@server.PromptServer.instance.routes.get("/editlab/gpu")
async def gpu(_request):
    return web.json_response(STATE)


@server.PromptServer.instance.routes.post("/editlab/gpu/reset")
async def reset(_request):
    STATE["max"] = STATE["temp"] or 0
    return web.json_response(STATE)


NODE_CLASS_MAPPINGS = {}
print(f"[EditLab] Sıcaklık koruması açık, sınır {LIMIT}°C")
