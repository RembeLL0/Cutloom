import { $, esc, fmtTime, toast } from './util.js';
import { project, PRESETS, changed, on, emit, uid, clipLen, totalLen, clipAt, clipStart } from './state.js';
import { media, mediaUrl, mediaBlob, addMedia } from './library.js';
import { probe, put, del, info } from './ff.js';

const pv = () => $('#pv'), pi = () => $('#pi'), pa = () => $('#pa');
const urlCache = new Map(); // mediaId -> çözülmüş adres
let t = 0, playing = false, cur = -1, last = 0;
let selClip = null;
let mode = 'project'; // ya da 'media'
let previewId = null;
let pps = 40; // saniye başına piksel

async function url(id) {
  if (!urlCache.has(id)) urlCache.set(id, await mediaUrl(id));
  return urlCache.get(id);
}

/* ---------- önizleme ---------- */

function sizeFrame() {
  const f = $('#frame');
  let W, H;
  if (mode === 'media' && previewId) {
    const m = media.get(previewId);
    W = m?.w || 9; H = m?.h || 16;
    if (m?.kind === 'audio') { W = 16; H = 9; }
  } else ({ W, H } = PRESETS[project.out.preset]);
  f.style.aspectRatio = `${W} / ${H}`;
  f.classList.toggle('fill', mode === 'project' && project.out.fit === 'fill');
  f.classList.toggle('media', mode === 'media');
  drawSub();
}

async function enter(i, local, autoplay) {
  cur = i;
  const c = project.clips[i];
  if (!c) { pv().hidden = true; pi().hidden = true; return; }
  const m = media.get(c.mediaId);
  const u = await url(c.mediaId);
  if (m?.kind === 'image') {
    pv().pause(); pv().hidden = true;
    pi().src = u; pi().hidden = false;
  } else {
    pi().hidden = true; pv().hidden = false;
    if (pv().dataset.src !== u) { pv().src = u; pv().dataset.src = u; }
    pv().volume = Math.min(1, project.cvol);
    pv().currentTime = c.ss + local;
    if (autoplay) await pv().play().catch(() => {});
  }
}

export async function seek(nt) {
  t = Math.max(0, Math.min(nt, totalLen()));
  if (mode !== 'project') setMode('project');
  const a = clipAt(t);
  $('#stage-empty').hidden = !!a;
  if (a) await enter(a.i, a.local, playing);
  if (playing && project.music) syncMusic();
  drawTime();
}

function syncMusic() {
  const a = pa(), d = a.duration || 0;
  if (!d) return;
  a.currentTime = t % d;
  a.volume = project.music.vol ?? 0.25;
  if (playing) a.play().catch(() => {});
}

function tick() {
  if (!playing) return;
  const now = performance.now();
  const dt = (now - last) / 1000;
  last = now;
  const c = project.clips[cur];
  if (!c) return stop();
  const isImg = media.get(c.mediaId)?.kind === 'image';
  const start = clipStart(cur);
  let local = isImg ? t - start + dt : pv().currentTime - c.ss;
  if (local >= clipLen(c) - 0.02) {
    if (cur + 1 >= project.clips.length) { t = totalLen(); stop(); drawTime(); return; }
    t = start + clipLen(c);
    enter(cur + 1, 0, true);
  } else t = start + Math.max(0, local);
  drawTime();
  setTimeout(tick, 33);
}

async function play() {
  if (mode === 'media') {
    const v = pv();
    if (v.hidden) return;
    v.paused ? v.play() : v.pause();
    return;
  }
  if (!project.clips.length) return;
  if (t >= totalLen() - 0.05) t = 0;
  playing = true;
  setIcon();
  const a = clipAt(t);
  await enter(a.i, a.local, true);
  if (project.music) syncMusic();
  last = performance.now();
  setTimeout(tick, 33);
}

function stop() {
  playing = false;
  pv().pause(); pa().pause();
  setIcon();
}

