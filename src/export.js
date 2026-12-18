import { $, setStatus } from './util.js';
import { project, PRESETS, changed, on, clipLen } from './state.js';
import { media, mediaBlob, addMedia } from './library.js';
import { run, put, get, del, info, onLog, onProgress } from './ff.js';
import { toSrt, subStyle } from './subtitles.js';

const even = (n) => Math.max(2, Math.round(n / 2) * 2);
let busy = false;

function fitGraph(W, H) {
  if (project.out.fit === 'blur') {
    return `split[a][b];[a]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},boxblur=20:2[bg];` +
      `[b]scale=${W}:${H}:force_original_aspect_ratio=decrease[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2,setsar=1`;
  }
  return `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},setsar=1`;
}

function drawPresets() {
  const box = $('#x-presets');
  box.innerHTML = '';
  for (const [k, p] of Object.entries(PRESETS)) {
    const b = document.createElement('button');
    b.className = k === project.out.preset ? 'on' : '';
    b.innerHTML = `<span>${p.name}</span><span>${p.W} × ${p.H}</span>`;
    b.onclick = () => { project.out.preset = k; changed(); drawPresets(); };
    box.appendChild(b);
  }
}

async function render() {
  if (busy) return;
  const st = $('#x-status'), bar = $('#x-bar');
  if (!project.clips.length) return setStatus(st, 'Zaman çizelgesi boş.', 'err');
  busy = true;
  $('#x-go').disabled = true;
  $('#x-dl').hidden = true;
  $('#x-log').textContent = '';
  const p = PRESETS[project.out.preset];
  const W = even(p.W), H = even(p.H), fps = $('#x-fps').value;
  const N = project.clips.length + 2 + (project.subs.length ? 1 : 0);
  let step = 0;
  const set = (msg) => { setStatus(st, msg); bar.style.width = (step / N) * 100 + '%'; };
  onLog((m) => { const l = $('#x-log'); l.textContent += m + '\n'; if (l.textContent.length > 60000) l.textContent = l.textContent.slice(-40000); });
  onProgress((x) => (bar.style.width = ((step + x) / N) * 100 + '%'));
  const tmp = [];
  const t0 = Date.now();
  try {
    set('Hazırlanıyor…');
    const segs = [];
    const written = new Map();
    for (let i = 0; i < project.clips.length; i++) {
      step = i;
      const c = project.clips[i], m = media.get(c.mediaId);
      if (!m) continue;
      set(`Klip ${i + 1}/${project.clips.length} işleniyor`);
      const ext = m.name.match(/\.[a-z0-9]+$/i)?.[0]?.toLowerCase() || (m.kind === 'image' ? '.png' : '.mp4');
      let inName = written.get(c.mediaId);
      if (!inName) {
        inName = 'src_' + written.size + ext;
        await put(inName, new Uint8Array(await (await mediaBlob(c.mediaId)).arrayBuffer()));
        written.set(c.mediaId, inName); tmp.push(inName);
      }
      const out = `seg_${i}.mp4`, len = clipLen(c);
      const enc = ['-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '21', '-pix_fmt', 'yuv420p', '-r', fps,
        '-c:a', 'aac', '-b:a', '160k', '-ar', '44100', '-ac', '2', '-video_track_timescale', '90000', out];
      if (m.kind === 'image') {
        const vf = `${fitGraph(W, H)},zoompan=z='min(1+0.0009*on,1.25)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=${W}x${H}:fps=${fps},format=yuv420p`;
        await run(['-loop', '1', '-framerate', fps, '-t', String(len), '-i', inName, '-f', 'lavfi', '-t', String(len), '-i', 'anullsrc=r=44100:cl=stereo',
          '-vf', vf, '-map', '0:v', '-map', '1:a', '-shortest', ...enc]);
      } else {
        const ci = await info(inName);
        const vf = `fps=${fps},${fitGraph(W, H)},format=yuv420p`;
        const args = ['-ss', String(c.ss), '-t', String(len), '-i', inName];
        if (ci.audio) args.push('-vf', vf, '-af', 'aresample=44100', '-map', '0:v:0', '-map', '0:a:0', ...enc);
        else args.push('-f', 'lavfi', '-t', String(len), '-i', 'anullsrc=r=44100:cl=stereo', '-vf', vf, '-map', '0:v:0', '-map', '1:a', '-shortest', ...enc);
        await run(args);
      }
      segs.push(out); tmp.push(out);
    }

    step = project.clips.length;
    set('Klipler birleştiriliyor…');
    await put('list.txt', new TextEncoder().encode(segs.map((s) => `file '${s}'`).join('\n'))); tmp.push('list.txt');
    await run(['-f', 'concat', '-safe', '0', '-i', 'list.txt', '-c', 'copy', 'joined.mp4']); tmp.push('joined.mp4');

    step++;
    let final = 'joined.mp4';
    const cvol = project.cvol, mus = project.music && media.get(project.music.mediaId);
    if (mus) {
      set('Müzik ekleniyor…');
      const mName = 'music' + (mus.name.match(/\.[a-z0-9]+$/i)?.[0] || '.mp3');
      await put(mName, new Uint8Array(await (await mediaBlob(mus.id)).arrayBuffer())); tmp.push(mName);
      await run(['-i', 'joined.mp4', '-stream_loop', '-1', '-i', mName, '-filter_complex',
        `[0:a]volume=${cvol}[a0];[1:a]volume=${project.music.vol ?? 0.25}[a1];[a0][a1]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[a]`,
        '-map', '0:v', '-map', '[a]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-shortest', 'mixed.mp4']);
      final = 'mixed.mp4'; tmp.push(final);
    } else if (cvol !== 1) {
      set('Ses ayarlanıyor…');
      await run(['-i', 'joined.mp4', '-af', `volume=${cvol}`, '-c:v', 'copy', '-c:a', 'aac', 'mixed.mp4']);
      final = 'mixed.mp4'; tmp.push(final);
    }

    if (project.subs.length) {
      step++;
      set('Altyazı ekleniyor…');
      await put('subs.srt', new TextEncoder().encode(toSrt())); tmp.push('subs.srt');
      await run(['-i', final, '-vf', `subtitles=subs.srt:fontsdir=/fonts:force_style='${subStyle()}'`, '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '21', '-pix_fmt', 'yuv420p', '-c:a', 'copy', 'subbed.mp4']);
      final = 'subbed.mp4'; tmp.push(final);
    }

    const data = await get(final);
    const blob = new Blob([data.buffer], { type: 'video/mp4' });
    const name = (project.name || 'editlab').replace(/[\\/:*?"<>|]/g, '') + '.mp4';
    await addMedia(blob, name, 'exp');
    const a = $('#x-dl');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.hidden = false;
    a.click();
    bar.style.width = '100%';
    setStatus(st, `Hazır. ${W}×${H}, ${(blob.size / 1048576).toFixed(1)} MB, ${Math.round((Date.now() - t0) / 1000)} sn sürdü. Kütüphaneye de eklendi.`, 'ok');
  } catch (err) {
    console.error(err);
    setStatus(st, 'Hata: ' + err.message.split('\n')[0] + ' (ayrıntı: işlem kaydı)', 'err');
  } finally {
    await del(...tmp);
    onLog(null); onProgress(null);
    busy = false;
    $('#x-go').disabled = false;
  }
}

export function initExport() {
  drawPresets();
  $('#x-fit').value = project.out.fit;
  $('#x-fit').onchange = () => { project.out.fit = $('#x-fit').value; changed(); };
  const vols = () => {
    $('#x-cvol').value = project.cvol;
    $('#x-mvol').value = project.music?.vol ?? 0.25;
    $('#x-cvolv').textContent = Math.round(project.cvol * 100) + '%';
    $('#x-mvolv').textContent = project.music ? Math.round((project.music.vol ?? 0.25) * 100) + '%' : 'müzik yok';
    $('#x-mvol').disabled = !project.music;
  };
  $('#x-cvol').oninput = () => { project.cvol = +$('#x-cvol').value; changed(); };
  $('#x-mvol').oninput = () => { if (project.music) { project.music.vol = +$('#x-mvol').value; changed(); } };
  $('#x-go').onclick = render;
  on('project', vols);
  vols();
}
