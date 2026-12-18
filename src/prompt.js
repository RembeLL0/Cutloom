import { $, copy, setStatus, esc, settings } from './util.js';

let images = []; // {name, mime, b64, url}

const SYSTEM = `You are an expert prompt writer for AI video and image generators (Kling, Seedance, MiniMax/Hailuo, Veo, Runway, Midjourney-style image models).
The user is a Turkish social media content team making short promotional videos for small businesses (cafes, shops, restaurants, gyms etc.).
They describe what they want in Turkish and may attach reference photos. Your job:
1. Look carefully at the attached images (if any): describe subject, materials, colors, setting precisely so the generator keeps them consistent.
2. Write ONE production-ready English prompt. Structure: subject & action -> setting -> camera movement & lens -> lighting & color grade -> mood/style -> technical quality cues. Be concrete and visual, 60-120 words, no bullet points, no brand names unless the user gave them.
3. For image-to-video: describe only motion and camera relative to the given image; do not re-describe things that would change the image.
4. Write a short negative prompt (things to avoid: distortions, extra fingers, warped text, flicker, etc. tailored to the scene).
5. Explain in Turkish, in 1-2 short sentences, what the prompt will produce, and give 2 short Turkish tips for better results.
Respond ONLY as JSON: {"prompt": "...", "negative": "...", "aciklama": "...", "ipuclari": ["...", "..."]}`;

function brief() {
  const v = (id) => $(id).value;
  return `Türkçe açıklama: ${v('#p-desc').trim()}
Üretim türü: ${$('#p-mode').selectedOptions[0].text} (${v('#p-mode')})
Süre: ${v('#p-dur')}
Oran: ${v('#p-ratio')}
Tarz: ${v('#p-style')}
Kamera: ${v('#p-cam')}
Işık: ${v('#p-light')}
Ekli referans görsel sayısı: ${images.length}`;
}

function render(r) {
  $('#p-out').className = '';
  $('#p-out').innerHTML = `
    <div class="out-block"><h4>İngilizce prompt <button class="ghost" data-c="prompt">Kopyala</button></h4><p>${esc(r.prompt)}</p></div>
    <div class="out-block"><h4>Negatif prompt <button class="ghost" data-c="negative">Kopyala</button></h4><p>${esc(r.negative || '-')}</p></div>
    <div class="out-block"><h4>Ne çıkacak?</h4><p>${esc(r.aciklama || '')}</p></div>
    ${r.ipuclari?.length ? `<div class="out-block"><h4>İpuçları</h4><p>${r.ipuclari.map((t) => '• ' + esc(t)).join('\n')}</p></div>` : ''}`;
  $('#p-out').querySelectorAll('[data-c]').forEach((b) => (b.onclick = () => copy(r[b.dataset.c])));
}

function loadHist() { return JSON.parse(localStorage.getItem('el_hist') || '[]'); }
function drawHist() {
  const h = loadHist();
  $('#p-hist').innerHTML = h.length ? '' : '<li class="muted">Henüz yok</li>';
  h.forEach((it) => {
    const li = document.createElement('li');
    li.textContent = it.desc || it.r.prompt;
    li.title = it.r.prompt;
    li.onclick = () => render(it.r);
    $('#p-hist').appendChild(li);
  });
}

async function callGemini() {
  const parts = [{ text: brief() }];
  images.forEach((im) => parts.push({ inline_data: { mime_type: im.mime, data: im.b64 } }));
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(settings.model)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': settings.key },
    body: JSON.stringify({
      system_instruction: { parts: [{ text: SYSTEM }] },
      contents: [{ role: 'user', parts }],
      generationConfig: { responseMimeType: 'application/json', temperature: 0.8 },
    }),
  });
  const j = await res.json();
  if (!res.ok) throw new Error(j.error?.message || res.statusText);
  const txt = j.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
  return JSON.parse(txt.replace(/^```json|```$/g, '').trim());
}

export async function testKey() {
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(settings.model)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': settings.key },
    body: JSON.stringify({ contents: [{ parts: [{ text: 'Sadece "tamam" yaz.' }] }] }),
  });
  const j = await res.json();
  if (!res.ok) throw new Error(j.error?.message || res.statusText);
  return true;
}

export function initPrompt() {
  drawHist();
  $('#p-imgs').onchange = async (e) => {
    images = [];
    $('#p-thumbs').innerHTML = '';
    for (const f of [...e.target.files].slice(0, 4)) {
      const b64 = await shrink(f);
      images.push({ name: f.name, mime: 'image/jpeg', b64 });
      const img = new Image();
      img.src = 'data:image/jpeg;base64,' + b64;
      $('#p-thumbs').appendChild(img);
    }
  };

  $('#p-go').onclick = async () => {
    const st = $('#p-status');
    if (!$('#p-desc').value.trim()) return setStatus(st, 'Önce ne istediğini yaz.', 'err');
    if (!settings.key) return setStatus(st, 'Gemini anahtarı yok. Ayarlar sekmesinden ekle ya da “ChatGPT için kopyala”yı kullan.', 'err');
    setStatus(st, 'Yazıyor…');
    $('#p-go').disabled = true;
    try {
      const r = await callGemini();
      render(r);
      const h = loadHist();
      h.unshift({ desc: $('#p-desc').value.trim(), r, t: Date.now() });
      localStorage.setItem('el_hist', JSON.stringify(h.slice(0, 30)));
      drawHist();
      setStatus(st, 'Hazır ✓', 'ok');
    } catch (err) {
      setStatus(st, 'Hata: ' + err.message, 'err');
    } finally {
      $('#p-go').disabled = false;
    }
  };

  $('#p-gpt').onclick = () => {
    const extra = images.length ? `\n\n(Referans görselleri de bu mesaja ekliyorum, onlara bakarak yaz.)` : '';
    copy(`${SYSTEM.replace('Respond ONLY as JSON: {"prompt": "...", "negative": "...", "aciklama": "...", "ipuclari": ["...", "..."]}', 'Answer with: English prompt, negative prompt, then a short Turkish explanation and tips.')}\n\n---\n${brief()}${extra}`);
    setStatus($('#p-status'), 'Kopyalandı. ChatGPT’ye yapıştır' + (images.length ? ', görselleri de ekle.' : '.'), 'ok');
  };
}

// görseli 1024px'e küçültüp base64 JPEG yapar (ücretsiz kotayı az yer)
function shrink(file) {
  return new Promise((ok, no) => {
    const img = new Image();
    img.onload = () => {
      const s = Math.min(1, 1024 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      ok(c.toDataURL('image/jpeg', 0.85).split(',')[1]);
    };
    img.onerror = no;
    img.src = URL.createObjectURL(file);
  });
}
