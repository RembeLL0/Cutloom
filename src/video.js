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
let endPhoto = null;
let model = 'hq'; // hq = 14B, fast = 5B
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
  const fps = model === 'hq' ? 16 : 24;
  const frames = sec * fps + 1; // 4n+1
  return { w, h, frames, sec, fps, steps: model === 'hq' ? 4 : +$('#v-steps').value };
}

// ilk denemede 480x832, 49 kare, 20 adım ≈ 4,2 sn/adım
// 14B: 480x832, 81 kare, 4 adım ≈ 315 sn (model yükleme dahil)
function estimate({ w, h, frames, steps }) {
  let s;
  if (model === 'hq') {
    const k = (w * h * frames) / (480 * 832 * 81);
    s = 120 + 195 * Math.pow(k, 1.25);
  } else {
    const k = (w * h * frames) / (480 * 832 * 49);
    s = steps * 4.2 * Math.pow(k, 1.25) + 15;
  }
  return s < 90 ? `~${Math.round(s)} sn` : `~${Math.round(s / 60)} dk`;
}

function graph5(prompt, s, img) {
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
  return { g, decode: '9', stages: { 8: 1 } };
}

// Wan 2.2 I2V 14B (GGUF) + lightx2v 4 adım: 2 adım yüksek gürültü, 2 adım düşük gürültü
function graph14(prompt, s, img, end) {
  const seed = Math.floor(Math.random() * 1e15);
  const ks = (model, from, to, latent, first) => ({ class_type: 'KSamplerAdvanced', inputs: {
    model, add_noise: first ? 'enable' : 'disable', noise_seed: seed, steps: 4, cfg: 1.0, sampler_name: 'euler', scheduler: 'simple',
    positive: ['12', 0], negative: ['12', 1], latent_image: latent, start_at_step: from, end_at_step: to,
    return_with_leftover_noise: first ? 'enable' : 'disable' } });
  const g = {
    1: { class_type: 'UnetLoaderGGUF', inputs: { unet_name: 'Wan2.2-I2V-A14B-HighNoise-Q4_K_M.gguf' } },
    2: { class_type: 'UnetLoaderGGUF', inputs: { unet_name: 'Wan2.2-I2V-A14B-LowNoise-Q4_K_M.gguf' } },
    3: { class_type: 'LoraLoaderModelOnly', inputs: { model: ['1', 0], lora_name: 'wan2.2_i2v_lightx2v_4steps_lora_v1_high_noise.safetensors', strength_model: 1.0 } },
    4: { class_type: 'LoraLoaderModelOnly', inputs: { model: ['2', 0], lora_name: 'wan2.2_i2v_lightx2v_4steps_lora_v1_low_noise.safetensors', strength_model: 1.0 } },
    5: { class_type: 'ModelSamplingSD3', inputs: { model: ['3', 0], shift: 5.0 } },
    6: { class_type: 'ModelSamplingSD3', inputs: { model: ['4', 0], shift: 5.0 } },
    7: { class_type: 'CLIPLoader', inputs: { clip_name: 'umt5_xxl_fp8_e4m3fn_scaled.safetensors', type: 'wan', device: 'default' } },
    8: { class_type: 'CLIPTextEncode', inputs: { clip: ['7', 0], text: prompt } },
    9: { class_type: 'CLIPTextEncode', inputs: { clip: ['7', 0], text: NEG } },
    10: { class_type: 'VAELoader', inputs: { vae_name: 'wan_2.1_vae.safetensors' } },
    11: { class_type: 'LoadImage', inputs: { image: img } },
    13: ks(['5', 0], 0, 2, ['12', 2], true),
    14: ks(['6', 0], 2, 10000, ['13', 0], false),
    15: { class_type: 'VAEDecode', inputs: { samples: ['14', 0], vae: ['10', 0] } },
    16: { class_type: 'CreateVideo', inputs: { images: ['15', 0], fps: s.fps } },
    17: { class_type: 'SaveVideo', inputs: { video: ['16', 0], filename_prefix: 'editlab/video14', format: 'mp4', codec: 'h264' } },
  };
  const base = { positive: ['8', 0], negative: ['9', 0], vae: ['10', 0], width: s.w, height: s.h, length: s.frames, batch_size: 1, start_image: ['11', 0] };
  if (end) {
    g[18] = { class_type: 'LoadImage', inputs: { image: end } };
    g[12] = { class_type: 'WanFirstLastFrameToVideo', inputs: { ...base, end_image: ['18', 0] } };
  } else {
    g[12] = { class_type: 'WanImageToVideo', inputs: base };
  }
  return { g, decode: '15', stages: { 13: 1, 14: 2 } };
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
      const st = j.stages[m.data.node] || 1, n = Object.keys(j.stages).length;
      const p = (st - 1 + m.data.value / m.data.max) / n;
      $('#v-bar').style.width = 10 + p * 85 + '%';
      const el = (Date.now() - j.t0) / 1000;
      j.status = `Üretiliyor: ${n > 1 ? `aşama ${st}/${n}, ` : ''}adım ${m.data.value}/${m.data.max}`;
      setStatus($('#v-status'), `${j.status} · geçen ${Math.round(el)} sn`);
    } else if (m.type === 'executing' && m.data.node === j.decode) {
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
  if (model === 'hq' && !photo) return setStatus(st, 'Kaliteli model için başlangıç fotoğrafı seç.', 'err');
  if (!(await ping())) return setStatus(st, 'Model kapalı.', 'err');
  busy = true;
  $('#v-go').disabled = true;
  $('#v-stop').classList.remove('hidden');
  const s = settings();
  const label = `${model === 'hq' ? '14B' : '5B'} · ${photo ? (endPhoto && model === 'hq' ? 'Başlangıç-bitiş' : 'Fotoğraftan') : 'Yazıdan'} · ${s.sec} sn · ${s.w}×${s.h}`;
  try {
    socket();
    setStatus(st, 'Gönderiliyor…');
    $('#v-bar').style.width = '3%';
    const up = async (f) => {
      const fd = new FormData();
      fd.append('image', f, f.name);
      fd.append('overwrite', 'true');
      return (await api('/upload/image', { method: 'POST', body: fd })).name;
    };
    const img = photo ? await up(photo) : null;
    const end = model === 'hq' && endPhoto ? await up(endPhoto) : null;
    const { g, decode, stages } = model === 'hq' ? graph14(prompt, s, img, end) : graph5(prompt, s, img);
    const { prompt_id } = await api('/prompt', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: g, client_id: clientId }),
    });
    const job = { id: prompt_id, label, status: 'Model yükleniyor…', t0: Date.now(), decode, stages };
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

