import { $, esc } from './util.js';
import { dbAll, dbGet, dbPut, dbDel } from './db.js';
import { emit, on, uid, project, changed } from './state.js';

export const media = new Map(); // id -> kayıt
const urls = new Map();
let filter = 'all';
let selected = null;

export function mediaUrl(id) {
  if (!urls.has(id)) urls.set(id, dbGet('blobs', id).then((b) => (b ? URL.createObjectURL(b) : '')));
  return urls.get(id);
}
export const mediaBlob = (id) => dbGet('blobs', id);

function kindOf(f) {
  if (f.type.startsWith('image/')) return 'image';
  if (f.type.startsWith('audio/') || /\.(mp3|wav|m4a|ogg|aac|flac)$/i.test(f.name)) return 'audio';
  return 'video';
}

// küçük resim: videonun ilk karesi ya da fotoğrafın küçültülmüşü
function thumbOf(url, kind) {
  return new Promise((ok) => {
    const draw = (el, w, h) => {
      const c = document.createElement('canvas');
      const s = 240 / Math.max(w, h);
      c.width = Math.round(w * s); c.height = Math.round(h * s);
      c.getContext('2d').drawImage(el, 0, 0, c.width, c.height);
      ok(c.toDataURL('image/jpeg', 0.75));
    };
    if (kind === 'image') {
      const i = new Image();
      i.onload = () => draw(i, i.naturalWidth, i.naturalHeight);
      i.onerror = () => ok('');
      i.src = url;
    } else if (kind === 'video') {
      const v = document.createElement('video');
      v.muted = true; v.preload = 'auto';
      v.onloadeddata = () => { v.currentTime = Math.min(0.2, (v.duration || 1) / 2); };
      v.onseeked = () => draw(v, v.videoWidth, v.videoHeight);
      v.onerror = () => ok('');
      v.src = url;
    } else ok('');
  });
}

function meta(url, kind) {
  return new Promise((ok) => {
    if (kind === 'image') {
      const i = new Image();
      i.onload = () => ok({ dur: 0, w: i.naturalWidth, h: i.naturalHeight });
      i.onerror = () => ok({ dur: 0 });
      i.src = url;
      return;
    }
    const v = document.createElement(kind === 'audio' ? 'audio' : 'video');
    v.preload = 'metadata';
    v.onloadedmetadata = () => ok({ dur: v.duration || 0, w: v.videoWidth || 0, h: v.videoHeight || 0 });
    v.onerror = () => ok({ dur: 0 });
    v.src = url;
  });
}

export async function addMedia(blob, name, src = 'up', extra = {}) {
  const kind = extra.kind || kindOf(blob);
  const id = uid();
  const url = URL.createObjectURL(blob);
  urls.set(id, Promise.resolve(url));
  const [m, thumb] = await Promise.all([meta(url, kind), thumbOf(url, kind)]);
  const rec = { id, name, kind, src, created: Date.now(), thumb, ...m, ...extra, kind };
  await dbPut('blobs', blob, id);
  await dbPut('media', rec);
  media.set(id, rec);
  emit('media');
  return rec;
}

export async function removeMedia(id) {
  const used = project.clips.some((c) => c.mediaId === id) || project.music?.mediaId === id;
  if (used && !confirm('Bu dosya zaman çizelgesinde kullanılıyor. Oradan da çıkarılsın mı?')) return;
  project.clips = project.clips.filter((c) => c.mediaId !== id);
  if (project.music?.mediaId === id) project.music = null;
  if (used) changed();
  media.delete(id);
  await dbDel('media', id);
  await dbDel('blobs', id);
  if (selected === id) selected = null;
  emit('media');
}

export function selectMedia(id) {
  selected = id;
  draw();
  emit('preview-media', id);
}

function draw() {
  const grid = $('#lib-grid');
  const list = [...media.values()].filter((m) => filter === 'all' || (filter === 'gen' ? m.src === 'gen' : m.src !== 'gen')).sort((a, b) => b.created - a.created);
  if (!list.length) {
    grid.innerHTML = `<p class="empty">${filter === 'gen' ? 'Ürettiğin videolar burada görünür.' : 'Video, fotoğraf ya da müzik eklemek için + düğmesine bas ya da dosyaları buraya bırak.'}</p>`;
    return;
  }
  grid.innerHTML = '';
  for (const m of list) {
    const b = document.createElement('button');
    b.className = 'tile' + (m.id === selected ? ' on' : '');
    b.draggable = true;
    b.title = m.name;
    const dur = m.kind === 'image' ? '' : fmt(m.dur);
    b.innerHTML = `<span class="th" style="${m.thumb ? `background-image:url(${m.thumb})` : ''}">
        ${m.kind === 'audio' ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18V5l11-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zm11-2a3 3 0 1 1-6 0 3 3 0 0 1 6 0z" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>' : ''}
        ${dur ? `<span class="dur">${dur}</span>` : ''}
        <span class="x" role="button" aria-label="Sil" data-x>×</span></span>
      <span class="nm">${esc(m.name)}</span>`;
    b.onclick = (e) => (e.target.dataset.x !== undefined ? removeMedia(m.id) : selectMedia(m.id));
    b.ondblclick = () => emit('add-to-timeline', m.id);
    b.ondragstart = (e) => { e.dataTransfer.setData('text/editlab-media', m.id); e.dataTransfer.effectAllowed = 'copy'; };
    grid.appendChild(b);
  }
}

const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export async function importFiles(files) {
  let last = null;
  for (const f of files) last = await addMedia(f, f.name, 'up');
  if (last) selectMedia(last.id);
  return last;
}

export async function initLibrary() {
  for (const m of await dbAll('media')) media.set(m.id, m);
  document.querySelectorAll('#lib-filters button').forEach((b) => (b.onclick = () => {
    filter = b.dataset.f;
    document.querySelectorAll('#lib-filters button').forEach((x) => x.classList.toggle('on', x === b));
    draw();
  }));
  $('#lib-add').onclick = () => $('#lib-file').click();
  $('#lib-file').onchange = async (e) => { await importFiles([...e.target.files]); e.target.value = ''; };
  const pane = $('#library');
  pane.ondragover = (e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); pane.classList.add('drop'); } };
  pane.ondragleave = () => pane.classList.remove('drop');
  pane.ondrop = (e) => { pane.classList.remove('drop'); if (e.dataTransfer.files.length) { e.preventDefault(); importFiles([...e.dataTransfer.files]); } };
  on('media', draw);
  draw();
}
