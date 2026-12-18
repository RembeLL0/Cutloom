import './style.css';
import { $, setStatus, settings } from './util.js';
import { initPrompt, testKey } from './prompt.js';
import { initEditor } from './editor.js';
import { initSubtitle, setSource } from './subtitle.js';

function show(tab) {
  document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  document.querySelectorAll('.tab').forEach((s) => s.classList.toggle('active', s.id === 'tab-' + tab));
  location.hash = tab;
}
document.querySelectorAll('.tabs button').forEach((b) => (b.onclick = () => show(b.dataset.tab)));
if (location.hash) show(location.hash.slice(1));

// ayarlar
$('#set-key').value = settings.key;
$('#set-model').value = settings.model;
$('#set-save').onclick = () => {
  settings.key = $('#set-key').value.trim();
  settings.model = $('#set-model').value.trim() || 'gemini-flash-latest';
  setStatus($('#set-status'), 'Kaydedildi ✓', 'ok');
};
$('#set-test').onclick = async () => {
  $('#set-save').click();
  setStatus($('#set-status'), 'Deneniyor…');
  try { await testKey(); setStatus($('#set-status'), 'Anahtar çalışıyor ✓', 'ok'); }
  catch (e) { setStatus($('#set-status'), 'Olmadı: ' + e.message, 'err'); }
};

initPrompt();
initEditor({ sendToSub: (blob, name) => { setSource(blob, name); show('sub'); } });
initSubtitle();