function setIcon() {
  $('#play-ico').setAttribute('d', playing ? 'M3 2h2.2v8H3zM6.8 2H9v8H6.8z' : 'M3.5 2v8l6.5-4z');
  $('#play').setAttribute('aria-label', playing ? 'Durdur' : 'Oynat');
}

function drawSub() {
  const o = $('#sub-overlay');
  if (mode !== 'project') return (o.textContent = '');
  const cue = project.subs.find((s) => t >= s.start && t < s.end);
  o.textContent = cue?.text || '';
  const H = $('#frame').clientHeight, st = project.subStyle;
  o.style.fontSize = Math.max(9, (st.size / 288) * H) + 'px';
  o.style.color = st.color === '&H0000FFFF' ? '#ffff00' : '#fff';
  const m = (40 / 288) * H;
  o.style.top = o.style.bottom = 'auto';
  o.style.transform = '';
  if (st.pos == 8) o.style.top = m + 'px';
  else if (st.pos == 5) { o.style.top = '50%'; o.style.transform = 'translateY(-50%)'; }
  else o.style.bottom = m + 'px';
}

function drawTime() {
  $('#t-now').textContent = fmtTime(mode === 'media' ? pv().currentTime || 0 : t);
  $('#tl-head').style.left = t * pps + 'px';
  $('#tl-head').hidden = mode !== 'project' || !project.clips.length;
  drawSub();
}

async function setMode(m, id) {
  mode = m;
  previewId = id || null;
  stop();
  $('#media-bar').hidden = m !== 'media';
  if (m === 'media') {
    const rec = media.get(id);
    $('#media-name').textContent = rec?.name || '';
    $('#media-add').textContent = rec?.kind === 'audio' ? 'Müzik olarak ekle' : 'Zaman çizelgesine ekle';
    $('#media-cont').hidden = rec?.kind !== 'video';
    $('#stage-empty').hidden = true;
    const u = await url(id);
    if (rec?.kind === 'image') { pv().hidden = true; pi().src = u; pi().hidden = false; }
    else {
      pi().hidden = true; pv().hidden = false;
      pv().src = u; pv().dataset.src = u; pv().volume = 1;
      $('#t-total').textContent = fmtTime(rec?.dur || 0);
    }
    pv().ontimeupdate = drawTime;
    pv().onplay = pv().onpause = () => { $('#play-ico').setAttribute('d', pv().paused ? 'M3.5 2v8l6.5-4z' : 'M3 2h2.2v8H3zM6.8 2H9v8H6.8z'); };
  } else {
    pv().ontimeupdate = pv().onplay = pv().onpause = null;
    $('#t-total').textContent = fmtTime(totalLen());
    cur = -1;
    const a = clipAt(t);
    $('#stage-empty').hidden = !!a;
    if (a) await enter(a.i, a.local, false);
    else { pv().hidden = true; pi().hidden = true; }
  }
  sizeFrame();
  drawTime();
}

/* ---------- zaman çizelgesi ---------- */

export async function addToTimeline(id) {
  const m = media.get(id);
  if (!m) return;
  if (m.kind === 'audio') {
    project.music = { mediaId: id, vol: project.music?.vol ?? 0.25 };
    pa().src = await url(id);
    changed();
    toast('Müzik eklendi');
    return;
  }
  const c = { id: uid(), mediaId: id, ss: 0, to: m.kind === 'image' ? 3 : Math.max(0.2, m.dur || 3) };
  const at = selClip ? project.clips.findIndex((x) => x.id === selClip) + 1 : project.clips.length;
  project.clips.splice(at, 0, c);
  selClip = c.id;
  changed();
  await setMode('project');
  seek(clipStart(at));
}

function insertIndexAt(x) {
  let a = 0;
  for (let i = 0; i < project.clips.length; i++) {
    const l = clipLen(project.clips[i]);
    if (x < (a + l / 2) * pps) return i;
    a += l;
  }
  return project.clips.length;
}

