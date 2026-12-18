import { $, esc, copy, setStatus, toast } from './util.js';
import { API, api, CAM, LIGHT, STYLE, SIZES, graph5, graph14 } from './comfy.js';
import { media, mediaBlob, mediaUrl, addMedia } from './library.js';
import { on, emit } from './state.js';
import { dbGet, dbPut } from './db.js';

// ChatGPT'ye gidecek hazır istek (Türkçe isteği iyi bir İngilizce video promptuna çevirir)
function gptRequest(d) {
  const fromPhoto = model === 'hq' || !!slots.start;
  const extra = [CAM[$('#g-cam').value], LIGHT[$('#g-light').value], STYLE[$('#g-style').value]].filter(Boolean);
  return `You are an expert prompt writer for the Wan 2.2 ${fromPhoto ? 'image-to-video' : 'text-to-video'} AI model.
Turn my request (written in Turkish) into ONE excellent English video prompt.

Request (Turkish): ${d}
Video length: ${$('#g-dur').value} seconds, aspect ratio ${$('#g-ratio').value}.
${extra.length ? `Desired camera / light / style: ${extra.join('; ')}.` : 'Camera, light and style: choose what fits best.'}
${fromPhoto ? 'The video starts from a photo I already have. Describe the motion so it stays consistent with a real photo: keep the same people, clothes, objects and place; only the main subject moves, other people stay still.' : 'There is no photo; describe the scene, subject and setting clearly.'}

Rules:
- 50-90 words, one paragraph, plain English, present tense.
- Order: subject and action (step by step, realistic and physically possible in ${$('#g-dur').value} seconds), then camera movement, then lighting and mood.
- No quotes, no lists, no text or logos in the scene.
- Reply with ONLY the final prompt inside a single code block, nothing else.`;
}
let model = 'hq';
const have = { hq: true, fast: true }; // bu bilgisayarda kurulu modeller
let checked = false;
const slots = { start: null, end: null }; // mediaId
let pickFor = null;
const clientId = 'editlab-' + Math.random().toString(36).slice(2);
const jobs = []; // {pid, label, state: queued|run|save|done|err, status, pct, t0}
let ws = null;
let online = false;
let seen = new Set();

/* ---------- motor durumu ---------- */

async function ping() {
  const el = $('#engine');
  try {
    const s = await api('/system_stats');
    online = true;
    const run = jobs.find((j) => j.state === 'run' || j.state === 'save');
    el.className = 'engine ' + (run ? 'busy' : 'ok');
    el.lastChild.textContent = run ? `Üretiliyor ${run.pct ? Math.round(run.pct * 100) + '%' : ''}` : 'Hazır';
    el.title = (s.devices?.[0]?.name || '').replace(/^cuda:\d+\s*/, '').replace(/ : .*/, '');
    socket();
    if (!checked) checkModels();
  } catch {
    online = false;
    el.className = 'engine off';
    el.lastChild.textContent = 'Model kapalı';
    el.title = 'Video üretimi için ComfyUI açık olmalı';
  }
  $('#g-go').disabled = !online;
}

async function temp() {
  try {
    const g = await api('/editlab/gpu');
    if (g.temp == null) throw 0;
    $('#gpu-temp').textContent = `${g.temp}°C`;
    $('#gpu-temp').style.color = g.temp >= g.limit - 5 ? 'var(--err)' : '';
    $('#gpu-temp').title = `Ekran kartı. En yüksek ${g.max}°C, sınır ${g.limit}°C` + (g.stops ? `, ${g.stops} kez durduruldu` : '');
    $('#g-temp-note').textContent = g.stops ? `${g.stops} kez ısıdan durduruldu` : '';
  } catch {
    $('#gpu-temp').textContent = '';
  }
}

/* ---------- ayarlar ---------- */

function settings() {
  const [w, h] = SIZES[$('#g-ratio').value][$('#g-res').value];
  const sec = +$('#g-dur').value;
  const fps = model === 'hq' ? 16 : 24;
  return { w, h, sec, fps, frames: sec * fps + 1, steps: 20 };
}

