export const $ = (s) => document.querySelector(s);

export function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove('show'), 2200);
}

export async function copy(text) {
  await navigator.clipboard.writeText(text);
  toast('Kopyalandı');
}

export function setStatus(el, msg, kind = '') {
  el.textContent = msg;
  el.className = 'status ' + kind;
}

export const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function fmtTime(sec, srt = false) {
  const ms = Math.round(sec * 1000);
  const h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000), s = Math.floor((ms % 60000) / 1000), r = ms % 1000;
  const p = (n, l = 2) => String(n).padStart(l, '0');
  return srt ? `${p(h)}:${p(m)}:${p(s)},${p(r, 3)}` : `${h ? p(h) + ':' : ''}${p(m)}:${p(s)}.${p(Math.floor(r / 100), 1)}`;
}

export const settings = {
  get key() { return localStorage.getItem('el_key') || ''; },
  set key(v) { localStorage.setItem('el_key', v); },
  get model() { return localStorage.getItem('el_model') || 'gemini-flash-latest'; },
  set model(v) { localStorage.setItem('el_model', v); },
};