async function temp() {
  const el = $('#v-temp');
  try {
    const g = await api('/editlab/gpu');
    $('#v-limit').textContent = g.limit;
    if (g.temp == null) return (el.textContent = '');
    el.className = g.temp >= g.limit - 5 ? 'temp-hot' : '';
    el.textContent = `Kart şu an ${g.temp}°C` + (g.max ? `, en yüksek ${g.max}°C` : '') + (g.stops ? `, ${g.stops} kez durduruldu` : '') + '.';
  } catch {
    el.textContent = '';
  }
}

function picker(input, thumb, set) {
  input.onchange = () => {
    const f = input.files[0] || null;
    set(f);
    thumb.innerHTML = '';
    if (!f) return;
    const img = new Image();
    img.src = URL.createObjectURL(f);
    thumb.appendChild(img);
    const x = document.createElement('button');
    x.className = 'ghost';
    x.textContent = 'Kaldır';
    x.onclick = () => { set(null); input.value = ''; thumb.innerHTML = ''; };
    thumb.appendChild(x);
  };
}

function setModel(m) {
  model = m;
  document.querySelectorAll('#v-model button').forEach((b) => b.classList.toggle('on', b.dataset.m === m));
  $('#v-end-box').classList.toggle('hidden', m !== 'hq');
  $('#v-steps-row').classList.toggle('hidden', m === 'hq');
  $('#v-photo-hint').textContent = m === 'hq' ? '(gerekli)' : '(isteğe bağlı: yoksa yazıdan üretir)';
  refreshEstimate();
}

export function initVideo(h) {
  hooks = h;
  drawJobs();
  ping();
  temp();
  setInterval(() => !busy && ping(), 5000);
  setInterval(temp, 3000);
  picker($('#v-photo'), $('#v-thumb'), (f) => (photo = f));
  picker($('#v-end'), $('#v-end-thumb'), (f) => (endPhoto = f));
  document.querySelectorAll('#v-model button').forEach((b) => (b.onclick = () => setModel(b.dataset.m)));
  ['#v-ratio', '#v-quality', '#v-dur', '#v-steps'].forEach((id) => ($(id).onchange = refreshEstimate));
  setModel('hq');
  $('#v-go').onclick = generate;
  $('#v-stop').onclick = async () => {
    try { await fetch(API + '/interrupt', { method: 'POST' }); } catch {}
    setStatus($('#v-status'), 'Durduruluyor…');
  };
}
