import './style.css';
import { initPrompt } from './prompt.js';
import { initEditor, addClip } from './editor.js';
import { initVideo } from './video.js';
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
initVideo({
  toEdit: (blob, name) => { addClip(new File([blob], name, { type: 'video/mp4' })); show('edit'); },
  toSub: (blob, name) => { setSource(blob, name); show('sub'); },
});
