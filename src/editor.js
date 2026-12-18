import { $, setStatus, esc, fmtTime } from './util.js';
import { run, probe, put, get, del, info, onLog, onProgress } from './ff.js';

const clips = []; // {id, file, name, kind, url, dur, ss, to}
let sel = null;
let resultBlob = null;
let sendToSub = null;

const even = (n) => Math.max(2, Math.round(n / 2) * 2);
const ext = (n) => (n.match(/\.[a-z0-9]+$/i)?.[0] || '').toLowerCase();

function metaDur(url) {
  return new Promise((ok) => {
    const v = document.createElement('video');
    v.preload = 'metadata';
    v.onloadedmetadata = () => ok(v.duration || 0);
    v.onerror = () => ok(0);
    v.src = url;
  });
}

function draw() {
  const ul = $('#e-clips');
  ul.innerHTML = clips.length ? '' : '<li class="muted" style="cursor:default">Video veya fotoğraf ekle</li>';
  clips.forEach((c, i) => {
    const li = document.createElement('li');
    if (c === sel) li.className = 'sel';
    const len = c.kind === 'image' ? `foto · ${$('#e-imgdur').value} sn` : `${fmtTime(c.ss)} – ${fmtTime(c.to)}`;
    li.innerHTML = `<span class="muted">${i + 1}</span><span class="nm">${esc(c.name)}</span><span class="meta">${len}</span>
      <button data-a="up" title="Yukarı">↑</button><button data-a="down" title="Aşağı">↓</button><button data-a="rm" title="Kaldır">✕</button>`;
    li.onclick = (e) => {
      const a = e.target.dataset?.a;
      if (a === 'up' && i > 0) [clips[i - 1], clips[i]] = [clips[i], clips[i - 1]];
      else if (a === 'down' && i < clips.length - 1) [clips[i + 1], clips[i]] = [clips[i], clips[i + 1]];
      else if (a === 'rm') { clips.splice(i, 1); if (sel === c) select(null); }
      else select(c);
      draw();
    };
    ul.appendChild(li);
  });
}

function select(c) {
  sel = c;
  const v = $('#e-prev');
  $('#e-result').classList.add('hidden');
  if (!c) { $('#e-trim').classList.add('hidden'); v.removeAttribute('src'); v.removeAttribute('poster'); return; }
  if (c.kind === 'image') {
    v.removeAttribute('src'); v.load(); v.poster = c.url;
    $('#e-trim').classList.add('hidden');
  } else {
    v.removeAttribute('poster'); v.src = c.url;
    $('#e-trim').classList.remove('hidden');
    $('#e-trimname').textContent = c.name;
    $('#e-ss').value = c.ss.toFixed(1);
    $('#e-to').value = c.to.toFixed(1);
  }
}

function target(first) {
  const res = +$('#e-res').value;
  let r = $('#e-ratio').value;
  let ratio;
  if (r === 'orig') ratio = first && first.w && first.h ? first.w / first.h : 9 / 16;
  else { const [a, b] = r.split(':').map(Number); ratio = a / b; }
  return ratio < 1 ? { W: even(res), H: even(res / ratio) } : { W: even(res * ratio), H: even(res) };
}

function fitGraph(W, H) {
  const z = +$('#e-zoom').value;
  const Wz = even(W * z), Hz = even(H * z);
  if ($('#e-fit').value === 'blur') {
    return `split[a][b];[a]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},boxblur=20:2[bg];` +
      `[b]scale=${Wz}:${Hz}:force_original_aspect_ratio=decrease,crop='min(iw,${W})':'min(ih,${H})'[fg];` +
      `[bg][fg]overlay=(W-w)/2:(H-h)/2,setsar=1`;
  }
  return `scale=${Wz}:${Hz}:force_original_aspect_ratio=increase,crop=${W}:${H},setsar=1`;
}

// sessiz olmayan aralıkları bulur
async function keepRanges(inName, ss, len) {
  const db = +$('#e-sildb').value, min = +$('#e-silmin').value;
  const log = await probe(['-hide_banner', '-ss', String(ss), '-t', String(len), '-i', inName, '-vn', '-af', `silencedetect=n=${db}dB:d=${min}`, '-f', 'null', '-']);
  const sil = [];
  let start = null;
  for (const line of log.split('\n')) {
    const s = line.match(/silence_start: (-?[\d.]+)/);
    const e = line.match(/silence_end: ([\d.]+)/);
    if (s) start = Math.max(0, +s[1]);
    if (e && start !== null) { sil.push([start, +e[1]]); start = null; }
  }
  if (start !== null) sil.push([start, len]);
  const keep = [];
  let t = 0;
  const pad = 0.12; // kesimler sert olmasın
  for (const [a, b] of sil) {
    if (a - t > 0.05) keep.push([Math.max(0, t), Math.min(len, a + pad)]);
    t = Math.max(t, b - pad);
  }
  if (len - t > 0.05) keep.push([t, len]);
  return keep;
}