function draw() {
  const box = $('#tl');
  const total = totalLen();
  pps = box.clientWidth / Math.max(total * 1.04, 8);
  // cetvel
  const step = [1, 2, 5, 10, 15, 30, 60].find((s) => s * pps >= 56) || 120;
  let r = '';
  for (let s = 0; s <= Math.max(total, 8) * 1.04; s += step) r += `<span style="left:${s * pps}px">${s < 60 ? s + 's' : Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0')}</span>`;
  $('#tl-ruler').innerHTML = r;
  // video izi
  const tv = $('#tl-video');
  tv.innerHTML = project.clips.length ? '' : '<div class="empty-tr">Kütüphaneden dosya sürükle ya da çift tıkla</div>';
  let a = 0;
  project.clips.forEach((c, i) => {
    const m = media.get(c.mediaId);
    const l = clipLen(c);
    const d = document.createElement('div');
    d.className = 'clip' + (c.id === selClip ? ' on' : '');
    d.style.left = a * pps + 'px';
    d.style.width = Math.max(4, l * pps - 2) + 'px';
    if (m?.thumb) d.style.backgroundImage = `url(${m.thumb})`;
    d.innerHTML = `<span class="cn">${esc(m?.name || 'Silinmiş dosya')}</span><span class="h l"></span><span class="h r"></span>`;
    d.dataset.i = i;
    clipPointer(d, c, i);
    tv.appendChild(d);
    a += l;
  });
  // altyazı izi
  $('#tl-sub').innerHTML = project.subs.map((s) => `<div class="cue" style="left:${s.start * pps}px;width:${Math.max(2, (s.end - s.start) * pps - 1)}px" title="${esc(s.text)}">${esc(s.text)}</div>`).join('');
  // müzik izi
  const mm = project.music && media.get(project.music.mediaId);
  $('#tl-mus').innerHTML = mm ? `<div class="mbar" style="width:${Math.max(total, 1) * pps}px">${esc(mm.name)}</div>` : '';
  $('#tl-music .tl-lbl').textContent = mm ? 'Müziği kaldır' : 'Müzik';
  $('#tl-info').textContent = project.clips.length ? `${project.clips.length} klip · ${fmtTime(total)}` : '';
  $('#t-total').textContent = fmtTime(mode === 'media' ? media.get(previewId)?.dur || 0 : total);
  const hasSel = !!selClip;
  $('#tl-del').disabled = !hasSel;
  $('#tl-split').disabled = !project.clips.length;
  drawTime();
}

function clipPointer(el, c, i) {
  el.onpointerdown = (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const side = e.target.classList.contains('l') ? 'l' : e.target.classList.contains('r') ? 'r' : null;
    const x0 = e.clientX, o = { ss: c.ss, to: c.to };
    const m = media.get(c.mediaId);
    const maxTo = m?.kind === 'image' ? 60 : m?.dur || c.to;
    let moved = false, target = i;
    selClip = c.id;
    el.setPointerCapture(e.pointerId);
    el.onpointermove = (ev) => {
      const dx = ev.clientX - x0;
      if (!moved && Math.abs(dx) < 4) return;
      moved = true;
      const ds = dx / pps;
      if (side === 'l') { c.ss = Math.max(0, Math.min(o.ss + ds, c.to - 0.2)); draw(); }
      else if (side === 'r') { c.to = Math.min(maxTo, Math.max(o.to + ds, c.ss + 0.2)); draw(); }
      else {
        const box = $('#tl').getBoundingClientRect();
        target = insertIndexAt(ev.clientX - box.left);
        el.style.transform = `translateX(${dx}px)`;
        el.style.zIndex = 5;
        el.style.opacity = 0.85;
        document.querySelectorAll('#tl-video .clip').forEach((n) => n.classList.remove('ins-l', 'ins-r'));
        const n = document.querySelector(`#tl-video .clip[data-i="${target}"]`);
        if (n) n.classList.add('ins-l');
        else document.querySelector(`#tl-video .clip[data-i="${project.clips.length - 1}"]`)?.classList.add('ins-r');
      }
    };
    el.onpointerup = (ev) => {
      el.onpointermove = el.onpointerup = null;
      if (!moved) {
        const box = $('#tl').getBoundingClientRect();
        draw();
        seek((ev.clientX - box.left) / pps);
        return;
      }
      if (!side && target !== i && target !== i + 1) {
        const [x] = project.clips.splice(i, 1);
        project.clips.splice(target > i ? target - 1 : target, 0, x);
      }
      changed();
      seek(side === 'r' ? clipStart(project.clips.indexOf(c)) + clipLen(c) - 0.05 : clipStart(project.clips.indexOf(c)));
    };
  };
}

