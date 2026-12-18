import { $, setStatus, esc } from './util.js';

const API = 'http://127.0.0.1:8188';
const NEG = 'blurry, low quality, distorted, deformed, extra fingers, warped text, watermark, subtitles, flicker, jitter, static frame, overexposed, ugly, artifacts, morphing';

// seçimlerin İngilizce karşılıkları (prompta eklenir)
const CAM = {
  auto: '', push: 'slow cinematic push-in camera movement', orbit: 'smooth orbit around the subject',
  drone: 'aerial drone shot slowly descending', hand: 'handheld camera with subtle natural shake',
  still: 'static locked-off camera', track: 'smooth lateral tracking shot', pull: 'slow pull-back reveal',
};
const LIGHT = {
  auto: '', gold: 'warm golden hour sunlight', day: 'soft natural daylight', neon: 'night scene with neon lights and reflections',
  studio: 'clean studio lighting', moody: 'low-key dramatic lighting with deep shadows',
};
const STYLE = {
  cine: 'cinematic, shallow depth of field, film look, high detail', ad: 'premium commercial product shot, crisp details, clean composition',
  real: 'realistic smartphone footage look, natural colors', lux: 'luxury high-end aesthetic, elegant, rich tones',
  social: 'energetic social media style, vibrant colors', doc: 'documentary style, natural and authentic',
};
const SIZES = { // [genişlik, yükseklik] — 32'nin katı
  '9:16': { fast: [480, 832], hq: [704, 1280] },
  '16:9': { fast: [832, 480], hq: [1280, 704] },
  '1:1': { fast: [640, 640], hq: [960, 960] },
};

let photo = null; // File
let busy = false;
let ws = null;
const clientId = 'editlab-' + Math.random().toString(36).slice(2);
const jobs = []; // {id, label, status, url, blob, t0}
let hooks = {};