async function render() {
  const st = $('#e-status');
  if (!clips.length) return setStatus(st, 'Önce klip ekle.', 'err');
  $('#e-go').disabled = true;
  $('#e-log').textContent = '';
  $('#e-result').classList.add('hidden');
  const bar = $('#e-bar');
  const N = clips.length + 2;
  let step = 0;
  const setStep = (msg) => { setStatus(st, msg); bar.style.width = (step / N) * 100 + '%'; };
  onLog((m) => { const l = $('#e-log'); l.textContent += m + '\n'; if (l.textContent.length > 60000) l.textContent = l.textContent.slice(-40000); });
  onProgress((p) => { bar.style.width = ((step + p) / N) * 100 + '%'; });

  const tmp = [];
  try {
    setStep('Motor yükleniyor (ilk seferde biraz sürer)…');
    const fps = $('#e-fps').value;
    const imgDur = +$('#e-imgdur').value;

    // hedef ölçü için ilk klibin boyutu
    const first = clips[0];
    const firstIn = 'in_0' + ext(first.name);
    await put(firstIn, first.file); tmp.push(firstIn);
    const fi = await info(firstIn);
    const { W, H } = target(fi);

    const segs = [];
    for (let i = 0; i < clips.length; i++) {
      const c = clips[i];
      step = i;
      setStep(`Klip ${i + 1}/${clips.length} işleniyor: ${c.name}`);
      const inName = 'in_' + i + ext(c.name);
      if (i > 0) { await put(inName, c.file); tmp.push(inName); }
      const out = `seg_${i}.mp4`;
      const enc = ['-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '23', '-pix_fmt', 'yuv420p', '-r', fps,
        '-c:a', 'aac', '-b:a', '128k', '-ar', '44100', '-ac', '2', '-video_track_timescale', '90000', out];

      if (c.kind === 'image') {
        const vf = `${fitGraph(W, H)},zoompan=z='min(1+0.0009*on,1.25)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=${W}x${H}:fps=${fps},format=yuv420p`;
        await run(['-loop', '1', '-framerate', fps, '-t', String(imgDur), '-i', inName,
          '-f', 'lavfi', '-t', String(imgDur), '-i', 'anullsrc=r=44100:cl=stereo',
          '-vf', vf, '-map', '0:v', '-map', '1:a', '-shortest', ...enc]);
      } else {
        const ci = i === 0 ? fi : await info(inName);
        const len = Math.max(0.1, c.to - c.ss);
        let pre = '', apre = '';
        if ($('#e-silence').checked && ci.audio) {
          const keep = await keepRanges(inName, c.ss, len);
          const kept = keep.reduce((s, [a, b]) => s + b - a, 0);
          if (keep.length && kept < len - 0.2) {
            const expr = keep.map(([a, b]) => `between(t,${a.toFixed(3)},${b.toFixed(3)})`).join('+');
            pre = `select='${expr}',setpts=N/FRAME_RATE/TB,`;
            apre = `aselect='${expr}',asetpts=N/SR/TB,`;
            $('#e-log').textContent += `\n[sessizlik] ${c.name}: ${len.toFixed(1)} sn → ${kept.toFixed(1)} sn\n`;
          }
        }
        const vf = `fps=${fps},${pre}${fitGraph(W, H)},format=yuv420p`;
        const args = ['-ss', String(c.ss), '-t', String(len), '-i', inName];
        if (ci.audio) args.push('-vf', vf, '-af', `${apre}aresample=44100`, '-map', '0:v:0', '-map', '0:a:0', ...enc);
        else args.push('-f', 'lavfi', '-t', String(len), '-i', 'anullsrc=r=44100:cl=stereo', '-vf', vf, '-map', '0:v:0', '-map', '1:a', '-shortest', ...enc);
        await run(args);
      }
      segs.push(out); tmp.push(out);
      await del(inName);
    }

    step = clips.length;
    setStep('Klipler birleştiriliyor…');
    const list = segs.map((s) => `file '${s}'`).join('\n');
    await put('list.txt', new TextEncoder().encode(list)); tmp.push('list.txt');
    await run(['-f', 'concat', '-safe', '0', '-i', 'list.txt', '-c', 'copy', 'joined.mp4']); tmp.push('joined.mp4');

    step = clips.length + 1;
    const music = $('#e-music').files[0];
    const cvol = +$('#e-cvol').value, mvol = +$('#e-mvol').value;
    let final = 'joined.mp4';
    if (music) {
      setStep('Müzik ekleniyor…');
      const mName = 'music' + ext(music.name);
      await put(mName, music); tmp.push(mName);
      await run(['-i', 'joined.mp4', '-stream_loop', '-1', '-i', mName, '-filter_complex',
        `[0:a]volume=${cvol}[a0];[1:a]volume=${mvol}[a1];[a0][a1]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[a]`,
        '-map', '0:v', '-map', '[a]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-shortest', 'final.mp4']);
      final = 'final.mp4'; tmp.push(final);
    } else if (cvol !== 1) {
      setStep('Ses ayarlanıyor…');
      await run(['-i', 'joined.mp4', '-af', `volume=${cvol}`, '-c:v', 'copy', '-c:a', 'aac', 'final.mp4']);
      final = 'final.mp4'; tmp.push(final);
    }

    const data = await get(final);
    resultBlob = new Blob([data.buffer], { type: 'video/mp4' });
    const url = URL.createObjectURL(resultBlob);
    sel = null; draw();
    $('#e-trim').classList.add('hidden');
    const v = $('#e-prev'); v.removeAttribute('poster'); v.src = url;
    $('#e-dl').href = url;
    $('#e-result').classList.remove('hidden');
    bar.style.width = '100%';
    setStatus(st, `Hazır ✓  ${W}×${H}, ${fps} fps, ${(resultBlob.size / 1048576).toFixed(1)} MB`, 'ok');
  } catch (err) {
    console.error(err);
    setStatus(st, 'Hata: ' + err.message.split('\n')[0] + ' (ayrıntı: İşlem kaydı)', 'err');
  } finally {
    await del(...tmp);
    onLog(null); onProgress(null);
    $('#e-go').disabled = false;
  }
}

