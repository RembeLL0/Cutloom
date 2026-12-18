import { $, setStatus, fmtTime, esc } from './util.js';
import { run, put, get, del, info, onProgress } from './ff.js';

let src = null; // {blob, name}
let subs = []; // {start, end, text}
let worker = null;

export function setSource(blob, name) {
  src = { blob, name };
  $('#s-src').textContent = 'Kaynak: ' + name;
  subs = [];
  drawList();
  $('#s-burn').disabled = $('#s-srt').disabled = true;
  $('#s-result').classList.add('hidden');
  const v = $('#s-prev');
  v.src = URL.createObjectURL(blob);
  v.classList.remove('hidden');
}

function drawList() {
  const ol = $('#s-list');
  ol.innerHTML = subs.length ? '' : '<li class="muted">Henüz altyazı yok</li>';
  subs.forEach((s, i) => {
    const li = document.createElement('li');
    li.innerHTML = `<span class="t" title="Bu ana git">${fmtTime(s.start)}</span><span contenteditable="true" spellcheck="false">${esc(s.text)}</span>`;
    li.querySelector('.t').onclick = () => { const v = $('#s-prev'); v.currentTime = s.start; v.play(); };
    li.querySelector('[contenteditable]').oninput = (e) => (subs[i].text = e.target.textContent.trim());
    ol.appendChild(li);
  });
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

function toSrt() {
  return subs.filter((s) => s.text).map((s, i) => `${i + 1}\n${fmtTime(s.start, true)} --> ${fmtTime(Math.max(s.end, s.start + 0.3), true)}\n${s.text}\n`).join('\n');
}

async function transcribe() {
  const st = $('#s-status'), bar = $('#s-bar');
  if (!src) return setStatus(st, 'Önce dosya seç ya da Edit sonucunu gönder.', 'err');
  $('#s-go').disabled = true;
  try {
    setStatus(st, 'Ses ayıklanıyor…');
    bar.style.width = '5%';
    const name = 'sub_in' + (src.name.match(/\.[a-z0-9]+$/i)?.[0] || '.mp4');
    await put(name, src.blob);
    await run(['-i', name, '-vn', '-ac', '1', '-ar', '16000', '-f', 'f32le', 'sub.pcm']);
    const pcm = await get('sub.pcm');
    await del(name, 'sub.pcm');
    const audio = new Float32Array(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.byteLength));

    worker ??= new Worker(new URL('./whisper.worker.js', import.meta.url), { type: 'module' });
    const perLine = +$('#s-words').value;
    const chunks = await new Promise((ok, no) => {
      worker.onmessage = ({ data }) => {
        if (data.type === 'load') { setStatus(st, 'Model indiriliyor (bir kere)… ' + Math.round(data.progress * 100) + '%'); bar.style.width = 5 + data.progress * 45 + '%'; }
        else if (data.type === 'ready') { setStatus(st, `Model hazır (${data.gpu ? 'ekran kartı' : 'işlemci'}). Yazıya dökülüyor…`); bar.style.width = '55%'; }
        else if (data.type === 'status') setStatus(st, data.msg);
        else if (data.type === 'done') ok(data.chunks);
        else if (data.type === 'error') no(new Error(data.msg));
      };
      worker.postMessage({ audio, model: $('#s-model').value }, [audio.buffer]);
    });
    subs = regroup(chunks, perLine);
    drawList();
    bar.style.width = '100%';
    $('#s-burn').disabled = $('#s-srt').disabled = !subs.length;
    setStatus(st, subs.length ? `${subs.length} satır hazır ✓ Yanlış kelimeleri sağdan düzeltebilirsin.` : 'Konuşma bulunamadı.', subs.length ? 'ok' : 'err');
  } catch (err) {
    console.error(err);
    setStatus(st, 'Hata: ' + err.message, 'err');
  } finally {
    $('#s-go').disabled = false;
  }
}

async function burn() {
  const st = $('#s-status'), bar = $('#s-bar');
  $('#s-burn').disabled = true;
  try {
    setStatus(st, 'Altyazı videoya yakılıyor…');
    onProgress((p) => (bar.style.width = p * 100 + '%'));
    const name = 'burn_in' + (src.name.match(/\.[a-z0-9]+$/i)?.[0] || '.mp4');
    await put(name, src.blob);
    if (!(await info(name)).video) {
      await del(name);
      throw new Error('Bu dosyada görüntü yok, sadece ses var. Altyazıyı “SRT indir” ile alabilirsin.');
    }
    await put('subs.srt', new TextEncoder().encode(toSrt()));
    const style = `FontName=DejaVu Sans,Bold=1,FontSize=${$('#s-size').value},PrimaryColour=${$('#s-color').value},OutlineColour=&H00000000,BorderStyle=1,Outline=2,Shadow=0,Alignment=${$('#s-pos').value},MarginV=40`;
    await run(['-i', name, '-vf', `subtitles=subs.srt:fontsdir=/fonts:force_style='${style}'`, '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '22', '-pix_fmt', 'yuv420p', '-c:a', 'copy', 'subbed.mp4']);
    const data = await get('subbed.mp4');
    await del(name, 'subs.srt', 'subbed.mp4');
    const url = URL.createObjectURL(new Blob([data.buffer], { type: 'video/mp4' }));
    $('#s-prev').src = url;
    $('#s-dl').href = url;
    $('#s-result').classList.remove('hidden');
    setStatus(st, 'Hazır ✓', 'ok');
  } catch (err) {
    console.error(err);
    setStatus(st, 'Hata: ' + err.message.split('\n')[0], 'err');
  } finally {
    onProgress(null);
    $('#s-burn').disabled = false;
  }
}

export function initSubtitle() {
  drawList();
  $('#s-file').onchange = (e) => { const f = e.target.files[0]; if (f) setSource(f, f.name); };
  $('#s-go').onclick = transcribe;
  $('#s-burn').onclick = burn;
  $('#s-srt').onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([toSrt()], { type: 'text/plain' }));
    a.download = (src?.name.replace(/\.[^.]+$/, '') || 'altyazi') + '.srt';
    a.click();
  };
}
