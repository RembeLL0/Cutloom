import { $, copy, setStatus } from './util.js';

const RULES = `You are an expert prompt writer for AI video and image generators.
We are a Turkish social media team making short promotional videos for small businesses (cafes, shops, restaurants, gyms etc.).
Below is what we want, in Turkish. If I attach photos, look at them carefully and keep the subject, materials and colors consistent.
Write ONE production-ready English prompt: subject & action -> setting -> camera movement & lens -> lighting & color grade -> mood/style -> quality cues. Concrete and visual, 60-120 words, no bullet points.
For image-to-video: describe only the motion and camera relative to the given photo.
Then give a short negative prompt (distortions, extra fingers, warped text, flicker etc. tailored to the scene).
Finally explain in Turkish in 1-2 sentences what it will produce.`;

function brief() {
  const v = (id) => $(id).value;
  return `Açıklama: ${v('#p-desc').trim()}
Üretim türü: ${$('#p-mode').selectedOptions[0].text}
Süre: ${v('#p-dur')}
Oran: ${v('#p-ratio')}
Tarz: ${v('#p-style')}
Kamera: ${v('#p-cam')}
Işık: ${v('#p-light')}`;
}

export function initPrompt() {
  $('#p-gpt').onclick = () => {
    const st = $('#p-status');
    if (!$('#p-desc').value.trim()) return setStatus(st, 'Önce ne istediğini yaz.', 'err');
    copy(`${RULES}\n\n---\n${brief()}`);
    setStatus(st, 'Kopyalandı. ChatGPT’ye yapıştır.', 'ok');
  };
}