export async function addClip(f) {
  const url = URL.createObjectURL(f);
  const kind = f.type.startsWith('image/') ? 'image' : 'video';
  const dur = kind === 'video' ? await metaDur(url) : 0;
  const c = { id: Math.random(), file: f, name: f.name, kind, url, dur, ss: 0, to: dur };
  clips.push(c);
  select(c);
  draw();
}

export function initEditor(opts) {
  sendToSub = opts.sendToSub;
  draw();
  $('#e-files').onchange = async (e) => {
    const had = clips.length;
    for (const f of e.target.files) {
      const url = URL.createObjectURL(f);
      const kind = f.type.startsWith('image/') ? 'image' : 'video';
      const dur = kind === 'video' ? await metaDur(url) : 0;
      clips.push({ id: Math.random(), file: f, name: f.name, kind, url, dur, ss: 0, to: dur });
    }
    e.target.value = '';
    if (!sel && clips.length > had) select(clips[had]);
    draw();
  };
  $('#e-ss').oninput = () => { if (sel) { sel.ss = Math.max(0, Math.min(+$('#e-ss').value || 0, sel.to - 0.1)); draw(); } };
  $('#e-to').oninput = () => { if (sel) { sel.to = Math.min(sel.dur || 1e9, Math.max(+$('#e-to').value || 0, sel.ss + 0.1)); draw(); } };
  $('#e-setss').onclick = () => { if (sel) { sel.ss = +$('#e-prev').currentTime.toFixed(1); $('#e-ss').value = sel.ss; draw(); } };
  $('#e-setto').onclick = () => { if (sel) { sel.to = +$('#e-prev').currentTime.toFixed(1); $('#e-to').value = sel.to; draw(); } };
  $('#e-zoom').oninput = () => ($('#e-zoomv').textContent = (+$('#e-zoom').value).toFixed(2) + '×');
  $('#e-mvol').oninput = () => ($('#e-mvolv').textContent = Math.round($('#e-mvol').value * 100) + '%');
  $('#e-cvol').oninput = () => ($('#e-cvolv').textContent = Math.round($('#e-cvol').value * 100) + '%');
  $('#e-imgdur').oninput = draw;
  const silOpts = () => $('#e-silopts').classList.toggle('hidden', !$('#e-silence').checked);
  $('#e-silence').onchange = silOpts; silOpts();
  $('#e-go').onclick = render;
  $('#e-tosub').onclick = () => resultBlob && sendToSub(resultBlob, 'edit-sonucu.mp4');
}