function estimate(s) {
  let x;
  if (model === 'hq') x = 120 + 195 * Math.pow((s.w * s.h * s.frames) / (480 * 832 * 81), 1.25);
  else x = s.steps * 4.2 * Math.pow((s.w * s.h * s.frames) / (480 * 832 * 49), 1.25) + 15;
  return x < 90 ? `~${Math.round(x)} sn` : `~${Math.round(x / 60)} dk`;
}

// kurulumda seçilmeyen modeli kapatır
async function checkModels() {
  try {
    const list = (k) => api('/models/' + k).catch(() => []);
    const [unet, diff] = await Promise.all([list('unet_gguf'), list('diffusion_models')]);
    checked = true;
    have.hq = unet.some((f) => /A14B-HighNoise/i.test(f)) && unet.some((f) => /A14B-LowNoise/i.test(f));
    have.fast = diff.some((f) => /ti2v_5B/i.test(f));
    if (!have[model]) model = have.hq ? 'hq' : 'fast';
    refresh();
  } catch {}
}

function refresh() {
  document.querySelectorAll('#g-model button').forEach((b) => {
    b.classList.toggle('on', b.dataset.m === model);
    b.disabled = !have[b.dataset.m];
    b.title = have[b.dataset.m] ? '' : 'Bu model bu bilgisayarda kurulu değil';
  });
  $('#g-end-wrap').hidden = model !== 'hq';
  $('#g-model-note').textContent = model === 'hq'
    ? 'İnsanlı ve hareketli sahneler için. Başlangıç fotoğrafı gerekir.'
    : 'Ürün, yemek ve mekân için. Fotoğraf olmadan, sadece yazıyla da çalışır.';
  $('#g-est').textContent = '· ' + estimate(settings());
  for (const k of ['start', 'end']) {
    const el = $('#g-' + k), m = slots[k] && media.get(slots[k]);
    if (!m) slots[k] = null;
    el.classList.toggle('has', !!m);
    el.style.backgroundImage = m?.thumb ? `url(${m.thumb})` : '';
    el.querySelector('.clr')?.remove();
    if (m) {
      const x = document.createElement('span');
      x.className = 'clr'; x.textContent = '×'; x.setAttribute('role', 'button'); x.setAttribute('aria-label', 'Kaldır');
      x.onclick = (e) => { e.stopPropagation(); slots[k] = null; refresh(); };
      el.appendChild(x);
    }
  }
}

function buildPrompt() {
  return [$('#g-prompt').value.trim(), CAM[$('#g-cam').value], LIGHT[$('#g-light').value], STYLE[$('#g-style').value]].filter(Boolean).join(', ');
}

/* ---------- sıra ---------- */

function drawQueue() {
  const ul = $('#g-queue');
  if (!jobs.length) { ul.innerHTML = '<li class="empty">Henüz bir şey üretilmedi.</li>'; return; }
  ul.innerHTML = '';
  for (const j of [...jobs].reverse()) {
    const li = document.createElement('li');
    const pct = j.state === 'done' ? 1 : j.pct || 0;
    li.innerHTML = `<div class="qr"><span class="qn" title="${esc(j.label)}">${esc(j.label)}</span><span class="qs ${j.state === 'err' ? 'err' : ''}">${esc(j.status)}</span></div>
      ${j.state === 'done' || j.state === 'err' ? '' : `<div class="qb"><div style="width:${pct * 100}%"></div></div>`}
      <div class="qa"></div>`;
    const qa = li.querySelector('.qa');
    const act = (txt, fn) => { const b = document.createElement('button'); b.className = 'link small'; b.textContent = txt; b.onclick = fn; qa.appendChild(b); };
    if ((j.state === 'queued' || j.state === 'run') && !j.stopping) act(j.state === 'run' ? 'Durdur' : 'Sıradan çıkar', () => cancel(j));
    if (j.state === 'done' && j.mediaId && media.has(j.mediaId)) {
      act('Önizle', () => emit('preview-media', j.mediaId));
      act('Zaman çizelgesine ekle', () => emit('add-to-timeline', j.mediaId));
      act('Devam ettir', () => continueFrom(j.mediaId));
    }
    if (j.state === 'done' || j.state === 'err') act('Listeden kaldır', () => { jobs.splice(jobs.indexOf(j), 1); drawQueue(); });
    if (!qa.children.length) qa.remove();
    ul.appendChild(li);
  }
}