async function api(path, opts = {}) {
  const r = await fetch(API + path, opts);
  if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text().catch(() => '')}`.slice(0, 300));
  return r.json();
}

async function ping() {
  const el = $('#v-conn');
  try {
    const s = await api('/system_stats');
    const gpu = s.devices?.[0]?.name?.replace(/^cuda:\d+\s*/, '').replace(/ : .*/, '') || 'ekran kartı';
    el.className = 'conn ok';
    el.textContent = `Model hazır · ${gpu}`;
    $('#v-go').disabled = false;
    return true;
  } catch {
    el.className = 'conn err';
    el.textContent = 'Model kapalı. Bilgisayarda ComfyUI’yi başlat.';
    $('#v-go').disabled = true;
    return false;
  }
}

function buildPrompt() {
  const parts = [$('#v-prompt').value.trim(), CAM[$('#v-cam').value], LIGHT[$('#v-light').value], STYLE[$('#v-style').value]];
  return parts.filter(Boolean).join(', ');
}

function settings() {
  const ratio = $('#v-ratio').value, q = $('#v-quality').value;
  const [w, h] = SIZES[ratio][q];
  const sec = +$('#v-dur').value;
  const frames = sec * 24 + 1; // 4n+1
  return { w, h, frames, sec, steps: +$('#v-steps').value };
}

// ilk denemede 480x832, 49 kare, 20 adım ≈ 4,2 sn/adım
function estimate({ w, h, frames, steps }) {
  const k = (w * h * frames) / (480 * 832 * 49);
  const s = steps * 4.2 * Math.pow(k, 1.25) + 15;
  return s < 90 ? `~${Math.round(s)} sn` : `~${Math.round(s / 60)} dk`;
}

function graph(prompt, s, img) {
  const g = {
    1: { class_type: 'UNETLoader', inputs: { unet_name: 'wan2.2_ti2v_5B_fp16.safetensors', weight_dtype: 'default' } },
    2: { class_type: 'CLIPLoader', inputs: { clip_name: 'umt5_xxl_fp8_e4m3fn_scaled.safetensors', type: 'wan', device: 'default' } },
    3: { class_type: 'VAELoader', inputs: { vae_name: 'wan2.2_vae.safetensors' } },
    4: { class_type: 'ModelSamplingSD3', inputs: { model: ['1', 0], shift: 8.0 } },
    5: { class_type: 'CLIPTextEncode', inputs: { clip: ['2', 0], text: prompt } },
    6: { class_type: 'CLIPTextEncode', inputs: { clip: ['2', 0], text: NEG } },
    7: { class_type: 'Wan22ImageToVideoLatent', inputs: { vae: ['3', 0], width: s.w, height: s.h, length: s.frames, batch_size: 1 } },
    8: { class_type: 'KSampler', inputs: { model: ['4', 0], positive: ['5', 0], negative: ['6', 0], latent_image: ['7', 0],
      seed: Math.floor(Math.random() * 1e15), steps: s.steps, cfg: 5.0, sampler_name: 'uni_pc', scheduler: 'simple', denoise: 1.0 } },
    9: { class_type: 'VAEDecode', inputs: { samples: ['8', 0], vae: ['3', 0] } },
    10: { class_type: 'CreateVideo', inputs: { images: ['9', 0], fps: 24.0 } },
    11: { class_type: 'SaveVideo', inputs: { video: ['10', 0], filename_prefix: 'editlab/video', format: 'mp4', codec: 'h264' } },
  };
  if (img) {
    g[12] = { class_type: 'LoadImage', inputs: { image: img } };
    g[7].inputs.start_image = ['12', 0];
  }
  return g;
}

function drawJobs() {
  const ul = $('#v-jobs');
  ul.innerHTML = jobs.length ? '' : '<li class="muted">Henüz video yok</li>';
  [...jobs].reverse().forEach((j) => {
    const li = document.createElement('li');
    li.innerHTML = `<div class="jhead"><span>${esc(j.label)}</span><span class="muted">${esc(j.status)}</span></div>` +
      (j.url ? `<video src="${j.url}" controls playsinline loop></video>
        <div class="actions"><a class="primary btn" href="${j.url}" download="editlab-${j.id.slice(0, 6)}.mp4">İndir</a>
        <button class="ghost" data-a="edit">Edit'e ekle</button><button class="ghost" data-a="sub">Altyazıya gönder</button></div>` : '');
    li.querySelectorAll('[data-a]').forEach((b) => (b.onclick = () => {
      const name = `uretilen-${j.id.slice(0, 6)}.mp4`;
      b.dataset.a === 'edit' ? hooks.toEdit(j.blob, name) : hooks.toSub(j.blob, name);
    }));
    ul.appendChild(li);
  });
}

function socket() {
  if (ws && ws.readyState <= 1) return;
  ws = new WebSocket(API.replace('http', 'ws') + '/ws?clientId=' + clientId);
  ws.onmessage = (e) => {
    if (typeof e.data !== 'string') return;
    const m = JSON.parse(e.data);
    const j = jobs.find((x) => x.id === m.data?.prompt_id);
    if (!j) return;
    if (m.type === 'progress') {
      const p = m.data.value / m.data.max;
      $('#v-bar').style.width = 10 + p * 85 + '%';
      const el = (Date.now() - j.t0) / 1000;
      j.status = `Üretiliyor: adım ${m.data.value}/${m.data.max}`;
      setStatus($('#v-status'), `${j.status} · geçen ${Math.round(el)} sn`);
    } else if (m.type === 'executing' && m.data.node === '9') {
      j.status = 'Video kaydediliyor…';
      setStatus($('#v-status'), j.status);
      $('#v-bar').style.width = '96%';
    } else if (m.type === 'execution_error') {
      j.done?.(new Error(m.data.exception_message || 'Üretim hatası'));
    } else if (m.type === 'execution_interrupted') {
      j.done?.(new Error('Durduruldu'));
    } else if (m.type === 'execution_success' || (m.type === 'executing' && m.data.node === null)) {
      j.done?.();
      j.done = null;
    }
    drawJobs();
  };
  ws.onclose = () => setTimeout(socket, 2000);
}