function scrubFrom(e) {
  const box = $('#tl').getBoundingClientRect();
  const go = (ev) => seek((ev.clientX - box.left) / pps);
  go(e);
  const mv = (ev) => go(ev);
  const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); };
  window.addEventListener('pointermove', mv);
  window.addEventListener('pointerup', up);
}

function split() {
  const a = clipAt(t);
  if (!a) return;
  const c = a.c;
  if (a.local < 0.1 || a.local > clipLen(c) - 0.1) return toast('Kesmek için çizgiyi klibin ortasına getir');
  const cut = c.ss + a.local;
  const c2 = { id: uid(), mediaId: c.mediaId, ss: cut, to: c.to };
  c.to = cut;
  project.clips.splice(a.i + 1, 0, c2);
  selClip = c2.id;
  changed();
}

function removeSel() {
  const i = project.clips.findIndex((c) => c.id === selClip);
  if (i < 0) return;
  project.clips.splice(i, 1);
  selClip = project.clips[Math.min(i, project.clips.length - 1)]?.id || null;
  changed();
  seek(Math.min(t, totalLen()));
}

// sessiz yerleri bulup klipleri parçalara böler
async function removeSilence() {
  const btn = $('#tl-silence'), msg = $('#tl-msg');
  const vids = project.clips.filter((c) => media.get(c.mediaId)?.kind === 'video');
  if (!vids.length) return toast('Zaman çizelgesinde video yok');
  btn.disabled = true;
  const before = totalLen();
  try {
    const out = [];
    for (let k = 0; k < project.clips.length; k++) {
      const c = project.clips[k], m = media.get(c.mediaId);
      if (m?.kind !== 'video') { out.push(c); continue; }
      msg.textContent = `Sessizlikler aranıyor (${k + 1}/${project.clips.length})…`;
      const name = 'sil_' + k + '.mp4';
      await put(name, new Uint8Array(await (await mediaBlob(c.mediaId)).arrayBuffer()));
      const inf = await info(name);
      if (!inf.audio) { await del(name); out.push(c); continue; }
      const len = clipLen(c);
      const log = await probe(['-hide_banner', '-ss', String(c.ss), '-t', String(len), '-i', name, '-vn', '-af', 'silencedetect=n=-35dB:d=0.6', '-f', 'null', '-']);
      await del(name);
      const sil = [];
      let s0 = null;
      for (const line of log.split('\n')) {
        const s = line.match(/silence_start: (-?[\d.]+)/), e = line.match(/silence_end: ([\d.]+)/);
        if (s) s0 = Math.max(0, +s[1]);
        if (e && s0 !== null) { sil.push([s0, +e[1]]); s0 = null; }
      }
      if (s0 !== null) sil.push([s0, len]);
      const pad = 0.12;
      let p = 0;
      const keep = [];
      for (const [x, y] of sil) {
        if (x - p > 0.05) keep.push([Math.max(0, p), Math.min(len, x + pad)]);
        p = Math.max(p, y - pad);
      }
      if (len - p > 0.05) keep.push([p, len]);
      if (!keep.length) continue;
      keep.forEach(([x, y], j) => out.push({ id: j ? uid() : c.id, mediaId: c.mediaId, ss: c.ss + x, to: c.ss + y }));
    }
    project.clips = out;
    changed();
    const saved = before - totalLen();
    msg.textContent = saved > 0.1 ? `${saved.toFixed(1)} sn sessizlik silindi` : 'Silinecek sessizlik bulunamadı';
    if (project.subs.length && saved > 0.1) toast('Altyazıları yeniden oluşturman gerekebilir');
    setTimeout(() => (msg.textContent = ''), 5000);
  } catch (err) {
    console.error(err);
    msg.textContent = 'Hata: ' + err.message.split('\n')[0];
  } finally {
    btn.disabled = false;
  }
}