async function cancel(j) {
  try {
    if (j.state === 'run') {
      j.stopping = true;
      j.status = 'Durduruluyor';
      setStatus($('#g-status'), 'Durduruluyor. Model bir adımın ortasında kesilemez, bu adım bitince duracak (720p’de 1-3 dk sürebilir).');
      await fetch(API + '/interrupt', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt_id: j.pid }) });
    }
    else await fetch(API + '/queue', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ delete: [j.pid] }) });
    if (j.state === 'queued') { j.state = 'err'; j.status = 'Çıkarıldı'; }
  } catch {}
  drawQueue();
}

function socket() {
  if (ws && ws.readyState <= 1) return;
  ws = new WebSocket(API.replace('http', 'ws') + '/ws?clientId=' + clientId);
  ws.onmessage = (e) => {
    if (typeof e.data !== 'string') return;
    const m = JSON.parse(e.data);
    const j = jobs.find((x) => x.pid === m.data?.prompt_id);
    if (!j) return;
    if (m.type === 'execution_start') { j.state = 'run'; j.status = 'Model yükleniyor'; j.t0 = Date.now(); j.pct = 0.03; }
    else if (m.type === 'progress') {
      const st = j.stages[m.data.node] || 1, n = Object.keys(j.stages).length;
      j.pct = 0.08 + 0.85 * ((st - 1 + m.data.value / m.data.max) / n);
      if (!j.stopping) j.status = `${Math.round(j.pct * 100)}%`;
    } else if (m.type === 'executing' && m.data.node === j.decode) { j.status = 'Kaydediliyor'; j.pct = 0.95; }
    else if (m.type === 'execution_error') { j.state = 'err'; j.status = 'Hata'; j.error = m.data.exception_message; setStatus($('#g-status'), 'Üretim hatası: ' + (m.data.exception_message || '').split('\n')[0], 'err'); }
    else if (m.type === 'execution_interrupted') { j.state = 'err'; j.status = 'Durduruldu'; if (j.stopping) setStatus($('#g-status'), 'Durduruldu.', 'ok'); }
    else if (m.type === 'execution_success' || (m.type === 'executing' && m.data.node === null)) {
      if (j.state === 'run') { j.state = 'save'; collect(j); }
    }
    drawQueue();
    ping();
  };
  ws.onclose = () => { ws = null; };
}

// biten videoyu ComfyUI'den alıp kütüphaneye koyar
async function collect(j) {
  try {
    const h = (await api('/history/' + j.pid))[j.pid];
    const blob = await outputBlob(h);
    const rec = await addMedia(blob, j.label, 'gen', { pid: j.pid, prompt: j.prompt });
    await markSeen(j.pid);
    j.mediaId = rec.id;
    j.state = 'done';
    const sec = Math.round((Date.now() - (j.t0 || Date.now())) / 1000);
    j.status = `Bitti · ${sec >= 90 ? Math.round(sec / 60) + ' dk' : sec + ' sn'}`;
    toast('Video hazır, kütüphaneye eklendi');
  } catch (err) {
    console.error(err);
    j.state = 'err'; j.status = 'Alınamadı';
  }
  drawQueue();
  ping();
}

