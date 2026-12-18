import './style.css';
import { initPrompt } from './prompt.js';
import { initEditor } from './editor.js';
import { initSubtitle, setSource } from './subtitle.js';

function show(tab) {
  document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  document.querySelectorAll('.tab').forEach((s) => s.classList.toggle('active', s.id === 'tab-' + tab));
  location.hash = tab;
}
document.querySelectorAll('.tabs button').forEach((b) => (b.onclick = () => show(b.dataset.tab)));
if (location.hash && document.getElementById('tab-' + location.hash.slice(1))) show(location.hash.slice(1));


initPrompt();
initEditor({ sendToSub: (blob, name) => { setSource(blob, name); show('sub'); } });
initSubtitle();
