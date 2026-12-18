import './style.css';
import { $ } from './util.js';
import { project, loadProject, changed, on } from './state.js';
import { initLibrary } from './library.js';
import { initTimeline } from './timeline.js';
import { initGenerate } from './generate.js';
import { initSubtitles } from './subtitles.js';
import { initExport } from './export.js';

function tab(t) {
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.t === t));
  for (const k of ['gen', 'sub', 'exp']) $('#p-' + k).hidden = k !== t;
}

async function start() {
  await loadProject();
  const nm = $('#proj-name');
  nm.value = project.name;
  nm.oninput = () => { project.name = nm.value.trim() || 'Yeni proje'; changed(); };
  document.querySelectorAll('#tabs button').forEach((b) => (b.onclick = () => tab(b.dataset.t)));
  $('#top-export').onclick = () => tab('exp');
  on('tab', tab);
  await initLibrary();
  initTimeline();
  initSubtitles();
  initExport();
  initGenerate();
}

start();