export function initTimeline() {
  $('#play').onclick = () => (playing ? stop() : play());
  $('#tl-ruler').onpointerdown = scrubFrom;
  $('#tl-sub').onpointerdown = scrubFrom;
  $('#tl-mus').onpointerdown = scrubFrom;
  $('#tl-split').onclick = split;
  $('#tl-del').onclick = removeSel;
  $('#tl-silence').onclick = removeSilence;
  $('#tl-subs').onclick = () => emit('tab', 'sub');
  $('#tl-music').onclick = () => {
    if (project.music) { project.music = null; pa().pause(); changed(); }
    else $('#tl-music-file').click();
  };
  $('#tl-music-file').onchange = async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (f) addToTimeline((await addMedia(f, f.name, 'up', { kind: 'audio' })).id);
  };
  $('#media-add').onclick = () => previewId && addToTimeline(previewId);
  $('#media-back').onclick = () => setMode('project');
  $('#go-start').onclick = () => seek(0);
  $('#go-end').onclick = () => seek(Math.max(0, totalLen() - 0.05));
  $('#media-cont').onclick = () => previewId && emit('continue', previewId);

  const tv = $('#tl-video');
  tv.ondragover = (e) => { if (e.dataTransfer.types.includes('text/editlab-media')) { e.preventDefault(); tv.classList.add('drop'); } };
  tv.ondragleave = () => tv.classList.remove('drop');
  tv.ondrop = async (e) => {
    tv.classList.remove('drop');
    const id = e.dataTransfer.getData('text/editlab-media');
    if (!id) return;
    e.preventDefault();
    const m = media.get(id);
    if (m?.kind === 'audio') return addToTimeline(id);
    const at = insertIndexAt(e.clientX - $('#tl').getBoundingClientRect().left);
    selClip = project.clips[at - 1]?.id || null;
    if (at === 0) { selClip = null; }
    const c = { id: uid(), mediaId: id, ss: 0, to: m.kind === 'image' ? 3 : Math.max(0.2, m.dur || 3) };
    project.clips.splice(at, 0, c);
    selClip = c.id;
    changed();
    await setMode('project');
    seek(clipStart(at));
  };

  window.addEventListener('keydown', (e) => {
    if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || e.target.isContentEditable) return;
    if (e.code === 'Space') { e.preventDefault(); playing ? stop() : play(); }
    else if (e.key === 's' || e.key === 'S') split();
    else if (e.key === 'Delete' || e.key === 'Backspace') removeSel();
    else if (e.key === 'ArrowLeft') seek(t - (e.shiftKey ? 1 : 1 / 30));
    else if (e.key === 'ArrowRight') seek(t + (e.shiftKey ? 1 : 1 / 30));
  });
  new ResizeObserver(() => { draw(); sizeFrame(); }).observe($('#tl'));
  new ResizeObserver(drawSub).observe($('#frame'));

  on('project', () => { draw(); sizeFrame(); });
  on('media', draw);
  on('preview-media', (id) => setMode('media', id));
  on('add-to-timeline', addToTimeline);
  on('seek', seek);

  if (project.music) url(project.music.mediaId).then((u) => (pa().src = u));
  draw();
  setMode('project');
}
