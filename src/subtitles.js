import { $, esc, fmtTime, setStatus } from './util.js';
import { project, changed, on, emit, clipLen } from './state.js';
import { media, mediaBlob } from './library.js';
import { run, put, get, del, info } from './ff.js';

let worker = null;

function drawList() {
  const ol = $('#s-list');
  ol.innerHTML = '';
  project.subs.forEach((s, i) => {
    const li = document.createElement('li');
    li.innerHTML = `<span class="t" title="Bu ana git">${fmtTime(s.start)}</span><span contenteditable="true" spellcheck="false">${esc(s.text)}</span>`;
    li.querySelector('.t').onclick = () => emit('seek', s.start + 0.01);
    li.querySelector('[contenteditable]').oninput = (e) => { project.subs[i].text = e.target.textContent.trim(); changed(); };
    ol.appendChild(li);
  });
  $('#s-srt').disabled = $('#s-clear').disabled = !project.subs.length;
}

// cümleleri kelime sayısına göre böler, süreyi harf sayısına göre paylaştırır
function regroup(chunks, perLine) {
  const out = [];
  for (const c of chunks) {
    const t = c.text.trim();
    if (!t) continue;
    const a = c.timestamp[0], b = c.timestamp[1] ?? a + Math.max(1, t.length / 15);
    const words = t.split(/\s+/);
    if (!perLine || words.length <= perLine) { out.push({ start: a, end: b, text: t }); continue; }
    const total = words.reduce((s, w) => s + w.length + 1, 0);
    let pos = 0;
    for (let i = 0; i < words.length; i += perLine) {
      const g = words.slice(i, i + perLine);
      const len = g.reduce((s, w) => s + w.length + 1, 0);
      out.push({ start: a + ((b - a) * pos) / total, end: a + ((b - a) * (pos + len)) / total, text: g.join(' ') });
      pos += len;
    }
  }
  return out;
}

export function toSrt(subs = project.subs) {
  return subs.filter((s) => s.text).map((s, i) => `${i + 1}\n${fmtTime(s.start, true)} --> ${fmtTime(Math.max(s.end, s.start + 0.3), true)}\n${s.text}\n`).join('\n');
}

export function subStyle() {
  const st = project.subStyle;
  return `FontName=DejaVu Sans,Bold=1,FontSize=${st.size},PrimaryColour=${st.color},OutlineColour=&H00000000,BorderStyle=1,Outline=2,Shadow=0,Alignment=${st.pos},MarginV=40`;
}

// zaman çizelgesinin sesini tek parça halinde çıkarır (16 kHz mono)
async function timelineAudio(st) {
  const parts = [];
  const written = new Set();
  for (let i = 0; i < project.clips.length; i++) {
    const c = project.clips[i], m = media.get(c.mediaId), len = clipLen(c);
    setStatus(st, `Ses ayıklanıyor (${i + 1}/${project.clips.length})…`);
    let pcm = null;
    if (m?.kind === 'video') {
      const name = 'sa_' + c.mediaId + '.mp4';
      if (!written.has(name)) { await put(name, new Uint8Array(await (await mediaBlob(c.mediaId)).arrayBuffer())); written.add(name); }
      if ((await info(name)).audio) {
        await run(['-ss', String(c.ss), '-t', String(len), '-i', name, '-vn', '-ac', '1', '-ar', '16000', '-f', 'f32le', 'sa.pcm']);
        const d = await get('sa.pcm');
        pcm = new Float32Array(d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength));
        await del('sa.pcm');
      }
    }
    const want = Math.round(len * 16000);
    const seg = new Float32Array(want);
    if (pcm) seg.set(pcm.subarray(0, want));
    parts.push(seg);
  }
  await del(...written);
  const out = new Float32Array(parts.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

async function transcribe() {
  const st = $('#s-status'), bar = $('#s-bar');
  if (!project.clips.length) return setStatus(st, 'Önce zaman çizelgesine video ekle.', 'err');
  if (!project.clips.some((c) => media.get(c.mediaId)?.kind === 'video')) return setStatus(st, 'Zaman çizelgesinde konuşma olan video yok.', 'err');
  $('#s-go').disabled = true;
  try {
    bar.style.width = '5%';
    const audio = await timelineAudio(st);
    worker ??= new Worker(new URL('./whisper.worker.js', import.meta.url), { type: 'module' });
    const chunks = await new Promise((ok, no) => {
      worker.onmessage = ({ data }) => {
        if (data.type === 'load') { setStatus(st, 'Model indiriliyor (bir kere)… ' + Math.round(data.progress * 100) + '%'); bar.style.width = 5 + data.progress * 45 + '%'; }
        else if (data.type === 'ready') { setStatus(st, 'Yazıya dökülüyor…'); bar.style.width = '55%'; }
        else if (data.type === 'status') setStatus(st, data.msg);
        else if (data.type === 'done') ok(data.chunks);
        else if (data.type === 'error') no(new Error(data.msg));
      };
      worker.postMessage({ audio, model: $('#s-model').value }, [audio.buffer]);
    });
    project.subs = regroup(chunks, project.subStyle.words);
    changed();
    bar.style.width = '100%';
    setStatus(st, project.subs.length ? `${project.subs.length} satır hazır. Yanlış kelimelere tıklayıp düzeltebilirsin.` : 'Konuşma bulunamadı.', project.subs.length ? 'ok' : 'err');
  } catch (err) {
    console.error(err);
    setStatus(st, 'Hata: ' + err.message.split('\n')[0], 'err');
  } finally {
    $('#s-go').disabled = false;
    setTimeout(() => (bar.style.width = '0'), 1500);
  }
}

export function initSubtitles() {
  const st = project.subStyle;
  const bind = (id, key, num) => {
    $(id).value = String(st[key]);
    $(id).onchange = () => { st[key] = num ? +$(id).value : $(id).value; changed(); };
  };
  bind('#s-words', 'words', true);
  bind('#s-size', 'size', true);
  bind('#s-pos', 'pos', true);
  bind('#s-color', 'color', false);
  $('#s-go').onclick = transcribe;
  $('#s-clear').onclick = () => { if (confirm('Tüm altyazılar silinsin mi?')) { project.subs = []; changed(); } };
  $('#s-srt').onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([toSrt()], { type: 'text/plain' }));
    a.download = (project.name || 'altyazi') + '.srt';
    a.click();
  };
  let n = -1;
  on('project', () => { if (n !== project.subs.length || document.activeElement?.isContentEditable !== true) { n = project.subs.length; if (!document.activeElement?.isContentEditable) drawList(); } });
  drawList();
}