async function outputBlob(h) {
  const outs = Object.values(h?.outputs || {}).flatMap((o) => [...(o.videos || []), ...(o.images || []), ...(o.gifs || [])]);
  const f = outs.find((x) => /\.mp4$/i.test(x.filename));
  if (!f) throw new Error('Çıktı bulunamadı');
  const q = new URLSearchParams({ filename: f.filename, subfolder: f.subfolder || '', type: f.type || 'output' });
  return new Blob([await (await fetch(`${API}/view?${q}`)).blob()], { type: 'video/mp4' });
}

async function markSeen(pid) {
  seen.add(pid);
  await dbPut('kv', [...seen].slice(-500), 'seenPids');
}

// uygulama kapalıyken biten ya da sırada bekleyen işleri toparlar
async function resync() {
  try {
    const [hist, q] = await Promise.all([api('/history?max_items=64'), api('/queue')]);
    for (const [pid, h] of Object.entries(hist)) {
      const mine = h.prompt?.[3]?.editlab;
      if (!mine || seen.has(pid) || !h.status?.completed || jobs.some((j) => j.pid === pid)) continue;
      try {
        const blob = await outputBlob(h);
        await addMedia(blob, mine.label, 'gen', { pid, prompt: mine.prompt });
        await markSeen(pid);
      } catch {}
    }
    for (const [list, state] of [[q.queue_running, 'run'], [q.queue_pending, 'queued']]) {
      for (const e of list || []) {
        const pid = e[1], x = e[3]?.editlab;
        if (!x || jobs.some((j) => j.pid === pid)) continue;
        jobs.push({ pid, label: x.label, prompt: x.prompt, state, status: state === 'run' ? 'Üretiliyor' : 'Sırada', pct: 0, decode: x.decode, stages: x.stages, t0: Date.now() });
      }
    }
    drawQueue();
  } catch {}
}

async function generate() {
  const st = $('#g-status');
  const prompt = buildPrompt();
  if (!$('#g-prompt').value.trim()) return setStatus(st, 'Ne görmek istediğini yaz.', 'err');
  if (model === 'hq' && !slots.start) return setStatus(st, 'Kaliteli model için başlangıç fotoğrafı seç.', 'err');
  setStatus(st, '');
  const s = settings();
  const words = $('#g-prompt').value.trim().split(/\s+/).slice(0, 5).join(' ');
  const label = `${words}${words.length > 30 ? '' : ''} · ${s.sec} sn`;
  $('#g-go').disabled = true;
  try {
    const up = async (id) => {
      const m = media.get(id), blob = await mediaBlob(id);
      const fd = new FormData();
      fd.append('image', blob, 'editlab_' + id + (m.name.match(/\.[a-z0-9]+$/i)?.[0] || '.png'));
      fd.append('overwrite', 'true');
      return (await api('/upload/image', { method: 'POST', body: fd })).name;
    };
    const img = slots.start ? await up(slots.start) : null;
    const end = model === 'hq' && slots.end ? await up(slots.end) : null;
    const { g, decode, stages } = model === 'hq' ? graph14(prompt, s, img, end) : graph5(prompt, s, img);
    socket();
    const { prompt_id } = await api('/prompt', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: g, client_id: clientId, extra_data: { editlab: { label, prompt, decode, stages } } }),
    });
    const busy = jobs.some((j) => j.state === 'run' || j.state === 'queued');
    jobs.push({ pid: prompt_id, label, prompt, state: 'queued', status: busy ? 'Sırada' : 'Başlıyor', pct: 0, decode, stages, t0: Date.now() });
    drawQueue();
  } catch (err) {
    console.error(err);
    setStatus(st, 'Gönderilemedi: ' + err.message, 'err');
  } finally {
    $('#g-go').disabled = !online;
  }
}

function setSlot(k, id) {
  const m = media.get(id);
  if (!m) return;
  if (m.kind !== 'image') return toast('Buraya fotoğraf koyabilirsin');
  slots[k] = id;
  refresh();
}


