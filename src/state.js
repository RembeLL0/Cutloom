import { dbGet, dbPut } from './db.js';

const bus = new EventTarget();
export const emit = (name, detail) => bus.dispatchEvent(new CustomEvent(name, { detail }));
export const on = (name, fn) => bus.addEventListener(name, (e) => fn(e.detail));

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

// Proje: zaman çizelgesi, müzik, altyazı ve dışa aktarma ayarları
export const project = {
  name: 'Yeni proje',
  clips: [], // {id, mediaId, ss, to}
  music: null, // {mediaId, vol}
  cvol: 1,
  subs: [], // {start, end, text}
  subStyle: { size: 18, pos: 2, color: '&H00FFFFFF', words: 3 },
  out: { preset: 'reels', fit: 'blur' },
};

export const PRESETS = {
  reels: { name: 'Instagram Reels', W: 1080, H: 1920 },
  youtube: { name: 'YouTube', W: 1920, H: 1080 },
  square: { name: 'Kare gönderi', W: 1080, H: 1080 },
  draft: { name: 'Hızlı taslak', W: 720, H: 1280 },
};

export const clipLen = (c) => Math.max(0.1, c.to - c.ss);
export const totalLen = () => project.clips.reduce((s, c) => s + clipLen(c), 0);

// zaman çizelgesindeki konuma göre klibi bulur
export function clipAt(t) {
  let a = 0;
  for (let i = 0; i < project.clips.length; i++) {
    const c = project.clips[i], l = clipLen(c);
    if (t < a + l || i === project.clips.length - 1) return { i, c, start: a, local: Math.min(l, Math.max(0, t - a)) };
    a += l;
  }
  return null;
}

export function clipStart(i) {
  let a = 0;
  for (let k = 0; k < i; k++) a += clipLen(project.clips[k]);
  return a;
}

let saveT = 0;
export function changed() {
  emit('project');
  clearTimeout(saveT);
  saveT = setTimeout(() => dbPut('kv', JSON.parse(JSON.stringify(project)), 'project'), 300);
}

export async function loadProject() {
  const p = await dbGet('kv', 'project');
  if (p) Object.assign(project, p, { subStyle: { ...project.subStyle, ...p.subStyle }, out: { ...project.out, ...p.out } });
}