async function generate() {
  if (busy) return;
  const st = $('#v-status');
  const prompt = buildPrompt();
  if (!prompt) return setStatus(st, 'Ne görmek istediğini yaz.', 'err');
  if (!(await ping())) return setStatus(st, 'Model kapalı.', 'err');
  busy = true;
  $('#v-go').disabled = true;
  $('#v-stop').classList.remove('hidden');
  const s = settings();
  const label = `${photo ? 'Fotoğraftan' : 'Yazıdan'} · ${s.sec} sn · ${s.w}×${s.h}`;
  try {
    socket();
    setStatus(st, 'Gönderiliyor…');
    $('#v-bar').style.width = '3%';
    let img = null;
    if (photo) {
      const fd = new FormData();
      fd.append('image', photo, photo.name);
      fd.append('overwrite', 'true');
      img = (await api('/upload/image', { method: 'POST', body: fd })).name;
    }
    const { prompt_id } = await api('/prompt', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: graph(prompt, s, img), client_id: clientId }),
    });
    const job = { id: prompt_id, label, status: 'Model yükleniyor…', t0: Date.now() };
    jobs.push(job);
    drawJobs();
    setStatus(st, 'Model yükleniyor (ilk seferde biraz sürer)…');
    $('#v-bar').style.width = '8%';
    await new Promise((ok, no) => (job.done = (err) => (err ? no(err) : ok())));

    const h = (await api('/history/' + prompt_id))[prompt_id];
    const outs = Object.values(h?.outputs || {}).flatMap((o) => [...(o.videos || []), ...(o.images || []), ...(o.gifs || [])]);
    const f = outs.find((x) => /\.mp4$/i.test(x.filename)) || outs[0];
    if (!f) throw new Error('Çıktı bulunamadı');
    const q = new URLSearchParams({ filename: f.filename, subfolder: f.subfolder || '', type: f.type || 'output' });
    const blob = await (await fetch(`${API}/view?${q}`)).blob();
    job.blob = new Blob([blob], { type: 'video/mp4' });
    job.url = URL.createObjectURL(job.blob);
    const sec = Math.round((Date.now() - job.t0) / 1000);
    job.status = `Hazır · ${sec} sn sürdü`;
    $('#v-bar').style.width = '100%';
    setStatus(st, `Hazır ✓ ${sec} saniyede üretildi.`, 'ok');
  } catch (err) {
    console.error(err);
    const j = jobs[jobs.length - 1];
    if (j && !j.url) j.status = 'Hata';
    setStatus(st, 'Hata: ' + err.message, 'err');
  } finally {
    busy = false;
    $('#v-go').disabled = false;
    $('#v-stop').classList.add('hidden');
    drawJobs();
  }
}

function refreshEstimate() {
  const s = settings();
  $('#v-est').textContent = `${s.w}×${s.h}, ${s.sec} sn · tahmini süre ${estimate(s)}`;
}

export function initVideo(h) {
  hooks = h;
  drawJobs();
  ping();
  setInterval(() => !busy && ping(), 5000);
  $('#v-photo').onchange = (e) => {
    photo = e.target.files[0] || null;
    const t = $('#v-thumb');
    t.innerHTML = '';
    if (photo) {
      const img = new Image();
      img.src = URL.createObjectURL(photo);
      t.appendChild(img);
      const x = document.createElement('button');
      x.className = 'ghost';
      x.textContent = 'Fotoğrafı kaldır';
      x.onclick = () => { photo = null; e.target.value = ''; t.innerHTML = ''; };
      t.appendChild(x);
    }
  };
  ['#v-ratio', '#v-quality', '#v-dur', '#v-steps'].forEach((id) => ($(id).onchange = refreshEstimate));
  refreshEstimate();
  $('#v-go').onclick = generate;
  $('#v-stop').onclick = async () => {
    try { await fetch(API + '/interrupt', { method: 'POST' }); } catch {}
    setStatus($('#v-status'), 'Durduruluyor…');
  };
}