// videonun son karesini yeni üretimin başlangıç fotoğrafı yapar
async function lastFrame(id) {
  const v = document.createElement('video');
  v.muted = true; v.preload = 'auto';
  v.src = await mediaUrl(id);
  await new Promise((ok, no) => { v.onloadedmetadata = ok; v.onerror = () => no(new Error('Video açılamadı')); });
  v.currentTime = Math.max(0, v.duration - 0.05);
  await new Promise((ok) => { v.onseeked = ok; });
  await new Promise((ok) => requestAnimationFrame(() => ok()));
  const c = document.createElement('canvas');
  c.width = v.videoWidth; c.height = v.videoHeight;
  c.getContext('2d').drawImage(v, 0, 0);
  return new Promise((ok) => c.toBlob(ok, 'image/png'));
}

export async function continueFrom(id) {
  const m = media.get(id);
  if (!m || m.kind !== 'video') return toast('Devam ettirmek için bir video seç');
  try {
    const blob = await lastFrame(id);
    const base = m.name.replace(/\.[a-z0-9]+$/i, '').replace(/ · \d+ sn$/, '');
    const rec = await addMedia(blob, `${base} · son kare.png`, 'gen', { from: id });
    model = 'hq';
    slots.start = rec.id;
    slots.end = null;
    if (m.w && m.h) $('#g-ratio').value = m.w > m.h * 1.2 ? '16:9' : m.h > m.w * 1.2 ? '9:16' : '1:1';
    emit('tab', 'gen');
    refresh();
    const p = $('#g-prompt');
    p.value = '';
    p.placeholder = 'Sonra ne olsun? Örn: adam bardağı alıp kameraya doğru yürür';
    p.focus();
    setStatus($('#g-status'), 'Son kare başlangıca kondu. Sonra ne olacağını yaz ve üret.', 'ok');
  } catch (err) {
    console.error(err);
    toast('Son kare alınamadı: ' + err.message);
  }
}

export async function initGenerate() {
  seen = new Set((await dbGet('kv', 'seenPids')) || []);
  document.querySelectorAll('#g-model button').forEach((b) => (b.onclick = () => { model = b.dataset.m; refresh(); }));
  ['#g-ratio', '#g-res', '#g-dur'].forEach((id) => ($(id).onchange = refresh));
  for (const k of ['start', 'end']) {
    const el = $('#g-' + k);
    el.onclick = () => { pickFor = k; $('#g-slot-file').click(); };
    el.ondragover = (e) => { if (e.dataTransfer.types.includes('text/editlab-media') || e.dataTransfer.types.includes('Files')) { e.preventDefault(); el.classList.add('drop'); } };
    el.ondragleave = () => el.classList.remove('drop');
    el.ondrop = async (e) => {
      e.preventDefault(); el.classList.remove('drop');
      const id = e.dataTransfer.getData('text/editlab-media');
      if (id) return setSlot(k, id);
      const f = e.dataTransfer.files[0];
      if (f?.type.startsWith('image/')) setSlot(k, (await addMedia(f, f.name, 'up')).id);
    };
  }
  $('#g-slot-file').onchange = async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (f && pickFor) setSlot(pickFor, (await addMedia(f, f.name, 'up')).id);
  };
  $('#g-gpt').onclick = () => {
    const d = $('#g-prompt').value.trim();
    if (!d) return setStatus($('#g-status'), 'Önce Türkçe ne istediğini yaz.', 'err');
    const req = gptRequest(d);
    copy(req);
    window.open('https://chatgpt.com/?q=' + encodeURIComponent(req), '_blank', 'noopener');
    setStatus($('#g-status'), 'ChatGPT açıldı. Gelen metnin üstündeki Kopyala’ya bas, sonra Açıklama kutusuna yapıştır (Ctrl+V). Açılmazsa istek panoda, ChatGPT’ye yapıştırman yeterli.', 'ok');
  };
  $('#g-go').onclick = generate;
  on('media', refresh);
  on('continue', continueFrom);
  refresh();
  drawQueue();
  await ping();
  temp();
  if (online) resync();
  setInterval(ping, 5000);
  setInterval(temp, 3000);
}
